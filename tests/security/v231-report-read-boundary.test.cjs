'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Readable } = require('node:stream');

const ROOT = path.resolve(__dirname, '../..');

function loadRead() {
  const file = path.join(ROOT, 'utils/reports-read.cjs');
  delete require.cache[require.resolve(file)];
  return require(file);
}

function withDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v231-reports-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('a symlink swapped in after the name check is not followed', () => {
  const { readReport } = loadRead();
  withDir((dir) => {
    const name = 'health-link.json';
    const file = path.join(dir, name);
    const secret = path.join(dir, 'secret.json');
    fs.writeFileSync(file, '{"status":"ok","generatedAt":"2026-01-02T03:04:05.000Z","target":"example.invalid"}');
    fs.writeFileSync(secret, 'SECRET-BYTES');
    const real = fs.lstatSync;
    fs.lstatSync = function patched(target, ...args) {
      const stat = real.call(fs, target, ...args);
      if (String(target).endsWith(`${path.sep}${name}`)) {
        fs.unlinkSync(file);
        fs.symlinkSync(secret, file);
      }
      return stat;
    };
    try {
      const result = readReport({ reportsDir: dir, name, maxBytes: 4096 });
      assert.equal(result.ok, false);
      assert.equal(JSON.stringify(result).includes('SECRET-BYTES'), false);
      assert.equal(JSON.stringify(result).includes(dir), false);
    } finally {
      fs.lstatSync = real;
    }
  });
});

test('a file replaced with a different inode is not returned as the checked report', () => {
  const { readReport } = loadRead();
  withDir((dir) => {
    const name = 'health-swap.json';
    const file = path.join(dir, name);
    fs.writeFileSync(file, '{"status":"ok","generatedAt":"2026-01-02T03:04:05.000Z","target":"example.invalid"}');
    const real = fs.lstatSync;
    fs.lstatSync = function patched(target, ...args) {
      const stat = real.call(fs, target, ...args);
      if (String(target).endsWith(`${path.sep}${name}`)) {
        fs.unlinkSync(file);
        fs.writeFileSync(file, 'REPLACED-SECRET');
      }
      return stat;
    };
    try {
      const result = readReport({ reportsDir: dir, name, maxBytes: 4096 });
      const encoded = JSON.stringify(result);
      assert.equal(encoded.includes('REPLACED-SECRET'), false);
      assert.equal(result.ok, false);
    } finally {
      fs.lstatSync = real;
    }
  });
});

test('growth after the size check cannot exceed the bound', () => {
  const { readReport } = loadRead();
  withDir((dir) => {
    const name = 'health-grow.json';
    const file = path.join(dir, name);
    fs.writeFileSync(file, '{"status":"ok"}');
    const real = fs.lstatSync;
    fs.lstatSync = function patched(target, ...args) {
      const stat = real.call(fs, target, ...args);
      if (String(target).endsWith(`${path.sep}${name}`)) fs.appendFileSync(file, 'x'.repeat(8000));
      return stat;
    };
    try {
      const result = readReport({ reportsDir: dir, name, maxBytes: 64 });
      assert.equal(result.ok, false);
      assert.equal(result.error, 'report_too_large');
      assert.equal(JSON.stringify(result).includes('xxxx'), false);
    } finally {
      fs.lstatSync = real;
    }
  });
});

test('a regular file replaced by a fifo does not block the reader', () => {
  const probe = `
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const { spawnSync } = require('node:child_process');
    const { readReport } = require(${JSON.stringify(path.join(ROOT, 'utils/reports-read.cjs'))});
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v231-fifo-'));
    const name = 'health-fifo.json';
    const file = path.join(dir, name);
    fs.writeFileSync(file, '{"status":"ok"}');
    const real = fs.lstatSync;
    fs.lstatSync = function patched(target, ...args) {
      const stat = real.call(fs, target, ...args);
      if (String(target).endsWith('/' + name)) {
        fs.unlinkSync(target);
        const made = spawnSync('mkfifo', [target]);
        if (made.status !== 0) process.exit(3);
      }
      return stat;
    };
    const result = readReport({ reportsDir: dir, name, maxBytes: 128 });
    fs.lstatSync = real;
    if (!result || result.ok !== false) process.exit(2);
    process.exit(0);
  `;
  const result = spawnSync(process.execPath, ['-e', probe], { timeout: 1500, encoding: 'utf8' });
  assert.equal(result.error && result.error.code, undefined);
  assert.equal(result.status, 0, result.stderr || result.stdout || 'probe failed');
});

