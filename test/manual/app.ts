'use strict';

/* eslint-disable no-console */

import express = require('express');
import path = require('path');
const ExcelJS: any = require('../../dist/exceljs.nodejs.js');
const StreamBuf: any = require('../../dist/utils/stream-buf');

const app = express();

// Serve build outputs directly instead of recreating generated files beside sources.
for (const filename of ['exceljs.js', 'exceljs.min.js']) {
  app.get(`/${filename}`, (req, res) => res.sendFile(path.resolve(__dirname, '../../dist', filename)));
}

app.use('/', express.static(path.join(__dirname, 'public')));

app.post('/api/upload', (req, res) => {
  const wb = new ExcelJS.Workbook();

  const stream = new StreamBuf();
  stream.on('finish', () => {
    const base64 = stream.read();

    wb.xlsx.load(base64, {base64: true}).then(() => {
      const ws = wb.getWorksheet('blort');

      console.log('XLSX uploaded:');
      console.log('A1', ws.getCell('A1').value);
      console.log('A2', ws.getCell('A2').value);

      ws.getCell('A1').value = 'Hey Ho!';
      ws.getCell('A2').value = 14;

      const outStream = new StreamBuf();
      wb.xlsx.write(outStream).then(() => {
        const b = outStream.read();
        const s = b.toString('base64');
        res.write(s);
        res.end();
      });
    });
  });

  req.pipe(stream);
});

app.listen(3003);
console.log('Listening on port 3003');
