// Differential qualification against a pinned historical package. The checks
// deliberately use both readers plus ZIP/CRC and SAX, rather than trusting one
// ExcelJS round trip to establish that a workbook is correct.
import assert = require('assert');
import fs = require('fs');
import path = require('path');
import crypto = require('crypto');
import JSZip = require('jszip');
import stream = require('stream');
const sax = require('sax');

type Mode = 'document' | 'streaming' | 'csv';
type Status = 'pass' | 'improvement' | 'regression' | 'shared-failure' | 'difference';
type Check = {name: string; ok: boolean; error?: string};
type ReaderObservation = {ok: boolean; assertions: Check[]};
type Variant = {ok: boolean; payloadOk: boolean; bytes?: number; file?: string; assertions: Check[];
  payloadAssertions: Check[]; readers: {[name: string]: ReaderObservation}; error?: string};
type ReaderCompatibility = {producer: string; compatible: boolean; reference: ReaderObservation;
  actual: ReaderObservation};
type PartDifference = {name: string; leftSha256: string; rightSha256: string};
type Comparison = {left: string; right: string; identical: boolean; changedParts: PartDifference[];
  addedParts: string[]; removedParts: string[]};
export type FunctionalCaseResult = {id: string; category: Mode; status: Status; expectedDifference?: string;
  variants: {[name: string]: Variant}; comparisons: Comparison[]; notes?: string[]; knownDefect?: string;
  currentReaderPassesValidPayloads?: boolean; baselineReaderCompatibility?: ReaderCompatibility[]};
type Artifact = {bytes: Buffer; zip?: JSZip; parts: {[name: string]: Buffer}; workbook?: any};
type Definition = {id: string; category: Mode; fill?: (workbook: any) => void | Promise<void>;
  fillStream?: (workbook: any, commit: (row: any) => Promise<void>) => Promise<void>;
  verify: (artifact: Artifact, workbook: any) => void | Promise<void>;
  verifyXml?: (artifact: Artifact) => void; options?: any; improvement?: string;
  notes?: string[]; checkViewsNotMutated?: boolean; knownDefect?: string};

const FIXED_DATE = new Date('2026-11-18T00:00:00.000Z');
const CELL_DATE = new Date('2024-02-29T12:34:56.000Z');
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4i8AAAAASUVORK5CYII=', 'base64');

function metadata(workbook: any) {
  workbook.creator = '3KLES differential qualification';
  workbook.lastModifiedBy = '3KLES differential qualification';
  workbook.created = FIXED_DATE;
  workbook.modified = FIXED_DATE;
}

function sheet(workbook: any, name: string = 'Data', options: any = {}) {
  return workbook.addWorksheet(name, Object.assign({views: [{state: 'normal'}]}, options));
}

function xml(artifact: Artifact, name: string = 'xl/worksheets/sheet1.xml'): string {
  assert(artifact.parts[name], `Missing ZIP part ${name}`);
  return artifact.parts[name].toString('utf8');
}

function canonicalXml(source: string, part: string): Buffer {
  const parser = sax.parser(true, {trim: false, normalize: false});
  const tokens: any[] = [];
  const stack: string[] = [];
  parser.onopentag = (node: any) => {
    const attributes = Object.keys(node.attributes).sort().map(name => {
      // Every pivot writer generates a new UUID. Ignore only this volatile
      // identity attribute in its owning part; relationship/cache IDs remain.
      const value = /^xl\/pivotTables\/pivotTable\d+\.xml$/.test(part) && name === 'xr:uid' ?
        '{VOLATILE-PIVOT-UUID}' : node.attributes[name];
      return [name, value];
    });
    tokens.push(['open', node.name, attributes]);
    stack.push(node.name);
  };
  parser.onclosetag = (name: string) => { tokens.push(['close', name]); stack.pop(); };
  parser.ontext = (value: string) => {
    // Preserve whitespace in actual cell/formula values; ignore pretty-print
    // indentation between XML elements only.
    if (value.trim() || /^(?:t|v|f|formula|formula1|formula2)$/.test(stack[stack.length - 1])) {
      const previous = tokens[tokens.length - 1];
      if (previous && previous[0] === 'text') previous[1] += value;
      else tokens.push(['text', value]);
    }
  };
  parser.oncdata = (value: string) => { tokens.push(['text', value]); };
  parser.write(source).close();
  return Buffer.from(JSON.stringify(tokens));
}

async function unpack(bytes: Buffer): Promise<Artifact> {
  const zip = await JSZip.loadAsync(bytes, {checkCRC32: true});
  const parts: {[name: string]: Buffer} = {};
  for (const name of Object.keys(zip.files).sort()) {
    if (!zip.files[name].dir) {
      parts[name] = await zip.files[name].async('nodebuffer');
      if (/\.(?:xml|rels)$/.test(name)) canonicalXml(parts[name].toString('utf8'), name);
    }
  }
  assert(parts['[Content_Types].xml'], 'The archive must contain OOXML content types');
  return {bytes, zip, parts};
}

function sha256(value: Buffer): string { return crypto.createHash('sha256').update(value).digest('hex'); }

