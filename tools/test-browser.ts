/** Standalone Jasmine/Puppeteer runner. Browser specs remain TypeScript sources. */
import assert = require('assert');
import fs = require('fs');
import path = require('path');
import ts = require('typescript');

const root = path.resolve(__dirname, '..');

// The CLI can run without loading the Mocha ambient declarations.
interface JasminePage extends Window {
  jasmine: {getEnv(): {execute(): void}};
  __qaResults: {
    done: boolean;
    totalSpecsDefined: number;
    overallStatus: string;
    specs: {status: string; failedExpectations: unknown[]}[];
  };
}

// This script is evaluated inside the browser after jasmine-core, before the specs.
export const jasmineBootstrap = `
  (function() {
    var api = window.jasmineRequire;
    if (!api || typeof api.core !== 'function' || typeof api.interface !== 'function') {
      throw new Error('jasmine-core must be loaded before the browser specs');
    }
    var jasmine = api.core(api);
    window.jasmine = jasmine;
    var env = jasmine.getEnv();
    env.configure({random: false});
    jasmine.DEFAULT_TIMEOUT_INTERVAL = 5000;
    var globals = api.interface(jasmine, env);
    Object.keys(globals).forEach(function(key) { window[key] = globals[key]; });
    window.__qaResults = {started: false, done: false, totalSpecsDefined: 0,
      overallStatus: null, specs: [], failedExpectations: []};
    env.addReporter({
      jasmineStarted: function(info) {
        window.__qaResults.started = true;
        window.__qaResults.totalSpecsDefined = info.totalSpecsDefined;
      },
      specDone: function(result) {
        window.__qaResults.specs.push({name: result.fullName, status: result.status,
          failedExpectations: result.failedExpectations});
      },
      jasmineDone: function(result) {
        window.__qaResults.done = true;
        window.__qaResults.overallStatus = result.overallStatus;
        window.__qaResults.failedExpectations = result.failedExpectations || [];
      }
    });
  })();
`;

export function browserSpecScript(filename: string): {code: string; expectedSpecs: number} {
  // The empty export only prevents TypeScript test globals from merging with Mocha.
  // Browser specs otherwise use the actual injected Jasmine/ExcelJS globals.
  const source = fs.readFileSync(filename, 'utf8').replace(/\nexport\s*\{\s*\};?\s*$/, '\n');
  const expectedSpecs = (source.match(/\bit\(/g) || []).length;
  if (!expectedSpecs) throw new Error(`No browser specs found in ${filename}`);
  const result = ts.transpileModule(source, {fileName: filename, reportDiagnostics: true,
    compilerOptions: {target: ts.ScriptTarget.ES2015, module: ts.ModuleKind.None, sourceMap: false}});
  const errors = (result.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  if (errors.length) throw new Error(ts.formatDiagnostics(errors, {
    getCurrentDirectory: () => root, getCanonicalFileName: value => value, getNewLine: () => '\n',
  }));
  return {code: result.outputText, expectedSpecs};
}

export async function runBrowserTests(): Promise<any> {
  // Puppeteer19 declarations use newer syntax than the historical TS3.9 compiler.
  const puppeteer: any = require('puppeteer');
  const bundle = path.join(root, 'dist/exceljs.js');
  assert(fs.existsSync(bundle), 'Build the Webpack browser bundle before running the browser suite');
  const source = browserSpecScript(path.join(root, 'test/browser/exceljs.spec.ts'));
  const browser = await puppeteer.launch({headless: true, timeout: 10000,
    args: ['--allow-file-access-from-files', '--no-sandbox']});
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    await page.goto('about:blank');
    await page.addScriptTag({path: require.resolve('jasmine-core/lib/jasmine-core/jasmine.js')});
    await page.addScriptTag({content: jasmineBootstrap});
    await page.addScriptTag({path: bundle});
    await page.addScriptTag({content: source.code});
    await page.evaluate(() => { (window as unknown as JasminePage).jasmine.getEnv().execute(); });
    await page.waitForFunction(() => (window as unknown as JasminePage).__qaResults.done, {timeout: 15000, polling: 20});
    const observed = await page.evaluate(() => (window as unknown as JasminePage).__qaResults);
    assert.strictEqual(observed.totalSpecsDefined, source.expectedSpecs, 'Jasmine must execute the complete TypeScript browser suite');
    assert.strictEqual(observed.specs.length, source.expectedSpecs);
    assert.strictEqual(observed.overallStatus, 'passed', JSON.stringify(observed));
    assert(observed.specs.every((spec: any) => spec.status === 'passed' && spec.failedExpectations.length === 0), JSON.stringify(observed));
    assert.deepStrictEqual(errors, []);
    return {passed: true, browser: await browser.version(), jasmine: require('jasmine-core/package.json').version,
      specs: observed.specs, totalSpecsDefined: source.expectedSpecs, sources: 'test/browser/exceljs.spec.ts',
      bundle: 'dist/exceljs.js', generatedTestFiles: false};
  } finally { await browser.close(); }
}

if (require.main === module) {
  runBrowserTests().then(result => process.stdout.write(JSON.stringify(result, null, 2) + '\n'))
    .catch(error => { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 1; });
}
