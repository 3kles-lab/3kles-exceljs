/** Webpack owns every runtime JavaScript/map output; authored code remains TypeScript. */
import fs = require('fs');
import path = require('path');
import {RuntimeAssetsPlugin} from './tools/webpack-assets';

// Webpack's contemporary declarations require a newer TypeScript grammar than this fork.
// Keep the build integration dynamic while the library/public-contract compiler remains3.9.
const webpack: any = require('webpack');
const TerserPlugin: any = require('terser-webpack-plugin');

interface BuildOptions {
  root?: string;
  outputPath?: string;
  stage?: 'all' | 'native' | 'es5' | 'browser';
}

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory).reduce((all: string[], name) => {
    const filename = path.join(directory, name);
    if (fs.statSync(filename).isDirectory()) return all.concat(sourceFiles(filename));
    return filename.endsWith('.ts') && !filename.endsWith('.d.ts') ? all.concat(filename) : all;
  }, []);
}

function createConfigurations(options: BuildOptions = {}): any[] {
  const root = path.resolve(options.root || __dirname);
  const outputPath = path.resolve(options.outputPath || path.join(root, 'dist'));
  const sourceRoot = path.join(root, 'src');
  const entries = sourceFiles(sourceRoot).reduce((all: {[name: string]: string}, filename) => {
    all[path.relative(sourceRoot, filename).replace(/\\/g, '/').replace(/\.ts$/, '')] = filename;
    return all;
  }, {});
  const resolve = (name: string): string => require.resolve(name, {paths: [root]});
  const loader = (name: string, es5: boolean): any => ({
    test: /\.ts$/,
    exclude: /node_modules/,
    use: [{
      loader: resolve('ts-loader'),
      options: {
        configFile: path.join(root, 'tsconfig.build.json'),
        context: root,
        instance: name,
        // tools/build performs the complete TypeScript check before invoking Webpack.
        transpileOnly: true,
        onlyCompileBundledFiles: true,
        compilerOptions: {
          noEmit: false,
          noEmitOnError: true,
          declaration: false,
          target: es5 ? 'ES5' : 'ES2015',
          module: 'commonjs',
          sourceMap: true,
          inlineSources: true,
          inlineSourceMap: false,
          newLine: 'lf',
        },
      },
    }],
  });

  const node = (es5: boolean): any => {
    const selected = {...entries};
    if (es5) delete selected.index;
    return {
      name: es5 ? 'node-es5' : 'node-es2015',
      context: root,
      mode: 'none',
      target: ['node', es5 ? 'es5' : 'es2015'],
      entry: selected,
      output: {
        path: es5 ? path.join(outputPath, 'es5') : outputPath,
        filename: '[name].js',
        library: {type: 'commonjs2'},
        clean: false,
      },
      node: {__dirname: false, __filename: false},
      devtool: 'source-map',
      resolve: {extensions: ['.ts', '.js', '.json']},
      externalsPresets: {node: true},
      externals: [({request}: {request: string}, callback: (error?: Error | null, external?: string) => void) => {
        // Absolute requests are the entry modules themselves and must be compiled.
        if (!request || path.isAbsolute(request)) { callback(); return; }
        // Let Node cache the actual file modules once; bundling copies would break instanceof.
        callback(null, `commonjs ${request}`);
      }],
      module: {rules: [loader(es5 ? 'node-es5' : 'node-es2015', es5)]},
      optimization: {minimize: false, splitChunks: false, runtimeChunk: false},
      plugins: [new RuntimeAssetsPlugin(root, es5)],
      performance: {hints: false},
    };
  };

  const browser = (bare: boolean, minified: boolean): any => {
    const filename = `exceljs${bare ? '.bare' : ''}${minified ? '.min' : ''}.js`;
    const name = `browser-${bare ? 'bare' : 'full'}${minified ? '-min' : ''}`;
    return {
      name,
      context: root,
      mode: 'production',
      target: ['web', 'es2015'],
      entry: path.join(sourceRoot, 'entries', bare ? 'bare.ts' : 'browser.ts'),
      output: {
        path: outputPath,
        filename,
        library: {type: 'umd', name: 'ExcelJS'},
        globalObject: 'typeof globalThis !== "undefined" ? globalThis : this',
        clean: false,
      },
      devtool: 'source-map',
      resolve: {
        extensions: ['.ts', '.js', '.json'],
        fallback: {
          fs: false,
          buffer: resolve('buffer/'),
          process: resolve('process/browser'),
          stream: resolve('stream-browserify'),
          path: resolve('path-browserify'),
          crypto: resolve('crypto-browserify'),
          util: resolve('util/'),
          events: resolve('events/'),
          assert: resolve('assert/'),
          zlib: resolve('browserify-zlib'),
          vm: resolve('vm-browserify'),
          string_decoder: resolve('string_decoder/'),
          os: resolve('os-browserify/browser'),
          http: resolve('stream-http'),
          https: resolve('https-browserify'),
          url: resolve('url/'),
          timers: resolve('timers-browserify'),
        },
      },
      module: {rules: [loader(name, false)]},
      plugins: [new webpack.ProvidePlugin({
        Buffer: [resolve('buffer/'), 'Buffer'],
        process: resolve('process/browser'),
      })],
      optimization: {
        splitChunks: false,
        runtimeChunk: false,
        minimize: minified,
        minimizer: [new TerserPlugin({
          parallel: false,
          extractComments: false,
          terserOptions: {format: {comments: /@license|@preserve|copyright|^!/i}},
        })],
      },
      performance: {hints: false},
    };
  };

  const result: any[] = [];
  if (!options.stage || options.stage === 'all' || options.stage === 'native') result.push(node(false));
  if (!options.stage || options.stage === 'all' || options.stage === 'es5') result.push(node(true));
  if (!options.stage || options.stage === 'all' || options.stage === 'browser') {
    result.push(browser(false, false), browser(true, false), browser(false, true), browser(true, true));
  }
  return result;
}

export = createConfigurations;
