/** Bounded differential lifecycle probes. Run in a parent-time-limited child. */
import assert = require('assert');
import fs = require('fs');
import path = require('path');
import crypto = require('crypto');
import JSZip = require('jszip');
const {Writable, PassThrough} = require('stream');

type Mode = 'baselineLegacy' | 'currentLegacy' | 'currentAsync';
type Status = 'pass' | 'improvement' | 'regression' | 'shared-failure';
interface Observation {
  ok: boolean;
  outcome: string;
  durationMs: number;
  error?: {name?: string; code?: string; message: string};
  details?: any;
}
export interface LifecycleCaseResult {
  id: string;
  status: Status;
  legacyComparison?: Status;
  observations: {[mode: string]: Observation};
  note?: string;
}
interface Inputs {current: any; baseline: any; outputDir: string;}
interface Settlement {state: 'resolved' | 'rejected' | 'timeout'; value?: any; error?: any;}

const errorJson = (error: any) => ({name: error && error.name,
  code: error && error.code, message: error && error.message || String(error)});
const turn = () => new Promise<void>(resolve => setImmediate(resolve));

function settle(promise: Promise<any>, timeoutMs: number = 1500): Promise<Settlement> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve({state: 'timeout'}), timeoutMs);
    Promise.resolve(promise).then(value => {
      clearTimeout(timer); resolve({state: 'resolved', value});
    }, error => { clearTimeout(timer); resolve({state: 'rejected', error}); });
  });
}

async function until(predicate: () => boolean, timeoutMs: number = 1500): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('Lifecycle condition timed out');
    await turn();
  }
}

async function cleanup(writer: any, output: any, asyncWriter: boolean): Promise<void> {
  if (writer) {
    if (asyncWriter) await settle(writer.abort(), 1500);
    else {
      if (writer.zip.unpipe) writer.zip.unpipe(output);
      writer.zip.abort();
      writer.zip.destroy();
    }
  }
  output.destroy();
  // Let queued errors reach the consumer listener before moving to the next probe.
  await turn();
}

function choose(inputs: Inputs, mode: Mode): any {
  return mode === 'baselineLegacy' ? inputs.baseline : inputs.current;
}

