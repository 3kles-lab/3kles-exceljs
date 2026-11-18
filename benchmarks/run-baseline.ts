import {repositoryRoot} from '../tools/repository-root';
// Run each memory profile in a fresh child with the historical V8 flags.
import fs = require('fs');
import path = require('path');
const {spawnSync} = require('child_process');

const root = repositoryRoot(__dirname);
const cases = [
  {name: 'zero', rows: 0, delay: 0, compression: 6},
  {name: 'one', rows: 1, delay: 0, compression: 6},
  {name: 'ten', rows: 10, delay: 0, compression: 6},
  {name: '10k-fast', rows: 10000, delay: 0, compression: 6},
  {name: '10k-slow-r1', rows: 10000, delay: 1, compression: 6},
  {name: '10k-slow-r2', rows: 10000, delay: 1, compression: 6},
  {name: '10k-slow-r3', rows: 10000, delay: 1, compression: 6},
  {name: '80k-slow-deflate', rows: 80000, delay: 1, compression: 6},
  {name: '80k-slow-store', rows: 80000, delay: 1, compression: 0},
  {name: '120k-slow-store', rows: 120000, delay: 1, compression: 0},
  {name: 'npm-10k-fast', rows: 10000, delay: 0, compression: 6, module: '.baseline/npm/package'},
];

const results = [];
for (const item of cases) {
  const report = `docs/reports/volume-${item.name}.json`;
  const args = ['--max-old-space-size=96', '--max-semi-space-size=8',
    'build/benchmarks/streaming-baseline.js', '--rows', String(item.rows),
    '--delay-ms', String(item.delay), '--compression', String(item.compression), '--report', report];
  if (item.module) args.push('--module', item.module);
  const child = spawnSync(process.execPath, args, {cwd: root, encoding: 'utf8', timeout: 200000});
  const outcome: any = {name: item.name, command: [process.execPath, ...args], exitCode: child.status,
    error: child.error && child.error.message, stdout: child.stdout, stderr: child.stderr};
  if (child.status === 0) {
    const data = JSON.parse(fs.readFileSync(path.join(root, report), 'utf8'));
    Object.assign(outcome, {rows: item.rows, durationMs: data.durationMs,
      outputBytes: data.outputBytes, peaks: data.peaks, validation: data.validation, report});
  }
  results.push(outcome);
  fs.mkdirSync(path.join(root, 'docs/reports'), {recursive: true});
  fs.writeFileSync(path.join(root, 'docs/reports/volume-summary.json'), `${JSON.stringify(results, null, 2)}\n`);
  process.stdout.write(`${item.name}: exit=${child.status}${outcome.durationMs ? ` writer=${outcome.durationMs}ms` : ''}\n`);
  if (child.status !== 0) {
    process.stderr.write(`${child.stderr || child.error}\n`);
    process.exitCode = 1;
    break;
  }
}
