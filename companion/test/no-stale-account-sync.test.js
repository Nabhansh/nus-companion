
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const main = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'main-companion.js'),
  'utf8'
);

test('standalone main has no obsolete account-sync scheduler calls', () => {
  assert.equal(main.includes('scheduleSync'), false);
});
