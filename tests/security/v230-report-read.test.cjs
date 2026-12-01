'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');

function loadRead() {
  const file = path.join(ROOT, 'utils/reports-read.cjs');
  delete require.cache[require.resolve(file)];
  return require(file);
}

function withDir(files, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v230-reports-'));
  try {
    for (const [name, body] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), body);
    }
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('report read rejects traversal, oversize, and path leakage', () => {
  const { readReport } = loadRead();
  withDir({
    'health-a.json': '{"status":"ok","generatedAt":"2026-01-02T03:04:05.000Z","target":"example-tunnel.invalid"}',
  }, (dir) => {
    const outside = path.join(dir, 'outside.txt');
    fs.writeFileSync(outside, 'secret');
    for (const name of ['../outside.txt', 'health-a.json/../../outside.txt', 'nested/health-a.json', 'health-a.json\u0000', '%2e%2e/outside.txt', 'health-latest.json']) {
      const denied = readReport({ reportsDir: dir, name, maxBytes: 4096 });
      assert.equal(denied.ok, false, name);
      assert.equal(JSON.stringify(denied).includes(dir), false, name);
      assert.equal(JSON.stringify(denied).includes('secret'), false, name);
    }
    fs.writeFileSync(path.join(dir, 'health-big.json'), 'x'.repeat(5000));
    const oversized = readReport({ reportsDir: dir, name: 'health-big.json', maxBytes: 1024 });
    assert.equal(oversized.ok, false);
    assert.equal(oversized.error, 'report_too_large');
    const ok = readReport({ reportsDir: dir, name: 'health-a.json', maxBytes: 4096 });
    assert.equal(ok.ok, true);
    assert.equal(ok.name, 'health-a.json');
    assert.equal(ok.kind, 'health-json');
    assert.match(ok.text, /example-tunnel\.invalid/);
    assert.equal(JSON.stringify(ok).includes(dir), false);
  });
});

test('comparison is like-for-like or explains why it is unavailable', () => {
  const { compareReports } = loadRead();
  const left = {
    name: 'health-a.json',
    text: '{"status":"ok","generatedAt":"2026-01-02T03:04:05.000Z","target":"example-tunnel.invalid"}',
  };
  const right = {
    name: 'health-b.json',
    text: '{"status":"error","generatedAt":"2026-01-01T03:04:05.000Z","target":"other.invalid"}',
  };
  const same = compareReports(left, right);
  assert.equal(same.available, true);
  assert.equal(same.kind, 'health-json');
  assert.deepEqual(same.targets.sort(), ['example-tunnel.invalid', 'other.invalid']);
  assert.deepEqual(same.times.sort(), ['2026-01-01T03:04:05.000Z', '2026-01-02T03:04:05.000Z']);
  assert.equal(same.fields.status.left, 'ok');
  assert.equal(same.fields.status.right, 'error');
  const mixed = compareReports(left, { name: 'scan-apps-a.json', text: '{"generatedAt":"2026-01-03T00:00:00.000Z","routes":[]}' });
  assert.equal(mixed.available, false);
  assert.match(mixed.reason, /like-for-like/);
  const broken = compareReports(left, { name: 'health-c.json', text: '{' });
  assert.equal(broken.available, false);
  assert.match(broken.reason, /unavailable/);
});

test('reports/read is a bounded authenticated GET and not a public alias', () => {
  const api = fs.readFileSync(path.join(ROOT, 'utils/proxyConfigAPI.js'), 'utf8');
  const listAt = api.indexOf("apiPath('reports/list')");
  const readAt = api.indexOf("apiPath('reports/read')");
  assert.ok(listAt > 0);
  assert.ok(readAt > listAt);
  const branch = api.slice(readAt, api.indexOf("apiPath('reports/prune')", readAt));
  assert.match(branch, /readReport\(/);
  assert.match(branch, /maxBytes/);
  assert.doesNotMatch(branch, /mkdirSync|unlinkSync|writeFileSync/);
  assert.doesNotMatch(branch, /error:\s*(e\.message|err\.message|String\(e\))/);
  const conf = fs.readFileSync(path.join(ROOT, 'config/default.conf'), 'utf8');
  assert.doesNotMatch(conf, /location[^\n]*reports\/read/);
  const reports = fs.readFileSync(path.join(ROOT, 'status/reports.html'), 'utf8');
  assert.match(reports, /data-report-catalog/);
  assert.match(reports, /data-report-selected/);
  assert.match(reports, /data-report-retention/);
  assert.doesNotMatch(reports, /apiPath\('reports\/compare'\)|reports\/compare/);
});
