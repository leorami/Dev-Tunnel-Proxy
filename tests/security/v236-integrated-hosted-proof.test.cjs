'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');

function proofApi() {
  try {
    return require('../../scripts/v236-integrated-release-proof.cjs');
  } catch (error) {
    assert.fail(`integrated release proof is not implemented: ${error.message}`);
  }
}

test('integrated proof does not start on the owner host', async () => {
  const { proveIntegratedRelease, hosted } = proofApi();
  if (hosted()) return;
  await assert.rejects(() => proveIntegratedRelease({ repoRoot: ROOT }), /HOSTED_CI_REQUIRED/);
});

test('integrated operator and real closure on hosted CI', { timeout: 300000 }, async () => {
  const { proveIntegratedRelease, hosted } = proofApi();
  if (!hosted()) {
    assert.equal(hosted(), false);
    return;
  }
  const report = await proveIntegratedRelease({ repoRoot: ROOT });
  assert.equal(report.productionChangeAuthorized, false);
  assert.equal(report.liveAttested, false);
  assert.equal(report.externalIngressProven, false);
  assert.equal(report.ready, true, report.blocker || 'integrated proof was not ready');
  assert.equal(report.closureRows, 56);
  assert.equal(report.closureComparison.ok, true);
  assert.equal(report.closureComparison.count, 56);
  assert.equal(report.admin.status, 401);
  assert.equal(report.notifications.status, 200);
  assert.ok(report.admin.attempts >= 1);
  assert.ok(report.delayedStartup.elapsedMs >= 500);
  assert.equal(report.failureDiagnostic.exitCode, 7);
  assert.equal(report.failureRemoved, true);
  assert.equal(report.retainedRestored, true);
  assert.equal(report.proxyRoute.ok, true);
  assert.equal(report.managedWorkspace.ok, true, 'restored managed baseline generation and route required');
  assert.equal(report.managedWorkspace.beforeGeneration, report.bindings.beforeGeneration);
  assert.equal(report.candidateAbsent, true);
  assert.equal(report.falseRecovery, false);
  assert.equal(report.journalUncertainty.claimedRecovery, false);
  assert.equal(report.journalUncertainty.uncertain, true);
  assert.equal(report.journalUncertainty.writeFailureObserved, true);
  assert.equal(report.failureTarget, 'packet-candidate');
  assert.equal(report.bindings.placeholder, false);
  assert.notEqual(report.bindings.beforeGeneration, 'b'.repeat(64));
  assert.notEqual(report.bindings.bindingDigest, '9'.repeat(64));
  assert.equal(report.macBindResidual.proven, false);
  assert.match(report.sourceCommit, /^[a-f0-9]{40}$/);
  assert.match(report.manifestDigest, /^[a-f0-9]{64}$/);
  assert.match(report.packetSha256, /^[a-f0-9]{64}$/);
  console.log(`V236_INTEGRATED_PROOF ${JSON.stringify({
    sourceCommit: report.sourceCommit,
    sourceTree: report.sourceTree,
    manifestDigest: report.manifestDigest,
    packetSha256: report.packetSha256,
    runnerDigest: report.runnerDigest,
    verifierDigest: report.verifierDigest,
    image: report.imageUsed,
    closureRows: report.closureRows,
    admin: report.admin,
    notifications: report.notifications,
    delayedStartup: report.delayedStartup,
    failure: report.failureDiagnostic,
    proxyRoute: report.proxyRoute,
    differences: report.differences,
  })}`);
});
