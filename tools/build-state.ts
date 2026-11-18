/** Fingerprints establish that the root package matches its current source inputs. */
import fs = require('fs');
import path = require('path');
import crypto = require('crypto');
import {repositoryRoot, filesUnder} from './repository-root';

const ignored = new Set(['.git', '.baseline', '.codex-bootstrap', 'node_modules', 'dist', 'build', 'lib', 'excel.js']);
export function strayOutputs(root: string = repositoryRoot()): string[] {
  const walk = (directory: string): string[] => fs.readdirSync(directory).reduce((all: string[], name) => {
    const filename = path.join(directory, name);
    if (directory === root && ignored.has(name)) return all;
    return all.concat(fs.statSync(filename).isDirectory() ? walk(filename) : /\.(?:js|map)$/.test(name) ? [filename] : []);
  }, []);
  return walk(root).map(filename => path.relative(root, filename).replace(/\\/g, '/'));
}

export function assertCleanSources(root: string = repositoryRoot()): void {
  const stray = strayOutputs(root);
  if (stray.length) throw new Error('Generated files outside dist/build/lib and excel.js:\n' + stray.join('\n'));
  for (const name of ['.claude', '.grunt', '.babelrc', 'gruntfile.ts', 'gruntfile.js']) {
    if (fs.existsSync(path.join(root, name))) throw new Error(`Obsolete active build surface: ${name}`);
  }
}

const digest = (filename: string) => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
function runtimeInputs(root: string): string[] {
  return filesUnder(path.join(root, 'src')).concat(['webpack.config.ts', 'tools/webpack-assets.ts',
    'tsconfig.json', 'tsconfig.build.json', 'index.d.ts', 'package.json', 'package-lock.json']
    .map(filename => path.join(root, filename))).sort();
}

function runtimeOutputs(root: string): string[] {
  return filesUnder(path.join(root, 'dist'));
}

export function recordRuntimeBuild(root: string = repositoryRoot()): void {
  const output = runtimeOutputs(root);
  if (!output.length) throw new Error('Webpack outputs are missing');
  fs.mkdirSync(path.join(root, 'build'), {recursive: true});
  fs.writeFileSync(path.join(root, 'build/runtime-build.json'), JSON.stringify({
    inputs: hashes(root, runtimeInputs(root)), outputs: hashes(root, output),
  }, null, 2) + '\n');
}

export function verifyRuntimeBuild(root: string = repositoryRoot()): void {
  const filename = path.join(root, 'build/runtime-build.json');
  if (!fs.existsSync(filename)) throw new Error('Run npm run build before generating compatibility entries');
  const manifest = JSON.parse(fs.readFileSync(filename, 'utf8'));
  if (JSON.stringify(hashes(root, runtimeInputs(root))) !== JSON.stringify(manifest.inputs)) {
    throw new Error('Runtime inputs changed; rerun the Webpack build');
  }
  if (JSON.stringify(hashes(root, runtimeOutputs(root))) !== JSON.stringify(manifest.outputs)) {
    throw new Error('Webpack outputs changed; rerun npm run build');
  }
}
function inputs(root: string): string[] {
  const paths = ['src', 'benchmarks', 'tools/qualification', 'tools/comparison', 'docs/migration', 'docs/adr', 'docs/api', 'docs/contracts']
    .reduce((all: string[], dir) => all.concat(filesUnder(path.join(root, dir))), []);
  return paths.concat(['index.d.ts', 'index.ts', 'excel.ts', 'README.md', 'NOTICE.md', 'CHANGELOG.md',
    'LICENSE', 'docs/development.md', 'docs/webpack-build.md', 'docs/typescript-migration.md',
    'package.json', 'package-lock.json', 'webpack.config.ts', 'tsconfig.json', 'tsconfig.build.json',
    'tools/build-compatibility.ts', 'tools/webpack-assets.ts', 'tools/build-state.ts', 'tools/build-workers.ts',
    'tools/qualify-package.ts', 'tools/test-browser.ts', 'tools/test-es5.ts',
    'tools/repository-root.ts'].map(filename => path.join(root, filename))).sort();
}

function hashes(root: string, filenames: string[]): {[filename: string]: string} {
  return Object.fromEntries(filenames.sort().map(filename => [path.relative(root, filename).replace(/\\/g, '/'), digest(filename)]));
}

function buildOutputs(root: string): string[] {
  return filesUnder(path.join(root, 'dist')).concat(filesUnder(path.join(root, 'lib')),
    fs.existsSync(path.join(root, 'excel.js')) ? [path.join(root, 'excel.js')] : [],
    filesUnder(path.join(root, 'build/benchmarks')), filesUnder(path.join(root, 'build/tools')));
}

export function recordBuild(root: string = repositoryRoot()): void {
  assertCleanSources(root);
  const manifest = {version: 1, generatedAt: new Date().toISOString(), inputs: hashes(root, inputs(root)), outputs: hashes(root, buildOutputs(root))};
  fs.mkdirSync(path.join(root, 'build'), {recursive: true});
  fs.writeFileSync(path.join(root, 'build/build-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}

export function verifyBuild(root: string = repositoryRoot()): number {
  assertCleanSources(root);
  verifyRuntimeBuild(root);
  const filename = path.join(root, 'build/build-manifest.json');
  if (!fs.existsSync(filename)) throw new Error('No verified build. Run npm run build first.');
  const manifest = JSON.parse(fs.readFileSync(filename, 'utf8'));
  const current = hashes(root, inputs(root));
  if (JSON.stringify(current) !== JSON.stringify(manifest.inputs)) throw new Error('Build inputs changed. Run npm run build.');
  const output = hashes(root, buildOutputs(root));
  const allPaths = new Set([...Object.keys(manifest.outputs), ...Object.keys(output)]);
  const changed = [...allPaths].filter(relative => output[relative] !== manifest.outputs[relative]);
  if (changed.length) throw new Error('Build outputs changed:\n' + changed.join('\n'));
  return Object.keys(manifest.outputs).length;
}
