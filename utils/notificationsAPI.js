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

const PORT = Number(process.env.NOTIFICATIONS_API_PORT || 3002);
const ARTIFACT_DIR = process.env.NOTIFICATIONS_ARTIFACT_DIR || path.join(process.cwd(), '.artifacts');
const STORE_PATH = process.env.NOTIFICATIONS_STORE_PATH || path.join(ARTIFACT_DIR, 'route-notifications.json');

function ensureDir(p) {
  try { fs.mkdirSync(p, { recursive: true }); } catch (_) {}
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

function readStore() {
  let raw;
  try {
    raw = fs.readFileSync(STORE_PATH, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {state:'absent', store:{routes:{}}};
    throw new Error('Notification store unavailable');
  }
  try {
    const store = JSON.parse(raw);
    if (!validStore(store)) throw new Error('Invalid store');
    return {state:'present', store};
  } catch {
    throw new Error('Notification store unavailable');
  }
}

function writeStore(obj) {
  if (!validStore(obj)) throw Object.assign(new Error('Invalid notification store'), {status:400});
  // A corrupt or inaccessible prior store is not an empty baseline.
  // This is a read-before-write guard, not a revision-bound CAS.
  readStore();
  ensureDir(path.dirname(STORE_PATH));
  fs.writeFileSync(STORE_PATH, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  return obj;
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
    let buf = '';
    req.on('data', (chunk) => {
      buf += chunk;
      if (buf.length > 2_000_000) { // 2MB guard
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(buf));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');

    if (url.pathname === '/devproxy/api/notifications') {
      if (req.method === 'GET') {
        const observed = readStore();
        return sendJson(res, 200, observed.store, {'X-Pierloom-Store-State': observed.state});
      }

      if (req.method === 'POST') {
        const raw = await readBody(req);
        let payload;
        try { payload = raw ? JSON.parse(raw) : {}; } catch (_) {
          return sendJson(res, 400, { error: 'Invalid JSON' });
        }
        const stored = writeStore(payload);
        return sendJson(res, 200, stored);
      }

      res.writeHead(405, { 'Allow': 'GET, POST' });
      return res.end();
    }

    if (url.pathname === '/devproxy/api/notifications/health') {
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    if (err?.status === 400) return sendJson(res, 400, { error: 'Invalid notification store' });
    return sendJson(res, 500, { error: 'Notification store unavailable' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[notificationsAPI] listening on :${PORT}`);
  console.log(`[notificationsAPI] store: ${STORE_PATH}`);
});
