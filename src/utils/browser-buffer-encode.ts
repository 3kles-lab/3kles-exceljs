// eslint-disable-next-line node/no-unsupported-features/node-builtins
const textEncoder = typeof TextEncoder === 'undefined' ? null : new (TextEncoder as {new(label?: string): TextEncoder})('utf-8');
const {Buffer} = require('buffer');

function stringToBuffer(str?: any) {
  if (typeof str !== 'string') {
    return str;
  }
  if (textEncoder) {
    return Buffer.from(textEncoder.encode(str).buffer);
  }
  return Buffer.from(str);
}

exports.stringToBuffer = stringToBuffer;

const exported: any = module.exports;
export = exported;
