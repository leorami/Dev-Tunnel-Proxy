/* Design-only renderer for validated Reports comparison results. */
function paintComparisonEvidence(panel, result, names = []) {
  const root = panel.querySelector('[data-report-comparison-text]');
  root.replaceChildren();
  const append = (parent, tag, text, cls) => {
    const el = parent.ownerDocument.createElement(tag);
    if (cls) el.className = cls;
    el.textContent = text;
    parent.appendChild(el);
    return el;
  };
  if (!result || result.available !== true || names.length !== 2 || names.some(n => typeof n !== 'string' || !n)) {
    panel.setAttribute('data-report-comparison', 'unavailable');
    append(root, 'p', (result && result.reason) || 'Comparison is unavailable until two readable like-for-like reports are selected.', 'comparison-note');
    return;
  }
  panel.setAttribute('data-report-comparison', 'available');
  const distinct = result.distinctTargets || result.distinctTimes;
  append(root, 'p', distinct ? 'Different targets or observation times. These saved reports do not establish a live health change.' : 'Like-for-like saved observations. These reports do not establish current health.', 'comparison-note');
  const grid = append(root, 'div', '', 'comparison-evidence');
  for (const [index, side] of ['left', 'right'].entries()) {
    const card = append(grid, 'section', '', 'comparison-observation');
    append(card, 'h3', 'Report ' + (index + 1), 'comparison-kicker');
    append(card, 'p', names[index], 'comparison-name');
    const list = append(card, 'dl', '', 'comparison-fields');
    for (const pair of result.pairs || []) {
      append(list, 'dt', pair.label === 'Observed at' ? 'Observed at (UTC)' : pair.label);
      append(list, 'dd', String(pair[side]));
    }
    if (result.status) {
      append(list, 'dt', 'Reported status');
      append(list, 'dd', String(result.status[side]), 'comparison-status');
    }
  }
}
