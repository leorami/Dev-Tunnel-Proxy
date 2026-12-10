'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readEvidence, receiptEvidence, createController, createEditor, findRule, equal } = require('../../status/notification-rules.js');

const rev = (name) => `"pierloom-${name.repeat(64)}"`;
const sample = {
  routes: {
    studio: { notifications: [{ id: 'rule', enabled: true, message: { body: 'Sample only' }, extra: 'keep' }] },
    workshop: { notifications: [] },
  },
  unknown: 'keep',
};

function runReference() {
  const results = [];
  const check = (condition, message = 'Assertion failed') => { if (!condition) throw Error(message); };
  const eq = (actual, expected) => check(equal(actual, expected), JSON.stringify({ actual, expected }));
  const one = (name, fn) => { try { fn(); results.push({ name, pass: true }); } catch (error) { results.push({ name, pass: false, error: String(error) }); } };
  const next = JSON.parse(JSON.stringify(sample));
  next.routes.workshop.notifications.push({ id: 'other', enabled: true });
  const saved = JSON.parse(JSON.stringify(next));
  saved.routes.studio.notifications[0].enabled = false;
  const read = (controller, body = sample, tag = rev('a'), status = 200, state = 'present') => {
    const token = controller.beginRead();
    check(token !== null);
    check(controller.finishRead(token, status, state, tag, body));
  };
  const ready = () => { const controller = createController('studio', 'rule'); read(controller); check(controller.prepare(false)); return controller; };
  const send = (controller) => { const opened = controller.beginReview(); check(opened); const request = controller.confirm(opened.token); check(request); return request; };
  one('valid present revision is retained exactly', () => eq(readEvidence(200, 'present', rev('a'), sample).revision, rev('a')));
  one('absent revision and empty store is valid', () => eq(readEvidence(200, 'absent', '"pierloom-absent"', { routes: {} }).kind, 'observed'));
  one('legacy response lacks conditional authority', () => eq(readEvidence(200, 'present', null, sample).kind, 'unverified'));
  one('weak, wildcard and mismatched revisions rejected', () => { for (const tag of ['*', 'W/' + rev('a'), '"pierloom-absent"', 'bad']) eq(readEvidence(200, 'present', tag, sample).kind, 'unverified'); });
  one('absent nonempty is unverified', () => eq(readEvidence(200, 'absent', '"pierloom-absent"', sample).kind, 'unverified'));
  one('invalid shape unavailable', () => eq(readEvidence(200, 'present', rev('a'), { routes: { studio: { notifications: [null] } } }).kind, 'unavailable'));
  one('auth denial is distinct', () => eq(readEvidence(403, null, null, null).kind, 'rejected'));
  one('unknown revision blocks preparation', () => { const controller = createController('studio', 'rule'); read(controller, sample, null); check(!controller.prepare(false)); check(!controller.beginReview()); });
  one('no implicit new rule from missing or duplicate identity', () => {
    const controller = createController('studio', 'rule');
    read(controller, { routes: {} }, '"pierloom-absent"', 200, 'absent');
    check(!controller.prepare(false));
    const duplicated = JSON.parse(JSON.stringify(sample));
    duplicated.routes.studio.notifications.push(duplicated.routes.studio.notifications[0]);
    read(controller, duplicated);
    check(!controller.prepare(false));
  });
  one('no-op field does not become a write', () => { const controller = createController('studio', 'rule'); read(controller); check(!controller.prepare(true)); });
  one('draft changes exactly one field and preserves unknown fields', () => {
    const controller = ready();
    const expected = JSON.parse(JSON.stringify(sample));
    expected.routes.studio.notifications[0].enabled = false;
    eq(controller.snapshot().draft.store, expected);
    eq(controller.snapshot().current.store, sample);
  });
  one('review cancel invalidates token without changing draft', () => { const controller = ready(); const opened = controller.beginReview(); check(controller.cancelReview(opened.token)); check(!controller.confirm(opened.token)); check(controller.snapshot().canReview); });
  one('exact If-Match and immutable body; one intent', () => {
    const controller = ready();
    const request = send(controller);
    eq(request.headers['If-Match'], rev('a'));
    eq(findRule(request.body, 'studio', 'rule').enabled, false);
    request.body.routes.studio.notifications[0].enabled = true;
    eq(findRule(controller.snapshot().submitted.store, 'studio', 'rule').enabled, false);
    check(!controller.confirm(request.token));
    check(controller.beginRead() === null);
  });
  one('412 retains draft; no retry without read and renewed review', () => {
    const controller = ready();
    const request = send(controller);
    check(controller.finishWrite(request.token, 412, null, null, null));
    eq(controller.snapshot().receipt.kind, 'conflict');
    check(!controller.prepare(false));
    check(!controller.beginReview());
    read(controller, next, rev('b'));
    check(!controller.beginReview());
    check(controller.prepare(false));
    const again = send(controller);
    eq(again.headers['If-Match'], rev('b'));
    eq(again.body, saved);
  });
  one('changed target already matches draft: no duplicate write', () => { const controller = ready(); const request = send(controller); controller.finishWrite(request.token, 412, null, null, null); read(controller, saved, rev('c')); check(!controller.prepare(false)); check(!controller.beginReview()); });
  one('removed target cannot silently recreate', () => { const controller = ready(); const request = send(controller); controller.finishWrite(request.token, 412, null, null, null); read(controller, { routes: {} }, rev('b')); check(!controller.prepare(false)); });
  one('200 without revision or matching body is uncertain', () => { eq(receiptEvidence(200, 'present', null, saved, saved).kind, 'uncertain'); eq(receiptEvidence(200, 'present', rev('c'), next, saved).kind, 'uncertain'); });
  one('exact matching receipt acknowledges, not current', () => { const controller = ready(); const request = send(controller); controller.finishWrite(request.token, 200, 'present', rev('b'), request.body); eq(controller.snapshot().receipt.kind, 'acknowledged'); check(!controller.snapshot().current); eq(controller.comparison(), 'unverified'); read(controller, request.body, rev('b')); eq(controller.comparison(), 'submitted-content-observed'); });
  one('lost response and failed read retain receipt and draft', () => { const controller = ready(); const request = send(controller); controller.finishWrite(request.token, 0, null, null, null); read(controller, null, null, 500); eq(controller.snapshot().receipt.kind, 'uncertain'); eq(controller.snapshot().draft.store, request.body); check(controller.snapshot().prior); check(!controller.snapshot().canPrepare); });
  one('late write cannot overwrite later read', () => { const controller = ready(); const request = send(controller); controller.finishWrite(request.token, 412, null, null, null); read(controller, next, rev('b')); check(!controller.finishWrite(request.token, 200, 'present', rev('c'), request.body)); eq(controller.snapshot().current.store, next); });
  one('rejected write differs from conflict and uncertain', () => { for (const status of [400, 401, 403]) eq(receiptEvidence(status, null, null, null, saved).kind, 'rejected'); });
  one('observed different content after acknowledged receipt not rollback', () => { const controller = ready(); const request = send(controller); controller.finishWrite(request.token, 200, 'present', rev('b'), request.body); read(controller, next, rev('c')); eq(controller.comparison(), 'different-content-observed'); eq(controller.snapshot().receipt.kind, 'acknowledged'); });
  return results;
}

