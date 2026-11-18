/**
 * Phase B design snapshot. The package exports its live types from index.d.ts.
 * This declaration records the proposed shape before implementation.
 * The proposed public name was ExcelJS.stream.xlsx.AsyncWorkbookWriter.
 * The isolated declaration was used for TypeScript 3.9 checks.
 */
// The .d suffix selects index.d.ts. The index.ts entry points to the built bundle.
import ExcelJS = require('../../index.d');

/**
 * Accepts an abort signal without relying on DOM types.
 * @types/node 14.18.45 omits the listener methods from AbortSignal.
 * Adapt its native signal to this interface before passing it to the writer.
 */
export interface AbortSignalLike {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(type: 'abort', listener: () => void, options?: {once?: boolean}): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

type CommonWriterOptions = Omit<
  Partial<ExcelJS.stream.xlsx.WorkbookStreamWriterOptions>,
  'stream' | 'filename'
> & {
  signal?: AbortSignalLike;
};

/** The writer requires exactly one explicit destination. */
export type AsyncWorkbookWriterOptions = CommonWriterOptions & (
  {stream: import('stream').Writable; filename?: never} |
  {filename: string; stream?: never}
);

/** Worksheet options supported by the streaming writer. */
export type AsyncWorksheetWriterOptions = Partial<ExcelJS.AddWorksheetOptions> & {
  autoFilter?: ExcelJS.AutoFilter;
  useSharedStrings?: boolean;
};

/** Cell references point to the async writer and its worksheet. */
export type AsyncCell = Omit<ExcelJS.Cell,
  'worksheet' | 'workbook' | 'master' | 'merge' | 'isMergedTo'
> & {
  readonly worksheet: AsyncWorksheetWriter;
  readonly workbook: AsyncWorkbookWriter;
  readonly master: AsyncCell;
  merge(master: AsyncCell, ignoreStyle?: boolean): void;
  isMergedTo(master: AsyncCell): boolean;
};

/** Rows in the async writer are committed with commitAsync(). */
export type AsyncRow = Omit<ExcelJS.Row,
  'worksheet' | 'commit' | 'getCell' | 'getCellEx' | 'findCell' | 'eachCell'
> & {
  readonly worksheet: AsyncWorksheetWriter;
  getCell(indexOrKey: number | string): AsyncCell;
  getCellEx(address: ExcelJS.Address): AsyncCell;
  findCell(colNumber: number): AsyncCell | undefined;
  eachCell(callback: (cell: AsyncCell, colNumber: number) => void): void;
  eachCell(options: {includeEmpty: boolean}, callback: (cell: AsyncCell, colNumber: number) => void): void;
  /** Waits for downstream capacity. Use workbook.commit() to finish the output. */
  commitAsync(): Promise<void>;
};

/** Definitions accepted by the streaming worksheet columns setter. */
export type AsyncColumnDefinition = Partial<Pick<ExcelJS.Column,
  'header' | 'key' | 'width' | 'style' | 'hidden' | 'outlineLevel'
>>;

export type AsyncColumn = Omit<ExcelJS.Column, 'worksheet' | 'eachCell' | 'equivalentTo' | 'defn'> & {
  readonly worksheet: AsyncWorksheetWriter;
  eachCell(callback: (cell: AsyncCell, rowNumber: number) => void): void;
  eachCell(options: {includeEmpty: boolean}, callback: (cell: AsyncCell, rowNumber: number) => void): void;
  equivalentTo(other: AsyncColumn): boolean;
  defn: AsyncColumnDefinition;
};

// Select the streaming worksheet methods explicitly. Worksheet also defines
// document methods such as addRows, getRows, insertRow and findRows.
type WorksheetSurface = Pick<ExcelJS.Worksheet,
  'id' | 'name' | 'state' | 'pageSetup' | 'headerFooter' | 'properties' |
  'dimensions' | 'autoFilter' | 'deleteColumnKey' | 'mergeCells' |
  'addConditionalFormatting' | 'removeConditionalFormatting' |
  'addBackgroundImage' | 'getBackgroundImageId' | 'protect' | 'unprotect'
>;

export interface AsyncWorksheetWriter extends WorksheetSurface {
  readonly workbook: AsyncWorkbookWriter;
  readonly views: Array<Partial<ExcelJS.WorksheetView>>;
  readonly lastRow: AsyncRow | undefined;
  readonly committed: boolean;
  /** Assign column definitions here and use getColumn() for instances. */
  columns: AsyncColumnDefinition[];
  getColumn(indexOrKey: number | string): AsyncColumn;
  getColumnKey(key: string): AsyncColumn | undefined;
  setColumnKey(key: string, value: AsyncColumn): void;
  eachColumnKey(callback: (column: AsyncColumn, key: string) => void): void;
  getCell(r: number | string, c?: number | string): AsyncCell;
  findCell(r: number | string, c?: number | string): AsyncCell | undefined;
  findRow(rowNumber: number): AsyncRow | undefined;
  getRow(rowNumber: number): AsyncRow;
  addRow(data: ExcelJS.RowValues): AsyncRow;
  /** Invokes callbacks synchronously and ignores their return values. */
  eachRow(callback: (row: AsyncRow, rowNumber: number) => void): void;
  eachRow(options: {includeEmpty: boolean}, callback: (row: AsyncRow, rowNumber: number) => void): void;
  /** Flushes pending rows and finishes the worksheet XML entry. */
  commitAsync(): Promise<void>;
}

/**
 * Async streaming workbook writer.
 * ADR 0001 defines operation ordering and concurrency.
 */
export declare class AsyncWorkbookWriter {
  constructor(options: AsyncWorkbookWriterOptions);
  readonly stream: import('stream').Writable;
  readonly nextId: number;
  readonly definedNames: ExcelJS.DefinedNames;
  readonly useSharedStrings: boolean;
  creator: string;
  lastModifiedBy: string;
  created: Date;
  modified: Date;
  lastPrinted: Date | undefined;
  views: Array<Partial<ExcelJS.WorkbookView>>;
  /** Commit the previous worksheet before adding the next one. */
  addWorksheet(name?: string, options?: AsyncWorksheetWriterOptions): AsyncWorksheetWriter;
  getWorksheet(indexOrName?: number | string): AsyncWorksheetWriter | undefined;
  addImage(image: ExcelJS.Image): number;
  getImage(id: number): ExcelJS.Image | undefined;
  /** Waits for ZIP finalization and the writable finish, or rejects with the terminal error. */
  commit(): Promise<void>;
  /** Aborts the writer and waits for resource cleanup. */
  abort(reason?: unknown): Promise<void>;
}
