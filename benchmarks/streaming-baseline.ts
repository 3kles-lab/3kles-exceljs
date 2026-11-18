import {repositoryRoot} from '../tools/repository-root';
// Phase A: direct WorkbookWriter qualification, with no application worker.
// Qualification tooling requires Node >=18.18; this does not change library engines.
/* eslint node/no-unsupported-features/node-builtins: ["error", {"version": ">=18.18"}] */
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
const {execFileSync} = require('child_process');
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
  const options: any = {rows: 10000, delayMs: 1, compressionLevel: 6, gated: false,
    useSharedStrings: false, useStyles: true, timeoutMs: 180000, rssLimitMiB: 512, ...input};
  assert(Number.isSafeInteger(options.rows) && options.rows >= 0);
  const modulePath = options.modulePath ? path.resolve(options.modulePath) : repositoryRoot(__dirname);
  const ExcelJS = require(modulePath);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), '3kles-exceljs-baseline-'));
  const filename = path.join(temp, 'volume.xlsx');
  const started = performance.now();
  const disk: fs.WriteStream & {closed?: boolean} = fs.createWriteStream(filename, {flags: 'wx', highWaterMark: 65536});
  let outputBytes = 0;
  let outputChunks = 0;
  let releaseGate;
  let delayedWrite;
  let gatePassed = !options.gated;
  let firstSinkWrite;
  const sinkStarted = new Promise<any>(resolve => { firstSinkWrite = resolve; });
  const destination = new Writable({
    highWaterMark: 65536,
    write(chunk?: any, encoding?: any, callback?: any) {
      outputChunks++;
      firstSinkWrite();
      const write = () => {
        outputBytes += chunk.length;
        if (options.delayMs) delayedWrite = setTimeout(() => {
          delayedWrite = undefined;
          disk.write(chunk, encoding, callback);
        }, options.delayMs);
        else disk.write(chunk, encoding, callback);
      };
      if (!gatePassed) releaseGate = () => { gatePassed = true; write(); };
      else write();
    },
    final(callback?: any) { disk.end(callback); },
    destroy(error?: any, callback?: any) { clearTimeout(delayedWrite); disk.destroy(); callback(error); },
  });
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({stream: destination,
    useStyles: options.useStyles, useSharedStrings: options.useSharedStrings,
    zip: {zlib: {level: options.compressionLevel}}});
  const sheet = workbook.addWorksheet('Volume');
  sheet.columns = Array.from({length: 12}, (_, i) => ({key: `c${i}`, width: 20}));
  const peaks: any = {};
  const samples = [];
  let phase = 'generating';
  let rowCount = 0;
  let failure;
  let stopped = false;
  let completed = false;
  const activeStreams = new Set<any>();
  let rejectFailure;
  const failureSignal = new Promise<any>((resolve, reject) => { rejectFailure = reject; });
  failureSignal.catch(() => {});
  const fail = error => {
    if (stopped || failure) return;
    failure = error;
    rejectFailure(error);
    gatePassed = true;
    workbook.zip.abort();
    destination.destroy(error);
    activeStreams.forEach(stream => stream.destroy(error));
  };
  destination.on('error', fail);
  workbook.zip.on('error', fail);
  disk.on('error', fail);
  const sample = () => {
    const bridges = sheet.stream.pipes.map(pipe => ({
      writableLength: pipe.writableLength || 0, readableLength: pipe.readableLength || 0,
      writableHighWaterMark: pipe.writableHighWaterMark,
      readableHighWaterMark: pipe.readableHighWaterMark,
    }));
    const value: any = {phase, rowCount, elapsedMs: Math.round(performance.now() - started),
      ...process.memoryUsage(),
      bufferedXml: sheet.stream.buffers.reduce((n, b) => n + b.iWrite - b.iRead, 0),
      zipQueues: bridges.reduce((n, b) => n + b.writableLength + b.readableLength, 0),
      destinationQueue: destination.writableLength, diskQueue: disk.writableLength,
      archiveReadable: workbook.zip.readableLength || 0,
      archiveWritable: workbook.zip.writableLength || 0,
      uncommittedRows: (sheet._rows || []).filter(Boolean).length,
      styles: (workbook.styles.model.styles || []).length,
      sharedStrings: workbook.sharedStrings.count, outputBytes, bridges};
    for (const key of ['rss', 'heapUsed', 'external', 'arrayBuffers', 'bufferedXml',
      'zipQueues', 'destinationQueue', 'diskQueue', 'archiveReadable', 'archiveWritable', 'uncommittedRows']) {
      peaks[key] = Math.max(peaks[key] || 0, value[key]);
    }
    if (value.rss > options.rssLimitMiB * 1024 * 1024) fail(new Error('RSS safety limit exceeded'));
    return value;
  };
  const timer = setInterval(() => { samples.push(sample()); }, 250);
  const timeout = setTimeout(() => fail(new Error('Baseline timed out')), options.timeoutMs);
  let start;
  let last;
  let allRowCommitsVoid = true;
  let midpoint;
  try {
    start = sample();
    if (options.gated) await Promise.race([sinkStarted, failureSignal]);
    const text = generator();
    for (let i = 0; i < options.rows; i++) {
      if (failure) throw failure;
      const values = Array.from({length: 12}, text);
      last = values[11];
      const row = sheet.addRow(values);
      row.getCell(1).font = {bold: i % 2 === 0};
      allRowCommitsVoid = row.commit() === undefined && allRowCommitsVoid;
      rowCount++;
      if (rowCount % 128 === 0) { sample(); await turn(); }
      if (rowCount === Math.floor(options.rows / 2)) midpoint = sample();
    }
    const generated = sample();
    if (releaseGate) releaseGate();
    phase = 'finalizing';
    sheet.commit();
    // Race rejects even if the legacy implementation never propagates a stream failure.
    await Promise.race([workbook.commit(), failureSignal]);
    if (failure) throw failure;
    const end = sample();
    const durationMs = Math.round(performance.now() - started);
    clearInterval(timer);
    phase = 'validating';
    const validation = await Promise.race([
      verify(filename, ExcelJS, options.rows, last, options.useSharedStrings, activeStreams), failureSignal,
    ]);
    if (failure) throw failure;
    completed = true;
    return {status: 'completed', options, modulePath,
      sha: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: repositoryRoot(__dirname), encoding: 'utf8'}).trim(),
      package: require(path.join(modulePath, 'package.json')).version,
      versions: process.versions, execArgv: process.execArgv,
      host: {platform: os.platform(), release: os.release(), architecture: os.arch(),
        cpu: os.cpus()[0].model, logicalCpus: os.cpus().length, totalMemory: os.totalmem()},
      heapSizeLimitBytes: v8.getHeapStatistics().heap_size_limit,
      dataset: {seed: '0x12345678', generator: 'xorshift32 13/17/5', columns: 12,
        charactersPerCell: 80, style: 'A font bold alternating', yieldEvery: 128,
        yieldPurpose: 'observation only; no flow control'},
      start, midpoint, generated, end, peaks, samples, allRowCommitsVoid,
      durationMs, rowsPerSecond: options.rows / (durationMs / 1000),
      outputBytes, outputChunks, effectiveZipOptions: workbook.zipOptions, outputStatBytes: fs.statSync(filename).size, validation,
      peakDefinition: 'sampled writer phase only; sums of logical queues may include shared buffers'};
  } finally {
    stopped = true;
    clearInterval(timer);
    clearTimeout(timeout);
    if (!completed) workbook.zip.abort();
    activeStreams.forEach(stream => stream.destroy());
    destination.destroy();
    if (!disk.closed) await new Promise<any>(resolve => { disk.once('close', resolve); disk.destroy(); });
    if (fs.existsSync(filename)) fs.unlinkSync(filename);
    fs.rmdirSync(temp);
  }
}

export = {runCase};
if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (name: string, fallback?: any) => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? fallback : args[i + 1];
  };
  runCase({rows: Number(get('rows', 10000)), delayMs: Number(get('delay-ms', 1)),
    compressionLevel: Number(get('compression', 6)), gated: args.includes('--gated'),
    useSharedStrings: args.includes('--shared-strings'), useStyles: !args.includes('--no-styles'),
    modulePath: get('module', undefined), timeoutMs: Number(get('timeout-ms', 180000))})
    .then(result => {
      const output = get('report');
      if (output) {
        fs.mkdirSync(path.dirname(path.resolve(output)), {recursive: true});
        fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
      }
      process.stdout.write(`${JSON.stringify({status: result.status, rows: result.options.rows,
        durationMs: result.durationMs, outputBytes: result.outputBytes, peaks: result.peaks,
        validation: result.validation})}\n`);
    }).catch(error => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
}
