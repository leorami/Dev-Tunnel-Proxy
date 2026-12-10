/*
  Dev Tunnel Proxy: Notifications API

  Purpose
  - Persist per-route notification configuration to ./.artifacts/route-notifications.json
  - Keep dependencies at zero: this uses Node's built-in HTTP server

  Endpoints
  - GET  /devproxy/api/notifications
  - POST /devproxy/api/notifications

  Notes
  - Authentication is intentionally not handled here. Nginx should proxy this
    behind the same auth controls as other /devproxy/api/* endpoints.
*/

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('node:crypto');

const PORT = Number(process.env.NOTIFICATIONS_API_PORT || 3002);
const ARTIFACT_DIR = process.env.NOTIFICATIONS_ARTIFACT_DIR || path.join(process.cwd(), '.artifacts');
const STORE_PATH = process.env.NOTIFICATIONS_STORE_PATH || path.join(ARTIFACT_DIR, 'route-notifications.json');

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

function validStore(value) {
  if (!isRecord(value) || !isRecord(value.routes)) return false;
  return Object.values(value.routes).every(bucket => isRecord(bucket) &&
    (!Object.prototype.hasOwnProperty.call(bucket, 'notifications') ||
      (Array.isArray(bucket.notifications) && bucket.notifications.every(isRecord))));
}

const ABSENT_REVISION = '"pierloom-absent"';

function storeRevision(raw) {
  return '"pierloom-' + crypto.createHash('sha256').update(raw).digest('hex') + '"';
}

function serializeStore(store) {
  return JSON.stringify(store, null, 2) + '\n';
}

function readStore() {
  let fd, raw;
  try {
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    if (!O_NOFOLLOW || !O_NONBLOCK) throw new Error('Unsupported store access');
    fd = fs.openSync(STORE_PATH, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  } catch (error) {
    if (error.code === 'ENOENT') return {state:'absent', store:{routes:{}}, revision:ABSENT_REVISION};
    throw new Error('Notification store unavailable');
  }
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error('Invalid store definition');
    raw = fs.readFileSync(fd);
  } catch {
    throw new Error('Notification store unavailable');
  } finally {
    try { fs.closeSync(fd); } catch { throw new Error('Notification store unavailable'); }
  }
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
    const store = JSON.parse(decoded);
    if (!validStore(store)) throw new Error('Invalid store');
    return {state:'present', store, revision:storeRevision(raw)};
  } catch {
    throw new Error('Notification store unavailable');
  }
}

function writeStore(obj, expectedRevision) {
  if (!validStore(obj)) throw Object.assign(new Error('Invalid notification store'), {status:400});
  // Legacy clients do not send If-Match yet. Conditional clients must bind
  // their exact reviewed content to this synchronous single-process writer.
  if (expectedRevision !== undefined && (typeof expectedRevision !== 'string' ||
      !/^"pierloom-(?:absent|[a-f0-9]{64})"$/.test(expectedRevision))) {
    throw Object.assign(new Error('Invalid store revision'), {status:400});
  }
  const observed = readStore();
  if (expectedRevision !== undefined && expectedRevision !== observed.revision) {
    throw Object.assign(new Error('Notification store revision changed'), {status:412});
  }
  let existing = null;
  try {
    existing = fs.lstatSync(STORE_PATH);
    if (!existing.isFile() || observed.state !== 'present') throw new Error('Inconsistent store');
  } catch (error) {
    if (error.code !== 'ENOENT' || observed.state !== 'absent') {
      throw new Error('Notification store unavailable');
    }
  }
  const dir = path.dirname(STORE_PATH);
  ensureDir(dir);
  const staged = path.join(dir, '.' + path.basename(STORE_PATH) + '.' + crypto.randomBytes(16).toString('hex') + '.tmp');
  let fd = null, owned = false;
  try {
    fd = fs.openSync(staged, 'wx', 0o600);
    owned = true;
    if (existing) {
      const created = fs.fstatSync(fd);
      if (created.uid !== existing.uid || created.gid !== existing.gid) fs.fchownSync(fd, existing.uid, existing.gid);
    }
    fs.writeFileSync(fd, serializeStore(obj), 'utf8');
    if (existing) fs.fchmodSync(fd, existing.mode & 0o777);
    fs.fsyncSync(fd);
    const closing = fd;
    fd = null;
    fs.closeSync(closing);
    fs.renameSync(staged, STORE_PATH);
    owned = false;
    return obj;
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} }
    if (owned) { try { fs.unlinkSync(staged); } catch {} }
  }
}

function sendJson(res, status, obj, evidence = {}) {
  const body = JSON.stringify(obj ?? null);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...evidence,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    let buf = '', bytes = 0, settled = false;
    function fail(error) {
      if (settled) return;
      settled = true;
      buf = '';
      reject(error);
    }
    function invalidEncoding() {
      fail(Object.assign(new Error('Invalid UTF-8'), { status: 400 }));
    }
    req.on('data', (chunk) => {
      if (settled) return;
      const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += data.length;
      if (bytes > 2_000_000) {
        fail(Object.assign(new Error('Payload too large'), { status: 413 }));
        return;
      }
      try {
        buf += decoder.decode(data, { stream: true });
      } catch {
        invalidEncoding();
      }
    });
    req.on('end', () => {
      if (settled) return;
      try {
        buf += decoder.decode();
      } catch {
        invalidEncoding();
        return;
      }
      settled = true;
      resolve(buf);
    });
    req.on('error', fail);
    req.on('aborted', () => fail(Object.assign(new Error('Request aborted'), { status: 400 })));
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');

    if (url.pathname === '/devproxy/api/notifications') {
      if (req.method === 'GET') {
        const observed = readStore();
        return sendJson(res, 200, observed.store, {'X-Pierloom-Store-State': observed.state, ETag: observed.revision});
      }

      if (req.method === 'POST') {
        const raw = await readBody(req);
        let payload;
        try { payload = raw ? JSON.parse(raw) : {}; } catch (_) {
          return sendJson(res, 400, { error: 'Invalid JSON' });
        }
        const stored = writeStore(payload, req.headers['if-match']);
        return sendJson(res, 200, stored, {'X-Pierloom-Store-State':'present', ETag:storeRevision(serializeStore(stored))});
      }

      res.writeHead(405, { 'Allow': 'GET, POST' });
      return res.end();
    }

    if (url.pathname === '/devproxy/api/notifications/health') {
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    if (err?.status === 400) return sendJson(res, 400, { error: 'Invalid notification store or revision' });
    if (err?.status === 412) return sendJson(res, 412, { error: 'Notification store revision changed' });
    if (err?.status === 413) return sendJson(res, 413, { error: 'Notification payload too large' }, { Connection: 'close' });
    return sendJson(res, 500, { error: 'Notification store unavailable' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[notificationsAPI] listening on :${PORT}`);
  console.log(`[notificationsAPI] store: ${STORE_PATH}`);
});
