import assert = require('assert');
import fs = require('fs');
import path = require('path');
const {memorySink, readWorkbook} = require('../utils/async-writer-test-utils');

const ExcelJS = verquire('exceljs');
const date = new Date('2026-11-17T12:34:56.000Z');

async function fixture(asyncWriter?: any, populate?: any) {
  const destination = memorySink();
  const Constructor = asyncWriter ? ExcelJS.stream.xlsx.AsyncWorkbookWriter : ExcelJS.stream.xlsx.WorkbookWriter;
  const writer = new Constructor({stream: destination.sink, useStyles: true, useSharedStrings: false});
  const commitSheet = sheet => {
    if (asyncWriter) return sheet.commitAsync();
    sheet.commit();
    return Promise.resolve();
  };
  try {
    await populate(writer, commitSheet);
    await writer.commit();
    return await readWorkbook(ExcelJS, destination.buffer());
  } finally {
    if (asyncWriter) await writer.abort().catch(() => {});
    else { writer.zip.abort(); writer.zip.destroy(); }
    destination.sink.destroy();
  }
}

function xmlCell(xml?: any, address?: any) {
  return (xml.match(new RegExp(`<c\\b[^>]*\\br="${address}"[^>]*(?:/>|>[\\s\\S]*?</c>)`)) || [null])[0];
}

