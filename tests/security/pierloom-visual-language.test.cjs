'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { buildManifest } = require('../../scripts/v224-release-package.cjs');

const ROOT = path.resolve(__dirname, '../..');

function moduleFile() {
  const names = fs.readdirSync(path.join(ROOT, 'status')).filter((name) => (
    /^visual-language\.v233-[0-9a-f]{12}\.js$/.test(name)
  ));
  assert.equal(names.length, 1);
  return path.join(ROOT, 'status', names[0]);
}

const file = moduleFile();
const source = fs.readFileSync(file);
const api = require(file);

test('the module filename is its own content hash', () => {
  const hash = crypto.createHash('sha256').update(source).digest('hex').slice(0, 12);
  assert.equal(path.basename(file), `visual-language.v233-${hash}.js`);
  assert.equal(api.VERSION, 'v233');
});

test('resolution is deterministic and falls back without a picture', () => {
  api.clearCache();
  const icon = api.resolveVisual('section.applications', 'section', 'light', 'icons');
  assert.equal(icon, api.resolveVisual('section.applications', 'section', 'light', 'icons'));
  assert.deepEqual(icon, { kind: 'icon', icon: 'boxes', label: 'Applications', reason: 'icons-mode' });
  assert.equal(api.resolveVisual('section.applications', 'section', 'sunrise', 'sometimes').kind, 'text');
  assert.equal(api.resolveVisual('section.applications', 'card', 'dark', 'adaptive').reason, 'unknown-meaning');
  const picture = api.resolveVisual('state.first-use', 'state', 'dark', 'adaptive');
  assert.equal(picture.kind, 'illustration');
  assert.equal(picture.file.endsWith('.png'), true);
  assert.equal(api.resolveVisual('state.first-use', 'state', 'dark', 'adaptive', { forcedColors: true }).kind, 'icon');
  assert.equal(api.resolveVisual('state.first-use', 'state', 'light', 'icons').kind, 'icon');
  assert.equal(api.resolveVisual('state.first-use', 'state', 'light', 'text').reason, 'text-mode');
  assert.equal(api.resolveVisual('state.empty', 'state', 'light', 'adaptive').reason, 'no-illustration');
});

test('roles and the evidence path use the recorded reading', () => {
  assert.equal(api.meaningForRole('/alpha-web/mcp'), 'role.mcp');
  assert.equal(api.meaningForRole('/.well-known/oauth-authorization-server/alpha-web'), 'role.discovery');
  assert.equal(api.meaningForRole('/shop/api'), 'role.api');
  assert.equal(api.meaningForRole('/assets/app.js'), 'role.assets');
  assert.equal(api.meaningForRole('/gamma-docs/'), 'role.route');
  assert.equal(api.meaningForAttention('failing', 'http'), 'attention.failing');
  assert.equal(api.meaningForAttention('ok-reported', 'transport'), 'attention.transport');
  const card = {
    route: '/alpha-web/',
    signals: {
      'local-proxy': { kind: 'http', status: 200 },
      ngrok: { kind: 'transport_error' },
    },
  };
  const essentials = api.evidenceSteps(card, {
    detailLevel: 'essentials',
    upstream: 'http://alpha-web.invalid:3000',
  });
  assert.deepEqual(essentials.map((step) => step.reading), ['transport problem', '/alpha-web/', '200']);
  assert.equal(essentials[1].reading.includes('upstream'), false);
  const advanced = api.evidenceSteps(card, {
    detailLevel: 'advanced',
    upstream: 'http://alpha-web.invalid:3000',
  });
  assert.equal(advanced[1].reading, '/alpha-web/ · upstream http://alpha-web.invalid:3000');
  assert.match(api.evidenceSentence(essentials), /Last scan only; not live health\.$/);
});

test('generated illustrations match the manifest and contain no private text', () => {
  const banned = ['localhost', '127.0.0.1', '/Users/', 'leorami'];
  const text = source.toString('utf8');
  for (const word of banned) assert.equal(text.includes(word), false, word);
  for (const [meaning, item] of Object.entries(api.ILLUSTRATIONS)) {
    if (!item.addsInformation) {
      assert.equal(Object.keys(item.variants).length, 0, meaning);
      assert.equal(item.reason.length > 20, true);
      continue;
    }
    assert.equal(item.alt.trim().length > 20, true, meaning);
    for (const [theme, variant] of Object.entries(item.variants)) {
      const bytes = fs.readFileSync(path.join(ROOT, 'status', variant.file));
      const fileHash = crypto.createHash('sha256').update(bytes).digest('hex');
      assert.equal(fileHash, variant.sha256);
      assert.equal(path.basename(variant.file).includes(fileHash.slice(0, 12)), true);
      const prompt = api.PROMPTS[`${meaning}:${theme}`];
      assert.equal(crypto.createHash('sha256').update(prompt).digest('hex'), variant.promptHash);
      const result = api.validateAsset(bytes, {
        sha256: variant.sha256,
        alt: item.alt,
        fallback: item.fallback,
        background: [...variant.background],
      });
      assert.equal(result.ok, true, `${meaning} ${theme} ${result.reason}`);
    }
  }
});

test('a tampered illustration is rejected', () => {
  const item = api.ILLUSTRATIONS['state.unavailable'];
  const bytes = Buffer.from(fs.readFileSync(path.join(ROOT, 'status', item.variants.dark.file)));
  bytes[bytes.length - 20] ^= 0xff;
  const result = api.validateAsset(bytes, {
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    alt: item.alt,
    fallback: item.fallback,
    background: [...item.variants.dark.background],
  });
  assert.equal(result.ok, false);
});

test('the workspace package keeps the module and every illustration', () => {
  const manifest = buildManifest(ROOT);
  const paths = new Set(manifest.staticAssets.files.map((item) => item.path));
  const rel = path.relative(ROOT, file);
  assert.equal(paths.has(rel), true, rel);
  for (const item of Object.values(api.ILLUSTRATIONS)) {
    for (const variant of Object.values(item.variants)) {
      assert.equal(paths.has(`status/${variant.file}`), true, variant.file);
    }
  }
});
