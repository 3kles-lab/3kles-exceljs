import chai = require('chai');
import fs = require('fs');
import path = require('path');

import chaiXml = require('chai-xml');
import chaiDatetime = require('chai-datetime');
import dirtyChai = require('dirty-chai');
global.verquire = require('../utils/verquire');

global.expect = chai.expect;

chai.use(chaiXml);
chai.use(chaiDatetime);
chai.use(dirtyChai);

// Generated workbook fixtures share one disposable output directory.
fs.mkdirSync(path.resolve(__dirname, '../../build/test-output'), {recursive: true});
