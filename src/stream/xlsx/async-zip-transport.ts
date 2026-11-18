// A part is private to its transport manager and shares its failure lifecycle.
/* eslint-disable max-classes-per-file */
import * as TransportContracts from './async-zip-transport.interface';
const {Transform}: typeof import('stream') = require('stream');

const FRAGMENT_BYTES = 64 * 1024;
const HIGH_WATER_MARK = 256 * 1024;

function transportError(message: string, code: string): Error & {code: string} {
  const error = new Error(message) as Error & {code: string};
  error.code = code;
  return error;
}

function entryName(name: string): string {
  return name.replace(/\\/g, '/').replace(/^\/+/, '');
}

// Keep small row writes from turning into one ZIP/output write per row. There
// is exactly one incomplete batch; native Transform flow control delays the
// write callback when its readable queue is full, without a callback queue here.
class ByteBatch extends Transform {
  _batch: Buffer | null;
  _used: number;

  constructor() {
    super({highWaterMark: HIGH_WATER_MARK});
    this._batch = null;
    this._used = 0;
  }

  get bufferedBytes() { return this._used; }

  _transform(chunk: Buffer, encoding: BufferEncoding, callback: import('stream').TransformCallback): void {
    if (chunk.length > FRAGMENT_BYTES) {
      callback(new RangeError('ZIP transport input fragments must not exceed 64 KiB'));
      return;
    }
    let offset = 0;
    while (offset < chunk.length) {
      if (!this._batch) this._batch = Buffer.alloc(FRAGMENT_BYTES);
      const size = Math.min(chunk.length - offset, FRAGMENT_BYTES - this._used);
      chunk.copy(this._batch, this._used, offset, offset + size);
      offset += size;
      this._used += size;
      if (this._used === FRAGMENT_BYTES) {
        const complete = this._batch;
        this._batch = null;
        this._used = 0;
        // Since input <=64 KiB, at most one complete block is pushed per call.
        this.push(complete);
      }
    }
    // Do not wait for a partial batch to fill: small row commits must resolve.
    callback();
  }

  _flush(callback: import('stream').TransformCallback): void {
    if (this._used) {
      const tail = Buffer.alloc(this._used);
      this._batch.copy(tail, 0, 0, this._used);
      this.push(tail);
    }
    this._batch = null;
    this._used = 0;
    callback();
  }

  _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
    this._batch = null;
    this._used = 0;
    super._destroy(error, callback);
  }
}

class ZipPart {
  manager: AsyncZipTransport;
  name: string;
  stream: ByteBatch;
  completed: Promise<void>;
  _writing: Promise<void> | null;
  _ending: Promise<void> | null;
  _finished: boolean;
  _consumed: boolean;
  _settled: boolean;
  _resolve: () => void;
  _reject: (error: Error) => void;
  _onFinish: () => void;
  _onError: (error: Error) => void;
  _onClose: () => void;

  constructor(manager: AsyncZipTransport, name: string) {
    this.manager = manager;
    this.name = entryName(name);
    this.stream = manager.supervisor.track(new ByteBatch());
    this._writing = null;
    this._ending = null;
    this._finished = false;
    this._consumed = false;
    this._settled = false;
    this.completed = new Promise<void>((resolve, reject) => {
      this._resolve = resolve;
      this._reject = reject;
    });
    // A part can fail before its caller reaches end().
    this.completed.catch(() => {});
    this._onFinish = () => {
      this._finished = true;
      this._complete();
    };
    this._onError = error => manager.supervisor.fail(error);
    this._onClose = () => {
      if (!this.stream.writableFinished || !this.stream.readableEnded) {
        manager.supervisor.fail(transportError('ZIP source closed before it completed', 'ERR_STREAM_PREMATURE_CLOSE'));
      }
    };
    this.stream.on('finish', this._onFinish);
    this.stream.on('error', this._onError);
    this.stream.on('close', this._onClose);
  }

  write(value: AsyncZipTransport.XmlValue): Promise<void> {
    if (this.manager.error) return Promise.reject(this.manager.error);
    if (this._writing) {
      return Promise.reject(transportError('A ZIP part write is already active', 'ERR_XLSX_WRITE_IN_PROGRESS'));
    }
    if (this._ending || this._settled) {
      return Promise.reject(transportError('The ZIP part has ended', 'ERR_STREAM_WRITE_AFTER_END'));
    }
    const pending = this._write(value);
    this._writing = pending;
    const clear = () => { this._writing = null; };
    pending.then(clear, clear);
    return pending;
  }

  async _write(value: AsyncZipTransport.XmlValue): Promise<void> {
    try {
      let bytes: Buffer;
      if (typeof value === 'string') bytes = Buffer.from(value, 'utf8');
      else if (Buffer.isBuffer(value)) bytes = value;
      else if (value && typeof value.toBuffer === 'function') {
        // StringBuf is reused by existing serializers: take its snapshot now.
        bytes = Buffer.from(value.toBuffer());
      } else {
        throw new TypeError('ZIP XML must be a string, Buffer or StringBuf');
      }
      for (let offset = 0; offset < bytes.length; offset += FRAGMENT_BYTES) {
        if (this.manager.error) throw this.manager.error;
        const size = Math.min(FRAGMENT_BYTES, bytes.length - offset);
        // Exact-sized storage is essential: a subarray would retain the entire
        // original XML allocation after the producer advances to another row.
        const fragment = Buffer.alloc(size);
        bytes.copy(fragment, 0, offset, offset + size);
        // Deliberately serial: no promise list and no write beyond a false result.
        // eslint-disable-next-line no-await-in-loop
        await this.manager._writeChunk(this.stream, fragment);
      }
    } catch (error) {
      this.manager.supervisor.fail(error);
      throw this.manager.error || error;
    }
  }

