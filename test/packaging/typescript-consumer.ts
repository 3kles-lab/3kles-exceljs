/** The tool rewrites only this declaration path to the installed package name. */
import * as ExcelJSTypes from '../../index.d';
import assert = require('assert');
import fs = require('fs');
import path = require('path');
import stream = require('stream');

const ExcelJS: typeof ExcelJSTypes = ExcelJSTypes;

// These functions are intentionally not called. Unused expect-error directives fail compilation.
function negativeContracts(destination: stream.Writable, legacy: ExcelJSTypes.Row,
  row: ExcelJSTypes.stream.xlsx.AsyncRow): void {
  // @ts-expect-error A historical commit is synchronous.
  const historicalPromise: Promise<void> = legacy.commit();
  // @ts-expect-error The additive writer requires an explicit destination.
  new ExcelJS.stream.xlsx.AsyncWorkbookWriter({});
  // @ts-expect-error Destinations are mutually exclusive.
  new ExcelJS.stream.xlsx.AsyncWorkbookWriter({stream: destination, filename: 'both.xlsx'});
  // @ts-expect-error Sync commit is not part of the async row contract.
  row.commit();
  void historicalPromise;
}

async function main(): Promise<void> {
  const filename = path.join(process.cwd(), 'outputs', 'typescript.xlsx');
  const workbook = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({filename, useStyles: true});
  const sheet = workbook.addWorksheet('Typed');
  sheet.columns = [{key: 'label', width: 20}, {key: 'quantity', width: 10}];
  const row: ExcelJSTypes.stream.xlsx.AsyncRow = sheet.addRow({label: 'TypeScript ES2015', quantity: 0});
  const cell: ExcelJSTypes.stream.xlsx.AsyncCell = row.getCell('quantity');
  const owner: ExcelJSTypes.stream.xlsx.AsyncWorkbookWriter = cell.workbook;
  assert.strictEqual(owner, workbook);
  cell.numFmt = '0.00';
  row.height = 24;
  await row.commitAsync();
  await sheet.commitAsync();
  const result: void = await workbook.commit();
  assert.strictEqual(result, undefined);
  const read = new ExcelJS.Workbook();
  await read.xlsx.readFile(filename);
  const restored = read.getWorksheet('Typed');
  if (!restored) throw new Error('Typed worksheet missing');
  assert.strictEqual(restored.getCell('A1').value, 'TypeScript ES2015');
  assert.strictEqual(restored.getCell('B1').value, 0);
  assert.strictEqual(restored.getCell('B1').numFmt, '0.00');
  assert.strictEqual(restored.getRow(1).height, 24);
  const document = new ExcelJS.Workbook();
  document.addWorksheet('Legacy').getCell('A1').value = false;
  const bytes = await document.xlsx.writeBuffer();
  assert(bytes.byteLength > 0);
  assert(fs.existsSync(filename));
  process.stdout.write(JSON.stringify({passed: true, target: 'ES2015', strict: true,
    negativeAssertions: 4, runtime: true, filename}) + '\n');
}

main().catch(error => { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 1; });
