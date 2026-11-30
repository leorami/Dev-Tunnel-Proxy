'use strict';

/**
 * Metadata-only preflight for the actual private Docker inspect Mounts array.
 * Pass the intended candidate mounts (only /app's source changes) after the
 * separate effective-configuration and private-stage identity checks.
 * A nested target is resolved inside its nearest covering bind, not inside
 * the original /app tree if another bind shadows that subtree.
 * Never creates a mountpoint, reads file contents, invokes Docker or grants
 * activation. The caller keeps private inspect and source paths off GitHub.
 */
const fs = require('node:fs');
const path = require('node:path');

const REQUIRED = Object.freeze([
  '/app', '/app/.env', '/app/apps', '/app/overrides',
  '/app/build/sites-enabled', '/app/.artifacts',
  '/app/.artifacts/rc2-ipc', '/app/.artifacts/rc2-activation.secret',
]);

function result(issues, checked = 0) {
  const ok = issues.length === 0;
  return Object.freeze({
    ok, code: ok ? 'NESTED_BIND_TARGETS_READY' : 'NESTED_BIND_TARGETS_BLOCKED',
    checked, issues: Object.freeze(issues.map(x => Object.freeze(x))),
    productionChangeAuthorized: false, dockerStartVerified: false,
    secretBytesRead: false,
  });
}

function own(obj, key) {
  const d = obj && Object.getOwnPropertyDescriptor(obj, key);
  return d && Object.hasOwn(d, 'value') ? d.value : undefined;
}

function isContainerPath(p) {
  return typeof p === 'string' && p.startsWith('/') &&
    path.posix.normalize(p) === p && (p === '/' || !p.endsWith('/')) &&
    !/[\\\x00-\x1f\x7f]/.test(p);
}

function issue(mountIndex, code, parentIndex) {
  return parentIndex === undefined ? { mountIndex, code } : { mountIndex, parentIndex, code };
}

function kind(st) {
  return st.isSymbolicLink() ? 'symlink' : st.isDirectory() ? 'directory' :
    st.isFile() ? 'file' : 'unsupported';
}

function targetKind(parent, relative) {
  let current = parent;
  const parts = relative.split('/');
  try {
    for (let n = 0; n < parts.length; n++) {
      current = path.join(current, parts[n]);
      const type = kind(fs.lstatSync(current));
      if (type === 'symlink') return 'TARGET_SYMLINK';
      if (n < parts.length - 1 && type !== 'directory') return 'TARGET_TYPE_MISMATCH';
      if (n === parts.length - 1) return type;
    }
  } catch (e) {
    return e && e.code === 'ENOENT' ? 'TARGET_MISSING' : 'TARGET_UNAVAILABLE';
  }
  return 'TARGET_UNAVAILABLE';
}

function assessNestedBindTargets(mounts) {
  try {
    if (!Array.isArray(mounts)) return result([issue(-1, 'INVALID_MOUNT_GRAPH')]);
    const issues = [], seen = new Set(), app = [];
    for (let index = 0; index < mounts.length; index++) {
      const m = mounts[index], dest = own(m, 'Destination');
      if (!isContainerPath(dest) || seen.has(dest)) {
        issues.push(issue(index, 'INVALID_OR_DUPLICATE_DESTINATION'));
        continue;
      }
      seen.add(dest);
      if (dest !== '/app' && !dest.startsWith('/app/')) continue;
      const source = own(m, 'Source'), rw = own(m, 'RW');
      if (own(m, 'Type') !== 'bind' || typeof source !== 'string' ||
          !path.isAbsolute(source) || path.normalize(source) !== source ||
          typeof rw !== 'boolean' || (dest === '/app' && rw)) {
        issues.push(issue(index, 'INVALID_APP_BIND'));
        continue;
      }
      let sourceKind, canonical;
      try {
        sourceKind = kind(fs.lstatSync(source));
        if (sourceKind !== 'directory' && sourceKind !== 'file') {
          issues.push(issue(index, 'INVALID_BIND_SOURCE_TYPE'));
          continue;
        }
        canonical = fs.realpathSync(source);
      } catch {
        issues.push(issue(index, 'BIND_SOURCE_UNAVAILABLE'));
        continue;
      }
      if (dest === '/app' && sourceKind !== 'directory') {
        issues.push(issue(index, 'INVALID_APP_ROOT'));
        continue;
      }
      app.push({ index, dest, canonical, sourceKind });
    }
    // These are the current RC2 minimum required bind destinations. Extra
    // nested binds are not silently discarded; inspect their full graph too.
    for (const dest of REQUIRED) {
      if (!app.some(m => m.dest === dest)) issues.push(issue(-1, 'REQUIRED_BIND_MISSING'));
    }
    if (issues.length) return result(issues);
    let checked = 0;
    for (const m of app) {
      if (m.dest === '/app') continue;
      checked++;
      const parent = app.filter(p => m.dest.startsWith(p.dest + '/'))
        .sort((a,b) => b.dest.length - a.dest.length)[0];
      if (!parent || parent.sourceKind !== 'directory') {
        issues.push(issue(m.index, 'COVERING_DIRECTORY_BIND_MISSING', parent?.index));
        continue;
      }
      const relative = m.dest.slice(parent.dest.length + 1);
      const observed = targetKind(parent.canonical, relative);
      if (observed !== m.sourceKind) {
        const code = observed.startsWith('TARGET_') ? observed : 'TARGET_TYPE_MISMATCH';
        issues.push(issue(m.index, code, parent.index));
      }
    }
    return result(issues, checked);
  } catch {
    return result([issue(-1, 'MOUNT_GRAPH_INSPECTION_FAILED')]);
  }
}

module.exports = Object.freeze({ assessNestedBindTargets });
