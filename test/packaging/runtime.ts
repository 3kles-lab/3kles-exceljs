/** Copied as compiled JavaScript into a consumer outside this repository. */
import assert = require('assert');
import fs = require('fs');
import path = require('path');
import stream = require('stream');

async function main(): Promise<void> {
  const name = process.env.EXCELJS_PACKAGE;
  if (!name) throw new Error('EXCELJS_PACKAGE is required');
  const historical = process.argv.includes('--historical');
  const Excel: any = require(name);
  const installedRoot = path.dirname(require.resolve(`${name}/package.json`));
  const JSZip: any = require(require.resolve('jszip', {paths: [installedRoot]}));
  const outputDirectory = path.join(process.cwd(), 'outputs');
  fs.mkdirSync(outputDirectory, {recursive: true});
  assert.strictEqual(Excel, require(`${name}/excel.js`));
  assert.strictEqual(Excel, require(`${name}/lib/exceljs.nodejs.js`));
  assert.strictEqual(Excel.Workbook, require(`${name}/lib/doc/workbook.js`));
  assert.strictEqual(Excel.stream.xlsx.WorkbookWriter,
    require(`${name}/lib/stream/xlsx/workbook-writer.js`));
  if (!historical) {
    assert.strictEqual(Excel, require(`${name}/dist/index.js`));
    assert.strictEqual(Excel.Workbook, require(`${name}/dist/doc/workbook.js`));
    assert.strictEqual(Excel.stream.xlsx.AsyncWorkbookWriter,
      require(`${name}/lib/stream/xlsx/async-workbook-writer.js`));
    assert.strictEqual(Excel.stream.xlsx.AsyncWorkbookWriter,
      require(`${name}/dist/stream/xlsx/async-workbook-writer.js`));
    for (const entry of ['lib/exceljs.bare.js', 'lib/exceljs.browser.js']) {
      assert.strictEqual(require(`${name}/${entry}`).Workbook, Excel.Workbook, entry);
    }
  } else assert.strictEqual(Excel.stream.xlsx.AsyncWorkbookWriter, undefined);

  async function workbookCase(api: any, distribution: string, mode: string): Promise<any> {
    const filename = path.join(outputDirectory, `${distribution}-${mode}.xlsx`);
    const workbook: any = mode === 'document' ? new api.Workbook() :
      new api.stream.xlsx[mode === 'async' ? 'AsyncWorkbookWriter' : 'WorkbookWriter']({
        filename, useStyles: true, useSharedStrings: false,
      });
    workbook.creator = '3KLES package qualification';
    const sheet: any = workbook.addWorksheet('Contract');
    const row: any = sheet.addRow([0, false, 'packaged', new Date('2020-01-02T00:00:00.000Z'),
      {formula: 'SUM(A1,2)', result: 2}, {text: 'reference', hyperlink: 'https://example.invalid'}]);
    row.height = 24;
    row.getCell(4).numFmt = 'yyyy-mm-dd';
    sheet.getRow(3).getCell(2).font = {italic: true};
    sheet.getRow(4).font = {bold: true};
    const last: any = sheet.getRow(10);
    last.getCell(1).value = 'last';
    if (mode === 'async') {
      const pending: Promise<void> = row.commitAsync();
      assert.strictEqual(row.commitAsync(), pending);
      await pending;
      await sheet.getRow(3).commitAsync();
      await sheet.getRow(4).commitAsync();
      await last.commitAsync();
      await sheet.commitAsync();
    } else if (mode === 'legacy') {
      assert.strictEqual(row.commit(), undefined);
      assert.strictEqual(last.commit(), undefined);
      assert.strictEqual(sheet.commit(), undefined);
    }
    const second: any = workbook.addWorksheet('Second');
    const secondRow: any = second.addRow(['second']);
    if (mode === 'async') await secondRow.commitAsync();
    else if (mode === 'legacy') secondRow.commit();
    if (mode === 'document') await workbook.xlsx.writeFile(filename);
    else await workbook.commit();
    const zip: any = await JSZip.loadAsync(fs.readFileSync(filename), {checkCRC32: true});
    const xml: string = await zip.file('xl/worksheets/sheet1.xml').async('string');
    const reader: any = new api.Workbook();
    await reader.xlsx.readFile(filename);
    const read: any = reader.getWorksheet('Contract');
    assert.strictEqual(read.getCell('A1').value, 0);
    assert.strictEqual(read.getCell('B1').value, false);
    assert.strictEqual(read.getCell('C1').value, 'packaged');
    assert.strictEqual(read.getCell('D1').value.toISOString(), '2020-01-02T00:00:00.000Z');
    assert.strictEqual(read.getCell('D1').numFmt, 'yyyy-mm-dd');
    assert.strictEqual(read.getCell('E1').value.formula, 'SUM(A1,2)');
    assert.strictEqual(read.getCell('E1').value.result, 2);
    assert.strictEqual(read.getCell('F1').value.hyperlink, 'https://example.invalid');
    assert.strictEqual(read.getRow(1).height, 24);
    assert.strictEqual(read.getCell('A10').value, 'last');
    assert.strictEqual(reader.getWorksheet('Second').getCell('A1').value, 'second');
    const blankRowBold = !!read.getRow(4).font && read.getRow(4).font.bold === true;
    const nullCellItalic = !!read.getCell('B3').font && read.getCell('B3').font.italic === true;
    if (!historical) {
      assert(blankRowBold && nullCellItalic);
      assert(/<sheetViews>/.test(xml) && /workbookViewId="0"/.test(xml));
      assert(/<c\b[^>]*r="B3"/.test(xml));
      assert(/<row\b[^>]*r="4"[^>]*s="\d+"/.test(xml));
    }
    return {distribution, mode, filename, bytes: fs.statSync(filename).size,
      crc32: true, readback: true, blankRowBold, nullCellItalic, height: 24,
      hasSheetView: /<sheetViews>/.test(xml), worksheets: reader.worksheets.length};
  }

  const cases: any[] = [];
  for (const mode of historical ? ['document', 'legacy'] : ['document', 'legacy', 'async']) {
    cases.push(await workbookCase(Excel, 'native', mode));
  }
  if (!historical) {
    const es5: any = require(`${name}/dist/es5`);
    for (const entry of ['dist/es5/exceljs.bare.js', 'dist/es5/exceljs.browser.js']) {
      assert.strictEqual(require(`${name}/${entry}`).Workbook, es5.Workbook, entry);
    }
    for (const mode of ['document', 'legacy', 'async']) cases.push(await workbookCase(es5, 'es5', mode));
    const failure = Object.assign(new Error('Packaging ENOSPC'), {code: 'ENOSPC'});
    const sink = new stream.Writable({write(chunk, encoding, callback) { callback(failure); }});
    const writer: any = new Excel.stream.xlsx.AsyncWorkbookWriter({stream: sink});
    writer.addWorksheet('Error').addRow(['value']);
    await assert.rejects(writer.commit(), error => error === failure);
    await writer.abort();
    const abortedFilename = path.join(outputDirectory, 'cancelled.xlsx');
    const aborted: any = new Excel.stream.xlsx.AsyncWorkbookWriter({filename: abortedFilename});
    await aborted.addWorksheet('Abort').addRow(['value']).commitAsync();
    await aborted.abort('package qualification');
    await assert.rejects(aborted.commit(), (error: any) => error.name === 'AbortError');
    assert(!fs.existsSync(abortedFilename));
  }
  const csvBook: any = new Excel.Workbook();
  csvBook.addWorksheet('CSV').addRow([42, 'packaged csv']);
  const csvBuffer: Buffer = await csvBook.csv.writeBuffer();
  const csvReader: any = new Excel.Workbook();
  const csvSheet: any = await csvReader.csv.read(stream.Readable.from([csvBuffer]));
  assert.strictEqual(csvSheet.getCell('A1').value, 42);
  assert.strictEqual(csvSheet.getCell('B1').value, 'packaged csv');
  process.stdout.write(JSON.stringify({passed: true, historical, packageName: name,
    installedRoot, node: process.version, identitiesPreserved: true, cases,
    errorAndAbort: !historical, csvRoundTrip: true, historicalLimitationsObserved: historical}) + '\n');
}

main().catch(error => { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 1; });
