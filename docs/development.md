# Development

The library, tests, and tools use TypeScript. The main Node.js distribution
targets ES2015 (ES6) with CommonJS modules. The public declaration file is
`index.d.ts`, copied to `dist/index.d.ts` during the build. Internal typing is
being adopted incrementally.

## Layout

```text
src/                  Library and OOXML assets
test/unit/            Unit tests
test/integration/     Integration tests and file fixtures
test/end-to-end/      End-to-end tests
test/browser/         Browser Jasmine tests
test/typescript/      Public declarations and import tests
test/dist/            Distribution tests
test/packaging/       Isolated package consumers and rollback fixtures
test/config/          Shared test setup
test/utils/           Test helpers
test/manual/          Manual tests, legacy demos, and regression scripts
benchmarks/           Reader and streaming measurements
tools/                Build, staging, and package verification
tools/qualification/  Contract, style, and Excel diagnostics
docs/                 Development and consumer guides
dist/                 Native, ES5, and browser distributions
dist/package/         Installable package layout
build/                Compiled workers and temporary outputs
```

Keep fixtures with their tests, and place generated JavaScript and source maps
in `dist/` or `build/`. Packaging generates the `lib/**` and `excel.js`
compatibility entries in `dist/package/`.

## Commands

```sh
npm ci
npm run build
npm test
npm run lint
npm run test:package -- --browser
```

The build checks TypeScript, compiles the distributions and workers, and
stages the package. `npm test` runs the native suite followed by the ES5 suite.
`test:native` rebuilds the package and runs the unit, integration, end-to-end,
TypeScript, browser, and distribution tests. `test:all` aliases `npm test`.

`test:package` creates a tarball and installs it in independent temporary
projects. It generates a unique report prefix by default. A manually specified
prefix must begin with `webpack-` or `phase-e-` and be unused.
`package:dry-run` inspects the package and `package:pack` creates a local
tarball. [Packaging and isolated installation](migration/package-rollout.md).

## Benchmarks and diagnostics

```sh
npm run benchmark:reader
npm run benchmark:writer -- --rows 10000 --delay-ms 1 --report build/writer-local-r1.json
```

The benchmark scripts rebuild before running. `benchmark` aliases
`benchmark:reader`, which measures reading `test/integration/data/huge.xlsx`.
The writer measures the async API with 10,000 rows by default. Use a fresh
report path for each run. The compiled
`build/benchmarks/run-phase-d-qualification.js` runner supports explicit
comparisons against the historical package.

The one-off contract, style, and Excel diagnostics compile to
`build/tools/qualification/`. Measured child processes run the compiled
JavaScript without loading the TypeScript compiler. Compare runs with the same
inputs, Node.js version, ZIP options, and hardware. Record heap, RSS, native
memory, and sampled peaks separately. Check CRC, row count, final value, and
styles before comparing performance.

## Conventions

Keep regression fixtures close to the affected tests. For an XLSX
serialization fix, write and read a real workbook and inspect its OOXML parts.
Use an independent reader where the behavior depends on Excel interoperability.
Preserve the synchronous writer's contract when extending the async writer.
Keep the MIT license and source attributions with the package.

[TypeScript migration](typescript-migration.md),
[Webpack build](webpack-build.md), [async adoption](migration/async-writer.md),
and [rollback](migration/rollback.md).
