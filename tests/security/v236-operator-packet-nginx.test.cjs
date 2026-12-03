'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SCENARIOS, runScenario, createDockerBackend } = require('../../scripts/v236-operator-packet-rehearsal.cjs');

const image = process.env.DEVPROXY_V234_FIXTURE_IMAGE || 'nginx:1.26.3-alpine';

// Disposable containers only: every scenario builds the real emitted packet
// from observed inspect data, executes it, injects the stated failure and
// recovers through the identity-bound executor. Run in isolated CI; the owner
// host must not run fixtures that start nginx.
for (const scenario of SCENARIOS) {
  test(`V236 emitted packet recovery in disposable containers: ${scenario}`, { timeout: 240000 }, () => {
    const report = runScenario(scenario, () => createDockerBackend({ image }));
    assert.equal(report.productionChangeAuthorized, false);
    assert.equal(report.liveAttested, false);
    assert.match(report.retainedProxyId, /^[a-f0-9]{64}$/);
    assert.match(report.retainedApiId, /^[a-f0-9]{64}$/);
    if (report.exposed) {
      assert.notEqual(report.baselineProxyId, report.retainedProxyId);
      assert.notEqual(report.baselineProxyId, report.candidateProxyId);
    }
    console.log(`V236_PACKET_${scenario.toUpperCase().replace(/-/g, '_')}_MS ${report.elapsedMs}`);
  });
}
