'use strict';
// Source contract for the Status document. No browser, listener, or owner data.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const status = fs.readFileSync(path.join(__dirname, '../../status/status.html'), 'utf8');

test('the application card does not assign the report route text directly to an anchor', () => {
  assert.match(status, /openPathFor/);
  assert.doesNotMatch(status, /open\.href\s*=\s*card\.route/);
});

test('a partial inventory says routes are not grouped and never calls them absent', () => {
  assert.match(status, /Not grouped in this view/);
  assert.match(status, /not absent/i);
  assert.doesNotMatch(status, /ungrouped routes are absent|omitted routes are absent/i);
});

test('mixed and transport observations have their own labels and keep Diagnose', () => {
  assert.match(status, /Mixed observation/);
  assert.match(status, /Transport problem/);
  assert.match(status, /disposition === 'transport'|disposition==='transport'/);
});
