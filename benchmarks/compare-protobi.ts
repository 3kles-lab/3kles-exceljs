/** Reproducible differential checks; measured children never load ts-node. */
import assert = require('assert');
import fs = require('fs');
import path = require('path');
import os = require('os');
import crypto = require('crypto');
import https = require('https');
import childProcess = require('child_process');
import {repositoryRoot} from '../tools/repository-root';
import {verifyBuild} from '../tools/build-state';
import {runFunctionalComparison} from '../tools/comparison/functional';
import {runLifecycleComparison} from '../tools/comparison/lifecycle';

const root = repositoryRoot(__dirname);
const baselineVersion = '4.4.0-protobi.10';
const archiveName = `protobi-exceljs-${baselineVersion}.tgz`;
const baselineDigest = '5b45f5f9f5efd718b33e494ec05d197493dd065343bafa2f36f645ec235a533b';
const digest = (filename: string) => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
const readJson = (filename: string) => JSON.parse(fs.readFileSync(filename, 'utf8'));
const relative = (filename: string) => path.relative(root, filename).replace(/\\/g, '/');
const defaultModes = ['protobi', 'current-legacy', 'current-async'];
const availableModes = defaultModes.concat(['previous-legacy', 'previous-async']);

function option(args: string[], name: string, fallback?: string): string {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  assert(args[index + 1] && !args[index + 1].startsWith('--'), `Missing --${name} value`);
  return args[index + 1];
}

async function baseline(outputDir: string): Promise<any> {
  let archive = path.join(root, '.baseline', archiveName);
  const cached = fs.existsSync(archive);
  if (!cached) {
    archive = path.join(outputDir, archiveName);
    const url = `https://registry.npmjs.org/@protobi/exceljs/-/exceljs-${baselineVersion}.tgz`;
    await new Promise<void>((resolve, reject) => {
      const request = https.get(url, response => {
        if (response.statusCode !== 200) { response.resume(); reject(new Error(`Baseline download: HTTP ${response.statusCode}`)); return; }
        const output = fs.createWriteStream(archive, {flags: 'wx'});
        response.on('error', reject);
        output.on('error', reject);
        output.on('finish', resolve);
        response.pipe(output);
      });
      request.setTimeout(60000, () => request.destroy(new Error('Baseline download timed out')));
      request.on('error', reject);
    });
  }
  assert.strictEqual(digest(archive), baselineDigest, 'Baseline archive SHA-256 differs from the qualified npm release');
  const extraction = path.join(outputDir, 'historical');
  fs.mkdirSync(extraction);
  const extracted = childProcess.spawnSync('tar', ['-xzf', archive, '-C', extraction],
    {encoding: 'utf8', windowsHide: true, timeout: 30000});
  assert.strictEqual(extracted.status, 0, `Cannot extract pinned baseline (tar required): ${extracted.stderr || extracted.error}`);
  const modulePath = path.join(extraction, 'package');
  const manifest = readJson(path.join(modulePath, 'package.json'));
  assert.strictEqual(manifest.name, '@protobi/exceljs');
  assert.strictEqual(manifest.version, baselineVersion);
  // Extract beneath the repository so both variants use this exact lockfile's dependencies.
  for (const name of Object.keys(manifest.dependencies)) {
    assert.strictEqual(require.resolve(name, {paths: [modulePath]}), require.resolve(name, {paths: [root]}),
      `Both libraries must resolve the same dependency installation: ${name}`);
  }
  return {name: manifest.name, version: manifest.version, archive: relative(archive),
    archiveSha256: baselineDigest, cached, modulePath, freshlyExtracted: true,
    commit: '46db092b8a08a498c008f98f69404bb97c9985c2'};
}

