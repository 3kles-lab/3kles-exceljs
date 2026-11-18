import {repositoryRoot} from '../repository-root';
'use strict';

// Phase A only: compare published bytes with Git blobs, never checkout files.
// npm pack @protobi/exceljs@4.4.0-protobi.10 --pack-destination .baseline --json
// npm view @protobi/exceljs@4.4.0-protobi.10 --json > .baseline/npm-metadata.json
// node build/tools/qualification/audit-package.js
import fs = require('fs');
import path = require('path');
import zlib = require('zlib');
import crypto = require('crypto');
const {execFileSync} = require('child_process');

const root = repositoryRoot(__dirname);
const reference = '46db092b8a08a498c008f98f69404bb97c9985c2';
const archivePath = path.join(root, '.baseline', 'protobi-exceljs-4.4.0-protobi.10.tgz');
const reportPath = path.resolve(root, process.argv[2] || 'docs/reports/package-provenance.json');

function jsonFile(filename?: any) {
  return JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, ''));
}

function hash(data?: any, algorithm?: any, encoding: any = 'hex') {
  return crypto.createHash(algorithm).update(data).digest(encoding);
}

function git(args?: any, input?: any) {
  return execFileSync('git', args, {cwd: root, input, maxBuffer: 128 * 1024 * 1024});
}

function tarFiles(compressed?: any) {
  const tar = zlib.gunzipSync(compressed);
  const files = new Map<string, Buffer>();
  const field = (offset, length) => tar.subarray(offset, offset + length).toString('utf8').replace(/\0.*$/, '');
  for (let offset = 0; offset + 512 <= tar.length;) {
    const name = field(offset, 100);
    if (!name) break;
    const prefix = field(offset + 345, 155);
    const fullName = prefix ? `${prefix}/${name}` : name;
    const size = parseInt(field(offset + 124, 12).trim(), 8) || 0;
    const type = field(offset + 156, 1);
    if (offset + 512 + size > tar.length) throw new Error(`Truncated tar entry ${fullName}`);
    if (type === '' || type === '0') {
      if (!fullName.startsWith('package/')) throw new Error(`Unexpected package path ${fullName}`);
      files.set(fullName.slice(8), tar.subarray(offset + 512, offset + 512 + size));
    } else if (type !== '5') {
      // Do not silently skip PAX/longname/symlink formats on a different tarball.
      throw new Error(`Unsupported tar entry type ${type}: ${fullName}`);
    }
    offset += 512 + (Math.ceil(size / 512) * 512);
  }
  return files;
}

function dependencySnapshot(name?: any, from: any = root) {
  const filename = require.resolve(`${name}/package.json`, {paths: [from]});
  const model = jsonFile(filename);
  return {
    name: model.name,
    version: model.version,
    license: model.license,
    engines: model.engines || null,
    packagePath: path.relative(root, filename).replace(/\\/g, '/'),
  };
}

