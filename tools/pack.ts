/** npm pack operates on the prepared package, never on the development layout. */
import childProcess = require('child_process');
import fs = require('fs');
import path = require('path');
import {repositoryRoot} from './repository-root';
import {verifyBuild} from './build-state';

function main(args: string[]): void {
  if (args.includes('--guard-root')) {
    throw new Error('Root npm pack is disabled. Use npm run package:pack or npm run package:dry-run to package dist/package.');
  }
  const root = repositoryRoot();
  verifyBuild(root);
  const cli = process.env.npm_execpath || path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
  const dryRun = args.includes('--dry-run');
  const parent = path.join(root, '.baseline/webpack-packaging');
  fs.mkdirSync(parent, {recursive: true});
  const destination = fs.mkdtempSync(path.join(parent, dryRun ? 'local-dry-run-' : 'local-pack-'));
  const command = [cli, 'pack', '--json'];
  if (dryRun) command.push('--dry-run');
  else command.push('--pack-destination', destination);
  const result = childProcess.spawnSync(process.execPath, command, {cwd: path.join(root, 'dist/package'),
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true});
  fs.writeFileSync(path.join(destination, 'command.log'), JSON.stringify({command: [process.execPath, ...command],
    cwd: path.join(root, 'dist/package'), exitCode: result.status}) + '\n' + result.stdout + result.stderr, {flag: 'wx'});
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) {
    process.stderr.write(result.stdout || String(result.error || result.signal));
    process.exitCode = result.status || 1;
  } else {
    const report = JSON.parse(result.stdout)[0];
    const reportFile = path.join(destination, 'pack.json');
    fs.writeFileSync(reportFile, result.stdout, {flag: 'wx'});
    process.stdout.write(JSON.stringify({filename: report.filename, files: report.entryCount,
      bytes: report.size, integrity: report.integrity, inventory: reportFile,
      archiveDirectory: dryRun ? undefined : destination}, null, 2) + '\n');
  }
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 1; }
}
