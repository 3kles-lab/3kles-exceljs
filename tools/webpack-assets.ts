/** Files that belong beside the compiled modules, independently of bundling. */
import fs = require('fs');
import path = require('path');

const runtimeAssets = [
  'doc/data/theme1.json',
  'xlsx/.rels',
  'xlsx/calcChain.xml',
  'xlsx/core.xml',
  'xlsx/styles.xml',
  'xlsx/workbook.xml',
  'xlsx/xml/theme1.xml',
];

export class RuntimeAssetsPlugin {
  constructor(private root: string, private es5: boolean) {}

  apply(compiler: any): void {
    const webpack = compiler.webpack;
    compiler.hooks.thisCompilation.tap('RuntimeAssetsPlugin', (compilation: any) => {
      compilation.hooks.processAssets.tap({
        name: 'RuntimeAssetsPlugin',
        stage: webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
      }, () => {
        const emit = (filename: string, content: string | Buffer) => {
          compilation.emitAsset(filename, new webpack.sources.RawSource(content));
        };
        runtimeAssets.forEach(filename => {
          emit(filename, fs.readFileSync(path.join(this.root, 'src', filename)));
        });
        // Preserve the controlled public contract instead of inferring dynamic legacy models.
        emit('index.d.ts', fs.readFileSync(path.join(this.root, 'index.d.ts')));
        if (this.es5) {
          // The historical ES5 entry does not have the native Node-version bootstrap guard.
          emit('index.js', "'use strict';\nmodule.exports = require('./exceljs.nodejs');\n");
          emit('exceljs.bare.js', "'use strict';\nmodule.exports = require('./entries/bare');\n");
          emit('exceljs.browser.js', "'use strict';\nmodule.exports = require('./entries/browser');\n");
        } else {
          emit('LICENSE', fs.readFileSync(path.join(this.root, 'LICENSE')));
        }
      });
    });
  }
}
