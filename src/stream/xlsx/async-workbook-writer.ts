// ZIP entries and fragments must be produced sequentially to propagate pressure.
/* eslint-disable no-await-in-loop */
import fs = require('fs');
import path = require('path');
const {promisify} = require('util');
const {Writable}: typeof import('stream') = require('stream');
import Archiver = require('archiver');
import zipOptions = require('./zip-options');
import WorkbookWriter = require('./workbook-writer');
import AsyncWorksheetWriter = require('./async-worksheet-writer');
import AsyncZipTransport = require('./async-zip-transport');
import StylesXform = require('../../xlsx/xform/style/styles-xform');
import SharedStrings = require('../../utils/shared-strings');
import DefinedNames = require('../../doc/defined-names');

const statFile = promisify(fs.stat);
const unlinkFile = promisify(fs.unlink);

function errorWithCode(code: string, message: string): Error & {code: string; cause?: unknown} {
  const error = new Error(message) as Error & {code: string; cause?: unknown};
  error.code = code;
  return error;
}

function abortError(reason?: any) {
  const error = errorWithCode('ABORT_ERR', 'The workbook export was aborted');
  error.name = 'AbortError';
  if (reason !== undefined) error.cause = reason;
  return error;
}

function validate(options?: any) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('An explicit stream or filename is required');
  }
  const stream = options.stream !== undefined;
  const filename = options.filename !== undefined;
  if (stream === filename) throw new TypeError('Specify exactly one stream or filename');
  if (filename && (typeof options.filename !== 'string' || !options.filename.length)) {
    throw new TypeError('filename must be a non-empty string');
  }
  if (stream && (!(options.stream instanceof Writable) || options.stream.destroyed ||
    options.stream.writableEnded || options.stream.writableFinished)) {
    throw new TypeError('stream must be an open native Writable');
  }
  const {signal} = options;
  if (signal !== undefined) {
    if (!signal || typeof signal.aborted !== 'boolean' ||
      typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function') {
      throw new TypeError('signal must implement the AbortSignal contract');
    }
    if (signal.aborted) throw abortError(signal.reason);
  }
}

// Deliberately independent from the legacy constructor: it does not pipe,
// serialize headers, or enqueue ZIP parts before error observers are installed.
class AsyncWorkbookWriter implements AsyncZipTransport.Supervisor {
  _failureListeners: Set<AsyncZipTransport.FailureListener>;
  _tracked: Map<AsyncZipTransport.ManagedStream, {closed: Promise<void>; onError: (error: Error) => void; onClose: () => void}>;
  _state: 'OPEN' | 'FINALIZING' | 'COMMITTED' | 'ABORTED' | 'FAILED';
  _terminalError: (Error & {code?: string; cause?: unknown}) | null;
  _operation: {key: object; promise?: Promise<void>} | null;
  failurePromise: Promise<never>;
  _rejectFailure: (error: Error) => void;
  _transport: AsyncZipTransport;
  _worksheets: AsyncWorksheetWriter[];
  _activeWorksheet: AsyncWorksheetWriter | null;
  _startPromise: Promise<void>;
  _commitPromise: Promise<void>;
  _cleanupPromise: Promise<void>;
  stream: import('stream').Writable & AsyncZipTransport.ManagedStream;
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor(options?: any) {
    validate(options);
    this._state = 'OPEN';
    this._terminalError = null;
    this._operation = null;
    this._failureListeners = new Set<AsyncZipTransport.FailureListener>();
    this._tracked = new Map();
    this.failurePromise = new Promise<never>((resolve, reject) => { this._rejectFailure = reject; });
    this.failurePromise.catch(() => {});
    this.created = options.created || new Date();
    this.modified = options.modified || this.created;
    this.creator = options.creator || 'ExcelJS';
    this.lastModifiedBy = options.lastModifiedBy || 'ExcelJS';
    this.lastPrinted = options.lastPrinted;
    this.useSharedStrings = options.useSharedStrings || false;
    this.sharedStrings = new SharedStrings();
    this.styles = options.useStyles ? new StylesXform(true) : new StylesXform.Mock(true);
    this._definedNames = new DefinedNames();
    this._worksheets = [];
    this.views = [];
    this.media = [];
    this.commentRefs = [];
    this.zipOptions = zipOptions(options.zip);
    this.zip = Archiver('zip', this.zipOptions);
    this._filename = options.filename === undefined ? null : path.resolve(options.filename);
    this.stream = options.stream || fs.createWriteStream(this._filename, {flags: 'wx'});
    this.track(this.zip);
    this.track(this.stream);
    if (this._filename) {
      this.stream.once('open', fd => {
        this._ownsFile = true;
        try { this._fileIdentity = fs.fstatSync(fd); } catch (error) { this.fail(error); }
      });
    }
    this._onOutputFinish = () => {
      if (!this._finalizingZip && !this._terminalError) {
        this.fail(errorWithCode('ERR_STREAM_PREMATURE_CLOSE', 'Output finished before the archive'));
      }
    };
    this.stream.on('finish', this._onOutputFinish);
    this._transport = new AsyncZipTransport(this.zip, this);
    this._signal = options.signal;
    if (this._signal) {
      this._onAbort = () => this.fail(abortError(this._signal.reason));
      this._signal.addEventListener('abort', this._onAbort, {once: true});
      if (this._signal.aborted) this._onAbort();
    }
    if (!this._terminalError) this.zip.pipe(this.stream);
  }

