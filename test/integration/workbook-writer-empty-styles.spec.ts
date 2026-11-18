import assert = require('assert');
const {Writable} = require('stream');
import JSZip = require('jszip');
const {reproduce} = require('../../tools/qualification/reproduce-empty-styles');

describe('WorkbookWriter empty styled rows (Phase A regression)', function() {
  this.timeout(10000);
  let report;

  before(async function() {
    report = await reproduce({ExcelJS: verquire('exceljs')});
  });

  function streamingCase(name?: any) {
    return report.streaming.cases.find(testCase => testCase.name === name);
  }

  it('preserves a row style even when no cell has been instantiated', function() {
    const result = streamingCase('row-style-only');
    assert.strictEqual(result.rowStylePreserved, true, JSON.stringify(result));
  });

  it('preserves the explicit style of a null cell on an otherwise empty row', function() {
    const result = streamingCase('explicit-null-styled');
    assert.strictEqual(result.cellStylePreserved, true, JSON.stringify(result));
  });

  it('preserves the explicit style of an undefined cell on an otherwise empty row', function() {
    const result = streamingCase('explicit-undefined-styled');
    assert.strictEqual(result.cellStylePreserved, true, JSON.stringify(result));
  });

  it('preserves a row style when its only instantiated cell is null', function() {
    const result = streamingCase('row-style-with-null-cell');
    assert.strictEqual(result.rowStylePreserved, true, JSON.stringify(result));
  });

  it('keeps existing styled values, null cells beside values, heights, and sparse row order', function() {
    ['height-and-row-style', 'null-styled-with-value', 'empty-string-styled', 'zero-styled',
      'false-styled', 'height-and-null-styled'].forEach(name => {
      const result = streamingCase(name);
      assert.strictEqual(result.rowStylePreserved, true, name);
      assert.strictEqual(result.cellStylePreserved, true, name);
    });
    assert.strictEqual(/\bt="str"/.test(streamingCase('empty-string-styled').cellXml), true);
    assert.strictEqual(streamingCase('zero-styled').readback.value, 0);
    assert.strictEqual(streamingCase('false-styled').readback.value, false);
    assert.strictEqual(streamingCase('height-and-row-style').readback.height, 24);
    assert.strictEqual(report.streaming.lastCell, 'last-row');
    assert.strictEqual(report.streaming.zipCrc32Valid, true);
  });
});

describe('Empty style fidelity across document, legacy and async writers', function() {
  this.timeout(10000);
  const styleCases = [
    {font: {bold: true, color: {argb: 'FF123456'}}},
    {border: {bottom: {style: 'thin', color: {argb: 'FF654321'}}}},
    {fill: {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FFFFFF00'}}},
    {alignment: {horizontal: 'center', wrapText: true}},
    {numFmt: '0.000'},
    {protection: {locked: false, hidden: true}},
  ];
  const inheritedStyle = Object.assign({}, ...styleCases);

  for (const mode of ['document', 'legacy', 'async']) {
    it(`preserves row/cell/inherited styles without materializing empty cells (${mode})`, async function() {
      const ExcelJS = verquire('exceljs');
      const chunks = [];
      const sink = new Writable({write(chunk?: any, encoding?: any, callback?: any) { chunks.push(Buffer.from(chunk)); callback(); }});
      let writer;
      if (mode === 'document') writer = new ExcelJS.Workbook();
      else {
        const Constructor = mode === 'async' ? ExcelJS.stream.xlsx.AsyncWorkbookWriter : ExcelJS.stream.xlsx.WorkbookWriter;
        writer = new Constructor({stream: sink, useStyles: true, useSharedStrings: false});
      }
      const sheet = writer.addWorksheet('Styles');
      sheet.getRow(1); // No style, height or cell: must not be materialized into XML.
      const expected = [];
      for (let i = 0; i < styleCases.length; i++) {
        const row = sheet.getRow(i + 2);
        row.style = styleCases[i];
        assert.strictEqual(row.cellCount, 0, 'A row style must not instantiate cells');
        expected.push({number: row.number, style: styleCases[i], rowOnly: true});
        const cellRow = sheet.getRow(i + 20);
        cellRow.getCell(2).style = styleCases[i];
        cellRow.getCell(2).value = null;
        assert.strictEqual(cellRow.hasValues, false, 'Styles must not change hasValues semantics');
        expected.push({number: cellRow.number, style: styleCases[i], rowOnly: false});
      }
      sheet.getColumn(3).style = inheritedStyle;
      const inherited = sheet.getRow(40);
      inherited.getCell(3).value = null;
      const last = sheet.getRow(50);
      last.values = ['last', false, 0, ''];
      if (mode === 'document') chunks.push(Buffer.from(await writer.xlsx.writeBuffer()));
      else await writer.commit();
      const buffer = Buffer.concat(chunks);
      const zip = await JSZip.loadAsync(buffer, {checkCRC32: true});
      const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
      const styles = await zip.file('xl/styles.xml').async('string');
      const read = new ExcelJS.Workbook();
      await read.xlsx.load(buffer);
      const readSheet = read.getWorksheet('Styles');
      assert.strictEqual(/<row\b[^>]*\br="1"(?:\s|>)/.test(xml), false);
      expected.forEach(testCase => {
        const pattern = new RegExp(`<row\\b[^>]*\\br="${testCase.number}"[^>]*?(?:/>|>[\\s\\S]*?</row>)`);
        const rowXml = (xml.match(pattern) || [null])[0];
        assert(rowXml, `Row ${testCase.number} must exist in OOXML`);
        const row = readSheet.getRow(testCase.number);
        const style = testCase.rowOnly ? row.style : row.getCell(2).style;
        Object.keys(testCase.style).forEach(key => assert.deepStrictEqual(style[key], testCase.style[key]));
        if (testCase.rowOnly) assert.strictEqual(/<c\b/.test(rowXml), false, 'No cells added for row styles');
        else assert(new RegExp(`<c\\b[^>]*\\br="B${testCase.number}"[^>]*\\bs="[1-9]`).test(rowXml));
      });
      assert(/<c\b[^>]*\br="C40"[^>]*\bs="[1-9]/.test(xml), 'Explicit inherited empty cell retained');
      Object.keys(inheritedStyle).forEach(key => {
        assert.deepStrictEqual(readSheet.getCell('C40').style[key], inheritedStyle[key]);
      });
      assert(styles.includes('cellXfs'));
      assert.strictEqual(readSheet.getCell('A50').value, 'last');
      assert.strictEqual(readSheet.getCell('B50').value, false);
      assert.strictEqual(readSheet.getCell('C50').value, 0);
      assert(/<c\b[^>]*\br="D50"/.test(xml), 'An explicit empty string keeps its cell in XML');
      if (mode !== 'document') assert(/<c\b[^>]*\br="D50"[^>]*\bt="str"/.test(xml));
    });
  }
});
