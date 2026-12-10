/** Exercise actual readStore against disposable files only; no listener or owner data. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const src = fs.readFileSync(new URL('../../utils/notificationsAPI.js', import.meta.url), 'utf8');
const start = src.indexOf('function ensureDir(');
const end = src.indexOf('function writeStore(', start);
assert.ok(start >= 0 && end > start);
const read = new Function('fs', 'STORE_PATH', 'crypto', src.slice(start, end) + '\nreturn readStore();');

function fixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pierloom-store-read-'));
  try { fn(path.join(dir, 'store.json'), dir); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('missing regular store has explicit absent receipt', () => fixture(target => {
  assert.deepEqual(read(fs, target, crypto), {state:'absent', store:{routes:{}}, revision:'"pierloom-absent"'});
}));

test('regular file returns exact content revision', () => fixture(target => {
  const raw = '{"routes":{"a":{"notifications":[]}}}\n';
  fs.writeFileSync(target, raw);
  assert.deepEqual(read(fs, target, crypto), {state:'present', store:JSON.parse(raw), revision:'"pierloom-' + crypto.createHash('sha256').update(raw).digest('hex') + '"'});
}));

test('symlink to valid JSON is unavailable, not disclosed', () => fixture((target, dir) => {
  const other = path.join(dir, 'unrelated.json');
  fs.writeFileSync(other, '{"routes":{"private":{"notifications":[]}}}');
  fs.symlinkSync(other, target);
  assert.throws(() => read(fs, target, crypto), /^Error: Notification store unavailable$/);
}));

test('dangling symlink is unavailable, not absent', () => fixture((target, dir) => {
  fs.symlinkSync(path.join(dir, 'missing.json'), target);
  assert.throws(() => read(fs, target, crypto), /^Error: Notification store unavailable$/);
}));

test('directory at store path is unavailable', () => fixture(target => {
  fs.mkdirSync(target);
  assert.throws(() => read(fs, target, crypto), /^Error: Notification store unavailable$/);
}));


test('malformed UTF-8 inside otherwise valid JSON is unavailable, not replaced', () => fixture(target => {
  const raw = Buffer.concat([Buffer.from('{"routes":{"a":{"notifications":[{"text":"'),Buffer.from([0xc3,0x28]),Buffer.from('"}]}}}')]);
  fs.writeFileSync(target, raw);
  assert.throws(() => read(fs, target, crypto), /^Error: Notification store unavailable$/);
  assert.deepEqual(fs.readFileSync(target), raw);
}));

test('valid international text and intentional replacement characters remain readable', () => fixture(target => {
  const store = {routes:{a:{notifications:[{text:'caf\u00e9 \ud83c\udf0a \ufffd'}]}}};
  const raw = Buffer.from(JSON.stringify(store));
  fs.writeFileSync(target, raw);
  assert.deepEqual(read(fs, target, crypto), {state:'present',store,revision:'"pierloom-' + crypto.createHash('sha256').update(raw).digest('hex') + '"'});
}));

test('UTF-8 BOM is not silently removed from the persisted JSON contract', () => fixture(target => {
  const raw = Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from('{"routes":{}}')]);
  fs.writeFileSync(target,raw);
  assert.throws(() => read(fs,target,crypto), /^Error: Notification store unavailable$/);
}));