test('the product controller keeps the conditional review acceptance', () => {
  const results = runReference();
  const failed = results.filter((item) => !item.pass);
  assert.deepEqual(failed, []);
  assert.equal(results.length, 22);
});

test('the editor preserves unknown fields and refuses a missing or duplicate rule', () => {
  const editor = createEditor();
  const token = editor.beginRead();
  assert.equal(editor.finishRead(token, 200, 'present', rev('a'), sample), true);
  const rule = JSON.parse(JSON.stringify(sample.routes.studio.notifications[0]));
  rule.enabled = false;
  assert.equal(editor.prepare({ routeKey: 'studio', route: 'studio', source: 'studio.conf', origin: 'edit', rule }), true);
  assert.equal(editor.snapshot().draft.store.unknown, 'keep');
  assert.equal(editor.snapshot().draft.store.routes.studio.notifications[0].extra, 'keep');
  assert.equal(editor.snapshot().draft.store.routes.workshop.notifications.length, 0);
  const opened = editor.beginReview();
  const request = editor.confirm(opened.token);
  assert.equal(request.headers['If-Match'], rev('a'));
  assert.equal(editor.finishWrite(request.token, 412, null, null, null), true);
  const again = editor.beginRead();
  assert.equal(editor.finishRead(again, 200, 'present', rev('b'), { routes: {} }), true);
  assert.equal(editor.prepare({ routeKey: 'studio', route: 'studio', source: 'studio.conf', origin: 'edit', rule }), false);
  const duplicated = JSON.parse(JSON.stringify(sample));
  duplicated.routes.studio.notifications.push(duplicated.routes.studio.notifications[0]);
  const third = editor.beginRead();
  assert.equal(editor.finishRead(third, 200, 'present', rev('c'), duplicated), true);
  assert.equal(editor.prepare({ routeKey: 'studio', route: 'studio', source: 'studio.conf', origin: 'edit', rule }), false);
});

test('a create is one new rule and an unchanged edit is not a write', () => {
  const editor = createEditor();
  const token = editor.beginRead();
  editor.finishRead(token, 200, 'absent', '"pierloom-absent"', { routes: {} });
  const created = { id: 'new', enabled: true, action: { type: 'text', recipients: ['person@example.invalid'] } };
  assert.equal(editor.prepare({ routeKey: 'studio::/sample/', route: '/sample/', source: 'studio.conf', origin: 'create', rule: created }), true);
  assert.equal(editor.snapshot().draft.store.routes['studio::/sample/'].notifications.length, 1);
  const opened = editor.beginReview();
  const request = editor.confirm(opened.token);
  editor.finishWrite(request.token, 200, 'present', rev('b'), request.body);
  const read = editor.beginRead();
  editor.finishRead(read, 200, 'present', rev('b'), request.body);
  assert.equal(editor.prepare({ routeKey: 'studio::/sample/', route: '/sample/', source: 'studio.conf', origin: 'edit', rule: created }), false);
});
