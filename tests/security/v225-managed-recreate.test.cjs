'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  routingDecision, journalOrder, switchDocument, restoreDocument,
} = require('../../scripts/v225-managed-recreate.cjs');

test('same address keeps the proxy and a changed address allows one reload', () => {
  assert.deepEqual(routingDecision('172.18.0.6', '172.18.0.6'), { ok: true, action: 'keep-proxy', reload: false });
  assert.deepEqual(routingDecision('172.18.0.6', '172.18.0.7'), { ok: true, action: 'unchanged-config-reload', reload: true, limit: 1 });
  assert.equal(routingDecision('', '172.18.0.6').ok, false);
  assert.equal(routingDecision('not-an-address', '172.18.0.6').ok, false);
});

test('the inverse restores documents before the retained API', () => {
  const order = journalOrder();
  assert.equal(order.forward.at(-1), 'switch-documents');
  assert.equal(order.inverse[0], 'restore-documents');
  assert.ok(order.inverse.indexOf('restore-documents') < order.inverse.indexOf('restore-retained-api'));
});

test('a same-directory document switch keeps a restorable preimage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v225-doc-'));
  try {
    fs.writeFileSync(path.join(dir, 'status.html'), 'served-v215', { mode: 0o644 });
    const record = switchDocument(dir, 'status.html', Buffer.from('served-v225'));
    assert.equal(fs.readFileSync(path.join(dir, 'status.html'), 'utf8'), 'served-v225');
    assert.equal(record.preimage.toString('utf8'), 'served-v215');
    assert.equal(fs.statSync(path.join(dir, 'status.html')).mode & 0o777, 0o644);
    restoreDocument(dir, record);
    assert.equal(fs.readFileSync(path.join(dir, 'status.html'), 'utf8'), 'served-v215');
    assert.throws(() => switchDocument(dir, '../status.html', Buffer.from('x')), /refused/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const { assessNestedBindTargets } = require('../../utils/v226-readonly-bind-topology.cjs');

function bindFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'v226-binds-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = name => { const p = path.join(root, name); fs.mkdirSync(p, { recursive: true }); return p; };
  const file = name => { const p = path.join(root, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'SYNTHETIC_ONLY'); return p; };
  const app = dir('candidate'), artifacts = dir('persisted-artifacts');
  dir('candidate/apps'); dir('candidate/overrides'); dir('candidate/build/sites-enabled'); dir('candidate/.artifacts');
  fs.writeFileSync(path.join(app, '.env'), '');
  dir('persisted-artifacts/rc2-ipc'); file('persisted-artifacts/rc2-activation.secret');
  const bind = (Source, Destination, RW) => ({ Type: 'bind', Source, Destination, RW });
  const mounts = [
    bind(app, '/app', false),
    bind(file('external-env'), '/app/.env', false),
    bind(dir('external-apps'), '/app/apps', true),
    bind(dir('external-overrides'), '/app/overrides', true),
    bind(dir('external-sites'), '/app/build/sites-enabled', true),
    bind(artifacts, '/app/.artifacts', true),
    bind(dir('external-ipc'), '/app/.artifacts/rc2-ipc', true),
    bind(file('external-secret'), '/app/.artifacts/rc2-activation.secret', false)
  ];
  return { root, app, artifacts, mounts };
}

test('V226: complete read-only nested bind graph is a metadata-only preflight, not authorization', t => {
  const x = bindFixture(t);
  const before = fs.readdirSync(x.app).sort();
  const out = assessNestedBindTargets(x.mounts);
  assert.equal(out.ok, true);
  assert.equal(out.code, 'NESTED_BIND_TARGETS_READY');
  assert.equal(out.checked, 7);
  assert.equal(out.productionChangeAuthorized, false);
  assert.equal(out.dockerStartVerified, false);
  assert.equal(out.secretBytesRead, false);
  assert.deepEqual(fs.readdirSync(x.app).sort(), before);
});

test('V226: missing mountpoint under the read-only app source blocks before stopping the canonical API', t => {
  const x = bindFixture(t);
  fs.rmdirSync(path.join(x.app, '.artifacts'));
  const out = assessNestedBindTargets(x.mounts);
  assert.equal(out.ok, false);
  assert.ok(out.issues.some(i => i.mountIndex === 5 && i.parentIndex === 0 && i.code === 'TARGET_MISSING'));
  assert.equal(fs.existsSync(path.join(x.app, '.artifacts')), false);
  assert.doesNotMatch(JSON.stringify(out), /v226-binds-|SYNTHETIC_ONLY|external-secret/);
});

test('V226: deeper mountpoint belongs to its nearest mounted parent, never the shadowed app directory', t => {
  const x = bindFixture(t);
  fs.mkdirSync(path.join(x.app, '.artifacts', 'rc2-ipc'));
  fs.rmdirSync(path.join(x.artifacts, 'rc2-ipc'));
  const out = assessNestedBindTargets(x.mounts);
  assert.equal(out.ok, false);
  assert.ok(out.issues.some(i => i.mountIndex === 6 && i.parentIndex === 5 && i.code === 'TARGET_MISSING'));
  assert.equal(fs.existsSync(path.join(x.artifacts, 'rc2-ipc')), false);
});

test('V226: wrong types, intermediate symlinks, duplicate destinations, and writable app roots fail closed', t => {
  const x = bindFixture(t);
  const env = path.join(x.app, '.env');
  fs.unlinkSync(env); fs.mkdirSync(env);
  assert.ok(assessNestedBindTargets(x.mounts).issues.some(i => i.mountIndex === 1 && i.code === 'TARGET_TYPE_MISMATCH'));
  fs.rmdirSync(env); fs.writeFileSync(env, '');
  const build = path.join(x.app, 'build');
  fs.rmSync(build, {recursive:true}); fs.symlinkSync(x.artifacts, build);
  assert.ok(assessNestedBindTargets(x.mounts).issues.some(i => i.mountIndex === 4 && i.code === 'TARGET_SYMLINK'));
  assert.equal(assessNestedBindTargets([...x.mounts, x.mounts[1]]).ok, false);
  assert.equal(assessNestedBindTargets([{...x.mounts[0], RW:true}, ...x.mounts.slice(1)]).ok, false);
});

test('V226: invalid and unknown source graph cannot assert readiness or leak private paths', t => {
  const x = bindFixture(t);
  for (const mounts of [[], [x.mounts[0]], [{...x.mounts[0], Source:path.join(x.root,'missing')},...x.mounts.slice(1)], [...x.mounts.slice(0,6), {...x.mounts[6], Destination:'/app/.artifacts/../bad'},x.mounts[7]]]) {
    const out = assessNestedBindTargets(mounts);
    assert.equal(out.ok, false);
    assert.equal(out.productionChangeAuthorized, false);
    assert.doesNotMatch(JSON.stringify(out), /v226-binds-/);
  }
});