function previousDistribution(modulePath: string): any {
  const directory = path.resolve(root, modulePath);
  const manifest = readJson(path.join(directory, 'package.json'));
  const files = ['package.json', 'dist/index.js', 'dist/utils/stream-buf.js',
    'dist/doc/row.js', 'dist/doc/worksheet.js', 'dist/stream/xlsx/worksheet-writer.js',
    'dist/stream/xlsx/async-workbook-writer.js', 'dist/stream/xlsx/async-zip-transport.js'];
  for (const name of Object.keys(manifest.dependencies || {})) {
    assert.strictEqual(require.resolve(name, {paths: [directory]}), require.resolve(name, {paths: [root]}),
      `Previous distribution must use this dependency installation: ${name}`);
  }
  return {modulePath: directory, name: manifest.name, version: manifest.version,
    resolvedEntry: require.resolve(directory),
    hashes: Object.fromEntries(files.map(name => [name, digest(path.join(directory, name))])),
    runtimeBuildSha256: fs.existsSync(path.join(directory, 'runtime-build.json'))
      ? digest(path.join(directory, 'runtime-build.json')) : undefined};
}

async function child(args: string[]): Promise<void> {
  const kind = option(args, 'child');
  const baselinePath = option(args, 'baseline');
  const outputDir = option(args, 'output');
  let result: any;
  if (kind === 'functional' || kind === 'lifecycle') {
    const libraries = {current: require(root), baseline: require(baselinePath), outputDir};
    result = kind === 'functional' ? await runFunctionalComparison(libraries) : await runLifecycleComparison(libraries);
  } else {
    assert.strictEqual(kind, 'performance');
    const mode = option(args, 'mode');
    assert(availableModes.includes(mode));
    const previousPath = option(args, 'previous-module');
    assert(!mode.startsWith('previous-') || previousPath, 'Previous modes require --previous-module');
    const modulePath = mode.startsWith('previous-') ? path.resolve(root, previousPath)
      : mode === 'protobi' ? baselinePath : root;
    const options = {rows: Number(option(args, 'rows')), delayMs: Number(option(args, 'delay-ms')),
      compressionLevel: Number(option(args, 'compression')), useSharedStrings: args.includes('--shared-strings'),
      useStyles: !args.includes('--no-styles'), timeoutMs: 180000, rssLimitMiB: 512};
    result = mode.endsWith('-async')
      ? await require('./async-streaming-qualification').runCase({...options, modulePath})
      : await require('./streaming-baseline').runCase({...options, modulePath});
  }
  fs.writeFileSync(option(args, 'result'), JSON.stringify(result, null, 2) + '\n');
  process.stdout.write(`${kind}: completed\n`);
}

function stats(values: number[]): any {
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {minimum: sorted[0], median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
    maximum: sorted[sorted.length - 1]};
}

