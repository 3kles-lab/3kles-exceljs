import assert = require('assert');
import fs = require('fs');
import vm = require('vm');
import {jasmineBootstrap, browserSpecScript} from '../../../tools/test-browser';
import path = require('path');

describe('Standalone Jasmine runner', () => {
  it('initializes Jasmine globals and completes a real spec before reporting success', async function() {
    this.timeout(5000);
    const context: any = {setTimeout, clearTimeout, setInterval, clearInterval};
    context.window = context;
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(require.resolve('jasmine-core/lib/jasmine-core/jasmine.js'), 'utf8'), context);
    vm.runInContext(jasmineBootstrap, context);
    assert.strictEqual(typeof context.describe, 'function');
    assert.strictEqual(typeof context.it, 'function');
    let complete: () => void;
    const finished = new Promise<void>(resolve => { complete = resolve; });
    context.unitComplete = () => complete();
    vm.runInContext(`
      describe('bootstrap regression', function() {
        it('runs after core/interface initialization', function() { expect(2 + 2).toBe(4); });
      });
      jasmine.getEnv().addReporter({jasmineDone: function() { unitComplete(); }});
      jasmine.getEnv().execute();
    `, context);
    await finished;
    assert.strictEqual(context.__qaResults.started, true);
    assert.strictEqual(context.__qaResults.done, true);
    assert.strictEqual(context.__qaResults.totalSpecsDefined, 1);
    assert.strictEqual(context.__qaResults.specs.length, 1);
    assert.strictEqual(context.__qaResults.overallStatus, 'passed');
    const source = browserSpecScript(path.resolve(__dirname, '../../browser/exceljs.spec.ts'));
    assert.strictEqual(source.expectedSpecs, 3);
    assert(!source.code.includes('Object.defineProperty(exports'), 'Browser specs must not depend on a CommonJS loader');
  });
});
