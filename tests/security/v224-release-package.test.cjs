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
  assert.match(manifest.staticAssets.jsName, /^common\.v225-[0-9a-f]{12}\.js$/);
  assert.notEqual(manifest.staticAssets.jsName, 'common.v224-cbf04e5980fd.js');
  assert.equal(manifest.staticAssets.files.some((file) => file.path === `status/${manifest.staticAssets.jsName}`), true);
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

test('manifest is non-authorizing and switches the API before its dependent documents', () => {
  const manifest = buildManifest(ROOT);
  assert.equal(manifest.service.productionChangeAuthorized, false);
  assert.equal(manifest.service.deployed, false);
  assert.equal(manifest.service.identityBasis, 'synthetic-hardened-shape-only');
  assert.ok(manifest.order.indexOf('replace-existing-hardened-api') < manifest.order.indexOf('switch-three-documents'));
  assert.ok(manifest.order.includes('verify-existing-api-through-canonical-proxy'));
  assert.ok(manifest.order.indexOf('verify-existing-api-through-canonical-proxy') < manifest.order.indexOf('switch-three-documents'));
  assert.equal(manifest.preimage.observed, false);
});

test('staging cannot follow a symlink, write to a different checkout, or reuse nonempty custody', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'v224-custody-'));
  try {
    const actual = path.join(base, 'actual');
    fs.mkdirSync(actual, { mode: 0o700 });
    const alias = path.join(base, 'alias');
    fs.symlinkSync(actual, alias, 'dir');
    assert.throws(() => assertStageTarget(alias, ROOT), /symlink/);
    const checkout = path.join(base, 'other-checkout');
    fs.mkdirSync(checkout, { mode: 0o700 });
    fs.writeFileSync(path.join(checkout, '.git'), 'gitdir: fixture');
    const subdir = path.join(checkout, 'child');
    fs.mkdirSync(subdir, { mode: 0o700 });
    assert.throws(() => assertStageTarget(subdir, ROOT), /git checkout/);
    const existing = path.join(base, 'existing');
    fs.mkdirSync(existing, { mode: 0o700 });
    const outside = path.join(base, 'outside');
    fs.mkdirSync(outside, { mode: 0o700 });
    fs.symlinkSync(outside, path.join(existing, 'api-source'), 'dir');
    assert.throws(() => stagePackage(ROOT, existing), /empty|symlink/);
    assert.deepEqual(fs.readdirSync(outside), []);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('a stage with nonprivate permissions is rejected before writing', () => {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'v224-public-'));
  try {
    fs.chmodSync(stage, 0o755);
    assert.throws(() => stagePackage(ROOT, stage), /private|0700/);
    assert.deepEqual(fs.readdirSync(stage), []);
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
});
