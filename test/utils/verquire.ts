// this module allows the specs to switch between source code and
// transpiled code depending on the environment variable EXCEL_BUILD

/* eslint-disable import/no-dynamic-require */

import path = require('path');

const libs: any = {};
const basePath = (function() {
  const nodeMajorVersion = parseInt(process.versions.node.split('.')[0], 10);
  if (process.env.EXCEL_BUILD === 'es5' || nodeMajorVersion < 10) {
    require('core-js/modules/es.promise');
    require('core-js/modules/es.object.assign');
    require('core-js/modules/es.object.keys');
    require('core-js/modules/es.symbol');
    require('core-js/modules/es.symbol.async-iterator');
    require('regenerator-runtime/runtime');
    const directory = path.resolve(__dirname, '../../dist/es5');
    libs.exceljs = require(directory);
    return directory;
  }
  const directory = path.resolve(__dirname, '../../dist');
  libs.exceljs = require(directory);
  return directory;
})();

export = function verquire(name?: any) {
  if (!libs[name]) {
    libs[name] = require(path.join(basePath, name));
  }
  return libs[name];
};
