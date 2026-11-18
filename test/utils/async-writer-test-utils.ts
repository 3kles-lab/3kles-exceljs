/* eslint-disable no-await-in-loop */
import assert = require('assert');
const {Writable} = require('stream');
import JSZip = require('jszip');

const wait = milliseconds => new Promise<any>(resolve => setTimeout(resolve, milliseconds));

async function eventually(predicate?: any, message?: any, timeout: any = 1500) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error(message);
    await wait(5);
  }
}

async function plateau(read?: any, timeout: any = 5000) {
  const started = Date.now();
  let previous = read();
  let stableSince = Date.now();
  while (Date.now() - stableSince < 100) {
    if (Date.now() - started > timeout) throw new Error('Producer did not reach a stable plateau');
    await wait(20);
    const current = read();
    if (current !== previous) {
      previous = current;
      stableSince = Date.now();
    }
  }
  return previous;
}

function memorySink(options: any = {}) {
  const chunks = [];
  let held;
  let released = !options.gated;
  let bytes = 0;
  const sink = new Writable({
    highWaterMark: options.highWaterMark || 65536,
    write(chunk?: any, encoding?: any, callback?: any) {
      if (options.error) {
        callback(options.error);
        return;
      }
      if (options.prematureClose) {
        this.destroy();
        return;
      }
      const write = () => {
        chunks.push(Buffer.from(chunk));
        bytes += chunk.length;
        callback();
      };
      if (released) write();
      else held = write;
    },
    final(callback?: any) {
      if (options.finalDelay) setTimeout(callback, options.finalDelay);
      else callback();
    },
  });
  // Production writer must also observe the error. Keep the test double safe
  // when a constructor rejects without taking ownership of this destination.
  sink.on('error', () => {});
  return {
    sink,
    get bytes() { return bytes; },
    get waiting() { return !!held; },
    release() {
      released = true;
      if (held) { const write = held; held = undefined; write(); }
    },
    buffer() { return Buffer.concat(chunks); },
  };
}

async function readWorkbook(ExcelJS?: any, buffer?: any) {
  const zip = await JSZip.loadAsync(buffer, {checkCRC32: true});
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  assert(zip.file('xl/workbook.xml'), 'Workbook ZIP member');
  return {zip, workbook};
}

export = {eventually, memorySink, plateau, readWorkbook, wait};
