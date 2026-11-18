// Qualification tests use the installed Mocha toolchain (Node >=18.18).
/* eslint node/no-unsupported-features/node-builtins: ["error", {"version": ">=18.18"}] */
import assert = require('assert');
const {Writable} = require('stream');
import Archiver = require('archiver');
import JSZip = require('jszip');
const AsyncZipTransport: any = verquire('stream/xlsx/async-zip-transport');

function supervisor() {
  const callbacks = new Set<(error: any) => void>();
  const streams = new Set<import('stream').Duplex>();
  let error;
  let rejectFailure;
  const failurePromise = new Promise<any>((resolve, reject) => { rejectFailure = reject; });
  failurePromise.catch(() => {});
  return {
    failurePromise,
    get terminalError() { return error; },
    subscribeFailure(callback?: any) {
      if (error) callback(error);
      else callbacks.add(callback);
      return () => callbacks.delete(callback);
    },
    fail(cause?: any) {
      if (error) return;
      error = cause;
      rejectFailure(cause);
      [...callbacks].forEach(callback => callback(cause));
      streams.forEach(stream => stream.destroy(cause));
    },
    track(stream?: any) {
      streams.add(stream);
      stream.on('error', cause => this.fail(cause));
      stream.once('close', () => streams.delete(stream));
      return stream;
    },
    get waiters() { return callbacks.size; },
  };
}

function archive(output?: any) {
  const control = supervisor();
  const zip = Archiver('zip', {store: true});
  zip.on('error', error => control.fail(error));
  zip.pipe(output);
  output.on('error', error => control.fail(error));
  const transport = new AsyncZipTransport(zip, control);
  return {zip, control, transport};
}

async function finish(zip?: any, output?: any) {
  const finished = new Promise<any>((resolve, reject) => {
    output.once('finish', resolve);
    output.once('error', reject);
  });
  await zip.finalize();
  await finished;
}

