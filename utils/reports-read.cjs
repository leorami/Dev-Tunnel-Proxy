'use strict';

const fs = require('node:fs');
const path = require('node:path');

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/;
const ALIASES = new Set(['health-latest.json', 'health-latest.md', 'scan-apps-latest.json']);

function kindOf(name) {
  if (/^health-.+\.json$/.test(name)) return 'health-json';
  if (/^health-.+\.md$/.test(name)) return 'health-md';
  if (/^scan-apps-.+\.json$/.test(name)) return 'scan-apps';
  return 'other';
}

function deny(error) {
  return { ok: false, error };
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
  let text;
  try {
    text = fs.readFileSync(target, 'utf8');
  } catch {
    return deny('report_unreadable');
  }
  return {
    ok: true,
    name,
    kind: kindOf(name),
    text,
    truncated: false,
    mtimeMs: stat.mtimeMs,
  };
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

function compareReports(left, right) {
  const a = parsed(left);
  const b = parsed(right);
  if (!a.available) return a;
  if (!b.available) return b;
  if (a.kind === 'other' || a.kind !== b.kind) {
    return { available: false, reason: 'comparison unavailable: reports are not like-for-like' };
  }
  const times = [a.data.generatedAt, b.data.generatedAt].filter((value) => typeof value === 'string');
  const targets = [a.data.target, b.data.target].filter((value) => typeof value === 'string');
  const fields = {};
  if (a.kind === 'health-json' && (a.data.status !== undefined || b.data.status !== undefined)) {
    fields.status = { left: a.data.status, right: b.data.status };
  }
  return { available: true, kind: a.kind, targets, times, fields };
}

module.exports = { readReport, compareReports, kindOf };