function compare(left: Artifact, right: Artifact, leftName: string, rightName: string): Comparison {
  const leftNames = Object.keys(left.parts).sort();
  const rightNames = Object.keys(right.parts).sort();
  const result: Comparison = {left: leftName, right: rightName, identical: true,
    changedParts: [], addedParts: rightNames.filter(name => !left.parts[name]),
    removedParts: leftNames.filter(name => !right.parts[name])};
  for (const name of leftNames.filter(name => right.parts[name])) {
    const before = /\.(?:xml|rels)$/.test(name) ? canonicalXml(left.parts[name].toString('utf8'), name) : left.parts[name];
    const after = /\.(?:xml|rels)$/.test(name) ? canonicalXml(right.parts[name].toString('utf8'), name) : right.parts[name];
    if (!before.equals(after)) result.changedParts.push({name, leftSha256: sha256(before), rightSha256: sha256(after)});
  }
  result.identical = !result.changedParts.length && !result.addedParts.length && !result.removedParts.length;
  return result;
}

function mixedValues(target: any) {
  target.addRow(['text <&> "quoted"', 0, false, true, -1234.5, CELL_DATE]);
  target.addRow(['éà 漢字 😀', {formula: 'B1+2', result: 2}, {error: '#DIV/0!'},
    {text: '3KLES', hyperlink: 'https://example.com/a?x=1&y=2', tooltip: 'link <&>'},
    {richText: [{font: {bold: true}, text: 'Bold '}, {font: {italic: true}, text: 'é漢'}]}, null]);
  target.getCell('F1').numFmt = 'yyyy-mm-dd hh:mm:ss';
}

function verifyMixed(workbook: any) {
  const target = workbook.getWorksheet('Data');
  assert.strictEqual(target.getCell('A1').value, 'text <&> "quoted"');
  assert.strictEqual(target.getCell('B1').value, 0);
  assert.strictEqual(target.getCell('C1').value, false);
  assert.strictEqual(target.getCell('D1').value, true);
  assert.strictEqual(target.getCell('E1').value, -1234.5);
  assert.strictEqual(target.getCell('F1').value.toISOString(), CELL_DATE.toISOString());
  assert.strictEqual(target.getCell('A2').value, 'éà 漢字 😀');
  assert.strictEqual(target.getCell('B2').value.formula, 'B1+2');
  assert.strictEqual(target.getCell('B2').value.result, 2);
  assert.strictEqual(target.getCell('C2').value.error, '#DIV/0!');
  assert.strictEqual(target.getCell('D2').value.hyperlink, 'https://example.com/a?x=1&y=2');
  assert.strictEqual(target.getCell('E2').value.richText.map(run => run.text).join(''), 'Bold é漢');
  assert.strictEqual(target.getCell('E2').value.richText[0].font.bold, true);
}

