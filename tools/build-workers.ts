/** Compile benchmark children under build so the measured process never loads ts-node. */
import fs = require('fs');
import path = require('path');
import ts = require('typescript');
import {repositoryRoot, filesUnder} from './repository-root';

const root = repositoryRoot();
const config = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile).config, ts.sys, root);
const options = {...config.options, noEmit: false, noEmitOnError: true, rootDir: root,
  outDir: path.join(root, 'build'), inlineSources: true, types: ['node']};
const sources = filesUnder(path.join(root, 'benchmarks')).filter(filename => filename.endsWith('.ts'))
  .concat(filesUnder(path.join(root, 'tools/qualification')).filter(filename => filename.endsWith('.ts')),
    path.join(root, 'src/platform/runtime.interface.d.ts'));
const program = ts.createProgram(sources, options);
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  process.stderr.write(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => root, getCanonicalFileName: filename => filename, getNewLine: () => '\n',
  }));
  process.exitCode = 1;
} else {
  fs.mkdirSync(path.join(root, 'build'), {recursive: true});
  const emitted = program.emit();
  if (emitted.emitSkipped) throw new Error('Benchmark worker compilation failed');
  process.stdout.write('Measurement and qualification workers emitted under build/; no compiler in measured children.\n');
}
