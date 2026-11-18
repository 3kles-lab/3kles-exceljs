import fs = require('fs');
import path = require('path');

export function repositoryRoot(start: string = __dirname): string {
  let current = path.resolve(start);
  while (!fs.existsSync(path.join(current, 'package.json')) || !fs.existsSync(path.join(current, 'webpack.config.ts'))) {
    const parent = path.dirname(current);
    if (parent === current) throw new Error('Cannot locate the owning ExcelJS repository');
    current = parent;
  }
  return current;
}

export function filesUnder(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory).reduce((all: string[], name) => {
    const filename = path.join(directory, name);
    if (fs.lstatSync(filename).isSymbolicLink()) throw new Error(`Refusing a linked build input: ${filename}`);
    return all.concat(fs.statSync(filename).isDirectory() ? filesUnder(filename) : [filename]);
  }, []);
}
