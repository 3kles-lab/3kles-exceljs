/** Local staged archives and isolated consumers only. Never publishes or builds. */
import assert = require('assert');
import crypto = require('crypto');
import fs = require('fs');
import os = require('os');
import path = require('path');
import childProcess = require('child_process');
import ts = require('typescript');
import {verifyBuild} from './build-state';
import {repositoryRoot} from './repository-root';

interface CommandResult {
  stage: string;
  command: string[];
  cwd: string;
  exitCode: number | null;
  signal: string | null;
  durationMs: number;
  log: string;
  stdout: string;
  stderr: string;
}

const root = repositoryRoot();
const sha256 = (filename: string): string => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
const jsonFile = (filename: string): any => JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, ''));
const relative = (filename: string): string => path.relative(root, filename).replace(/\\/g, '/');
const historicalIdentity = {name: '@protobi/exceljs', version: '4.4.0-protobi.10'};
const historicalSha256 = '5b45f5f9f5efd718b33e494ec05d197493dd065343bafa2f36f645ec235a533b';

function npmCli(): string {
  const candidates = [process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')];
  try { candidates.push(path.join(path.dirname(require.resolve('npm/package.json')), 'bin/npm-cli.js')); } catch (_) { /* Optional local CLI. */ }
  const found = candidates.find(filename => filename && fs.existsSync(filename));
  if (!found) throw new Error('Cannot locate npm-cli.js; invoke from an npm script or set npm_execpath');
  return found;
}

function sourceMapInventory(packageRoot: string, files: string[]): any {
  let embedded = 0;
  let resolved = 0;
  const unresolved: any[] = [];
  const mapNames = files.filter(filename => filename.endsWith('.js.map'));
  for (const filename of mapNames) {
    const map = jsonFile(path.join(packageRoot, filename));
    assert.strictEqual(map.version, 3, filename);
    assert(Array.isArray(map.sources), filename);
    map.sources.forEach((source: string, index: number) => {
      if (map.sourcesContent && typeof map.sourcesContent[index] === 'string') { embedded++; return; }
      const decoded = decodeURIComponent(source);
      const target = path.resolve(path.dirname(path.join(packageRoot, filename)), map.sourceRoot || '', decoded);
      const localPath = path.relative(packageRoot, target);
      const insidePackage = !path.isAbsolute(localPath) && localPath !== '..' && !localPath.startsWith('..' + path.sep);
      if (insidePackage && fs.existsSync(target) && fs.statSync(target).isFile()) resolved++;
      else unresolved.push({map: filename, source, target});
    });
  }
  assert.deepStrictEqual(unresolved, [], 'Every shipped map must embed or resolve its sources');
  const missingMaps: any[] = [];
  for (const filename of files.filter(item => item.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(packageRoot, filename), 'utf8');
    const references = [...text.matchAll(/\/\/[#@]\s*sourceMappingURL=([^\s]+)/g)];
    if (!references.length) continue;
    const reference = references[references.length - 1][1];
    if (!reference.startsWith('data:') && !fs.existsSync(path.resolve(path.dirname(path.join(packageRoot, filename)), reference))) {
      missingMaps.push({file: filename, reference});
    }
  }
  assert.deepStrictEqual(missingMaps, [], 'Every emitted sourceMappingURL must exist');
  return {maps: mapNames.length, embeddedSources: embedded, resolvedSources: resolved, unresolved, missingMaps};
}

async function main(args: string[]): Promise<void> {
  const index = args.indexOf('--prefix');
  const prefix = index < 0 ? `webpack-packaging-${new Date().toISOString().replace(/\D/g, '')}-${crypto.randomBytes(6).toString('hex')}` : args[index + 1];
  assert(typeof prefix === 'string', 'The --prefix option requires a value');
  assert(/^(?:phase-e|webpack)-[A-Za-z0-9_-]+$/.test(prefix), 'Use a new phase-e-* or webpack-* report prefix');
  const reportDirectory = path.join(root, 'docs/reports');
  const reportPath = path.join(reportDirectory, `${prefix}.json`);
  const artifactDirectory = path.join(root, '.baseline',
    prefix.startsWith('webpack-') || prefix.startsWith('phase-e-webpack-') ? 'webpack-packaging' : 'phase-e-packaging', prefix);
  const previousLogs = fs.existsSync(reportDirectory) && fs.readdirSync(reportDirectory).some(filename => filename.startsWith(`${prefix}-`));
  assert(!fs.existsSync(reportPath) && !fs.existsSync(artifactDirectory) && !previousLogs, 'Preserve evidence: choose a new prefix');
  fs.mkdirSync(reportDirectory, {recursive: true});
  fs.mkdirSync(artifactDirectory, {recursive: true});
  const verifiedBuildOutputs = verifyBuild(root);
  const ownerManifest = jsonFile(path.join(root, 'package.json'));
  const stage = path.resolve(root, 'dist/package');
  assert(fs.existsSync(path.join(stage, 'package.json')), 'Build and stage the package first: npm run build && npm run package:stage');
  assert(!fs.lstatSync(stage).isSymbolicLink(), 'Package staging must be a real directory owned by this build');
  assert(fs.realpathSync(stage).startsWith(fs.realpathSync(root) + path.sep), 'Package staging must remain inside the workspace');
  const manifest = jsonFile(path.join(stage, 'package.json'));
  for (const field of ['name', 'version', 'description', 'type', 'license', 'author',
    'repository', 'homepage', 'bugs', 'keywords', 'funding', 'dependencies', 'engines',
    'main', 'types', 'browser', 'files']) {
    assert.deepStrictEqual(manifest[field], ownerManifest[field], `Staged package changed ${field}`);
  }
  for (const field of ['scripts', 'devDependencies', 'husky', 'lint-staged']) {
    assert.strictEqual(manifest[field], undefined, `Development-only ${field} must not be shipped or trigger a staged lifecycle`);
  }
  const before = ['package.json', 'package-lock.json', '.npmrc', 'LICENSE', 'index.d.ts']
    .filter(filename => fs.existsSync(path.join(root, filename)))
    .map(filename => ({filename, hash: sha256(path.join(root, filename))}));
  const report: any = {phase: 'E', started: new Date().toISOString(), status: 'running',
    packageName: manifest.name, packageVersion: manifest.version, node: process.version,
    npmCli: npmCli(), artifacts: relative(artifactDirectory), commands: [], consumers: [],
    staging: {directory: relative(stage), manifestSha256: sha256(path.join(stage, 'package.json')),
      developmentLifecycleRemoved: true, owningIdentityAndRuntimeMetadataPreserved: true,
      verifiedBuildOutputs},
    publishes: false, registryChanged: false, productionConsumersChanged: false};
  assert(process.allowedNodeEnvironmentFlags.has('--no-global-search-paths'), 'Qualification needs Node with global search isolation');
  report.consumerIsolation = {nodePath: '', nodeOptions: '', nodeFlags: ['--no-global-search-paths'], productionInstallScripts: false};
  report.qualificationSources = ['tools/qualify-package.ts', 'test/packaging/runtime.ts',
    'test/packaging/typescript-consumer.ts', 'test/packaging/rollback-consumer.ts']
    .map(filename => ({filename, sha256: sha256(path.join(root, filename))}));
  const persist = () => fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  persist();

  async function run(stage: string, executable: string, commandArgs: string[], cwd: string,
    extraEnvironment: {[key: string]: string} = {}): Promise<CommandResult> {
    report.currentStage = stage;
    persist();
    process.stdout.write(`${stage}: starting\n`);
    const started = Date.now();
    const logPath = path.join(reportDirectory, `${prefix}-${stage}.log`);
    assert(!fs.existsSync(logPath), `Preserve ${logPath}`);
    fs.writeFileSync(logPath, JSON.stringify({command: [executable, ...commandArgs], cwd}) + '\n');
    const result = await new Promise<CommandResult>((resolve, reject) => {
      const child = childProcess.spawn(executable, commandArgs, {cwd,
        env: {...process.env, NODE_PATH: '', NODE_OPTIONS: '', ...extraEnvironment}, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      const timeout = setTimeout(() => { timedOut = true; child.kill(); }, 300000);
      child.stdout.on('data', chunk => { const text = chunk.toString(); stdout += text; fs.appendFileSync(logPath, text); });
      child.stderr.on('data', chunk => { const text = chunk.toString(); stderr += text; fs.appendFileSync(logPath, text); });
      child.once('error', error => { clearTimeout(timeout); reject(error); });
      child.once('close', (exitCode, signal) => {
        clearTimeout(timeout);
        const value = {stage, command: [executable, ...commandArgs], cwd, exitCode,
          signal, durationMs: Date.now() - started, log: relative(logPath), stdout, stderr};
        if (timedOut) fs.appendFileSync(logPath, '\nQualification timeout after 300000 ms.\n');
        resolve(value);
      });
    });
    report.commands.push({...result, stdout: undefined, stderr: undefined});
    persist();
    process.stdout.write(`${stage}: exit=${result.exitCode}, ${result.durationMs}ms\n`);
    if (result.exitCode !== 0) throw new Error(`${stage} failed; inspect ${relative(logPath)}`);
    return result;
  }
  const npm = (stage: string, commandArgs: string[], cwd: string) => run(stage,
    process.execPath, [report.npmCli, ...commandArgs], cwd);

  function compileFixture(filename: string, consumer: string): string {
    const source = fs.readFileSync(path.join(root, 'test/packaging', filename), 'utf8');
    const output = ts.transpileModule(source, {compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2015, newLine: ts.NewLineKind.LineFeed,
    }, fileName: filename});
    const destination = path.join(consumer, filename.replace(/\.ts$/, '.js'));
    fs.writeFileSync(destination, output.outputText);
    return destination;
  }

  async function consumer(tarball: string, label: string, historical: boolean, dependencyName: string): Promise<any> {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), '3kles-exceljs-package-'));
    const expectedIdentity = historical ? historicalIdentity : {name: manifest.name, version: manifest.version};
    const result: any = {label, directory, historical, dependencyName, expectedIdentity, preserved: true};
    report.consumers.push(result);
    persist();
    fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({name: `exceljs-${label}-consumer`,
      version: '0.0.0', private: true, dependencies: {[dependencyName]: `file:${tarball.replace(/\\/g, '/')}`}}, null, 2) + '\n');
    await npm(`${label}-install-production`, ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], directory);
    const packageRoot = path.join(directory, 'node_modules', ...dependencyName.split('/'));
    assert(fs.realpathSync(packageRoot).startsWith(fs.realpathSync(directory) + path.sep), 'Package must be physically isolated');
    assert(!fs.lstatSync(packageRoot).isSymbolicLink(), 'The installed package must not link to the workspace');
    for (const compiler of ['typescript', 'ts-node']) {
      assert(!fs.existsSync(path.join(directory, 'node_modules', compiler)), 'Production install must not need the compiler');
    }
    const installedManifest = jsonFile(path.join(packageRoot, 'package.json'));
    assert.strictEqual(installedManifest.name, expectedIdentity.name, 'Installed package name differs from the selected archive');
    assert.strictEqual(installedManifest.version, expectedIdentity.version, 'Installed package version differs from the selected archive');
    result.packageRoot = packageRoot;
    result.installedIdentity = {name: installedManifest.name, version: installedManifest.version};
    result.packageJsonSha256 = sha256(path.join(packageRoot, 'package.json'));
    result.lockfile = path.join(directory, 'package-lock.json');
    const lock = jsonFile(result.lockfile);
    const dependencyLock = lock.packages[`node_modules/${dependencyName}`];
    assert(dependencyLock, `Missing lockfile entry for ${dependencyName}`);
    assert.strictEqual(dependencyLock.version, expectedIdentity.version);
    if (!historical) assert.strictEqual(dependencyLock.integrity, report.pack.integrity, 'Lockfile must refer to the packed candidate bytes');
    result.lockedDependency = {dependencyName, name: dependencyLock.name, version: dependencyLock.version,
      resolved: dependencyLock.resolved, integrity: dependencyLock.integrity};
    const productionLock = path.join(artifactDirectory, `${label}-production-package-lock.json`);
    fs.copyFileSync(result.lockfile, productionLock);
    result.productionLockfile = {path: relative(productionLock), sha256: sha256(productionLock)};
    const identityScript = `
      const assert = require('assert');
      const fs = require('fs');
      const path = require('path');
      const [dependencyName, expectedRoot, expectedName, expectedVersion, asynchronous] = process.argv.slice(1);
      const metadataFile = require.resolve(dependencyName + '/package.json');
      const metadata = require(metadataFile);
      assert.strictEqual(metadata.name, expectedName);
      assert.strictEqual(metadata.version, expectedVersion);
      const packageRoot = fs.realpathSync(path.dirname(metadataFile));
      assert.strictEqual(packageRoot, fs.realpathSync(expectedRoot));
      const entry = fs.realpathSync(require.resolve(dependencyName));
      assert(entry.startsWith(packageRoot + path.sep), 'CommonJS must resolve inside the selected physical installation');
      const Excel = require(dependencyName);
      assert.strictEqual(typeof Excel.stream.xlsx.AsyncWorkbookWriter === 'function', asynchronous === 'true');
      process.stdout.write(JSON.stringify({dependencyName, packageName: metadata.name, packageVersion: metadata.version,
        packageRoot, entry, asyncExport: typeof Excel.stream.xlsx.AsyncWorkbookWriter === 'function'}));
    `;
    const identity = await run(`${label}-installed-identity`, process.execPath,
      ['--no-global-search-paths', '-e', identityScript, dependencyName, packageRoot,
        expectedIdentity.name, expectedIdentity.version, String(!historical)], directory);
    result.resolution = JSON.parse(identity.stdout);
    const runtimeFile = compileFixture('runtime.ts', directory);
    const runtime = await run(`${label}-commonjs-runtime`, process.execPath,
      ['--no-global-search-paths', runtimeFile, ...(historical ? ['--historical'] : [])], directory, {EXCELJS_PACKAGE: dependencyName});
    result.runtime = JSON.parse(runtime.stdout.trim());
    assert.strictEqual(result.runtime.packageName, dependencyName);
    assert.strictEqual(fs.realpathSync(result.runtime.installedRoot), fs.realpathSync(packageRoot));
    const dependencies = await npm(`${label}-dependencies`, ['ls', '--all', '--omit=dev', '--json'], directory);
    const treePath = path.join(reportDirectory, `${prefix}-${label}-dependencies.json`);
    fs.writeFileSync(treePath, dependencies.stdout);
    result.dependencies = relative(treePath);
    if (!historical) {
      result.sourceMaps = sourceMapInventory(packageRoot, report.dryRun.files.map((file: any) => file.path));
      result.assets = report.inventory.assets.map((filename: string) => {
        const hashes = ['src', 'lib', 'dist', 'dist/es5'].map(folder => sha256(path.join(packageRoot, folder, filename)));
        assert(hashes.every(value => value === hashes[0]), `Asset bytes changed across compatibility paths: ${filename}`);
        return {filename, sha256: hashes[0], layouts: ['src', 'lib', 'dist', 'dist/es5'], copiesIdentical: true};
      });
    }
    const compilerVersion = jsonFile(path.join(root, 'node_modules/typescript/package.json')).version;
    const nodeTypesVersion = jsonFile(path.join(root, 'node_modules/@types/node/package.json')).version;
    await npm(`${label}-install-typescript`, ['install', '--save-dev', '--save-exact', '--ignore-scripts', '--no-audit', '--no-fund',
      `typescript@${compilerVersion}`, `@types/node@${nodeTypesVersion}`], directory);
    const fixture = historical ? 'rollback-consumer.ts' : 'typescript-consumer.ts';
    const fixtureSource = fs.readFileSync(path.join(root, 'test/packaging', fixture), 'utf8');
    const source = fixtureSource.replace(/(['"])\.\.\/\.\.\/index\.d\1/, JSON.stringify(dependencyName));
    assert.notStrictEqual(source, fixtureSource, `Missing public declaration import in ${fixture}`);
    const typedPath = path.join(directory, 'consumer.ts');
    fs.writeFileSync(typedPath, source);
    fs.writeFileSync(path.join(directory, 'tsconfig.json'), JSON.stringify({compilerOptions: {
      target: 'ES2015', module: 'CommonJS', lib: ['ES2018'], types: ['node'], strict: true,
      skipLibCheck: false, noEmitOnError: true, outDir: 'compiled',
    }, files: ['consumer.ts']}, null, 2));
    const compiled = await run(`${label}-typescript-compile`, process.execPath,
      [path.join(directory, 'node_modules/typescript/bin/tsc'), '--project', 'tsconfig.json', '--listFiles'], directory);
    const declarationPath = path.resolve(packageRoot, installedManifest.types || installedManifest.typings || 'index.d.ts');
    assert(compiled.stdout.split(/\r?\n/).some(filename => filename.replace(/\\/g, '/') === declarationPath.replace(/\\/g, '/')),
      'TypeScript must compile against the selected installed declarations');
    const typed = await run(`${label}-typescript-runtime`, process.execPath,
      ['--no-global-search-paths', path.join(directory, 'compiled/consumer.js')], directory, {EXCELJS_PACKAGE: dependencyName});
    result.typescript = {...JSON.parse(typed.stdout.trim()), dependencyName, declarationPath, compilerVersion, nodeTypesVersion};
    result.typescript.lockfileSha256 = sha256(result.lockfile);
    persist();
    return result;
  }

  try {
    const dryRun = await npm('dry-run', ['pack', '--dry-run', '--json', '--foreground-scripts=false'], stage);
    report.dryRun = JSON.parse(dryRun.stdout)[0];
    assert.strictEqual(report.dryRun.name, manifest.name);
    assert.strictEqual(report.dryRun.version, manifest.version);
    fs.writeFileSync(path.join(artifactDirectory, 'dry-run.json'), dryRun.stdout);
    const files: string[] = report.dryRun.files.map((file: any) => file.path);
    const required = ['package.json', 'LICENSE', 'NOTICE.md', 'index.d.ts', 'excel.js', 'dist/index.js', 'dist/index.js.map',
      'src/index.ts', 'lib/exceljs.nodejs.js', 'lib/doc/workbook.js', 'lib/stream/xlsx/workbook-writer.js',
      'lib/stream/xlsx/async-workbook-writer.js', 'dist/es5/index.js', manifest.types.replace(/^\.\//, ''),
      manifest.browser.replace(/^\.\//, '')];
    for (const filename of required) assert(files.includes(filename), `Missing package file: ${filename}`);
    const forbidden = files.filter(filename => /^(?:\.baseline|\.git|\.github|\.claude|\.grunt|node_modules|spec|test|tools|benchmarks|build|\.build|dist\/package|docs\/reports|docs\/reference)(?:\/|$)/.test(filename) ||
      /^(?:CLAUDE\.md|CONTRIBUTING\.md|FORK\.md|MODEL\.md|TODO\.txt|UPGRADE-4\.0\.md|README_zh\.md|gruntfile\.|webpack\.config\.)/.test(filename) || filename.endsWith('.tgz'));
    assert.deepStrictEqual(forbidden, [], 'Development/evidence paths must not leak into the package');
    assert(!files.some(filename => /^lib\/.*\.ts$/.test(filename)), 'lib contains generated compatibility facades, not authored TypeScript');
    const assets = ['doc/data/theme1.json', 'xlsx/.rels', 'xlsx/calcChain.xml', 'xlsx/core.xml',
      'xlsx/styles.xml', 'xlsx/workbook.xml', 'xlsx/xml/theme1.xml'];
    for (const filename of assets) for (const directory of ['src', 'lib', 'dist', 'dist/es5']) {
      assert(files.includes(`${directory}/${filename}`), `Missing preserved asset: ${directory}/${filename}`);
    }
    const stagedHashes = Object.fromEntries(files.map(filename => [filename, sha256(path.join(stage, filename))]));
    report.inventory = {required, excludedDevelopmentPaths: true, assets, assetLayouts: ['src', 'lib', 'dist', 'dist/es5'],
      sourceMapsValidatedAfterInstall: true, stagedFiles: files.length};
    const packed = await npm('pack', ['pack', '--json', '--foreground-scripts=false', '--pack-destination', artifactDirectory], stage);
    report.pack = JSON.parse(packed.stdout)[0];
    assert.strictEqual(report.pack.name, manifest.name);
    assert.strictEqual(report.pack.version, manifest.version);
    const packedFiles = report.pack.files.map((file: any) => file.path).sort();
    assert.deepStrictEqual(packedFiles, [...files].sort(), 'Dry run and real tarball inventories must agree');
    const tarball = path.join(artifactDirectory, report.pack.filename);
    report.tarball = {path: relative(tarball), sha256: sha256(tarball), integrity: report.pack.integrity,
      bytes: fs.statSync(tarball).size};
    persist();
    const installedCandidate = await consumer(tarball, 'candidate', false, manifest.name);
    const different = files.filter(filename => sha256(path.join(stage, filename)) !== stagedHashes[filename] ||
      sha256(path.join(installedCandidate.packageRoot, filename)) !== stagedHashes[filename]);
    assert.deepStrictEqual(different, [], 'Every installed archive file must match the immutable staging directory');
    report.staging.installedFilesCompared = files.length;
    report.staging.installedFilesMatch = true;
    const historicalFilename = `protobi-exceljs-${historicalIdentity.version}.tgz`;
    let historicalTarball = path.join(root, '.baseline', historicalFilename);
    const cached = fs.existsSync(historicalTarball);
    if (!cached) {
      historicalTarball = path.join(artifactDirectory, historicalFilename);
      const fetched = await npm('rollback-fetch', ['pack', `${historicalIdentity.name}@${historicalIdentity.version}`,
        '--ignore-scripts', '--json', '--pack-destination', artifactDirectory], artifactDirectory);
      const metadata = JSON.parse(fetched.stdout)[0];
      assert.strictEqual(metadata.filename, historicalFilename);
    }
    const historicalDigest = sha256(historicalTarball);
    assert.strictEqual(historicalDigest, historicalSha256, 'Historical rollback archive differs from the qualified baseline');
    report.rollbackTarball = {path: relative(historicalTarball), sha256: historicalDigest, cached};
    await consumer(historicalTarball, 'rollback', true, historicalIdentity.name);
    const installedAlias = await consumer(tarball, 'legacy-alias', false, historicalIdentity.name);
    const aliasDifferent = files.filter(filename => sha256(path.join(installedAlias.packageRoot, filename)) !== stagedHashes[filename]);
    assert.deepStrictEqual(aliasDifferent, [], 'The legacy dependency name must install the unchanged candidate archive');
    report.legacyAlias = {dependencyName: historicalIdentity.name, installedIdentity: installedAlias.installedIdentity,
      installedFilesCompared: files.length, installedFilesMatch: true, localFileAliasOnly: true};
    if (args.includes('--browser')) {
      const installed = report.consumers[0].packageRoot;
      const puppeteer: any = require('puppeteer');
      const browser = await puppeteer.launch({headless: true, args: ['--allow-file-access-from-files']});
      try {
        const cases: any[] = [];
        for (const filename of [manifest.browser.replace(/^\.\//, ''), 'dist/exceljs.bare.js']) {
          // A new page has a fresh global realm: the full bundle cannot mask a broken bare entry.
          const page = await browser.newPage();
          const errors: string[] = [];
          page.on('pageerror', (error: Error) => errors.push(error.message));
          try {
            await page.addScriptTag({path: path.join(installed, filename)});
            // No async callback here: target ES2015 would capture Node's __awaiter helper.
            const browserResult = await page.evaluate(() => {
              const Excel: any = (window as any).ExcelJS;
              const book = new Excel.Workbook();
              const sheet = book.addWorksheet('Package');
              sheet.addRow([0, false, 'installed browser bundle']).height = 24;
              sheet.getRow(3).font = {bold: true};
              return book.xlsx.writeBuffer().then((data: any) => {
                const read = new Excel.Workbook();
                return read.xlsx.load(data).then(() => {
                  const restored = read.getWorksheet('Package');
                  if (restored.getCell('A1').value !== 0 || restored.getCell('B1').value !== false ||
                    restored.getCell('C1').value !== 'installed browser bundle' ||
                    restored.getRow(1).height !== 24 || !restored.getRow(3).font.bold) {
                    throw new Error('Browser readback failed');
                  }
                  if (Excel.stream) throw new Error('Node streaming API unexpectedly exposed in the browser entry');
                  return {passed: true, documentWorkbook: true, blankStyle: true, height: 24,
                    asyncStreamingExposed: false};
                });
              });
            });
            assert.deepStrictEqual(errors, [], filename);
            cases.push({...browserResult, source: path.join(installed, filename), errors});
          } finally { await page.close(); }
        }
        report.browser = {executed: true, passed: true, version: await browser.version(), cases};
      } finally { await browser.close(); }
    } else report.browser = {executed: false, reason: 'Pass --browser to use the existing development browser driver'};
    for (const entry of before) assert.strictEqual(sha256(path.join(root, entry.filename)), entry.hash,
      `Qualification mutated the owning repository file ${entry.filename}`);
    report.repositoryFilesPreserved = before;
    report.status = 'passed';
    report.finished = new Date().toISOString();
    delete report.currentStage;
    persist();
    process.stdout.write(JSON.stringify({status: report.status, report: relative(reportPath), tarball: report.tarball,
      consumers: report.consumers.map((item: any) => item.directory)}) + '\n');
  } catch (error) {
    report.status = 'failed';
    report.error = {message: error.message, stack: error.stack};
    report.finished = new Date().toISOString();
    persist();
    throw error;
  }
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  process.stderr.write(String(error.stack || error) + '\n');
  process.exitCode = 1;
});

export = {sourceMapInventory};