  get terminalError() { return this._terminalError; }

  get definedNames() { return this._definedNames; }

  get nextId() { return this._worksheets.length || 1; }

  subscribeFailure(callback: AsyncZipTransport.FailureListener): () => void {
    if (this._terminalError) {
      callback(this._terminalError);
      return () => {};
    }
    this._failureListeners.add(callback);
    return () => this._failureListeners.delete(callback);
  }

  // A shared pending rejection promise must never be raced on every row:
  // Promise.race would retain one reaction per write until finalization.
  wait<T>(promise: T | PromiseLike<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const unsubscribe = this.subscribeFailure(reject);
      Promise.resolve(promise).then(value => {
        unsubscribe();
        if (this._terminalError) reject(this._terminalError);
        else resolve(value);
      }, error => { unsubscribe(); reject(error); });
    });
  }

  _waitEvent(stream: NodeJS.EventEmitter, event: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let unsubscribe = () => {};
      const cleanup = () => {
        stream.removeListener(event, onEvent);
        unsubscribe();
      };
      const onEvent = () => { cleanup(); resolve(); };
      const onFailure = error => { cleanup(); reject(error); };
      stream.once(event, onEvent);
      unsubscribe = this.subscribeFailure(onFailure);
    });
  }

  track<T extends AsyncZipTransport.ManagedStream>(stream: T): T {
    if (this._tracked.has(stream)) return stream;
    let resolveClose: () => void;
    const closed = new Promise<void>(resolve => { resolveClose = resolve; });
    const onError = error => this.fail(error);
    const onClose = () => {
      const writable = stream._writableState;
      const readable = stream._readableState;
      if (!this._terminalError && this._state !== 'COMMITTED' &&
        ((writable && !writable.finished) || (readable && !readable.endEmitted))) {
        this.fail(errorWithCode('ERR_STREAM_PREMATURE_CLOSE', 'Stream closed before completion'));
      }
      stream.removeListener('error', onError);
      this._tracked.delete(stream);
      resolveClose();
    };
    this._tracked.set(stream, {closed, onError, onClose});
    stream.on('error', onError);
    stream.once('close', onClose);
    return stream;
  }

  fail(error: unknown): void {
    if (this._terminalError || this._state === 'COMMITTED') return;
    this._terminalError = error instanceof Error ? error : new Error(String(error));
    this._state = this._terminalError.code === 'ABORT_ERR' ? 'ABORTED' : 'FAILED';
    this._rejectFailure(this._terminalError);
    Array.from(this._failureListeners).forEach(listener => listener(this._terminalError));
    this._failureListeners.clear();
    this._cleanup();
  }

  _fail(error: unknown): void { this.fail(error); }

  _assertOpen() {
    if (this._terminalError) throw this._terminalError;
    if (this._state !== 'OPEN') {
      throw errorWithCode('ERR_XLSX_WRITER_FINALIZED', 'The workbook is no longer open');
    }
  }

  _assertMutable() {
    this._assertOpen();
    if (this._operation) {
      throw errorWithCode('ERR_XLSX_WRITE_IN_PROGRESS', 'Another commit is in progress');
    }
  }

  _runOperation(key: object, fn: () => void | Promise<void>, completedPromise?: Promise<void>): Promise<void> {
    if (this._terminalError) return Promise.reject(this._terminalError);
    if (this._operation) {
      if (this._operation.key === key) return this._operation.promise;
      return Promise.reject(errorWithCode('ERR_XLSX_WRITE_IN_PROGRESS', 'Another commit is in progress'));
    }
    if (completedPromise) return completedPromise;
    try { this._assertOpen(); } catch (error) { return Promise.reject(error); }
    const operation: {key: object; promise?: Promise<void>} = {key};
    this._operation = operation;
    const complete = () => {
      if (this._operation === operation) this._operation = null;
    };
    operation.promise = Promise.resolve().then(fn).then(complete, error => {
      try {
        this.fail(error);
        throw this._terminalError;
      } finally { complete(); }
    });
    return operation.promise;
  }

  addWorksheet(name?: any, options: any = {}) {
    this._assertMutable();
    if (this._activeWorksheet) {
      throw errorWithCode('ERR_XLSX_WORKSHEET_ORDER', 'Commit the active worksheet before creating another');
    }
    const id = this.nextId;
    const sheet = new AsyncWorksheetWriter({...options, id, name: name || `sheet${id}`, workbook: this,
      useSharedStrings: options.useSharedStrings === undefined ? this.useSharedStrings : options.useSharedStrings});
    this._worksheets[id] = sheet;
    this._activeWorksheet = sheet;
    return sheet;
  }

  getWorksheet(id?: any) {
    if (id === undefined) return this._worksheets.find(Boolean);
    if (typeof id === 'number') return this._worksheets[id];
    return this._worksheets.find(sheet => sheet && sheet.name === id);
  }

  addImage(image?: any) {
    this._assertMutable();
    return WorkbookWriter.prototype.addImage.call(this, image);
  }

  getImage(id?: any) { return this.media[id]; }

  async _serializePart(method: string): Promise<void> {
    let part;
    // Reuse the proven OOXML serializers without changing their legacy path.
    // Each method produces at most ONE global part; there is no XML queue.
    const context = Object.create(this);
    context.zip = {append(value?: any, options?: any) {
      if (part) throw new Error('Expected one serialized workbook part');
      part = {value, name: options.name};
    }};
    await WorkbookWriter.prototype[method].call(context);
    if (part) await this._transport.writePart(part.name, part.value);
  }

  _ensureStarted(): Promise<void> {
    if (!this._startPromise) {
      // Global parts follow the worksheets. No earlier ZIP source can prevent
      // consumption of the sole active worksheet, including its lazy stream.
      this._startPromise = Promise.resolve();
    }
    return this._startPromise;
  }

  async _writeMedia(): Promise<void> {
    for (const medium of this.media) {
      if (medium.type !== 'image') throw new Error('Unsupported media');
      const name = `xl/media/${medium.name}`;
      if (medium.filename) {
        const source = this.track(fs.createReadStream(medium.filename));
        const part = this._transport.open(name);
        for await (const chunk of source) await part.write(chunk);
        await part.end();
      } else if (medium.buffer) {
        await this._transport.writePart(name, medium.buffer);
      } else if (medium.base64) {
        const base64 = medium.base64.slice(medium.base64.indexOf(',') + 1);
        await this._transport.writePart(name, Buffer.from(base64, 'base64'));
      } else throw new Error('Unsupported media');
    }
  }

  commit(): Promise<void> {
    const promise = this._runOperation(this, async () => {
      this._state = 'FINALIZING';
      await this._ensureStarted();
      if (this._activeWorksheet) await this._activeWorksheet._commitAsyncInternal();
      await this._writeMedia();
      for (const method of ['addThemes', 'addOfficeRels', 'addContentTypes', 'addApp', 'addCore', 'addSharedStrings',
        'addStyles', 'addWorkbookRels', 'addWorkbook']) await this._serializePart(method);
      const finish = this._waitEvent(this.stream, 'finish');
      const archiveEnd = this._waitEvent(this.zip, 'end');
      this._finalizingZip = true;
      await this.wait(Promise.all([this.zip.finalize(), archiveEnd, finish]));
      // Observe a destroy already in progress, including any asynchronous error.
      // A caller's Duplex may keep its readable side open until after commit.
      if (this._filename || this.stream.destroyed) await this._awaitClosed(this.stream);
      if (this._terminalError) throw this._terminalError;
      this._state = 'COMMITTED';
      this._detach();
    }, this._commitPromise);
    if (this._operation && this._operation.key === this) this._commitPromise = promise;
    return promise;
  }

  abort(reason?: unknown): Promise<void> {
    if (this._state === 'COMMITTED') return Promise.resolve();
    if (!this._terminalError) this.fail(abortError(reason));
    return this._cleanup();
  }

  async _awaitClosed(stream: AsyncZipTransport.ManagedStream): Promise<void> {
    const record = this._tracked.get(stream);
    if (!record) return;
    // emitClose:false is legal for a native Writable. Its closed state still
    // changes after _destroy's callback, even though no close event is emitted.
    if (stream._writableState && !stream._writableState.emitClose) {
      // closed can become true before nextTick emits the final error. Always
      // yield before removing its observers, even for a synchronous _destroy.
      do {
        await new Promise<void>(resolve => setImmediate(resolve));
      } while (!stream.closed && !stream._writableState.closed);
      stream.removeListener('error', record.onError);
      stream.removeListener('close', record.onClose);
      this._tracked.delete(stream);
    } else await record.closed;
  }

  _cleanup(): Promise<void> {
    if (this._cleanupPromise) return this._cleanupPromise;
    this._cleanupPromise = (async () => {
      this.zip.unpipe(this.stream);
      this.zip.abort();
      const streams = Array.from(this._tracked.keys());
      streams.forEach(stream => stream.destroy(this._terminalError));
      await Promise.all(streams.map(stream => this._awaitClosed(stream)));
      if (this._filename && this._ownsFile) {
        try {
          const stat = await statFile(this._filename);
          if (!this._fileIdentity || stat.dev !== this._fileIdentity.dev || stat.ino !== this._fileIdentity.ino) {
            throw errorWithCode('ERR_XLSX_OUTPUT_REPLACED', 'The output path no longer identifies the created file');
          }
          await unlinkFile(this._filename);
        } catch (error) {
          if (error.code !== 'ENOENT') {
            if (error !== this._terminalError) error.cause = this._terminalError;
            throw error;
          }
        }
      }
    })().finally(() => this._detach());
    // Automatic failure cleanup is observed even when the consumer only awaits
    // its commit; abort() still exposes the original cleanup promise/rejection.
    this._cleanupPromise.catch(() => {});
    return this._cleanupPromise;
  }

  _detach(): void {
    if (this._signal) this._signal.removeEventListener('abort', this._onAbort);
    this.stream.removeListener('finish', this._onOutputFinish);
    if (this._transport && this._transport.dispose) this._transport.dispose();
    this._tracked.forEach((record, stream) => {
      stream.removeListener('error', record.onError);
      stream.removeListener('close', record.onClose);
    });
    this._tracked.clear();
  }
}

export = AsyncWorkbookWriter;
