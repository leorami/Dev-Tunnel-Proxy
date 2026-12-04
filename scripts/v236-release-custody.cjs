'use strict';

// Independent release custody. The packet is not evidence of its own source
// or manifest: Git, the staged bytes, and the caller pins are compared apart.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildManifest, stagePackage } = require('./v224-release-package.cjs');

const SHA256 = /^[a-f0-9]{64}$/;
const FORBIDDEN_HOST_PORTS = new Set([3001, 3002, 8080, 443]);

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) return null;
  return (result.stdout || '').trim();
}

function manifestDigest(manifest) {
  return sha256(Buffer.from(JSON.stringify({ ...manifest, digest: undefined })));
}

function strictCompareClosure(expectedRows, stdout) {
  if (!Array.isArray(expectedRows) || expectedRows.length < 1) return { ok: false, reason: 'missing-rows', count: 0 };
  const expected = new Map();
  for (const row of expectedRows) {
    if (!row || typeof row.path !== 'string' || !row.path || row.path.includes('..') || !SHA256.test(row.sha256 || '')) {
      return { ok: false, reason: 'malformed-expected', count: 0 };
    }
    if (expected.has(row.path)) return { ok: false, reason: 'duplicate-expected', count: 0 };
    expected.set(row.path, row.sha256);
  }
  const seen = new Map();
  for (const line of String(stdout || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length !== 2 || !SHA256.test(parts[1]) || !parts[0] || parts[0].includes('..')) {
      return { ok: false, reason: 'malformed', count: seen.size };
    }
    if (seen.has(parts[0])) {
      return { ok: false, reason: seen.get(parts[0]) === parts[1] ? 'duplicate' : 'conflict', count: seen.size };
    }
    seen.set(parts[0], parts[1]);
  }
  for (const [file, hash] of expected) {
    if (!seen.has(file)) return { ok: false, reason: 'missing', count: seen.size };
    if (seen.get(file) !== hash) return { ok: false, reason: 'mismatch', count: seen.size };
  }
  for (const file of seen.keys()) {
    if (!expected.has(file)) return { ok: false, reason: 'extra', count: seen.size };
  }
  return { ok: true, reason: null, count: seen.size };
}

function matchInspectedIdentity(expected, row) {
  if (!expected || !row) return { ok: false, reason: 'identity-missing' };
  if (row.imageId !== expected.imageId) return { ok: false, reason: 'image-id' };
  if (row.user !== expected.user) return { ok: false, reason: 'user' };
  if (row.readonlyRootfs !== expected.readonlyRootfs) return { ok: false, reason: 'rootfs' };
  if (JSON.stringify(row.capDrop || []) !== JSON.stringify(expected.capDrop || [])) return { ok: false, reason: 'caps' };
  const opt = (value) => JSON.stringify([...(value || [])].sort());
  if (opt(row.securityOpt) !== opt(expected.securityOpt)) return { ok: false, reason: 'security-opt' };
  if (row.restart !== expected.restart) return { ok: false, reason: 'restart' };
  const key = (mount) => [mount.type, mount.source, mount.target, mount.mode].join('|');
  const exp = (expected.mounts || []).map(key).sort();
  const got = (row.mounts || []).map(key).sort();
  if (got.length > exp.length) return { ok: false, reason: 'extra-mount' };
  if (JSON.stringify(exp) !== JSON.stringify(got)) return { ok: false, reason: 'mount' };
  const ports = row.publishedPorts || {};
  for (const binding of Object.values(ports)) {
    if (!binding || binding.hostIp !== '127.0.0.1') return { ok: false, reason: 'bind-address' };
    if (FORBIDDEN_HOST_PORTS.has(Number(binding.hostPort))) return { ok: false, reason: 'canonical-port' };
  }
  if (expected.publishedPorts) {
    for (const [name, binding] of Object.entries(expected.publishedPorts)) {
      const found = ports[name];
      if (!found || found.hostIp !== binding.hostIp || Number(found.hostPort) !== Number(binding.hostPort)) {
        return { ok: false, reason: 'port' };
      }
    }
  }
  if (expected.platform && row.platform && expected.platform !== row.platform && expected.allowPlatformDifference !== true) {
    return { ok: false, reason: 'platform' };
  }
  return { ok: true, reason: null };
}

function readStagedManifest(root, stageDir) {
  const manifestPath = path.join(stageDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return stagePackage(root, stageDir).manifest;
  }
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
}

function verifyReleaseCustody({
  root, stageDir, testedSource, expectedManifestDigest, runnerFile, verifierFile,
} = {}) {
  const fail = (reason) => ({ ok: false, reason, packetEcho: null });
  if (!root || !stageDir) return fail('source binding missing');
  const sourceCommit = git(root, ['rev-parse', 'HEAD']);
  const sourceTree = git(root, ['rev-parse', `${sourceCommit}^{tree}`]);
  if (!/^[a-f0-9]{40}$/.test(sourceCommit || '') || !/^[a-f0-9]{40}$/.test(sourceTree || '')) return fail('source binding mismatch');
  const porcelain = git(root, ['status', '--porcelain', '--untracked-files=no']);
  if (porcelain === null) return fail('source binding mismatch');
  if (porcelain !== '') return fail('source binding dirty');
  let manifest;
  try { manifest = readStagedManifest(root, stageDir); }
  catch (error) { return fail(`manifest binding ${error.message}`); }
  let fresh;
  try { fresh = buildManifest(root); }
  catch (error) { return fail(`manifest binding ${error.message}`); }
  if (!manifest || manifestDigest(manifest) !== manifest.digest || fresh.digest !== manifest.digest) return fail('manifest binding mismatch');
  if (manifest.sourceCommit !== sourceCommit || fresh.sourceCommit !== sourceCommit) return fail('source binding mismatch');
  if (manifest.sourceTree !== sourceTree || fresh.sourceTree !== sourceTree) return fail('source binding mismatch');
  if (!Array.isArray(manifest.closure) || manifest.closure.length !== 48) return fail('manifest binding shape');
  if (!Array.isArray(manifest.reviewedDocs) || manifest.reviewedDocs.length !== 8) return fail('manifest binding shape');
  for (const entry of [...manifest.closure, ...manifest.reviewedDocs]) {
    const file = path.join(stageDir, 'api-source', entry.path);
    if (!fs.existsSync(file) || sha256(fs.readFileSync(file)) !== entry.sha256) return fail('manifest binding bytes');
  }
  if (testedSource !== undefined && testedSource !== sourceCommit) return fail('source binding mismatch');
  if (expectedManifestDigest !== undefined && expectedManifestDigest !== manifest.digest) return fail('manifest binding mismatch');
  const fileDigest = (file) => file ? sha256(fs.readFileSync(file)) : null;
  return {
    ok: true,
    reason: null,
    sourceCommit,
    sourceTree,
    manifestDigest: manifest.digest,
    closureRows: manifest.closure.length,
    reviewedDocs: manifest.reviewedDocs.length,
    rows: [...manifest.closure, ...manifest.reviewedDocs],
    packetEcho: null,
    runnerDigest: fileDigest(runnerFile),
    verifierDigest: fileDigest(verifierFile),
  };
}

module.exports = Object.freeze({
  strictCompareClosure, matchInspectedIdentity, verifyReleaseCustody, manifestDigest, FORBIDDEN_HOST_PORTS,
});
