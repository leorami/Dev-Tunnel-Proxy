'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { buildManifest } = require('../../scripts/v224-release-package.cjs');

const ROOT = path.resolve(__dirname, '../..');
const BANNED = /localhost|127\.0\.0\.1|\/Users\/|leorami/;

function moduleFile() {
  const names = fs.readdirSync(path.join(ROOT, 'status')).filter((name) => (
    /^visual-language\.v234-[0-9a-f]{12}\.js$/.test(name)
  ));
  assert.equal(names.length, 1);
  return path.join(ROOT, 'status', names[0]);
}

const file = moduleFile();
const source = fs.readFileSync(file);
const api = require(file);

test('the v234 module filename is its own content hash and keeps v233', () => {
  const hash = crypto.createHash('sha256').update(source).digest('hex').slice(0, 12);
  assert.equal(path.basename(file), `visual-language.v234-${hash}.js`);
  assert.equal(api.VERSION, 'v234');
  const previous = fs.readdirSync(path.join(ROOT, 'status')).filter((name) => (
    /^visual-language\.v233-[0-9a-f]{12}\.js$/.test(name)
  ));
  assert.equal(previous.length, 1);
  const html = fs.readFileSync(path.join(ROOT, 'status/status.html'), 'utf8');
  assert.equal(html.includes('visual-language.v233-'), false);
  assert.match(html, /\/status\/visual-language\.v235-[0-9a-f]{12}\.js/);
  assert.equal(html.includes(path.basename(file)), false);
});

test('expression resolution keeps explicit choices, theme defaults and consent apart', () => {
  const defaults = api.expression.resolveExpression({
    theme: 'light',
    explicit: {},
    inferred: null,
    consent: null,
  });
  assert.deepEqual(defaults.values, {
    iconography: 'adaptive',
    inlineWords: 'off',
    depth: 'standard',
    density: 'comfortable',
    layout: 'grid',
  });
  assert.deepEqual(Object.values(defaults.sources), ['default', 'default', 'default', 'default', 'default']);
  assert.deepEqual(api.expression.THEME_DEFAULTS.dark, api.expression.THEME_DEFAULTS.light);
  const custom = api.expression.resolveExpression({
    theme: 'dark',
    explicit: {},
    inferred: null,
    consent: null,
    defaults: {
      iconography: 'text',
      inlineWords: 'on',
      depth: 'brief',
      density: 'compact',
      layout: 'column',
    },
  });
  assert.equal(custom.values.layout, 'column');
  assert.equal(custom.sources.layout, 'default');

  const rejected = api.expression.resolveExpression({
    theme: 'dark',
    explicit: { density: 'compact', depth: 'nope', extra: true },
    inferred: { depth: 'guided', layout: 'column', iconography: 'icons' },
    consent: { source: 'vites', scope: 'other', receipt: 'receipt-1' },
  });
  assert.equal(rejected.values.density, 'compact');
  assert.equal(rejected.sources.density, 'explicit');
  assert.equal(rejected.values.depth, 'standard');
  assert.equal(rejected.sources.depth, 'default');
  assert.equal(rejected.values.layout, 'grid');
  assert.deepEqual(rejected.ignored.map((item) => item.reason), ['consent-required', 'consent-required', 'consent-required']);

  const accepted = api.expression.resolveExpression({
    theme: 'light',
    explicit: { density: 'compact' },
    inferred: { depth: 'guided', density: 'comfortable', layout: 'column' },
    consent: { source: 'vites', scope: 'expression', receipt: 'receipt-1' },
  });
  assert.equal(accepted.values.density, 'compact');
  assert.equal(accepted.sources.density, 'explicit');
  assert.equal(accepted.values.depth, 'guided');
  assert.equal(accepted.sources.depth, 'inferred');
  assert.equal(accepted.values.layout, 'column');
  assert.equal(accepted.sources.layout, 'inferred');
  assert.equal(accepted.ignored.length, 0);

  const blank = api.expression.resolveExpression({
    theme: 'light',
    explicit: {},
    inferred: { depth: 'guided' },
    consent: { source: 'vites', scope: 'expression', receipt: '   ' },
  });
  assert.equal(blank.sources.depth, 'default');
  assert.equal(blank.ignored[0].reason, 'consent-required');
  assert.deepEqual(api.expression.normalizeExplicit(null), {});
  assert.deepEqual(api.expression.normalizeExplicit({ iconography: 'icons', depth: 'later' }), { iconography: 'icons' });
});

test('a legacy visual mode migrates once and does not override a saved expression', () => {
  assert.deepEqual(api.expression.migrateStored({ visualMode: 'icons' }), {
    version: 1,
    explicit: { iconography: 'icons' },
  });
  assert.deepEqual(api.expression.migrateStored({ visualMode: 'text' }).explicit, { iconography: 'text' });
  const saved = api.expression.migrateStored({
    visualMode: 'text',
    expression: { version: 1, explicit: { depth: 'guided' } },
  });
  assert.deepEqual(saved.explicit, { depth: 'guided' });
  assert.equal(Object.hasOwn(saved.explicit, 'iconography'), false);
});

