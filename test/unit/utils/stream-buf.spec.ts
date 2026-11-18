import fs = require('fs');
import path = require('path');

const StreamBuf = verquire('utils/stream-buf');
const StringBuf = verquire('utils/string-buf');

describe('StreamBuf', () => {
  // StreamBuf is designed as a general-purpose writable-readable stream
  // However its use in ExcelJS is primarily as a memory buffer between
  // the streaming writers and the archive, hence the tests here will
  // focus just on that.
  it('writes strings as UTF8', () => {
    const stream = new StreamBuf();
    stream.write('Hello, World!');
    const chunk = stream.read();
    expect(chunk instanceof Buffer).to.be.ok();
    expect(chunk.toString('UTF8')).to.equal('Hello, World!');
  });

  it('writes StringBuf chunks', () => {
    const stream = new StreamBuf();
    const strBuf = new StringBuf({size: 64});
    strBuf.addText('Hello, World!');
    stream.write(strBuf);
    const chunk = stream.read();
    expect(chunk instanceof Buffer).to.be.ok();
    expect(chunk.toString('UTF8')).to.equal('Hello, World!');
  });

  it('signals end', done => {
    const stream = new StreamBuf();
    stream.on('finish', () => {
      done();
    });
    stream.write('Hello, World!');
    stream.end();
  });

  it('handles buffers', () =>
    new Promise<any>((resolve, reject) => {
      const s = fs.createReadStream(path.join(__dirname, 'data/image1.png'));
      const sb = new StreamBuf();
      sb.on('finish', () => {
        const buf = sb.toBuffer();
        expect(buf.length).to.equal(1672);
        resolve();
      });
      sb.on('error', reject);
      s.pipe(sb);
    }));
  it('handle unsupported type of chunk', async () => {
    const stream = new StreamBuf();
    try {
      await stream.write({});
      expect.fail('should fail for given argument');
    } catch (e) {
      expect(e.message).to.equal(
        'Chunk must be one of type String, Buffer or StringBuf.'
      );
    }
  });

  it('keeps rejected writes asynchronous and remains usable afterwards', async () => {
    const stream = new StreamBuf();
    let rejected;
    expect(() => { rejected = stream.write({invalid: true}); }).not.to.throw();
    try {
      await rejected;
      expect.fail('unsupported chunks must reject');
    } catch (error) {
      expect(error.message).to.equal('Chunk must be one of type String, Buffer or StringBuf.');
    }
    expect(await stream.write('after rejection')).to.equal(true);
    expect(stream.read().toString()).to.equal('after rejection');
  });

  it('waits for every destination before resolving an unbatched write', async () => {
    const stream = new StreamBuf();
    const callbacks = [];
    const received = [];
    for (let destination = 0; destination < 2; destination++) {
      stream.pipe({write(bytes, callback) {
        received.push(bytes.toString());
        callbacks.push(callback);
      }});
    }
    let completed = false;
    let callbackCalls = 0;
    const pending = stream.write('piped', () => { callbackCalls++; }).then(value => {
      completed = true;
      return value;
    });
    callbacks[0]();
    await Promise.resolve();
    expect(completed).to.equal(false);
    expect(callbackCalls).to.equal(0);
    callbacks[1]();
    expect(await pending).to.equal(true);
    expect(callbackCalls).to.equal(1);
    expect(received).to.deep.equal(['piped', 'piped']);
  });
});
