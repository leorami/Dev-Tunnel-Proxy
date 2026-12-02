'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { rehearseDisposableCutover } = require('../../scripts/v234-managed-workspace-snapshot.cjs');

const image = process.env.DEVPROXY_V234_FIXTURE_IMAGE || 'nginx:1.26.3-alpine';

test('V234 disposable proxy rehearsal proves the snapshot inverse and its refusals', { timeout: 300000 }, () => {
  const stale = rehearseDisposableCutover({ scenario: 'stale-observation', image });
  assert.equal(stale.staleRefused, true);
  assert.equal(stale.dockerUsed, false);
  assert.equal(stale.productionChangeAuthorized, false);
  const missing = rehearseDisposableCutover({ scenario: 'missing-snapshot', image });
  assert.equal(missing.missingRefused, true);
  assert.equal(missing.dockerUsed, false);
  const corrupt = rehearseDisposableCutover({ scenario: 'corrupt-snapshot', image });
  assert.equal(corrupt.corruptRefused, true);
  const blocked = rehearseDisposableCutover({ scenario: 'api-unverified', image });
  assert.equal(blocked.staticSwitchBlocked, true);
  assert.equal(blocked.switchStatic, undefined);
  const gap = rehearseDisposableCutover({ scenario: 'gap-recover', image });
  assert.equal(gap.gapRecovered, true);
  assert.match(gap.retainedProxyId, /^[a-f0-9]{64}$/);
  const failed = rehearseDisposableCutover({ scenario: 'health-fail', image });
  assert.equal(failed.failedCandidateRecovered, true);
  assert.match(failed.retainedProxyId, /^[a-f0-9]{64}$/);
  const recreated = rehearseDisposableCutover({ scenario: 'recreate-from-spec', image });
  assert.equal(recreated.recreatedFromSpec, true);
  assert.notEqual(recreated.recreatedProxyId, recreated.retainedProxyId);
  const round = rehearseDisposableCutover({ scenario: 'roundtrip', image });
  assert.equal(round.roundTrip, true);
  assert.equal(round.unqualifiedRemovalRefused, true);
  assert.notEqual(round.candidateProxyId, round.retainedProxyId);
  assert.equal(round.productionChangeAuthorized, false);
  assert.ok(round.elapsedMs < 120000, `round trip ${round.elapsedMs}`);
  console.log(`V234_FIXTURE_ROUNDTRIP_MS ${round.elapsedMs}`);
});

test('V235 first migration starts with checkout mounts and restores the managed union baseline after candidate exposure', {timeout: 120000},()=>{
  const result=rehearseDisposableCutover({scenario:'first-migration',image});
  assert.equal(result.originalCheckoutMounts,true);
  assert.equal(result.originalLackedNewAsset,true);
  assert.equal(result.recreatedFromSpec,true);
  assert.equal(result.rollbackAssetUnionVerified,true);
  assert.notEqual(result.recreatedProxyId,result.retainedProxyId);
  assert.equal(result.ownerCheckoutUnchanged,true);
});
