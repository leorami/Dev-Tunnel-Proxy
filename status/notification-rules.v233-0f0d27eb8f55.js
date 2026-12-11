/* Revision-bound notification rule editor.
 * A coherent read with an exact ETag is required before a conditional save.
 * There is no local cache, no automatic retry, and no unconditional fallback.
 * The synchronous writer is single-process; this does not claim multi-process durability.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.DevProxyNotificationRules = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
  const valid = (value) => record(value) && record(value.routes) && Object.values(value.routes).every((bucket) => record(bucket) && (!Object.hasOwn(bucket, 'notifications') || (Array.isArray(bucket.notifications) && bucket.notifications.every(record))));
  const copy = (value) => JSON.parse(JSON.stringify(value));
  function canon(value) {
    return Array.isArray(value) ? value.map(canon) : record(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canon(value[key])])) : value;
  }
  const equal = (left, right) => JSON.stringify(canon(left)) === JSON.stringify(canon(right));
  const revisionOK = (state, tag) => state === 'absent' ? tag === '"pierloom-absent"' : state === 'present' && typeof tag === 'string' && /^"pierloom-[a-f0-9]{64}"$/.test(tag);

  function readEvidence(status, state, tag, body) {
    if (status === 401 || status === 403) return { kind: 'rejected' };
    if (status !== 200 || !valid(body)) return { kind: 'unavailable' };
    if (!revisionOK(state, tag) || (state === 'absent' && !equal(body, { routes: {} }))) return { kind: 'unverified' };
    return { kind: 'observed', state, revision: tag, store: copy(body) };
  }

  function receiptEvidence(status, state, tag, body, submitted) {
    if (status === 412) return { kind: 'conflict' };
    if ([400, 401, 403].includes(status)) return { kind: 'rejected' };
    if (status === 200 && state === 'present' && revisionOK(state, tag) && valid(body) && equal(body, submitted)) return { kind: 'acknowledged', revision: tag, store: copy(body) };
    return { kind: 'uncertain' };
  }

  function findRule(store, route, id) {
    if (!valid(store) || !Object.hasOwn(store.routes, route)) return null;
    const matches = (store.routes[route].notifications || []).filter((rule) => rule.id === id);
    return matches.length === 1 && typeof matches[0].enabled === 'boolean' ? matches[0] : null;
  }

  function createController(route, id) {
    let gen = 0, phase = 'idle', current = null, prior = null, draft = null, review = null, submitted = null, receipt = null, problem = null;
    const busy = () => ['reading', 'reviewing', 'writing'].includes(phase);
    function snapshot() {
      return copy({ gen, phase, current, prior, draft, submitted, receipt, problem, canRead: !busy(), canPrepare: !busy() && !!current && !!findRule(current.store, route, id), canReview: phase === 'draft' && !!draft && !!current && draft.revision === current.revision });
    }
    function beginRead() {
      if (busy()) return null;
      if (current) prior = current;
      current = null; review = null; problem = null; phase = 'reading';
      return ++gen;
    }
    function finishRead(token, status, state, tag, body) {
      if (token !== gen || phase !== 'reading') return false;
      const evidence = readEvidence(status, state, tag, body);
      if (evidence.kind === 'observed') { current = evidence; prior = null; phase = 'observed'; }
      else { problem = evidence.kind; phase = 'unavailable'; }
      return true;
    }
    function prepare(enabled) {
      if (!snapshot().canPrepare || typeof enabled !== 'boolean') return false;
      const old = findRule(current.store, route, id);
      if (old.enabled === enabled) return false;
      const store = copy(current.store);
      findRule(store, route, id).enabled = enabled;
      draft = { revision: current.revision, from: old.enabled, to: enabled, store };
      review = null; phase = 'draft'; ++gen;
      return true;
    }
    function beginReview() {
      if (!snapshot().canReview) return null;
      phase = 'reviewing';
      review = { token: ++gen, revision: draft.revision, from: draft.from, to: draft.to, store: copy(draft.store) };
      return copy(review);
    }
    function cancelReview(token) {
      if (phase !== 'reviewing' || review?.token !== token) return false;
      review = null; phase = 'draft'; ++gen;
      return true;
    }
    function confirm(token) {
      if (phase !== 'reviewing' || review?.token !== token || current?.revision !== review.revision) return null;
      submitted = copy(review); receipt = null; prior = current; current = null; review = null; phase = 'writing';
      return { token, headers: { 'If-Match': submitted.revision, 'Content-Type': 'application/json' }, body: copy(submitted.store) };
    }
    function finishWrite(token, status, state, tag, body) {
      if (token !== gen || phase !== 'writing' || submitted?.token !== token) return false;
      receipt = receiptEvidence(status, state, tag, body, submitted.store); phase = 'reconcile';
      return true;
    }
    function comparison() {
      if (!current || !submitted || !receipt) return 'unverified';
      return equal(current.store, submitted.store) ? 'submitted-content-observed' : 'different-content-observed';
    }
    return { snapshot, beginRead, finishRead, prepare, beginReview, cancelReview, confirm, finishWrite, comparison };
  }

  function rulesOf(store, routeKey) {
    const bucket = store && store.routes && store.routes[routeKey];
    return bucket && Array.isArray(bucket.notifications) ? bucket.notifications : [];
  }

  function createEditor() {
    let gen = 0, phase = 'idle', current = null, prior = null, draft = null, review = null, submitted = null, receipt = null, problem = null, note = null;
    const busy = () => ['reading', 'reviewing', 'writing'].includes(phase);
    function snapshot() {
      return copy({ gen, phase, current, prior, draft, review, submitted, receipt, problem, note, canRead: !busy(), canPrepare: !busy() && !!current, canReview: phase === 'draft' && !!draft && !!current && draft.revision === current.revision });
    }
    function beginRead() {
      if (busy()) return null;
      if (current) prior = current;
      current = null; review = null; problem = null; phase = 'reading';
      return ++gen;
    }
    function finishRead(token, status, state, tag, body) {
      if (token !== gen || phase !== 'reading') return false;
      const evidence = readEvidence(status, state, tag, body);
      if (evidence.kind === 'observed') {
        current = evidence;
        phase = 'observed';
        note = null;
        if (draft && draft.change && draft.change.origin === 'edit') {
          const matches = rulesOf(evidence.store, draft.change.routeKey).filter((rule) => rule.id === draft.change.rule.id);
          if (matches.length !== 1) note = 'removed';
          else if (equal(matches[0], draft.change.rule)) { draft = null; note = 'already'; }
        }
      } else {
        problem = evidence.kind;
        phase = 'unavailable';
      }
      return true;
    }
    function prepare(change) {
      if (!snapshot().canPrepare || !change || (change.origin !== 'edit' && change.origin !== 'create')) return false;
      const rule = copy(change.rule);
      if (!rule || typeof rule.id !== 'string' || !rule.id) return false;
      const store = copy(current.store);
      if (!Object.hasOwn(store.routes, change.routeKey)) {
        if (change.origin !== 'create') return false;
        store.routes[change.routeKey] = { route: change.route, source: change.source, notifications: [] };
      }
      const bucket = store.routes[change.routeKey];
      if (!record(bucket)) return false;
      if (!Array.isArray(bucket.notifications)) bucket.notifications = [];
      const matches = bucket.notifications.filter((item) => item && item.id === rule.id);
      if (change.origin === 'edit') {
        if (matches.length !== 1) return false;
        bucket.notifications[bucket.notifications.findIndex((item) => item.id === rule.id)] = rule;
      } else if (matches.length !== 0) return false;
      else bucket.notifications.push(rule);
      if (equal(store, current.store)) return false;
      draft = { revision: current.revision, store, change: { ...copy(change), rule } };
      review = null; note = null; phase = 'draft'; ++gen;
      return true;
    }
    function beginReview() {
      if (!snapshot().canReview) return null;
      phase = 'reviewing';
      review = { token: ++gen, revision: draft.revision, store: copy(draft.store), change: copy(draft.change) };
      return copy(review);
    }
    function cancelReview(token) {
      if (phase !== 'reviewing' || !review || review.token !== token) return false;
      review = null; phase = 'draft'; ++gen;
      return true;
    }
    function confirm(token) {
      if (phase !== 'reviewing' || !review || review.token !== token || !current || current.revision !== review.revision) return null;
      submitted = copy(review); receipt = null; prior = current; current = null; review = null; phase = 'writing';
      return { token, headers: { 'If-Match': submitted.revision, 'Content-Type': 'application/json' }, body: copy(submitted.store) };
    }
    function finishWrite(token, status, state, tag, body) {
      if (token !== gen || phase !== 'writing' || !submitted || submitted.token !== token) return false;
      receipt = receiptEvidence(status, state, tag, body, submitted.store);
      phase = 'reconcile';
      return true;
    }
    return { snapshot, beginRead, finishRead, prepare, beginReview, cancelReview, confirm, finishWrite };
  }

  function describe(rule) {
    const proxy = rule?.conditions?.proxyExternallyAccessible ? 'Proxy: external' : 'Proxy: local-only';
    const status = (rule?.conditions?.containerState || 'running').toLowerCase();
    const action = (rule?.action?.type || 'text').toLowerCase();
    return { line1: `Status: ${status}`, line2: `${proxy} • ${action.toUpperCase()}` };
  }

  function defaultMessage(route, external, containerState) {
    const state = (containerState || 'running').toLowerCase();
    if (external && state === 'running') return { subject: `${route} is live`, body: `Your ${route} app is now accessible online.` };
    if (external && state === 'stopped') return { subject: `${route} went down`, body: `Your ${route} app stopped responding and is no longer accessible.` };
    if (!external && state === 'stopped') return { subject: 'Dev proxy is offline', body: 'Your development proxy stopped running.' };
    return { subject: `${route} status: ${state}`, body: `Status changed for ${route}` };
  }

  function splitRecipients(raw) {
    return String(raw || '').split(/[,\n\t ]+/).map((part) => part.trim()).filter(Boolean);
  }

  function phaseOf(editor) {
    const shot = editor.snapshot();
    if (shot.phase === 'reconcile') return shot.receipt && shot.receipt.kind ? shot.receipt.kind : 'uncertain';
    if (shot.phase === 'unavailable') return shot.problem || 'unavailable';
    if (shot.phase === 'draft' || shot.phase === 'reviewing') return shot.phase === 'reviewing' ? 'reviewing' : 'draft';
    if (shot.phase === 'reading' || shot.phase === 'writing') return shot.phase;
    return 'observed';
  }

  function open(options) {
    const route = options.route;
    const source = options.source || 'unknown';
    const routeKey = `${source}::${route || ''}`;
    const apiPath = options.apiPath;
    const editor = createEditor();
    const doc = root.document;
    const backdrop = doc.createElement('div');
    backdrop.className = 'backdrop';
    const modal = doc.createElement('div');
    modal.className = 'modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'notificationRulesTitle');
    backdrop.appendChild(modal);
    doc.body.appendChild(backdrop);
    let view = { mode: 'list', step: 0, draft: null };
    let returnSelector = null;
    let readToken = null;
    let writeToken = null;

    function statusCopy() {
      const shot = editor.snapshot();
      const phase = phaseOf(editor);
      if (phase === 'reading') return 'Reading notification configuration.';
      if (phase === 'rejected') return 'Notification configuration is not authorized.';
      if (phase === 'unverified') return 'Notification configuration could not be verified.';
      if (phase === 'unavailable') return 'Notification configuration is unavailable.';
      if (phase === 'conflict') return 'This configuration changed after you reviewed it. Your change is still here. Re-read before reviewing it again.';
      if (phase === 'uncertain') return 'The save was not confirmed. Re-read the configuration before trying again. Nothing was sent again automatically.';
      if (phase === 'acknowledged') return 'Saved notification configuration. This receipt is not a new read.';
      if (shot.note === 'removed') return 'This notification is no longer in the configuration.';
      if (shot.note === 'already') return 'The reviewed change is already saved. No further save was sent.';
      return '';
    }

    async function transport(method, revision, body) {
      try {
        const headers = { Accept: 'application/json' };
        const init = { method, headers, redirect: 'manual', cache: 'no-store' };
        if (method === 'POST') {
          headers['Content-Type'] = 'application/json';
          headers['If-Match'] = revision;
          init.body = JSON.stringify(body);
        }
        const response = await root.fetch(apiPath, init);
        if (!response || response.type === 'opaqueredirect' || response.status === 0 || [301, 302, 303, 307, 308].includes(response.status)) {
          return { status: 401, state: null, tag: null, body: null };
        }
        const type = response.headers.get('content-type') || '';
        let parsed = null;
        if (type.includes('json')) {
          try { parsed = await response.json(); } catch { parsed = null; }
        }
        return { status: response.status, state: response.headers.get('x-pierloom-store-state'), tag: response.headers.get('etag'), body: parsed };
      } catch {
        return { status: 0, state: null, tag: null, body: null };
      }
    }

    async function read() {
      const token = editor.beginRead();
      if (token == null) return;
      readToken = token;
      const result = await transport('GET');
      if (readToken !== token) return;
      editor.finishRead(token, result.status, result.state, result.tag, result.body);
      render();
    }

    function button(label, aria, onClick) {
      const node = doc.createElement('button');
      node.type = 'button';
      node.className = 'btn';
      node.textContent = label;
      if (aria) node.setAttribute('aria-label', aria);
      node.addEventListener('click', onClick);
      return node;
    }

    function render() {
      const shot = editor.snapshot();
      const phase = phaseOf(editor);
      modal.replaceChildren();
      const header = doc.createElement('div');
      header.className = 'notif-header';
      const title = doc.createElement('div');
      title.className = 'title';
      const heading = doc.createElement('h2');
      heading.id = 'notificationRulesTitle';
      heading.style.margin = '0';
      heading.textContent = 'Notification Settings';
      const small = doc.createElement('small');
      small.textContent = `${source} • ${route}`;
      title.append(heading, small);
      const actions = doc.createElement('div');
      actions.className = 'notif-actions';
      const add = button('Add notification', 'Add notification', () => startWizard(null));
      add.disabled = !shot.canPrepare || phase === 'conflict' || phase === 'uncertain' || phase === 'rejected' || phase === 'unverified' || phase === 'unavailable';
      const close = button('×', 'Close', () => backdrop.remove());
      if (view.mode !== 'wizard') actions.append(add, close);
      else actions.append(close);
      header.append(title, actions);
      const status = doc.createElement('div');
      status.className = 'notification-rules-status';
      status.dataset.notificationPhase = phase;
      status.setAttribute('role', 'status');
      const statusText = doc.createElement('p');
      statusText.textContent = statusCopy();
      status.appendChild(statusText);
      if (phase === 'conflict' || phase === 'uncertain' || phase === 'rejected' || phase === 'unverified' || phase === 'unavailable') {
        const again = button('Re-read configuration', 'Re-read configuration', () => { read(); });
        status.appendChild(again);
      }
      modal.append(header, status);
      if (phase === 'reviewing' && shot.review) {
        renderReview(shot.review);
        return;
      }
      if (view.mode === 'wizard' && phase !== 'writing') {
        renderWizard();
        return;
      }
      renderList(shot);
      if (returnSelector) {
        const target = modal.querySelector(returnSelector);
        if (target) target.focus();
        returnSelector = null;
      }
    }

    function renderList(shot) {
      const list = doc.createElement('div');
      list.className = 'notif-list';
      const store = shot.current && shot.current.store;
      const rules = store ? rulesOf(store, routeKey).filter((rule) => rule && !rule.recycledAt) : [];
      const recycled = store ? rulesOf(store, routeKey).filter((rule) => rule && rule.recycledAt) : [];
      const otherRoutes = store ? Object.keys(store.routes).filter((key) => key !== routeKey).length : 0;
      if (phaseOf(editor) === 'observed' && shot.note !== 'removed' && rules.length === 0 && recycled.length === 0) {
        const empty = doc.createElement('div');
        empty.className = 'notif-empty';
        empty.textContent = 'No notifications configured for this route yet.';
        list.appendChild(empty);
      }
      if (otherRoutes > 0 && store) {
        const kept = doc.createElement('p');
        kept.textContent = `Kept ${otherRoutes} other route${otherRoutes === 1 ? '' : 's'}.`;
        list.appendChild(kept);
      }
      rules.forEach((rule) => list.appendChild(ruleRow(rule, false)));
      if (recycled.length) {
        const label = doc.createElement('div');
        label.className = 'notif-inlineNote';
        label.textContent = `Recycled (${recycled.length})`;
        list.appendChild(label);
        recycled.forEach((rule) => list.appendChild(ruleRow(rule, true)));
      }
      modal.appendChild(list);
    }

    function ruleRow(rule, recycled) {
      const wrap = doc.createElement('div');
      wrap.className = 'notif-item' + (recycled ? ' recycled' : '');
      const row = doc.createElement('div');
      row.className = 'notif-row';
      const summary = doc.createElement('div');
      summary.className = 'notif-summary';
      const text = describe(rule);
      const line1 = doc.createElement('div');
      line1.className = 'line1';
      line1.textContent = text.line1;
      const line2 = doc.createElement('div');
      line2.className = 'line2';
      line2.textContent = text.line2;
      summary.append(line1, line2);
      const controls = doc.createElement('div');
      controls.className = 'notif-controls';
      const pill = doc.createElement('span');
      pill.className = 'notif-pill ' + (rule.enabled ? 'ok' : 'warn');
      pill.textContent = rule.enabled ? 'enabled' : 'disabled';
      const toggleLabel = rule.enabled ? 'Disable' : 'Enable';
      const toggle = button(toggleLabel, toggleLabel, () => reviewRule(rule, { ...copy(rule), enabled: !rule.enabled, updatedAt: new Date().toISOString() }, `disable:${rule.id}`));
      toggle.dataset.reviewReturn = `disable:${rule.id}`;
      const edit = button('Edit', 'Edit', () => startWizard(rule));
      const test = button('Test', 'Test', () => { if (typeof options.sendTest === 'function') options.sendTest(rule, route); });
      test.disabled = !!rule.recycledAt || (rule.action && rule.action.type && rule.action.type !== 'text');
      const recycleLabel = recycled ? 'Restore' : 'Recycle';
      const recycle = button(recycleLabel, recycleLabel, () => {
        const next = copy(rule);
        if (recycled) delete next.recycledAt;
        else next.recycledAt = new Date().toISOString();
        next.updatedAt = new Date().toISOString();
        reviewRule(rule, next, `recycle:${rule.id}`);
      });
      controls.append(pill, toggle, edit, test, recycle);
      row.append(summary, controls);
      wrap.appendChild(row);
      return wrap;
    }

    function reviewRule(previous, next, selector) {
      const prepared = editor.prepare({ routeKey, route, source, origin: 'edit', rule: next, previous: copy(previous) });
      if (!prepared) {
        view.mode = 'list';
        render();
        return;
      }
      const opened = editor.beginReview();
      if (!opened) return;
      returnSelector = null;
      view.returnKey = selector;
      view.mode = 'list';
      render();
    }

    // Same derivation as docs/design/fixtures/notification-review-evidence.js.
    // Caller-supplied previous metadata is not independent evidence.
    function notificationReviewChange(opened, current) {
      const change = opened?.change;
      if (!change || !current || current.kind !== 'observed' ||
          current.revision !== opened.revision ||
          !['edit', 'create'].includes(change.origin) ||
          typeof change.routeKey !== 'string' || typeof change.rule?.id !== 'string') return null;
      const rules = (store) => {
        const bucket = store?.routes && Object.hasOwn(store.routes, change.routeKey) ? store.routes[change.routeKey] : null;
        return Array.isArray(bucket?.notifications) ? bucket.notifications.filter((rule) => rule?.id === change.rule.id) : [];
      };
      const before = rules(current.store);
      const after = rules(opened.store);
      if (after.length !== 1 || !equal(after[0], change.rule) || before.length !== (change.origin === 'edit' ? 1 : 0)) return null;
      return copy({ ...change, previous: before[0] ?? null, rule: after[0] });
    }

    function notificationReviewRows(change) {
      const fields = [
        ['Enabled', (rule) => rule?.enabled],
        ['Lifecycle', (rule) => (rule == null ? undefined : rule.recycledAt ? 'Recycled' : 'Active')],
        ['Proxy externally accessible', (rule) => rule?.conditions?.proxyExternallyAccessible],
        ['Container state', (rule) => rule?.conditions?.containerState],
        ['Action', (rule) => rule?.action?.type],
        ['Recipients', (rule) => rule?.action?.recipients],
        ['Subject', (rule) => rule?.message?.subject],
        ['Message', (rule) => rule?.message?.body],
      ];
      const present = (value) => {
        if (value === undefined) return 'Not recorded';
        if (value === null) return 'Null (stored)';
        if (typeof value === 'string') return value === '' ? '(empty)' : value;
        if (typeof value === 'boolean') return value ? 'Yes' : 'No';
        if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
          return value.length ? value.map((item) => (item && !/[\r\n\t]/.test(item) && item === item.trim() ? item : JSON.stringify(item))).join('\n') : '(none)';
        }
        return JSON.stringify(value, null, 2);
      };
      return fields.map(([label, get]) => {
        const before = get(change.previous);
        const after = get(change.rule);
        return {
          label,
          before: present(before),
          after: present(after),
          changed: change.origin === 'create' || JSON.stringify(before) !== JSON.stringify(after),
        };
      });
    }

    function renderNotificationReviewEvidence(host, change) {
      const owner = host.ownerDocument;
      const make = (parent, tag, text, cls) => {
        const el = owner.createElement(tag);
        if (cls) el.className = cls;
        el.textContent = text;
        parent.appendChild(el);
        return el;
      };
      host.replaceChildren();
      host.className = 'notification-review-evidence';
      const subject = change.rule?.message?.subject;
      make(host, 'p', typeof subject === 'string' && subject.trim() ? subject : 'Subject not recorded', 'nre-subject');
      make(host, 'p', `Rule ID: ${String(change.rule.id)}`, 'nre-id');
      make(host, 'p', 'Review the configuration only. Saving does not send a test notification.', 'nre-note');
      const rows = notificationReviewRows(change);
      const changed = rows.filter((row) => row.changed);
      const unchanged = rows.filter((row) => !row.changed);
      function row(parent, item, compare) {
        const short = compare && [item.before, item.after].every((value) => value.length <= 24 && !value.includes('\n'));
        const field = make(parent, 'div', '', `nre-field${short ? ' nre-short' : ''}`);
        make(field, 'dt', item.label);
        if (compare && change.origin !== 'create') {
          const before = make(field, 'dd', '', 'nre-value');
          make(before, 'small', 'Previously reported');
          make(before, 'span', item.before);
        }
        const after = make(field, 'dd', '', 'nre-value');
        if (compare) make(after, 'small', 'Reviewed value');
        make(after, 'span', item.after);
      }
      make(host, 'h4', change.origin === 'create' ? 'New notification' : 'Changes to review');
      if (changed.length) {
        const list = make(host, 'dl', '', 'nre-fields');
        changed.forEach((item) => row(list, item, true));
      } else {
        make(host, 'p', 'No change in the displayed rule fields.', 'nre-note');
      }
      if (unchanged.length) {
        const details = make(host, 'details', '', 'nre-unchanged');
        make(details, 'summary', `Other reviewed rule fields (${unchanged.length})`);
        const list = make(details, 'dl', '', 'nre-fields');
        unchanged.forEach((item) => row(list, item, false));
      }
      make(host, 'p', 'This review displays the supported rule fields, not every stored metadata field.', 'nre-note');
    }

    function renderReview(opened) {
      const panel = doc.createElement('div');
      panel.className = 'notif-wiz';
      const heading = doc.createElement('h3');
      heading.textContent = 'Review notification change';
      const keep = button('Keep editing', 'Keep editing', () => {
        editor.cancelReview(opened.token);
        returnSelector = view.returnKey ? `[data-review-return="${view.returnKey}"]` : null;
        render();
      });
      panel.append(heading);
      const derived = notificationReviewChange(opened, editor.snapshot().current);
      if (!derived) {
        const detail = doc.createElement('p');
        detail.textContent = 'This review could not be derived from the observed revision. Re-read the rules before saving. The draft is unchanged.';
        panel.append(detail, keep);
        modal.appendChild(panel);
        keep.focus();
        return;
      }
      const before = derived.previous;
      let sentence = 'Save this new notification.';
      if (derived.origin === 'edit' && before) {
        if (before.enabled !== derived.rule.enabled) sentence = derived.rule.enabled ? 'Enable this notification.' : 'Disable this notification.';
        else if (!!before.recycledAt !== !!derived.rule.recycledAt) sentence = derived.rule.recycledAt ? 'Recycle this notification.' : 'Restore this notification.';
        else sentence = 'Save the edited notification. Other routes and unknown fields stay as read.';
      }
      const summary = doc.createElement('p');
      summary.textContent = sentence;
      const evidence = doc.createElement('div');
      renderNotificationReviewEvidence(evidence, derived);
      const save = button('Save notification', 'Save notification', () => commit(opened.token));
      panel.append(summary, evidence, save, keep);
      modal.appendChild(panel);
      keep.focus();
    }

    async function commit(token) {
      const request = editor.confirm(token);
      if (!request) return;
      render();
      const result = await transport('POST', request.headers['If-Match'], request.body);
      if (!editor.finishWrite(request.token, result.status, result.state, result.tag, result.body)) return;
      view.mode = 'list';
      render();
    }

    function startWizard(existing) {
      const base = existing ? copy(existing) : null;
      view.mode = 'wizard';
      view.step = 0;
      view.draft = base || {
        id: `n_${root.crypto && root.crypto.randomUUID ? root.crypto.randomUUID() : Date.now()}`,
        enabled: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        conditions: { proxyExternallyAccessible: !!options.externalDefault, containerState: options.externalDefault ? 'running' : 'stopped' },
        action: { type: 'text', recipients: [] },
        message: { subject: '', body: '' },
      };
      view.draft._touched = view.draft._touched || { subject: false, body: false };
      if (base) view.draft._originEdit = true;
      if (!Array.isArray(view.draft.action.recipients)) view.draft.action.recipients = splitRecipients(view.draft.action.recipients || '');
      const message = defaultMessage(route, view.draft.conditions.proxyExternallyAccessible, view.draft.conditions.containerState);
      if (!view.draft.message.subject) view.draft.message.subject = message.subject;
      if (!view.draft.message.body) view.draft.message.body = message.body;
      render();
    }

    function renderWizard() {
      const draft = view.draft;
      const panel = doc.createElement('div');
      panel.className = 'notif-wiz';
      const steps = doc.createElement('div');
      steps.className = 'notif-steps';
      ['Conditions', 'Action', 'Message'].forEach((name, index) => {
        const step = doc.createElement('div');
        step.className = 'notif-step' + (view.step === index ? ' active' : '');
        step.textContent = `${index + 1}. ${name}`;
        steps.appendChild(step);
      });
      panel.appendChild(steps);
      if (view.step === 0) panel.appendChild(conditionFields(draft));
      if (view.step === 1) panel.appendChild(actionFields(draft));
      if (view.step === 2) panel.appendChild(messageFields(draft));
      const next = button(view.step === 2 ? 'Review change' : 'Next', view.step === 2 ? 'Review change' : 'Next', async () => {
        const error = validate(view.step, draft);
        if (error) {
          if (root.DTP && root.DTP.showDialog) await root.DTP.showDialog({ title: 'Validation Error', message: error });
          return;
        }
        if (view.step < 2) { view.step += 1; render(); return; }
        const rule = copy(draft);
        delete rule._touched;
        rule.updatedAt = new Date().toISOString();
        rule.action.recipients = Array.isArray(rule.action.recipients) ? rule.action.recipients : splitRecipients(rule.action.recipients || '');
        const origin = draft._originEdit ? 'edit' : 'create';
        if (!editor.prepare({ routeKey, route, source, origin, rule, previous: origin === 'edit' ? copy(rulesOf(editor.snapshot().current.store, routeKey).find((item) => item.id === rule.id)) : null })) {
          if (root.DTP && root.DTP.showDialog) await root.DTP.showDialog({ title: 'No change', message: 'No changes to save.' });
          return;
        }
        editor.beginReview();
        view.mode = 'list';
        render();
      });
      if (existingOrigin(draft)) draft._originEdit = true;
      panel.appendChild(next);
      modal.appendChild(panel);
    }

    function existingOrigin(draft) {
      const shot = editor.snapshot();
      if (!shot.current) return false;
      return rulesOf(shot.current.store, routeKey).some((rule) => rule.id === draft.id);
    }

    function validate(step, draft) {
      if (step === 0 && draft.conditions.proxyExternallyAccessible !== true && draft.conditions.proxyExternallyAccessible !== false) return 'Select whether the proxy must be externally accessible.';
      if (step === 1) {
        const recipients = Array.isArray(draft.action.recipients) ? draft.action.recipients : splitRecipients(draft.action.recipients || '');
        if (!recipients.length) return 'Add at least one recipient.';
        const duplicate = rulesOf(editor.snapshot().current.store, routeKey).find((rule) => {
          if (rule.id === draft.id || rule.recycledAt) return false;
          const sameConditions = rule.conditions?.proxyExternallyAccessible === draft.conditions?.proxyExternallyAccessible && rule.conditions?.containerState === draft.conditions?.containerState;
          const sameAction = (rule.action?.type || 'text') === (draft.action?.type || 'text');
          const overlap = (Array.isArray(rule.action?.recipients) ? rule.action.recipients : []).some((item) => recipients.includes(item));
          return sameConditions && sameAction && overlap;
        });
        if (duplicate) return 'You already have a notification configured for these conditions with overlapping recipients.';
      }
      if (step === 2) {
        if (!(draft.message.subject || '').trim()) return 'Subject is required.';
        if (!(draft.message.body || '').trim()) return 'Message is required.';
      }
      return null;
    }

    function labeled(title, node) {
      const field = doc.createElement('div');
      field.className = 'notif-field';
      const label = doc.createElement('label');
      label.textContent = title;
      field.append(label, node);
      return field;
    }

    function radios(name, choices, current, onChange) {
      const row = doc.createElement('div');
      row.className = 'notif-radioRow';
      choices.forEach((choice) => {
        const label = doc.createElement('label');
        label.className = 'notif-radio';
        const input = doc.createElement('input');
        input.type = 'radio';
        input.name = name;
        input.value = choice.value;
        input.checked = current === choice.value;
        input.addEventListener('change', () => onChange(choice.value));
        const span = doc.createElement('span');
        span.textContent = choice.label;
        label.append(input, span);
        row.appendChild(label);
      });
      return row;
    }

    function conditionFields(draft) {
      const grid = doc.createElement('div');
      grid.className = 'notif-grid';
      grid.appendChild(labeled('Proxy (externally accessible)', radios('proxyExternal', [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }], draft.conditions.proxyExternallyAccessible ? 'yes' : 'no', (value) => {
        draft.conditions.proxyExternallyAccessible = value === 'yes';
        if (value !== 'yes') draft.conditions.containerState = 'stopped';
      })));
      grid.appendChild(labeled('Endpoint Status', radios('containerState', [{ value: 'running', label: 'Running' }, { value: 'stopped', label: 'Stopped' }], draft.conditions.containerState || 'running', (value) => { draft.conditions.containerState = value; })));
      return grid;
    }

    function actionFields(draft) {
      const grid = doc.createElement('div');
      grid.className = 'notif-grid';
      const type = radios('actionType', [{ value: 'text', label: 'Text (default)' }, { value: 'email', label: 'Email (disabled)' }], 'text', () => { draft.action.type = 'text'; });
      type.querySelector('input[value="email"]').disabled = true;
      grid.appendChild(labeled('Action type', type));
      const input = doc.createElement('input');
      input.type = 'text';
      input.value = (draft.action.recipients || []).join(', ');
      input.addEventListener('input', () => { draft.action.recipients = splitRecipients(input.value); });
      grid.appendChild(labeled('Recipients', input));
      return grid;
    }

    function messageFields(draft) {
      const grid = doc.createElement('div');
      grid.className = 'notif-grid';
      const subject = doc.createElement('input');
      subject.type = 'text';
      subject.value = draft.message.subject || '';
      subject.addEventListener('input', () => { draft.message.subject = subject.value; draft._touched.subject = true; });
      const body = doc.createElement('textarea');
      body.value = draft.message.body || '';
      body.addEventListener('input', () => { draft.message.body = body.value; draft._touched.body = true; });
      grid.append(labeled('Subject', subject), labeled('Message', body));
      return grid;
    }

    function onKey(event) {
      if (event.key !== 'Escape' || !backdrop.isConnected) return;
      const shot = editor.snapshot();
      if (shot.phase === 'reviewing' && shot.review) {
        event.preventDefault();
        editor.cancelReview(shot.review.token);
        returnSelector = view.returnKey ? `[data-review-return="${view.returnKey}"]` : null;
        render();
        return;
      }
      backdrop.remove();
    }
    doc.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (event) => { if (event.target === backdrop) backdrop.remove(); });
    const observer = new root.MutationObserver(() => { if (!backdrop.isConnected) doc.removeEventListener('keydown', onKey); });
    observer.observe(doc.body, { childList: true });
    read();
    return { close: () => backdrop.remove() };
  }

  return { readEvidence, receiptEvidence, createController, createEditor, findRule, equal, open };
});
