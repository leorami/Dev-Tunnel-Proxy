'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  sha256, closureFiles, buildManifest, stagePackage, assertStageTarget, assertIsolated,
} = require('../../scripts/v224-release-package.cjs');

const ROOT = path.resolve(__dirname, '../..');

test('the release closure covers the API entrypoints and the route grounder', () => {
  const files = closureFiles(ROOT);
  for (const name of ['utils/proxyConfigAPI.js', 'utils/notificationsAPI.js', 'scripts/rc2-create-api-spool.cjs', 'utils/calliope-route-report-grounding.cjs', 'utils/status-application-projection.cjs']) {
    assert.equal(files.includes(name), true, name);
  }
  const manifest = buildManifest(ROOT);
  assert.equal(manifest.running, false);
  assert.equal(manifest.activationAuthorized, false);
  assert.equal(manifest.service.readOnly, true);
  assert.deepEqual(manifest.service.capDrop, ['ALL']);
  assert.equal(manifest.service.noNewPrivileges, true);
  assert.equal(manifest.service.inlineDockerDenied, true);
  assert.equal(manifest.service.appMountReadOnly, true);
  assert.equal(manifest.service.historicalRootCompose, 'not-a-launch-command');
  assert.deepEqual(manifest.service.ports, ['127.0.0.1:3001:3001', '127.0.0.1:3002:3002']);
  assert.equal(manifest.rollbackBaseline, 'served-v215-documents');
  assert.equal(manifest.preimage.observed, false);
  const serialized = JSON.stringify(manifest);
  assert.doesNotMatch(serialized, /\/Users\/|\/opt\/v224-|PRIVATE_|docker\.sock/);
  for (const file of manifest.closure) {
    assert.equal(file.sha256, sha256(fs.readFileSync(path.join(ROOT, file.path))));
  }
});

test('staging refuses a git checkout and the active bind, and writes a private inverse', () => {
  assert.throws(() => assertStageTarget(ROOT, ROOT), /git checkout/);
  assert.throws(() => assertIsolated(path.join(ROOT, 'status')), /temporary directory|git checkout/);
  const blocked = fs.mkdtempSync(path.join(os.tmpdir(), 'v224-active-'));
  const active = path.join(blocked, 'stage', 'product');
  fs.mkdirSync(active, { recursive: true });
  assert.throws(() => assertStageTarget(active, ROOT), /active bind/);
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'v224-stage-'));
  try {
    const staged = stagePackage(ROOT, stage);
    assert.equal(fs.existsSync(path.join(stage, 'api-source', 'utils', 'calliope-route-report-grounding.cjs')), true);
    assert.equal(fs.existsSync(path.join(stage, 'static', staged.manifest.staticAssets.jsName)), true);
    assert.deepEqual(staged.inverse.order[0], 'restore-three-document-preimages');
    const written = JSON.parse(fs.readFileSync(path.join(stage, 'manifest.json'), 'utf8'));
    assert.equal(written.digest, staged.manifest.digest);
    const changed = path.join(stage, 'api-source', 'utils', 'status-application-projection.cjs');
    fs.appendFileSync(changed, '\n');
    assert.notEqual(sha256(fs.readFileSync(changed)), written.closure.find((file) => file.path === 'utils/status-application-projection.cjs').sha256);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
    fs.rmSync(blocked, { recursive: true, force: true });
  }
});