describe('AsyncWorkbookWriter fidelity against the legacy writer', function() {
  this.timeout(5000);

  it('preserves scalar types, cached zero/false formulas, dates, rich text and errors', async () => {
    const populate = async (writer, commitSheet) => {
      const sheet = writer.addWorksheet('Types');
      const row = sheet.addRow([0, false, '', date,
        {richText: [{font: {bold: true}, text: 'bold '}, {text: 'normal 🙂'}]},
        {error: '#DIV/0!'}, {formula: '1-1', result: 0},
        {formula: '1=2', result: false}, {formula: '1+1', result: 2},
        {formula: 'DATE(2026,11,17)', result: date}]);
      row.getCell(4).numFmt = 'yyyy-mm-dd hh:mm:ss';
      row.getCell(10).numFmt = 'yyyy-mm-dd hh:mm:ss';
      await commitSheet(sheet);
    };
    const legacy = await fixture(false, populate);
    const current = await fixture(true, populate);
    const oldSheet = legacy.workbook.getWorksheet('Types');
    const sheet = current.workbook.getWorksheet('Types');
    const xml = await current.zip.file('xl/worksheets/sheet1.xml').async('string');
    const oldXml = await legacy.zip.file('xl/worksheets/sheet1.xml').async('string');
    for (const address of ['A1', 'B1', 'C1', 'D1', 'E1', 'F1', 'G1', 'H1', 'I1', 'J1']) {
      assert.deepStrictEqual(sheet.getCell(address).value, oldSheet.getCell(address).value, address);
      assert.strictEqual(xmlCell(xml, address), xmlCell(oldXml, address), `${address} OOXML`);
    }
    assert.strictEqual(sheet.getCell('A1').value, 0);
    assert.strictEqual(sheet.getCell('B1').value, false);
    assert.strictEqual(sheet.getCell('D1').value.toISOString(), date.toISOString());
    assert.strictEqual(sheet.getCell('J1').result.toISOString(), date.toISOString());
    assert.deepStrictEqual(sheet.getCell('E1').value.richText,
      [{font: {bold: true}, text: 'bold '}, {text: 'normal 🙂'}]);
    assert.deepStrictEqual(sheet.getCell('F1').value, {error: '#DIV/0!'});
    assert.strictEqual(sheet.getCell('G1').formula, '1-1');
    assert.strictEqual(sheet.getCell('G1').result, 0);
    assert.strictEqual(sheet.getCell('H1').result, false);
    assert.deepStrictEqual(sheet.getCell('G1').value, {formula: '1-1', result: 0});
    assert.deepStrictEqual(sheet.getCell('H1').value, {formula: '1=2', result: false});
    assert.strictEqual(sheet.getCell('I1').result, 2);
    // Both the written string type and its empty readback are preserved (RD-01).
    assert(/\bt="str"/.test(xmlCell(xml, 'C1')));
    assert(/<v(?:\s*\/>|><\/v>)/.test(xmlCell(xml, 'C1')));
    assert.strictEqual(sheet.getCell('C1').value, '');
    assert(/<v>0<\/v>/.test(xmlCell(xml, 'G1')));
    assert(/\bt="b"/.test(xmlCell(xml, 'H1')));
    assert(/<v>0<\/v>/.test(xmlCell(xml, 'H1')));
  });

  it('preserves merges, validations, views, formatting and workbook metadata', async () => {
    const populate = async (writer, commitSheet) => {
      writer.creator = '3KLES synthetic qualification';
      const sheet = writer.addWorksheet('Layout', {
        views: [{state: 'frozen', xSplit: 1, ySplit: 1, topLeftCell: 'B2', showGridLines: false}],
        pageSetup: {orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0},
      });
      sheet.columns = [{key: 'a', width: 18}, {key: 'b', width: 20}, {key: 'c', width: 25}];
      const heading = sheet.addRow(['A', 'B', 'C']);
      heading.height = 24;
      heading.font = {bold: true};
      sheet.mergeCells('A2:C3');
      sheet.getCell('A2').value = 'merged 🙂';
      sheet.getCell('A2').fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FFFFFF00'}};
      sheet.getCell('A4').value = 12;
      sheet.getCell('A4').numFmt = '0.00';
      sheet.getCell('A4').protection = {locked: false};
      sheet.getCell('A4').dataValidation = {type: 'whole', operator: 'between', allowBlank: false, formulae: [1, 99]};
      sheet.getCell('B4').value = {formula: 'A4+1', result: 13};
      sheet.getCell('B4').name = 'Counter';
      sheet.autoFilter = 'A1:C1';
      sheet.headerFooter.oddFooter = 'Page &P / &N';
      await commitSheet(sheet);
    };
    const legacy = await fixture(false, populate);
    const current = await fixture(true, populate);
    const sheet = current.workbook.getWorksheet('Layout');
    const oldSheet = legacy.workbook.getWorksheet('Layout');
    for (const address of ['A1', 'A2', 'B2', 'C3', 'A4', 'B4']) {
      assert.deepStrictEqual(sheet.getCell(address).value, oldSheet.getCell(address).value, address);
      assert.deepStrictEqual(sheet.getCell(address).style, oldSheet.getCell(address).style, `${address} style`);
    }
    assert.strictEqual(sheet.getCell('C3').master.address, 'A2');
    assert.strictEqual(sheet.getCell('C3').value, 'merged 🙂');
    assert.strictEqual(sheet.getRow(1).height, 24);
    assert.strictEqual(sheet.getRow(1).font.bold, true);
    assert.strictEqual(sheet.getColumn(3).width, 25);
    assert.strictEqual(sheet.getCell('A4').numFmt, '0.00');
    assert.strictEqual(sheet.getCell('A4').protection.locked, false);
    assert.deepStrictEqual(sheet.getCell('A4').dataValidation, oldSheet.getCell('A4').dataValidation);
    assert.deepStrictEqual(sheet.getCell('A4').dataValidation.formulae, [1, 99]);
    assert.deepStrictEqual(sheet.views, oldSheet.views);
    assert.strictEqual(sheet.views[0].state, 'frozen');
    assert.strictEqual(sheet.views[0].showGridLines, false);
    assert.strictEqual(sheet.autoFilter, 'A1:C1');
    assert.strictEqual(sheet.pageSetup.orientation, 'landscape');
    assert.strictEqual(sheet.pageSetup.paperSize, 9);
    assert.strictEqual(sheet.headerFooter.oddFooter, 'Page &P / &N');
    assert.strictEqual(sheet.getCell('B4').name, 'Counter');
    assert.strictEqual(current.workbook.creator, '3KLES synthetic qualification');
    const xml = await current.zip.file('xl/worksheets/sheet1.xml').async('string');
    assert(xml.includes('<mergeCell ref="A2:C3"/>'));
    assert(xml.includes('dataValidations'));
  });

  it('preserves background images supplied as a Buffer or filename and their relationships', async () => {
    const filename = path.join(__dirname, 'data', 'image.png');
    const image = fs.readFileSync(filename);
    const populate = async (writer, commitSheet) => {
      const bufferId = writer.addImage({buffer: image, extension: 'png'});
      const fileId = writer.addImage({filename, extension: 'png'});
      const first = writer.addWorksheet('Buffer background');
      first.addBackgroundImage(bufferId);
      first.addRow(['buffer']);
      await commitSheet(first);
      const second = writer.addWorksheet('File background');
      second.addBackgroundImage(fileId);
      second.addRow(['filename']);
      await commitSheet(second);
    };
    const legacy = await fixture(false, populate);
    const current = await fixture(true, populate);
    for (let id = 0; id < 2; id++) {
      const mediaPath = `xl/media/image${id}.png`;
      // eslint-disable-next-line no-await-in-loop
      const bytes = await current.zip.file(mediaPath).async('nodebuffer');
      // eslint-disable-next-line no-await-in-loop
      const oldBytes = await legacy.zip.file(mediaPath).async('nodebuffer');
      assert.deepStrictEqual(bytes, image);
      assert.deepStrictEqual(bytes, oldBytes);
      // eslint-disable-next-line no-await-in-loop
      const xml = await current.zip.file(`xl/worksheets/sheet${id + 1}.xml`).async('string');
      // eslint-disable-next-line no-await-in-loop
      const relationships = await current.zip.file(`xl/worksheets/_rels/sheet${id + 1}.xml.rels`).async('string');
      assert(/<picture r:id="rId\d+"\/>/.test(xml));
      assert(relationships.includes(`../media/image${id}.png`));
      const sheet = current.workbook.getWorksheet(id + 1);
      assert.deepStrictEqual(current.workbook.getImage(sheet.getBackgroundImageId()).buffer, image);
      assert.strictEqual(sheet.getCell('A1').value, id ? 'filename' : 'buffer');
    }
    const contentTypes = await current.zip.file('[Content_Types].xml').async('string');
    assert(contentTypes.includes('Extension="png" ContentType="image/png"'));
  });
});
