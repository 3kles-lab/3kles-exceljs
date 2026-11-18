/** Read-only checks; Webpack is the sole runtime builder. */
import childProcess = require('child_process');
import path = require('path');
import {repositoryRoot} from './repository-root';
import {assertCleanSources, verifyBuild, recordRuntimeBuild} from './build-state';

if (process.argv.includes('--check')) {
  const root = repositoryRoot();
  const result = childProcess.spawnSync(process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '--project', 'tsconfig.json'], {cwd: root, stdio: 'inherit', windowsHide: true});
  process.exitCode = result.status === 0 ? 0 : result.status || 1;
} else if (process.argv.includes('--check-sources')) {
  assertCleanSources();
} else if (process.argv.includes('--record-runtime')) {
  recordRuntimeBuild();
  process.stdout.write('Recorded Webpack runtime output and input fingerprints.\n');
} else if (process.argv.includes('--verify')) {
  process.stdout.write(`Verified ${verifyBuild()} outputs and source fingerprints; workspace remains clean.\n`);
} else throw new Error('Use npm run build (Webpack), --check, --check-sources or --verify.');
