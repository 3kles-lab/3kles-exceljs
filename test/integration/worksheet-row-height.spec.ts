import assert = require('assert');
import JSZip = require('jszip');
const {Writable} = require('stream');

const ExcelJS = verquire('exceljs');

async function fixture(mode?: any, views?: any) {
  const chunks = [];
  const output = new Writable({write(chunk?: any, encoding?: any, callback?: any) {
    chunks.push(Buffer.from(chunk));
    callback();
  }});
  const workbook = mode === 'document' ? new ExcelJS.Workbook() :
    new ExcelJS.stream.xlsx[mode === 'legacy' ? 'WorkbookWriter' : 'AsyncWorkbookWriter']({stream: output, useStyles: true});
  const sheet = workbook.addWorksheet('Height', views === undefined ? undefined : {views});
  sheet.getRow(4).height = 24;
  sheet.getRow(4).font = {bold: true};
  sheet.getCell('A4').value = 'height24';
  sheet.getRow(5).height = 30;
  sheet.getCell('A5').value = 0;
  const originalViews = JSON.parse(JSON.stringify(sheet.views));
  const bytes = mode === 'document' ? await workbook.xlsx.writeBuffer() :
    (await workbook.commit(), Buffer.concat(chunks));
  assert.deepStrictEqual(sheet.views, originalViews, 'Serialization must not insert a view into the public model');
  const zip = await JSZip.loadAsync(bytes, {checkCRC32: true});
  const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
  const readback = new ExcelJS.Workbook();
  await readback.xlsx.load(bytes);
  assert.strictEqual(readback.getWorksheet('Height').getRow(4).height, 24);
  assert.strictEqual(readback.getWorksheet('Height').getRow(5).height, 30);
  assert.strictEqual(readback.getWorksheet('Height').getCell('A4').value, 'height24');
  assert.strictEqual(readback.getWorksheet('Height').getCell('A5').value, 0);
  return {xml, readback};
}

describe('Explicit worksheet views preserve custom heights in Excel', () => {
  for (const mode of ['document', 'legacy', 'async']) {
    for (const [description, views] of [['unspecified', undefined], ['empty', []]]) {
      it(`writes a minimal normal view without changing the ${description} model (${mode})`, async () => {
        const {xml, readback} = await fixture(mode, views);
        assert.match(xml, /<sheetViews><sheetView workbookViewId="0"\/><\/sheetViews>/);
        assert(xml.indexOf('<sheetViews>') < xml.indexOf('<sheetFormatPr'));
        assert.match(xml, /<row\b[^>]*\br="4"[^>]*\bht="24"[^>]*\bcustomHeight="1"/);
        assert.strictEqual(readback.getWorksheet('Height').views[0].state, 'normal');
      });
    }
    for (const view of [
      {state: 'normal', zoomScale: 125, showGridLines: false},
      {state: 'frozen', xSplit: 1, ySplit: 2, topLeftCell: 'B3'},
      {state: 'split', xSplit: 1200, ySplit: 1500, topLeftCell: 'C4', activePane: 'bottomRight'},
    ]) {
      it(`preserves an explicit ${view.state} view (${mode})`, async () => {
        const {xml, readback} = await fixture(mode, [Object.assign({}, view)]);
        assert.strictEqual((xml.match(/<sheetView\b/g) || []).length, 1);
        const actual = readback.getWorksheet('Height').views[0];
        assert.strictEqual(actual.state, view.state);
        if (view.zoomScale) assert.strictEqual(actual.zoomScale, view.zoomScale);
        if (view.xSplit) assert.strictEqual(actual.xSplit, view.xSplit);
        if (view.ySplit) assert.strictEqual(actual.ySplit, view.ySplit);
      });
    }
  }
});
