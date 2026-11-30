'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  routingDecision, journalOrder, switchDocument, restoreDocument,
} = require('../../scripts/v225-managed-recreate.cjs');

test('same address keeps the proxy and a changed address allows one reload', () => {
  assert.deepEqual(routingDecision('172.18.0.6', '172.18.0.6'), { ok: true, action: 'keep-proxy', reload: false });
  assert.deepEqual(routingDecision('172.18.0.6', '172.18.0.7'), { ok: true, action: 'unchanged-config-reload', reload: true, limit: 1 });
  assert.equal(routingDecision('', '172.18.0.6').ok, false);
  assert.equal(routingDecision('not-an-address', '172.18.0.6').ok, false);
});

test('the inverse restores documents before the retained API', () => {
  const order = journalOrder();
  assert.equal(order.forward.at(-1), 'switch-documents');
  assert.equal(order.inverse[0], 'restore-documents');
  assert.ok(order.inverse.indexOf('restore-documents') < order.inverse.indexOf('restore-retained-api'));
});

test('a same-directory document switch keeps a restorable preimage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v225-doc-'));
  try {
    fs.writeFileSync(path.join(dir, 'status.html'), 'served-v215', { mode: 0o644 });
    const record = switchDocument(dir, 'status.html', Buffer.from('served-v225'));
    assert.equal(fs.readFileSync(path.join(dir, 'status.html'), 'utf8'), 'served-v225');
    assert.equal(record.preimage.toString('utf8'), 'served-v215');
    assert.equal(fs.statSync(path.join(dir, 'status.html')).mode & 0o777, 0o644);
    restoreDocument(dir, record);
    assert.equal(fs.readFileSync(path.join(dir, 'status.html'), 'utf8'), 'served-v215');
    assert.throws(() => switchDocument(dir, '../status.html', Buffer.from('x')), /refused/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
