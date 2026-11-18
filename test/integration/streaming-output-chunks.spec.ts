import assert = require('assert');
import {Writable} from 'stream';
import JSZip = require('jszip');

const ExcelJS = verquire('exceljs');

describe('Streaming ZIP output chunks', function() {
  this.timeout(15000);

  for (const asyncWriter of [false, true]) {
    it(`reduces sink writes without changing compression or XML (${asyncWriter ? 'async' : 'legacy'})`, async () => {
      async function write(chunkSize?: number) {
        const chunks: Buffer[] = [];
        const sink = new Writable({write(chunk, _encoding, callback) {
          chunks.push(Buffer.from(chunk));
          callback();
        }});
        const zip: any = {zlib: {level: 6}};
        if (chunkSize !== undefined) zip.zlib.chunkSize = chunkSize;
        const originalOptions = JSON.parse(JSON.stringify(zip));
        const Constructor = asyncWriter ? ExcelJS.stream.xlsx.AsyncWorkbookWriter : ExcelJS.stream.xlsx.WorkbookWriter;
        const writer = new Constructor({stream: sink, useStyles: true, zip,
          created: new Date('2026-11-18T00:00:00Z'), modified: new Date('2026-11-18T00:00:00Z')});
        const sheet = writer.addWorksheet('Output', {views: [{state: 'normal'}]});
        let state = 0x12345678;
        const text = () => {
          let value = '';
          for (let index = 0; index < 256; index++) {
            state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
            value += String.fromCharCode(33 + (state >>> 0) % 90);
          }
          return value;
        };
        for (let index = 0; index < 200; index++) {
          const row = sheet.addRow([index, text(), text(), text(), text()]);
          if (asyncWriter) await row.commitAsync();
          else row.commit();
        }
        await writer.commit();
        assert.deepStrictEqual(zip, originalOptions, 'Caller compression options remain unchanged');
        const bytes = Buffer.concat(chunks);
        const archive = await JSZip.loadAsync(bytes, {checkCRC32: true});
        const read = new ExcelJS.Workbook();
        await read.xlsx.load(bytes);
        assert.strictEqual(read.getWorksheet('Output').getCell('A200').value, 199);
        assert.strictEqual(bytes.readUInt32LE(0), 0x04034b50, 'ZIP local file header');
        assert.strictEqual(bytes.readUInt16LE(8), 8, 'DEFLATE remains enabled');
        return {writes: chunks.length, xml: await archive.file('xl/worksheets/sheet1.xml').async('string')};
      }
      const small = await write(16 * 1024);
      const normal = await write();
      assert.strictEqual(normal.xml, small.xml, 'The optimization changes output fragmentation, not worksheet data');
      assert(normal.writes < small.writes, `Expected fewer sink writes: ${normal.writes} vs ${small.writes}`);
    });
  }
});
