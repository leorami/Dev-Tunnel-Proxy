'use strict';

// Pure planning only. No filesystem writes, Docker calls, runtime authority,
// or assertion that a caller-provided observation is live. The operator must
// verify real paths, ownership, snapshot bytes, mounts, and runtime identity.
const path = require('node:path');
const crypto = require('node:crypto');
const SHA = /^[a-f0-9]{64}$/;
const TARGETS = Object.freeze({
  status: '/usr/share/nginx/html/status',
  dashboard: '/usr/share/nginx/html/dashboard',
});
const denied = () => { throw Error('WORKSPACE_TRANSITION_DENIED'); };
function absolute(p) {
  return typeof p === 'string' && p.length > 1 && p.length <= 4096 &&
    !/[\x00-\x1f\x7f]/.test(p) && path.posix.isAbsolute(p) &&
    path.posix.normalize(p) === p && !p.endsWith('/');
}
function overlaps(a, b) {
  return a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
}
function planManagedWorkspaceTransition({
  observedContainerId, manifestDigest, ownerCheckout, managedRoot,
  beforeGeneration, nextGeneration, currentProxy,
} = {}) {
  if (![observedContainerId, manifestDigest, beforeGeneration, nextGeneration].every(v => typeof v === 'string' && SHA.test(v)) ||
      beforeGeneration === nextGeneration || !absolute(ownerCheckout) ||
      !absolute(managedRoot) || overlaps(ownerCheckout, managedRoot) ||
      !currentProxy || currentProxy.container_name !== 'dev-proxy' ||
      typeof currentProxy.image !== 'string' ||
      !/^(?:[^\s@]+@)?sha256:[a-f0-9]{64}$/.test(currentProxy.image) ||
      !Array.isArray(currentProxy.volumes)) denied();

  // Only the two workspace bind sources may change. A nested or parent
  // mount can shadow those sources, so refuse the ambiguous configuration.
  const indexes = {};
  for (const [i, volume] of currentProxy.volumes.entries()) {
    if (!volume || !absolute(volume.target)) denied();
    const key = Object.keys(TARGETS).find(k => volume.target === TARGETS[k]);
    if (key) {
      if (Object.hasOwn(indexes, key) || volume.type !== 'bind' ||
          volume.read_only !== true || volume.bind?.create_host_path !== false ||
          volume.source !== path.posix.join(ownerCheckout, key === 'status' ? 'status' : 'dashboard/public')) denied();
      indexes[key] = i;
    } else if (Object.values(TARGETS).some(target => overlaps(target, volume.target))) denied();
    if (volume.type === 'bind' && (!absolute(volume.source) || overlaps(volume.source, managedRoot))) denied();
  }
  if (!Object.hasOwn(indexes, 'status') || !Object.hasOwn(indexes, 'dashboard')) denied();

  function withGeneration(generation) {
    const spec = structuredClone(currentProxy);
    for (const key of Object.keys(TARGETS)) {
      spec.volumes[indexes[key]].source = path.posix.join(managedRoot, 'generations', generation, key);
    }
    return spec;
  }
  const candidate = withGeneration(nextGeneration);
  const inverse = withGeneration(beforeGeneration);
  // This is a local planning identity, not a runtime observation or grant.
  const bindingDigest = crypto.createHash('sha256').update(JSON.stringify({
    observedContainerId, manifestDigest, ownerCheckout, managedRoot,
    beforeGeneration, nextGeneration, currentProxy, candidate, inverse,
  })).digest('hex');
  return { observedContainerId, manifestDigest, beforeGeneration, nextGeneration,
    candidate, inverse, bindingDigest, productionChangeAuthorized: false,
    liveAttested: false };
}
module.exports = Object.freeze({ planManagedWorkspaceTransition });
