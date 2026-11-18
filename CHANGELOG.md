## [1.0.1](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/compare/v1.0.0...v1.0.1) (2026-11-18)


### Bug Fixes

* preserve streaming Excel data and sparse row performance ([4ad1ffa](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/commit/4ad1ffab87199cbb65a70120c285c1a43f7c1324))

# 1.0.0 (2026-11-18)


### Bug Fixes

* ci ([7037190](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/commit/7037190ef8b826179c11130ffbba54000a4dc0bb))
* improve writer and reader ([47a8aae](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/commit/47a8aae1ec60cc86078f98f6285726b20a6b35cf))
* release ([243d02d](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/commit/243d02d727567e9f025c23d36a3cf32a7a17cb74))
* releaserc ([8e1e6c6](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/commit/8e1e6c6dd33b10da0e11cff84c283a31a4f9214d))


### Features

* initial commit ([3f2909a](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/commit/3f2909a558fcf876848d517a034d4ee07be3f9f3))

## [1.0.1](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/compare/v1.0.0...v1.0.1) (2026-11-18)


### Bug Fixes

* improve writer and reader ([47a8aae](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/commit/47a8aae1ec60cc86078f98f6285726b20a6b35cf))
* releaserc ([8e1e6c6](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/commit/8e1e6c6dd33b10da0e11cff84c283a31a4f9214d))

# 1.0.0 (2026-11-18)


### Bug Fixes

* ci ([7037190](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/commit/7037190ef8b826179c11130ffbba54000a4dc0bb))
* release ([243d02d](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/commit/243d02d727567e9f025c23d36a3cf32a7a17cb74))


### Features

* initial commit ([3f2909a](http://gitlab.3kles.local/3kles/lib/corejs/3kles-exceljs/commit/3f2909a558fcf876848d517a034d4ee07be3f9f3))

# Changelog

## Unreleased

### Added

- Webpack/ts-loader builds, direct TypeScript test execution and root npm
  packaging with generated lib/excel.js compatibility entries. Runtime CommonJS modules remain external
  to each other so native constructor identity and historical imports survive.

- Source organization under src with domain barrels and adjacent interfaces,
  a default dist build, and generated lib compatibility entries. CommonJS
  exports, constructor identity and historical JavaScript import paths remain.
- Local tarball qualification with isolated production and strict ES2015
  TypeScript consumers, installed browser bundles and a tested historical rollback.

- TypeScript sources for the library, tests and tooling, compiled to ES2015
  CommonJS at the existing runtime paths. Generated-output verification keeps
  the shipped JavaScript aligned with its TypeScript sources; legacy public
  declarations remain in index.d.ts. Internal typing remains progressive.

- Additive Node.js `ExcelJS.stream.xlsx.AsyncWorkbookWriter`, with awaited row
  and worksheet commits, explicit cancellation, sequential ZIP entry production
  and a dedicated transport that propagates downstream pressure.
- Streaming-specific TypeScript declarations and public examples, including
  typed cell/column references. Legacy row and worksheet commit signatures
  remain synchronous.
- Contract, lifecycle, style fidelity, CommonJS/TypeScript and qualification
  diagnostics using real XLSX files, ZIP CRC checks and readback.

### Fixed

- Publish directly from the repository root, as in 3kles-corebe. The build
  prepares all distribution files before publication, and the CI exports
  compatibility entries without requiring ts-node in publish jobs.

- Preserve imported table data, totals, header settings and editable ranges
  without overwriting worksheet cells during XLSX loading.
- Preserve explicit empty strings in document and streaming readers, including
  shared strings and inline text boundaries, while retaining absent-cell nulls.
- Reduce per-row Promise/generator overhead in streaming commits and default
  compressor output to bounded 64 KiB blocks to reduce destination write calls.
  Explicit ZIP options and the async transport's queue bounds remain honored.

- Group automated and manual tests under test, measurements under benchmarks,
  and focused diagnostics under tools/qualification. Keep generated output
  under dist/build, with root lib/excel.js compatibility entries, and ordinary
  development conventions in docs/development.md.

- Remove generated JavaScript/maps from source, test and tool directories.
  TypeScript defaults to noEmit for checks; benchmark workers alone compile
  into build to preserve meaningful heap-limited measurements.
- Replace inherited Babel/Grunt/Browserify tasks with Webpack, and initialize
  Jasmine explicitly without generated runners. Archive obsolete formatting
  and build configuration with its provenance.

- Explicit ES5 syntax compilation and an independent ES5 implementation graph;
  preserve JSON/XML/relationship assets and keep native/browser entry filenames
  separate so TypeScript rebuilds cannot overwrite the public bare UMD bundle.
- Declare the existing core-js and regenerator-runtime polyfills as runtime
  dependencies for the browser CommonJS entry. Their ranges and all locked
  dependency versions/resolutions remain unchanged; both licenses are MIT.

- Preserve explicit row heights in independent Excel loading by serializing
  a minimal normal sheet view when no views are supplied. Existing explicit
  views and input models are preserved; height values are not rescaled.
- Load the boot file actually supplied by the pinned Jasmine version and
  repair the historical TypeScript stream test to use the current read API.

- Preserve styles on entirely empty rows and explicitly styled Null cells in
  the document/streaming paths. Row styles do not require materialized cells,
  and `Row.hasValues` retains its existing value semantics.
- Resolve `AsyncWorkbookWriter.commit()` after the writable side of a caller's
  `Duplex` finishes so the caller can read the buffered output after commit.
  Continue observing errors when stream destruction has already started.

### Migration and qualification

- The async constructor requires an explicit native Writable or a filename
  created exclusively with `wx`; it allows one active worksheet and one public
  commit operation at a time. Output lifetime and cleanup belong to the async
  writer. These rules do not alter the legacy constructor.
- Memory guarantees exclude caller-held models, cardinality-dependent tables
  and metadata, the largest materialized XML part and destinations retaining
  the output. No universal RSS limit or performance improvement is asserted.
- Phase D independently verifies heights and styles in Excel16 build19725
  after the TypeScript migration. The original height failure and its isolated
  cause remain documented with separate before/after evidence. See docs/phase-d.md
  for executed tests, measurements and the remaining platform limitations.
- The local package identity is `@3kles/3kles-exceljs@1.0.0`. The installation
  and rollback guides cover the new import and the local alias for consumers
  that still import `@protobi/exceljs`.
