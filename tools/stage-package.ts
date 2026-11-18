/** Assemble the historical installation layout only inside dist/package. */
import fs = require('fs');
import path = require('path');
import {repositoryRoot, filesUnder} from './repository-root';
import {assertCleanSources, recordBuild, verifyRuntimeBuild} from './build-state';

export function stagePackage(root: string = repositoryRoot()): string {
  assertCleanSources(root);
  verifyRuntimeBuild(root);
  const dist = path.join(root, 'dist');
  const stage = path.join(dist, 'package');
  if (!fs.existsSync(path.join(dist, 'index.js'))) throw new Error('Webpack outputs are missing; run npm run build.');
  if (fs.existsSync(stage)) {
    if (path.dirname(stage) !== dist || fs.lstatSync(stage).isSymbolicLink()) throw new Error('Invalid package staging path');
    (fs as any).rmSync(stage, {recursive: true, force: true});
  }
  const write = (relative: string, value: string | Buffer) => {
    const filename = path.resolve(stage, relative);
    if (!filename.startsWith(stage + path.sep)) throw new Error('Invalid staged output path');
    fs.mkdirSync(path.dirname(filename), {recursive: true});
    fs.writeFileSync(filename, value);
  };
  // Snapshot first: never recursively copy the package stage into itself.
  const runtime = filesUnder(dist);
  runtime.forEach(filename => write('dist/' + path.relative(dist, filename).replace(/\\/g, '/'), fs.readFileSync(filename)));
  const sourceRoot = path.join(root, 'src');
  filesUnder(sourceRoot).forEach(filename => {
    const relative = path.relative(sourceRoot, filename).replace(/\\/g, '/');
    write('src/' + relative, fs.readFileSync(filename));
    if (relative.endsWith('.d.ts')) return;
    if (!relative.endsWith('.ts')) { write('lib/' + relative, fs.readFileSync(filename)); return; }
    const entry = relative.replace(/\.ts$/, '.js');
    let request = path.relative(path.dirname(path.join(stage, 'lib', entry)), path.join(stage, 'dist', entry)).replace(/\\/g, '/');
    if (!request.startsWith('.')) request = './' + request;
    write('lib/' + entry, `'use strict';\nmodule.exports = require(${JSON.stringify(request)});\n`);
  });
  for (const name of ['bare', 'browser']) write(`lib/exceljs.${name}.js`, `'use strict';\nmodule.exports = require('../dist/entries/${name}');\n`);
  write('excel.js', "'use strict';\nmodule.exports = require('./dist');\n");
  for (const filename of ['index.d.ts', 'index.ts', 'excel.ts', 'LICENSE', 'NOTICE.md', 'README.md', 'CHANGELOG.md',
    'docs/development.md', 'docs/webpack-build.md', 'docs/typescript-migration.md']) {
    write(filename, fs.readFileSync(path.join(root, filename)));
  }
  for (const directory of ['docs/migration', 'docs/adr', 'docs/api', 'docs/contracts']) {
    filesUnder(path.join(root, directory)).forEach(filename => write(path.relative(root, filename).replace(/\\/g, '/'), fs.readFileSync(filename)));
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const field of ['scripts', 'devDependencies', 'husky', 'lint-staged']) delete manifest[field];
  write('package.json', JSON.stringify(manifest, null, 2) + '\n');
  recordBuild(root);
  return stage;
}

if (require.main === module) process.stdout.write('Compatible package staged at ' + stagePackage() + '\n');
