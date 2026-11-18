import {repositoryRoot} from '../repository-root';
// Phase B only: feasibility probe, not a public async writer implementation.
// Qualification tooling requires Node >=18.18, independently of library engines.
/* eslint node/no-unsupported-features/node-builtins: ["error", {"version": ">=18.18"}] */
/* eslint-disable no-await-in-loop */
import assert = require('assert');
import fs = require('fs');
import os = require('os');
import path = require('path');
const {Writable, PassThrough} = require('stream');
const {spawnSync, execFileSync} = require('child_process');
import JSZip = require('jszip');
const ExcelJS: typeof import('../../index.d') = require(repositoryRoot(__dirname));

const wait = ms => new Promise<any>(resolve => setTimeout(resolve, ms));
const scenarios = ['gate-64k', 'gate-256k', 'sheet-order', 'sink-error', 'sink-close', 'abort'];

function text(row?: any, col?: any) {
  return `${row}:${col}:`.padEnd(80, 'x');
}

async function run(name?: any) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), '3kles-contract-probe-'));
  const filename = path.join(directory, 'probe.xlsx');
  const started = Date.now();
  const hwm = name === 'gate-256k' ? 262144 : 65536;
  const streams = [];
  const events = [];
  const peaks: any = {sourceWritable: 0, sourceReadable: 0, bridgeWritable: 0,
    bridgeReadable: 0, archiveWritable: 0, archiveReadable: 0,
    zipWritable: 0, zipReadable: 0, sink: 0, disk: 0, logicalTotal: 0};
  const disk: fs.WriteStream & {closed?: boolean} = fs.createWriteStream(filename, {flags: 'wx', highWaterMark: 65536});
  let heldWrite;
  let gateOpen = !name.startsWith('gate-');
  let outputBytes = 0;
  let produced = 0;
  let drainWaits = 0;
  let sourceWriteFalse = 0;
  let largestWriteBytes = 0;
  let terminal;
  let rejectFailure;
  let producer;
  let workbook;
  let completed = false;
  const failure = new Promise<any>((resolve, reject) => { rejectFailure = reject; });
  failure.catch(() => {});
  const note = (event, detail) => events.push({event, elapsedMs: Date.now() - started, detail});
  const sink = new Writable({
    highWaterMark: 65536,
    write(chunk?: any, encoding?: any, callback?: any) {
      if (name === 'sink-error') {
        const error: NodeJS.ErrnoException = new Error('Injected ENOSPC');
        error.code = 'ENOSPC';
        callback(error);
      } else if (name === 'sink-close') {
        this.destroy();
      } else {
        const write = () => {
          outputBytes += chunk.length;
          disk.write(chunk, encoding, callback);
        };
        if (!gateOpen) heldWrite = write;
        else write();
      }
    },
    final(callback?: any) { disk.end(callback); },
    destroy(error?: any, callback?: any) { disk.destroy(); callback(error); },
  });
  const fail = error => {
    if (terminal) return;
    terminal = error;
    note('failure', {code: error.code, message: error.message});
    rejectFailure(error);
    streams.forEach(stream => stream.destroy(error));
    if (workbook) { workbook.zip.abort(); workbook.zip.destroy(); }
    sink.destroy(error);
  };
  sink.on('error', fail);
  sink.on('close', () => {
    if (!sink.writableFinished && !terminal) {
      const error: NodeJS.ErrnoException = new Error('Sink closed before finish');
      error.code = 'ERR_STREAM_PREMATURE_CLOSE';
      fail(error);
    }
  });
  disk.on('error', fail);
  const sample = () => {
    const current: any = {sourceWritable: 0, sourceReadable: 0, bridgeWritable: 0,
      bridgeReadable: 0, archiveWritable: workbook.zip.writableLength || 0,
      archiveReadable: workbook.zip.readableLength || 0,
      zipWritable: workbook.zip._module.engine.writableLength || 0,
      zipReadable: workbook.zip._module.engine.readableLength || 0,
      sink: sink.writableLength, disk: disk.writableLength};
    streams.forEach(stream => {
      current.sourceWritable += stream.writableLength;
      current.sourceReadable += stream.readableLength;
      const {pipes} = stream._readableState;
      (Array.isArray(pipes) ? pipes : [pipes]).filter(Boolean).forEach(bridge => {
        current.bridgeWritable += bridge.writableLength || 0;
        current.bridgeReadable += bridge.readableLength || 0;
      });
    });
    current.logicalTotal = (Object.values(current) as number[]).reduce((sum, bytes) => sum + bytes, 0);
    Object.keys(current).forEach(key => { peaks[key] = Math.max(peaks[key], current[key]); });
    return {elapsedMs: Date.now() - started, produced, outputBytes, queues: current};
  };
  let sampler;
  try {
    workbook = new ExcelJS.stream.xlsx.WorkbookWriter({stream: sink, useStyles: true,
      useSharedStrings: false, zip: {zlib: {level: 0}}});
    workbook.zip.on('error', fail);
    // Instance-local diagnostic substitution. The library and its API are unchanged.
    workbook._openStream = part => {
      const stream = new PassThrough({highWaterMark: hwm});
      stream.on('error', fail);
      stream.on('finish', () => stream.emit('zipped'));
      const write = stream.write.bind(stream);
      stream.write = (...args) => {
        if (args[0] && typeof args[0].toBuffer === 'function') args[0] = Buffer.from(args[0].toBuffer());
        largestWriteBytes = Math.max(largestWriteBytes,
          Buffer.isBuffer(args[0]) ? args[0].length : Buffer.byteLength(args[0]));
        const accepted = write(...args);
        if (!accepted) sourceWriteFalse++;
        return accepted;
      };
      streams.push(stream);
      workbook.zip.append(stream, {name: part});
      return stream;
    };
    sampler = setInterval(sample, 5);
    const worksheet = title => {
      const sheet = workbook.addWorksheet(title);
      // Legacy getter.pause() was designed for custom StreamBuf data events.
      // A native piped readable must be resumed for this experiment to progress.
      sheet.stream.resume();
      return sheet;
    };
    const rows = async (sheet, count) => {
      for (let i = 1; i <= count; i++) {
        if (terminal) throw terminal;
        const row = sheet.addRow(Array.from({length: 12}, (_, c) => text(i, c + 1)));
        row.getCell(1).font = {bold: i % 2 === 0};
        row.commit();
        produced++;
        sample();
        if (sheet.stream.writableNeedDrain) {
          drainWaits++;
          await Promise.race([new Promise<any>(resolve => sheet.stream.once('drain', resolve)), failure]);
        }
      }
    };
    const close = async sheet => {
      const consumed = new Promise<any>(resolve => sheet.stream.once('end', resolve));
      sheet.commit();
      await Promise.race([consumed, failure]);
    };
    let blocked;
    let blockedLater;
    let expectedSheets;
    if (name.startsWith('gate-')) {
      const sheet = worksheet('First');
      expectedSheets = [8192];
      producer = rows(sheet, 8192);
      await wait(150);
      blocked = sample();
      await wait(500);
      blockedLater = sample();
      assert(blocked.produced < 8192, 'Producer must stop before completing');
      assert.strictEqual(blocked.produced, blockedLater.produced, 'Blocked producer must remain stopped');
      assert.strictEqual(blockedLater.outputBytes, 0, 'No gated bytes reach disk');
      assert.deepStrictEqual(blocked.queues, blockedLater.queues, 'Queues must plateau during persistent blockage');
      assert(heldWrite, 'Sink must have a held callback');
      note('gate released', {produced});
      gateOpen = true;
      heldWrite();
      await producer;
      await close(sheet);
    } else if (name === 'sheet-order') {
      const first = worksheet('First');
      await rows(first, 10);
      const second = worksheet('Second');
      expectedSheets = [10, 1024];
      producer = rows(second, 1024);
      await wait(150);
      blocked = sample();
      await wait(500);
      blockedLater = sample();
      assert(blocked.produced < 1034, 'Second sheet must wait for first ZIP entry end');
      assert.strictEqual(blocked.produced, blockedLater.produced);
      note('first sheet closed', {produced});
      await close(first);
      await producer;
      await close(second);
    } else {
      const sheet = worksheet('First');
      producer = rows(sheet, 8192);
      if (name === 'abort') {
        await wait(25);
        const error: NodeJS.ErrnoException = new Error('Injected cancellation');
        error.code = 'ABORT_ERR';
        fail(error);
      }
      await Promise.race([producer, failure]);
      throw new Error('Fault probe unexpectedly completed');
    }
    await Promise.race([workbook.commit(), failure]);
    const zip = await JSZip.loadAsync(fs.readFileSync(filename), {checkCRC32: true});
    const readback = new ExcelJS.Workbook();
    await readback.xlsx.readFile(filename);
    const validation = await Promise.all(expectedSheets.map(async (count, i) => {
      const xml = await zip.file(`xl/worksheets/sheet${i + 1}.xml`).async('string');
      assert.strictEqual((xml.match(/<row\b/g) || []).length, count);
      const sheet = readback.getWorksheet(i + 1);
      assert.strictEqual(sheet.rowCount, count);
      assert.strictEqual(sheet.getCell(`L${count}`).value, text(count, 12));
      return {sheet: i + 1, xmlRows: count, readerRows: sheet.rowCount, lastValueMatches: true};
    }));
    completed = true;
    return {scenario: name, status: 'passed', highWaterMark: hwm,
      produced, sourceWriteFalse, drainWaits, largestWriteBytes, blocked, blockedLater, peaks,
      validation: {crc32: true, worksheets: validation}, events,
      durationMs: Date.now() - started};
  } catch (error) {
    if (!terminal) fail(error);
    if (producer) await producer.catch(() => {});
    const expectedCode = {'sink-error': 'ENOSPC', 'sink-close': 'ERR_STREAM_PREMATURE_CLOSE', abort: 'ABORT_ERR'}[name];
    assert(expectedCode, error.stack);
    assert.strictEqual(error.code, expectedCode);
    return {scenario: name, status: 'expected-error-observed', produced, sourceWriteFalse,
      drainWaits, largestWriteBytes, peaks, error: {code: error.code, message: error.message}, events,
      durationMs: Date.now() - started, validation: 'No valid XLSX claimed for failed output'};
  } finally {
    clearInterval(sampler);
    if (!completed && workbook) { workbook.zip.abort(); workbook.zip.destroy(); }
    streams.forEach(stream => stream.destroy());
    sink.destroy();
    if (!disk.closed) await new Promise<any>(resolve => { disk.once('close', resolve); disk.destroy(); });
    if (fs.existsSync(filename)) fs.unlinkSync(filename);
    fs.rmdirSync(directory);
  }
}

