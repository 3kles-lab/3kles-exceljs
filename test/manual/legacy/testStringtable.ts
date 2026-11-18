import fs = require('fs');
const _: any = require('../../../dist/utils/under-dash.js');
const SharedStrings: any = require('../../../dist/utils/shared-strings');

const filename = process.argv[2];

// Preserve the historical call, including its ignored constructor argument.
const st = new (SharedStrings as any)(null);

const lst = ['Hello', 'Hello', 'World', 'Hello\nWorld!', 'Hello, "World!"'];
_.each(lst, item => {
  st.add(item);
});

console.log(`Writing sharedstrings to ${filename}`);
const stream = fs.createWriteStream(filename);
st.write(stream).then(() => {
  stream.close();
  console.log('Done.');
});
