import {repositoryRoot} from '../tools/repository-root';
// Phase C: qualify the public AsyncWorkbookWriter, with the historical dataset.
// Qualification tooling requires Node >=18.18; this does not change library engines.
/* eslint node/no-unsupported-features/node-builtins: ["error", {"version": ">=18.18"}] */
/* eslint node/no-unsupported-features/es-builtins: ["error", {"version": ">=18.18"}] */
// The seeded generator/CRC use bitwise arithmetic; ZIP members must be read serially.
/* eslint-disable no-bitwise, no-await-in-loop, no-loop-func */
// Selecting the historical tarball or checkout is the purpose of this benchmark.
/* eslint-disable import/no-dynamic-require */
import assert = require('assert');
import fs = require('fs');
import os = require('os');
import path = require('path');
import v8 = require('v8');
const {Writable} = require('stream');
const {execFileSync, spawnSync} = require('child_process');
import crypto = require('crypto');
const {performance} = require('perf_hooks');
const {StringDecoder} = require('string_decoder');
import unzipper = require('unzipper');
const {SaxesParser} = require('saxes');

const crcTable = Array.from({length: 256}, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function updateCrc(crc?: any, chunk?: any) {
  for (const byte of chunk) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return crc >>> 0;
}

const turn = () => new Promise<any>(resolve => setImmediate(resolve));

function generator() {
  let state = 0x12345678;
  return () => {
    let value = '';
    for (let i = 0; i < 80; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      value += String.fromCharCode(33 + ((state >>> 0) % 90));
    }
    return value;
  };
}

async function verify(filename?: any, ExcelJS?: any, expectedRows?: any, expectedLast?: any, sharedStrings?: any, activeStreams?: any) {
  // Independent OOXML/ZIP validation: no ExcelJS parser in this first pass.
  const directory = await unzipper.Open.file(filename);
  let xmlRows = 0;
  let lastValue = '';
  let lastAddress;
  let worksheetFound = false;
  for (const entry of directory.files) {
    let crc = 0xffffffff;
    let size = 0;
    let parser;
    let decoder;
    let inValue = false;
    if (entry.path === 'xl/worksheets/sheet1.xml') {
      worksheetFound = true;
      decoder = new StringDecoder('utf8');
      parser = new SaxesParser();
      parser.on('opentag', node => {
        if (node.name === 'row') xmlRows++;
        if (node.name === 'c') {
          lastAddress = node.attributes.r;
          lastValue = '';
        }
        if (node.name === 'v') inValue = true;
      });
      parser.on('text', value => { if (inValue) lastValue += value; });
      parser.on('closetag', node => { if (node.name === 'v') inValue = false; });
    }
    const stream = entry.stream();
    activeStreams.add(stream);
    for await (const chunk of stream) {
      crc = updateCrc(crc, chunk);
      size += chunk.length;
      if (parser) parser.write(decoder.write(chunk));
    }
    activeStreams.delete(stream);
    if (parser) parser.write(decoder.end()).close();
    assert.strictEqual(size, entry.uncompressedSize, `ZIP size: ${entry.path}`);
    assert.strictEqual((crc ^ 0xffffffff) >>> 0, entry.crc32, `ZIP CRC: ${entry.path}`);
  }
  assert(worksheetFound, 'Missing worksheet ZIP member');
  assert.strictEqual(xmlRows, expectedRows, 'OOXML row count');
  if (expectedRows && sharedStrings) {
    const index = Number(lastValue);
    const strings = directory.files.find(entry => entry.path === 'xl/sharedStrings.xml');
    assert(strings, 'Missing shared strings');
    const parser = new SaxesParser();
    const decoder = new StringDecoder('utf8');
    let position = -1;
    let inText = false;
    lastValue = '';
    parser.on('opentag', node => {
      if (node.name === 'si') position++;
      if (node.name === 't') inText = true;
    });
    parser.on('text', text => { if (inText && position === index) lastValue += text; });
    parser.on('closetag', node => { if (node.name === 't') inText = false; });
    const stream = strings.stream();
    activeStreams.add(stream);
    for await (const chunk of stream) parser.write(decoder.write(chunk));
    parser.write(decoder.end()).close();
    activeStreams.delete(stream);
  }
  if (expectedRows) {
    assert.strictEqual(lastAddress, `L${expectedRows}`, 'OOXML last address');
    assert.strictEqual(lastValue, expectedLast, 'OOXML last value');
  }
  let readerRows = 0;
  let readerLast;
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(filename);
  // The reader creates its input lazily, so register it when parsing starts.
  for await (const worksheet of reader) {
    if (reader.stream) activeStreams.add(reader.stream);
    for await (const row of worksheet) {
      readerRows++;
      readerLast = row.getCell(12).value;
    }
  }
  if (reader.stream) activeStreams.delete(reader.stream);
  assert.strictEqual(readerRows, expectedRows, 'ExcelJS row count');
  if (expectedRows) assert.strictEqual(readerLast, expectedLast, 'ExcelJS last value');
  return {zipEntries: directory.files.length, allEntryCrcsValid: true, xmlRows, readerRows,
    lastAddress, lastValueMatches: !expectedRows || lastValue === expectedLast,
    independentXlsxApplication: 'not run; ZIP + SAX validation is independent of ExcelJS'};
}

async function runCase(input: any = {}) {
  const options: any = {rows: 10000, delayMs: 1, compressionLevel: 6,
    useSharedStrings: false, useStyles: true, timeoutMs: 180000, rssLimitMiB: 512, ...input};
  assert(Number.isSafeInteger(options.rows) && options.rows >= 0);
  assert(Number.isInteger(options.delayMs) && options.delayMs >= 0);
  const modulePath = options.modulePath ? path.resolve(options.modulePath) : repositoryRoot(__dirname);
  const Excel: typeof import('../index.d') = require(modulePath);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), '3kles-async-qualification-'));
  const filename = path.join(directory, 'volume.xlsx');
  const disk: fs.WriteStream & {closed?: boolean} = fs.createWriteStream(filename, {flags: 'wx', highWaterMark: 65536});
  let delayedWrite;
  let outputBytes = 0;
  let outputChunks = 0;
  let writer;
  let failure;
  let rejectFailure;
  let completed = false;
  const activeStreams = new Set<any>();
  const failureSignal = new Promise<any>((resolve, reject) => { rejectFailure = reject; });
  failureSignal.catch(() => {});
  const destination = new Writable({
    highWaterMark: 65536,
    write(chunk?: any, encoding?: any, callback?: any) {
      outputChunks++;
      outputBytes += chunk.length;
      if (options.delayMs) delayedWrite = setTimeout(() => {
        delayedWrite = undefined;
        disk.write(chunk, encoding, callback);
      }, options.delayMs);
      else disk.write(chunk, encoding, callback);
    },
    final(callback?: any) { disk.end(callback); },
    destroy(error?: any, callback?: any) { clearTimeout(delayedWrite); disk.destroy(); callback(error); },
  });
  const fail = error => {
    if (failure || completed) return;
    failure = error;
    rejectFailure(error);
    if (writer) writer.abort(error).catch(() => {});
    activeStreams.forEach(stream => stream.destroy(error));
  };
  destination.on('error', fail);
  disk.on('error', fail);
  const started = performance.now();
  const peaks: any = {};
  const samples = [];
  let rowCount = 0;
  let phase = 'generating';
  let awaitingCommitMs = 0;
  let timer;
  let timeout;
  try {
    writer = new Excel.stream.xlsx.AsyncWorkbookWriter({stream: destination,
      useSharedStrings: options.useSharedStrings, useStyles: options.useStyles,
      zip: {zlib: {level: options.compressionLevel}}});
    const sheet = writer.addWorksheet('Volume');
    sheet.columns = Array.from({length: 12}, (_, i) => ({key: `c${i}`, width: 20}));
    const sample = () => {
      const current = writer._transport.active;
      const sources = current ? [current.stream] : [];
      const queues: any = {sourceWritable: 0, sourceReadable: 0, batchBufferedBytes: 0,
        bridgeWritable: 0, bridgeReadable: 0,
        archiveWritable: writer.zip.writableLength || 0, archiveReadable: writer.zip.readableLength || 0,
        zipWritable: writer.zip._module.engine.writableLength || 0,
        zipReadable: writer.zip._module.engine.readableLength || 0,
        destinationQueue: destination.writableLength, diskQueue: disk.writableLength};
      sources.forEach(source => {
        queues.sourceWritable += source.writableLength || 0;
        queues.sourceReadable += source.readableLength || 0;
        queues.batchBufferedBytes += source.bufferedBytes || 0;
        const pipes = source._readableState.pipes || [];
        (Array.isArray(pipes) ? pipes : [pipes]).forEach(bridge => {
          queues.bridgeWritable += bridge.writableLength || 0;
          queues.bridgeReadable += bridge.readableLength || 0;
        });
      });
      queues.logicalTotal = (Object.values(queues) as number[]).reduce((sum, value) => sum + value, 0);
      const value: any = {phase, rowCount, elapsedMs: Math.round(performance.now() - started),
        ...process.memoryUsage(), ...queues,
    uncommittedRows: sheet._pendingRows?.size ?? (sheet._rows || []).filter(Boolean).length,
        styles: writer.styles.model.styles.length, sharedStrings: writer.sharedStrings.count,
        failureSubscribers: writer._failureListeners.size, trackedStreams: writer._tracked.size, outputBytes};
      for (const key of ['rss', 'heapUsed', 'external', 'arrayBuffers', ...Object.keys(queues),
        'uncommittedRows', 'failureSubscribers', 'trackedStreams']) {
        peaks[key] = Math.max(peaks[key] || 0, value[key]);
      }
      if (value.rss > options.rssLimitMiB * 1024 * 1024) fail(new Error('Qualification RSS safety limit exceeded'));
      return value;
    };
    timer = setInterval(() => samples.push(sample()), 250);
    timeout = setTimeout(() => fail(new Error('Async qualification timed out')), options.timeoutMs);
    const start = sample();
    const text = generator();
    let last;
    for (let i = 0; i < options.rows; i++) {
      if (failure) throw failure;
      const values = Array.from({length: 12}, text);
      last = values[11];
      const row = sheet.addRow(values);
      row.getCell(1).font = {bold: i % 2 === 0};
      const awaiting = performance.now();
      // The public API already rejects on abort/error. Racing one shared
      // failure promise per row would retain one reaction per committed row.
      await row.commitAsync();
      awaitingCommitMs += performance.now() - awaiting;
      rowCount++;
      if (rowCount % 128 === 0) { sample(); await turn(); }
    }
    const generated = sample();
    phase = 'finalizing';
    await sheet.commitAsync();
    await writer.commit();
    if (failure) throw failure;
    const end = sample();
    const durationMs = Math.round(performance.now() - started);
    clearInterval(timer);
    phase = 'validating';
    const validation = await Promise.race([
      verify(filename, Excel, options.rows, last, options.useSharedStrings, activeStreams), failureSignal,
    ]);
    if (failure) throw failure;
    assert.strictEqual(outputBytes, fs.statSync(filename).size, 'All accepted output bytes reached disk');
    assert(peaks.logicalTotal <= 8 * 1024 * 1024, `Pipeline logical queues exceeded 8 MiB: ${peaks.logicalTotal}`);
    assert(peaks.sourceWritable <= 262144 + 65536, 'Source writable queue bound');
    assert(peaks.sourceReadable <= 262144 + 65536, 'Source readable queue bound');
    assert.strictEqual(generated.uncommittedRows, 0);
    completed = true;
    const runtimeFiles = ['async-workbook-writer.js', 'async-worksheet-writer.js', 'async-sheet-parts.js', 'async-zip-transport.js'];
    return {status: 'completed', options, sha: execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(),
      sourceSha256: Object.fromEntries(runtimeFiles.map(file => [file,
        crypto.createHash('sha256').update(fs.readFileSync(path.join(modulePath, 'dist/stream/xlsx', file))).digest('hex')])),
      modulePath, package: require(path.join(modulePath, 'package.json')).version, versions: process.versions, execArgv: process.execArgv,
      dependencies: Object.fromEntries(['archiver', 'readable-stream', 'jszip', 'unzipper', 'saxes']
        .map(name => [name, require(`${name}/package.json`).version])),
      flowControl: {sourceReadableHighWaterMark: sheet._part && sheet._part.stream.readableHighWaterMark,
        sourceWritableHighWaterMark: sheet._part && sheet._part.stream.writableHighWaterMark,
        destinationHighWaterMark: destination.writableHighWaterMark, diskHighWaterMark: disk.writableHighWaterMark,
        fragmentBytes: 65536},
      host: {platform: os.platform(), release: os.release(), architecture: os.arch(), cpu: os.cpus()[0].model,
        logicalCpus: os.cpus().length, totalMemory: os.totalmem()},
      heapSizeLimitBytes: v8.getHeapStatistics().heap_size_limit,
      dataset: {seed: '0x12345678', generator: 'xorshift32 13/17/5', columns: 12, charactersPerCell: 80,
        style: 'A font bold alternating', yieldEvery: 128, yieldPurpose: 'observation only; commits await actual flow control'},
      start, generated, end, peaks, samples, outputBytes, outputChunks, effectiveZipOptions: writer.zipOptions,
      outputStatBytes: fs.statSync(filename).size,
      durationMs, rowsPerSecond: options.rows / (durationMs / 1000), awaitingCommitMs,
      awaitMeasurement: 'Sum of full public commitAsync durations, including serialization; not exclusive downstream waiting time',
      validation, peakDefinition: 'Sampled writer phase only; logical queue counters may share backing storage; validation excluded'};
  } catch (error) {
    // Safety-budget cancellation rejects the writer with AbortError; retain
    // the original timeout/RSS/disk reason in the benchmark failure log.
    throw failure || error;
  } finally {
    clearInterval(timer);
    clearTimeout(timeout);
    if (writer) await writer.abort(failure).catch(() => {});
    activeStreams.forEach(stream => stream.destroy());
    destination.destroy();
    if (!disk.closed) await new Promise<any>(resolve => { disk.once('close', resolve); disk.destroy(); });
    if (fs.existsSync(filename)) fs.unlinkSync(filename);
    fs.rmdirSync(directory);
  }
}

