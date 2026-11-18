// Existing Mocha/Chai plugins and dynamic source selector used by the legacy suite.
declare var verquire: (name: string) => any;
declare var expect: any;
declare var ExcelJS: any;

interface Window {
  __qaResults: any;
  jasmine: any;
  jasmineRequire: any;
  describe: any;
}
