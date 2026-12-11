'use strict';

// Source contract for the historical UI specs that still match the current
// pages. This does not start a browser and it does not contact the owner.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { assertIsolatedBaseUrl } = require('../../test/ui/isolated-base-url.cjs');

const ROOT = path.resolve(__dirname, '../..');

const PORTED = [
  'test/ui/tests/calliope-chips.spec.ts',
  'test/ui/tests/calliope-toggle.spec.ts',
  'test/ui/tests/calliope-toggle-comprehensive.spec.ts',
  'test/ui/tests/status.spec.ts',
];

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('ported UI specs are named by this source contract', () => {
  const own = read('tests/security/v217-current-source-ui.test.cjs');
  for (const file of PORTED) assert.match(own, new RegExp(file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('status, health, and the shared shell still expose the current toggle and chips', () => {
  const status = read('status/status.html');
  const health = read('status/health.html');
  const reports = read('status/reports.html');
  const jsName = reports.match(/common\.v\d+-[0-9a-f]{12}\.js/)[0];
  const shared = read('status/' + jsName);
  for (const html of [status, health]) {
    assert.match(html, /id="calliopeOpen"/);
    assert.match(html, /aria-pressed="false"/);
  }
  assert.match(status, /id="aiDrawer"/);
  assert.match(status, /ai-drawer collapsed/);
  assert.match(status, /id="aiHealingHistory"/);
  assert.match(status, /id="aiHealingStatus"/);
  assert.match(reports, /common\.v230-[0-9a-f]{12}\.js/);
  assert.equal(fs.existsSync(path.join(ROOT, 'status/common.v224-cbf04e5980fd.js')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'status/common.v222-4ee198ef1ead.js')), true);
  assert.match(shared, /id="calliopeOpen"/);
  assert.match(shared, /id="aiHealingStatus"/);
  assert.match(shared, /aria-pressed/);
  assert.match(status, /<span class="brand">pierloom<\/span>/);
  assert.match(status, /Application Support\/Dev Tunnel Proxy\//);
});

test('the UI runner refuses a missing or owner-host base URL', () => {
  assert.throws(() => assertIsolatedBaseUrl(undefined), /UI_BASE_URL/);
  assert.throws(() => assertIsolatedBaseUrl('http://localhost:8080'), /127\.0\.0\.1/);
  assert.equal(assertIsolatedBaseUrl('http://127.0.0.1:9'), 'http://127.0.0.1:9');
  assert.match(read('test/ui/playwright.config.ts'), /assertIsolatedBaseUrl\(process\.env\.UI_BASE_URL\)/);
});
