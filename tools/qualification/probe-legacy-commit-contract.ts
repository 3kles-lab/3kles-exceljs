import {repositoryRoot} from '../repository-root';
'use strict';

// Phase B evidence only: exercise the unchanged legacy writer through real XLSX.
import assert = require('assert');
import fs = require('fs');
import path = require('path');
const {execFileSync, spawnSync} = require('child_process');
import JSZip = require('jszip');
const ExcelJS: typeof import('../../index.d') = require(repositoryRoot(__dirname));

async function roundTrip(writer?: any) {
  const commitResult = await writer.commit();
  const bytes = writer.stream.toBuffer();
  const zip = await JSZip.loadAsync(bytes, {checkCRC32: true});
  const document = new ExcelJS.Workbook();
  await document.xlsx.load(bytes);
  return {commitResult, zip, document, bytes: bytes.length};
}

async function oldRowCommit() {
  const writer = new ExcelJS.stream.xlsx.WorkbookWriter({useStyles: true});
  const sheet: any = writer.addWorksheet('Legacy');
  const first = sheet.addRow(['first']);
  const firstResult = first.commit();
  sheet.addRow(['second']);
  const pendingBeforeRepeat = sheet._rows.filter(Boolean).length;
  const repeatedResult = first.commit();
  const pendingAfterRepeat = sheet._rows.filter(Boolean).length;
  const firstSheetResult = sheet.commit();
  const repeatedSheetResult = sheet.commit();
  const result = await roundTrip(writer);
  const read = result.document.getWorksheet('Legacy');
  const xml = await result.zip.file('xl/worksheets/sheet1.xml').async('string');
  assert.strictEqual(firstResult, undefined);
  assert.strictEqual(repeatedResult, undefined);
  assert.strictEqual(pendingBeforeRepeat, 1);
  assert.strictEqual(pendingAfterRepeat, 0);
  assert.strictEqual(firstSheetResult, undefined);
  assert.strictEqual(repeatedSheetResult, undefined);
  assert.strictEqual(read.rowCount, 2);
  assert.strictEqual(read.getCell('A1').value, 'first');
  assert.strictEqual(read.getCell('A2').value, 'second');
  assert.strictEqual((xml.match(/<row\b/g) || []).length, 2);
  assert.strictEqual(result.commitResult, writer);
  return {
    firstCommitReturnsVoid: true,
    repeatedOldRowCommitReturnsVoid: true,
    pendingBeforeRepeat,
    pendingAfterRepeat,
    repeatedOldRowCommitIsIdempotent: false,
    worksheetCommitTwiceReturnsVoid: true,
    workbookCommitRuntimeResolvesToWriter: true,
    rowsRead: read.rowCount,
    lastValue: read.getCell('A2').value,
    serializedRows: 2,
    zipCrc32Valid: true,
    bytes: result.bytes,
  };
}

async function reversedSheetCommits() {
  const writer = new ExcelJS.stream.xlsx.WorkbookWriter({useStyles: true});
  const first = writer.addWorksheet('First');
  const second = writer.addWorksheet('Second');
  const third = writer.addWorksheet('Third');
  const commitOrder = [third, second, first];
  const rowResults = [];
  const sheetResults = [];
  commitOrder.forEach(sheet => {
    rowResults.push(sheet.addRow([`${sheet.name}-value`]).commit());
    sheetResults.push(sheet.commit());
  });
  const result = await roundTrip(writer);
  const names = result.document.worksheets.map(sheet => sheet.name);
  const values = result.document.worksheets.map(sheet => sheet.getCell('A1').value);
  assert.deepStrictEqual(names, ['First', 'Second', 'Third']);
  assert.deepStrictEqual(values, ['First-value', 'Second-value', 'Third-value']);
  assert(rowResults.every(value => value === undefined));
  assert(sheetResults.every(value => value === undefined));
  return {
    createdBeforeCommitting: 3,
    commitOrder: commitOrder.map(sheet => sheet.name),
    workbookSheetOrder: names,
    valuesRead: values,
    allRowAndWorksheetCommitsReturnVoid: true,
    rowsRead: result.document.worksheets.map(sheet => sheet.rowCount),
    zipCrc32Valid: true,
    bytes: result.bytes,
  };
}

async function automaticWorksheetCommits() {
  // Probe the historical runtime's optional argument, beyond its old declaration.
  const LegacyWorkbookWriter: any = ExcelJS.stream.xlsx.WorkbookWriter;
  const writer = new LegacyWorkbookWriter();
  const first = writer.addWorksheet('AutomaticFirst');
  const second = writer.addWorksheet('AutomaticSecond');
  first.addRow(['first-1']);
  second.addRow(['second-1']);
  first.addRow(['first-2']);
  const result = await roundTrip(writer);
  const values = result.document.worksheets.map(sheet => {
    const rows = [];
    sheet.eachRow(row => { rows.push(row.getCell(1).value); });
    return rows;
  });
  assert.deepStrictEqual(values, [['first-1', 'first-2'], ['second-1']]);
  return {explicitRowCommits: 0, explicitWorksheetCommits: 0,
    workbookCommitClosesPendingWorksheets: true, valuesRead: values,
    zipCrc32Valid: true, bytes: result.bytes};
}

async function probe() {
  return {
    oldRowCommit: await oldRowCommit(),
    reversedSheetCommits: await reversedSheetCommits(),
    automaticWorksheetCommits: await automaticWorksheetCommits(),
  };
}

if (process.argv.includes('--child')) {
  probe().then(result => {
    process.stdout.write(JSON.stringify(result));
  }).catch(error => {
    process.stderr.write(`${error.stack}\n`);
    process.exitCode = 1;
  });
} else if (require.main === module) {
  const root = repositoryRoot(__dirname);
  const child = spawnSync(process.execPath, [__filename, '--child'], {
    cwd: root, encoding: 'utf8', timeout: 10000,
  });
  if (child.status !== 0) {
    process.stderr.write(`${child.stderr || child.error || `Child exit ${child.status}`}\n`);
    process.exitCode = 1;
  } else {
    const report: any = {
      phase: 'B',
      generatedAt: new Date().toISOString(),
      command: 'node build/tools/qualification/probe-legacy-commit-contract.js',
      referenceSha: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim(),
      package: require(path.join(repositoryRoot(__dirname), 'package.json')).version,
      environment: {node: process.version, platform: process.platform, arch: process.arch},
      child: {exitCode: child.status, timeoutMs: 10000, stderr: child.stderr},
      results: JSON.parse(child.stdout),
      scope: 'Unchanged legacy runtime only; no asynchronous extension is implemented or qualified.',
      limitations: [
        'XLSX memory destinations only: not a bounded-memory benchmark.',
        'ExcelJS round-trip and JSZip CRC validation, no independent XLSX application.',
        'The repeated old row commit result is a compatibility observation, not a recommended usage.',
      ],
    };
    const output = path.join(root, 'docs/reports/phase-b-legacy-compatibility.json');
    fs.mkdirSync(path.dirname(output), {recursive: true});
    fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`Legacy contract probe passed: 3 real XLSX round-trips; ${path.relative(root, output)}\n`);
  }
}

export = {probe};
