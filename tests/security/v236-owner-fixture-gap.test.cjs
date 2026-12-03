'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const fixture = fs.readFileSync(path.join(__dirname, '../../scripts/v234-managed-workspace-snapshot.cjs'), 'utf8');

// Read-only owner observation captured 2026-12-03 after the rollback.
// No secret values. This does not recreate the removed candidate.
const owner = Object.freeze({
  apiId: '5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0',
  proxyId: '3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192',
  apiUser: '504:20',
  apiImage: 'sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c',
  proxyImage: 'sha256:9b2ae98f11d8fee29d1f62e7eb08b0a3f2a43cae081b081fb48740154636f0b1',
  readonlyRootfs: true,
  capDropAll: true,
  noNewPrivileges: true,
  loopbackPorts: Object.freeze(['127.0.0.1:3001', '127.0.0.1:3002']),
  proxyLoopback: Object.freeze(['127.0.0.1:8080', '127.0.0.1:443']),
  restartCount: 0,
  loadedProxyConfigApiSha256: 'b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4',
  stagedCandidateProxyConfigApiSha256: '2e9483f7d283a3dc5ab4cf97ddf7ca8c4627d4b397a01d1568ec2b7a54911b00',
});

test('V235 fixture UID and image are not the owner runtime', () => {
  assert.match(fixture, /process\.getuid\(\)/);
  assert.match(fixture, /node@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5/);
  assert.equal(fixture.includes(owner.apiUser), false);
  assert.equal(fixture.includes('504:20'), false);
  assert.equal(owner.apiImage.startsWith('sha256:116b800c3754'), false);
  assert.notEqual(owner.loadedProxyConfigApiSha256, owner.stagedCandidateProxyConfigApiSha256);
});

test('owner loopback publish and hardened process flags are recorded separately from the fixture', () => {
  assert.equal(owner.readonlyRootfs, true);
  assert.equal(owner.capDropAll, true);
  assert.equal(owner.noNewPrivileges, true);
  assert.deepEqual(owner.loopbackPorts, ['127.0.0.1:3001', '127.0.0.1:3002']);
  assert.equal(owner.proxyLoopback.includes('0.0.0.0:8080'), false);
  assert.equal(owner.restartCount, 0);
  assert.match(owner.apiId, /^[a-f0-9]{64}$/);
  assert.match(owner.proxyId, /^[a-f0-9]{64}$/);
  // The fixture waits 40 times at 250ms. That is not a measurement of the
  // removed candidate, whose startup duration was not retained.
  assert.match(fixture, /for \(let i = 0; i < 40; i \+= 1\)/);
});