async function main(args: string[]): Promise<void> {
  const verifiedBuildOutputs = verifyBuild(root);
  const repeats = Number(option(args, 'repeats', '3'));
  assert(Number.isSafeInteger(repeats) && repeats > 0);
  const modes = option(args, 'modes', defaultModes.join(',')).split(',');
  assert(modes.length && modes.every(mode => availableModes.includes(mode)), `Modes must be selected from ${availableModes.join(', ')}`);
  assert.strictEqual(new Set(modes).size, modes.length, 'Duplicate modes');
  const previousModule = option(args, 'previous-module');
  assert(!modes.some(mode => mode.startsWith('previous-')) || previousModule, 'Previous modes require --previous-module');
  const outputDir = path.resolve(root, option(args, 'report-dir',
    `.baseline/comparison-${new Date().toISOString().replace(/\D/g, '')}-${crypto.randomBytes(3).toString('hex')}`));
  const inside = path.relative(root, outputDir);
  assert(inside.startsWith('.baseline' + path.sep),
    'Report directory must be a new directory under .baseline (dependency isolation and generated-source hygiene)');
  assert(!fs.existsSync(outputDir), 'Preserve existing evidence: select a new --report-dir');
  fs.mkdirSync(outputDir, {recursive: true});
  const report: any = {started: new Date().toISOString(), status: 'running', node: process.version, verifiedBuildOutputs,
    host: {platform: os.platform(), release: os.release(), architecture: os.arch(), cpu: os.cpus()[0].model},
    command: [process.execPath, ...process.argv.slice(1)],
    current: {name: readJson(path.join(root, 'package.json')).name, version: readJson(path.join(root, 'package.json')).version,
      gitHead: childProcess.execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim()},
    hashes: Object.fromEntries(['package-lock.json', 'dist/index.js', 'dist/doc/row.js', 'dist/doc/worksheet.js',
      'dist/stream/xlsx/worksheet-writer.js', 'dist/stream/xlsx/async-workbook-writer.js',
      'dist/stream/xlsx/async-worksheet-writer.js', 'dist/stream/xlsx/zip-options.js', 'dist/utils/stream-buf.js',
      'dist/stream/xlsx/async-zip-transport.js', relative(__filename),
      'build/tools/comparison/functional.js', 'build/tools/comparison/lifecycle.js',
      'build/benchmarks/streaming-baseline.js', 'build/benchmarks/async-streaming-qualification.js']
      .map(name => [name, digest(path.join(root, name))])),
    protocol: {repeats, modes, childHeapFlags: ['--max-old-space-size=96', '--max-semi-space-size=8'],
      order: 'Rotate selected modes per repetition, sequential fresh child processes; functional checks precede performance',
      dataset: 'xorshift32 seed 0x12345678, 12 columns, 80 characters per cell, alternating A font bold',
      fairness: 'Same Node, machine, resolved dependencies, dataset, compression and sink; public commit protocol differs',
      peaks: 'Sampled writer phase only, excludes module loading time and readback; RSS includes loaded modules and native allocations',
      queueWarning: 'Async logicalTotal and legacy zipQueues count different queues; do not compare their percentages',
      performancePolicy: 'Report ranges and medians; no noisy timing threshold changes functional exit status'},
    commands: [], performance: [], statistics: [], limitations: [
      'Local Node/Windows measurements; other Node versions, platforms and Excel application opening are not rerun here.',
      'Volume checks validate all ZIP CRCs, XML row count, last cell and streaming reader count; not every cell at volume.',
      'Shared strings and styles with unbounded cardinality are outside a constant-memory guarantee.',
      'Functional comparison uses explicit views for strict parity and tests the intended default sheetView change separately.',
      'Legacy synchronous API does not acquire async backpressure or lifecycle guarantees.']};
  const reportPath = path.join(outputDir, 'summary.json');
  const persist = () => fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  async function execute(label: string, childArgs: string[], memoryLimited: boolean): Promise<any> {
    const resultPath = path.join(outputDir, `${label}.json`);
    const commandArgs = [...(memoryLimited ? report.protocol.childHeapFlags : []), __filename, ...childArgs,
      '--baseline', report.baseline.modulePath, '--output', outputDir, '--result', resultPath];
    if (report.previous) commandArgs.push('--previous-module', report.previous.modulePath);
    const logPath = path.join(outputDir, `${label}.log`);
    const started = Date.now();
    const execution = await new Promise<any>((resolve, reject) => {
      const processChild = childProcess.spawn(process.execPath, commandArgs, {cwd: root, windowsHide: true,
        env: {...process.env, NODE_OPTIONS: '', NODE_PATH: '', EXCEL_BUILD: ''}, stdio: ['ignore', 'pipe', 'pipe']});
      const log = fs.createWriteStream(logPath, {flags: 'wx'});
      processChild.stdout.pipe(log, {end: false});
      processChild.stderr.pipe(log, {end: false});
      const timer = setTimeout(() => processChild.kill(), 200000);
      processChild.once('error', error => { clearTimeout(timer); log.end(); reject(error); });
      processChild.once('close', (exitCode, signal) => { clearTimeout(timer); log.end(); resolve({exitCode, signal}); });
    });
    const command = {label, command: [process.execPath, ...commandArgs], ...execution,
      elapsedMs: Date.now() - started, log: relative(logPath), result: relative(resultPath)};
    report.commands.push(command);
    persist();
    assert.strictEqual(execution.exitCode, 0, `${label} failed; inspect ${relative(logPath)}`);
    process.stdout.write(`${label}: completed (${command.elapsedMs}ms incl. validation)\n`);
    return readJson(resultPath);
  }
  try {
    report.baseline = await baseline(outputDir);
    if (previousModule) report.previous = previousDistribution(previousModule);
    report.dependencies = Object.fromEntries(['archiver', 'readable-stream', 'jszip', 'unzipper', 'saxes']
      .map(name => [name, readJson(require.resolve(`${name}/package.json`, {paths: [root]})).version]));
    persist();
    report.functional = await execute('functional', ['--child', 'functional'], false);
    report.lifecycle = await execute('lifecycle', ['--child', 'lifecycle'], false);
    const badCases = [...report.functional.cases, ...report.lifecycle.cases]
      .filter(item => item.status === 'regression' || item.status === 'difference' ||
        item.status === 'shared-failure');
    report.knownSharedDefects = [];
    report.historicalReaderDefects = report.functional.cases.filter(item => item.knownDefect &&
      item.variants.baseline.readers.baseline && !item.variants.baseline.readers.baseline.ok)
      .map(item => ({id: item.id, defect: item.knownDefect,
        referenceFailures: item.variants.baseline.readers.baseline.assertions.filter(check => !check.ok)}));
    report.correctedInheritedDefects = report.functional.cases.filter(item => item.knownDefect &&
      item.status === 'improvement' && item.currentReaderPassesValidPayloads)
      .map(item => ({id: item.id, defect: item.knownDefect}));
    report.unexpectedCases = badCases.map(item => item.id);
    assert.strictEqual(badCases.length, 0, `Unexpected functional/lifecycle failures: ${report.unexpectedCases.join(', ')}`);
    if (!args.includes('--functional-only')) {
      const availableProfiles: any[] = [
        {id: '10k-fast', rows: 10000, delayMs: 0, compression: 6},
        {id: '10k-slow', rows: 10000, delayMs: 1, compression: 6},
        {id: '80k-slow-store', rows: 80000, delayMs: 1, compression: 0},
      ];
      const requestedProfiles = option(args, 'profiles', args.includes('--large')
        ? '10k-fast,10k-slow,80k-slow-store' : '10k-fast,10k-slow').split(',');
      const profiles = requestedProfiles.map(id => {
        const profile = availableProfiles.find(item => item.id === id);
        assert(profile, `Unknown profile: ${id}`);
        return profile;
      });
      assert.strictEqual(new Set(requestedProfiles).size, requestedProfiles.length, 'Duplicate profiles');
      for (const profile of profiles) {
        for (let repetition = 1; repetition <= repeats; repetition++) {
          const offset = (repetition - 1) % modes.length;
          for (const mode of modes.slice(offset).concat(modes.slice(0, offset))) {
            const label = `${profile.id}-${mode}-r${repetition}`;
            const data = await execute(label, ['--child', 'performance', '--mode', mode, '--rows', String(profile.rows),
              '--delay-ms', String(profile.delayMs), '--compression', String(profile.compression)], true);
            assert.strictEqual(data.status, 'completed');
            assert(data.validation.allEntryCrcsValid && data.validation.lastValueMatches);
            assert.strictEqual(data.validation.readerRows, profile.rows);
            report.performance.push({profile: profile.id, mode, repetition, rows: profile.rows,
              durationMs: data.durationMs, outputBytes: data.outputBytes, outputChunks: data.outputChunks,
              effectiveZipOptions: data.effectiveZipOptions, peaks: data.peaks,
              validation: data.validation, report: relative(path.join(outputDir, `${label}.json`))});
            persist();
          }
        }
      }
      report.statistics = profiles.reduce((all, profile) => all.concat(modes.map(mode => {
        const values = report.performance.filter(item => item.profile === profile.id && item.mode === mode);
        return {profile: profile.id, mode, repetitions: values.length,
          durationMs: stats(values.map(item => item.durationMs)),
          peakRssBytes: stats(values.map(item => item.peaks.rss)),
          peakHeapBytes: stats(values.map(item => item.peaks.heapUsed)),
          outputBytes: stats(values.map(item => item.outputBytes))};
      })), []);
    }
    report.status = 'passed';
  } catch (error) {
    report.status = 'failed';
    report.error = error.stack;
    process.exitCode = 1;
  } finally {
    report.finished = new Date().toISOString();
    persist();
    process.stdout.write(`Comparison ${report.status}: ${relative(reportPath)}\n`);
    if (report.error) process.stderr.write(report.error + '\n');
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  (args.includes('--child') ? child(args) : main(args)).catch(error => {
    process.stderr.write(error.stack + '\n'); process.exitCode = 1;
  });
}
