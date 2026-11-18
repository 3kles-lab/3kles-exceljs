// Additional phase D coverage; output buffers are deliberately separate from file budgets.
/* eslint node/no-unsupported-features/node-builtins: ["error", {"version": ">=18.18"}] */
/* eslint-disable no-await-in-loop */
import assert = require('assert');
import fs = require('fs');
import os = require('os');
import path = require('path');
const {Writable} = require('stream');
import JSZip = require('jszip');

const ExcelJS = verquire('exceljs');

function outputBuffer() {
  const chunks = [];
  return {
    stream: new Writable({write(chunk?: any, encoding?: any, callback?: any) { chunks.push(Buffer.from(chunk)); callback(); }}),
    bytes: () => Buffer.concat(chunks),
  };
}

async function read(bytes?: any) {
  const zip = await JSZip.loadAsync(bytes, {checkCRC32: true});
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  return {zip, workbook};
}

describe('AsyncWorkbookWriter additional qualification', function() {
  this.timeout(10000);
  const writers = [];
  const directories = [];

  function create(options?: any) {
    const writer = new ExcelJS.stream.xlsx.AsyncWorkbookWriter(options);
    writers.push(writer);
    return writer;
  }

  function temporaryDirectory() {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'exceljs-phase-d-'));
    directories.push(directory);
    return directory;
  }

  afterEach(async function() {
    while (writers.length) await writers.pop().abort().catch(() => {});
    while (directories.length) {
      const directory = directories.pop();
      for (const name of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, name));
      fs.rmdirSync(directory);
    }
  });

  for (const useSharedStrings of [false, true]) {
    for (const useStyles of [false, true]) {
      it(`preserves repeated, unique and large Unicode values with sharedStrings=${useSharedStrings}, styles=${useStyles}`,
        async function() {
          const output = outputBuffer();
          const writer = create({stream: output.stream, useSharedStrings, useStyles});
          const sheet = writer.addWorksheet('Mixed');
          const large = 'é🙂<>&'.repeat(3200); // 19200 UTF-16 units, below Excel's cell limit.
          for (let i = 1; i <= 128; i++) {
            const row = sheet.addRow([`unique-${i}`, 'repeat-value', null, 0, false, i % 37 ? `small-${i}` : large]);
            row.getCell(1).font = {bold: true};
            row.getCell(4).numFmt = '0.000';
            await row.commitAsync();
          }
          await writer.commit();
          const {zip, workbook} = await read(output.bytes());
          const actual = workbook.getWorksheet('Mixed');
          assert.strictEqual(actual.rowCount, 128);
          for (let i = 1; i <= 128; i++) {
            const row = actual.getRow(i);
            assert.strictEqual(row.getCell(1).value, `unique-${i}`);
            assert.strictEqual(row.getCell(2).value, 'repeat-value');
            assert.strictEqual(row.getCell(3).value, null);
            assert.strictEqual(row.getCell(4).value, 0);
            assert.strictEqual(row.getCell(5).value, false);
            assert.strictEqual(row.getCell(6).value, i % 37 ? `small-${i}` : large);
          }
          const {font} = actual.getCell('A1');
          assert.strictEqual(!!(font && font.bold), useStyles);
          assert.strictEqual(actual.getCell('D128').numFmt === '0.000', useStyles);
          const sheetXml = await zip.file('xl/worksheets/sheet1.xml').async('string');
          if (useSharedStrings) {
            const strings = await zip.file('xl/sharedStrings.xml').async('string');
            assert.strictEqual((strings.match(/<t>repeat-value<\/t>/g) || []).length, 1);
            assert.match(sheetXml, /t="s"/);
          } else {
            assert.strictEqual(zip.file('xl/sharedStrings.xml'), null);
            assert.strictEqual((sheetXml.match(/<v>repeat-value<\/v>/g) || []).length, 128);
          }
          if (!useStyles) assert(!/\bs="[1-9]\d*"/.test(sheetXml), 'Styles must stay disabled');
        });
    }
  }

  it('preserves sparse row numbers and per-sheet shared string overrides in sequential sheets', async function() {
    const output = outputBuffer();
    const writer = create({stream: output.stream, useSharedStrings: true, useStyles: true});
    const first = writer.addWorksheet('Inline', {useSharedStrings: false});
    first.addRow(['first']);
    first.getRow(9).font = {bold: true};
    first.getRow(100).getCell('A').value = null;
    const last = first.getRow(1001);
    last.getCell('Z').value = 'sparse-tail';
    await last.commitAsync();
    await first.commitAsync();
    const second = writer.addWorksheet('Shared', {useSharedStrings: true});
    await second.addRow(['repeated', 'repeated']).commitAsync();
    await second.commitAsync();
    await writer.commit();
    const {zip, workbook} = await read(output.bytes());
    const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
    assert.deepStrictEqual([...xml.matchAll(/<row\b[^>]*\br="(\d+)"/g)].map(match => Number(match[1])), [1, 9, 1001]);
    assert(!/t="s"/.test(xml));
    assert.match(await zip.file('xl/worksheets/sheet2.xml').async('string'), /t="s"/);
    assert.strictEqual(workbook.getWorksheet('Inline').getCell('Z1001').value, 'sparse-tail');
    assert.strictEqual(workbook.getWorksheet('Inline').getRow(9).font.bold, true);
    assert.strictEqual(workbook.getWorksheet('Shared').getCell('B1').value, 'repeated');
  });

  it('propagates a real missing media file and removes its owned partial output', async function() {
    const directory = temporaryDirectory();
    const filename = path.join(directory, 'output.xlsx');
    const writer = create({filename});
    const image = writer.addImage({filename: path.join(directory, 'missing.png'), extension: 'png'});
    const sheet = writer.addWorksheet('Missing media');
    sheet.addBackgroundImage(image);
    await sheet.addRow(['before-media']).commitAsync();
    let original;
    await assert.rejects(writer.commit(), error => { original = error; return error.code === 'ENOENT'; });
    await assert.rejects(writer.commit(), error => error === original);
    await writer.abort();
    assert.strictEqual(fs.existsSync(filename), false);
    assert.strictEqual(writer._tracked.size, 0);
    assert.strictEqual(writer._failureListeners.size, 0);
  });

  it('rejects a silently interrupted media ReadStream and cleans the complete export', async function() {
    const directory = temporaryDirectory();
    const filename = path.join(directory, 'output.xlsx');
    const media = path.join(directory, 'source.png');
    fs.writeFileSync(media, Buffer.alloc(128 * 1024, 1));
    const writer = create({filename});
    const image = writer.addImage({filename: media, extension: 'png'});
    const sheet = writer.addWorksheet('Interrupted media');
    sheet.addBackgroundImage(image);
    await sheet.addRow(['before-source-close']).commitAsync();
    const {createReadStream} = fs;
    fs.createReadStream = function(input?: any, ...args: any[]) {
      const source = createReadStream.call(this, input, ...args);
      if (input === media) process.nextTick(() => source.destroy());
      return source;
    };
    try {
      await assert.rejects(writer.commit(), {code: 'ERR_STREAM_PREMATURE_CLOSE'});
      await writer.abort();
      assert.strictEqual(fs.existsSync(filename), false);
      assert.strictEqual(writer._tracked.size, 0);
      assert.strictEqual(writer._failureListeners.size, 0);
    } finally {
      fs.createReadStream = createReadStream;
    }
  });

  it('qualifies document and buffered async outputs separately without applying a file-stream memory budget', async function() {
    const document = new ExcelJS.Workbook();
    const normal = document.addWorksheet('Buffered');
    const output = outputBuffer();
    const writer = create({stream: output.stream, useSharedStrings: false});
    const streamed = writer.addWorksheet('Buffered');
    const expected = [];
    for (let i = 1; i <= 32; i++) {
      const values = [`unique-${i}`, `${i}:`.padEnd(4096, 'x'), 0, false];
      expected.push(values);
      normal.addRow(values);
      await streamed.addRow(values).commitAsync();
    }
    const documentBytes = await document.xlsx.writeBuffer();
    await writer.commit();
    const buffers = [documentBytes, output.bytes()];
    assert(buffers.every(bytes => bytes.length > 1000));
    for (const bytes of buffers) {
      const {workbook} = await read(bytes);
      const sheet = workbook.getWorksheet('Buffered');
      assert.strictEqual(sheet.rowCount, expected.length);
      expected.forEach((values, i) => assert.deepStrictEqual(sheet.getRow(i + 1).values.slice(1), values));
    }
    // Both results intentionally retain their complete ZIP in memory. No O(1)
    // output guarantee is inferred from these finite fidelity round-trips.
  });
});
