import assert = require('assert');
import {Writable} from 'stream';

describe('ES5 async column accessors', () => {
  it('uses the worksheet instance for inherited columns, keys and readback', async () => {
    const ExcelJS: any = require('../../../dist/es5');
    const LegacyWorksheet: any = require('../../../dist/es5/stream/xlsx/worksheet-writer');
    const prototypeProperties = Object.getOwnPropertyNames(LegacyWorksheet.prototype).sort();
    const chunks: Buffer[] = [];
    const stream = new Writable({write(chunk, encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    }});
    const workbook = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({stream, useStyles: true});
    try {
      const sheet = workbook.addWorksheet('Columns');
      sheet.columns = [{header: 'Amount', key: 'amount', width: 18, style: {numFmt: '0.00'}}];
      assert.strictEqual(sheet.columns.length, 1);
      assert.strictEqual(sheet.columns[0], sheet.getColumn('amount'));
      assert.strictEqual(sheet.columns[0].key, 'amount');
      assert.strictEqual(sheet.columns[0].width, 18);
      assert.deepStrictEqual(Object.getOwnPropertyNames(LegacyWorksheet.prototype).sort(), prototypeProperties,
        'Setting columns must not store worksheet state on the superclass prototype');
      await sheet.addRow({amount: 42}).commitAsync();
      await workbook.commit();
      const reader = new ExcelJS.Workbook();
      await reader.xlsx.load(Buffer.concat(chunks));
      const read = reader.getWorksheet('Columns');
      assert.strictEqual(read.getCell('A1').value, 'Amount');
      assert.strictEqual(read.getCell('A2').value, 42);
      assert.strictEqual(read.getCell('A2').numFmt, '0.00');
      assert.deepStrictEqual(Object.getOwnPropertyNames(LegacyWorksheet.prototype).sort(), prototypeProperties);
    } finally { await workbook.abort(); }
  });
});