  end(): Promise<void> {
    if (this.manager.error) return Promise.reject(this.manager.error);
    if (this._ending) return this._ending;
    if (this._writing) {
      return Promise.reject(transportError('A ZIP part write is already active', 'ERR_XLSX_WRITE_IN_PROGRESS'));
    }
    this._ending = this.completed;
    try {
      this.stream.end();
    } catch (error) {
      this.manager.supervisor.fail(error);
    }
    return this._ending;
  }

  _complete(): void {
    if (this._finished && this._consumed) this._settle();
  }

  _settle(error?: Error): void {
    if (this._settled) return;
    this._settled = true;
    this.stream.removeListener('finish', this._onFinish);
    this.stream.removeListener('error', this._onError);
    this.stream.removeListener('close', this._onClose);
    if (this.manager.active === this) this.manager.active = null;
    if (error) this._reject(error);
    else this._resolve();
  }
}

class AsyncZipTransport {
  zip: AsyncZipTransport.Archive;
  supervisor: AsyncZipTransport.Supervisor;
  active: ZipPart | null;
  error: Error | null;
  _disposed: boolean;
  _waiters: Set<AsyncZipTransport.FailureListener>;
  _onEntry: (entry: {name: string}) => void;
  _unsubscribe: (() => void) | null;

  constructor(zip: AsyncZipTransport.Archive, supervisor: AsyncZipTransport.Supervisor) {
    this.zip = zip;
    this.supervisor = supervisor;
    this.active = null;
    this.error = null;
    this._disposed = false;
    this._waiters = new Set();
    this._onEntry = entry => {
      const part = this.active;
      if (part && entryName(entry.name) === part.name) {
        part._consumed = true;
        part._complete();
      }
    };
    zip.on('entry', this._onEntry);
    this._unsubscribe = supervisor.subscribeFailure(error => {
      this.error = error;
      [...this._waiters].forEach(reject => reject(error));
      if (this.active) this.active._settle(error);
    });
  }

  open(name: string): ZipPart {
    if (this.error || this.supervisor.terminalError) throw this.error || this.supervisor.terminalError;
    if (this._disposed) throw transportError('The ZIP transport has been disposed', 'ERR_STREAM_DESTROYED');
    if (this.active) {
      throw transportError('The previous ZIP entry is still active', 'ERR_XLSX_WORKSHEET_ORDER');
    }
    if (typeof name !== 'string' || !entryName(name)) throw new TypeError('A ZIP part name is required');
    const part = new ZipPart(this, name);
    this.active = part;
    try {
      this.zip.append(part.stream, {name: part.name});
    } catch (error) {
      this.supervisor.fail(error);
      throw this.error || error;
    }
    return part;
  }

  async writePart(name: string, value: AsyncZipTransport.XmlValue): Promise<void> {
    const part = this.open(name);
    await part.write(value);
    await part.end();
  }

  _writeChunk(stream: ByteBatch, fragment: Buffer): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (this.error) { reject(this.error); return; }
      let returned = false;
      let callbackDone = false;
      let needsDrain = false;
      let drained = false;
      let settled = false;
      const cleanup = () => {
        stream.removeListener('drain', onDrain);
        this._waiters.delete(onFailure);
      };
      const onFailure = (error: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const complete = () => {
        if (!settled && returned && callbackDone && (!needsDrain || drained)) {
          settled = true;
          cleanup();
          resolve();
        }
      };
      const onDrain = () => { drained = true; complete(); };
      // Register before write(): callbacks/drain may run before the next turn.
      this._waiters.add(onFailure);
      stream.on('drain', onDrain);
      try {
        needsDrain = !stream.write(fragment, error => {
          if (error) this.supervisor.fail(error);
          else { callbackDone = true; complete(); }
        });
        returned = true;
        complete();
      } catch (error) {
        this.supervisor.fail(error);
      }
    });
  }

  dispose(): void {
    if (this.active && !this.error) {
      this.supervisor.fail(transportError('ZIP transport disposed with an active entry', 'ERR_STREAM_PREMATURE_CLOSE'));
    }
    this._disposed = true;
    this.zip.removeListener('entry', this._onEntry);
    if (this._unsubscribe) this._unsubscribe();
    this._unsubscribe = null;
  }
}

namespace AsyncZipTransport {
  // Preserve existing internal type names while authoring contracts separately.
  export type XmlValue = TransportContracts.XmlValue;
  export type FailureListener = TransportContracts.FailureListener;
  export type ManagedStream = TransportContracts.ManagedStream;
  export type Supervisor = TransportContracts.Supervisor;
  export type Archive = TransportContracts.Archive;
  export type Part = ZipPart;
}

export = AsyncZipTransport;
