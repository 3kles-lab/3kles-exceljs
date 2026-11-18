/** Historical caller, compiled against the historical installed declarations. */
import * as ExcelJS from '../../index.d';
import assert = require('assert');
import path = require('path');

async function main(): Promise<void> {
  const filename = path.join(process.cwd(), 'outputs', 'typescript-rollback.xlsx');
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({filename, useStyles: true});
  const sheet = workbook.addWorksheet('Rollback');
  const returned: void = sheet.addRow([0, false, 'rollback']).commit();
  assert.strictEqual(returned, undefined);
  await workbook.commit();
  const reader = new ExcelJS.Workbook();
  await reader.xlsx.readFile(filename);
  const read = reader.getWorksheet('Rollback');
  if (!read) throw new Error('Rollback worksheet missing');
  assert.strictEqual(read.getCell('A1').value, 0);
  assert.strictEqual(read.getCell('B1').value, false);
  assert.strictEqual(read.getCell('C1').value, 'rollback');
  process.stdout.write(JSON.stringify({passed: true, target: 'ES2015', strict: true,
    historicalCaller: true, filename}) + '\n');
}

main().catch(error => { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 1; });
