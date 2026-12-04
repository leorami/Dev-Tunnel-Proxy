'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {
  proveHardenedCandidateStartup, MAC_BIND_RESIDUAL, hosted,
} = require('../../scripts/v236-hardened-candidate-startup.cjs');

const ROOT = path.resolve(__dirname, '../..');

test('Mac Desktop bind semantics stay an explicit residual and no owner-host service is started', async () => {
  assert.equal(MAC_BIND_RESIDUAL.proven, false);
  assert.match(MAC_BIND_RESIDUAL.smallestPreflight, /non-canonical/);
  assert.match(MAC_BIND_RESIDUAL.smallestPreflight, /504:20/);
  if (hosted()) return;
  await assert.rejects(() => proveHardenedCandidateStartup({ repoRoot: ROOT }), /HOSTED_CI_REQUIRED/);
});

test('hardened candidate startup, failure diagnostic, and rollback on hosted CI', { timeout: 180000 }, async () => {
  if (!hosted()) {
    assert.equal(hosted(), false);
    return;
  }
  const report = await proveHardenedCandidateStartup({ repoRoot: ROOT });
  assert.equal(report.productionChangeAuthorized, false);
  assert.equal(report.liveAttested, false);
  assert.equal(report.ready, true, report.blocker || 'startup was not ready');
  assert.equal(report.closureFiles, 48);
  assert.equal(report.reviewedDocs, 8);
  assert.equal(report.loadedClosureMatch, true);
  assert.equal(report.admin.status, 401);
  assert.equal(report.notifications.status, 200);
  assert.notEqual(report.admin.status, report.notifications.status);
  assert.equal(report.containerUser, '504:20');
  assert.equal(report.readonlyRootfs, true);
  assert.equal(report.published.admin === 3001, false);
  assert.equal(report.failureDiagnostic.exitCode, 7);
  assert.equal(report.failureDiagnostic.klass, 'exit');
  assert.equal(report.failureRemoved, true);
  assert.equal(report.rollbackRemoved, true);
  assert.equal(report.macBindResidual.proven, false);
  assert.equal(typeof report.startupElapsedMs, 'number');
  console.log(`V236_HARDENED_STARTUP_MS ${report.startupElapsedMs}`);
  console.log(`V236_HARDENED_STARTUP ${JSON.stringify({
    ready: report.ready, closureFiles: report.closureFiles, reviewedDocs: report.reviewedDocs,
    loadedClosureMatch: report.loadedClosureMatch, image: report.imageUsed, imageId: report.imageId,
    restartCount: report.restartCount, user: report.containerUser, readonlyRootfs: report.readonlyRootfs,
    published: report.published, ownerApi: report.ownerApiImage, ownerProxy: report.ownerProxyImage,
    differences: report.differences, admin: report.admin, notifications: report.notifications,
    failure: report.failureDiagnostic, rollbackRemoved: report.rollbackRemoved,
  })}`);
});
