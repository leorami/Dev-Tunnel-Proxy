'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { buildManifest } = require('../../scripts/v224-release-package.cjs');

const ROOT = path.resolve(__dirname, '../..');
const NOW = Date.parse('2026-12-10T12:00:00.000Z');

function moduleFile() {
  const names = fs.readdirSync(path.join(ROOT, 'status')).filter((name) => (
    /^visual-language\.v235-[0-9a-f]{12}\.js$/.test(name)
  ));
  assert.equal(names.length, 1);
  return path.join(ROOT, 'status', names[0]);
}

const file = moduleFile();
const source = fs.readFileSync(file);
const api = require(file);

function record(extra) {
  return api.expression.migrateStored(Object.assign({ expression: { version: 2, explicit: {} } }, extra || {}));
}

test('the v235 module filename is its own content hash and keeps v233 and v234', () => {
  const hash = crypto.createHash('sha256').update(source).digest('hex').slice(0, 12);
  assert.equal(path.basename(file), `visual-language.v235-${hash}.js`);
  assert.equal(api.VERSION, 'v235');
  const statusDir = fs.readdirSync(path.join(ROOT, 'status'));
  assert.equal(statusDir.filter((name) => /^visual-language\.v233-[0-9a-f]{12}\.js$/.test(name)).length, 1);
  assert.equal(statusDir.filter((name) => /^visual-language\.v234-[0-9a-f]{12}\.js$/.test(name)).length, 1);
  const html = fs.readFileSync(path.join(ROOT, 'status/status.html'), 'utf8');
  const reports = fs.readFileSync(path.join(ROOT, 'status/reports.html'), 'utf8');
  assert.match(html, new RegExp(`/status/${path.basename(file)}`));
  assert.match(reports, new RegExp(`/status/${path.basename(file)}`));
  assert.equal(html.includes('visual-language.v233-'), false);
});

test('resolution order is context, explicit, context default, then theme default', () => {
  const theme = api.expression.resolveExpression({
    theme: 'light',
    explicit: {},
    inferred: null,
    consent: null,
  });
  assert.deepEqual(theme.values, {
    iconography: 'adaptive',
    inlineWords: 'off',
    depth: 'standard',
    density: 'comfortable',
    layout: 'grid',
  });
  assert.deepEqual(Object.values(theme.sources), [
    'theme-default', 'theme-default', 'theme-default', 'theme-default', 'theme-default',
  ]);
  assert.deepEqual(api.expression.THEME_DEFAULTS.dark, api.expression.THEME_DEFAULTS.light);

  const navigation = api.expression.resolveExpression({ context: 'navigation', explicit: {} });
  assert.equal(navigation.values.iconography, 'icons');
  assert.equal(navigation.sources.iconography, 'context-default');
  assert.equal(navigation.values.inlineWords, 'off');
  assert.equal(navigation.values.depth, 'brief');
  assert.equal(navigation.sources.depth, 'context-default');
  assert.equal(navigation.sources.density, 'theme-default');

  const discovery = api.expression.resolveExpression({ context: 'discovery', explicit: {} });
  assert.equal(discovery.values.depth, 'guided');
  assert.equal(discovery.sources.depth, 'context-default');
  assert.equal(discovery.values.iconography, 'adaptive');

  const explanation = api.expression.resolveExpression({
    context: 'explanation',
    explicit: { depth: 'brief' },
    contexts: { explanation: { inlineWords: 'off' } },
  });
  assert.equal(explanation.values.depth, 'brief');
  assert.equal(explanation.sources.depth, 'explicit');
  assert.equal(explanation.values.inlineWords, 'off');
  assert.equal(explanation.sources.inlineWords, 'explicit-context');
  assert.equal(explanation.sources.density, 'theme-default');

  const kept = api.expression.resolveExpression({
    context: 'explanation',
    explicit: { depth: 'brief' },
    contexts: { explanation: { depth: 'guided' } },
  });
  assert.equal(kept.values.depth, 'guided');
  assert.equal(kept.sources.depth, 'explicit-context');

  const trying = api.expression.resolveExpression({
    context: 'explanation',
    explicit: { depth: 'brief' },
    contexts: { explanation: { depth: 'standard' } },
    trial: { context: 'explanation', key: 'depth', value: 'guided' },
  });
  assert.equal(trying.values.depth, 'guided');
  assert.equal(trying.sources.depth, 'trial');
  assert.equal(trying.sources.layout, 'theme-default');
});

