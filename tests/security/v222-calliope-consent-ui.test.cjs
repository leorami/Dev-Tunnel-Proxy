'use strict';

// V222 browser/handler contract for the existing Status, Health, and Reports composers.
// No listener, browser, or owner data. The shared controller is the content-hashed bundle
// the documents actually load, not the untouched unversioned common.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../..');
const STATUS = path.join(ROOT, 'status');
const LABEL = 'Use local AI for this question (read-only)';
const DISCLOSURE = 'This question, limited same-session context, and selected local evidence are sent to the local model configured on this proxy host. That is local processing, not zero transfer, and it cannot heal.';
const V215_CSS = 'common.v215-42c0928ec30a.css';
const V215_JS = 'common.v215-dfd52e64df59.js';

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function read(name) {
  return fs.readFileSync(path.join(STATUS, name), 'utf8');
}

function currentAsset(html, kind) {
  const match = html.match(new RegExp(`/status/(common\\.v230-[0-9a-f]{12}\\.${kind})`));
  assert.ok(match, `missing v230 ${kind} reference`);
  return match[1];
}

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `missing ${name}`);
  let depth = 0;
  let seen = false;
  for (let i = source.indexOf('{', start); i < source.length; i += 1) {
    if (source[i] === '{') {
      depth += 1;
      seen = true;
    } else if (source[i] === '}') {
      depth -= 1;
      if (seen && depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unclosed ${name}`);
}

function loadFunctions(source) {
  const body = `${extractFunction(source, 'calliopeAskBody')}\n${extractFunction(source, 'calliopeAttribution')}\n({calliopeAskBody, calliopeAttribution})`;
  return vm.runInNewContext(body, {}, {timeout: 1000});
}

test('v222 documents share one hashed pair and the v215 bytes stay immutable', () => {
  const health = read('health.html');
  const reports = read('reports.html');
  const status = read('status.html');
  const cssName = currentAsset(health, 'css');
  const jsName = currentAsset(health, 'js');
  const cssBytes = fs.readFileSync(path.join(STATUS, cssName));
  const jsBytes = fs.readFileSync(path.join(STATUS, jsName));
  assert.equal(cssName, `common.v230-${sha256(cssBytes).slice(0, 12)}.css`);
  assert.equal(jsName, `common.v230-${sha256(jsBytes).slice(0, 12)}.js`);
  assert.equal(sha256(fs.readFileSync(path.join(STATUS, 'common.v225-6162b8b4977b.css'))).slice(0, 12), '6162b8b4977b');
  assert.equal(sha256(fs.readFileSync(path.join(STATUS, 'common.v225-3364ca42136a.js'))).slice(0, 12), '3364ca42136a');
  assert.equal(sha256(fs.readFileSync(path.join(STATUS, 'common.v224-6162b8b4977b.css'))).slice(0, 12), '6162b8b4977b');
  assert.equal(sha256(fs.readFileSync(path.join(STATUS, 'common.v224-cbf04e5980fd.js'))).slice(0, 12), 'cbf04e5980fd');
  assert.equal(sha256(fs.readFileSync(path.join(STATUS, 'common.v223-690b457cf425.css'))).slice(0, 12), '690b457cf425');
  assert.equal(sha256(fs.readFileSync(path.join(STATUS, 'common.v223-52b33a397593.js'))).slice(0, 12), '52b33a397593');
  assert.equal(sha256(fs.readFileSync(path.join(STATUS, 'common.v222-24eeab798cad.css'))).slice(0, 12), '24eeab798cad');
  assert.equal(sha256(fs.readFileSync(path.join(STATUS, 'common.v222-4ee198ef1ead.js'))).slice(0, 12), '4ee198ef1ead');
  for (const html of [health, reports, status]) {
    assert.match(html, new RegExp(`href="/status/${cssName}" data-dtp-shared-style="v230"`));
    assert.match(html, new RegExp(`src="/status/${jsName}"`));
    assert.doesNotMatch(html, /href="\/status\/common\.css"/);
    assert.doesNotMatch(html, /src="\/status\/common\.js"/);
    assert.doesNotMatch(html, /common\.v215-/);
  }
  assert.match(health, /src="\/status\/config\.js"/);
  const frozenCss = fs.readFileSync(path.join(STATUS, V215_CSS));
  const frozenJs = fs.readFileSync(path.join(STATUS, V215_JS));
  assert.equal(sha256(frozenCss).slice(0, 12), '42c0928ec30a');
  assert.equal(sha256(frozenJs).slice(0, 12), 'dfd52e64df59');
  assert.deepEqual(frozenCss, fs.readFileSync(path.join(STATUS, 'common.css')));
  assert.match(read('common.js'), /href='\/status\/common\.css'/);
  assert.doesNotMatch(read('common.js'), /aiLocalModelConsent/);
});

test('both composers offer one per-submission local read-only choice and do not persist it', () => {
  const shared = read(currentAsset(read('health.html'), 'js'));
  const status = read('status.html');
  for (const source of [shared, status]) {
    assert.equal([...source.matchAll(/id="aiLocalModelConsent"/g)].length, 1);
    assert.match(source, new RegExp(`aria-describedby="aiLocalModelDisclosure"[^>]*>\\s*${LABEL.replace(/[()]/g, '\\$&')}|${LABEL.replace(/[()]/g, '\\$&')}`));
    assert.match(source, new RegExp(DISCLOSURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.doesNotMatch(source, /id="aiLocalModelConsent"[^>]*\bchecked\b/);
    assert.doesNotMatch(source, /localStorage\.setItem\([^)]*aiLocalModelConsent/);
    assert.doesNotMatch(source, /localStorage\.setItem\([^)]*readOnlyModelConsent/);
    assert.match(source, /function calliopeAskBody\(/);
    assert.match(source, /function calliopeAttribution\(/);
    assert.match(source, /consentBox\.checked = false|aiLocalModelConsent'\)[\s\S]{0,180}\.checked = false/);
  }
  assert.match(shared, /DTP\.config\.apiPath\('ai\/ask'\)/);
  assert.doesNotMatch(shared, /fetch\('\/devproxy\/api\/ai\/ask'/);
  assert.match(status, /!localModelRequested && isRepairIntentFollowUp\(q\) && !isRouteEvidenceQuestion\(q\)/);
  assert.match(status, /function isRouteEvidenceQuestion/);
  assert.match(status, /activeAskSeq/);
  assert.match(status, /chatEpoch/);
  assert.match(shared, /sharedAskInFlight/);
  assert.match(shared, /sharedViewEpoch/);
  assert.match(status, /mode === 'local_model_readonly'/);
  assert.match(status, /presentation\.plain === true/);
  assert.match(status, /textContent = text/);
  const fn = loadFunctions(shared);
  assert.equal(JSON.stringify(fn.calliopeAskBody('hello', false)), JSON.stringify({query: 'hello'}));
  assert.equal(JSON.stringify(fn.calliopeAskBody('hello', true)), JSON.stringify({query: 'hello', readOnlyModelConsent: true}));
  assert.equal(fn.calliopeAttribution({httpOk: true, ok: true, mode: 'local_model_readonly', usedAI: true}, true), 'Local AI (read-only)');
  assert.equal(fn.calliopeAttribution({httpOk: true, ok: true, mode: 'local_observation_limits', usedAI: false}, false), 'Explanation');
  assert.equal(fn.calliopeAttribution({httpOk: true, ok: true, mode: 'local_reviewed_heal_explain', usedAI: false}, true), 'Explanation — local AI was not used');
  assert.equal(fn.calliopeAttribution({httpOk: true, ok: true, mode: 'local_documentation', usedAI: false}, false), 'Documentation');
  assert.equal(fn.calliopeAttribution({httpOk: false}, true), 'Unavailable — local AI was not used');
  assert.equal(fn.calliopeAttribution({httpOk: true, ok: true, mode: 'local_route_report', scanGeneratedAt: '2026-01-02T11:59:00.000Z', scanStale: false, usedAI: false}, false), 'Scan evidence (last scan 2026-01-02T11:59:00.000Z)');
  assert.equal(fn.calliopeAttribution({httpOk: true, ok: true, mode: 'local_route_report', scanGeneratedAt: '2026-01-02T11:59:00.000Z', scanStale: true, usedAI: false}, true), 'Scan evidence (last scan 2026-01-02T11:59:00.000Z, stale) — local AI was not used');
  assert.equal(loadFunctions(status).calliopeAttribution({httpOk: true, ok: true, mode: 'local_documentation', usedAI: false}, true), 'Documentation — local AI was not used');
});
