// Lifecycle regression tests use the installed Mocha toolchain (Node >=18.18).
/* eslint node/no-unsupported-features/node-builtins: ["error", {"version": ">=18.18"}] */
import assert = require('assert');
const {PassThrough, Writable} = require('stream');
import * as ExcelJSTypes from '../../index.d';

const ExcelJS: typeof ExcelJSTypes = verquire('exceljs');

// Lifecycle assertions deliberately inspect state outside the public API.
type InspectedWriter = ExcelJSTypes.stream.xlsx.AsyncWorkbookWriter & {
  zip: {listenerCount(event: string): number};
  _tracked: ReadonlyMap<unknown, unknown>;
  _failureListeners: ReadonlySet<unknown>;
};

async function until(predicate?: any) {
  const deadline = Date.now() + 2000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Lifecycle test timed out');
    // eslint-disable-next-line no-await-in-loop
    await new Promise<any>(resolve => setImmediate(resolve));
  }
}

describe('AsyncWorkbookWriter lifecycle cleanup', function() {
  this.timeout(5000);

  it('cancels finalization event waits and preserves consumer listeners on abort', async () => {
    let finalStarted = false;
    const output = new Writable({
      write(chunk?: any, encoding?: any, callback?: any) { callback(); },
      final() { finalStarted = true; },
    });
    const consumerFinish = () => {};
    const consumerError = () => {};
    output.on('finish', consumerFinish);
    output.on('error', consumerError);
    const writer = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({stream: output}) as InspectedWriter;
    let rejection;
    try {
      await writer.addWorksheet('Lifecycle').addRow(['value']).commitAsync();
      const pending = writer.commit();
      rejection = assert.rejects(pending, {code: 'ABORT_ERR'});
      await until(() => finalStarted);
      await writer.abort('stop finalization');
      await rejection;
      assert.deepStrictEqual(output.listeners('finish'), [consumerFinish], 'Only the consumer finish listener remains');
      assert.deepStrictEqual(output.listeners('error'), [consumerError], 'Only the consumer error listener remains');
      assert.strictEqual(writer.zip.listenerCount('end'), 0);
      assert.strictEqual(writer._tracked.size, 0);
      assert.strictEqual(writer._failureListeners.size, 0);
    } finally {
      await writer.abort().catch(() => {});
      if (rejection) await rejection;
      output.destroy();
    }
  });

  it('detaches native emitClose:false streams after successful autodestruction', async () => {
    const output = new Writable({emitClose: false, write(chunk?: any, encoding?: any, callback?: any) { callback(); }});
    const consumerClose = () => {};
    const consumerError = () => {};
    output.on('close', consumerClose);
    output.on('error', consumerError);
    const writer = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({stream: output}) as InspectedWriter;
    try {
      await writer.commit();
      await until(() => output.closed);
      assert.deepStrictEqual(output.listeners('error'), [consumerError]);
      assert.deepStrictEqual(output.listeners('close'), [consumerClose]);
      assert.strictEqual(writer._tracked.size, 0);
      assert.strictEqual(writer._failureListeners.size, 0);
    } finally {
      await writer.abort().catch(() => {});
      output.destroy();
    }
  });

  it('finishes writing to a Duplex before its readable side is drained', async () => {
    const output = new PassThrough({highWaterMark: 64 * 1024});
    const writer = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({stream: output}) as InspectedWriter;
    let timeout: ReturnType<typeof setTimeout>;
    try {
      writer.addWorksheet('Duplex').addRow(['buffered']);
      await Promise.race([writer.commit(), new Promise<never>((resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('Commit waited for the readable side')), 2000);
      })]);
      assert.strictEqual(output.writableFinished, true);
      assert.strictEqual(output.readableEnded, false);
      assert.strictEqual(writer._tracked.size, 0);

      const chunks: Buffer[] = [];
      for await (const chunk of output) chunks.push(chunk);
      const document = new ExcelJS.Workbook();
      await document.xlsx.load(Buffer.concat(chunks));
      assert.strictEqual(document.getWorksheet('Duplex').getCell('A1').value, 'buffered');
    } finally {
      clearTimeout(timeout);
      await writer.abort().catch(() => {});
      output.destroy();
    }
  });

  for (const kind of ['Writable', 'Duplex']) {
    it(`does not hide a delayed _destroy failure from an auto-destroying ${kind} without close events`, async () => {
      const failure = Object.assign(new Error('Injected close failure after finish'), {code: 'EIO'});
      const options = {
        emitClose: false,
        destroy(error?: any, callback?: any) { setTimeout(() => callback(failure), 20); },
      };
      const output = kind === 'Writable'
        ? new Writable({...options, write(chunk?: any, encoding?: any, callback?: any) { callback(); }})
        : new PassThrough(options).resume();
      const writer = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({stream: output}) as InspectedWriter;
      try {
        await assert.rejects(writer.commit(), error => error === failure);
        await writer.abort();
        assert.strictEqual(writer._tracked.size, 0);
      } finally {
        await writer.abort().catch(() => {});
        output.destroy();
        await until(() => output.closed);
      }
    });
  }

  it('finishes and detaches a conforming sink with autoDestroy:false without waiting forever for close', async () => {
    const output = new Writable({autoDestroy: false, emitClose: false,
      write(chunk?: any, encoding?: any, callback?: any) { callback(); }});
    const consumerError = () => {};
    output.on('error', consumerError);
    const writer = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({stream: output}) as InspectedWriter;
    try {
      await writer.commit();
      assert.strictEqual(output.writableFinished, true);
      assert.strictEqual(output.destroyed, false);
      assert.deepStrictEqual(output.listeners('error'), [consumerError]);
      assert.strictEqual(output.listenerCount('close'), 0);
      assert.strictEqual(writer._tracked.size, 0);
    } finally {
      await writer.abort().catch(() => {});
      output.destroy();
    }
  });

  it('memoizes a worksheet commit completed implicitly by the workbook', async () => {
    const chunks = [];
    const output = new Writable({write(chunk?: any, encoding?: any, callback?: any) { chunks.push(Buffer.from(chunk)); callback(); }});
    const writer = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({stream: output});
    try {
      const sheet = writer.addWorksheet('Implicit');
      sheet.addRow(['retained']);
      await writer.commit();
      const repeated = sheet.commitAsync();
      await repeated;
      assert.strictEqual(sheet.commitAsync(), repeated);
      const document = new ExcelJS.Workbook();
      await document.xlsx.load(Buffer.concat(chunks));
      assert.strictEqual(document.getWorksheet('Implicit').getCell('A1').value, 'retained');
    } finally {
      await writer.abort().catch(() => {});
      output.destroy();
    }
  });
});