test('an inferred value is never applied, even with consent', () => {
  const consented = api.expression.resolveExpression({
    theme: 'light',
    explicit: { density: 'compact' },
    inferred: { depth: 'guided', layout: 'column', iconography: 'icons' },
    consent: { source: 'vites', scope: 'expression', receipt: 'receipt-1' },
  });
  assert.equal(consented.values.density, 'compact');
  assert.equal(consented.sources.density, 'explicit');
  assert.equal(consented.values.depth, 'standard');
  assert.equal(consented.sources.depth, 'theme-default');
  assert.equal(consented.values.layout, 'grid');
  assert.equal(consented.sources.depth === 'inferred', false);
  assert.deepEqual(consented.ignored.map((item) => item.reason), [
    'suggestion-only', 'suggestion-only', 'suggestion-only',
  ]);

  const missing = api.expression.resolveExpression({
    explicit: {},
    inferred: { depth: 'guided' },
    consent: { source: 'vites', scope: 'other', receipt: 'receipt-1' },
  });
  assert.equal(missing.sources.depth, 'theme-default');
  assert.equal(missing.ignored[0].reason, 'consent-required');
  assert.equal(api.expression.resolveExpression({
    inferred: { depth: 'guided' },
    consent: { source: 'vites', scope: 'expression', receipt: '   ' },
  }).ignored[0].reason, 'consent-required');
});

test('a saved expression migrates once and a legacy visual mode does not override it', () => {
  assert.equal(api.expression.migrateStored({ visualMode: 'icons' }).version, 2);
  assert.deepEqual(api.expression.migrateStored({ visualMode: 'icons' }).explicit, { iconography: 'icons' });
  assert.deepEqual(api.expression.migrateStored({ visualMode: 'text' }).contexts, {});
  const saved = api.expression.migrateStored({
    visualMode: 'text',
    expression: { version: 1, explicit: { depth: 'guided' } },
  });
  assert.equal(saved.version, 2);
  assert.deepEqual(saved.explicit, { depth: 'guided' });
  assert.equal(Object.hasOwn(saved.explicit, 'iconography'), false);
  assert.deepEqual(saved.dismissed, []);
  assert.deepEqual(saved.feedback, {});
  const current = api.expression.migrateStored({
    visualMode: 'icons',
    expression: {
      version: 2,
      explicit: { layout: 'column' },
      contexts: { explanation: { depth: 'guided', depthExtra: 'nope' } },
      dismissed: [{ id: 'feedback:explanation:depth:guided', basis: 'feedback' }, { id: '', basis: 'feedback' }],
      feedback: { explanation: { clear: 1, hard: 2, note: 'secret' }, navigation: { clear: 'no' } },
    },
  });
  assert.deepEqual(current.explicit, { layout: 'column' });
  assert.deepEqual(current.contexts.explanation, { depth: 'guided' });
  assert.deepEqual(current.dismissed, [{ id: 'feedback:explanation:depth:guided', basis: 'feedback' }]);
  assert.deepEqual(current.feedback.explanation, { clear: 1, hard: 2 });
  assert.equal(Object.hasOwn(current.feedback, 'navigation'), false);
});

