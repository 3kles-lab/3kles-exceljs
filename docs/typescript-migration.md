# TypeScript ES6 migration

The source layout follows the conventions used by `3kles-corebe`. The source
entry point is `src/index.ts`, model and streaming exports are organized by
domain, and internal interfaces sit next to their implementations. The main
Node.js build uses Webpack and ts-loader to compile TypeScript to ES2015
(ES6) with CommonJS modules in `dist/`.

## Public API and types

Consumers import `@3kles/3kles-exceljs`. Its public declarations are provided
by `dist/index.d.ts`, an exact copy of the maintained `index.d.ts` contract.
The packaged `excel.js` and `lib/**` compatibility entry points delegate to
the canonical CommonJS modules. Webpack externalizes local Node imports to
keep CommonJS caching and constructor identity across entry points.

The project checks all TypeScript before running ts-loader with
`transpileOnly`. Internal typing is incremental. A separate package test
compiles consumers with strict TypeScript and ES2015 output. Type library
settings describe the APIs used in the declarations and source. The historical
async reader types require ES2018 declarations in a consumer project.

## Build and verification

```sh
npm ci
npm run build
npm test
npm run lint
npm run package:dry-run
npm run package:pack
npm run test:package -- --browser
```

The development `tsconfig.json` uses `noEmit` so a plain `tsc` run leaves the
source tree clean. Mocha executes tests via ts-node. The browser runner in
`tools/test-browser.ts` transpiles its Jasmine specs in memory. The native
distribution uses ES2015, the compatibility modules under `dist/es5/` use
ES5, and the browser distributions are UMD bundles.

Compiled benchmarks in `build/benchmarks/` can run with a separate heap limit
and without loading ts-node. The ad hoc diagnostics compile to
`build/tools/qualification/`. [Development commands](development.md).

`check:generated` verifies fingerprints for the build inputs, runtime outputs,
workers, and root compatibility entries. After changing a runtime source,
packaged documentation, or build configuration, rebuild before using the
verified packaging helpers. `build:compatibility` generates `lib/**` and
`excel.js` at the root. Standard `npm pack` and `npm publish` use this root
layout after the build and invoke no TypeScript lifecycle hook.

[Build details](webpack-build.md), [installation](migration/package-rollout.md),
and [rollback](migration/rollback.md).
