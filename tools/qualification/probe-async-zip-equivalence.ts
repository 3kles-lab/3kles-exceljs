import {repositoryRoot} from '../repository-root';
// Compare real XLSX payloads and ZIP framing with the qualified npm baseline.
// This diagnostic uses in-memory outputs only; it is not a memory benchmark.
/* eslint-disable no-await-in-loop */
import assert = require('assert');
import fs = require('fs');
import path = require('path');
import crypto = require('crypto');
const {Writable} = require('stream');
const {execFileSync} = require('child_process');
import JSZip = require('jszip');
const current: typeof import('../../index.d') = require(repositoryRoot(__dirname));

const root = repositoryRoot(__dirname);
const reportArgument = process.argv.indexOf('--report');
const reportFile = reportArgument < 0 ? 'docs/reports/phase-c-zip-equivalence.json' : process.argv[reportArgument + 1];
const explicitViews = process.argv.includes('--explicit-views');
const historicalPath = path.join(root, '.baseline/npm/package');
// Loading the exact tarball extraction is intentional, not a replacement dependency.
// eslint-disable-next-line import/no-dynamic-require
const historical = require(historicalPath);

async function workbook(ExcelJS?: any, asyncWriter?: any) {
  const chunks = [];
  const output = new Writable({write(chunk?: any, encoding?: any, callback?: any) { chunks.push(Buffer.from(chunk)); callback(); }});
  const Constructor = asyncWriter ? ExcelJS.stream.xlsx.AsyncWorkbookWriter : ExcelJS.stream.xlsx.WorkbookWriter;
  const writer = new Constructor({stream: output, useStyles: true, useSharedStrings: false,
    created: new Date('2026-11-17T00:00:00.000Z'), modified: new Date('2026-11-17T00:00:00.000Z'),
    creator: '3KLES qualification', lastModifiedBy: '3KLES qualification', zip: {zlib: {level: 0}}});
  try {
    const sheet = writer.addWorksheet('Data', explicitViews ? {views: [{state: 'normal'}]} : undefined);
    sheet.columns = Array.from({length: 12}, (_, index) => ({key: `c${index}`, width: 20}));
    for (let index = 0; index < 10; index++) {
      const row = sheet.addRow(Array.from({length: 12}, (_, col) => `${index}:${col}:`.padEnd(80, 'x')));
      row.getCell(1).font = {bold: index % 2 === 0};
      if (asyncWriter) await row.commitAsync();
      else row.commit();
    }
    if (asyncWriter) await sheet.commitAsync();
    else sheet.commit();
    await writer.commit();
    const bytes = Buffer.concat(chunks);
    const zip = await JSZip.loadAsync(bytes, {checkCRC32: true});
    const read = new ExcelJS.Workbook();
    await read.xlsx.load(bytes);
    assert.strictEqual(read.getWorksheet('Data').rowCount, 10);
    assert.strictEqual(read.getWorksheet('Data').getCell('L10').value, '9:11:'.padEnd(80, 'x'));
    return {bytes, zip};
  } finally {
    if (asyncWriter) await writer.abort().catch(() => {});
    else { writer.zip.abort(); writer.zip.destroy(); }
    output.destroy();
  }
}