test('every suggestion names its basis and stays hidden until that basis changes', () => {
  const explained = api.expression.resolveExpression({ context: 'explanation', explicit: { inlineWords: 'off', depth: 'brief' } });
  const content = api.expression.suggest({
    context: 'explanation',
    resolved: explained,
    feedback: {},
    platform: {},
    vites: null,
    dismissed: [],
  });
  const inline = content.find((item) => item.id === 'content:explanation:inlineWords:on');
  assert.equal(inline.basis, 'content');
  assert.equal(inline.value, 'on');
  assert.equal(inline.reason, 'An explanation can show the word it is talking about.');
  assert.equal(content.some((item) => item.basis === 'feedback'), false);

  const navigation = api.expression.resolveExpression({ context: 'navigation', explicit: { depth: 'guided' } });
  const quiet = api.expression.suggest({ context: 'navigation', resolved: navigation, dismissed: [] });
  const brief = quiet.find((item) => item.id === 'content:navigation:depth:brief');
  assert.equal(brief.basis, 'content');
  assert.equal(brief.reason, 'Routine navigation stays brief so the page stays quiet.');

  const discovery = api.expression.resolveExpression({ context: 'discovery', explicit: { depth: 'brief' } });
  const firstLook = api.expression.suggest({ context: 'discovery', resolved: discovery, dismissed: [] });
  assert.equal(firstLook.find((item) => item.id === 'content:discovery:depth:guided').reason, 'A first look has more to explain than a routine page.');

  const contrasted = api.expression.suggest({
    context: 'explanation',
    resolved: api.expression.resolveExpression({ context: 'explanation', explicit: {} }),
    platform: { moreContrast: true },
    dismissed: [],
  });
  assert.equal(contrasted.find((item) => item.basis === 'platform').reason, 'Your display asked for stronger contrast, so pictures stay off.');
  const still = api.expression.suggest({
    context: 'explanation',
    resolved: api.expression.resolveExpression({ context: 'explanation', explicit: { iconography: 'text' } }),
    platform: { forcedColors: true, reducedMotion: true },
    dismissed: [],
  });
  assert.equal(still.some((item) => item.basis === 'platform'), false);

  const motion = api.expression.suggest({
    context: 'discovery',
    resolved: api.expression.resolveExpression({ context: 'discovery', explicit: {} }),
    platform: { reducedMotion: true },
    dismissed: [],
  });
  assert.equal(motion.find((item) => item.id === 'platform:motion:iconography:icons').value, 'icons');

  const stored = record();
  const voted = api.expression.recordFeedback(stored, 'explanation', 'hard');
  const guided = api.expression.resolveExpression({
    context: 'explanation',
    explicit: voted.explicit,
    contexts: voted.contexts,
  });
  const feedback = api.expression.suggest({
    context: 'explanation',
    resolved: guided,
    feedback: voted.feedback,
    dismissed: [],
  });
  const hard = feedback.find((item) => item.basis === 'feedback');
  assert.equal(hard.reason, 'You marked an explanation hard to follow.');
  assert.equal(hard.value, 'guided');
  const hidden = api.expression.dismissSuggestion(voted, hard);
  assert.equal(api.expression.suggest({
    context: 'explanation',
    resolved: guided,
    feedback: voted.feedback,
    dismissed: hidden.dismissed,
  }).some((item) => item.id === hard.id), false);
  assert.equal(api.expression.suggest({
    context: 'explanation',
    resolved: guided,
    feedback: voted.feedback,
    dismissed: [{ id: hard.id, basis: 'content' }],
  }).some((item) => item.id === hard.id && item.basis === 'feedback'), true);
});

test('a trial is memory only and undo restores the previous values', () => {
  const resolved = api.expression.resolveExpression({ context: 'explanation', explicit: { depth: 'brief' } });
  const suggestion = api.expression.suggest({ context: 'explanation', resolved, dismissed: [] })
    .find((item) => item.key === 'depth');
  const trial = api.expression.createTrial(resolved, suggestion);
  assert.equal(trial.values.depth, suggestion.value);
  assert.equal(trial.sources.depth, 'trial');
  assert.equal(trial.undo().values.depth, 'brief');
  assert.equal(trial.undo().sources.depth, 'explicit');
  assert.equal(JSON.stringify(trial).includes('setTimeout'), false);
});

test('comparison checks the facts and not the presentation', () => {
  const current = { depth: 'brief', iconography: 'text' };
  const proposed = { depth: 'guided', iconography: 'icons' };
  const same = api.expression.compare(current, proposed, () => 'Alpha web. Last scan only; not live health.');
  assert.equal(same.equal, true);
  assert.equal(same.currentFacts, same.proposedFacts);
  const changed = api.expression.compare(current, proposed, (values) => values.depth);
  assert.equal(changed.equal, false);
  assert.equal(changed.currentFacts, 'brief');
  assert.equal(changed.proposedFacts, 'guided');
});

test('feedback counts a vote and records nothing else', () => {
  let stored = record();
  stored = api.expression.recordFeedback(stored, 'explanation', 'clear');
  stored = api.expression.recordFeedback(stored, 'explanation', 'hard');
  stored = api.expression.recordFeedback(stored, 'navigation', 'later');
  stored = api.expression.recordFeedback(stored, 'unknown', 'hard');
  assert.deepEqual(stored.feedback.explanation, { clear: 1, hard: 1 });
  assert.equal(Object.hasOwn(stored.feedback, 'navigation'), false);
  const dumped = JSON.stringify(stored.feedback);
  assert.equal(/time|stamp|text|route|url/i.test(dumped), false);
  stored = api.expression.clearFeedback(stored);
  assert.deepEqual(stored.feedback, {});
  const kept = api.expression.keepSuggestion(record(), {
    id: 'feedback:explanation:depth:guided',
    context: 'explanation',
    key: 'depth',
    value: 'guided',
    basis: 'feedback',
  });
  assert.deepEqual(kept.contexts.explanation, { depth: 'guided' });
  assert.deepEqual(api.expression.removeContext(kept, 'explanation').contexts, {});
  assert.deepEqual(api.expression.restoreDefaults(kept).explicit, {});
  assert.deepEqual(api.expression.restoreDefaults(kept).contexts, {});
});