function blankStyles(target: any) {
  target.getRow(2).font = {bold: true, color: {argb: 'FF123456'}};
  target.getCell('A3').value = null;
  target.getCell('A3').style = {font: {italic: true, color: {argb: 'FF654321'}}, numFmt: '0.000',
    fill: {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FFFFFF00'}},
    border: {bottom: {style: 'thin'}}, alignment: {horizontal: 'center', wrapText: true},
    protection: {locked: false, hidden: true}};
  target.getCell('A4').value = undefined;
  target.getCell('A4').font = {bold: true};
  target.getRow(5).height = 24;
  target.getCell('A5').value = 0;
  target.getCell('A6').value = false;
  target.getCell('A8').value = 'sentinel';
}

function verifyBlankStyles(workbook: any) {
  const target = workbook.getWorksheet('Data');
  assert.strictEqual(target.getRow(2).font.bold, true, 'Empty row keeps its font');
  assert.strictEqual(target.getCell('A3').font.italic, true, 'Explicit null cell keeps its font');
  assert.strictEqual(target.getCell('A3').numFmt, '0.000');
  assert.strictEqual(target.getCell('A3').fill.fgColor.argb, 'FFFFFF00');
  assert.strictEqual(target.getCell('A3').border.bottom.style, 'thin');
  assert.strictEqual(target.getCell('A3').alignment.wrapText, true);
  assert.strictEqual(target.getCell('A3').protection.locked, false);
  assert.strictEqual(target.getCell('A4').font.bold, true, 'Explicit undefined cell keeps its font');
  assert.strictEqual(target.getRow(5).height, 24);
  assert.strictEqual(target.getCell('A5').value, 0);
  assert.strictEqual(target.getCell('A6').value, false);
  assert.strictEqual(target.getCell('A8').value, 'sentinel');
}

function verifyBlankXml(artifact: Artifact) {
  const source = xml(artifact);
  assert(/<row\b[^>]*\br="2"[^>]*\bs="[1-9]\d*"/.test(source), 'OOXML stores empty row style');
  assert(/<c\b[^>]*\br="A3"[^>]*\bs="[1-9]\d*"/.test(source), 'OOXML stores null cell style');
  assert(/<c\b[^>]*\br="A4"[^>]*\bs="[1-9]\d*"/.test(source), 'OOXML stores undefined cell style');
}

function definitions(): Definition[] {
  const cases: Definition[] = [{
    id: 'document-values', category: 'document',
    fill: workbook => { mixedValues(sheet(workbook)); },
    verify: (_artifact, workbook) => verifyMixed(workbook),
    verifyXml: artifact => {
      assert(/<f>B1\+2<\/f><v>2<\/v>/.test(xml(artifact)), 'Cached formula is encoded');
      assert(xml(artifact, 'xl/sharedStrings.xml').includes('éà 漢字 😀'), 'Unicode exists in OOXML');
    },
  }, {
    id: 'document-styles-layout', category: 'document',
    fill: async workbook => {
      const target = sheet(workbook, 'Data', {views: [{state: 'frozen', xSplit: 1, ySplit: 2}],
        properties: {defaultRowHeight: 18, outlineLevelRow: 1, tabColor: {argb: 'FF112233'}},
        pageSetup: {paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0},
        headerFooter: {oddHeader: '&CComparison', oddFooter: '&P / &N'}});
      target.columns = [{key: 'a', width: 24}, {key: 'b', width: 16}, {key: 'c', hidden: true, width: 10}];
      target.addRows([['heading', 1.25, 4], ['merged', 8, 5], [null, 16, 6]]);
      target.getCell('B1').style = {font: {name: 'Arial', bold: true, color: {argb: 'FF123456'}},
        numFmt: '0.00%', fill: {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FFFFFF00'}},
        alignment: {horizontal: 'right', vertical: 'middle', wrapText: true},
        border: {bottom: {style: 'double', color: {argb: 'FF654321'}}}, protection: {locked: false}};
      target.getRow(3).height = 28;
      target.getRow(3).hidden = true;
      target.getRow(3).outlineLevel = 1;
      target.mergeCells('A2:A3');
      target.autoFilter = 'A1:C3';
      target.pageSetup.printArea = 'A1:C3';
      target.pageSetup.printTitlesRow = '1:1';
      target.getCell('B2').name = 'Amount';
      target.getCell('B2').dataValidation = {type: 'whole', operator: 'between', formulae: [1, 20],
        showErrorMessage: true, errorTitle: 'Invalid', error: 'Use 1 to 20'};
      target.addConditionalFormatting({ref: 'B1:B3', rules: [{type: 'cellIs', operator: 'greaterThan',
        formulae: ['10'], style: {font: {bold: true, color: {argb: 'FFFF0000'}}}}]});
      await target.protect(undefined, {selectLockedCells: false, selectUnlockedCells: true});
    },
    verify: (_artifact, workbook) => {
      const target = workbook.getWorksheet('Data');
      assert.strictEqual(target.getCell('B1').numFmt, '0.00%');
      assert.strictEqual(target.getCell('B1').font.bold, true);
      assert.strictEqual(target.getCell('B1').fill.fgColor.argb, 'FFFFFF00');
      assert.strictEqual(target.getCell('B1').border.bottom.style, 'double');
      assert.strictEqual(target.getCell('B1').protection.locked, false);
      assert.strictEqual(target.getCell('A3').master.address, 'A2');
      assert.strictEqual(target.getCell('A3').value, 'merged');
      assert.strictEqual(target.getRow(3).height, 28);
      assert.strictEqual(target.getRow(3).hidden, true);
      assert.strictEqual(target.getColumn(3).hidden, true);
      assert.strictEqual(target.views[0].state, 'frozen');
      assert.strictEqual(target.views[0].ySplit, 2);
      assert.strictEqual(target.pageSetup.orientation, 'landscape');
      assert.strictEqual(target.headerFooter.oddHeader, '&CComparison');
      assert.strictEqual(target.getCell('B2').name, 'Amount');
      assert.deepStrictEqual(target.getCell('B2').dataValidation.formulae, [1, 20]);
      assert.strictEqual(target.conditionalFormattings[0].rules[0].operator, 'greaterThan');
      assert.strictEqual(target.sheetProtection.sheet, true);
    },
    verifyXml: artifact => {
      const source = xml(artifact);
      ['<mergeCell ref="A2:A3"', '<dataValidation ', '<conditionalFormatting ', '<sheetProtection ']
        .forEach(token => assert(source.includes(token), `OOXML contains ${token}`));
      assert(xml(artifact, 'xl/workbook.xml').includes('name="Amount"'), 'Defined name exists in OOXML');
    },
  }, {
    id: 'document-images-comments', category: 'document',
    fill: workbook => {
      const target = sheet(workbook);
      target.getCell('A1').value = 'annotated';
      target.getCell('A1').note = {texts: [{font: {bold: true}, text: 'Author: '}, {text: 'A note <&> é'}],
        margins: {insetmode: 'custom', inset: [0.1, 0.1, 0.1, 0.1]}};
      const image = workbook.addImage({buffer: PIXEL, extension: 'png'});
      target.addImage(image, 'B2:C4');
    },
    verify: (_artifact, workbook) => {
      const target = workbook.getWorksheet('Data');
      assert.strictEqual(target.getCell('A1').note.texts.map(text => text.text).join(''), 'Author: A note <&> é');
      assert.strictEqual(target.getImages().length, 1);
      assert(Buffer.from(workbook.getImage(target.getImages()[0].imageId).buffer).equals(PIXEL));
    },
    verifyXml: artifact => {
      assert(xml(artifact, 'xl/comments1.xml').includes('A note &lt;&amp;&gt; é'));
      assert(Object.keys(artifact.parts).some(name => /^xl\/drawings\/drawing\d+\.xml$/.test(name)));
      assert(Object.keys(artifact.parts).some(name => /^xl\/media\/image\d+\.png$/.test(name)));
    },
  }, {
    id: 'document-table-totals-readback', category: 'document', knownDefect: 'TABLE-READ-01',
    fill: workbook => {
      const target = sheet(workbook);
      target.addTable({name: 'Orders', ref: 'A1', headerRow: true, totalsRow: true,
        style: {theme: 'TableStyleMedium2', showRowStripes: true},
        columns: [{name: 'Product', totalsRowLabel: 'Total'}, {name: 'Amount', totalsRowFunction: 'sum'}],
        rows: [['Écran <&>', 12], ['Keyboard', 7]]});
    },
    verify: (_artifact, workbook) => {
      const target = workbook.getWorksheet('Data');
      assert.strictEqual(target.getCell('A2').value, 'Écran <&>');
      assert.strictEqual(target.getCell('B2').value, 12);
      assert.strictEqual(target.getCell('A3').value, 'Keyboard');
      assert.strictEqual(target.getCell('B3').value, 7);
      assert.strictEqual(target.getCell('A4').value, 'Total');
      assert.strictEqual(target.getCell('B4').value.formula, 'SUBTOTAL(109,Orders[Amount])');
      const table = target.getTable('Orders');
      assert(table, 'Named table survives readback');
      assert.strictEqual(table.table.name, 'Orders');
      assert.strictEqual(table.ref, 'A1');
      assert.strictEqual(table.table.tableRef, 'A1:B4');
      assert.deepStrictEqual(table.table.rows, [['Écran <&>', 12], ['Keyboard', 7]]);
      assert.strictEqual(table.table.columns[1].totalsRowFunction, 'sum');
    },
    verifyXml: artifact => {
      const source = xml(artifact, 'xl/tables/table1.xml');
      assert(source.includes('name="Orders"'));
      assert(source.includes('totalsRowFunction="sum"'));
      assert(source.includes('TableStyleMedium2'));
      assert(/<c r="A2" t="s"><v>2<\/v><\/c>/.test(xml(artifact)), 'Original first data row is present in the archive');
      assert(/<c r="B2"><v>12<\/v><\/c>/.test(xml(artifact)), 'Original first amount is present in the archive');
      assert(xml(artifact, 'xl/sharedStrings.xml').includes('Écran &lt;&amp;&gt;'));
    },
    notes: ['The historical reader overwrites A2/B2 with totals. The current reader must preserve original data and totals on both producer payloads; historical reader failures remain visible in the matrix.'],
  }, {
    id: 'document-pivot', category: 'document',
    fill: workbook => {
      const source = sheet(workbook, 'Source');
      source.addRows([['Region', 'Category', 'Amount'], ['North', 'A', 12], ['South', 'B', 7], ['North', 'B', 5]]);
      sheet(workbook, 'Pivot').addPivotTable({sourceSheet: source, rows: ['Region'], columns: ['Category'],
        values: ['Amount'], metric: 'sum'});
    },
    verify: (_artifact, workbook) => {
      assert.strictEqual(workbook.getWorksheet('Source').getCell('C4').value, 5);
      assert(workbook.getWorksheet('Pivot'));
    },
    verifyXml: artifact => {
      const table = xml(artifact, 'xl/pivotTables/pivotTable1.xml');
      const cache = xml(artifact, 'xl/pivotCache/pivotCacheDefinition1.xml');
      const records = xml(artifact, 'xl/pivotCache/pivotCacheRecords1.xml');
      assert(/<rowFields count="1">/.test(table));
      assert(/<colFields count="1">/.test(table));
      assert(table.includes('Sum of Amount'));
      assert(cache.includes('name="Region"'));
      assert(/<pivotCacheRecords[^>]*\bcount="3"/.test(records));
    },
    notes: ['Pivot UUID xr:uid alone is normalized. Pivot-reader support is limited; cache/field XML is checked directly.'],
  }, {
    id: 'document-1904-date-system', category: 'document',
    fill: workbook => { workbook.properties.date1904 = true; sheet(workbook).getCell('A1').value = CELL_DATE; },
    verify: (_artifact, workbook) => {
      assert.strictEqual(workbook.properties.date1904, true);
      assert.strictEqual(workbook.getWorksheet('Data').getCell('A1').value.toISOString(), CELL_DATE.toISOString());
    },
    verifyXml: artifact => assert(xml(artifact, 'xl/workbook.xml').includes('date1904="1"')),
  }, {
    id: 'document-empty-styles', category: 'document', improvement: 'Preserve styled rows and null/undefined cells without values',
    fill: workbook => blankStyles(sheet(workbook)), verify: (_artifact, workbook) => verifyBlankStyles(workbook),
    verifyXml: verifyBlankXml,
  }, {
    id: 'document-empty-string-readback', category: 'document',
    fill: workbook => { sheet(workbook).getCell('A1').value = ''; },
    verify: (_artifact, workbook) => assert.strictEqual(workbook.getWorksheet('Data').getCell('A1').value, '',
      'An explicit empty string should round trip as a string'),
    verifyXml: artifact => assert(/<c\b[^>]*r="A1"/.test(xml(artifact))),
    notes: ['Known historical RD-01 is tested as an invariant, so a shared failure cannot be mistaken for compatibility success.'],
  }, {
    id: 'csv-escaping-unicode', category: 'csv',
    fill: workbook => sheet(workbook).addRows([['id', 'text', 'amount'], [1, 'comma, "quote"', 12.5],
      [2, 'line1\nline2 é漢', -3], [3, ' leading and trailing ', 0]]),
    verify: (_artifact, workbook) => {
      const target = workbook.worksheets[0];
      assert.strictEqual(target.getCell('A2').value, 1);
      assert.strictEqual(target.getCell('B2').value, 'comma, "quote"');
      assert.strictEqual(target.getCell('B3').value, 'line1\nline2 é漢');
      assert.strictEqual(target.getCell('B4').value, ' leading and trailing ');
      assert.strictEqual(target.getCell('C4').value, 0);
    },
    verifyXml: artifact => {
      const csv = artifact.bytes.toString('utf8');
      assert(csv.includes('"comma, ""quote"""'));
      assert(csv.includes('"line1\nline2 é漢"'));
    },
  }];

  cases.push({id: 'document-table-without-totals', category: 'document',
    fill: workbook => {
      sheet(workbook).addTable({name: 'Orders', ref: 'A1', headerRow: true, totalsRow: false,
        columns: [{name: 'Product'}, {name: 'Amount'}], rows: [['Écran <&>', 12], ['Keyboard', 7]]});
    },
    verify: (_artifact, workbook) => {
      const target = workbook.getWorksheet('Data');
      assert.strictEqual(target.getCell('A2').value, 'Écran <&>');
      assert.strictEqual(target.getCell('B2').value, 12);
      assert.strictEqual(target.getCell('B3').value, 7);
      assert.strictEqual(target.getTable('Orders').table.name, 'Orders');
    },
    verifyXml: artifact => assert(xml(artifact, 'xl/tables/table1.xml').includes('name="Orders"')),
  });

  for (const useStyles of [false, true]) {
    for (const useSharedStrings of [false, true]) {
      cases.push({id: `streaming-styles-${useStyles}-shared-${useSharedStrings}`, category: 'streaming',
        options: {useStyles, useSharedStrings},
        fillStream: async (workbook, commit) => {
          const target = sheet(workbook);
          target.columns = [{width: 22}, {width: 12}, {width: 12}];
          target.mergeCells('A1:C1');
          target.getCell('A1').value = 'Merged heading';
          target.getCell('A1').font = {bold: true};
          await commit(target.getRow(1));
          const row = target.addRow(['é<&> 漢 😀', 0, false]);
          row.getCell(2).numFmt = '0.000';
          row.getCell(1).font = {italic: true};
          await commit(row);
          const last = target.addRow([{formula: 'B2+3', result: 3},
            {text: 'link', hyperlink: 'https://example.com/?a=1&b=2'}, 'Repeated']);
          last.getCell(3).note = 'stream note é';
          last.getCell(2).dataValidation = {type: 'list', allowBlank: true, formulae: ['"link,other"']};
          await commit(last);
        },
        verify: (_artifact, workbook) => {
          const target = workbook.getWorksheet('Data');
          assert.strictEqual(target.getCell('C1').master.address, 'A1');
          assert.strictEqual(target.getCell('A2').value, 'é<&> 漢 😀');
          assert.strictEqual(target.getCell('B2').value, 0);
          assert.strictEqual(target.getCell('C2').value, false);
          assert.strictEqual(target.getCell('A3').value.formula, 'B2+3');
          assert.strictEqual(target.getCell('A3').value.result, 3);
          assert.strictEqual(target.getCell('B3').value.hyperlink, 'https://example.com/?a=1&b=2');
          assert.strictEqual(target.getCell('B3').dataValidation.type, 'list');
          const note = target.getCell('C3').note;
          assert.strictEqual(typeof note === 'string' ? note : note.texts.map(text => text.text).join(''), 'stream note é');
          if (useStyles) {
            assert.strictEqual(target.getCell('A1').font.bold, true);
            assert.strictEqual(target.getCell('A2').font.italic, true);
            assert.strictEqual(target.getCell('B2').numFmt, '0.000');
          }
        },
        verifyXml: artifact => {
          assert(/<mergeCell ref="A1:C1"/.test(xml(artifact)));
          assert(/<f>B2\+3<\/f><v>3<\/v>/.test(xml(artifact)));
          assert.strictEqual(!!artifact.parts['xl/sharedStrings.xml'], useSharedStrings);
        }});
    }
  }

  cases.push({id: 'streaming-empty-styles', category: 'streaming', options: {useStyles: true},
    improvement: 'Preserve styled rows and null/undefined cells without values',
    fillStream: async (workbook, commit) => {
      const target = sheet(workbook);
      blankStyles(target);
      for (let number = 1; number <= 8; number++) await commit(target.getRow(number));
    }, verify: (_artifact, workbook) => verifyBlankStyles(workbook), verifyXml: verifyBlankXml,
  });

  cases.push({id: 'streaming-empty-string-readback', category: 'streaming', knownDefect: 'RD-01',
    options: {useStyles: true, useSharedStrings: false},
    fillStream: async (workbook, commit) => {
      const target = sheet(workbook);
      const row = target.addRow(['']);
      row.getCell(1).font = {italic: true};
      await commit(row);
    },
    verify: (_artifact, workbook) => assert.strictEqual(workbook.getWorksheet('Data').getCell('A1').value, '',
      'An explicit inline empty string should round trip as a string'),
    verifyXml: artifact => assert(/<c r="A1" s="1" t="str"><v><\/v><\/c>/.test(xml(artifact))),
    notes: ['Historical RD-01 affects inline empty strings; document shared-string round trips pass separately.'],
  });

  for (const category of ['document', 'streaming'] as Mode[]) for (const emptyArray of [false, true]) {
    cases.push({id: `${category}-default-view-${emptyArray ? 'empty' : 'absent'}`, category,
      improvement: 'Write a minimal normal sheetView without changing the public views array', checkViewsNotMutated: true,
      fill: workbook => {
        const target = workbook.addWorksheet('Data', emptyArray ? {views: []} : undefined);
        target.addRow(['unchanged payload', 0, false]);
      },
      fillStream: async (workbook, commit) => {
        const target = workbook.addWorksheet('Data', emptyArray ? {views: []} : undefined);
        await commit(target.addRow(['unchanged payload', 0, false]));
      },
      verify: (_artifact, workbook) => {
        assert.strictEqual(workbook.getWorksheet('Data').getCell('A1').value, 'unchanged payload');
      },
      verifyXml: artifact => {
        const source = xml(artifact);
        assert(/<sheetViews><sheetView workbookViewId="0"\/><\/sheetViews>/.test(source), 'Minimal Excel-compatible normal view');
        assert(!/xSplit|ySplit|state="frozen"/.test(source), 'No unintended frozen panes');
      },
    });
  }
  return cases;
}

async function produce(definition: Definition, ExcelJS: any, kind: string, directory: string,
  variant: Variant): Promise<Artifact> {
  let bytes: Buffer;
  if (definition.category === 'streaming') {
    const chunks: Buffer[] = [];
    const sink = new stream.Writable({write(chunk: any, _encoding: string, callback: (error?: Error) => void) {
      chunks.push(Buffer.from(chunk)); callback();
    }});
    const asynchronous = kind === 'currentAsync';
    const Constructor = asynchronous ? ExcelJS.stream.xlsx.AsyncWorkbookWriter : ExcelJS.stream.xlsx.WorkbookWriter;
    const workbook = new Constructor(Object.assign({stream: sink, useStyles: true, useSharedStrings: false,
      created: FIXED_DATE, modified: FIXED_DATE, creator: '3KLES differential qualification',
      lastModifiedBy: '3KLES differential qualification', zip: {zlib: {level: 6}}}, definition.options));
    try {
      await definition.fillStream(workbook, async row => {
        if (asynchronous) await row.commitAsync();
        else assert.strictEqual(row.commit(), undefined, 'The legacy row commit return value remains void');
      });
      if (definition.checkViewsNotMutated) {
        assert.deepStrictEqual(workbook.getWorksheet('Data').views, [], 'Writing default views must not mutate the public model');
      }
      if (asynchronous) await workbook.getWorksheet('Data').commitAsync();
      else assert.strictEqual(workbook.getWorksheet('Data').commit(), undefined, 'The legacy worksheet commit remains void');
      await workbook.commit();
      if (definition.checkViewsNotMutated) assert.deepStrictEqual(workbook.getWorksheet('Data').views, []);
      bytes = Buffer.concat(chunks);
    } finally {
      if (asynchronous) await workbook.abort().catch(() => {});
      else { workbook.zip.abort(); workbook.zip.destroy(); }
      sink.destroy();
    }
  } else {
    const workbook = new ExcelJS.Workbook();
    metadata(workbook);
    await definition.fill(workbook);
    if (definition.checkViewsNotMutated) assert.deepStrictEqual(workbook.getWorksheet('Data').views, []);
    bytes = Buffer.from(definition.category === 'csv' ? await workbook.csv.writeBuffer({sheetName: 'Data'}) :
      await workbook.xlsx.writeBuffer());
    if (definition.checkViewsNotMutated) assert.deepStrictEqual(workbook.getWorksheet('Data').views, []);
  }
  variant.bytes = bytes.length;
  variant.file = path.join(directory, `${kind}.${definition.category === 'csv' ? 'csv' : 'xlsx'}`);
  fs.writeFileSync(variant.file, bytes);
  return definition.category === 'csv' ? {bytes, parts: {'workbook.csv': bytes}} : unpack(bytes);
}

function errorText(error: any): string { return error && error.message || String(error); }

async function check(name: string, operation: () => any): Promise<Check> {
  try { await operation(); return {name, ok: true}; }
  catch (error) { return {name, ok: false, error: errorText(error)}; }
}

function sameReaderOutcome(left: ReaderObservation, right: ReaderObservation): boolean {
  if (!left || !right) return false;
  if (right.ok) return true;
  // A broken historical reader may remain broken on identical valid payloads.
  // Its exact failure must match the historical producer's reference failure.
  return !left.ok && JSON.stringify(left.assertions.filter(item => !item.ok).map(item => item.error)) ===
    JSON.stringify(right.assertions.filter(item => !item.ok).map(item => item.error));
}

function replaceOnce(source: string, token: string, replacement: string = ''): string {
  assert.strictEqual(source.split(token).length, 2, `Expected exactly one known XML fragment: ${token}`);
  return source.replace(token, replacement);
}

function undoExpectedStyleFix(artifact: Artifact, category: Mode): Artifact {
  let source = xml(artifact);
  let styles = xml(artifact, 'xl/styles.xml');
  source = replaceOnce(source, '<row r="2" s="1" customFormat="1" x14ac:dyDescent="0.25"/>');
  if (category === 'document') {
    source = replaceOnce(source, '<dimension ref="A2:A8"/>', '<dimension ref="A3:A8"/>');
    source = replaceOnce(source, '<c r="A3" s="2"/>', '<c r="A3" s="1"/>');
    source = replaceOnce(source, '<c r="A4" s="3"/>', '<c r="A4" s="2"/>');
    styles = replaceOnce(styles, '<font><b/><color rgb="FF123456"/></font>');
    styles = replaceOnce(styles, '<fonts count="4"', '<fonts count="3"');
    styles = replaceOnce(styles, '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>');
    styles = replaceOnce(styles, '<cellXfs count="4">', '<cellXfs count="3">');
    styles = styles.replace(/fontId="([23])"/g, (_match, id) => `fontId="${Number(id) - 1}"`);
  } else {
    source = replaceOnce(source, '<row r="3" spans="1:1" x14ac:dyDescent="0.25"><c r="A3" s="2"/></row>');
    source = replaceOnce(source, '<row r="4" spans="1:1" x14ac:dyDescent="0.25"><c r="A4" s="3"/></row>');
    styles = replaceOnce(styles, '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.000"/></numFmts>');
    styles = replaceOnce(styles, '<fonts count="4"', '<fonts count="1"');
    for (const token of ['<font><b/><color rgb="FF123456"/></font>', '<font><i/><color rgb="FF654321"/></font>', '<font><b/></font>']) {
      styles = replaceOnce(styles, token);
    }
    styles = replaceOnce(styles, '<fills count="3">', '<fills count="2">');
    styles = replaceOnce(styles, '<fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill>');
    styles = replaceOnce(styles, '<borders count="2">', '<borders count="1">');
    styles = replaceOnce(styles, '<border><left/><right/><top/><bottom style="thin"/><diagonal/></border>');
    styles = replaceOnce(styles, '<cellXfs count="4">', '<cellXfs count="1">');
    styles = replaceOnce(styles, '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>');
    styles = replaceOnce(styles, '<xf numFmtId="164" fontId="2" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1"><alignment horizontal="center" wrapText="1"/><protection locked="0" hidden="1"/></xf>');
    styles = replaceOnce(styles, '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>');
  }
  return Object.assign({}, artifact, {parts: Object.assign({}, artifact.parts, {
    'xl/worksheets/sheet1.xml': Buffer.from(source), 'xl/styles.xml': Buffer.from(styles),
  })});
}

function onlyExpectedDifference(definition: Definition, comparison: Comparison, artifacts: {[name: string]: Artifact}): boolean {
  if (comparison.left === 'current' && comparison.right === 'currentAsync') return comparison.identical;
  if (!definition.improvement) return comparison.identical;
  if (comparison.addedParts.length || comparison.removedParts.length) return false;
  try {
    const right = artifacts[comparison.right];
    const normalized = definition.checkViewsNotMutated ? Object.assign({}, right, {
      parts: Object.assign({}, right.parts, {'xl/worksheets/sheet1.xml': Buffer.from(replaceOnce(xml(right),
        '<sheetViews><sheetView workbookViewId="0"/></sheetViews>'))}),
    }) : undoExpectedStyleFix(right, definition.category);
    return compare(artifacts[comparison.left], normalized, comparison.left, comparison.right).identical;
  } catch (_error) { return false; }
}

export async function runFunctionalComparison(options: {current: any; baseline: any; outputDir: string}): Promise<{
  cases: FunctionalCaseResult[]; summary: {[name: string]: number}; limitations: string[];
}> {
  const results: FunctionalCaseResult[] = [];
  for (const definition of definitions()) {
    const directory = path.join(options.outputDir, definition.id);
    fs.mkdirSync(directory, {recursive: true});
    const result: FunctionalCaseResult = {id: definition.id, category: definition.category, status: 'pass',
      variants: {}, comparisons: [], expectedDifference: definition.improvement, notes: definition.notes};
    result.knownDefect = definition.knownDefect;
    const artifacts: {[name: string]: Artifact} = {};
    const kinds = definition.category === 'streaming' ? ['baseline', 'current', 'currentAsync'] : ['baseline', 'current'];
    for (const kind of kinds) {
      const variant: Variant = {ok: true, payloadOk: true, assertions: [], payloadAssertions: [], readers: {}};
      result.variants[kind] = variant;
      const ExcelJS = kind === 'baseline' ? options.baseline : options.current;
      try {
        const artifact = await produce(definition, ExcelJS, kind, directory, variant);
        artifacts[kind] = artifact;
        const serialized = {name: definition.category === 'csv' ? 'CSV serialized' : 'All ZIP CRC32 and XML syntax', ok: true};
        variant.assertions.push(serialized);
        variant.payloadAssertions.push(serialized);
        if (definition.verifyXml) {
          const payload = await check('Independent payload invariants', () => definition.verifyXml(artifact));
          variant.assertions.push(payload);
          variant.payloadAssertions.push(payload);
          variant.payloadOk = payload.ok;
        }
        for (const readerName of ['baseline', 'current']) {
          const observed = await check(`Read and validate with ${readerName}`, async () => {
            const Reader = readerName === 'baseline' ? options.baseline : options.current;
            const workbook = new Reader.Workbook();
            if (definition.category === 'csv') await workbook.csv.read(stream.Readable.from([artifact.bytes]));
            else await workbook.xlsx.load(artifact.bytes);
            await definition.verify(artifact, workbook);
          });
          variant.assertions.push(observed);
          variant.readers[readerName] = {ok: observed.ok, assertions: [observed]};
        }
        variant.ok = variant.payloadOk && variant.readers[kind === 'baseline' ? 'baseline' : 'current'].ok;
      } catch (error) {
        variant.ok = false;
        variant.payloadOk = false;
        variant.error = errorText(error);
      }
    }
    if (artifacts.baseline && artifacts.current) result.comparisons.push(compare(artifacts.baseline, artifacts.current, 'baseline', 'current'));
    if (artifacts.baseline && artifacts.currentAsync) result.comparisons.push(compare(artifacts.baseline, artifacts.currentAsync, 'baseline', 'currentAsync'));
    if (artifacts.current && artifacts.currentAsync) result.comparisons.push(compare(artifacts.current, artifacts.currentAsync, 'current', 'currentAsync'));
    const currentKinds = kinds.filter(kind => kind !== 'baseline');
    const reference = result.variants.baseline.readers.baseline;
    result.baselineReaderCompatibility = currentKinds.filter(kind => result.variants[kind].payloadOk).map(kind => ({
      producer: kind, reference, actual: result.variants[kind].readers.baseline,
      compatible: sameReaderOutcome(reference, result.variants[kind].readers.baseline),
    }));
    result.currentReaderPassesValidPayloads = kinds.filter(kind => result.variants[kind].payloadOk)
      .every(kind => result.variants[kind].readers.current && result.variants[kind].readers.current.ok);
    const currentOk = currentKinds.every(kind => result.variants[kind].ok) &&
      result.currentReaderPassesValidPayloads && result.baselineReaderCompatibility.every(item => item.compatible);
    const baselineOk = result.variants.baseline.ok;
    const unexpectedDiff = result.comparisons.some(comparison => !onlyExpectedDifference(definition, comparison, artifacts));
    if (!currentOk && baselineOk) result.status = 'regression';
    else if (unexpectedDiff) result.status = 'difference';
    else if (!currentOk && !baselineOk) result.status = 'shared-failure';
    else if (currentOk && !baselineOk) result.status = 'improvement';
    else if (result.comparisons.some(comparison => !comparison.identical)) result.status = 'improvement';
    results.push(result);
  }
  const summary: {[name: string]: number} = {cases: results.length, pass: 0, improvement: 0,
    regression: 0, 'shared-failure': 0, difference: 0};
  results.forEach(result => { summary[result.status]++; });
  return {cases: results, summary, limitations: [
    'Deterministic fixtures are a regression sample, not proof for every workbook or every Excel feature.',
    'Both ExcelJS readers share ancestry; independent checks cover ZIP CRC32, SAX syntax and selected payload invariants.',
    'Producer payload checks and each reader outcome are recorded separately. The current reader must pass every valid payload; unchanged historical-reader failures remain visible and cannot whitelist a current-reader failure.',
    'XML attributes are sorted and inter-element indentation ignored; only generated pivot xr:uid is normalized. ZIP framing, timestamps and compression bytes are not compared.',
    'Fixed created/modified metadata, explicit normal views and image bytes are held constant in parity fixtures.',
    'Async fixtures use a memory sink to inspect outputs; these functional cases do not measure bounded memory or backpressure.',
    'No Microsoft Excel/LibreOffice opening, formula recalculation, charts or full OOXML-schema validation is performed by this module.',
  ]};
}
