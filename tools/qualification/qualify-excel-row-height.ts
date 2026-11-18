import {repositoryRoot} from '../repository-root';
// Phase D: real XLSX -> independent Excel normal-load -> SaveCopyAs -> ZIP/XML.
/* eslint-disable no-await-in-loop */
import assert = require('assert');
import fs = require('fs');
import os = require('os');
import path = require('path');
const {spawnSync} = require('child_process');
import JSZip = require('jszip');
const ExcelJS: typeof import('../../index.d') = require(repositoryRoot(__dirname));

async function main() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'exceljs-height-qa-'));
  const files = [];
  const expected = [24, 30, 18, 36, 42];
  const inputs = [];
  try {
    for (const mode of ['document', 'legacy', 'async']) {
      for (const view of ['default', 'normal', 'frozen', 'split']) {
        const filename = path.join(directory, `${mode}-${view}.xlsx`);
        const copy = path.join(directory, `${mode}-${view}-copy.xlsx`);
        files.push(filename, copy);
        const book: any = mode === 'document' ? new ExcelJS.Workbook() :
          new ExcelJS.stream.xlsx[mode === 'legacy' ? 'WorkbookWriter' : 'AsyncWorkbookWriter']({filename, useStyles: true});
        const options: any = view === 'default' ? undefined : {views: [view === 'normal' ? {state: 'normal', zoomScale: 125} :
          view === 'frozen' ? {state: 'frozen', xSplit: 1, ySplit: 1} :
            {state: 'split', xSplit: 1200, ySplit: 1500, activePane: 'bottomRight'}]};
        const sheet = book.addWorksheet('Height', options);
        expected.forEach((height, index) => {
          const row = sheet.getRow(index + 4);
          row.height = height;
          if (index % 2 === 0) row.font = {bold: true};
          if (index % 2) row.getCell(1).value = `height${height}`;
        });
        sheet.getCell('A10').value = 'last';
        if (mode === 'document') await book.xlsx.writeFile(filename);
        else await book.commit();
        const zip = await JSZip.loadAsync(fs.readFileSync(filename), {checkCRC32: true});
        const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
        inputs.push({mode, view, filename, copy, hasView: /<sheetView\b/.test(xml),
          heights: [...xml.matchAll(/<row\b[^>]*\bht="([^"]+)"/g)].map(m => Number(m[1]))});
      }
    }
    const quoted = inputs.map(file => `'${file.filename.replace(/'/g, "''")}'`).join(',');
    const script = `
$ErrorActionPreference='Stop'
$excel=$null
$book=$null
$results=@()
try {
 $excel=New-Object -ComObject Excel.Application
 $excel.Visible=$false
 $excel.DisplayAlerts=$false
 $excel.AutomationSecurity=3
 foreach($file in @(${quoted})) {
  $book=$excel.Workbooks.Open($file,0,$true,5,'','',$true,2,'',$false,$false,0,$false,$true,0)
  $sheet=$book.Worksheets.Item(1)
  $heights=@()
  foreach($n in @(4,5,6,7,8)){$heights += [double]$sheet.Range("A$n").RowHeight}
  $copy=$file.Replace('.xlsx','-copy.xlsx')
  $book.SaveCopyAs($copy)
  $results += [PSCustomObject]@{File=[IO.Path]::GetFileNameWithoutExtension($file);Excel=[string]$excel.Version;Build=[string]$excel.Build;Heights=$heights;LastValue=$sheet.Range('A10').Value2;ReadOnly=[bool]$book.ReadOnly;CorruptLoad=0}
  $book.Close($false)
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($book)
  $book=$null
 }
 ConvertTo-Json -InputObject $results -Depth 6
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
    for (let index = 0; index < results.length; index++) {
      const zip = await JSZip.loadAsync(fs.readFileSync(inputs[index].copy), {checkCRC32: true});
      const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
      results[index].inputHasView = inputs[index].hasView;
      results[index].inputHeights = inputs[index].heights;
      results[index].copyHeights = [...xml.matchAll(/<row\b[^>]*\bht="([^"]+)"/g)].map(m => Number(m[1]));
      results[index].crc32Valid = true;
      results[index].passed = JSON.stringify(results[index].Heights) === JSON.stringify(expected) &&
        JSON.stringify(results[index].copyHeights) === JSON.stringify(expected) && results[index].LastValue === 'last';
    }
    const report: any = {phase: 'D', generatedAt: new Date().toISOString(), expected, passed: results.every(r => r.passed),
      method: 'Excel COM read-only CorruptLoad=0, no recovery; original ht unchanged; SaveCopyAs ZIP/XML checked', results};
    const flag = process.argv.indexOf('--report');
    const output = flag < 0 ? path.join(repositoryRoot(__dirname), 'docs/reports/phase-d-height-excel-green.json') : process.argv[flag + 1];
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    process.stdout.write(`${JSON.stringify({passed: report.passed, cases: results.length,
      failures: results.filter(r => !r.passed).map(r => ({file: r.File, heights: r.Heights, copy: r.copyHeights}))})}\n`);
    assert(report.passed, 'Excel heights changed: see the report');
  } finally {
    files.forEach(file => { if (fs.existsSync(file)) fs.unlinkSync(file); });
    fs.rmdirSync(directory);
  }
}

main().catch(error => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