async function probe(inputs: Inputs, mode: Mode, scenario: string): Promise<Observation> {
  const started = Date.now();
  const Excel = choose(inputs, mode);
  const asyncWriter = mode === 'currentAsync';
  const observedErrors: any[] = [];
  const injected = Object.assign(new Error(`injected ${scenario}`), {code: scenario});
  let writes = 0;
  let finalStarted = false;
  let finalCompleted = false;
  let finalTimer;
  const output = scenario === 'duplex-read-after-commit'
    ? new PassThrough({highWaterMark: 64 * 1024})
    : new Writable({
      write(chunk: any, encoding: any, callback: any) {
        writes++;
        if (scenario === 'EPIPE' || scenario === 'ENOSPC') callback(injected);
        else if (scenario === 'silent-premature-close') this.destroy();
        else callback();
      },
      final(callback: any) {
        finalStarted = true;
        if (scenario === 'delayed-final') finalTimer = setTimeout(() => {
          finalCompleted = true; callback();
        }, 80);
        else { finalCompleted = true; callback(); }
      },
    });
  output.on('error', error => observedErrors.push(errorJson(error)));
  let writer: any;
  try {
    const Constructor = asyncWriter ? Excel.stream.xlsx.AsyncWorkbookWriter : Excel.stream.xlsx.WorkbookWriter;
    writer = new Constructor({stream: output, useStyles: true});
    writer.zip.on('error', () => {});
    const sheet = writer.addWorksheet('Lifecycle');
    const row = sheet.addRow(['buffered', 0, false]);
    let rowReturn;
    let sheetReturn;
    const operation = (async () => {
      if (asyncWriter) {
        rowReturn = row.commitAsync();
        await rowReturn;
        sheetReturn = sheet.commitAsync();
        await sheetReturn;
      } else {
        rowReturn = row.commit();
        sheetReturn = sheet.commit();
      }
      return writer.commit();
    })();
    const result = await settle(operation);
    let ok = false;
    const details: any = {settlement: result.state, writes, errors: observedErrors,
      writableFinished: output.writableFinished, finalStarted, finalCompleted};
    if (scenario === 'EPIPE' || scenario === 'ENOSPC') {
      ok = result.state === 'rejected' && result.error === injected;
      details.originalErrorIdentityPreserved = result.error === injected;
    } else if (scenario === 'silent-premature-close') {
      ok = result.state === 'rejected' && result.error.code === 'ERR_STREAM_PREMATURE_CLOSE';
      details.closeSeen = output.destroyed;
      details.observationWindowMs = 1500;
    } else if (scenario === 'legacy-sync-commit-contract') {
      ok = result.state === 'resolved' && (asyncWriter
        ? !!rowReturn && typeof rowReturn.then === 'function' && !!sheetReturn && typeof sheetReturn.then === 'function'
        : rowReturn === undefined && sheetReturn === undefined);
      details.rowCommitReturn = rowReturn === undefined ? 'undefined' : 'Promise';
      details.worksheetCommitReturn = sheetReturn === undefined ? 'undefined' : 'Promise';
    } else if (scenario === 'delayed-final') {
      ok = result.state === 'resolved' && finalCompleted && output.writableFinished;
    } else if (scenario === 'duplex-read-after-commit') {
      details.readableEndedAtCommit = output.readableEnded;
      if (result.state === 'resolved') {
        assert.strictEqual(output.writableFinished, true);
        assert.strictEqual(output.readableEnded, false);
        const drained = await settle((async () => {
          const chunks: Buffer[] = [];
          for await (const chunk of output) chunks.push(Buffer.from(chunk));
          return Buffer.concat(chunks);
        })());
        assert.strictEqual(drained.state, 'resolved', 'Readable output drains after commit');
        const bytes: Buffer = drained.value;
        const zip = await JSZip.loadAsync(bytes, {checkCRC32: true});
        assert(zip.file('xl/workbook.xml'));
        const document = new Excel.Workbook();
        await document.xlsx.load(bytes);
        assert.strictEqual(document.getWorksheet('Lifecycle').getCell('A1').value, 'buffered');
        assert.strictEqual(document.getWorksheet('Lifecycle').getCell('B1').value, 0);
        assert.strictEqual(document.getWorksheet('Lifecycle').getCell('C1').value, false);
        details.zipCrc32Valid = true;
        details.readbackValid = true;
        details.bytes = bytes.length;
        ok = true;
      }
    }
    return {ok, outcome: result.state, durationMs: Date.now() - started,
      error: result.error && errorJson(result.error), details};
  } catch (error) {
    return {ok: false, outcome: 'probe-error', durationMs: Date.now() - started, error: errorJson(error)};
  } finally {
    clearTimeout(finalTimer);
    await cleanup(writer, output, asyncWriter);
  }
}

async function abortBlocked(inputs: Inputs): Promise<Observation> {
  const started = Date.now();
  let waiting = false;
  const output = new Writable({highWaterMark: 65536,
    write() { waiting = true; }});
  const consumerError = () => {};
  const consumerFinish = () => {};
  output.on('error', consumerError);
  output.on('finish', consumerFinish);
  const writer = new inputs.current.stream.xlsx.AsyncWorkbookWriter({stream: output,
    zip: {zlib: {level: 0}}});
  try {
    const row = writer.addWorksheet('Blocked').addRow(['x'.repeat(8 * 1024 * 1024)]);
    const pending = row.commitAsync();
    const observed = settle(pending);
    let alreadySettled = false;
    pending.then(() => { alreadySettled = true; }, () => { alreadySettled = true; });
    await until(() => waiting);
    assert.strictEqual(alreadySettled, false, 'Producer must remain blocked before cancellation');
    const aborted = writer.abort('comparison cancellation');
    assert.strictEqual(writer.abort('duplicate'), aborted, 'Abort cleanup promise is memoized');
    const cleanupState = await settle(aborted);
    assert.strictEqual(cleanupState.state, 'resolved');
    const pendingState = await observed;
    assert.strictEqual(pendingState.state, 'rejected');
    assert.strictEqual(pendingState.error.code, 'ABORT_ERR');
    assert.strictEqual(pendingState.error.cause, 'comparison cancellation');
    const future = await settle(writer.commit());
    assert.strictEqual(future.state, 'rejected');
    assert.strictEqual(future.error, pendingState.error, 'First cancellation error remains authoritative');
    assert.strictEqual(output.destroyed, true);
    assert.strictEqual(writer._tracked.size, 0);
    assert.strictEqual(writer._failureListeners.size, 0);
    assert.deepStrictEqual(output.listeners('error'), [consumerError]);
    assert.deepStrictEqual(output.listeners('finish'), [consumerFinish]);
    return {ok: true, outcome: 'aborted-and-cleaned', durationMs: Date.now() - started,
      details: {producerBlockedBeforeAbort: true, pendingCommitRejected: true,
        sameAbortPromise: true, originalCancellationPreserved: true, destinationDestroyed: true,
        trackedStreams: 0, failureSubscribers: 0, consumerListenersPreserved: true}};
  } catch (error) {
    return {ok: false, outcome: 'probe-error', durationMs: Date.now() - started, error: errorJson(error)};
  } finally { await cleanup(writer, output, true); }
}

