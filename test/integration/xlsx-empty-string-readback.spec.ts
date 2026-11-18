import assert = require('assert');
import JSZip = require('jszip');
const {Readable, Writable} = require('stream');
const ExcelJS = verquire('exceljs');

const NAMESPACE = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

async function loadDocument(bytes: Buffer): Promise<any> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  return workbook.getWorksheet('Strings');
}

async function loadStreaming(bytes: Buffer): Promise<any> {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([bytes]), {styles: 'cache'});
  let result;
  for await (const worksheet of reader) {
    for await (const row of worksheet) {
      if (row.number === 1) result = row;
    }
  }
  assert(result, 'The worksheet must contain its first row');
  return result;
}

async function xmlFixture(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Strings');
  sheet.getCell('A1').value = 'seed';
  sheet.getCell('C1').numFmt = '0.00';
  const zip = await JSZip.loadAsync(await workbook.xlsx.writeBuffer());
  zip.file('xl/sharedStrings.xml', `<sst xmlns="${NAMESPACE}" count="2" uniqueCount="2">
  <si><t/></si>
  <si><r><rPr><b/></rPr><t/></r></si>
</sst>`);
  zip.file('xl/worksheets/sheet1.xml', `<worksheet xmlns="${NAMESPACE}">
  <sheetData>
    <row r="1">
      <c r="A1" t="str"><v/></c>
      <c r="C1" s="1"/>
      <c r="D1" t="inlineStr"><is>
        <t/>
      </is></c>
      <c r="E1" t="inlineStr"><is/></c>
      <c r="F1" t="inlineStr"><is><r><rPr><b/></rPr><t/></r></is></c>
      <c r="G1" t="str"><v>  \n </v></c>
      <c r="H1" t="inlineStr"><is><t xml:space="preserve"> \t </t></is></c>
      <c r="I1" t="str"><f>""</f><v/></c>
      <c r="J1" t="s"><v>0</v></c>
      <c r="K1" t="inlineStr"><is><r><t>retained</t></r><r><t/></r></is></c>
      <c r="L1" t="str"><v>sentinel</v></c>
      <c r="M1" t="s"><v>1</v></c>
      <c r="N1" t="str"/>
      <c r="O1" t="inlineStr"/>
    </row>
  </sheetData>
</worksheet>`);
  return zip.generateAsync({type: 'nodebuffer'});
}

function commonValues(getCell: (address: string) => any): void {
  for (const address of ['A1', 'D1', 'E1', 'J1']) {
    assert.strictEqual(getCell(address).value, '', `${address} preserves the explicit empty string`);
    assert.strictEqual(getCell(address).type, ExcelJS.ValueType.String, `${address} remains a string cell`);
  }
  for (const address of ['B1', 'C1', 'N1', 'O1']) {
    assert.strictEqual(getCell(address).value, null, `${address} has no string payload`);
  }
  assert.strictEqual(getCell('C1').numFmt, '0.00', 'Styled blank cells retain their style');
  assert.strictEqual(getCell('G1').value, '  \n ');
  assert.strictEqual(getCell('H1').value, ' \t ');
  assert.strictEqual(getCell('I1').formula, '""');
  assert.strictEqual(getCell('I1').result, '');
  assert.strictEqual(getCell('L1').value, 'sentinel');
}

describe('Explicit empty XLSX strings (RD-01 regression)', function() {
  this.timeout(10000);

  it('distinguishes empty text payloads from absent cells in the document reader', async () => {
    const sheet = await loadDocument(await xmlFixture());
    commonValues(address => sheet.getCell(address));
    assert.deepStrictEqual(sheet.getCell('F1').value, {richText: [{font: {bold: true}, text: ''}]});
    assert.deepStrictEqual(sheet.getCell('K1').value, {richText: [{text: 'retained'}, {text: ''}]});
    assert.deepStrictEqual(sheet.getCell('M1').value, {richText: [{font: {bold: true}, text: ''}]});
  });

  it('preserves empty shared/inline strings and text boundaries in WorkbookReader', async () => {
    const row = await loadStreaming(await xmlFixture());
    commonValues(address => row.getCell(address.replace(/\d+$/, '')));
    // The streaming worksheet reader exposes inline rich text as concatenated text.
    assert.strictEqual(row.getCell('F').value, '');
    assert.strictEqual(row.getCell('K').value, 'retained');
    assert.deepStrictEqual(row.getCell('M').value, {richText: [{font: {bold: true}, text: ''}]});
  });

  for (const mode of ['document', 'legacy', 'async']) {
    for (const useSharedStrings of [false, true]) {
      it(`round-trips empty strings written by ${mode} (sharedStrings=${useSharedStrings})`, async () => {
        const chunks: Buffer[] = [];
        const sink = new Writable({write(chunk: any, encoding: any, callback: any) {
          chunks.push(Buffer.from(chunk)); callback();
        }});
        let writer;
        let bytes: Buffer;
        try {
          writer = mode === 'document' ? new ExcelJS.Workbook() : new ExcelJS.stream.xlsx[
            mode === 'async' ? 'AsyncWorkbookWriter' : 'WorkbookWriter']({stream: sink, useSharedStrings, useStyles: true});
          const sheet = writer.addWorksheet('Strings');
          const row = sheet.addRow(['', null, '  ', 0, false, {formula: '""', result: ''}]);
          row.getCell(1).font = {bold: true};
          if (mode === 'document') bytes = Buffer.from(await writer.xlsx.writeBuffer({useSharedStrings}));
          else {
            if (mode === 'async') await row.commitAsync();
            else row.commit();
            await writer.commit();
            bytes = Buffer.concat(chunks);
          }
          const document = await loadDocument(bytes);
          const streamed = await loadStreaming(bytes);
          for (const getCell of [(column: number) => document.getRow(1).getCell(column),
            (column: number) => streamed.getCell(column)]) {
            assert.strictEqual(getCell(1).value, '');
            assert.strictEqual(getCell(1).font.bold, true);
            assert.strictEqual(getCell(2).value, null);
            assert.strictEqual(getCell(3).value, '  ');
            assert.strictEqual(getCell(4).value, 0);
            assert.strictEqual(getCell(5).value, false);
            assert.strictEqual(getCell(6).formula, '""');
            assert.strictEqual(getCell(6).result, '');
          }
          const zip = await JSZip.loadAsync(bytes, {checkCRC32: true});
          const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
          assert(/<c\b[^>]*\br="A1"/.test(xml), 'The explicit empty string is serialized');
        } finally {
          if (mode === 'async' && writer) await writer.abort().catch(() => {});
          else if (mode === 'legacy' && writer) { writer.zip.abort(); writer.zip.destroy(); }
          sink.destroy();
        }
      });
    }
  }
});
