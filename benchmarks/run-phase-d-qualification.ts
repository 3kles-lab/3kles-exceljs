import {repositoryRoot} from '../tools/repository-root';
// Phase D repeats the existing standalone harnesses, never an application worker.
// Tooling requires Node >=18.18, independently of the package's historical engines.
/* eslint node/no-unsupported-features/es-builtins: ["error", {"version": ">=18.18"}] */
import assert = require('assert');
import fs = require('fs');
import path = require('path');
import crypto = require('crypto');
const {spawnSync} = require('child_process');

const root = repositoryRoot(__dirname);
const reportDirectory = path.join(root, 'docs/reports');
const profiles: any = {
  '10k': {rows: 10000, compressionLevel: 6},
  '80k-deflate': {rows: 80000, compressionLevel: 6},
  '80k-store': {rows: 80000, compressionLevel: 0},
  '120k-store': {rows: 120000, compressionLevel: 0},
};

function sha256(filename?: any) {
  return crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
}

function get(args?: any, name?: any, fallback?: any) {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args[i + 1];
}

function aggregate(results?: any) {
  const groups = new Map();
  for (const result of results.filter(item => item.exitCode === 0)) {
    const key = `${result.mode}/${result.profile}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(result);
  }
  const values = (items, key) => items.map(item => key(item)).sort((a, b) => a - b);
  const stats = data => {
    const middle = Math.floor(data.length / 2);
    return {minimum: data[0], median: data.length % 2 ? data[middle] : (data[middle - 1] + data[middle]) / 2,
      maximum: data[data.length - 1]};
  };
  return [...groups].map(([key, items]) => ({key, repetitions: items.length,
    writerDurationMs: stats(values(items, item => item.durationMs)),
    rowsPerSecond: stats(values(items, item => item.rowsPerSecond)),
    outputBytes: stats(values(items, item => item.outputBytes)),
    sampledPeakRssBytes: stats(values(items, item => item.peaks.rss)),
    sampledPeakHeapBytes: stats(values(items, item => item.peaks.heapUsed)),
    queueCounter: key.startsWith('historical/') ? 'zipQueues: bridge logical R/W only' : 'logicalTotal: all instrumented queues and batch',
    queueCounterWarning: 'Different definitions: no direct percent comparison of these queue counters',
  }));
}

async function child(args?: any) {
  const mode = get(args, 'mode');
  assert(['async', 'historical'].includes(mode));
  const options: any = {rows: Number(get(args, 'rows')), delayMs: Number(get(args, 'delay-ms', 1)),
    compressionLevel: Number(get(args, 'compression', 6)), timeoutMs: 180000, rssLimitMiB: 512};
  let result;
  if (mode === 'async') result = await require('./async-streaming-qualification').runCase(options);
  else result = await require('./streaming-baseline').runCase({...options,
    modulePath: path.resolve(root, get(args, 'historical-module', '.baseline/npm/package'))});
  const moduleRoot = mode === 'historical'
    ? path.resolve(root, get(args, 'historical-module', '.baseline/npm/package')) : root;
  result.dependencies = Object.fromEntries(['archiver', 'readable-stream', 'jszip', 'unzipper', 'saxes']
    .map(name => [name, JSON.parse(fs.readFileSync(require.resolve(`${name}/package.json`, {paths: [moduleRoot]}), 'utf8')).version]));
  result.phase = 'D';
  result.qualificationMode = mode;
  result.harnessSha256 = {
    runner: sha256(__filename),
    async: sha256(path.join(__dirname, 'async-streaming-qualification.js')),
    historical: sha256(path.join(__dirname, 'streaming-baseline.js')),
  };
  fs.writeFileSync(get(args, 'report'), `${JSON.stringify(result, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({status: result.status, rows: options.rows,
    durationMs: result.durationMs, outputBytes: result.outputBytes})}\n`);
}

function run(args?: any) {
  const requestedMode = get(args, 'mode', 'both');
  assert(['both', 'async', 'historical'].includes(requestedMode), 'mode must be both, async or historical');
  const repeats = Number(get(args, 'repeats', 3));
  assert(Number.isSafeInteger(repeats) && repeats > 0);
  const prefix = get(args, 'prefix', args.includes('--smoke') ? 'phase-d-volume-smoke' : 'phase-d-volume');
  assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(prefix), 'prefix must be a report basename');
  const selected = args.includes('--smoke')
    ? [['zero', {rows: 0, compressionLevel: 6}], ['one', {rows: 1, compressionLevel: 6}], ['ten', {rows: 10, compressionLevel: 6}]]
    : get(args, 'profiles', Object.keys(profiles).join(',')).split(',').map(name => {
      assert(profiles[name], `Unknown profile ${name}`);
      return [name, profiles[name]];
    });
  const binary = path.resolve(get(args, 'node', process.execPath));
  const delayMs = args.includes('--fast') ? 0 : Number(get(args, 'delay-ms', 1));
  assert(Number.isSafeInteger(delayMs) && delayMs >= 0);
  fs.mkdirSync(reportDirectory, {recursive: true});
  const summaryPath = path.join(reportDirectory, `${prefix}-summary.json`);
  assert(!fs.existsSync(summaryPath), 'Preserve existing results: select a new --prefix');
  const started = new Date().toISOString();
  const results = [];
  const summary = () => ({phase: 'D', started, updatedAt: new Date().toISOString(),
    requestedMode, repeats, nodeBinary: binary, delayMs, childrenHeapFlags: ['--max-old-space-size=96', '--max-semi-space-size=8'],
    parentTimeoutMs: 200000, internalTimeoutMs: 180000, rssSafetyLimitMiB: 512,
    ordering: 'Profiles sequential; paired mode ordering alternates per repetition to reduce systematic order bias',
    fairness: 'Same machine, node executable, dependency installation, generator/seed, row dimensions, styles, options and sink profile; only public writer/commit protocol differs',
    peakDefinition: 'Sampled writer phase only; validation excluded. RSS is not the V8 heap limit.',
    performanceConclusion: 'Raw repeated measurements only; no automatic gain or percentage conclusion',
    results, statistics: aggregate(results)});
  for (const [profile, options] of selected) {
    for (let repeat = 1; repeat <= repeats; repeat++) {
      let modes = [requestedMode];
      if (requestedMode === 'both') modes = repeat % 2 ? ['historical', 'async'] : ['async', 'historical'];
      for (const mode of modes) {
        const report = path.join(reportDirectory, `${prefix}-${mode}-${profile}-r${repeat}.json`);
        assert(!fs.existsSync(report), `Preserve existing result ${report}`);
        const childArgs = ['--max-old-space-size=96', '--max-semi-space-size=8', __filename, '--child',
          '--mode', mode, '--rows', String(options.rows), '--delay-ms', String(delayMs),
          '--compression', String(options.compressionLevel), '--report', report];
        if (get(args, 'historical-module')) childArgs.push('--historical-module', get(args, 'historical-module'));
        const execution = spawnSync(binary, childArgs, {cwd: root, encoding: 'utf8', timeout: 200000});
        const result: any = {mode, profile, repeat, rows: options.rows,
          command: [binary, ...childArgs], exitCode: execution.status, signal: execution.signal,
          error: execution.error && execution.error.message, stdout: execution.stdout, stderr: execution.stderr};
        if (execution.status === 0) {
          const data = JSON.parse(fs.readFileSync(report, 'utf8'));
          assert.strictEqual(data.status, 'completed');
          assert.strictEqual(data.validation.readerRows, options.rows);
          assert(data.validation.allEntryCrcsValid && data.validation.lastValueMatches);
          Object.assign(result, {report: path.relative(root, report).replace(/\\/g, '/'),
            durationMs: data.durationMs, rowsPerSecond: data.rowsPerSecond,
            outputBytes: data.outputBytes, peaks: data.peaks, validation: data.validation,
            nodeVersion: data.versions.node, heapSizeLimitBytes: data.heapSizeLimitBytes,
            dataset: data.dataset, dependencies: data.dependencies});
        }
        results.push(result);
        fs.writeFileSync(summaryPath, `${JSON.stringify(summary(), null, 2)}\n`);
        process.stdout.write(`${mode}/${profile}/r${repeat}: exit=${execution.status}${result.durationMs ? ` writer=${result.durationMs}ms` : ''}\n`);
        if (execution.status !== 0) {
          process.stderr.write(`${execution.stderr || execution.error}\n`);
          process.exitCode = 1;
          return;
        }
      }
    }
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.includes('--child')) child(args).catch(error => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
  else run(args);
}

export = {aggregate};
