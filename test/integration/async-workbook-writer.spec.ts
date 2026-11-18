// Contract tests run with the qualification toolchain (Node >=18.18).
/* eslint node/no-unsupported-features/node-builtins: ["error", {"version": ">=18.18"}] */
// Serial row commits and serial cleanup are the behavior under test.
/* eslint-disable no-await-in-loop */
import assert = require('assert');
import fs = require('fs');
import os = require('os');
import path = require('path');
const {Readable} = require('stream');
const {eventually, memorySink, plateau, readWorkbook, wait} = require('../utils/async-writer-test-utils');

const ExcelJS = verquire('exceljs');

describe('AsyncWorkbookWriter public contract', function() {
  this.timeout(15000);
  const writers = [];
  const temporaryDirectories = [];

  function Writer() {
    assert.strictEqual(typeof ExcelJS.stream.xlsx.AsyncWorkbookWriter, 'function',
      'The additive async constructor must be exported');
    return ExcelJS.stream.xlsx.AsyncWorkbookWriter;
  }

  function create(options: any = {}, destination: any = memorySink()) {
    const Constructor = Writer();
    const writer = new Constructor({stream: destination.sink, useStyles: true, ...options});
    writers.push(writer);
    return {writer, destination};
  }

  function temporaryFile(name?: any) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'exceljs-async-contract-'));
    temporaryDirectories.push(directory);
    return path.join(directory, name);
  }

  afterEach(async function() {
    while (writers.length) {
      const writer = writers.pop();
      await writer.abort().catch(() => {});
    }
    while (temporaryDirectories.length) {
      const directory = temporaryDirectories.pop();
      // Only files created in this test-owned directory are removed.
      for (const name of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, name));
      fs.rmdirSync(directory);
    }
  });

  it('is additive and leaves the legacy row/worksheet commits synchronous', async function() {
    Writer();
    const legacy = new ExcelJS.stream.xlsx.WorkbookWriter();
    const sheet = legacy.addWorksheet('Legacy');
    const first = sheet.addRow(['first']);
    assert.strictEqual(first.commit(), undefined);
    sheet.addRow(['second']);
    assert.strictEqual(first.commit(), undefined);
    assert.strictEqual(sheet.commit(), undefined);
    assert.strictEqual(sheet.commit(), undefined);
    assert.strictEqual(await legacy.commit(), legacy);
    const {workbook} = await readWorkbook(ExcelJS, legacy.stream.toBuffer());
    assert.strictEqual(workbook.getWorksheet('Legacy').getCell('A2').value, 'second');
  });

  it('rejects missing, ambiguous, non-Writable and already closed destinations without taking ownership', function() {
    const Constructor = Writer();
    const destination = memorySink();
    const filename = temporaryFile('unused.xlsx');
    assert.throws(() => new Constructor(), TypeError);
    assert.throws(() => new Constructor({}), TypeError);
    assert.throws(() => new Constructor({stream: destination.sink, filename}), TypeError);
    assert.throws(() => new Constructor({stream: new Readable()}), TypeError);
    assert.strictEqual(destination.sink.destroyed, false);
    assert.strictEqual(fs.existsSync(filename), false);
    destination.sink.destroy();
    assert.throws(() => new Constructor({stream: destination.sink}), TypeError);
  });

  for (const count of [0, 1, 10]) {
    it(`writes ${count} rows and closes the final sheet automatically`, async function() {
      const {writer, destination} = create();
      const sheet = writer.addWorksheet('Data');
      for (let i = 0; i < count; i++) await sheet.addRow([i, false, `row-${i}`]).commitAsync();
      const committed = writer.commit();
      assert.strictEqual(writer.commit(), committed, 'The final commit promise is memoized');
      assert.strictEqual(await committed, undefined);
      assert.strictEqual(writer.commit(), committed);
      assert.strictEqual(destination.sink.writableFinished, true);
      const {workbook, zip} = await readWorkbook(ExcelJS, destination.buffer());
      const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
      assert.strictEqual((xml.match(/<row\b/g) || []).length, count);
      if (count) assert.strictEqual(workbook.getWorksheet('Data').getCell(`C${count}`).value, `row-${count - 1}`);
    });
  }

  it('finishes a workbook without any worksheet', async function() {
    const {writer, destination} = create();
    await writer.commit();
    const {workbook} = await readWorkbook(ExcelJS, destination.buffer());
    assert.strictEqual(workbook.worksheets.length, 0);
  });

  it('commits sparse rows in order without shifting a long gap', async function() {
    this.timeout(3000);
    const {writer, destination} = create();
    const sheet = writer.addWorksheet('Sparse');
    const distant = sheet.getRow(16000);
    distant.getCell(1).value = 'distant';
    const first = sheet.getRow(2);
    first.getCell(1).value = 'merged';
    sheet.mergeCells('A2:A3');
    const last = sheet.addRow(['last']);
    assert.strictEqual(last.number, 16001);
    assert.strictEqual(sheet.lastRow, last);

    const visited: number[] = [];
    sheet.eachRow((row, number) => visited.push(number));
    assert.deepStrictEqual(visited, [2, 3, 16000, 16001]);
    await first.commitAsync();
    assert.strictEqual(sheet.findRow(2), undefined);
    assert.strictEqual(sheet.findRow(16000), distant);
    await distant.commitAsync();
    await first.commitAsync();
    assert.strictEqual(sheet.findRow(16001), last);
    await writer.commit();

    const {workbook, zip} = await readWorkbook(ExcelJS, destination.buffer());
    const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
    assert.deepStrictEqual(Array.from(xml.matchAll(/<row r="(\d+)"/g), match => Number(match[1])), [2, 3, 16000, 16001]);
    assert.strictEqual(workbook.getWorksheet('Sparse').getCell('A3').master.value, 'merged');
    assert.strictEqual(workbook.getWorksheet('Sparse').getCell('A16000').value, 'distant');
    assert.strictEqual(workbook.getWorksheet('Sparse').getCell('A16001').value, 'last');
  });

  it('memoizes an in-flight row and rejects a different concurrent operation without enqueuing it', async function() {
    const {writer, destination} = create();
    const sheet = writer.addWorksheet('Order');
    const first = sheet.addRow(['first']);
    const second = sheet.addRow(['second']);
    const pending = first.commitAsync();
    assert.strictEqual(first.commitAsync(), pending);
    await assert.rejects(second.commitAsync(), {code: 'ERR_XLSX_WRITE_IN_PROGRESS'});
    await assert.rejects(sheet.commitAsync(), {code: 'ERR_XLSX_WRITE_IN_PROGRESS'});
    await assert.rejects(writer.commit(), {code: 'ERR_XLSX_WRITE_IN_PROGRESS'});
    await pending;
    await first.commitAsync();
    assert.strictEqual(sheet.findRow(second.number), second, 'An old committed row must not commit a new one');
    await second.commitAsync();
    const sheetCommit = sheet.commitAsync();
    assert.strictEqual(sheet.commitAsync(), sheetCommit);
    await sheetCommit;
    assert.strictEqual(sheet.commitAsync(), sheetCommit);
    await writer.commit();
    const {workbook} = await readWorkbook(ExcelJS, destination.buffer());
    assert.strictEqual(workbook.getWorksheet('Order').getCell('A2').value, 'second');
  });

  it('rejects synchronous commit aliases before mutation and still permits the async call', async function() {
    const {writer, destination} = create();
    const sheet = writer.addWorksheet('Async');
    const row = sheet.addRow(['kept']);
    assert.throws(() => row.commit(), {code: 'ERR_XLSX_ASYNC_COMMIT_REQUIRED'});
    assert.throws(() => row.getCell(1).worksheet.getRow(1).commit(), {code: 'ERR_XLSX_ASYNC_COMMIT_REQUIRED'});
    assert.throws(() => sheet.commit(), {code: 'ERR_XLSX_ASYNC_COMMIT_REQUIRED'});
    assert.strictEqual(sheet.findRow(1), row);
    await row.commitAsync();
    await writer.commit();
    const {workbook} = await readWorkbook(ExcelJS, destination.buffer());
    assert.strictEqual(workbook.getWorksheet('Async').getCell('A1').value, 'kept');
  });

  it('creates the next worksheet only after the previous worksheet entry and annexes finish', async function() {
    const {writer, destination} = create();
    const first = writer.addWorksheet('First');
    await first.addRow(['one']).commitAsync();
    assert.throws(() => writer.addWorksheet('Too early'), {code: 'ERR_XLSX_WORKSHEET_ORDER'});
    const pending = first.commitAsync();
    assert.throws(() => writer.addWorksheet('Still early'));
    await pending;
    const second = writer.addWorksheet('Second');
    await second.addRow(['two']).commitAsync();
    await second.commitAsync();
    await writer.commit();
    assert.throws(() => writer.addWorksheet('Finalized'), {code: 'ERR_XLSX_WRITER_FINALIZED'});
    const {workbook} = await readWorkbook(ExcelJS, destination.buffer());
    assert.deepStrictEqual(workbook.worksheets.map(sheet => sheet.name), ['First', 'Second']);
    assert.strictEqual(workbook.getWorksheet('Second').getCell('A1').value, 'two');
  });

  it('holds the producer under downstream pressure, plateaus for 500ms, then resumes without row loss', async function() {
    const destination = memorySink({gated: true});
    const {writer} = create({zip: {zlib: {level: 0}}}, destination);
    const sheet = writer.addWorksheet('Pressure');
    let produced = 0;
    const producing = (async () => {
      for (let i = 1; i <= 8192; i++) {
        await sheet.addRow(Array.from({length: 12}, (_, column) => `${i}:${column}`.padEnd(80, 'x'))).commitAsync();
        produced++;
      }
    })();
    // Attach a rejection handler before any injected cancellation in cleanup.
    producing.catch(() => {});
    try {
      await eventually(() => destination.waiting && produced > 0, 'The sink must receive a gated write');
      const blocked = await plateau(() => produced);
      const before: any = {readable: sheet.stream.readableLength, writable: sheet.stream.writableLength};
      assert(blocked < 8192, 'The producer must stop before all rows are generated');
      await wait(500);
      assert.strictEqual(produced, blocked);
      assert.strictEqual(destination.bytes, 0);
      assert.strictEqual(sheet.stream.readableLength, before.readable);
      assert.strictEqual(sheet.stream.writableLength, before.writable);
      assert(before.readable <= 262144 + 65536);
      assert(before.writable <= 262144 + 65536);
      destination.release();
      await producing;
      await writer.commit();
      const {workbook} = await readWorkbook(ExcelJS, destination.buffer());
      assert.strictEqual(workbook.getWorksheet('Pressure').rowCount, 8192);
      assert.strictEqual(workbook.getWorksheet('Pressure').getCell('L8192').value, '8192:11'.padEnd(80, 'x'));
    } finally {
      destination.release();
      await writer.abort().catch(() => {});
      await producing.catch(() => {});
    }
  });

  it('copies large Unicode XML into fragments no larger than 64KiB without retaining a giant backing store', async function() {
    const {writer, destination} = create({zip: {zlib: {level: 0}}});
    const sheet = writer.addWorksheet('Large');
    const writes = [];
    const original = sheet.stream.write.bind(sheet.stream);
    sheet.stream.write = (chunk, ...args) => {
      assert(Buffer.isBuffer(chunk), 'The bounded transport accepts owned byte fragments');
      writes.push({length: chunk.length, backing: chunk.buffer.byteLength});
      return original(chunk, ...args);
    };
    // Keep every cell below Excel's 32767 UTF-16 character limit; the row as
    // a whole is large enough to exercise many owned transport fragments.
    const value = 'é🙂<&>'.repeat(5000);
    await sheet.addRow(Array.from({length: 12}, () => value)).commitAsync();
    await writer.commit();
    assert(writes.length > 10, 'The large line must have been fragmented');
    assert(writes.every(write => write.length > 0 && write.length <= 65536));
    assert(writes.every(write => write.backing <= 65536), 'No fragment may retain a full row backing buffer');
    const {workbook} = await readWorkbook(ExcelJS, destination.buffer());
    assert.strictEqual(workbook.getWorksheet('Large').getCell('A1').value, value);
    assert.strictEqual(workbook.getWorksheet('Large').getCell('L1').value, value);
  });

  it('writes large footer metadata, comments and hyperlink relations after the main worksheet', async function() {
    const {writer, destination} = create({zip: {zlib: {level: 0}}});
    const sheet = writer.addWorksheet('Metadata', {views: [{state: 'frozen', ySplit: 1}]});
    sheet.getCell('A1').value = {text: 'Example', hyperlink: 'https://example.com/a?b=1&c=2'};
    sheet.getCell('B1').value = 42;
    sheet.getCell('B1').note = 'note-🙂'.repeat(40);
    for (let column = 3; column <= 1000; column++) {
      const cell = sheet.getRow(1).getCell(column);
      cell.value = column;
      cell.note = `note-${column}-🙂`.repeat(40);
    }
    sheet.getCell('A1').dataValidation = {type: 'list', allowBlank: true, formulae: ['"a,b,c"']};
    // Generate a large, valid footer from separate validation records instead
    // of exceeding Excel's 255-character header/footer text limit.
    for (let number = 2; number <= 5000; number++) {
      sheet.dataValidations.add(`A${number}`, {type: 'whole', operator: 'between', formulae: [number, number + 1]});
    }
    sheet.headerFooter.oddFooter = 'Footer 🙂';
    await sheet.getRow(1).commitAsync();
    await sheet.commitAsync();
    const next = writer.addWorksheet('After metadata');
    await next.addRow(['last']).commitAsync();
    await writer.commit();
    const {zip, workbook} = await readWorkbook(ExcelJS, destination.buffer());
    const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
    const rels = await zip.file('xl/worksheets/_rels/sheet1.xml.rels').async('string');
    const comments = await zip.file('xl/comments1.xml').async('string');
    assert(Buffer.byteLength(xml) > 262144, 'The real worksheet footer must exceed the transport HWM');
    assert(Buffer.byteLength(comments) > 262144, 'The separate comments part must exceed the transport HWM');
    assert(xml.includes('dataValidations'));
    assert(xml.includes('legacyDrawing'));
    assert(rels.includes('hyperlink'));
    assert(rels.includes('comments1.xml'));
    assert(comments.includes('note-'));
    assert.strictEqual(workbook.getWorksheet('Metadata').getCell('A1').value.hyperlink,
      'https://example.com/a?b=1&c=2');
    assert.strictEqual(workbook.getWorksheet('Metadata').getCell('B1').note, 'note-🙂'.repeat(40));
    assert.strictEqual(workbook.getWorksheet('Metadata').getRow(1).getCell(1000).note, 'note-1000-🙂'.repeat(40));
    assert.strictEqual(workbook.getWorksheet('Metadata').headerFooter.oddFooter, sheet.headerFooter.oddFooter);
    assert.strictEqual(workbook.getWorksheet('After metadata').getCell('A1').value, 'last');
  });

  it('fragments a large column header before writing rows', async function() {
    const {writer, destination} = create({zip: {zlib: {level: 0}}});
    const sheet = writer.addWorksheet('Columns');
    sheet.columns = Array.from({length: 12000}, (_, i) => ({key: `c${i}`, width: 10 + (i % 2)}));
    const writes = [];
    const original = sheet.stream.write.bind(sheet.stream);
    sheet.stream.write = (chunk, ...args) => {
      writes.push({bytes: chunk.length, backing: chunk.buffer && chunk.buffer.byteLength});
      return original(chunk, ...args);
    };
    await sheet.addRow(['last']).commitAsync();
    await writer.commit();
    assert(writes.every(chunk => chunk.bytes <= 65536 && chunk.backing <= 65536));
    const {zip, workbook} = await readWorkbook(ExcelJS, destination.buffer());
    const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
    const columns = xml.match(/<cols>[\s\S]*?<\/cols>/)[0];
    assert(Buffer.byteLength(columns) > 262144);
    assert.strictEqual(workbook.getWorksheet('Columns').getColumn(12000).width, 11);
    assert.strictEqual(workbook.getWorksheet('Columns').getCell('A1').value, 'last');
  });

  it('does not resolve workbook commit before the destination final callback', async function() {
    const destination = memorySink({finalDelay: 80});
    const {writer} = create({}, destination);
    await writer.addWorksheet('Finish').addRow(['complete']).commitAsync();
    let finished = false;
    const committed = writer.commit().then(() => { finished = true; });
    await wait(20);
    assert.strictEqual(finished, false);
    await committed;
    assert.strictEqual(destination.sink.writableFinished, true);
  });

  it('treats a serialization exception as fatal and preserves its identity', async function() {
    const {writer} = create();
    const sheet = writer.addWorksheet('Serialization');
    const row = sheet.addRow(['cannot serialize']);
    const failure = new Error('Injected row serializer failure');
    Object.defineProperty(row, 'model', {get() { throw failure; }});
    await assert.rejects(row.commitAsync(), error => error === failure);
    await assert.rejects(writer.commit(), error => error === failure);
    await writer.abort();
  });

  for (const code of ['ENOSPC', 'EPIPE']) {
    it(`preserves the first ${code} error and rejects future commits with the same object`, async function() {
      const failure = Object.assign(new Error(`injected ${code}`), {code});
      const destination = memorySink({error: failure});
      const {writer} = create({}, destination);
      const sheet = writer.addWorksheet('Fault');
      const row = sheet.addRow(['not successful']);
      await assert.rejects(async () => { await row.commitAsync(); await writer.commit(); }, error => error === failure);
      await assert.rejects(writer.commit(), error => error === failure);
      await assert.rejects(sheet.commitAsync(), error => error === failure);
      await writer.abort();
      assert.strictEqual(destination.sink.destroyed, true);
    });
  }

  it('rejects silent premature close rather than leaving the commit pending', async function() {
    const destination = memorySink({prematureClose: true});
    const {writer} = create({}, destination);
    const sheet = writer.addWorksheet('Closed');
    const started = Date.now();
    await assert.rejects(async () => {
      await sheet.addRow(['value']).commitAsync();
      await writer.commit();
    }, {code: 'ERR_STREAM_PREMATURE_CLOSE'});
    assert(Date.now() - started < 1000);
  });

  it('aborts a blocked producer, memoizes cleanup and rejects its pending commit', async function() {
    const destination = memorySink({gated: true});
    const {writer} = create({zip: {zlib: {level: 0}}}, destination);
    const sheet = writer.addWorksheet('Abort');
    const row = sheet.addRow(['x'.repeat(8 * 1024 * 1024)]);
    const pending = row.commitAsync();
    const rejected = assert.rejects(pending, error => error.name === 'AbortError' && error.code === 'ABORT_ERR' && error.cause === 'stop');
    await eventually(() => destination.waiting, 'Sink must block before cancellation');
    const started = Date.now();
    const aborted = writer.abort('stop');
    assert.strictEqual(writer.abort('ignored duplicate'), aborted);
    await rejected;
    await aborted;
    assert(Date.now() - started < 1000);
    await assert.rejects(writer.commit(), {code: 'ABORT_ERR'});
  });

  it('refuses a signal already aborted without destroying the supplied output', function() {
    const Constructor = Writer();
    const destination = memorySink();
    const controller = new AbortController();
    controller.abort('already stopped');
    assert.throws(() => new Constructor({stream: destination.sink, signal: controller.signal}),
      error => error.name === 'AbortError' && error.code === 'ABORT_ERR' && error.cause === 'already stopped');
    assert.strictEqual(destination.sink.destroyed, false);
    destination.sink.destroy();
  });

  it('observes signal cancellation during a pending write', async function() {
    const controller = new AbortController();
    const destination = memorySink({gated: true});
    const {writer} = create({signal: controller.signal, zip: {zlib: {level: 0}}}, destination);
    const pending = writer.addWorksheet('Signal').addRow(['x'.repeat(8 * 1024 * 1024)]).commitAsync();
    const rejection = assert.rejects(pending, {code: 'ABORT_ERR'});
    await eventually(() => destination.waiting, 'Sink must block before abort signal');
    controller.abort('signal stopped');
    await rejection;
    await writer.abort();
  });

  it('creates filename exclusively, preserves EEXIST and removes only a newly created partial file', async function() {
    const Constructor = Writer();
    const existing = temporaryFile('existing.xlsx');
    fs.writeFileSync(existing, 'existing content');
    const refused = new Constructor({filename: existing});
    writers.push(refused);
    await assert.rejects(refused.commit(), {code: 'EEXIST'});
    await refused.abort();
    assert.strictEqual(fs.readFileSync(existing, 'utf8'), 'existing content');

    const partial = temporaryFile('partial.xlsx');
    const writer = new Constructor({filename: partial});
    writers.push(writer);
    const creating = writer.addWorksheet('Partial').addRow(['value']).commitAsync();
    await creating;
    await writer.abort('cancel file');
    assert.strictEqual(fs.existsSync(partial), false);
  });

  it('leaves a successfully completed filename intact after abort', async function() {
    const Constructor = Writer();
    const filename = temporaryFile('complete.xlsx');
    const writer = new Constructor({filename});
    writers.push(writer);
    await writer.addWorksheet('Complete').addRow(['valid']).commitAsync();
    await writer.commit();
    await writer.abort('too late');
    assert.strictEqual(fs.existsSync(filename), true);
    assert.strictEqual(writer.stream.closed, true);
    const {workbook} = await readWorkbook(ExcelJS, fs.readFileSync(filename));
    assert.strictEqual(workbook.getWorksheet('Complete').getCell('A1').value, 'valid');
  });

  it('waits for a pending filename open during immediate abort and leaves no late partial file', async function() {
    const Constructor = Writer();
    const filename = temporaryFile('aborted-before-open.xlsx');
    const writer = new Constructor({filename});
    writers.push(writer);
    await writer.abort('before open');
    assert.strictEqual(writer.stream.closed, true);
    assert.strictEqual(fs.existsSync(filename), false);
    await wait(30);
    assert.strictEqual(fs.existsSync(filename), false, 'A late open callback must not recreate the aborted output');
    await assert.rejects(writer.commit(), {code: 'ABORT_ERR'});
  });

  it('does not unlink a replacement file detected at the owned filename during cleanup', async function() {
    const Constructor = Writer();
    const filename = temporaryFile('replacement.xlsx');
    const moved = path.join(path.dirname(filename), 'original-moved.xlsx');
    const writer = new Constructor({filename});
    writers.push(writer);
    await writer.addWorksheet('Owned').addRow(['original']).commitAsync();
    fs.renameSync(filename, moved);
    fs.writeFileSync(filename, 'replacement belongs to another owner');
    await assert.rejects(writer.abort('cancel'), {code: 'ERR_XLSX_OUTPUT_REPLACED'});
    assert.strictEqual(fs.readFileSync(filename, 'utf8'), 'replacement belongs to another owner');
  });

  it('supports shared strings and independent simultaneous workbooks without changing the default ZIP mode', async function() {
    const first = create({useSharedStrings: true});
    const second = create({useStyles: false});
    const a = first.writer.addWorksheet('A');
    const b = second.writer.addWorksheet('B');
    await Promise.all([a.addRow(['repeated', 'repeated']).commitAsync(), b.addRow([0, false]).commitAsync()]);
    await Promise.all([first.writer.commit(), second.writer.commit()]);
    const readA = await readWorkbook(ExcelJS, first.destination.buffer());
    const readB = await readWorkbook(ExcelJS, second.destination.buffer());
    assert(readA.zip.file('xl/sharedStrings.xml'));
    assert.strictEqual(readA.workbook.getWorksheet('A').getCell('B1').value, 'repeated');
    assert.strictEqual(readB.workbook.getWorksheet('B').getCell('A1').value, 0);
    assert.strictEqual(readB.workbook.getWorksheet('B').getCell('B1').value, false);
  });
});
