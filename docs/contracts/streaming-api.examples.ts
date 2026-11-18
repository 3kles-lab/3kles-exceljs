/**
 * Examples of the public async streaming API.
 * TypeScript checks these functions without executing them.
 * The examples use the package constructor and declarations.
 */
// Import the public declarations directly.
import * as ExcelJSTypes from '../../index.d';
import {Readable, Writable} from 'stream';

const ExcelJS: typeof ExcelJSTypes = require('../..');
const AsyncWorkbookWriter = ExcelJS.stream.xlsx.AsyncWorkbookWriter;
type AbortSignalLike = ExcelJSTypes.stream.xlsx.AbortSignalLike;
type AsyncCell = ExcelJSTypes.stream.xlsx.AsyncCell;
type AsyncColumn = ExcelJSTypes.stream.xlsx.AsyncColumn;
type AsyncRow = ExcelJSTypes.stream.xlsx.AsyncRow;
type AsyncWorkbookWriter = ExcelJSTypes.stream.xlsx.AsyncWorkbookWriter;
type AsyncWorksheetWriter = ExcelJSTypes.stream.xlsx.AsyncWorksheetWriter;

export interface ExportRecord {
  label: string;
  quantity: number;
}

// This guard supplies the listener methods missing from the Node 14 declarations
// while keeping the AbortSignalLike contract and avoiding DOM types.
function hasAbortMethods(
  signal: {readonly aborted: boolean; readonly reason?: unknown}
): signal is AbortSignalLike {
  return typeof Reflect.get(signal, 'addEventListener') === 'function' &&
    typeof Reflect.get(signal, 'removeEventListener') === 'function';
}

/** Create the async writer and await each row and worksheet commit. */
export async function exportRecords(
  destination: Writable,
  records: ReadonlyArray<ExportRecord>,
  signal?: AbortSignalLike
): Promise<void> {
  const workbook = new AsyncWorkbookWriter({
    stream: destination,
    useStyles: true,
    useSharedStrings: false,
    zip: {zlib: {level: 6}},
    signal,
  });
  try {
    const sheet = workbook.addWorksheet('Records', {views: [{state: 'frozen', ySplit: 1}]});
    sheet.columns = [{key: 'label', width: 30}, {key: 'quantity', width: 12}];
    for (const record of records) {
      const row = sheet.addRow({label: record.label, quantity: record.quantity});
      row.getCell('quantity').numFmt = '0';
      await row.commitAsync();
    }
    await sheet.commitAsync();

    // Add the next worksheet after the previous one has finished.
    const summary = workbook.addWorksheet('Summary');
    await summary.addRow(['Record count', records.length]).commitAsync();
    await summary.commitAsync();
    await workbook.commit();
  } catch (error) {
    try {
      await workbook.abort(error);
    } catch (cleanupError) {
      console.error('Nettoyage incomplet du writer XLSX', cleanupError);
    }
    throw error;
  }
}

/** Exclusive creation (wx) rejects paths that already exist. */
export async function createFile(filename: string): Promise<void> {
  const workbook = new AsyncWorkbookWriter({filename, useStyles: true});
  const sheet = workbook.addWorksheet('Sparse');
  const row = sheet.getRow(20);
  row.getCell('B').value = 'last-row';
  await row.commitAsync();
  await sheet.commitAsync();
  await workbook.commit();
}

