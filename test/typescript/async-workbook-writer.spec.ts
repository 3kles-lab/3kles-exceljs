import * as assert from 'assert';
import {Writable} from 'stream';
import * as ExcelJSTypes from '../../index.d';

const ExcelJS: typeof ExcelJSTypes = require('../..');

describe('AsyncWorkbookWriter TypeScript API', () => {
  it('writes and reads a real workbook through the public CommonJS constructor', async () => {
    const chunks: Buffer[] = [];
    const destination = new Writable({
      write(chunk: Buffer, encoding: string, callback: (error?: Error | null) => void) {
        chunks.push(Buffer.from(chunk));
        callback();
      },
    });
    const workbook = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({
      stream: destination,
      useStyles: true,
      useSharedStrings: false,
    });
    const sheet = workbook.addWorksheet('Typed');
    assert.deepStrictEqual(sheet.columns, []);
    sheet.columns = [{key: 'label', width: 20}, {key: 'quantity', width: 10}];
    const row: ExcelJSTypes.stream.xlsx.AsyncRow = sheet.addRow({label: 'typed', quantity: 0});
    row.getCell('quantity').numFmt = '0.00';
    const cell: ExcelJSTypes.stream.xlsx.AsyncCell = row.getCell(1);
    const owner: ExcelJSTypes.stream.xlsx.AsyncWorkbookWriter = cell.workbook;
    assert.strictEqual(owner, workbook);
    await row.commitAsync();
    await sheet.commitAsync();
    const result: void = await workbook.commit();
    assert.strictEqual(result, undefined);

    const reader = new ExcelJS.Workbook();
    await reader.xlsx.load(Buffer.concat(chunks));
    const read = reader.getWorksheet('Typed');
    if (!read) throw new Error('Typed worksheet missing after readback');
    assert.strictEqual(read.getCell('A1').value, 'typed');
    assert.strictEqual(read.getCell('B1').value, 0);
    assert.strictEqual(read.getCell('B1').numFmt, '0.00');
  });
});
