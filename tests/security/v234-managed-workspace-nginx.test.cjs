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

test('V235 first migration pre-exposure recovery restores the exact retained checkout proxy ID', { timeout: 120000 }, () => {
  const result = rehearseDisposableCutover({ scenario: 'first-migration-pre-exposure', image });
  assert.equal(result.originalCheckoutMounts, true);
  assert.equal(result.originalLackedNewAsset, true);
  assert.equal(result.inverseSelected, 'restore-retained-proxy');
  assert.equal(result.gapRecovered, true);
  assert.equal(result.restoredProxyId, result.retainedProxyId);
  assert.equal(result.ownerCheckoutUnchanged, true);
});

test('V235 first migration treats candidate as exposed from first start even on health-check failure', { timeout: 120000 }, () => {
  const result = rehearseDisposableCutover({ scenario: 'first-migration-exposed-health-fail', image });
  assert.equal(result.originalCheckoutMounts, true);
  assert.equal(result.candidateExposedOnStart, true);
  assert.equal(result.inverseSelected, 'recreate-managed-baseline');
  assert.equal(result.recreatedFromSpec, true);
  assert.equal(result.rollbackAssetUnionVerified, true);
  assert.notEqual(result.recreatedProxyId, result.retainedProxyId);
  assert.notEqual(result.recreatedProxyId, result.candidateProxyId);
  assert.equal(result.ownerCheckoutUnchanged, true);
});

test('V235 disposable isolated hardened API and candidate workspace integration proves necessity, cutover, reload, and immediate inverse', { timeout: 180000 }, () => {
  const { rehearseCandidateApiAndProxyIntegration } = require('../../scripts/v234-managed-workspace-snapshot.cjs');
  const result = rehearseCandidateApiAndProxyIntegration({ image });
  assert.equal(result.ok, true);
  assert.equal(result.productionChangeAuthorized, false);
  assert.equal(result.liveAttested, false);
  assert.equal(result.apiReplacementNecessary, true);
  assert.equal(result.baselineReportsReadStatus, 404);
  assert.equal(result.candidateReportsReadStatus, 200);
  assert.equal(result.candidateAskMode, 'local_documentation');
  assert.equal(result.candidateNotificationsStatus, 200);
  assert.equal(result.crossOriginStatus, 403);
  assert.equal(result.staleUpstreamDetected, true);
  assert.equal(result.nestedBindAssessment, 'NESTED_BIND_TARGETS_READY');
  assert.equal(result.readonlyAppEnforced, true);
  assert.notEqual(result.immediateApiId, result.historicalApiId);
  assert.notEqual(result.candidateApiId, result.immediateApiId);
  assert.equal(result.rollbackReportsReadStatus, 404);
  assert.equal(result.rollbackAssetUnionVerified, true);
  console.log(`V235_API_INTEGRATION_MS ${result.elapsedMs}`);
});
