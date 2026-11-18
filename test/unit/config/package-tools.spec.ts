import assert = require('assert');
import childProcess = require('child_process');
import fs = require('fs');
import os = require('os');
import path = require('path');

const root = path.resolve(__dirname, '../../..');

describe('Package command guard', () => {
  it('rejects root prepack before checking the build or creating pack artifacts', function() {
    this.timeout(15000);
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), '3kles-exceljs-pack-guard-'));
    const tools = path.join(fixture, 'tools');
    const files = ['pack.ts', 'repository-root.ts', 'build-state.ts'];
    fs.mkdirSync(tools);
    try {
      for (const filename of files) fs.copyFileSync(path.join(root, 'tools', filename), path.join(tools, filename));
      // Deliberately no repository markers or build: the guard must run before either is consulted.
      const result = childProcess.spawnSync(process.execPath, [
        '-r', require.resolve('ts-node/register'), path.join(tools, 'pack.ts'), '--guard-root',
      ], {cwd: fixture, encoding: 'utf8', timeout: 12000, windowsHide: true,
        env: {...process.env, NODE_OPTIONS: '', NODE_PATH: '', TS_NODE_PROJECT: path.join(root, 'tsconfig.json')}});
      assert.strictEqual(result.error, undefined);
      assert.strictEqual(result.status, 1);
      assert(/Root npm pack is disabled/.test(result.stderr), result.stderr);
      assert(/package:pack.*package:dry-run/.test(result.stderr), result.stderr);
      assert.deepStrictEqual(fs.readdirSync(fixture), ['tools']);
      assert.deepStrictEqual(fs.readdirSync(tools).sort(), [...files].sort());
    } finally {
      for (const filename of files) if (fs.existsSync(path.join(tools, filename))) fs.unlinkSync(path.join(tools, filename));
      fs.rmdirSync(tools);
      fs.rmdirSync(fixture);
    }
  });
});
