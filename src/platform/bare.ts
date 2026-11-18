// this bundle is built without polyfill leaving apps the freedom to add their own
const ExcelJS: any = {
  Workbook: require('../doc/workbook'),
};

// Object.assign mono-fill
import Enums = require('../doc/enums');

Object.keys(Enums).forEach(key => {
  ExcelJS[key] = Enums[key];
});

export = ExcelJS;
