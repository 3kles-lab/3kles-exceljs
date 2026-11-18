/* eslint-disable no-await-in-loop */
import WorksheetWriter = require('./worksheet-writer');
import AsyncWorkbookWriter = require('./async-workbook-writer');
import AsyncZipTransport = require('./async-zip-transport');
import Row = require('../../doc/row');
const {AsyncSheetRelsWriter, AsyncSheetCommentsWriter}: typeof import('./async-sheet-parts') = require('./async-sheet-parts');

const MAX_EXCEL_ROW = 1048576;
type AsyncRow = Row & {commitAsync(): Promise<void>};

function codedError(code: string, message: string): Error & {code: string} {
  const error = new Error(message) as Error & {code: string};
  error.code = code;
  return error;
}

class AsyncWorksheetWriter extends WorksheetWriter {
  _workbook: AsyncWorkbookWriter;
  _part: AsyncZipTransport.Part | null;
  _headerWritten: boolean;
  _captureStream: {write(value: AsyncZipTransport.XmlValue): boolean} | null;
  _commitPromise: Promise<void> | null;
  private readonly _pendingRows = new Map<number, AsyncRow>();
  private _lastOpenedRow = 0;
  _closing: boolean;
  _sheetRelsWriter: InstanceType<typeof AsyncSheetRelsWriter>;
  _sheetCommentsWriter: InstanceType<typeof AsyncSheetCommentsWriter>;
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor(options?: any) {
    // The overridden header method defers the legacy constructor's eager XML write.
    super(options);
    this._columns = [];
    this._sheetRelsWriter = new AsyncSheetRelsWriter(options);
    this._sheetCommentsWriter = new AsyncSheetCommentsWriter(this, this._sheetRelsWriter, options);
    this._part = null;
    this._headerWritten = false;
    this._captureStream = null;
    this._commitPromise = null;
    this._closing = false;
  }

  _writeOpenWorksheet() {
    // Synchronous construction must not enqueue arbitrarily large headers/views.
  }

  get stream() {
    if (this._captureStream) return this._captureStream;
    if (!this._part) {
      if (this._workbook.terminalError) throw this._workbook.terminalError;
      this._part = this._workbook._transport.open(`xl/worksheets/sheet${this.id}.xml`);
    }
    return this._part.stream;
  }

  commit() {
    throw codedError('ERR_XLSX_ASYNC_COMMIT_REQUIRED', 'Use worksheet.commitAsync() on an async writer');
  }

  _commitRow() {
    throw codedError('ERR_XLSX_ASYNC_COMMIT_REQUIRED', 'Use row.commitAsync() on an async writer');
  }

  _assertRowsMutable() {
    this._workbook._assertMutable();
    if (this.committed || this._closing) {
      throw codedError('ERR_XLSX_WORKSHEET_COMMITTED', 'The worksheet has already been committed');
    }
  }

  getRow(number: number): AsyncRow {
    this._assertRowsMutable();
    if (number < this._rowZero) {
      throw new Error('Out of bounds: this row has been committed');
    }
    if (!Number.isInteger(number) || number > MAX_EXCEL_ROW) {
      throw new RangeError(`Row number must be between 1 and ${MAX_EXCEL_ROW}`);
    }
    let row = this._pendingRows.get(number);
    if (!row) {
      const worksheet = this;
      row = Object.defineProperty(new Row(this, number), 'commitAsync', {
        value() { return worksheet._commitRowAsync(this); },
      }) as AsyncRow;
      this._pendingRows.set(number, row);
      this._lastOpenedRow = Math.max(this._lastOpenedRow, number);
    }
    return row;
  }

  findRow(number: number) {
    return this._pendingRows.get(number);
  }

  get lastRow() {
    return this.findRow(this._lastOpenedRow);
  }

  addRow(value?: any) {
    const row = this.getRow(this._lastOpenedRow + 1);
    row.values = value;
    return row;
  }

  eachRow(options?: any, iteratee?: any) {
    if (!iteratee) {
      iteratee = options;
      options = undefined;
    }
    const lastRow = this._lastOpenedRow;
    for (let number = this._rowZero; number <= lastRow; number++) {
      const row = options?.includeEmpty ? this.getRow(number) : this.findRow(number);
      if (row && (options?.includeEmpty || row.hasValues)) {
        iteratee(row, number);
      }
    }
  }

  set columns(value) {
    // No setter is called during the legacy superclass constructor.
    this._assertRowsMutable();
    // Preserve the receiver when TypeScript lowers superclass accessors to ES5.
    Object.getOwnPropertyDescriptor(WorksheetWriter.prototype, 'columns').set!.call(this, value);
  }

