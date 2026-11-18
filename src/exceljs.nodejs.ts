// The historical Node/ES5 entry has no native bootstrap version guard.
import {Workbook, ModelContainer, Enums} from './doc/index.doc';
import {WorkbookWriter, AsyncWorkbookWriter, WorkbookReader} from './stream/xlsx/index.xlsx';

const ExcelJS: any = {
  Workbook,
  ModelContainer,
  stream: {
    xlsx: {
      WorkbookWriter,
      AsyncWorkbookWriter,
      WorkbookReader,
    },
  },
};

Object.assign(ExcelJS, Enums);

export = ExcelJS;
