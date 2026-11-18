/** Generate historical entry points beside the root manifest for npm pack/publish. */
import fs = require('fs');
import path = require('path');
import {repositoryRoot, filesUnder} from './repository-root';
import {assertCleanSources, recordBuild, verifyRuntimeBuild} from './build-state';

export function buildCompatibility(root: string = repositoryRoot()): void {
  root = path.resolve(root);
  assertCleanSources(root);
  verifyRuntimeBuild(root);
  const lib = path.join(root, 'lib');
  const entry = path.join(root, 'excel.js');
  for (const target of [lib, entry]) {
    if (path.dirname(target) !== root || (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink())) {
      throw new Error(`Invalid compatibility output path: ${target}`);
    }
  }
  if (fs.existsSync(lib)) (fs as any).rmSync(lib, {recursive: true, force: true});
  const write = (relative: string, value: string | Buffer) => {
    const filename = path.resolve(lib, relative);
    if (!filename.startsWith(lib + path.sep)) throw new Error('Invalid compatibility output path');
    fs.mkdirSync(path.dirname(filename), {recursive: true});
    fs.writeFileSync(filename, value);
  };
  const sourceRoot = path.join(root, 'src');
  filesUnder(sourceRoot).forEach(filename => {
    const relative = path.relative(sourceRoot, filename).replace(/\\/g, '/');
    if (relative.endsWith('.d.ts')) return;
    if (!relative.endsWith('.ts')) { write(relative, fs.readFileSync(filename)); return; }
    const compiled = relative.replace(/\.ts$/, '.js');
    let request = path.relative(path.dirname(path.join(lib, compiled)), path.join(root, 'dist', compiled)).replace(/\\/g, '/');
    if (!request.startsWith('.')) request = './' + request;
    write(compiled, `'use strict';\nmodule.exports = require(${JSON.stringify(request)});\n`);
  });
  for (const name of ['bare', 'browser']) {
    write(`exceljs.${name}.js`, `'use strict';\nmodule.exports = require('../dist/entries/${name}');\n`);
  }
  fs.writeFileSync(entry, "'use strict';\nmodule.exports = require('./dist');\n");
  recordBuild(root);
}

if (require.main === module) {
  buildCompatibility();
  process.stdout.write('Compatible package entry points generated at the repository root.\n');
}