test('the VITES boundary accepts one consented receipt and rejects everything else', () => {
  const accepted = api.expression.vites.accept({
    source: 'vites',
    scope: 'expression',
    receipt: 'receipt-1',
    issuedAt: '2026-12-01T00:00:00.000Z',
    expiresAt: '2026-12-31T00:00:00.000Z',
    context: 'explanation',
    values: { depth: 'guided', layout: 'later' },
  }, NOW);
  assert.equal(accepted.rejected, undefined);
  assert.equal(accepted.provenance.source, 'vites');
  assert.equal(accepted.provenance.receipt, 'receipt-1');
  assert.deepEqual(accepted.provenance.keys, ['depth']);
  assert.equal(accepted.suggestions.length, 1);
  assert.equal(accepted.suggestions[0].basis, 'vites');
  assert.equal(accepted.suggestions[0].value, 'guided');
  assert.equal(accepted.suggestions[0].context, 'explanation');
  assert.match(accepted.suggestions[0].reason, /consented VITES/i);

  const shown = api.expression.suggest({
    context: 'explanation',
    resolved: api.expression.resolveExpression({ context: 'explanation', explicit: { depth: 'brief' } }),
    vites: {
      source: 'vites',
      scope: 'expression',
      receipt: 'receipt-1',
      issuedAt: '2026-12-01T00:00:00.000Z',
      expiresAt: '2026-12-31T00:00:00.000Z',
      context: 'explanation',
      values: { depth: 'guided' },
    },
    now: NOW,
    dismissed: [],
  });
  assert.equal(shown.some((item) => item.basis === 'vites' && item.value === 'guided'), true);
  assert.equal(api.expression.suggest({
    context: 'navigation',
    resolved: api.expression.resolveExpression({ context: 'navigation', explicit: {} }),
    vites: accepted,
    now: NOW,
    dismissed: [],
  }).some((item) => item.basis === 'vites'), false);

  assert.equal(api.expression.vites.accept(null, NOW).reason, 'missing');
  assert.equal(api.expression.vites.accept({
    source: 'vites', scope: 'expression', receipt: '   ',
    issuedAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-31T00:00:00.000Z', values: { depth: 'guided' },
  }, NOW).reason, 'missing-receipt');
  assert.equal(api.expression.vites.accept({
    source: 'vites', scope: 'profile', receipt: 'receipt-1',
    issuedAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-31T00:00:00.000Z', values: { depth: 'guided' },
  }, NOW).reason, 'wrong-scope');
  assert.equal(api.expression.vites.accept({
    source: 'other', scope: 'expression', receipt: 'receipt-1',
    issuedAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-31T00:00:00.000Z', values: { depth: 'guided' },
  }, NOW).reason, 'wrong-source');
  assert.equal(api.expression.vites.accept({
    source: 'vites', scope: 'expression', receipt: 'receipt-1',
    issuedAt: '2020-01-01T00:00:00.000Z', expiresAt: '2020-01-02T00:00:00.000Z', values: { depth: 'guided' },
  }, NOW).reason, 'expired');
  assert.equal(api.expression.vites.accept({
    source: 'vites', scope: 'expression', receipt: 'receipt-1',
    issuedAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-31T00:00:00.000Z', values: { depth: 'later' },
  }, NOW).reason, 'invalid-value');
});

test('the module does not call the network or storage', () => {
  assert.equal(/localStorage|sessionStorage|indexedDB|XMLHttpRequest|sendBeacon|setTimeout|setInterval|speechSynthesis/.test(source.toString('utf8')), false);
  let calls = 0;
  const original = global.fetch;
  global.fetch = () => { calls += 1; return Promise.reject(new Error('network')); };
  try {
    api.expression.resolveExpression({ inferred: { depth: 'guided' }, consent: null });
    api.expression.suggest({ context: 'explanation', resolved: api.expression.resolveExpression({ context: 'explanation' }), vites: null, dismissed: [] });
    api.expression.vites.accept(null, NOW);
    api.expression.recordFeedback(record(), 'explanation', 'hard');
  } finally {
    global.fetch = original;
  }
  assert.equal(calls, 0);
});

test('the workspace package keeps v235 and the retained modules', () => {
  const manifest = buildManifest(ROOT);
  const paths = new Set(manifest.staticAssets.files.map((item) => item.path));
  assert.equal(paths.has(path.relative(ROOT, file)), true);
  assert.equal([...paths].some((item) => item.includes('visual-language.v234-')), true);
  assert.equal([...paths].some((item) => item.includes('visual-language.v233-')), true);
});
