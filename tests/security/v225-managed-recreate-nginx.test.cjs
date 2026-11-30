'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { rehearseIsolated, journalOrder } = require('../../scripts/v225-managed-recreate.cjs');

test('hosted fixture proves stale static DNS, one reload, and the document inverse', { timeout: 120000 }, () => {
  const result = rehearseIsolated();
  assert.equal(result.ok, true);
  assert.equal(result.sameAddress, false);
  assert.equal(result.staleDetected, true);
  assert.equal(result.reloadCount, 2);
  assert.equal(result.proxyIdentityPreserved, true);
  assert.equal(result.documentInverse, true);
  const order = journalOrder();
  assert.ok(order.inverse.indexOf('remove-failed-candidate') < order.inverse.indexOf('restore-retained-api'));
  assert.match(result.immediateRollbackId, /^[a-f0-9]{64}$/);
  assert.match(result.historicalRetainedId, /^[a-f0-9]{64}$/);
  assert.notEqual(result.immediateRollbackId, result.historicalRetainedId);
  assert.equal(result.candidateRemoved, true);
  assert.equal(result.previousGenerationRestored, true);
  assert.equal(result.immediatePreimageBound, true);
  assert.ok(result.elapsedMs < 90000, `rehearsal elapsed ${result.elapsedMs}`);
  console.log(`V225_REHEARSAL_MS ${result.elapsedMs} reload_ms ${result.reloadMs}`);
});

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { assessNestedBindTargets } = require('../../utils/v226-readonly-bind-topology.cjs');

test('V226 hosted-only: exact nested RO app bind shape, recorded create ID before start, and failed-start cleanup', { timeout: 120000 }, () => {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'v226-ro-fixture-'));
  const ids = [];
  const mkdir = (name, mode = 0o755) => {
    const p = path.join(root, name); fs.mkdirSync(p, { recursive: true, mode }); fs.chmodSync(p, mode); return p;
  };
  const file = (name, value) => {
    const p = path.join(root, name); fs.writeFileSync(p, value, { mode: 0o644 }); return p;
  };
  const call = args => spawnSync('docker', args, { encoding: 'utf8', timeout: 30000 });
  const good = args => {
    const r = call(args);
    assert.equal(r.status, 0, (r.stderr || '').slice(-350)); return (r.stdout || '').trim();
  };
  const tag = 'v226-' + process.pid;
  try {
    const app = mkdir('app');
    mkdir('app/apps'); mkdir('app/overrides'); mkdir('app/build/sites-enabled');
    file('app/.env', '');
    const artifacts = mkdir('artifacts', 0o777);
    mkdir('artifacts/rc2-ipc'); file('artifacts/rc2-activation.secret', '');
    const bind = (Source, Destination, RW) => ({ Type: 'bind', Source, Destination, RW });
    const mounts = [
      bind(app, '/app', false),
      bind(file('env', 'fixture-env'), '/app/.env', false),
      bind(mkdir('apps'), '/app/apps', true),
      bind(mkdir('overrides'), '/app/overrides', true),
      bind(mkdir('sites'), '/app/build/sites-enabled', true),
      bind(artifacts, '/app/.artifacts', true),
      bind(mkdir('ipc', 0o777), '/app/.artifacts/rc2-ipc', true),
      bind(file('secret', 'fixture-secret'), '/app/.artifacts/rc2-activation.secret', false)
    ];
    const create = (suffix, command) => {
      const name = tag + '-' + suffix;
      const args = ['create', '--name', name, '--label', 'org.devproxy.fixture=' + tag,
        '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
        '--user', '504:20', '--workdir', '/app', '--entrypoint', '/bin/sh'];
      for (const m of mounts) args.push('--mount', 'type=bind,source=' + m.Source + ',target=' + m.Destination + (m.RW ? '' : ',readonly'));
      args.push('nginx:1.26.3-alpine', '-ec', command);
      const id = good(args);
      assert.match(id, /^[a-f0-9]{64}$/);
      ids.push(id); // Retain exact identity before any start; never infer it from a failed run.
      assert.equal(good(['inspect', '-f', '{{.Id}} {{.State.Running}} {{.HostConfig.ReadonlyRootfs}}', id]), id + ' false true');
      return id;
    };
    assert.equal(assessNestedBindTargets(mounts).ok, false);
    const incomplete = create('incomplete', 'test -r /app/.artifacts/rc2-activation.secret');
    const startIncomplete = call(['start', '-a', incomplete]);
    // The portable guard rejects this graph regardless of engine version.
    // Record whether the Linux runner reproduces the Docker Desktop failure.
    console.log('V226_MISSING_TARGET_ENGINE_START=' + (startIncomplete.status === 0 ? 'SUCCEEDED_ENGINE_MATERIALIZED' : 'FAILED'));
    assert.equal(good(['inspect', '-f', '{{.Id}} {{.State.Running}}', incomplete]), incomplete + ' false');
    good(['rm', incomplete]); ids.splice(ids.indexOf(incomplete), 1);
    // The new stage is test-owned, not a persisted source or active owner bind.
    if (!fs.existsSync(path.join(app, '.artifacts'))) mkdir('app/.artifacts');
    assert.equal(assessNestedBindTargets(mounts).ok, true);
    const command = 'test "$(cat /app/.env)" = fixture-env; test "$(cat /app/.artifacts/rc2-activation.secret)" = fixture-secret; ! touch /app/forbidden 2>/dev/null; touch /app/.artifacts/fixture-write; touch /app/.artifacts/rc2-ipc/fixture-write; test "$(id -u)" = 504';
    const candidate = create('ready', command);
    const started = call(['start', '-a', candidate]);
    assert.equal(started.status, 0, (started.stderr || '').slice(-400));
    assert.equal(good(['inspect', '-f', '{{.Id}} {{.State.ExitCode}}', candidate]), candidate + ' 0');
    assert.equal(fs.existsSync(path.join(app, 'forbidden')), false);
    assert.equal(fs.existsSync(path.join(artifacts, 'fixture-write')), true);
    assert.equal(fs.existsSync(path.join(root, 'ipc', 'fixture-write')), true);
    const failing = create('failed', 'exit 7');
    const failed = call(['start', '-a', failing]);
    assert.notEqual(failed.status, 0);
    assert.equal(good(['inspect', '-f', '{{.Id}} {{.State.Running}} {{.State.ExitCode}}', failing]), failing + ' false 7');
    good(['rm', failing]); ids.splice(ids.indexOf(failing), 1);
    console.log('V226_NESTED_READONLY_CREATE_START=VERIFIED_SYNTHETIC');
  } finally {
    for (const id of ids) call(['rm', '-f', id]);
    fs.rmSync(root, { recursive: true, force: true });
  }
});
