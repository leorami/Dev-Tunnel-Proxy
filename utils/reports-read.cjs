'use strict';

const fs = require('node:fs');
const path = require('node:path');

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/;
const ALIASES = new Set(['health-latest.json', 'health-latest.md', 'scan-apps-latest.json']);
const OPEN_READ = fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;
const OBSERVED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const HEALTH_STATUS = new Set(['ok', 'error', 'warn']);

function kindOf(name) {
  if (/^health-.+\.json$/.test(name)) return 'health-json';
  if (/^health-.+\.md$/.test(name)) return 'health-md';
  if (/^scan-apps-.+\.json$/.test(name)) return 'scan-apps';
  return 'other';
}

function deny(error) {
  return { ok: false, error };
}

function sameIdentity(left, right) {
  return !!left && !!right && left.dev === right.dev && left.ino === right.ino && left.isFile();
}

function sameObservedFile(left, right) {
  return sameIdentity(left, right)
    && left.size === right.size
    && left.mtimeMs === right.mtimeMs
    && left.ctimeMs === right.ctimeMs;
}

function readReport({ reportsDir, name, maxBytes }) {
  const limit = Number(maxBytes);
  if (!Number.isSafeInteger(limit) || limit < 1) return deny('report_limit_rejected');
  if (typeof name !== 'string' || !NAME_RE.test(name) || name !== path.basename(name) || ALIASES.has(name)) {
    return deny('report_name_rejected');
  }
  let root;
  try {
    root = fs.realpathSync(reportsDir);
  } catch {
    return deny('report_not_found');
  }
  const target = path.resolve(root, name);
  if (path.dirname(target) !== root) return deny('report_name_rejected');
  let stat;
  try {
    stat = fs.lstatSync(target);
  } catch {
    return deny('report_not_found');
  }
  if (stat.isSymbolicLink() || !stat.isFile()) return deny('report_not_file');
  if (stat.size > limit) return deny('report_too_large');
  let fd;
  try {
    fd = fs.openSync(target, OPEN_READ);
    const opened = fs.fstatSync(fd);
    if (!sameIdentity(opened, stat)) return deny('report_changed');
    if (opened.size > limit) return deny('report_too_large');
    if (!sameObservedFile(opened, stat)) return deny('report_changed');
    const toRead = Math.min(opened.size, limit + 1);
    const buf = Buffer.alloc(toRead);
    let offset = 0;
    while (offset < toRead) {
      let n;
      try {
        n = fs.readSync(fd, buf, offset, toRead - offset, offset);
      } catch (error) {
        if (error && (error.code === 'EAGAIN' || error.code === 'EWOULDBLOCK')) return deny('report_not_file');
        return deny('report_unreadable');
      }
      if (n === 0) break;
      offset += n;
    }
    const after = fs.fstatSync(fd);
    if (!sameObservedFile(after, opened)) return deny('report_changed');
    if (offset > limit) return deny('report_too_large');
    const text = buf.subarray(0, offset).toString('utf8');
    return {
      ok: true,
      name,
      kind: kindOf(name),
      text,
      truncated: false,
      mtimeMs: opened.mtimeMs,
      fileModifiedMs: opened.mtimeMs,
      observedAt: observedAt(text),
    };
  } catch (error) {
    if (error && (error.code === 'ELOOP' || error.code === 'EAGAIN' || error.code === 'ENXIO' || error.code === 'EWOULDBLOCK')) {
      return deny('report_not_file');
    }
    return deny('report_unreadable');
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* the descriptor is already closed */ }
    }
  }
}

function observedAt(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  return typeof data.generatedAt === 'string' && OBSERVED_AT.test(data.generatedAt) && !Number.isNaN(Date.parse(data.generatedAt))
    ? data.generatedAt
    : null;
}

function parsed(item) {
  if (!item || typeof item.name !== 'string' || typeof item.text !== 'string') {
    return { available: false, reason: 'comparison unavailable: the report could not be read' };
  }
  let data;
  try {
    data = JSON.parse(item.text);
  } catch {
    return { available: false, reason: 'comparison unavailable: the report is not readable JSON' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { available: false, reason: 'comparison unavailable: the report has no observation object' };
  }
  return { available: true, kind: kindOf(item.name), data };
}

function timeOf(data) {
  return typeof data.generatedAt === 'string' && OBSERVED_AT.test(data.generatedAt) && !Number.isNaN(Date.parse(data.generatedAt))
    ? data.generatedAt
    : null;
}

function targetOf(data) {
  return typeof data.target === 'string' && data.target.trim() && data.target.length <= 300 ? data.target : null;
}

function compareReports(left, right) {
  const a = parsed(left);
  const b = parsed(right);
  if (!a.available) return a;
  if (!b.available) return b;
  if (a.kind === 'other' || a.kind !== b.kind) {
    return { available: false, reason: 'comparison unavailable: reports are not like-for-like' };
  }
  const timeA = timeOf(a.data);
  const timeB = timeOf(b.data);
  const targetA = targetOf(a.data);
  const targetB = targetOf(b.data);
  if (!timeA || !timeB) {
    return { available: false, reason: 'comparison unavailable: observation time was not reported' };
  }
  if (!targetA || !targetB) {
    return { available: false, reason: 'comparison unavailable: target was not reported' };
  }
  const fields = {};
  if (a.kind === 'health-json') {
    if (!HEALTH_STATUS.has(a.data.status) || !HEALTH_STATUS.has(b.data.status)) {
      return { available: false, reason: 'comparison unavailable: status was not reported' };
    }
    fields.status = { left: a.data.status, right: b.data.status, label: 'Status' };
  }
  return {
    available: true,
    kind: a.kind,
    targets: [targetA, targetB],
    times: [timeA, timeB],
    fields,
    distinctTargets: targetA !== targetB,
    distinctTimes: timeA !== timeB,
    pairs: [
      { label: 'Target', left: targetA, right: targetB },
      { label: 'Observed at', left: timeA, right: timeB },
    ],
  };
}

module.exports = { readReport, compareReports, kindOf };
