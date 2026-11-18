import assert = require('assert');
import fs = require('fs');
import path = require('path');
import childProcess = require('child_process');
import vm = require('vm');

const root = path.resolve(__dirname, '../../..');
const exists = (filename: string) => fs.existsSync(path.join(root, filename));

describe('TypeScript source layout', () => {
  it('separates authored library sources from the default dist build', () => {
    assert(exists('src/index.ts'));
    assert(exists('dist/index.js'));
    for (const domain of ['doc', 'csv', 'stream', 'xlsx', 'utils']) {
      assert(exists(`src/${domain}`), `Missing source domain ${domain}`);
    }
    assert(exists('lib/exceljs.nodejs.js'), 'The root package must contain generated compatibility facades');
    assert(exists('excel.js'), 'The root package must contain the historical entry point');
    assert(!exists('dist/package'), 'The root package must not contain a nested package layout');
  });

  it('preserves native exports and historical imports in the root package', () => {
    const document = require('../../../dist/doc/index.doc');
    const streaming = require('../../../dist/stream/xlsx/index.xlsx');
    const native = require('../../../dist/index');
    assert.strictEqual(native, require('../../..'));
    assert.strictEqual(document.Workbook, native.Workbook);
    assert.strictEqual(document.ModelContainer, native.ModelContainer);
    assert.strictEqual(streaming.WorkbookWriter, native.stream.xlsx.WorkbookWriter);
    assert.strictEqual(streaming.AsyncWorkbookWriter, native.stream.xlsx.AsyncWorkbookWriter);
    assert.strictEqual(streaming.WorkbookReader, native.stream.xlsx.WorkbookReader);
    assert.strictEqual(Object.prototype.hasOwnProperty.call(native, 'default'), false);

    const publicApi = require(root);
    assert.strictEqual(publicApi, require(path.join(root, 'dist/index')));
    assert.strictEqual(publicApi, require(path.join(root, 'lib/exceljs.nodejs')));
    assert.strictEqual(publicApi, require(path.join(root, 'excel.js')));
    assert.strictEqual(publicApi.Workbook, require(path.join(root, 'lib/doc/workbook')));
    assert.strictEqual(publicApi.Workbook, require(path.join(root, 'lib/exceljs.bare')).Workbook);
    assert.strictEqual(publicApi.Workbook, require(path.join(root, 'lib/exceljs.browser')).Workbook);
    assert.deepStrictEqual(Object.keys(publicApi).sort(), Object.keys(native).sort());
  });

  it('keeps platform implementations and transport contracts beside their domains', () => {
    assert(exists('src/platform/browser.ts'));
    assert(exists('src/platform/bare.ts'));
    assert(exists('src/stream/xlsx/async-zip-transport.interface.ts'));
    assert(exists('src/exceljs.nodejs.ts'));
    for (const name of ['browser', 'bare']) assert(exists(`src/entries/${name}.ts`));
  });

  it('keeps the bare browser bundle executable without a CommonJS loader', () => {
    const context: any = {setTimeout, clearTimeout, setInterval, clearInterval};
    context.self = context;
    context.window = context;
    vm.runInNewContext(fs.readFileSync(path.join(root, 'dist/exceljs.bare.js'), 'utf8'), context,
      {timeout: 5000});
    assert.strictEqual(typeof context.ExcelJS.Workbook, 'function');
  });

  it('keeps the ES5 graph independent from native modules and preserves bootstrap semantics', function() {
    this.timeout(15000);
    const script = `
      const assert = require('assert');
      const fs = require('fs');
      const path = require('path');
      const vm = require('vm');
      const createRequire = require('module').createRequire;
      const acorn = require(${JSON.stringify(require.resolve('acorn'))});
      const root = ${JSON.stringify(root)};
      const es5Root = path.join(root, 'dist', 'es5') + path.sep;
      const ExcelJS = require(path.join(es5Root, 'index.js'));
      assert.strictEqual(typeof ExcelJS.Workbook, 'function');
      assert.strictEqual(typeof ExcelJS.stream.xlsx.WorkbookWriter, 'function');
      assert.strictEqual(typeof ExcelJS.stream.xlsx.AsyncWorkbookWriter, 'function');
      assert.strictEqual(Object.prototype.hasOwnProperty.call(ExcelJS, 'default'), false);
      const nativeSource = fs.readFileSync(path.join(root, 'dist', 'index.js'), 'utf8');
      // A simulated version verifies bootstrap ordering, not actual Node8 support.
      assert.throws(() => vm.runInNewContext(nativeSource, {
        process: {versions: {node: '8.0.0'}}, module: {exports: {}}, exports: {},
        require() { throw new Error('Native dependencies loaded before the version guard'); },
      }), /For node versions older than 10/);
      const es5Module = {exports: {}};
      vm.runInNewContext(fs.readFileSync(path.join(es5Root, 'index.js'), 'utf8'), {
        process: {versions: {node: '8.0.0'}}, module: es5Module, exports: es5Module.exports,
        require: createRequire(path.join(es5Root, 'index.js')),
      });
      assert.strictEqual(typeof es5Module.exports.Workbook, 'function');
      const implementationRoots = ['lib', 'src', 'dist'].map(p => path.join(root, p) + path.sep);
      const leaked = Object.keys(require.cache).filter(p =>
        implementationRoots.some(prefix => p.startsWith(prefix)) && !p.startsWith(es5Root));
      assert.deepStrictEqual(leaked, [], 'ES5 must not load the native implementation');
      function files(directory) {
        return fs.readdirSync(directory).reduce((all, name) => {
          const filename = path.join(directory, name);
          return all.concat(fs.statSync(filename).isDirectory() ? files(filename) :
            filename.endsWith('.js') ? [filename] : []);
        }, []);
      }
      const modules = files(es5Root);
      assert(modules.length > 0);
      modules.forEach(filename => {
        try { acorn.parse(fs.readFileSync(filename, 'utf8'), {ecmaVersion: 5}); }
        catch (error) { throw new Error(path.relative(root, filename) + ': ' + error.message); }
      });
      process.stdout.write(JSON.stringify({es5Modules: modules.length, nativeLeaks: leaked.length}));
    `;
    const observed = JSON.parse(childProcess.execFileSync(process.execPath, ['-e', script], {
      cwd: root, encoding: 'utf8', timeout: 10000,
    }));
    assert(observed.es5Modules > 0);
    assert.strictEqual(observed.nativeLeaks, 0);
  });
});