function runMatrix() {
  const profiles: [string, number, number, number, string?][] = [
    ['zero', 0, 0, 6], ['one', 1, 0, 6], ['ten', 10, 0, 6], ['10k-fast', 10000, 0, 6],
    ['10k-slow-r1', 10000, 1, 6], ['10k-slow-r2', 10000, 1, 6], ['10k-slow-r3', 10000, 1, 6],
    ['80k-slow-deflate', 80000, 1, 6], ['80k-slow-store', 80000, 1, 0],
    ['120k-slow-store', 120000, 1, 0], ['shared-ten', 10, 0, 6, '--shared-strings'],
    ['no-styles-ten', 10, 0, 6, '--no-styles'],
  ];
  const results = [];
  for (const [name, rows, delay, compression, extra] of profiles) {
    const report = `docs/reports/phase-c-volume-${name}.json`;
    const args = ['--max-old-space-size=96', '--max-semi-space-size=8', __filename,
      '--rows', String(rows), '--delay-ms', String(delay), '--compression', String(compression), '--report', report];
    if (extra) args.push(extra);
    const child = spawnSync(process.execPath, args, {encoding: 'utf8', timeout: 200000});
    const result: any = {name, command: [process.execPath, ...args], exitCode: child.status,
      error: child.error && child.error.message, stdout: child.stdout, stderr: child.stderr};
    if (child.status === 0) {
      const data = JSON.parse(fs.readFileSync(report, 'utf8'));
      Object.assign(result, {rows, durationMs: data.durationMs, outputBytes: data.outputBytes,
        peaks: data.peaks, validation: data.validation, report});
    }
    results.push(result);
    fs.mkdirSync(path.join(repositoryRoot(__dirname), 'docs/reports'), {recursive: true});
    fs.writeFileSync(path.join(repositoryRoot(__dirname), 'docs/reports/phase-c-volume-summary.json'), `${JSON.stringify(results, null, 2)}\n`);
    process.stdout.write(`${name}: exit=${child.status}${result.durationMs ? ` writer=${result.durationMs}ms` : ''}\n`);
    if (child.status !== 0) {
      process.stderr.write(`${child.stderr || child.error}\n`);
      process.exitCode = 1;
      break;
    }
  }
}

export = {runCase};
if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (name: string, fallback?: any) => {
    const index = args.indexOf(`--${name}`);
    return index < 0 ? fallback : args[index + 1];
  };
  if (args.includes('--matrix')) runMatrix();
  else runCase({rows: Number(get('rows', 10000)), delayMs: Number(get('delay-ms', 1)),
    compressionLevel: Number(get('compression', 6)), useSharedStrings: args.includes('--shared-strings'),
    useStyles: !args.includes('--no-styles'), timeoutMs: Number(get('timeout-ms', 180000))})
    .then(report => {
      if (get('report')) {
        const filename = path.resolve(get('report'));
        fs.mkdirSync(path.dirname(filename), {recursive: true});
        fs.writeFileSync(filename, `${JSON.stringify(report, null, 2)}\n`);
      }
      process.stdout.write(`${JSON.stringify({status: report.status, rows: report.options.rows,
        durationMs: report.durationMs, outputBytes: report.outputBytes, peaks: report.peaks,
        validation: report.validation})}\n`);
    }).catch(error => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
}
