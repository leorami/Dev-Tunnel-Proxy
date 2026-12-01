'use strict';

// Fixture-only installer for the two static roots. It does not widen the
// three-document v216 installer and it refuses anything outside a temporary
// directory. Nothing here writes an owner bind or starts a service.

const fs = require('node:fs');
const path = require('node:path');
const { sha256, assertIsolated, assertCustody } = require('./v216-frontend-install.cjs');

const ROOTS = new Set(['status', 'dashboard']);

function validate(row) {
  if (!row || typeof row !== 'object' || !ROOTS.has(row.root)) throw new Error('destination root rejected');
  if (typeof row.dest !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/.test(row.dest)) {
    throw new Error('destination traversal');
  }
  const bytes = Buffer.isBuffer(row.bytes) ? row.bytes : null;
  if (!bytes || typeof row.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.sha256)) {
    throw new Error('source identity');
  }
  if (sha256(bytes) !== row.sha256) throw new Error('source drift');
  return { root: row.root, dest: row.dest, bytes, sha256: row.sha256 };
}

function journalPath(custodyDir) {
  return path.join(custodyDir, 'journal.json');
}

function readJournal(custodyDir) {
  const file = journalPath(custodyDir);
  if (!fs.existsSync(file)) return { files: [] };
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!parsed || !Array.isArray(parsed.files)) throw new Error('journal rejected');
  return parsed;
}

function rollbackWorkspace(docroot, custodyDir) {
  const root = assertIsolated(docroot);
  const custody = assertIsolated(custodyDir);
  const journal = readJournal(custody);
  for (const row of journal.files) {
    if (!ROOTS.has(row.root) || typeof row.dest !== 'string' || row.dest.includes('..')) throw new Error('journal rejected');
    const dest = path.join(root, row.root, row.dest);
    if (row.hadPreimage) {
      const preimage = fs.readFileSync(path.join(custody, `${row.index}.preimage`));
      fs.writeFileSync(dest, preimage, { mode: 0o644 });
    } else if (fs.existsSync(dest)) {
      fs.unlinkSync(dest);
    }
  }
  return root;
}

function installWorkspace({ docroot, custodyDir, destinations } = {}) {
  if (!Array.isArray(destinations) || destinations.length < 1 || destinations.length > 64) {
    throw new Error('destination rejected');
  }
  const link = fs.lstatSync(docroot);
  if (link.isSymbolicLink()) throw new Error('destination symlink');
  const root = assertIsolated(docroot);
  const custody = assertCustody(custodyDir, path.join(root, 'status'), root);
  const rows = destinations.map(validate);
  const journal = { files: [] };
  try {
    rows.forEach((row, index) => {
      const dir = path.join(root, row.root);
      const dirStat = fs.lstatSync(dir);
      if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) throw new Error('destination symlink');
      const dest = path.join(dir, row.dest);
      let hadPreimage = false;
      if (fs.existsSync(dest)) {
        const current = fs.lstatSync(dest);
        if (current.isSymbolicLink() || !current.isFile()) throw new Error('destination symlink');
        fs.writeFileSync(path.join(custody, `${index}.preimage`), fs.readFileSync(dest), { mode: 0o600, flag: 'wx' });
        hadPreimage = true;
      }
      journal.files.push({ index, root: row.root, dest: row.dest, hadPreimage });
      fs.writeFileSync(journalPath(custody), `${JSON.stringify(journal)}\n`, { mode: 0o600 });
      const tmp = path.join(dir, `.v231-${index}-${process.pid}.tmp`);
      fs.writeFileSync(tmp, row.bytes, { mode: 0o644, flag: 'wx' });
      fs.renameSync(tmp, dest);
      if (process.env.V231_CRASH_AT === `after:${index}`) throw new Error('partial crash');
    });
  } catch (error) {
    rollbackWorkspace(root, custody);
    throw error;
  }
  return { installed: rows.length, productionChangeAuthorized: false };
}

module.exports = { installWorkspace, rollbackWorkspace, validate };

if (require.main === module) {
  console.error('fixture installer; pass destinations from a test');
  process.exitCode = 1;
}
