'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { acceptedRepository, CANONICAL_REPOSITORY, LEGACY_REPOSITORY, REPOSITORY_ID } = require('../../utils/repository-identity.cjs');

const ROOT = path.resolve(__dirname, '../..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('current shell, titles, and mark use Pierloom without moving runtime identifiers', () => {
  const health = read('status/health.html');
  const jsName = health.match(/common\.v230-([0-9a-f]{12})\.js/)[1];
  const shared = read(`status/common.v230-${jsName}.js`);
  assert.match(health, /<title>Pierloom \| Health<\/title>/);
  assert.match(read('status/status.html'), /<title>Pierloom \| Applications<\/title>/);
  assert.match(read('status/reports.html'), /<title>Pierloom \| Reports<\/title>/);
  assert.match(read('dashboard/public/index.html'), /<title>Pierloom \| Routes<\/title>/);
  assert.match(shared, /<span class="brand">pierloom<\/span>/);
  assert.doesNotMatch(shared, /Dev Tunnel Proxy/);
  assert.match(read('status/status.html'), /Application Support\/Dev Tunnel Proxy\//);
  const mark = read('docs/brand/pierloom-mark.svg');
  assert.equal(read('status/assets/logo.svg'), mark);
  assert.equal(read('status/assets/favicon.svg'), mark);
  assert.match(read('docker-compose.yml'), /container_name:\s*dev-proxy/);
  assert.match(read('macos/notifications-bridge.js'), /Application Support','Dev Tunnel Proxy'/);
  assert.match(read('macos/install-notifications-engine.sh'), /com\.leorami\.devtunnelproxy\.notifications/);
});

test('repository identity accepts the canonical slug and the redirect alias only', () => {
  assert.equal(REPOSITORY_ID, '1049333078');
  assert.equal(CANONICAL_REPOSITORY, 'leorami/pierloom');
  assert.equal(LEGACY_REPOSITORY, 'leorami/Dev-Tunnel-Proxy');
  assert.equal(acceptedRepository(CANONICAL_REPOSITORY), true);
  assert.equal(acceptedRepository(LEGACY_REPOSITORY), true);
  assert.equal(acceptedRepository('leorami/other'), false);
});
