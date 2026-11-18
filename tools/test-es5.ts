import childProcess = require('child_process');
import path = require('path');
import {repositoryRoot} from './repository-root';

const root = repositoryRoot();
for (const suite of ['unit', 'integration', 'end-to-end']) {
  const args = ['-r', 'ts-node/register/files', path.join(root, 'node_modules/mocha/bin/mocha.js'),
    '--extension', 'ts', '--require', './test/config/setup.ts'];
  if (suite === 'unit') args.push('--require', './test/config/setup-unit.ts');
  args.push(`test/${suite}`, '--recursive');
  const result = childProcess.spawnSync(process.execPath, args, {cwd: root, env: {...process.env, EXCEL_BUILD: 'es5'},
    stdio: 'inherit', windowsHide: true});
  if (result.status !== 0) { process.exitCode = result.status || 1; break; }
}