async function abortFile(inputs: Inputs): Promise<Observation> {
  const started = Date.now();
  fs.mkdirSync(inputs.outputDir, {recursive: true});
  const filename = path.join(inputs.outputDir, `aborted-${crypto.randomBytes(6).toString('hex')}.xlsx`);
  const writer = new inputs.current.stream.xlsx.AsyncWorkbookWriter({filename});
  try {
    const aborted = await settle(writer.abort('cancel before file open'));
    assert.strictEqual(aborted.state, 'resolved');
    await turn();
    assert.strictEqual(fs.existsSync(filename), false, 'Partial filename must not survive cancellation');
    assert.strictEqual(writer._tracked.size, 0);
    return {ok: true, outcome: 'partial-file-removed', durationMs: Date.now() - started,
      details: {partialFileExists: false, trackedStreams: 0}};
  } catch (error) {
    return {ok: false, outcome: 'probe-error', durationMs: Date.now() - started, error: errorJson(error)};
  } finally {
    await settle(writer.abort());
    if (fs.existsSync(filename)) fs.unlinkSync(filename);
  }
}

function compare(before: Observation, after: Observation): Status {
  if (before.ok && after.ok) return 'pass';
  if (before.ok && !after.ok) return 'regression';
  if (!before.ok && after.ok) return 'improvement';
  return 'shared-failure';
}

export async function runLifecycleComparison(inputs: Inputs): Promise<any> {
  const cases: LifecycleCaseResult[] = [];
  for (const scenario of ['legacy-sync-commit-contract', 'EPIPE', 'ENOSPC',
    'silent-premature-close', 'duplex-read-after-commit', 'delayed-final']) {
    const observations: {[mode: string]: Observation} = {};
    for (const mode of ['baselineLegacy', 'currentLegacy', 'currentAsync'] as Mode[]) {
      observations[mode] = await probe(inputs, mode, scenario);
    }
    const legacyComparison = compare(observations.baselineLegacy, observations.currentLegacy);
    let status = legacyComparison;
    if (!observations.currentAsync.ok) status = 'regression';
    else if (!observations.baselineLegacy.ok && observations.currentAsync.ok) status = 'improvement';
    cases.push({id: scenario, status, legacyComparison, observations,
      note: scenario === 'silent-premature-close'
        ? 'The legacy defect remains inherited when observed; rejection is supplied by the opt-in AsyncWorkbookWriter. Timeout proves pending at 1500 ms, not an infinite wait.'
        : scenario === 'legacy-sync-commit-contract'
          ? 'Legacy row/worksheet commits retain synchronous undefined returns; the additive async API returns promises.' : undefined});
  }
  for (const [id, execute] of [['abort-blocked-producer', abortBlocked], ['abort-before-file-open', abortFile]] as [string, (input: Inputs) => Promise<Observation>][]) {
    const observation = await execute(inputs);
    cases.push({id, status: observation.ok ? 'pass' : 'regression', observations: {currentAsync: observation},
      note: 'Async-only contract: baseline and current legacy writers do not provide this cancellation API.'});
  }
  return {cases, summary: {
    pass: cases.filter(item => item.status === 'pass').length,
    improvement: cases.filter(item => item.status === 'improvement').length,
    regression: cases.filter(item => item.status === 'regression').length,
    sharedFailure: cases.filter(item => item.status === 'shared-failure').length,
    inheritedLegacyFailures: cases.filter(item => item.legacyComparison === 'shared-failure').length,
  }, limitations: [
    'Lifecycle deadlines are diagnostic bounds (1500 ms), not throughput measurements or proof of infinite hangs.',
    'Faulted outputs are deliberately invalid and are never counted as valid XLSX files.',
    'Async cancellation is an additive API contract; it is not offered by the baseline legacy writer.',
    'These probes cover native Node streams; browser and foreign stream implementations are outside this lifecycle comparison.',
  ]};
}
