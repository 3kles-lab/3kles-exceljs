const parseSax = verquire('utils/parse-sax');

async function parseText(chunks: Iterable<string | Uint8Array>): Promise<string> {
  let text = '';
  for await (const events of parseSax(chunks)) {
    for (const event of events) {
      if (event.eventType === 'text') {
        text += event.value;
      }
    }
  }
  return text;
}

describe('parseSax', () => {
  it('preserves multibyte text split across Buffer and typed array chunks', async () => {
    const text = 'Café 東京 🙂';
    const bytes = Buffer.from(`<value>${text}</value>`);
    const buffers = Array.from(bytes, (_, index) => bytes.subarray(index, index + 1));
    const views = buffers.map(chunk => new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));

    expect(await Promise.all([parseText(buffers), parseText(views)])).to.deep.equal([text, text]);
  });

  it('preserves already-decoded text passed in string chunks', async () => {
    const text = await parseText(['<value>Café \uD83D', '\uDE42</value>']);
    expect(text).to.equal('Café 🙂');
  });
});