describe('AsyncZipTransport', function() {
  this.timeout(15000);

  it('coalesces small accepted writes into owned 64KiB ZIP chunks and flushes the final tail', async () => {
    const chunks = [];
    const output = new Writable({write(chunk?: any, encoding?: any, callback?: any) { chunks.push(Buffer.from(chunk)); callback(); }});
    const {zip, transport} = archive(output);
    const part = transport.open('sheet.xml');
    const emitted = [];
    part.stream.on('data', chunk => emitted.push({length: chunk.length, backing: chunk.buffer.byteLength, offset: chunk.byteOffset}));
    let timeout;
    try {
      await Promise.race([part.write('<sheet>'), new Promise<any>((resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('A small write must resolve before its batch is full')), 250);
      })]);
      clearTimeout(timeout);
      assert.strictEqual(emitted.length, 0, 'A small accepted write remains in the bounded batch until flush');
      const record = `<row>${'x'.repeat(24)}</row>`;
      for (let index = 0; index < 5000; index++) {
        // eslint-disable-next-line no-await-in-loop
        await part.write(record);
      }
      await part.write('</sheet>');
      await part.end();
      await finish(zip, output);
      const expected = `<sheet>${record.repeat(5000)}</sheet>`;
      const result = await JSZip.loadAsync(Buffer.concat(chunks), {checkCRC32: true});
      assert.strictEqual(await result.file('sheet.xml').async('string'), expected);
      assert.strictEqual(emitted.length, Math.ceil(Buffer.byteLength(expected) / 65536));
      assert(emitted.slice(0, -1).every(chunk => chunk.length === 65536));
      assert(emitted.every(chunk => chunk.backing === chunk.length && chunk.offset === 0));
      assert.strictEqual(part.stream.bufferedBytes, 0);
    } finally {
      clearTimeout(timeout);
      transport.dispose();
      zip.abort();
      zip.destroy();
      output.destroy();
    }
  });

  it('copies bounded chunks, preserves UTF-8 and waits for matching real ZIP entries', async () => {
    const chunks = [];
    const output = new Writable({write(chunk?: any, encoding?: any, callback?: any) { chunks.push(Buffer.from(chunk)); callback(); }});
    const {zip, control, transport} = archive(output);
    try {
      const part = transport.open('/xl/worksheets/sheet1.xml');
      const writes = [];
      const write = part.stream.write.bind(part.stream);
      part.stream.write = (chunk, callback) => {
        writes.push({bytes: chunk.length, backing: chunk.buffer.byteLength, offset: chunk.byteOffset});
        return write(chunk, callback);
      };
      const content = `<?xml version="1.0"?><sheet>${'é😀'.repeat(90000)}</sheet>`;
      await part.write(content);
      const ended = part.end();
      assert.strictEqual(part.end(), ended, 'part.end is memoized');
      await ended;
      await transport.writePart('metadata.xml', '<metadata>last</metadata>');
      await finish(zip, output);
      const result = await JSZip.loadAsync(Buffer.concat(chunks), {checkCRC32: true});
      assert.strictEqual(await result.file('xl/worksheets/sheet1.xml').async('string'), content);
      assert.strictEqual(await result.file('metadata.xml').async('string'), '<metadata>last</metadata>');
      assert(writes.length > 8);
      assert(writes.every(chunk => chunk.bytes > 0 && chunk.bytes <= 65536));
      assert(writes.every(chunk => chunk.backing === chunk.bytes && chunk.offset === 0),
        'queued fragments own exact-sized storage, not views on the whole XML');
      assert.strictEqual(part.stream.writableHighWaterMark, 262144);
      assert.strictEqual(part.stream.readableHighWaterMark, 262144);
      assert.strictEqual(part.stream.listenerCount('drain'), 0);
      assert.strictEqual(control.waiters, 1, 'one manager failure listener, not one per fragment');
    } finally {
      transport.dispose();
      zip.abort();
      zip.destroy();
      output.destroy();
    }
    assert.strictEqual(control.waiters, 0);
    assert.strictEqual(zip.listenerCount('entry'), 0);
  });

  it('stops a producer behind a blocked sink, then resumes without queued promises', async () => {
    let release;
    let open = false;
    const output = new Writable({highWaterMark: 1024,
      write(chunk?: any, encoding?: any, callback?: any) {
        if (!open) release = callback;
        else callback();
      }});
    const {zip, control, transport} = archive(output);
    const part = transport.open('sheet.xml');
    let complete = false;
    const pending = part.write(Buffer.alloc(12 * 1024 * 1024, 120)).then(() => { complete = true; });
    pending.catch(() => {});
    try {
      await new Promise<any>(resolve => setTimeout(resolve, 100));
      assert(release);
      assert.strictEqual(complete, false);
      const before = [part.stream.writableLength, part.stream.readableLength];
      await new Promise<any>(resolve => setTimeout(resolve, 100));
      assert.deepStrictEqual([part.stream.writableLength, part.stream.readableLength], before);
      assert(before.every(length => length <= 262144 + 65536));
      assert(control.waiters <= 2);
      open = true;
      release();
      await pending;
      await part.end();
      await finish(zip, output);
      assert.strictEqual(complete, true);
      assert.strictEqual(part.stream.listenerCount('drain'), 0);
    } finally {
      transport.dispose();
      zip.abort();
      zip.destroy();
      output.destroy();
    }
  });

  it('rejects blocked writes and entry completion with the exact first failure', async () => {
    const output = new Writable({write() {}});
    const {zip, control, transport} = archive(output);
    const part = transport.open('sheet.xml');
    const pending = part.write(Buffer.alloc(12 * 1024 * 1024, 120));
    pending.catch(() => {});
    const cause = Object.assign(new Error('test ENOSPC'), {code: 'ENOSPC'});
    try {
      await new Promise<any>(resolve => setTimeout(resolve, 50));
      control.fail(cause);
      await assert.rejects(pending, error => error === cause);
      await assert.rejects(part.completed, error => error === cause);
      await assert.rejects(part.end(), error => error === cause);
      assert.strictEqual(part.stream.listenerCount('drain'), 0);
    } finally {
      transport.dispose();
      zip.abort();
      zip.destroy();
      output.destroy();
    }
  });

  it('refuses a second source before the active ZIP entry has completed', async () => {
    const output = new Writable({write(chunk?: any, encoding?: any, callback?: any) { callback(); }});
    const {zip, transport} = archive(output);
    try {
      const first = transport.open('first.xml');
      assert.throws(() => transport.open('second.xml'), /active|entry|part/i);
      await first.write('<first/>');
      await first.end();
      await transport.writePart('second.xml', '<second/>');
      await finish(zip, output);
    } finally {
      transport.dispose();
      zip.abort();
      zip.destroy();
      output.destroy();
    }
  });
});