test('empty or incomplete reports are not described as like-for-like', () => {
  const { compareReports } = loadRead();
  const empty = compareReports(
    { name: 'health-a.json', text: '{}' },
    { name: 'health-b.json', text: '{}' },
  );
  assert.equal(empty.available, false);
  assert.doesNotMatch(String(empty.reason), /Like-for-like|undefined/);
  const missing = compareReports(
    { name: 'health-a.json', text: '{"generatedAt":"2026-01-02T03:04:05.000Z","target":"example.invalid"}' },
    { name: 'health-b.json', text: '{"generatedAt":"2026-01-01T03:04:05.000Z","target":"example.invalid"}' },
  );
  assert.equal(missing.available, false);
  assert.match(missing.reason, /status/);
  assert.doesNotMatch(missing.reason, /undefined/);
  const distinct = compareReports(
    { name: 'health-a.json', text: '{"status":"ok","generatedAt":"2026-01-02T03:04:05.000Z","target":"left.invalid"}' },
    { name: 'health-b.json', text: '{"status":"error","generatedAt":"2026-01-01T03:04:05.000Z","target":"right.invalid"}' },
  );
  assert.equal(distinct.available, true);
  assert.equal(distinct.distinctTargets, true);
  assert.equal(distinct.distinctTimes, true);
  assert.equal(distinct.fields.status.left, 'ok');
  assert.equal(distinct.fields.status.right, 'error');
  assert.equal(distinct.pairs.some((pair) => pair.label === 'Target' && pair.left === 'left.invalid' && pair.right === 'right.invalid'), true);
});

test('a validated observation time is separate from file modification metadata', () => {
  const { readReport } = loadRead();
  withDir((dir) => {
    fs.writeFileSync(path.join(dir, 'health-a.json'), '{"status":"ok","generatedAt":"2026-01-02T03:04:05.000Z","target":"example.invalid"}');
    fs.writeFileSync(path.join(dir, 'health-b.json'), '{"status":"ok","target":"example.invalid"}');
    const timed = readReport({ reportsDir: dir, name: 'health-a.json', maxBytes: 4096 });
    assert.equal(timed.ok, true);
    assert.equal(timed.observedAt, '2026-01-02T03:04:05.000Z');
    assert.equal(typeof timed.fileModifiedMs, 'number');
    const untimed = readReport({ reportsDir: dir, name: 'health-b.json', maxBytes: 4096 });
    assert.equal(untimed.ok, true);
    assert.equal(untimed.observedAt, null);
  });
});

