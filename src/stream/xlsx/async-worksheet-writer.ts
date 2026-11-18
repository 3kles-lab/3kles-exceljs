/* eslint-disable no-await-in-loop */
import WorksheetWriter = require('./worksheet-writer');
import AsyncWorkbookWriter = require('./async-workbook-writer');
import AsyncZipTransport = require('./async-zip-transport');
import Row = require('../../doc/row');
const {AsyncSheetRelsWriter, AsyncSheetCommentsWriter}: typeof import('./async-sheet-parts') = require('./async-sheet-parts');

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
  _lastCommittedRow: number;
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
    this._lastCommittedRow = 0;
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

  _withAsyncCommit(row: Row): Row & {commitAsync(): Promise<void>} {
    if (row && !Object.prototype.hasOwnProperty.call(row, 'commitAsync')) {
      const worksheet = this;
      Object.defineProperty(row, 'commitAsync', {
        value() { return worksheet._commitRowAsync(this); },
      });
    }
    return row as Row & {commitAsync(): Promise<void>};
  }

  getRow(number?: any) {
    this._assertRowsMutable();
    return this._withAsyncCommit(super.getRow(number));
  }

  addRow(value?: any) {
    this._assertRowsMutable();
    return this._withAsyncCommit(super.addRow(value));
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
    const complete = row.number <= this._lastCommittedRow ? Promise.resolve() : undefined;
    return this._workbook._runOperation(row, () => this._commitRowsThrough(row.number), complete);
  }

  async _commitRowsThrough(number: number): Promise<void> {
    if (this._workbook.terminalError) throw this._workbook.terminalError;
    if (this.committed || this._closing) {
      throw codedError('ERR_XLSX_WORKSHEET_COMMITTED', 'The worksheet has already been committed');
    }
    if (!this._headerWritten) await this._ensureOpen();
    while (this._rows.length && this._rowZero <= number) {
      const row = this._rows[0];
      if (row) await this._writeSerialized('_writeRow', row);
      this._rows.shift();
      this._lastCommittedRow = this._rowZero++;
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
    await this._commitRowsThrough(this._rowZero + this._rows.length - 1);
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
    this._rows = null;
    this.committed = true;
    this._closing = false;
    if (!this._commitPromise) this._commitPromise = Promise.resolve();
    if (this._workbook._activeWorksheet === this) this._workbook._activeWorksheet = null;
  }
}

export = AsyncWorksheetWriter;
