import assert = require('assert');

const ExcelJS = verquire('exceljs');

async function readback(workbook: any): Promise<any> {
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(await workbook.xlsx.writeBuffer());
  return loaded;
}

function createTable(headerRow: boolean, totalsRow: boolean, rows?: any[]): any {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Orders');
  worksheet.addTable({name: 'Orders', ref: 'C5', headerRow, totalsRow,
    columns: [{name: 'Label', totalsRowLabel: 'Total'},
      {name: 'Amount', totalsRowFunction: 'sum', totalsRowResult: 3},
      {name: 'Optional', totalsRowFunction: 'none'}],
    rows: rows || [['first', {formula: '1+2', result: 3}, null], ['second', 0, false]]});
  const firstDataRow = headerRow ? 6 : 5;
  worksheet.getCell(firstDataRow, 3).font = {bold: true, color: {argb: 'FF123456'}};
  worksheet.getCell(firstDataRow, 4).numFmt = '0.000';
  worksheet.getCell(firstDataRow, 5).fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FFFFFF00'}};
  if (headerRow) worksheet.getCell('C5').value = 'Visible header';
  worksheet.getCell('B4').value = 'outside';
  return workbook;
}

describe('Workbook table readback', () => {
  for (const headerRow of [false, true]) for (const totalsRow of [false, true]) {
    it(`preserves cells and hydrates data with header=${headerRow}, totals=${totalsRow}`, async () => {
      const original = createTable(headerRow, totalsRow);
      const loaded = await readback(original);
      const worksheet = loaded.getWorksheet('Orders');
      const originalWorksheet = original.getWorksheet('Orders');
      const table = worksheet.getTable('Orders');
      const firstDataRow = headerRow ? 6 : 5;
      assert.strictEqual(table.headerRow, headerRow);
      assert.strictEqual(table.totalsRow, totalsRow);
      assert.strictEqual(table.ref, 'C5');
      assert.strictEqual(table.width, 3);
      assert.strictEqual(table.height, 2);
      assert.strictEqual(table.table.tableRef, `C5:E${6 + Number(headerRow) + Number(totalsRow)}`);
      assert.deepStrictEqual(table.table.rows, [['first', {formula: '1+2', result: 3}, null], ['second', 0, false]]);
      for (let row = 5; row < 7 + Number(headerRow) + Number(totalsRow); row++) {
        for (let column = 3; column <= 5; column++) {
          const before = originalWorksheet.getCell(row, column);
          const after = worksheet.getCell(row, column);
          assert.deepStrictEqual(after.value, before.value, `Cell ${before.address} value`);
          for (const component of Object.keys(before.style)) {
            assert.deepStrictEqual(after.style[component], before.style[component], `Cell ${before.address} ${component}`);
          }
        }
      }
      assert.strictEqual(worksheet.getCell(firstDataRow, 3).font.bold, true);
      assert.strictEqual(worksheet.getCell(firstDataRow, 4).numFmt, '0.000');
      assert.strictEqual(worksheet.getCell('B4').value, 'outside');
      const secondRead = await readback(loaded);
      assert.deepStrictEqual(secondRead.getWorksheet('Orders').getTable('Orders').table.rows, table.table.rows);
    });
  }

  it('keeps loaded data usable through consecutive additions, removals and a move', async () => {
    const loaded = await readback(createTable(true, true));
    const worksheet = loaded.getWorksheet('Orders');
    const table = worksheet.getTable('Orders');
    table.addRow(['third', 7, null]);
    table.addRow(['inserted', 4, false], 1);
    assert.strictEqual(table.ref, 'C5');
    assert.strictEqual(table.table.tableRef, 'C5:E10');
    assert.strictEqual(worksheet.getCell('C6').value, 'first');
    assert.strictEqual(worksheet.getCell('C7').value, 'inserted');
    assert.strictEqual(worksheet.getCell('C9').value, 'third');
    assert.strictEqual(worksheet.getCell('C10').value, 'Total');
    table.removeRows(1, 2);
    table.commit();
    assert.strictEqual(table.table.tableRef, 'C5:E8');
    assert.strictEqual(worksheet.getCell('C6').value, 'first');
    assert.strictEqual(worksheet.getCell('C7').value, 'third');
    assert.strictEqual(worksheet.getCell('C8').value, 'Total');
    assert.strictEqual(worksheet.getCell('C9').value, null);
    assert.strictEqual(worksheet.getCell('C10').value, null);
    table.ref = 'G3';
    table.commit();
    assert.strictEqual(table.table.tableRef, 'G3:I6');
    assert.strictEqual(worksheet.getCell('C5').value, null);
    assert.strictEqual(worksheet.getCell('G4').value, 'first');
    assert.strictEqual(worksheet.getCell('G5').value, 'third');
    assert.strictEqual(worksheet.getCell('G6').value, 'Total');
    const reread = await readback(loaded);
    assert.deepStrictEqual(reread.getWorksheet('Orders').getTable('Orders').table.rows,
      [['first', {formula: '1+2', result: 3}, null], ['third', 7, null]]);
  });

  it('loads an empty header-only table and a single-column table', async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Data');
    worksheet.addTable({name: 'Empty', ref: 'D8', columns: [{name: 'Value'}], rows: []});
    worksheet.addTable({name: 'Single', ref: 'H3', headerRow: false, columns: [{name: 'Value'}], rows: [[false], [0]]});
    const loaded = await readback(workbook);
    const target = loaded.getWorksheet('Data');
    assert.deepStrictEqual(target.getTable('Empty').table.rows, []);
    assert.strictEqual(target.getTable('Empty').table.tableRef, 'D8:D8');
    assert.deepStrictEqual(target.getTable('Single').table.rows, [[false], [0]]);
    assert.strictEqual(target.getCell('H3').value, false);
    target.getTable('Empty').addRow(['added']);
    assert.strictEqual(target.getCell('D9').value, 'added');
  });

  it('preserves a custom totals formula and its cached result after loading and editing', async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Data');
    worksheet.addTable({name: 'Custom', ref: 'A1', totalsRow: true,
      columns: [{name: 'Label', totalsRowLabel: 'Computed'},
        {name: 'Value', totalsRowFunction: 'custom', totalsRowFormula: 'SUM(B2:B3)*2', totalsRowResult: 14}],
      rows: [['first', 3], ['second', 4]]});
    const loaded = await readback(workbook);
    const target = loaded.getWorksheet('Data');
    assert.deepStrictEqual(target.getCell('B4').value, {formula: 'SUM(B2:B3)*2', result: 14});
    const table = target.getTable('Custom');
    table.addRow(['third', 1]);
    assert.deepStrictEqual(target.getCell('B5').value, {formula: 'SUM(B2:B3)*2', result: 14});
    assert.strictEqual(target.getCell('A2').value, 'first');
  });

  it('preserves falsy formula caches through loading, table edits and another round trip', async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Data').addTable({name: 'Results', ref: 'A1',
      columns: [{name: 'Zero'}, {name: 'False'}, {name: 'Empty'}],
      rows: [[{formula: '1-1', result: 0}, {formula: '1=2', result: false},
        {formula: 'IF(TRUE,"","x")', result: ''}]]});
    const loaded = await readback(workbook);
    const worksheet = loaded.getWorksheet('Data');
    const table = worksheet.getTable('Results');
    assert.deepStrictEqual(table.table.rows[0].map(cell => cell.result), [0, false, '']);
    table.addRow([1, true, 'added']);
    for (const [column, expected] of [[1, 0], [2, false], [3, '']]) {
      assert.strictEqual(worksheet.getCell(2, column).result, expected);
    }
    const reread = await readback(loaded);
    const target = reread.getWorksheet('Data');
    assert.deepStrictEqual(target.getTable('Results').table.rows[0].map(cell => cell.result), [0, false, '']);
    assert.strictEqual(target.getCell('A2').result, 0);
    assert.strictEqual(target.getCell('B2').result, false);
    assert.strictEqual(target.getCell('C2').result, '');
  });
});
