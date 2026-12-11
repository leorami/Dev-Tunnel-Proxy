/* DESIGN ONLY. Render known fields from the immutable reviewed rule, not live inputs.
 * The caller must supply the exact revision-bound prior rule for an edit.
 * No transport, authority, persistence, or notification delivery.
 */
// Derive the display from the reviewed store and its exact observed baseline.
// A caller-provided previous field is not independent evidence.
function notificationReviewChange(opened, current) {
  const change = opened?.change;
  if (!change || !current || current.kind !== 'observed' ||
      current.revision !== opened.revision ||
      !['edit', 'create'].includes(change.origin) ||
      typeof change.routeKey !== 'string' || typeof change.rule?.id !== 'string') return null;
  const rules = (store) => {
    const bucket = store?.routes && Object.hasOwn(store.routes, change.routeKey) ? store.routes[change.routeKey] : null;
    return Array.isArray(bucket?.notifications) ? bucket.notifications.filter(r => r?.id === change.rule.id) : [];
  };
  const before = rules(current.store), after = rules(opened.store);
  const canon = v => Array.isArray(v) ? v.map(canon) :
    v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
  if (after.length !== 1 ||
      JSON.stringify(canon(after[0])) !== JSON.stringify(canon(change.rule)) ||
      before.length !== (change.origin === 'edit' ? 1 : 0)) return null;
  return JSON.parse(JSON.stringify({...change, previous: before[0] ?? null, rule: after[0]}));
}
function notificationReviewRows(change) {
  const fields = [
    ['Enabled', r => r?.enabled],
    ['Lifecycle', r => r == null ? undefined : r.recycledAt ? 'Recycled' : 'Active'],
    ['Proxy externally accessible', r => r?.conditions?.proxyExternallyAccessible],
    ['Container state', r => r?.conditions?.containerState],
    ['Action', r => r?.action?.type],
    ['Recipients', r => r?.action?.recipients],
    ['Subject', r => r?.message?.subject],
    ['Message', r => r?.message?.body]
  ];
  const present = v => v === undefined ? 'Not recorded' : v === null ? 'Null (stored)' :
    typeof v === 'string' ? (v === '' ? '(empty)' : v) :
    typeof v === 'boolean' ? (v ? 'Yes' : 'No') :
    Array.isArray(v) && v.every(x => typeof x === 'string') ?
      (v.length ? v.map(x => x && !/[\r\n\t]/.test(x) && x === x.trim() ? x : JSON.stringify(x)).join('\n') : '(none)') :
      JSON.stringify(v, null, 2);
  return fields.map(([label, get]) => {
    const before = get(change.previous), after = get(change.rule);
    return {label, before: present(before), after: present(after),
      changed: change.origin === 'create' || JSON.stringify(before) !== JSON.stringify(after)};
  });
}
function renderNotificationReviewEvidence(root, change) {
  const doc = root.ownerDocument;
  const make = (parent, tag, text, cls) => {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    el.textContent = text;
    parent.appendChild(el);
    return el;
  };
  root.replaceChildren();
  root.className = 'notification-review-evidence';
  const subject = change.rule?.message?.subject;
  make(root, 'p', typeof subject === 'string' && subject.trim() ? subject : 'Subject not recorded', 'nre-subject');
  make(root, 'p', 'Rule ID: ' + String(change.rule.id), 'nre-id');
  make(root, 'p', 'Review the configuration only. Saving does not send a test notification.', 'nre-note');
  const rows = notificationReviewRows(change);
  const changed = rows.filter(r => r.changed), unchanged = rows.filter(r => !r.changed);
  function row(parent, item, compare) {
    const short = compare && [item.before, item.after].every(v => v.length <= 24 && !v.includes('\n'));
    const field = make(parent, 'div', '', 'nre-field' + (short ? ' nre-short' : ''));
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
  make(root, 'h4', change.origin === 'create' ? 'New notification' : 'Changes to review');
  if (changed.length) {
    const list = make(root, 'dl', '', 'nre-fields');
    changed.forEach(item => row(list, item, true));
  } else {
    make(root, 'p', 'No change in the displayed rule fields.', 'nre-note');
  }
  if (unchanged.length) {
    const details = make(root, 'details', '', 'nre-unchanged');
    make(details, 'summary', 'Other reviewed rule fields (' + unchanged.length + ')');
    const list = make(details, 'dl', '', 'nre-fields');
    unchanged.forEach(item => row(list, item, false));
  }
  make(root, 'p', 'This review displays the supported rule fields, not every stored metadata field.', 'nre-note');
}
