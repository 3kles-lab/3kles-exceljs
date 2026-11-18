import {repositoryRoot} from '../repository-root';
// Phase D: one-variable XML ablations on a real historical XLSX, independent Excel readback.
import fs = require('fs');
import path = require('path');
import assert = require('assert');
const {spawnSync} = require('child_process');
import JSZip = require('jszip');

const root = repositoryRoot(__dirname);

async function main() {
  const input = path.resolve(root, '.baseline/phase-c-style-fixtures/historical-height.xlsx');
  const directory = fs.mkdtempSync(path.resolve(root, '.baseline/phase-d-height-'));
  const variants: [string, (xml: string) => string, ((xml: string) => string)?, ((xml: string) => string)?, string?][] = [
    ['baseline', x => x],
    ['no-row-descent', x => x.replace(/(<row\b[^>]*?) x14ac:dyDescent="[^"]*"/g, '$1')],
    ['no-sheet-descent', x => x.replace(/(<sheetFormatPr\b[^>]*?) x14ac:dyDescent="[^"]*"/g, '$1')],
    ['sheet-descent-quarter', x => x.replace(/(<sheetFormatPr\b[^>]*?x14ac:dyDescent=")[^"]*"/, '$10.25"')],
    ['no-all-descent', x => x.replace(/ x14ac:dyDescent="[^"]*"/g, '')],
    ['no-sheet-format', x => x.replace(/<sheetFormatPr\b[^>]*\/>/, '')],
    ['no-row-cell-style', x => x.replace(/ s="\d+"| customFormat="[^"]*"/g, '')],
    ['no-page-setup', x => x.replace(/<pageSetup\b[^>]*\/>/, '')],
    ['page-dpi-96', x => x.replace(/Dpi="4294967295"/g, 'Dpi="96"')],
    ['page-dpi-144', x => x.replace(/Dpi="4294967295"/g, 'Dpi="144"')],
    ['page-no-dpi', x => x.replace(/ (?:horizontal|vertical)Dpi="[^"]*"/g, '')],
    ['no-page-properties', x => x.replace(/<pageSetup\b[^>]*\/>|<pageMargins\b[^>]*\/>/g, '')],
    ['with-sheet-view', x => x.replace('<sheetFormatPr', '<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews><sheetFormatPr')],
    ['with-minimal-sheet-view', x => x.replace('<sheetFormatPr', '<sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr')],
    ['with-normal-sheet-view', x => x.replace('<sheetFormatPr', '<sheetViews><sheetView workbookViewId="0" view="normal"/></sheetViews><sheetFormatPr')],
    ['excel-native', x => x, undefined, undefined, '.baseline/phase-c-style-fixtures/excel-created-height.xlsx'],
    ['excel-native-no-sheet-view', x => x.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, ''),
      undefined, undefined, '.baseline/phase-c-style-fixtures/excel-created-height.xlsx'],
    ['file-version-7', x => x, undefined, x => x.replace(/lastEdited="5" lowestEdited="5"/, 'lastEdited="7" lowestEdited="7"')],
    ['no-file-version', x => x, undefined, x => x.replace(/<fileVersion\b[^>]*\/>/, '')],
    ['no-workbook-pr', x => x, undefined, x => x.replace(/<workbookPr\b[^>]*\/>/, '')],
    ['no-theme-version', x => x, undefined, x => x.replace(/ defaultThemeVersion="[^"]*"/, '')],
    ['with-book-view', x => x, undefined, x => x.replace('<sheets>', '<bookViews><workbookView xWindow="760" yWindow="760" windowWidth="19200" windowHeight="11170"/></bookViews><sheets>')],
    ['full-fonts', x => x, x => x.replace(/<font>([\s\S]*?)<\/font>/g, (all, body) => '<font>' + body +
      (/<sz\b/.test(body) ? '' : '<sz val="11"/>') + (/<name\b/.test(body) ? '' : '<name val="Calibri"/>') + '</font>')],
    ['no-known-fonts', x => x, x => x.replace(/ x14ac:knownFonts="[^"]*"/g, '')],
    ['no-row-descent-full-fonts', x => x.replace(/(<row\b[^>]*?) x14ac:dyDescent="[^"]*"/g, '$1'),
      x => x.replace(/<font>([\s\S]*?)<\/font>/g, (all, body) => '<font>' + body +
        (/<sz\b/.test(body) ? '' : '<sz val="11"/>') + (/<name\b/.test(body) ? '' : '<name val="Calibri"/>') + '</font>')],
    ['no-all-descent-full-fonts', x => x.replace(/ x14ac:dyDescent="[^"]*"/g, ''),
      x => x.replace(/<font>([\s\S]*?)<\/font>/g, (all, body) => '<font>' + body +
        (/<sz\b/.test(body) ? '' : '<sz val="11"/>') + (/<name\b/.test(body) ? '' : '<name val="Calibri"/>') + '</font>')],
  ];
  const files = [];
  for (const [name, changeSheet, changeStyles, changeWorkbook, sourceFile] of variants) {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.resolve(root, sourceFile || input)), {checkCRC32: true});
    const sheet = await zip.file('xl/worksheets/sheet1.xml').async('string');
    const styles = await zip.file('xl/styles.xml').async('string');
    zip.file('xl/worksheets/sheet1.xml', changeSheet(sheet));
    if (changeStyles) zip.file('xl/styles.xml', changeStyles(styles));
    if (changeWorkbook) zip.file('xl/workbook.xml', changeWorkbook(await zip.file('xl/workbook.xml').async('string')));
    const filename = path.join(directory, name + '.xlsx');
    fs.writeFileSync(filename, await zip.generateAsync({type: 'nodebuffer', compression: 'STORE'}));
    await JSZip.loadAsync(fs.readFileSync(filename), {checkCRC32: true});
    files.push(filename);
  }
  const quoted = files.map(f => `'${f.replace(/'/g, "''")}'`).join(',');
  const script = `
$ErrorActionPreference='Stop'
$excel=$null
$book=$null
$result=@()
try {
 $excel=New-Object -ComObject Excel.Application
 $excel.Visible=$false
 $excel.DisplayAlerts=$false
 $excel.AutomationSecurity=3
 foreach($file in @(${quoted})) {
  $book=$excel.Workbooks.Open($file,0,$true,5,'','',$true,2,'',$false,$false,0,$false,$true,0)
  $sheet=$book.Worksheets.Item(1)
  $rows=@()
  foreach($n in @(4,5,6,7,8)) { $rows += [PSCustomObject]@{Row=$n;Height=[double]$sheet.Range("A$n").RowHeight;Value=$sheet.Range("A$n").Value2} }
  $result += [PSCustomObject]@{Variant=[IO.Path]::GetFileNameWithoutExtension($file);Excel=[string]$excel.Version;Rows=$rows}
  $book.Close($false)
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($book)
  $book=$null
 }
 ConvertTo-Json -InputObject $result -Depth 8
} finally {
 if($book){$book.Close($false);[void][Runtime.InteropServices.Marshal]::ReleaseComObject($book)}
 if($excel){$excel.Quit();[void][Runtime.InteropServices.Marshal]::ReleaseComObject($excel)}
 [GC]::Collect();[GC]::WaitForPendingFinalizers()
}
`;
  const child = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64')], {encoding: 'utf8', timeout: 60000, windowsHide: true});
  assert.strictEqual(child.status, 0, String(child.stderr || child.error));
  const results = JSON.parse(child.stdout.trim());
  const report: any = {phase: 'D', timestamp: new Date().toISOString(), input, directory,
    method: 'One-variable XML ablations; real historical XLSX; CRC32 checked; Excel COM normal read-only load', results};
  fs.writeFileSync(path.join(root, 'docs/reports/phase-d-height-ablation.json'), JSON.stringify(report, null, 2) + '\n');
  process.stdout.write(results.map(r => r.Variant + ': ' + r.Rows.map(n => n.Height).join(',')).join('\n') + '\n');
}

main().catch(error => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
