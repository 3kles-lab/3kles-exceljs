// Bounded QA of the existing browser bundle; no Grunt/template/dependency edits.
/* eslint node/no-unsupported-features/node-builtins: ["error", {"version": ">=18.18"}] */
/* eslint node/no-unsupported-features/es-builtins: ["error", {"version": ">=18.18"}] */
// Reuse the locked transitive Puppeteer tool of grunt-contrib-jasmine.
/* eslint-disable import/no-extraneous-dependencies, node/no-extraneous-require */
/* global window */
import assert = require('assert');
import fs = require('fs');
import path = require('path');
import crypto = require('crypto');
const {spawnSync} = require('child_process');
const {pathToFileURL} = require('url');
// Tooling-only API: the installed browser driver declarations require TS >=4.1.
const puppeteer: any = require('puppeteer');

const root = path.resolve(__dirname, '..');
const runner = path.join(root, '_SpecRunner.html');
const reportPath = path.join(root, 'docs/reports/phase-c-browser-check.json');
const jasmineDirectory = path.join(root, '.grunt/grunt-contrib-jasmine');
const sha256 = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');

async function run() {
  const executablePath = puppeteer.executablePath();
  fs.accessSync(executablePath);
  // Use the revision installed for locked Puppeteer; never silently fall back
  // to the user's current Chrome or change the project's Jasmine version.
  const browser = await puppeteer.launch({executablePath, headless: true, timeout: 8000,
    args: ['--allow-file-access-from-files']});
  try {
    const diagnostic = await browser.newPage();
    const originalErrors = [];
    diagnostic.on('pageerror', error => originalErrors.push(error.message));
    await diagnostic.evaluateOnNewDocument(() => {
      window.__qaGruntEvents = [];
      window.sendMessage = (type, metadata) => { window.__qaGruntEvents.push({type, metadata}); };
    });
    const html = fs.readFileSync(runner, 'utf8');
    const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(match => match[1]);
    const diagnosticStarted = Date.now();
    await diagnostic.goto(pathToFileURL(runner).href, {waitUntil: 'load', timeout: 5000});
    let diagnosticTimeout;
    try {
      await diagnostic.waitForFunction(() => window.__qaGruntEvents.some(item => item.type === 'jasmine.jasmineDone'),
        {timeout: 5000, polling: 50});
    } catch (error) { diagnosticTimeout = error.message; }
    const observed = await diagnostic.evaluate(() => ({
      jasmine: typeof window.jasmine,
      jasmineRequire: typeof window.jasmineRequire,
      describe: typeof window.describe,
      events: window.__qaGruntEvents,
    }));
    const originalHarness: any = {url: pathToFileURL(runner).href, scripts, runnerSha256: sha256(runner),
      referencesBoot: scripts.some(script => /(?:^|\/)boot(?:[01])?\.js$/.test(script)),
      elapsedMs: Date.now() - diagnosticStarted, pageErrors: originalErrors,
      ...observed, timeout: diagnosticTimeout,
      completed: observed.events.some(event => event.type === 'jasmine.jasmineDone')};
    originalHarness.status = originalHarness.completed ? 'completed; inspect event results' : 'failed to bootstrap or complete';
    originalHarness.countedAsPassingNpmTest = false;
    await diagnostic.close();

    const page = await browser.newPage();
    const independentErrors = [];
    page.on('pageerror', error => independentErrors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.goto('about:blank');
    await page.addScriptTag({path: path.join(jasmineDirectory, 'jasmine.js')});
    await page.addScriptTag({path: path.join(jasmineDirectory, 'jasmine-html.js')});
    const bootstrap = await page.evaluate(() => {
      const api = window.jasmineRequire;
      if (!api || typeof api.core !== 'function' || typeof api.interface !== 'function' || typeof api.html !== 'function') {
        throw new Error('The locked Jasmine files do not expose core/interface/html');
      }
      const jasmine = api.core(api);
      window.jasmine = jasmine;
      api.html(jasmine);
      const env = jasmine.getEnv();
      const publicApi = api.interface(jasmine, env);
      Object.keys(publicApi).forEach(key => { window[key] = publicApi[key]; });
      jasmine.DEFAULT_TIMEOUT_INTERVAL = 5000;
      env.configure({random: false});
      window.__qaResults = {started: false, done: false, specs: [], gruntReporterEvents: []};
      window.sendMessage = (type, metadata) => { window.__qaResults.gruntReporterEvents.push({type, metadata}); };
      env.addReporter({
        jasmineStarted(info?: any) {
          window.__qaResults.started = true;
          window.__qaResults.totalSpecsDefined = info.totalSpecsDefined;
        },
        specDone(result?: any) {
          window.__qaResults.specs.push({fullName: result.fullName, status: result.status,
            failedExpectations: result.failedExpectations.map(item => ({message: item.message, stack: item.stack}))});
        },
        jasmineDone(result?: any) {
          window.__qaResults.done = true;
          window.__qaResults.overallStatus = result.overallStatus;
        },
      });
      return {jasmineVersion: jasmine.version, core: typeof api.core, interface: typeof api.interface,
        describe: typeof window.describe, initializedExplicitly: true};
    });
    await page.addScriptTag({path: path.join(root, 'dist/exceljs.js')});
    await page.addScriptTag({path: path.join(root, 'build/web/exceljs.spec.js')});
    await page.addScriptTag({path: path.join(jasmineDirectory, 'reporter.js')});
    await page.evaluate(() => { window.jasmine.getEnv().execute(); });
    await page.waitForFunction(() => window.__qaResults.done, {timeout: 10000, polling: 20});
    const independent = await page.evaluate(() => window.__qaResults);
    const expectedSpecs = (fs.readFileSync(path.join(root, 'spec/browser/exceljs.spec.js'), 'utf8').match(/\bit\(/g) || []).length;
    assert.strictEqual(expectedSpecs, 3, 'Explicitly validate the current browser suite, not an empty runner');
    assert.strictEqual(independent.totalSpecsDefined, expectedSpecs);
    assert.strictEqual(independent.specs.length, expectedSpecs);
    assert.strictEqual(independent.overallStatus, 'passed');
    assert(independent.specs.every(spec => spec.status === 'passed' && spec.failedExpectations.length === 0));
    assert.deepStrictEqual(independentErrors, []);
    const report: any = {phase: 'C', generatedAt: new Date().toISOString(), node: process.version,
      puppeteer: require('puppeteer/package.json').version, executablePath,
      browserVersion: await browser.version(), originalHarness,
      independentBootstrap: {bootstrap, ...independent, pageErrors: independentErrors,
        sourceSuite: 'spec/browser/exceljs.spec.js', bundle: 'build/web/exceljs.spec.js',
        filesSha256: Object.fromEntries(['dist/exceljs.js', 'build/web/exceljs.spec.js'].map(file => [file,
          sha256(path.join(root, file))]))},
      npmTestPassed: false,
      limitations: ['The broken generated Grunt runner is observed separately; this does not turn npm test green.',
        'Only the three existing browser tests are executed; the Node-only AsyncWorkbookWriter is not browser-qualified.',
        'No Grunt configuration, templates, lockfile, dependency or product source is modified by this script.']};
    await page.close();
    return report;
  } finally { await browser.close(); }
}

if (process.argv.includes('--child')) {
  run().then(report => { process.stdout.write(`${JSON.stringify(report)}\n`); })
    .catch(error => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
} else {
  const started = Date.now();
  const child = spawnSync(process.execPath, [__filename, '--child'], {cwd: root, encoding: 'utf8', timeout: 30000});
  let report;
  if (child.status === 0) report = JSON.parse(child.stdout);
  else report = {phase: 'C', status: 'browser QA blocked or failed', npmTestPassed: false};
  report.child = {exitCode: child.status, error: child.error && child.error.message, stderr: child.stderr,
    hardTimeoutMs: 30000, durationMs: Date.now() - started};
  fs.mkdirSync(path.dirname(reportPath), {recursive: true});
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({exitCode: child.status,
    originalHarness: report.originalHarness && report.originalHarness.status,
    independentSpecs: report.independentBootstrap && report.independentBootstrap.specs,
    durationMs: report.child.durationMs})}\n`);
  if (child.status !== 0) {
    process.stderr.write(child.stderr || `${child.error}\n`);
    process.exitCode = 1;
  }
}
