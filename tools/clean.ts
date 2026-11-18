/** Clean only the generated package and worker outputs owned by this repository. */
import fs = require('fs');
import path = require('path');

const root = path.resolve(__dirname, '..');
const remove = (fs as unknown as {
  rmSync(filename: string, options: {recursive: boolean; force: boolean}): void;
}).rmSync;
for (const name of ['build', 'dist', 'lib', 'excel.js']) {
  const target = path.resolve(root, name);
  if (path.dirname(target) !== root || !['build', 'dist', 'lib', 'excel.js'].includes(path.basename(target))) {
    throw new Error(`Refusing to clean outside the build outputs: ${target}`);
  }
  if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) {
    throw new Error(`Refusing to clean a linked build output: ${target}`);
  }
  remove(target, {recursive: true, force: true});
}
