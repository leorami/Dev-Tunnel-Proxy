'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../..');
const IMAGE = 'nginx:1.26.3-alpine';

function locationBlock(source, header) {
  const start = source.indexOf(header);
  assert.notEqual(start, -1, header);
  let depth = 0;
  let started = false;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === '{') { depth += 1; started = true; }
    else if (source[index] === '}') {
      depth -= 1;
      if (started && depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error('unclosed ' + header);
}

function port() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const chosen = server.address().port;
      server.close((error) => error ? reject(error) : resolve(chosen));
    });
  });
}

function call(target, method, options = {}) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (options.cookie) headers.Cookie = options.cookie;
    if (options.ifMatch) headers['If-Match'] = options.ifMatch;
    if (options.body != null) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(options.body);
    }
    const request = http.request({
      host: '127.0.0.1', port: target, path: '/devproxy/api/notifications', method, headers,
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode,
        etag: response.headers.etag || null,
        state: response.headers['x-pierloom-store-state'] || null,
        location: response.headers.location || null,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    request.on('error', reject);
    request.end(options.body);
  });
}

test('nginx passes the notification revision through the actual location and still redirects anonymous callers', { timeout: 70000 }, async () => {
  const image = spawnSync('docker', ['image', 'inspect', IMAGE], { encoding: 'utf8', timeout: 15000 });
  assert.equal(image.status, 0, 'pinned nginx image must exist');
  const source = fs.readFileSync(path.join(ROOT, 'config/default.conf'), 'utf8');
  const block = locationBlock(source, '  location = /devproxy/api/notifications {');
  assert.match(block, /auth_request \/admin\/check;/);
  assert.match(block, /proxy_pass http:\/\/notifications_api_upstream\/devproxy\/api\/notifications;/);
  assert.match(block, /error_page 401 = @login_redirect;/);
  const apiPort = await port();
  const nginxPort = await port();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pierloom-nginx-notifications-'));
  const store = path.join(directory, 'route-notifications.json');
  const api = spawn(process.execPath, ['utils/notificationsAPI.js'], {
    cwd: ROOT,
    env: { ...process.env, NOTIFICATIONS_API_PORT: String(apiPort), NOTIFICATIONS_STORE_PATH: store, NOTIFICATIONS_ARTIFACT_DIR: directory },
    stdio: 'ignore',
  });
  const name = `pierloom-notifications-nginx-${process.pid}`;
  const config = [
    'events { worker_connections 64; }',
    'http {',
    '  upstream notifications_api_upstream {',
    `    server host.docker.internal:${apiPort};`,
    '  }',
    '  server {',
    '    listen 8080;',
    '    location = /admin/check {',
    '      internal;',
    '      if ($http_cookie ~* "owner=1") { return 200; }',
    '      return 401;',
    '    }',
    '    location @login_redirect { return 302 /admin/login?redirect=$request_uri; }',
    '    location @api_unavailable { default_type application/json; return 503 \'{"error":"unavailable"}\'; }',
    block,
    '  }',
    '}',
    '',
  ].join('\n');
  const configPath = path.join(directory, 'nginx.conf');
  fs.writeFileSync(configPath, config, { mode: 0o600 });
  const nginx = spawn('docker', [
    'run', '--rm', '--name', name, '--entrypoint', 'nginx',
    '--add-host', 'host.docker.internal:host-gateway',
    '-p', `127.0.0.1:${nginxPort}:8080`,
    '-v', `${configPath}:/etc/nginx/nginx.conf:ro`,
    IMAGE, '-g', 'daemon off;',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let errors = '';
  nginx.stderr.on('data', (chunk) => { errors = (errors + String(chunk)).slice(-2000); });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (nginx.exitCode != null) break;
      try {
        const probe = await call(nginxPort, 'GET');
        if (probe.status === 302) { ready = true; break; }
      } catch { /* nginx still binding */ }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, errors);
    const anonymous = await call(nginxPort, 'GET');
    assert.equal(anonymous.status, 302);
    assert.match(anonymous.location, /\/admin\/login\?redirect=\/devproxy\/api\/notifications$/);
    const absent = await call(nginxPort, 'GET', { cookie: 'owner=1' });
    assert.equal(absent.status, 200);
    assert.equal(absent.state, 'absent');
    assert.equal(absent.etag, '"pierloom-absent"');
    assert.deepEqual(JSON.parse(absent.body), { routes: {} });
    const created = await call(nginxPort, 'POST', {
      cookie: 'owner=1',
      ifMatch: absent.etag,
      body: JSON.stringify({ routes: { sample: { notifications: [{ id: 'rule', enabled: true }] } } }),
    });
    assert.equal(created.status, 200);
    assert.equal(created.state, 'present');
    assert.match(created.etag, /^"pierloom-[a-f0-9]{64}"$/);
    assert.notEqual(created.etag, absent.etag);
    const stale = await call(nginxPort, 'POST', {
      cookie: 'owner=1',
      ifMatch: absent.etag,
      body: JSON.stringify({ routes: {} }),
    });
    assert.equal(stale.status, 412);
    const malformed = await call(nginxPort, 'POST', {
      cookie: 'owner=1',
      ifMatch: '*',
      body: JSON.stringify({ routes: {} }),
    });
    assert.equal(malformed.status, 400);
  } finally {
    spawnSync('docker', ['rm', '-f', name], { timeout: 10000 });
    if (api.exitCode == null) api.kill();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