const metadata = jsonFile(path.join(root, '.baseline', 'npm-metadata.json'));
const pack = jsonFile(path.join(root, '.baseline', 'npm-pack.json'))[0];
const archive = fs.readFileSync(archivePath);
const published = tarFiles(archive);
const tree = git(['ls-tree', '-rz', reference]).toString('utf8').split('\0').filter(Boolean);
const tracked = new Map<string, string>(tree.map(record => {
  const [details, filename] = record.split('\t');
  return [filename, details.split(' ')[2]] as [string, string];
}));
const commonPaths = [...published.keys()].filter(filename => tracked.has(filename)).sort();
const batch = git(['cat-file', '--batch'], `${commonPaths.map(filename => tracked.get(filename)).join('\n')}\n`);
let cursor = 0;
const identical = [];
const different = [];
for (const filename of commonPaths) {
  const lineEnd = batch.indexOf(10, cursor);
  const header = batch.subarray(cursor, lineEnd).toString('utf8').split(' ');
  if (header[1] !== 'blob') throw new Error(`Unexpected Git object for ${filename}`);
  const size = Number(header[2]);
  const blob = batch.subarray(lineEnd + 1, lineEnd + 1 + size);
  const data = published.get(filename);
  if (blob.equals(data)) identical.push(filename);
  else different.push({path: filename, gitBytes: size, npmBytes: data.length, gitSha256: hash(blob, 'sha256'), npmSha256: hash(data, 'sha256')});
  cursor = lineEnd + 1 + size + 1;
}
const npmOnly = [...published.keys()].filter(filename => !tracked.has(filename)).sort();
const gitOnly = [...tracked.keys()].filter(filename => !published.has(filename)).sort();
const pkg = JSON.parse(published.get('package.json').toString('utf8'));
const runtimeDependencies = Object.keys(pkg.dependencies).map(name => dependencySnapshot(name));
const nested = ['archiver', 'archiver-utils', 'zip-stream'].map(name => {
  const packagePath = require.resolve(`${name}/package.json`, {paths: [root]});
  return {consumer: name, dependency: dependencySnapshot('readable-stream', path.dirname(packagePath))};
});
const integrity: any = {
  sha1: hash(archive, 'sha1'),
  sha512: `sha512-${hash(archive, 'sha512', 'base64')}`,
};
integrity.matchesRegistry = integrity.sha1 === metadata.dist.shasum && integrity.sha512 === metadata.dist.integrity;
integrity.matchesPack = integrity.sha1 === pack.shasum && integrity.sha512 === pack.integrity;
const report: any = {
  phase: 'A',
  generatedAt: new Date().toISOString(),
  reference: {repository: metadata.repository.url, gitHead: metadata.gitHead, expected: reference, matches: metadata.gitHead === reference, localHead: git(['rev-parse', 'HEAD']).toString('utf8').trim()},
  package: {
    name: pkg.name,
    version: pkg.version,
    license: pkg.license,
    engines: pkg.engines,
    main: pkg.main,
    browser: pkg.browser,
    types: pkg.types,
    sourceArchive: metadata.dist.tarball,
    publishedFiles: published.size,
    publishedBytes: [...published.values()].reduce((sum, data) => sum + data.length, 0),
    tarballBytes: archive.length,
    integrity,
  },
  comparison: {
    method: 'npm tar entry bytes versus git cat-file blob bytes (no working-tree CRLF conversion)',
    commonCount: commonPaths.length,
    identicalCount: identical.length,
    different,
    npmOnly,
    gitOnly,
    allLibFilesIdentical: different.every(entry => !entry.path.startsWith('lib/')) && gitOnly.every(filename => !filename.startsWith('lib/')) && npmOnly.every(filename => !filename.startsWith('lib/')),
    generatedArtifacts: 'dist/* is present in npm, absent from Git; no fresh-build byte equivalence claimed',
  },
  environment: {versions: process.versions, platform: process.platform, arch: process.arch},
  runtimeDependencies,
  nestedReadableStreams: nested,
  tooling: ['mocha', 'webpack', 'ts-loader', 'typescript'].map(name => dependencySnapshot(name)),
  compatibilityFindings: [
    'package engines.node >=8.3.0 contradicts archiver@7.0.1 and archiver-utils@5.0.2 engines >=14; installed readable-stream@4.7.0 used by archiver excludes Node 14 <14.17.',
    'Inherited CI declares Node 10/12/14/16/17/18/19/20 on Windows/macOS/Linux; these declarations are not evidence those combinations currently pass.',
    'Browser entry dist/exceljs.min.js is distributed; browser build support remains to be qualified.',
    'No dependency added, upgraded or license changed by this audit.',
  ],
};
fs.mkdirSync(path.dirname(reportPath), {recursive: true});
fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({
  report: path.relative(root, reportPath),
  integrity,
  referenceMatches: report.reference.matches,
  common: commonPaths.length,
  identical: identical.length,
  different,
  npmOnly: npmOnly.length,
  gitOnly: gitOnly.length,
  libCompleteAndIdentical: report.comparison.allLibFilesIdentical,
}, null, 2)}\n`);
if (!integrity.matchesRegistry || !integrity.matchesPack || !report.reference.matches ||
    different.length || !report.comparison.allLibFilesIdentical) process.exitCode = 1;