/** Compile-time assertions for the public API. */
// The Node 14 declarations omit the listener methods on AbortController.signal
// even though they are available at runtime.
export function checkTypesOnly(destination: Writable, signal: AbortSignalLike): void {
  const controller = new AbortController();
  if (hasAbortMethods(controller.signal)) {
    const compatibleSignal: AbortSignalLike = controller.signal;
    const withNativeSignal = new AsyncWorkbookWriter({stream: destination, signal: compatibleSignal});
    void withNativeSignal;
  }

  const legacy = new ExcelJS.stream.xlsx.WorkbookWriter({stream: destination});
  const legacySheet = legacy.addWorksheet('Legacy');
  const legacyRow = legacySheet.addRow(['old API']);
  const rowReturn: void = legacyRow.commit();
  const sheetReturn: void = legacySheet.commit();
  const workbookReturn: Promise<void> = legacy.commit();
  void rowReturn;
  void sheetReturn;
  void workbookReturn;

  // @ts-expect-error Legacy commit returns void.
  const notAwaitable: Promise<void> = legacyRow.commit();
  // @ts-expect-error Legacy rows expose only the synchronous commit.
  legacyRow.commitAsync();
  // @ts-expect-error Legacy worksheets expose only the synchronous commit.
  legacySheet.commitAsync();
  const publicConstructor: typeof AsyncWorkbookWriter = ExcelJS.stream.xlsx.AsyncWorkbookWriter;
  void publicConstructor;

  const proposed = new AsyncWorkbookWriter({stream: destination, signal, useSharedStrings: true});
  const sheet: AsyncWorksheetWriter = proposed.addWorksheet('Async', {
    useSharedStrings: false,
    autoFilter: 'A1:B1',
  });
  const row: AsyncRow = sheet.addRow([0, false, '', null]);
  const cell: AsyncCell = row.getCell(1);
  const column: AsyncColumn = sheet.getColumn(1);
  const sameSheet: AsyncWorksheetWriter = row.worksheet;
  const sameWriter: AsyncWorkbookWriter = sheet.workbook;
  const cellSheetCommit: Promise<void> = cell.worksheet.commitAsync();
  const cellWorkbookCommit: Promise<void> = cell.workbook.commit();
  const cellMaster: AsyncCell = cell.master;
  const worksheetCell: AsyncCell = sheet.getCell('A1');
  const foundCell: AsyncCell | undefined = sheet.findCell(1, 1);
  const columnSheet: AsyncWorksheetWriter = column.worksheet;
  row.eachCell(current => {
    const owner: AsyncWorkbookWriter = current.workbook;
    void owner;
  });
  column.eachCell(current => {
    const owner: AsyncWorksheetWriter = current.worksheet;
    void owner;
  });
  sheet.eachColumnKey(current => {
    const owner: AsyncWorksheetWriter = current.worksheet;
    void owner;
  });
  const keyedColumn = sheet.getColumnKey('label');
  if (keyedColumn) {
    const owner: AsyncWorksheetWriter = keyedColumn.worksheet;
    void owner;
  }
  cell.merge(row.getCell(2));
  cell.isMergedTo(cell.master);
  column.equivalentTo(sheet.getColumn(2));
  const rowCommit: Promise<void> = row.commitAsync();
  const sheetCommit: Promise<void> = sheet.commitAsync();
  const finalCommit: Promise<void> = proposed.commit();
  const abort: Promise<void> = proposed.abort(new Error('consumer stopped'));
  void sameSheet;
  void sameWriter;
  void cellSheetCommit;
  void cellWorkbookCommit;
  void cellMaster;
  void worksheetCell;
  void foundCell;
  void columnSheet;
  void rowCommit;
  void sheetCommit;
  void finalCommit;
  void abort;

  // @ts-expect-error Async rows use commitAsync.
  row.commit();
  // @ts-expect-error The cell keeps the async worksheet type.
  cell.worksheet.commit();
  // @ts-expect-error The cell refers to the async workbook writer.
  cell.workbook.xlsx.writeBuffer();
  // @ts-expect-error The master cell keeps its async worksheet type.
  cell.master.worksheet.commit();
  // @ts-expect-error Worksheet.getCell returns an async cell.
  sheet.getCell('A1').worksheet.commit();
  // @ts-expect-error Row.findCell also returns an async cell when present.
  row.findCell(1)!.worksheet.commit();
  // @ts-expect-error The column keeps the async worksheet type.
  column.worksheet.commit();
  // @ts-expect-error Column.eachCell supplies async cells.
  column.eachCell(current => current.worksheet.commit());
  // @ts-expect-error Row.eachCell supplies cells from the async workbook writer.
  row.eachCell(current => current.workbook.xlsx.writeBuffer());
  // @ts-expect-error Use getColumn() to retrieve a column instance.
  sheet.columns[0].worksheet;
  // @ts-expect-error Async worksheets use commitAsync.
  sheet.commit();
  // @ts-expect-error The async writer has a separate type from the document workbook.
  proposed.xlsx.writeBuffer();
  // @ts-expect-error The streaming worksheet only exposes addRow.
  sheet.addRows([['unsupported']]);
  // @ts-expect-error The streaming worksheet only exposes getRow.
  sheet.getRows(1, 10);
  // @ts-expect-error The constructor requires destination options.
  new AsyncWorkbookWriter();
  // @ts-expect-error The options require an explicit destination.
  new AsyncWorkbookWriter({useStyles: true});
  // @ts-expect-error Choose either stream or filename.
  new AsyncWorkbookWriter({stream: destination, filename: 'duplicate.xlsx'});
  // @ts-expect-error The destination must implement Writable.
  new AsyncWorkbookWriter({stream: new Readable()});
  // @ts-expect-error The transport queue is managed internally.
  new AsyncWorkbookWriter({stream: destination, queueBytes: 1});
  void notAwaitable;
}
