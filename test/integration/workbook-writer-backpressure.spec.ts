import assert = require('assert');
import path = require('path');
const {spawnSync} = require('child_process');

describe('AsyncWorkbookWriter backpressure regression', function() {
  this.timeout(120000);

  it('bounds all pipeline queues for 10000 rows under a slow sink and a 120MiB heap', () => {
    // Phase A's legacy diagnostic remains reproducible in streaming-baseline.js.
    // ADR 0001 grants the bound to the additive async API, not synchronous commit().
    const child = spawnSync(process.execPath, ['--max-old-space-size=96', '--max-semi-space-size=8',
      path.resolve(__dirname, '../../build/benchmarks/async-streaming-qualification.js'),
      '--rows', '10000', '--delay-ms', '1', '--compression', '6'], {
      encoding: 'utf8', timeout: 110000,
    });
    assert.strictEqual(child.status, 0, String(child.stderr || child.error));
    const result = JSON.parse(child.stdout.trim());
    assert.strictEqual(result.status, 'completed');
    assert.strictEqual(result.validation.readerRows, 10000);
    assert(result.validation.lastValueMatches);
    assert(result.validation.allEntryCrcsValid);
    assert(result.peaks.logicalTotal <= 8 * 1024 * 1024,
      `Pipeline retained ${result.peaks.logicalTotal} logical bytes`);
    assert(result.peaks.sourceWritable <= 262144 + 65536);
    assert(result.peaks.sourceReadable <= 262144 + 65536);
  });
});
