import {repositoryRoot} from '../repository-root';
'use strict';

// Phase A: generate real XLSX files, inspect their XML and load them again.
// A successful diagnostic run does not mean the desired fidelity tests pass.
import fs = require('fs');
import os = require('os');
import path = require('path');
import JSZip = require('jszip');

const CASES = [
  {name: 'absent-cell', row: 1},
  {name: 'row-style-only', row: 2, rowStyle: true},
  {name: 'explicit-null-styled', row: 3, cellStyle: true},
  {name: 'explicit-undefined-styled', row: 4, cellStyle: true},
  {name: 'explicit-null-unstyled', row: 5},
  {name: 'height-and-row-style', row: 6, rowStyle: true, height: 24},
  {name: 'null-styled-with-value', row: 7, cellStyle: true},
  {name: 'empty-string-styled', row: 8, cellStyle: true, value: ''},
  {name: 'zero-styled', row: 9, cellStyle: true, value: 0},
  {name: 'false-styled', row: 10, cellStyle: true, value: false},
  {name: 'row-style-with-null-cell', row: 11, rowStyle: true},
  {name: 'height-and-null-styled', row: 12, cellStyle: true, height: 24},
  {name: 'sparse-value', row: 20, value: 'last-row'},
];

function populate(worksheet?: any, streaming?: any) {
  return CASES.map(testCase => {
    const row = worksheet.getRow(testCase.row);
    if (testCase.rowStyle) row.font = {bold: true, color: {argb: 'FF123456'}};
    if (testCase.cellStyle) {
      row.getCell(1).font = {italic: true, color: {argb: 'FF654321'}};
      row.getCell(1).numFmt = '0.000';
    }
    if (testCase.height) row.height = testCase.height;
    if (Object.prototype.hasOwnProperty.call(testCase, 'value')) {
      row.getCell(1).value = testCase.value;
    } else if (testCase.name === 'explicit-undefined-styled') {
      row.getCell(1).value = undefined;
    } else if (testCase.name !== 'absent-cell' && testCase.name !== 'row-style-only' &&
               testCase.name !== 'height-and-row-style') {
      row.getCell(1).value = null;
    }
    if (testCase.name === 'null-styled-with-value') row.getCell(2).value = 'sentinel';
    const beforeCommit: any = {
      hasValues: row.hasValues,
      cellCount: row.cellCount,
      hasModel: row.model !== null,
    };
    if (streaming) row.commit();
    return Object.assign({}, testCase, {beforeCommit});
  });
}

async function inspect(filename?: any, ExcelJS?: any, cases?: any) {
  const buffer = fs.readFileSync(filename);
  const zip = await JSZip.loadAsync(buffer, {checkCRC32: true});
  const sheetXml = await zip.file('xl/worksheets/sheet1.xml').async('string');
  const stylesXml = await zip.file('xl/styles.xml').async('string');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.getWorksheet('Cases');
  const results = cases.map(testCase => {
    const rowPattern = new RegExp(`<row\\b[^>]*\\br="${testCase.row}"[^>]*(?:/>|>[\\s\\S]*?</row>)`);
    const cellPattern = new RegExp(`<c\\b[^>]*\\br="A${testCase.row}"[^>]*(?:/>|>[\\s\\S]*?</c>)`);
    const rowXml = (sheetXml.match(rowPattern) || [null])[0];
    const cellXml = rowXml && (rowXml.match(cellPattern) || [null])[0];
    const row = sheet.getRow(testCase.row);
    const cell = row.getCell(1);
    const rowStylePreserved = !testCase.rowStyle ||
      !!(rowXml && /\bs="[1-9]\d*"/.test(rowXml.split('>')[0]) &&
        row.font && row.font.bold === true && row.font.color.argb === 'FF123456');
    const cellStylePreserved = !testCase.cellStyle ||
      !!(cellXml && /\bs="[1-9]\d*"/.test(cellXml) && cell.font &&
        cell.font.italic === true && cell.font.color.argb === 'FF654321' && cell.numFmt === '0.000');
    return Object.assign({}, testCase, {
      rowXml,
      cellXml,
      readback: {
        value: cell.value,
        font: cell.font || null,
        numFmt: cell.numFmt || null,
        rowFont: row.font || null,
        height: row.height || null,
      },
      rowStylePreserved,
      cellStylePreserved,
    });
  });
  return {
    bytes: buffer.length,
    zipCrc32Valid: true,
    serializedRows: (sheetXml.match(/<row\b/g) || []).length,
    stylesCount: Number((stylesXml.match(/<cellXfs\s+count="(\d+)"/) || [null, 0])[1]),
    lastCell: sheet.getCell('A20').value,
    cases: results,
    failures: results.filter(result => !result.rowStylePreserved || !result.cellStylePreserved)
      .map(result => result.name),
  };
}

async function reproduce(options: any = {}) {
  // A caller may compare the installed historical package with this checkout.
  // eslint-disable-next-line import/no-dynamic-require
  const ExcelJS = options.ExcelJS || require(options.modulePath || repositoryRoot(__dirname));
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'exceljs-empty-styles-'));
  const filenames = ['streaming.xlsx', 'document.xlsx'].map(name => path.join(temporaryDirectory, name));
  try {
    const writer = new ExcelJS.stream.xlsx.WorkbookWriter({
      filename: filenames[0], useStyles: true, useSharedStrings: false,
    });
    const cases = populate(writer.addWorksheet('Cases'), true);
    await writer.commit();
    const document = new ExcelJS.Workbook();
    populate(document.addWorksheet('Cases'), false);
    fs.writeFileSync(filenames[1], await document.xlsx.writeBuffer());
    return {
      environment: {node: process.version, platform: process.platform, arch: process.arch},
      options: {useStyles: true, useSharedStrings: false},
      streaming: await inspect(filenames[0], ExcelJS, cases),
      document: await inspect(filenames[1], ExcelJS, cases),
      independentReader: 'Not run: ExcelJS readback plus direct ZIP/XML inspection only.',
    };
  } finally {
    filenames.forEach(filename => { if (fs.existsSync(filename)) fs.unlinkSync(filename); });
    fs.rmdirSync(temporaryDirectory);
  }
}

if (require.main === module) {
  const outputIndex = process.argv.indexOf('--output');
  const moduleIndex = process.argv.indexOf('--module');
  reproduce({modulePath: moduleIndex >= 0 ? path.resolve(process.argv[moduleIndex + 1]) : undefined})
    .then(report => {
      const json = `${JSON.stringify(report, null, 2)}\n`;
      if (outputIndex >= 0) {
        const outputPath = path.resolve(process.argv[outputIndex + 1]);
        fs.mkdirSync(path.dirname(outputPath), {recursive: true});
        fs.writeFileSync(outputPath, json);
      }
      process.stdout.write(json);
    })
    .catch(error => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
}

export = {reproduce};
