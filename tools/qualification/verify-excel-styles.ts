import {repositoryRoot} from '../repository-root';
// Windows qualification only: independent Excel reader, never saves the inputs.
import assert = require('assert');
import fs = require('fs');
import os = require('os');
import path = require('path');
import childProcess = require('child_process');
const {spawnSync} = childProcess;
const ExcelJS: typeof import('../../index.d') = require(repositoryRoot(__dirname));

function populate(sheet?: any) {
  sheet.getColumn(3).numFmt = '0.000';
  sheet.getColumn(3).font = {italic: true};
  sheet.getRow(2).font = {bold: true, color: {argb: 'FF123456'}};
  sheet.getCell('A3').style = {font: {italic: true, color: {argb: 'FF654321'}},
    fill: {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FFFFFF00'}},
    border: {bottom: {style: 'thin'}}, alignment: {horizontal: 'center', wrapText: true},
    numFmt: '0.000', protection: {locked: false, hidden: true}};
  sheet.getRow(4).height = 24;
  sheet.getRow(4).font = {bold: true};
  sheet.getCell('B4').value = null;
  sheet.getCell('C10').value = null;
  sheet.getCell('A20').value = 'last';
  sheet.getCell('B20').value = false;
  sheet.getCell('C20').value = 0;
  sheet.getCell('D20').value = new Date('2026-11-17T12:00:00.000Z');
  sheet.getCell('D20').numFmt = 'yyyy-mm-dd hh:mm';
  sheet.getCell('E20').value = {formula: 'C20+2', result: 2};
}

async function main() {
  assert.strictEqual(process.platform, 'win32', 'Excel COM qualification requires Windows');
  const reportFlag = process.argv.indexOf('--report-prefix');
  const phaseFlag = process.argv.indexOf('--phase');
  const reportPrefix = reportFlag < 0 ? path.join(repositoryRoot(__dirname), 'docs/reports/phase-c-excel') :
    path.resolve(process.argv[reportFlag + 1]);
  const phase = phaseFlag < 0 ? 'C' : process.argv[phaseFlag + 1];
  fs.mkdirSync(path.dirname(reportPrefix), {recursive: true});
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'exceljs-excel-qa-'));
  const filenames = ['document', 'legacy', 'async'].map(mode => path.join(directory, `${mode}.xlsx`));
  try {
    const document = new ExcelJS.Workbook();
    populate(document.addWorksheet('Styles'));
    await document.xlsx.writeFile(filenames[0]);
    const legacy = new ExcelJS.stream.xlsx.WorkbookWriter({filename: filenames[1], useStyles: true});
    populate(legacy.addWorksheet('Styles'));
    await legacy.commit();
    const writer = new ExcelJS.stream.xlsx.AsyncWorkbookWriter({filename: filenames[2], useStyles: true});
    populate(writer.addWorksheet('Styles'));
    await writer.commit();
    const quoted = filenames.map(file => `'${file.replace(/'/g, '\'\'')}'`).join(',');
    const script = `
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$excel = $null
$book = $null
$results = @()
try {
  $excel = New-Object -ComObject Excel.Application
  $excel.Visible = $false
  $excel.DisplayAlerts = $false
  $excel.AskToUpdateLinks = $false
  $excel.AutomationSecurity = 3
  foreach ($file in @(${quoted})) {
    $book = $excel.Workbooks.Open($file,0,$true,5,'','',$true,2,'',$false,$false,0,$false,$true,0)
    $sheet = $book.Worksheets.Item('Styles')
    $cell = $sheet.Range('A3')
    $record = [ordered]@{
      Mode = [IO.Path]::GetFileNameWithoutExtension($file)
      ExcelVersion = [string]$excel.Version
      ExcelBuild = [string]$excel.Build
      DecimalSeparator = [string]$excel.DecimalSeparator
      ReadOnly = [bool]$book.ReadOnly
      CorruptLoad = 0
      Opened = $true
      BlankRowBold = [bool]$sheet.Rows.Item(2).Font.Bold
      NullCellItalic = [bool]$cell.Font.Italic
      NullCellNumberFormat = [string]$cell.NumberFormat
      NullCellFill = [int]$cell.Interior.Color
      NullCellBottomBorder = [int]$cell.Borders.Item(9).LineStyle
      NullCellAlignment = [int]$cell.HorizontalAlignment
      NullCellWrap = [bool]$cell.WrapText
      NullCellLocked = [bool]$cell.Locked
      NullCellFormulaHidden = [bool]$cell.FormulaHidden
      Height = [double]$sheet.Rows.Item(4).RowHeight
      InheritedColumnNumberFormat = [string]$sheet.Range('C10').NumberFormat
      InheritedColumnItalic = [bool]$sheet.Range('C10').Font.Italic
      LastValue = [string]$sheet.Range('A20').Value2
      FalseValue = [bool]$sheet.Range('B20').Value2
      ZeroValue = [double]$sheet.Range('C20').Value2
      DateValue = [double]$sheet.Range('D20').Value2
      Formula = [string]$sheet.Range('E20').Formula
      FormulaResult = [double]$sheet.Range('E20').Value2
    }
    $results += [PSCustomObject]$record
    $book.Close($false)
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($book)
    $book = $null
    $sheet = $null
    $cell = $null
  }
  ConvertTo-Json -InputObject $results -Depth 8
} finally {
  if ($book) { $book.Close($false); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($book) }
  if ($excel) { $excel.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($excel) }
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
}
`;
    const child = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64')], {encoding: 'utf8', timeout: 60000, windowsHide: true});
    assert.strictEqual(child.status, 0, String(child.stderr || child.error));
    const results = JSON.parse(child.stdout.trim());
    fs.writeFileSync(`${reportPrefix}-observed.json`, `${JSON.stringify(results, null, 2)}\n`);
    for (const result of results) {
      assert.strictEqual(result.Opened, true);
      assert.strictEqual(result.ReadOnly, true);
      assert.strictEqual(result.BlankRowBold, true);
      assert.strictEqual(result.NullCellItalic, true);
      assert.strictEqual(result.NullCellNumberFormat.replace(result.DecimalSeparator, '.'), '0.000');
      assert.strictEqual(result.NullCellFill, 65535);
      assert.strictEqual(result.NullCellBottomBorder, 1);
      assert.strictEqual(result.NullCellAlignment, -4108);
      assert.strictEqual(result.NullCellWrap, true);
      assert.strictEqual(result.NullCellLocked, false);
      assert.strictEqual(result.NullCellFormulaHidden, true);
      assert.strictEqual(result.InheritedColumnNumberFormat.replace(result.DecimalSeparator, '.'), '0.000');
      assert.strictEqual(result.InheritedColumnItalic, true);
      assert.strictEqual(result.LastValue, 'last');
      assert.strictEqual(result.FalseValue, false);
      assert.strictEqual(result.ZeroValue, 0);
      assert.strictEqual(result.DateValue, 46343.5);
      assert.strictEqual(result.Formula, '=C20+2');
      assert.strictEqual(result.FormulaResult, 2);
    }
    const heightFailures = results.filter(result => result.Height !== 24)
      .map(result => ({mode: result.Mode, expectedHeight: 24, observedHeight: result.Height}));
    const report: any = {phase, date: new Date().toISOString(), passed: heightFailures.length === 0,
      styleAndValueChecksPassed: true, heightFailures,
      command: ['node build/tools/qualification/verify-excel-styles.js', ...process.argv.slice(2)].join(' '),
      method: 'Independent Excel COM read-only, explicit CorruptLoad=xlNormalLoad (0), no recovery request',
      documentation: 'https://learn.microsoft.com/en-us/office/vba/api/excel.workbooks.open',
      results, limitations: ['Styles fixture only; no broad Excel qualification of every supported feature.',
        'DisplayAlerts=false; normal object-model loading does not attempt recovery. No RepairMode property is assumed.']};
    if (heightFailures.length) {
      report.limitations.push('Custom row height differs in Excel; qualification is not complete.');
    }
    fs.writeFileSync(`${reportPrefix}-verification.json`, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({passed: report.passed,
      styleAndValueChecksPassed: true, heightFailures})}\n`);
    assert.strictEqual(heightFailures.length, 0, `Excel row height differs; see ${reportPrefix}-verification.json`);
  } finally {
    filenames.forEach(filename => { if (fs.existsSync(filename)) fs.unlinkSync(filename); });
    fs.rmdirSync(directory);
  }
}

main().catch(error => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
