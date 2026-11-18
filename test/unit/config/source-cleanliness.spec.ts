import assert = require('assert');
import fs = require('fs');
import path = require('path');

const root = path.resolve(__dirname, '../../..');
const outputs = new Set(['dist', 'build', 'lib', 'node_modules', '.baseline', '.git', '.codex-bootstrap']);

function generatedOutsideOutputs(directory: string): string[] {
  return fs.readdirSync(directory).reduce((result: string[], name) => {
    const filename = path.join(directory, name);
    const relative = path.relative(root, filename).replace(/\\/g, '/');
    const first = relative.split('/')[0];
    if (relative === 'excel.js') return result;
    if (outputs.has(first) || fs.lstatSync(filename).isSymbolicLink()) return result;
    if (fs.statSync(filename).isDirectory()) return result.concat(generatedOutsideOutputs(filename));
    return /\.(?:js|map)$/.test(filename) ? result.concat(relative) : result;
  }, []);
}

describe('TypeScript source cleanliness', () => {
  it('keeps JavaScript and sourcemaps inside declared build outputs or dependency caches', () => {
    const unexpected = generatedOutsideOutputs(root);
    assert.strictEqual(unexpected.length, 0,
      `Unexpected generated files outside dist/build/lib/excel.js: ${unexpected.slice(0, 12).join(', ')} (${unexpected.length} total)`);
  });
});