test('explanations add wording and not a new fact source', () => {
  const meanings = [
    'attention.failing', 'attention.mixed', 'attention.warning', 'attention.unknown',
    'attention.reported', 'attention.ok-reported', 'attention.transport', 'attention.stale',
    'state.first-use', 'state.empty', 'state.unavailable',
  ];
  for (const meaning of meanings) {
    const text = api.expression.explanation(meaning);
    assert.equal(text.length > 40, true, meaning);
    assert.equal(BANNED.test(text), false, meaning);
    assert.equal(/password|token|secret/i.test(text), false, meaning);
  }
  assert.equal(api.expression.explanation('attention.missing'), '');
});

test('inline words mark a term once and do not touch storage or the network', () => {
  const marks = api.inlineWords.plan('The application route uses the tunnel. The application route again. MCP and last scan upstream.');
  const terms = marks.map((mark) => mark.term.toLowerCase());
  assert.deepEqual(terms, ['application', 'route', 'tunnel', 'mcp', 'last scan', 'upstream']);
  assert.equal(new Set(terms).size, terms.length);
  assert.equal(api.inlineWords.plan('applications routes').length, 0);
  assert.equal(api.inlineWords.apply(null), 0);
  assert.equal(api.inlineWords.TERMS.length >= 6, true);
  let calls = 0;
  const original = global.fetch;
  global.fetch = () => { calls += 1; return Promise.reject(new Error('network')); };
  try {
    api.expression.resolveExpression({ theme: 'light', explicit: {}, inferred: { depth: 'guided' }, consent: null });
    api.inlineWords.plan('application');
    api.readAloud.splitSentences('Hello. World!');
    api.readAloud.localVoices({ getVoices() { return [{ localService: false }]; } });
  } finally {
    global.fetch = original;
  }
  assert.equal(calls, 0);
  assert.equal(/localStorage|speechSynthesis|XMLHttpRequest|sendBeacon|indexedDB/.test(source.toString('utf8')), false);
});

test('read aloud splits sentences and will not speak a remote voice', () => {
  assert.deepEqual(
    [...api.readAloud.splitSentences('  Alpha.\nBeta!  Gamma?  ')],
    ['Alpha.', 'Beta!', 'Gamma?'],
  );
  assert.equal(api.readAloud.splitSentences('   ').length, 0);
  const spoken = [];
  const synth = {
    getVoices() {
      return [
        { name: 'Remote', localService: false },
        { name: 'Local', localService: true },
      ];
    },
    cancel() {},
    speak(utterance) { spoken.push(utterance); },
    addEventListener() { throw new Error('player must not subscribe'); },
  };
  globalThis.SpeechSynthesisUtterance = class SpeechSynthesisUtterance {
    constructor(text) {
      this.text = text;
      this.voice = null;
      this.onend = null;
    }
  };
  const player = api.readAloud.createPlayer(synth);
  assert.equal(player.available(), true);
  player.load('Alpha. Beta.');
  player.play();
  assert.equal(spoken[0].text, 'Alpha.');
  assert.equal(spoken[0].voice.name, 'Local');
  assert.equal(spoken[0].voice.localService, true);
  assert.equal(player.snapshot().index, 0);
  assert.equal(player.snapshot().state, 'playing');
  player.pause();
  assert.equal(player.snapshot().state, 'paused');
  assert.equal(player.snapshot().index, 0);
  player.resume();
  assert.equal(spoken.at(-1).text, 'Alpha.');
  spoken.at(-1).onend();
  assert.equal(player.snapshot().index, 1);
  assert.equal(spoken.at(-1).text, 'Beta.');
  player.stop('Reading stopped because the report on this page changed.');
  assert.equal(player.snapshot().state, 'idle');
  assert.equal(player.snapshot().reason, 'Reading stopped because the report on this page changed.');

  const remoteOnly = {
    getVoices() { return [{ name: 'Cloud', localService: false }]; },
    speak() { throw new Error('spoke'); },
    cancel() {},
  };
  const quiet = api.readAloud.createPlayer(remoteOnly);
  assert.equal(quiet.available(), false);
  quiet.load('Hello.');
  quiet.play();
  assert.equal(quiet.snapshot().state === 'playing', false);
});

test('the workspace package keeps v234 and the retained v233 module', () => {
  const manifest = buildManifest(ROOT);
  const paths = new Set(manifest.staticAssets.files.map((item) => item.path));
  assert.equal(paths.has(path.relative(ROOT, file)), true);
  const retained = [...paths].filter((item) => item.includes('visual-language.v233-'));
  assert.equal(retained.length, 1);
});
