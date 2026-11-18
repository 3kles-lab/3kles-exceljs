import assert = require('assert');
import childProcess = require('child_process');
import fs = require('fs');
import os = require('os');
import path = require('path');
import moduleApi = require('module');

const root = path.resolve(__dirname, '../../..');

function copyTree(source: string, destination: string): void {
  assert(!fs.lstatSync(source).isSymbolicLink(), `Unexpected linked package file: ${source}`);
  if (fs.statSync(source).isDirectory()) {
    fs.mkdirSync(destination, {recursive: true});
    for (const name of fs.readdirSync(source)) copyTree(path.join(source, name), path.join(destination, name));
  } else {
    fs.mkdirSync(path.dirname(destination), {recursive: true});
    fs.copyFileSync(source, destination);
  }
}

describe('Root package publication', () => {
  it('packs the root layout and verifies a publish dry run without development dependencies', function() {
    this.timeout(60000);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const npm = process.env.npm_execpath || path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
    const tempRoot = fs.realpathSync(os.tmpdir());
    const fixture = fs.mkdtempSync(path.join(tempRoot, '3kles-exceljs-root-publish-'));
    const run = (args: string[], cwd: string): any => {
      const result = childProcess.spawnSync(process.execPath, [npm, ...args], {
        cwd, encoding: 'utf8', timeout: 25000, windowsHide: true, maxBuffer: 16 * 1024 * 1024,
        env: {...process.env, NODE_OPTIONS: '', NODE_PATH: '', NPM_CONFIG_USERCONFIG: path.join(fixture, '.npmrc')},
      });
      assert.strictEqual(result.error, undefined);
      assert.strictEqual(result.status, 0, result.stderr);
      const parsed = JSON.parse(result.stdout);
      return Array.isArray(parsed) ? parsed[0] : parsed[manifest.name] || parsed;
    };
    try {
      fs.writeFileSync(path.join(fixture, '.npmrc'), 'registry=https://registry.npmjs.org/\n');
      const packed = run(['pack', '--dry-run', '--json'], root);
      assert.strictEqual(packed.name, manifest.name);
      assert.strictEqual(packed.version, manifest.version);
      const inventory: string[] = packed.files.map((file: any) => file.path);
      for (const filename of ['package.json', 'excel.js', 'lib/exceljs.nodejs.js', 'lib/doc/workbook.js',
        'lib/stream/xlsx/async-workbook-writer.js', 'dist/index.js', 'dist/index.d.ts',
        'dist/es5/index.js', 'dist/exceljs.min.js']) {
        assert(inventory.includes(filename), `Missing package entry: ${filename}`);
      }
      assert.deepStrictEqual(inventory.filter(filename =>
        /^(?:tools|test|benchmarks|build|node_modules|dist\/package|docs\/reports|docs\/reference)(?:\/|$)/.test(filename) ||
        filename.endsWith('.tgz')), [], 'Only distribution files belong in the root package');
      assert(!fs.existsSync(path.join(root, 'dist/package')), 'The build must not create a nested package');

      // Transfer the root package layout to a clean publisher, with no node_modules.
      for (const filename of ['package.json', ...manifest.files]) copyTree(path.join(root, filename), path.join(fixture, filename));
      assert.throws(() => moduleApi.createRequire(path.join(fixture, 'package.json')).resolve('ts-node/register'),
        {code: 'MODULE_NOT_FOUND'});
      // This checks the package inventory independently of versions already present in the registry.
      const published = run(['publish', '--dry-run', '--offline', '--cache', path.join(fixture, '.npm-cache'),
        '--json', '--registry', 'https://registry.npmjs.org/', '--access', 'public'], fixture);
      assert.strictEqual(published.name, manifest.name);
      assert.strictEqual(published.version, manifest.version);
      assert.deepStrictEqual(published.files.map((file: any) => file.path).sort(), [...inventory].sort(),
        'The clean publisher must publish the same root package inventory');
    } finally {
      const resolved = path.resolve(fixture);
      assert.strictEqual(path.dirname(resolved), tempRoot);
      assert(path.basename(resolved).startsWith('3kles-exceljs-root-publish-'));
      assert(!fs.lstatSync(resolved).isSymbolicLink());
      (fs as any).rmSync(resolved, {recursive: true, force: true});
    }
  });
});