function framing(bytes?: any) {
  let end = -1;
  for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65557); index--) {
    if (bytes.readUInt32LE(index) === 0x06054b50 && index + 22 + bytes.readUInt16LE(index + 20) === bytes.length) {
      end = index;
      break;
    }
  }
  assert(end >= 0, 'ZIP end of central directory must exist');
  const count = bytes.readUInt16LE(end + 10);
  const centralDirectoryBytes = bytes.readUInt32LE(end + 12);
  const centralDirectoryOffset = bytes.readUInt32LE(end + 16);
  assert.notStrictEqual(count, 0xffff, 'Small diagnostic does not use ZIP64');
  assert.strictEqual(bytes.readUInt16LE(end + 4), 0, 'Single-disk ZIP');
  assert.strictEqual(bytes.readUInt16LE(end + 6), 0, 'Single-disk ZIP');
  const entries = [];
  let position = centralDirectoryOffset;
  for (let index = 0; index < count; index++) {
    assert.strictEqual(bytes.readUInt32LE(position), 0x02014b50);
    const filenameBytes = bytes.readUInt16LE(position + 28);
    const extraBytes = bytes.readUInt16LE(position + 30);
    const commentBytes = bytes.readUInt16LE(position + 32);
    const localOffset = bytes.readUInt32LE(position + 42);
    assert.strictEqual(bytes.readUInt32LE(localOffset), 0x04034b50);
    const localNameBytes = bytes.readUInt16LE(localOffset + 26);
    const localExtraBytes = bytes.readUInt16LE(localOffset + 28);
    entries.push({
      name: bytes.toString('utf8', position + 46, position + 46 + filenameBytes),
      flags: bytes.readUInt16LE(position + 8),
      dataDescriptorFlag: !!(bytes.readUInt16LE(position + 8) & 8), // eslint-disable-line no-bitwise
      compressionMethod: bytes.readUInt16LE(position + 10),
      crc32: bytes.readUInt32LE(position + 16),
      compressedBytes: bytes.readUInt32LE(position + 20),
      uncompressedBytes: bytes.readUInt32LE(position + 24),
      centralHeaderBytes: 46 + filenameBytes + extraBytes + commentBytes,
      localOffset,
      localHeaderBytes: 30 + localNameBytes + localExtraBytes,
      localFlags: bytes.readUInt16LE(localOffset + 6),
      localCrc32: bytes.readUInt32LE(localOffset + 14),
      localCompressedBytes: bytes.readUInt32LE(localOffset + 18),
      localUncompressedBytes: bytes.readUInt32LE(localOffset + 22),
      payloadOffset: localOffset + 30 + localNameBytes + localExtraBytes,
    });
    position += 46 + filenameBytes + extraBytes + commentBytes;
  }
  assert.strictEqual(position, centralDirectoryOffset + centralDirectoryBytes);
  assert.strictEqual(position, end);
  const localOrder = [...entries].sort((a, b) => a.localOffset - b.localOffset);
  for (let index = 0; index < localOrder.length; index++) {
    const entry = localOrder[index];
    const payloadEnd = entry.payloadOffset + entry.compressedBytes;
    const entryEnd = index + 1 < localOrder.length ? localOrder[index + 1].localOffset : centralDirectoryOffset;
    entry.descriptorBytes = entryEnd - payloadEnd;
    if (entry.dataDescriptorFlag) {
      assert.strictEqual(entry.descriptorBytes, 16, `${entry.name} descriptor length`);
      assert.strictEqual(bytes.readUInt32LE(payloadEnd), 0x08074b50, `${entry.name} descriptor signature`);
      assert.strictEqual(bytes.readUInt32LE(payloadEnd + 4), entry.crc32);
      assert.strictEqual(bytes.readUInt32LE(payloadEnd + 8), entry.compressedBytes);
      assert.strictEqual(bytes.readUInt32LE(payloadEnd + 12), entry.uncompressedBytes);
    } else {
      assert.strictEqual(entry.descriptorBytes, 0);
      assert.strictEqual(entry.localCrc32, entry.crc32);
      assert.strictEqual(entry.localCompressedBytes, entry.compressedBytes);
      assert.strictEqual(entry.localUncompressedBytes, entry.uncompressedBytes);
    }
    assert.strictEqual(entry.localFlags, entry.flags);
  }
  return {totalBytes: bytes.length, entryCount: count,
    localOrder: localOrder.map(entry => entry.name), centralOrder: entries.map(entry => entry.name),
    centralDirectoryBytes, endRecordBytes: bytes.length - end,
    localHeaderBytes: entries.reduce((sum, entry) => sum + entry.localHeaderBytes, 0),
    compressedPayloadBytes: entries.reduce((sum, entry) => sum + entry.compressedBytes, 0),
    descriptorBytes: entries.reduce((sum, entry) => sum + entry.descriptorBytes, 0), entries};
}

