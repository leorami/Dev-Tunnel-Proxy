'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { rehearseIsolated } = require('../../scripts/v225-managed-recreate.cjs');

test('hosted fixture proves stale static DNS, one reload, and the document inverse', { timeout: 120000 }, () => {
  const result = rehearseIsolated();
  assert.equal(result.ok, true);
  assert.equal(result.sameAddress, false);
  assert.equal(result.staleDetected, true);
  assert.equal(result.reloadCount, 2);
  assert.equal(result.proxyIdentityPreserved, true);
  assert.equal(result.documentInverse, true);
  assert.ok(result.elapsedMs < 90000, `rehearsal elapsed ${result.elapsedMs}`);
  console.log(`V225_REHEARSAL_MS ${result.elapsedMs} reload_ms ${result.reloadMs}`);
});
