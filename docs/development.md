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
tools/                Build and package verification
tools/qualification/  Contract, style, and Excel diagnostics
docs/                 Development and consumer guides
dist/                 Native, ES5, and browser distributions
lib/                  Generated historical compatibility entries
excel.js              Generated historical root entry
build/                Compiled workers and temporary outputs
```

Keep fixtures with their tests. Runtime JavaScript and source maps go in
`dist/`, and workers go in `build/`. `build:compatibility` generates `lib/**`
and `excel.js` at the root for historical imports. These build outputs are
ignored by Git and removed by the clean command. Keep authored code in `src/`.

## Commands

```sh
npm ci
npm run build
npm test
npm run lint
npm run test:package -- --browser
```

The build checks TypeScript, compiles the distributions and workers, and
generates the compatibility entries. `npm test` runs the native suite followed by the ES5 suite.
`test:native` rebuilds the package and runs the unit, integration, end-to-end,
TypeScript, browser, and distribution tests. `test:all` aliases `npm test`.

`test:package` creates a tarball and installs it in independent temporary
projects. It generates a unique report prefix by default. A manually specified
prefix must begin with `webpack-` or `phase-e-` and be unused.
`package:dry-run` inspects the package and `package:pack` creates a local
tarball. Both package from the repository root. After a build, the standard
`npm pack` and `npm publish` commands also work there without a compiler in
the publishing job. [Packaging and isolated installation](migration/package-rollout.md).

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

### Comparison with Protobi

```sh
npm run test:comparison
npm run test:comparison -- --functional-only
npm run test:comparison -- --profiles 80k-slow-store --repeats 1
```

The comparison extracts the pinned `@protobi/exceljs@4.4.0-protobi.10` archive
after checking its SHA-256. It reuses the cached archive under `.baseline/`
or downloads that exact npm release. Both libraries resolve the same installed
dependencies. The command requires `tar` on PATH and never changes dependencies.
Functional checks compare document, CSV, legacy streaming and async streaming
outputs, cross-read the workbooks, inspect ZIP/XML and exercise stream failures.
Expected fixes and inherited defects are reported separately from regressions.

The default performance profiles write 10,000 rows to a fast and a delayed
destination, with three repetitions for Protobi, current legacy and current
async writers. Each run uses a fresh process without the TypeScript compiler.
Modes rotate between repetitions. `--profiles` also accepts `80k-slow-store`;
`--repeats` controls repetitions. Keep other suites and benchmarks stopped
during measurements. Results include raw observations, ranges and medians;
timing differences do not change the functional exit status.

Every invocation creates a new `.baseline/comparison-*` evidence directory.
Use `--report-dir .baseline/my-new-comparison` to choose its location. Existing
evidence is never overwritten. `summary.json` links individual results and logs.
Unexpected output differences and regressions produce a failing exit code.
This command does not rerun `npm test`; run the full suite separately.
Producer checks and both reader results are recorded separately. The current
reader must pass every valid payload. An unchanged defect in the historical
reader remains visible without being mistaken for a defect in the current
reader. Any current shared failure or regression fails the command.
Use `--previous-module .baseline/my-frozen-package` with
`--modes protobi,previous-legacy,current-legacy,previous-async,current-async`
to compare a preserved package with the optimized runtime in the same session.
The preserved package must contain its `package.json` and complete `dist/`
tree and resolve the same dependencies. Its hashes are recorded in the report.
Streaming ZIP output now defaults to 64 KiB zlib output blocks; explicit
`zip.zlib.chunkSize` values and compression levels remain honored. Reports
record effective ZIP options and destination write counts.
See the [initial comparison](comparison-protobi-2026-11-18.md) and
[corrections and optimization](comparison-protobi-fixes-2026-11-18.md) for
executed results, memory measurements and limitations.

## Conventions

Keep regression fixtures close to the affected tests. For an XLSX
serialization fix, write and read a real workbook and inspect its OOXML parts.
Use an independent reader where the behavior depends on Excel interoperability.
Preserve the synchronous writer's contract when extending the async writer.
Keep the MIT license and source attributions with the package.

[TypeScript migration](typescript-migration.md),
[Webpack build](webpack-build.md), [async adoption](migration/async-writer.md),
and [rollback](migration/rollback.md).