async function main() {
  const old = await workbook(historical, false);
  const updated = await workbook(current, true);
  const oldFrame = framing(old.bytes);
  const newFrame = framing(updated.bytes);
  const names = Object.keys(old.zip.files).sort();
  const updatedNames = Object.keys(updated.zip.files).sort();
  assert.deepStrictEqual(updatedNames, names, 'ZIP member set');
  const payloads = [];
  for (const name of names) {
    const before = await old.zip.file(name).async('nodebuffer');
    const after = await updated.zip.file(name).async('nodebuffer');
    const oldEntry = oldFrame.entries.find(entry => entry.name === name);
    const newEntry = newFrame.entries.find(entry => entry.name === name);
    const compressedBefore = old.bytes.subarray(
      oldEntry.payloadOffset, oldEntry.payloadOffset + oldEntry.compressedBytes
    );
    const compressedAfter = updated.bytes.subarray(
      newEntry.payloadOffset, newEntry.payloadOffset + newEntry.compressedBytes
    );
    payloads.push({name, uncompressedBytes: before.length, identical: before.equals(after),
      sha256: crypto.createHash('sha256').update(before).digest('hex'),
      compressedIdentical: compressedBefore.equals(compressedAfter),
      oldDescriptorBytes: oldEntry.descriptorBytes, newDescriptorBytes: newEntry.descriptorBytes,
      oldFlagBit3: oldEntry.dataDescriptorFlag, newFlagBit3: newEntry.dataDescriptorFlag});
  }
  const delta = newFrame.totalBytes - oldFrame.totalBytes;
  const descriptorDelta = newFrame.descriptorBytes - oldFrame.descriptorBytes;
  const allPayloadsIdentical = payloads.every(part => part.identical);
  const allCompressedPayloadsIdentical = payloads.every(part => part.compressedIdentical);
  const changed = payloads.filter(part => part.oldDescriptorBytes !== part.newDescriptorBytes);
  const explainedByDescriptors = delta === descriptorDelta &&
    oldFrame.localHeaderBytes === newFrame.localHeaderBytes &&
    oldFrame.centralDirectoryBytes === newFrame.centralDirectoryBytes &&
    oldFrame.endRecordBytes === newFrame.endRecordBytes &&
    oldFrame.compressedPayloadBytes === newFrame.compressedPayloadBytes;
  const report: any = {phase: explicitViews ? 'D' : 'C', explicitViews, generatedAt: new Date().toISOString(),
    command: 'node build/tools/qualification/probe-async-zip-equivalence.js', node: process.version,
    referenceSha: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim(),
    historicalModule: historicalPath,
    historicalVersion: JSON.parse(fs.readFileSync(path.join(historicalPath, 'package.json'), 'utf8')).version,
    dataset: {rows: 10, columns: 12, charactersPerCell: 80, useStyles: true, useSharedStrings: false,
      zip: {zlib: {level: 0}}, created: '2026-11-17T00:00:00.000Z', modified: '2026-11-17T00:00:00.000Z'},
    validation: {zipCrc32: true, excelJsReadback: true, rows: 10, lastValueMatches: true,
      allPayloadsIdentical, allCompressedPayloadsIdentical},
    historical: oldFrame, async: newFrame, payloads,
    sizeDifferenceBytes: delta, descriptorDifferenceBytes: descriptorDelta,
    additionalStreamedEntries: changed.map(part => part.name),
    differenceExplainedByDescriptors: explainedByDescriptors,
    conclusion: allPayloadsIdentical && explainedByDescriptors ?
      `${delta} extra bytes are ZIP data descriptors: ${changed.length} additional streamed parts x16 bytes. ` +
        'OOXML payloads are identical.' :
      'Differences require inspection; no writer was modified by this probe.',
    limitations: [
      'Small fixed metadata/data diagnostic, not proof for every XLSX feature or size.',
      'ZIP entry order is reported separately; binary equality of entire archives is not expected.',
      'zlib level0 remains ZIP compression method8; no compression option was changed by the async writer.',
      'ZIP header DOS times are not pinned by writer created/modified; payload dates are fixed.',
      'No Excel/LibreOffice application validation in this probe.',
    ]};
  fs.mkdirSync(path.join(root, 'docs/reports'), {recursive: true});
  fs.writeFileSync(path.resolve(root, reportFile), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({allPayloadsIdentical, allCompressedPayloadsIdentical,
    sizeDifferenceBytes: delta, descriptorDifferenceBytes: descriptorDelta,
    additionalStreamedEntries: changed.length, explainedByDescriptors})}\n`);
  assert(allPayloadsIdentical, 'OOXML payload differs: inspect report');
  assert(explainedByDescriptors, 'Archive size difference needs additional explanation');
}

main().catch(error => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