  get columns() {
    return Object.getOwnPropertyDescriptor(WorksheetWriter.prototype, 'columns').get!.call(this);
  }

  mergeCells(...cells: any[]) {
    this._assertRowsMutable();
    return super.mergeCells(...cells);
  }

  addConditionalFormatting(value?: any) {
    this._assertRowsMutable();
    return super.addConditionalFormatting(value);
  }

  removeConditionalFormatting(value?: any) {
    this._assertRowsMutable();
    return super.removeConditionalFormatting(value);
  }

  addBackgroundImage(value?: any) {
    this._assertRowsMutable();
    return super.addBackgroundImage(value);
  }

  protect(password?: any, options?: any) {
    try {
      this._assertRowsMutable();
      return super.protect(password, options);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  unprotect() {
    this._assertRowsMutable();
    return super.unprotect();
  }

  _serialize(method: string, ...args: any[]): AsyncZipTransport.XmlValue | undefined {
    let fragment: AsyncZipTransport.XmlValue | undefined;
    this._captureStream = {
      write(value?: any) {
        if (fragment !== undefined) throw new Error('Unexpected multiple XML fragments from one serializer');
        // The legacy StringBuf is global and mutable; take ownership before any await.
        fragment = value && typeof value.toBuffer === 'function' ? Buffer.from(value.toBuffer()) : value;
        return true;
      },
    };
    try {
      WorksheetWriter.prototype[method].apply(this, args);
    } finally {
      this._captureStream = null;
    }
    return fragment;
  }

  _writeSerialized(method: string, ...args: any[]): Promise<void> {
    try {
      const fragment = this._serialize(method, ...args);
      return fragment === undefined ? Promise.resolve() : this._part.write(fragment);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  async _ensureOpen(): Promise<void> {
    if (this._headerWritten) return;
    await this._workbook._ensureStarted();
    // Access may have opened the native source for instrumentation, without XML.
    this.stream; // eslint-disable-line no-unused-expressions
    await this._writeSerialized('_writeOpenWorksheet');
    await this._writeSerialized('_writeColumns');
    await this._writeSerialized('_writeOpenSheetData');
    this.startedData = true;
    this._headerWritten = true;
  }

  _commitRowAsync(row: Row): Promise<void> {
    const complete = row.number < this._rowZero ? Promise.resolve() : undefined;
    return this._workbook._runOperation(row, () => this._commitRowsThrough(row.number), complete);
  }

  async _commitRowsThrough(number: number): Promise<void> {
    if (this._workbook.terminalError) throw this._workbook.terminalError;
    if (this.committed || this._closing) {
      throw codedError('ERR_XLSX_WORKSHEET_COMMITTED', 'The worksheet has already been committed');
    }
    if (!this._headerWritten) await this._ensureOpen();
    // Advance the watermark without moving later rows or allocating entries for gaps.
    while (this._rowZero <= number) {
      const row = this._pendingRows.get(this._rowZero);
      if (row) {
        await this._writeSerialized('_writeRow', row);
        this._pendingRows.delete(this._rowZero);
      }
      this._rowZero++;
    }
  }

  commitAsync(): Promise<void> {
    const promise = this._workbook._runOperation(
      this, () => this._commitAsyncInternal(), this.committed ? this._commitPromise : undefined
    );
    if (this._workbook._operation && this._workbook._operation.key === this) this._commitPromise = promise;
    return promise;
  }

  async _commitAsyncInternal(): Promise<void> {
    if (this.committed) return;
    await this._commitRowsThrough(this._lastOpenedRow);
    this._closing = true;
    const methods = [
      '_writeCloseSheetData', '_writeAutoFilter', '_writeMergeCells', '_writeConditionalFormatting',
      '_writeHyperlinks', '_writeDataValidations', '_writeSheetProtection', '_writePageMargins',
      '_writePageSetup', '_writeBackground', '_writeHeaderFooter', '_writeRowBreaks',
      '_writeLegacyData', '_writeCloseWorksheet',
    ];
    for (const method of methods) await this._writeSerialized(method);
    await this._part.end();
    await this._sheetCommentsWriter.writeParts(this._workbook._transport);
    await this._sheetRelsWriter.writePart(this._workbook._transport);
    this.committed = true;
    this._closing = false;
    if (!this._commitPromise) this._commitPromise = Promise.resolve();
    if (this._workbook._activeWorksheet === this) this._workbook._activeWorksheet = null;
  }
}

export = AsyncWorksheetWriter;