test('reports/read HTTP boundary requires authentication and does not echo a path', async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'v231-http-'));
  const password = crypto.randomBytes(24).toString('hex');
  const origin = 'https://fixture.invalid';
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    DEVPROXY_TRUSTED_ORIGINS: process.env.DEVPROXY_TRUSTED_ORIGINS,
  };
  try {
    fs.mkdirSync(path.join(scratch, 'utils'), { recursive: true });
    for (const entry of fs.readdirSync(path.join(ROOT, 'utils'), { withFileTypes: true })) {
      if (entry.isFile() && /\.(?:js|cjs|mjs)$/.test(entry.name)) {
        fs.copyFileSync(path.join(ROOT, 'utils', entry.name), path.join(scratch, 'utils', entry.name));
      }
    }
    fs.mkdirSync(path.join(scratch, '.artifacts', 'reports'), { recursive: true });
    fs.writeFileSync(
      path.join(scratch, '.artifacts', 'reports', 'health-a.json'),
      '{"status":"ok","generatedAt":"2026-01-02T03:04:05.000Z","target":"example.invalid"}',
    );
    process.env.NODE_ENV = 'production';
    process.env.ADMIN_PASSWORD = password;
    process.env.DEVPROXY_TRUSTED_ORIGINS = origin;
    const api = require(path.join(scratch, 'utils', 'proxyConfigAPI.js'));
    async function request(method, url, body, headers = {}) {
      const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
      Object.assign(req, { method, url, headers: { accept: 'application/json', host: 'fixture.invalid', ...headers } });
      let code;
      let responseHeaders;
      let text = '';
      let ended = false;
      const res = {
        writeHead(status, headersOut) { code = status; responseHeaders = headersOut; },
        end(chunk) { text = chunk == null ? text : String(chunk); ended = true; },
      };
      await api.handle(req, res);
      assert.equal(ended, true);
      return { code, headers: responseHeaders, body: text ? JSON.parse(text) : null, raw: text };
    }
    const anon = await request('GET', '/devproxy/api/reports/read?name=health-a.json');
    assert.equal(anon.code, 401);
    assert.equal(anon.raw.includes(scratch), false);
    const login = await request('POST', '/admin/login', { password }, { origin });
    assert.equal(login.code, 200);
    const cookie = login.headers['Set-Cookie'].split(';')[0];
    const read = await request('GET', '/devproxy/api/reports/read?name=health-a.json', undefined, { cookie, origin });
    assert.equal(read.code, 200);
    assert.equal(read.body.ok, true);
    assert.equal(read.body.name, 'health-a.json');
    assert.match(read.body.text, /example\.invalid/);
    assert.equal(JSON.stringify(read.body).includes(scratch), false);
    assert.equal(read.body.observedAt, '2026-01-02T03:04:05.000Z');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

/* Actual Reports handler excerpt, no filesystem deletion or live transport. */
function retentionFixture() {
  const html=fs.readFileSync(path.join(ROOT,'status/reports.html'),'utf8');
  const region=html.slice(html.indexOf('async function refreshReportList('),html.indexOf("document.getElementById('prune7').onclick"));
  const fields=new Map(), confirms=[], calls=[], requests=[], notices=[], selections=[], loads=[];
  const field=id=>{if(!fields.has(id)) fields.set(id,{disabled:false,textContent:'',setAttribute(){},classList:{add(){},remove(){}}});return fields.get(id);};
  const vm=require('node:vm');
  const context=vm.createContext({
    currentPage:1,selectedNames:['health-a.json'],selectedEpoch:0,
    document:{getElementById:field,querySelectorAll:()=>[]},
    window:{DTP:{config:{apiPath:s=>s},showDialog(opts){if(opts.type==='confirm')return new Promise(resolve=>confirms.push(resolve));notices.push(opts.message);return Promise.resolve();},showToast(s){notices.push(s);}}},
    api(endpoint,opts){calls.push({endpoint,opts});return new Promise((resolve,reject)=>requests.push({resolve,reject}));},
    load(page){loads.push(page);return Promise.resolve('populated');},
    refreshSelection(){selections.push('invalidated');return Promise.resolve();}
  });
  vm.runInContext(region,context);
  return {field,confirms,calls,requests,notices,selections,loads,run:()=>vm.runInContext("prune({olderThanDays:7},'Confirm','legacy success')",context)};
}
test('Reports retention permits only one confirmation and cancel sends no write', async()=>{
  const f=retentionFixture(), first=f.run(), second=f.run();
  assert.equal(f.confirms.length,1);
  f.confirms[0](false); await Promise.all([first,second]);
  assert.equal(f.calls.length,0);assert.equal(f.field('prune7').disabled,false);
});
test('Reports retention reports only the server deletion count, invalidates selection, and prevents duplicate in-flight writes',async()=>{
  const f=retentionFixture(), task=f.run();f.confirms[0](true);await new Promise(setImmediate); // Flush cross-realm promise assimilation before asserting transport.
  assert.equal(f.calls.length,1);await f.run();assert.equal(f.calls.length,1);
  f.requests[0].resolve({ok:true,deletedCount:1,deleted:['synthetic/health-a.json']});await task;
  assert.match(f.field('reportCleanupStatus').textContent,/Server reported 1 report deleted/);
  assert.equal(f.field('prune7').disabled,false);assert.ok(f.selections.length>=1);assert.equal(f.loads[0],1);
});
test('Reports retention lost or malformed response is uncertain and locks further same-page cleanup',async()=>{
  for(const response of [null,{ok:false},{ok:true,deletedCount:2,deleted:[]}]){
    const f=retentionFixture(), task=f.run();f.confirms[0](true);await new Promise(setImmediate); // Flush cross-realm promise assimilation before asserting transport.
    if(response===null)f.requests[0].reject(new Error('network'));else f.requests[0].resolve(response);
    await task;assert.match(f.field('reportCleanupStatus').textContent,/Result unknown/);
    assert.equal(f.field('prune7').disabled,true);assert.ok(f.selections.length>=1);
    await f.run();assert.equal(f.calls.length,1);assert.equal(f.confirms.length,1);
    assert.equal(f.loads.length,0);
  }
});