if (process.argv[2] === '--child') {
  run(process.argv[3]).then(result => { process.stdout.write(`${JSON.stringify(result)}\n`); })
    .catch(error => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
} else {
  const results = scenarios.map(scenario => {
    const child = spawnSync(process.execPath, [__filename, '--child', scenario], {
      encoding: 'utf8', timeout: 15000,
    });
    assert.strictEqual(child.status, 0, `${scenario}: ${child.stderr || child.error}`);
    return JSON.parse(child.stdout);
  });
  const report: any = {phase: 'B', generatedAt: new Date().toISOString(),
    referenceSha: execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(),
    node: process.version, platform: process.platform, childTimeoutMs: 15000,
    purpose: 'Feasibility only: native PassThrough substituted on one WorkbookWriter instance; driver waits for drain',
    publicApiImplemented: false, productionSourcesModified: false, results,
    limitations: [
      'Not a bounded async writer implementation or a qualification of the proposed public API.',
      'Driver waits after historical row.commit(); the existing row.commit() still returns void.',
      'Legacy WorksheetWriter getter.pause() is neutralized by resume() in this experiment.',
      'Per-layer logical queue lengths may refer to shared storage and are not total allocated memory.',
      'The probe does not split XML fragments; measured fixed-size row writes are far below 64 KiB.',
      'Successful probes validate real XLSX via ZIP CRC/XML and ExcelJS; no Excel/LibreOffice validation.',
      'Only fixed-size rows, styles, no shared strings, ZIP store and two sheets are exercised.',
      'Hyperlink relationships and comments side parts are not exercised: legacy writers open them while the main sheet ZIP entry is still active.',
    ]};
  fs.mkdirSync(path.join(repositoryRoot(__dirname), 'docs/reports'), {recursive: true});
  fs.writeFileSync(path.join(repositoryRoot(__dirname), 'docs/reports/phase-b-transport-probe.json'), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(results.map(result => ({scenario: result.scenario,
    status: result.status, produced: result.produced, drainWaits: result.drainWaits,
    blockedAt: result.blocked && result.blocked.produced, peaks: result.peaks})))}\n`);
}
