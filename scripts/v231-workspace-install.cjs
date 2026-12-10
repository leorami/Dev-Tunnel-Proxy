'use strict';

// Fixture-only workspace installer. It refuses anything outside a temporary
// directory and anything inside a git checkout. It does not write an owner
// bind, start a service, or replace the hardened API preimage guard.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  sha256,
  assertIsolated,
  assertCustody,
  inspectFile,
  readFileNoFollow,
  rawExclusiveTemp,
  fsyncDir,
  writeAcl,
  writeXattrs,
  writeFlags,
  readFlags,
  readAcl,
  readXattrs,
  metadataEqual,
} = require('./v216-frontend-install.cjs');

const ROOTS = new Set(['status', 'dashboard']);
const DEST_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/;
const IMMUTABLE = /^(?:common|monitoring-settings|notification-rules)\.v[0-9]+-[0-9a-f]{12}\.(?:css|js)$/;
const TEMP_NAME = /^\.v216-[0-9a-f]{16}$/;

function killAt(point) {
  if (point && process.env.V231_KILL_AT === point) process.kill(process.pid, 'SIGKILL');
}

function crashAt(point) {
  if (point && process.env.V231_CRASH_AT === point) throw new Error('partial crash');
}

function isSha(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function validate(row) {
  if (!row || typeof row !== 'object' || !ROOTS.has(row.root)) throw new Error('destination root rejected');
  if (typeof row.dest !== 'string' || !DEST_NAME.test(row.dest)) throw new Error('destination traversal');
  const bytes = Buffer.isBuffer(row.bytes) ? row.bytes : null;
  if (!bytes || typeof row.sha256 !== 'string' || !isSha(row.sha256)) throw new Error('source identity');
  if (sha256(bytes) !== row.sha256) throw new Error('source drift');
  return {
    root: row.root,
    dest: row.dest,
    bytes,
    sha256: row.sha256,
    immutable: IMMUTABLE.test(row.dest),
  };
}

function journalPath(custodyDir) {
  return path.join(custodyDir, 'journal.json');
}

function generationOf(files) {
  return sha256(Buffer.from(JSON.stringify(files.map((row) => [row.root, row.dest, row.installedSha, row.previousSha]))));
}

function directoryIdentity(dir) {
  let link;
  try {
    link = fs.lstatSync(dir);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('destination root rejected');
    throw error;
  }
  if (link.isSymbolicLink() || !link.isDirectory()) throw new Error('destination symlink');
  return { dev: link.dev, ino: link.ino };
}

function writeJournal(custodyDir, journal) {
  const bytes = Buffer.from(JSON.stringify(journal));
  const tmp = rawExclusiveTemp(custodyDir);
  try {
    fs.writeSync(tmp.fd, bytes);
    fs.fsyncSync(tmp.fd);
    fs.closeSync(tmp.fd);
    tmp.fd = null;
    fs.renameSync(tmp.path, journalPath(custodyDir));
    fsyncDir(custodyDir);
  } catch (error) {
    if (tmp.fd != null) fs.closeSync(tmp.fd);
    try {
      const link = fs.lstatSync(tmp.path);
      if (link.isFile() && !link.isSymbolicLink() && link.dev === tmp.dev && link.ino === tmp.ino) fs.unlinkSync(tmp.path);
    } catch { /* already renamed */ }
    throw error;
  }
}

function readJournal(custodyDir) {
  let bytes;
  try {
    bytes = readFileNoFollow(journalPath(custodyDir)).bytes;
  } catch (error) {
    throw new Error(`journal rejected (${error.code || error.message})`);
  }
  let journal;
  try {
    journal = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('journal rejected');
  }
  if (!journal || journal.version !== 3 || journal.kind !== 'v232-workspace' || !/^[0-9a-f]{32}$/.test(journal.transactionId || '')) {
    throw new Error('journal rejected');
  }
  if (!isSha(journal.generation)) throw new Error('stale journal');
  const docroot = journal.identity && journal.identity.docroot;
  const roots = journal.identity && journal.identity.roots;
  if (!docroot || !Number.isInteger(docroot.dev) || !Number.isInteger(docroot.ino) || !roots || !roots.status || !roots.dashboard) {
    throw new Error('journal rejected');
  }
  if (!Array.isArray(journal.files) || journal.files.length < 1 || journal.files.length > 64) throw new Error('journal rejected');
  const seen = new Set();
  journal.files.forEach((row, index) => {
    if (!row || row.index !== index || !ROOTS.has(row.root) || typeof row.dest !== 'string' || !DEST_NAME.test(row.dest)) {
      throw new Error('journal rejected');
    }
    const key = `${row.root}/${row.dest}`;
    if (seen.has(key)) throw new Error('duplicate destination');
    seen.add(key);
    if (typeof row.hadPreimage !== 'boolean' || typeof row.immutable !== 'boolean' || !isSha(row.installedSha)) {
      throw new Error('journal rejected');
    }
    if (row.hadPreimage ? !isSha(row.previousSha) : row.previousSha !== null) throw new Error('journal rejected');
    if (!['pending', 'installed', 'restored'].includes(row.state)) throw new Error('journal rejected');
  });
  if (journal.generation !== generationOf(journal.files)) throw new Error('stale journal');
  return journal;
}

function assertIdentity(journal, docroot) {
  const root = directoryIdentity(docroot);
  if (root.dev !== journal.identity.docroot.dev || root.ino !== journal.identity.docroot.ino) throw new Error('identity drift');
  for (const name of ['status', 'dashboard']) {
    const got = directoryIdentity(path.join(docroot, name));
    const want = journal.identity.roots[name];
    if (!want || got.dev !== want.dev || got.ino !== want.ino) throw new Error('identity drift');
  }
}

function metaFromInfo(info) {
  return {
    uid: info.uid,
    gid: info.gid,
    mode: info.mode,
    flags: info.flags,
    acl: info.acl,
    xattrs: info.xattrs,
  };
}

function defaultMeta() {
  return {
    uid: process.getuid(),
    gid: process.getgid(),
    mode: 0o644,
    flags: 0,
    acl: null,
    xattrs: {},
  };
}

function probeMetadata(custodyDir, spec) {
  const tmp = rawExclusiveTemp(custodyDir);
  try {
    fs.fchmodSync(tmp.fd, spec.mode);
    try {
      fs.fchownSync(tmp.fd, spec.uid, spec.gid);
    } catch (error) {
      throw new Error(`metadata uncopyable: owner (${error.code || error.message})`);
    }
    fs.closeSync(tmp.fd);
    tmp.fd = null;
    if (spec.acl != null) writeAcl(tmp.path, spec.acl);
    writeXattrs(tmp.path, spec.xattrs);
    writeFlags(tmp.path, spec.flags);
    const st = fs.statSync(tmp.path);
    const copied = {
      uid: st.uid,
      gid: st.gid,
      mode: st.mode & 0o777,
      flags: readFlags(tmp.path),
      acl: readAcl(tmp.path),
      xattrs: readXattrs(tmp.path),
    };
    if (!metadataEqual(copied, spec)) throw new Error('metadata uncopyable: probe');
  } finally {
    if (tmp.fd != null) {
      try { fs.closeSync(tmp.fd); } catch { /* closed */ }
    }
    try {
      const link = fs.lstatSync(tmp.path);
      if (link.isFile() && link.dev === tmp.dev && link.ino === tmp.ino) fs.unlinkSync(tmp.path);
    } catch { /* already gone */ }
  }
}

function look(dir, name) {
  const file = path.join(dir, name);
  let link;
  try {
    link = fs.lstatSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (link.isSymbolicLink()) throw new Error('destination symlink');
  if (!link.isFile()) throw new Error('destination nonregular');
  if (link.nlink !== 1) throw new Error('destination hardlink');
  return inspectFile(dir, name);
}

function preflight(root, rows) {
  const seen = new Set();
  return rows.map((row, index) => {
    const key = `${row.root}/${row.dest}`;
    if (seen.has(key)) throw new Error('duplicate destination');
    seen.add(key);
    directoryIdentity(path.join(root, row.root));
    const info = look(path.join(root, row.root), row.dest);
    return {
      index,
      root: row.root,
      dest: row.dest,
      bytes: row.bytes,
      installedSha: row.sha256,
      immutable: row.immutable,
      hadPreimage: Boolean(info),
      previousSha: info ? info.sha : null,
      meta: info ? metaFromInfo(info) : null,
    };
  });
}

function storePreimage(custodyDir, index, bytes) {
  const tmp = rawExclusiveTemp(custodyDir);
  try {
    fs.writeSync(tmp.fd, bytes);
    fs.fsyncSync(tmp.fd);
    fs.fchmodSync(tmp.fd, 0o600);
    fs.closeSync(tmp.fd);
    tmp.fd = null;
    fs.renameSync(tmp.path, path.join(custodyDir, `${index}.preimage`));
    fsyncDir(custodyDir);
  } catch (error) {
    if (tmp.fd != null) fs.closeSync(tmp.fd);
    try {
      const link = fs.lstatSync(tmp.path);
      if (link.isFile() && link.dev === tmp.dev && link.ino === tmp.ino) fs.unlinkSync(tmp.path);
    } catch { /* already gone */ }
    throw error;
  }
}

function commitFile(dir, name, bytes, meta) {
  const tmp = rawExclusiveTemp(dir);
  try {
    fs.writeSync(tmp.fd, bytes);
    fs.fsyncSync(tmp.fd);
    fs.fchmodSync(tmp.fd, meta.mode);
    try {
      fs.fchownSync(tmp.fd, meta.uid, meta.gid);
    } catch (error) {
      throw new Error(`metadata uncopyable: owner ${name} (${error.code || error.message})`);
    }
    fs.closeSync(tmp.fd);
    tmp.fd = null;
    if (meta.acl != null) writeAcl(tmp.path, meta.acl);
    writeXattrs(tmp.path, meta.xattrs);
    writeFlags(tmp.path, meta.flags);
    const wrote = readFileNoFollow(tmp.path);
    const copied = {
      uid: wrote.stat.uid,
      gid: wrote.stat.gid,
      mode: wrote.stat.mode & 0o777,
      flags: readFlags(tmp.path),
      acl: readAcl(tmp.path),
      xattrs: readXattrs(tmp.path),
    };
    if (!wrote.bytes.equals(bytes) || wrote.stat.nlink !== 1 || !metadataEqual(copied, meta)) {
      throw new Error(`metadata uncopyable:${name}`);
    }
    fs.renameSync(tmp.path, path.join(dir, name));
    fsyncDir(dir);
    const after = look(dir, name);
    if (!after || after.sha !== sha256(bytes) || !metadataEqual(after, meta)) {
      throw new Error(`metadata uncopyable:${name}`);
    }
  } catch (error) {
    if (tmp.fd != null) {
      try { fs.closeSync(tmp.fd); } catch { /* closed */ }
    }
    try {
      const link = fs.lstatSync(tmp.path);
      if (link.isFile() && !link.isSymbolicLink() && link.dev === tmp.dev && link.ino === tmp.ino) fs.unlinkSync(tmp.path);
    } catch { /* already gone */ }
    throw error;
  }
}

function classify(docroot, row) {
  const dir = path.join(docroot, row.root);
  let link;
  try {
    link = fs.lstatSync(path.join(dir, row.dest));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (row.hadPreimage) throw new Error('destination drift');
    return 'absent';
  }
  if (link.isSymbolicLink()) throw new Error('destination symlink');
  if (!link.isFile()) throw new Error('destination nonregular');
  if (link.nlink !== 1) throw new Error('destination hardlink');
  const info = inspectFile(dir, row.dest);
  if (row.hadPreimage && info.sha === row.previousSha) return 'previous';
  if (info.sha === row.installedSha) return 'installed';
  throw new Error('destination drift');
}

function planInverse(docroot, journal) {
  return journal.files.map((row) => {
    const state = classify(docroot, row);
    if (row.hadPreimage) {
      if (state === 'previous') return { row, op: 'keep' };
      if (state === 'installed') return { row, op: 'restore' };
    } else if (row.immutable) {
      if (state === 'absent' || state === 'installed') return { row, op: 'retain' };
    } else if (state === 'absent') return { row, op: 'keep' };
    else if (state === 'installed') return { row, op: 'unlink' };
    throw new Error('destination drift');
  });
}

function guarded(docroot, custodyDir) {
  const link = fs.lstatSync(docroot);
  if (link.isSymbolicLink()) throw new Error('destination symlink');
  const root = assertIsolated(docroot);
  const custody = assertCustody(custodyDir, path.join(root, 'status'), root);
  return { root, custody };
}

function rollbackWorkspace(docroot, custodyDir) {
  const { root, custody } = guarded(docroot, custodyDir);
  let journalLink;
  try {
    journalLink = fs.lstatSync(journalPath(custody));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('journal rejected');
    throw error;
  }
  if (journalLink.isSymbolicLink() || !journalLink.isFile()) throw new Error('journal rejected');
  const journal = readJournal(custody);
  assertIdentity(journal, root);
  const actions = planInverse(root, journal);
  for (const action of actions) {
    if (action.op === 'restore') {
      if (!action.row.meta) throw new Error('metadata uncopyable: missing');
      const preimage = readFileNoFollow(path.join(custody, `${action.row.index}.preimage`));
      if (sha256(preimage.bytes) !== action.row.previousSha) throw new Error('custody drift');
      // Use the exact bytes validated before the first destination mutation.
      action.preimageBytes = preimage.bytes;
      probeMetadata(custody, action.row.meta);
    }
  }
  for (const action of [...actions].reverse()) {
    const { row, op } = action;
    const dir = path.join(root, row.root);
    if (op === 'restore') {
      if (classify(root, row) !== 'installed') throw new Error('destination drift');
      commitFile(dir, row.dest, action.preimageBytes, row.meta);
      row.state = 'restored';
    } else if (op === 'unlink') {
      if (classify(root, row) !== 'installed') throw new Error('destination drift');
      fs.unlinkSync(path.join(dir, row.dest));
      row.state = 'restored';
    }
  }
  writeJournal(custody, journal);
  return root;
}

function sweepTemps(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  for (const name of names) {
    if (!TEMP_NAME.test(name)) continue;
    const file = path.join(dir, name);
    let link;
    try {
      link = fs.lstatSync(file);
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    if (link.isSymbolicLink() || !link.isFile() || link.nlink !== 1) continue;
    fs.unlinkSync(file);
  }
}

function recoverWorkspace(docroot, custodyDir) {
  const { root, custody } = guarded(docroot, custodyDir);
  const journal = readJournal(custody);
  assertIdentity(journal, root);
  sweepTemps(custody);
  sweepTemps(path.join(root, 'status'));
  sweepTemps(path.join(root, 'dashboard'));
  for (const row of journal.files) {
    const state = classify(root, row);
    row.state = state === 'installed' ? 'installed' : 'pending';
  }
  writeJournal(custody, journal);
  return rollbackWorkspace(root, custody);
}

function installWorkspace({ docroot, custodyDir, destinations } = {}) {
  if (!Array.isArray(destinations) || destinations.length < 1 || destinations.length > 64) {
    throw new Error('destination rejected');
  }
  const { root, custody } = guarded(docroot, custodyDir);
  directoryIdentity(path.join(root, 'status'));
  directoryIdentity(path.join(root, 'dashboard'));
  const rows = destinations.map(validate);
  const planned = preflight(root, rows);
  for (const row of planned) {
    if (row.meta) probeMetadata(custody, row.meta);
  }
  const files = planned.map((row) => ({
    index: row.index,
    root: row.root,
    dest: row.dest,
    hadPreimage: row.hadPreimage,
    previousSha: row.previousSha,
    installedSha: row.installedSha,
    immutable: row.immutable,
    meta: row.meta,
    state: 'pending',
  }));
  const journal = {
    version: 3,
    kind: 'v232-workspace',
    transactionId: crypto.randomBytes(16).toString('hex'),
    generation: generationOf(files),
    identity: {
      docroot: directoryIdentity(root),
      roots: {
        status: directoryIdentity(path.join(root, 'status')),
        dashboard: directoryIdentity(path.join(root, 'dashboard')),
      },
    },
    files,
    temps: [],
  };
  for (const row of planned) {
    if (!row.hadPreimage) continue;
    const current = readFileNoFollow(path.join(root, row.root, row.dest));
    if (sha256(current.bytes) !== row.previousSha) throw new Error('destination drift');
    storePreimage(custody, row.index, current.bytes);
  }
  writeJournal(custody, journal);
  try {
    files.forEach((row, index) => {
      assertIdentity(journal, root);
      const before = classify(root, row);
      if (row.hadPreimage && before !== 'previous') throw new Error('destination drift');
      if (!row.hadPreimage && before !== 'absent') throw new Error('destination drift');
      const meta = row.meta || defaultMeta();
      commitFile(path.join(root, row.root), row.dest, planned[index].bytes, meta);
      killAt(`renamed:${index}`);
      row.state = 'installed';
      if (!row.meta) row.meta = meta;
      writeJournal(custody, journal);
      killAt(`journaled:${index}`);
      crashAt(`after:${index}`);
    });
  } catch (error) {
    rollbackWorkspace(root, custody);
    throw error;
  }
  return { installed: files.length, productionChangeAuthorized: false, generation: journal.generation };
}

function loadSpec(file) {
  const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!spec || !Array.isArray(spec.destinations)) throw new Error('destination rejected');
  spec.destinations = spec.destinations.map((row) => ({
    root: row.root,
    dest: row.dest,
    sha256: row.sha256,
    bytes: Buffer.from(row.bytesBase64, 'base64'),
  }));
  return spec;
}

module.exports = { installWorkspace, rollbackWorkspace, recoverWorkspace, validate };

if (require.main === module) {
  const [command, specFile] = process.argv.slice(2);
  if (!command || !specFile) {
    console.error('fixture installer; pass install, recover, or rollback and a spec');
    process.exitCode = 1;
  } else {
    try {
      const spec = loadSpec(specFile);
      if (command === 'install') installWorkspace(spec);
      else if (command === 'recover') recoverWorkspace(spec.docroot, spec.custodyDir);
      else if (command === 'rollback') rollbackWorkspace(spec.docroot, spec.custodyDir);
      else throw new Error('fixture installer');
    } catch (error) {
      console.error(error && error.message ? error.message : error);
      process.exitCode = 1;
    }
  }
}
