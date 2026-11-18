# Webpack build

Webpack and ts-loader build the TypeScript library. The main Node.js
distribution targets ES2015 (ES6) in `dist/`. The build also emits distinct
ES5 modules and full and bare UMD browser bundles, each with a minified
variant. The package manifest uses `dist/index.js` as its Node entry,
`dist/index.d.ts` for TypeScript, and `dist/exceljs.min.js` for browser bundlers.

## Build and test

```sh
npm ci
npm run build
npm test
npm run check:generated
```

`npm run build` cleans `dist/` and `build/`, type-checks the workspace, and
runs Webpack. It compiles the benchmark and diagnostic workers into `build/`
and stages the installable layout in `dist/package/`. The source tree is
checked for stray generated JavaScript and source maps.

Webpack emits the Node distribution as separate CommonJS modules. Relative
imports are externalized so the entry points share Node's module cache and
constructor identities. Browser bundles use compatibility fallbacks for
Node modules. TypeScript compiles the separate ES5 distribution, and Webpack
targets ES5 for its runtime. The existing ES5 entry point is verified on the
Node versions used in the test run.

`npm test` runs both the native and ES5 suites. The native suite includes
the Jasmine browser harness. This harness runs in Puppeteer and loads the
Webpack browser bundles. The package qualification can also exercise the
bundles directly from an installed tarball.

## Installable layout

```sh
npm run package:dry-run
npm run package:pack
npm run test:package -- --browser
```

The packaging commands run `npm pack` in `dist/package/`, where the installed
layout includes the historical `excel.js`, `lib/**`, and `dist/es5/**`
entry points. The staged manifest omits repository scripts, hooks, and
development dependencies. The tarball contains the compiled runtime, so
consumers can install it without a compiler.

Use the package scripts to pack the repository. The root `prepack` guard
directs callers to those scripts so the compatibility paths are in the
archive. [Package installation and compatibility details](migration/package-rollout.md).

The original build configurations and upstream repository files are archived
with their provenance. The active build uses Webpack, TypeScript, Mocha,
and Jasmine. [Webpack decision record](adr/0004-webpack-clean-workspace.md).
