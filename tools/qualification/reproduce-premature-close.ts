import {repositoryRoot} from '../repository-root';
'use strict';

// Phase A diagnostic only. The child is bounded by a hard parent timeout.
// Exit 0 means the legacy defect was reproduced, never XLSX qualification.
import fs = require('fs');
import path = require('path');
const {spawnSync, execFileSync} = require('child_process');
const {Writable} = require('stream');

const root = repositoryRoot(__dirname);

if (process.argv.includes('--child')) {
  const ExcelJS = require(root);
  const started = Date.now();
  const events = [];
  const errors = [];
  let commitState = 'pending';
  let sinkCloseSeen = false;
  let sinkFinishSeen = false;
  const record = event => events.push({event, elapsedMs: Date.now() - started});
  const sink = new Writable({
    write(chunk?: any, encoding?: any, callback?: any) {
      record('sink first write: destroy() without error');
      this.destroy();
      callback();
    },
  });
  sink.on('close', () => { sinkCloseSeen = true; record('sink close'); });
  sink.on('finish', () => { sinkFinishSeen = true; record('sink finish'); });
  sink.on('error', error => { errors.push({source: 'sink', message: error.message}); });
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({stream: sink});
  workbook.zip.on('error', error => { errors.push({source: 'archive', message: error.message}); });
  workbook.addWorksheet('Premature close').addRow(['one row']).commit();
  workbook.commit().then(
    () => { commitState = 'resolved'; record('workbook commit resolved'); },
    error => { commitState = 'rejected'; record('workbook commit rejected'); errors.push({source: 'commit', message: error.message}); }
  );
  setTimeout(() => {
    // Capture the observation before aborting; cleanup cannot make it a success.
    const observation: any = {
      observedAfterMs: Date.now() - started,
      sinkCloseSeen,
      sinkFinishSeen,
      commitState,
      events: events.slice(),
      errors: errors.slice(),
      expectedFailureReproduced: sinkCloseSeen && !sinkFinishSeen && commitState === 'pending' && errors.length === 0,
    };
    workbook.zip.abort();
    workbook.zip.destroy();
    sink.destroy();
    setImmediate(() => {
      process.stdout.write(`${JSON.stringify({...observation,
        cleanup: {
          archiveAborted: true,
          archiveDestroyed: workbook.zip.destroyed,
          sinkDestroyed: sink.destroyed,
          filesCreated: 0,
        },
      })}\n`);
    });
  }, 500);
} else {
  const childTimeoutMs = 5000;
  const child = spawnSync(process.execPath, [__filename, '--child'], {
    cwd: root,
    encoding: 'utf8',
    timeout: childTimeoutMs,
    maxBuffer: 1024 * 1024,
    windowsHide: true,
  });
  let observation = null;
  let parseError;
  try {
    observation = JSON.parse(child.stdout.trim());
  } catch (error) {
    parseError = error.message;
  }
  const reproduced = child.status === 0 && !child.error && observation && observation.expectedFailureReproduced;
  const report: any = {
    phase: 'A',
    generatedAt: new Date().toISOString(),
    referenceSha: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim(),
    package: require(path.join(repositoryRoot(__dirname), 'package.json')).version,
    environment: {versions: process.versions, platform: process.platform, arch: process.arch},
    command: 'node build/tools/qualification/reproduce-premature-close.js',
    protocol: {destination: 'Writable destroying itself without an error on its first chunk', rows: 1, observationDelayMs: 500, childTimeoutMs, isolation: 'spawnSync child, forced termination on timeout', fileOutput: false},
    observation,
    child: {
      exitCode: child.status,
      signal: child.signal,
      error: child.error ? child.error.message : null,
      stderr: child.stderr,
      parseError: parseError || null,
    },
    verdict: reproduced ? 'defect reproduced: commit remains pending after silent premature close' : 'defect not reproduced or diagnostic failed',
    qualificationPassed: false,
    limitations: [
      'This proves an unsettled commit after 500 ms, not an infinite duration.',
      'The child aborts and destroys the archive after observation; its pending promise is never counted as resolved.',
      'No XLSX is generated or claimed valid; the destination is intentionally closed prematurely.',
    ],
  };
  const reportPath = path.join(root, 'docs/reports/premature-close-baseline.json');
  fs.mkdirSync(path.dirname(reportPath), {recursive: true});
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({
    report: path.relative(root, reportPath),
    verdict: report.verdict,
    qualificationPassed: false,
    observation,
  })}\n`);
  if (!reproduced) process.exitCode = 1;
}
