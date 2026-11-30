# V222 engineer completion

**Status:** RETURNED / STOPPED. Source only. Not merged, not deployed, not model-enabled, and not a visual or owner-acceptance claim.

**Started:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7269364071
**Authority record:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7268798248
**Handoff:** `origin/cto/devproxy-v222-calliope-usable-consent-20261129@8bf2df8bf710d9f25e957eb2b598246f3d9fd390:docs/handoffs/DEVPROXY_V222_CALLIOPE_USABLE_CONSENT.md` (blob `0f89b9c8c90b0bb28bc15ca3077801450bca20f6`)
**Branch:** `engineer/devproxy-v222-calliope-usable-consent-20261129`
**Draft:** https://github.com/leorami/Dev-Tunnel-Proxy/pull/299
**Decision packet:** [DEVPROXY_V222_DELIVERY_DECISION_PACKET.md](DEVPROXY_V222_DELIVERY_DECISION_PACKET.md)
**Protected main:** `590bcf2a980b434f533ddacac43a24a777a933e7`, unchanged.
**Frozen CTO tip:** `cto/devproxy-v222-calliope-usable-consent-20261129@8bf2df8bf710d9f25e957eb2b598246f3d9fd390`, unchanged. Draft #297 remains evidence, not a launched second engineer.
**Tested commit:** `648180e53cb7e511ba276eae7e6962ad46bd8e65` (two commits ahead of the seed, zero behind). This receipt is a documentation commit on top of that SHA. Its own workflow re-run is not part of the tested result.

## What landed

Status, Health, and Reports each gained one per-submission checkbox, "Use local AI for this question (read-only)", plus a disclosure that the question, limited same-session context, and selected local evidence go to the local model configured on this proxy host. That is local processing, not zero transfer, and it cannot heal. The box defaults off, resets after every send, is not stored, and does not send by itself. The body includes `readOnlyModelConsent: true` only when it is checked.

When the box is off, Status keeps the existing repair and observation bypass. When it is on, the question goes to the authenticated Ask API. Model-mode replies are rendered as text, not HTML. Health and Reports post through `DTP.config.apiPath('ai/ask')`. Single-flight and view epoch stay in place. Attribution is in-session only: Local AI (read-only), Explanation, Documentation, or Unavailable, with " — local AI was not used" when a consented ask did not use the model. Stored `dtpCalliopeChat` history is unchanged.

The authenticated Ask response now carries `localModel: {requested, outcome}` with outcome `used`, `not_enabled`, or `unavailable`. It carries no host, model, or private detail. Public `/config` and `ai/health` are unchanged. `DEVPROXY_CALLIOPE_LOCAL_MODEL` stays off unless a later grant sets it.

Each brain turn owns an `AbortController`. The existing 22-second budget and session revocation abort that controller. The local client uses the remaining deadline, capped at 20 seconds. Failover to the second fixed endpoint happens only when the socket never connected and no body bytes were written. An abort, a timeout, or any post-connect error does not retry.

The V216 fixture race is closed in the nonlive adapter. In-process `processOne` work is tracked and awaited before the temp directory is removed, including the v8 host-timeout test. Assertions, timeouts, and the live adapter are unchanged.

New shared files, add-only:

- `status/common.v222-24eeab798cad.css`
- `status/common.v222-4ee198ef1ead.js`

`common.js`, `common.css`, `common.v215-*`, and `global.css` stay byte-identical. The three document references that moved are `status/status.html`, `status/health.html`, and `status/reports.html`.

Diff against the seed at the tested commit: 26 files, +2547 / −71, including this packet. No service was started and no live proxy file was replaced.

## Tests

RED, before the implementation, on the seed:

- The consent UI contract failed because the v222 stylesheet and script were absent.
- A post-connect reset still failed over to the second fixed endpoint.
- An explicit abort still used the 20-second timeout instead of stopping within the deadline.

GREEN, hosted, on `648180e53cb7e511ba276eae7e6962ad46bd8e65`:

- V221 consolidation, Node 22 and Node 24: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46360033064 — 85 passed, 0 failed, 0 skipped, 0 todo on each.
- V216 release lanes, every job including browser, nginx-fixture, libsignal-native, and pure-node shards 0–3 on Node 22 and Node 24: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46360033073
- Supported Node LTS source gate: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46360033088
- V212 secure release candidate: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46360033067
- V198 private Signal ingress: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46360033161

The earlier V216 run on `3cf5d565076eb2b05a401152a7e47717360fc9b7` (https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46359658586) failed only pure-node shard 1 on both Node lines. The v8 host-timeout test removed the temp spool while an abandoned in-process `processOne` was still writing, which surfaced as `MISSING_PRIVATE_QUEUE_DIRECTORY`. Shard 2, the original `ENOTEMPTY` file, already passed on that run. The follow-up commit awaits that same in-process promise before close. The corrected V216 run above is green. This is not a whole-repository pass.

Local scoped `node --test` on the tested commit, no service started:

- Node v22.19.0: 144 tests, 137 passed, 6 failed, 1 cancelled by a 60-second runner cap on `tests/security/v216-frontend-install.test.cjs`, 0 skipped, 0 todo.
- Node v24.22.3: 151 tests, 144 passed, 7 failed, 0 cancelled, 0 skipped, 0 todo.

The local failures are environmental. `rc1-v10` returns `LOADED_CONFIG_UNSAFE` on this Mac, including on the unmodified seed. The v8 install path returns HTTP 400 before the hang path. The v215 nginx fixture returned 200 where it expects 503 after the report file is removed. The v216 nginx case throws `RELEASE_FIXTURE_REQUIRES_ISOLATED_HOSTED_CI` by design. Hosted shard 1, shard 2, and nginx-fixture are the gates for those files, and they passed.

The synthetic browser file passed locally, headless, 4 tests, against the fixture host `devproxy-fixture.invalid`. The IDE browser was not used.

## Pixels

Draft, never merge: https://github.com/leorami/Dev-Tunnel-Proxy/pull/300 at `evidence/devproxy-v222-calliope-consent-visuals-20261129@f2f7e85b8c2ca5889ef5628867bfc3d0c1a08122`. Five PNGs. Classification: synthetic candidate pixels captured from `3cf5d565076eb2b05a401152a7e47717360fc9b7`. The later commit changes only the nonlive drain, its test, and the packet hash. The Status, Health, and Reports bytes are the same. This is not a visual pass.

Owner-private live pixels: `BLOCKED_VISIBLE_PIXEL_TRANSPORT`. Origin namespaces were empty on this return, so the existing Origin transport was not available and was not mirrored.

## Provider

Primary: this Cursor agent. Read-only explore specialists, already finished before implementation: UI and consent `bcfeb051-b854-4ff4-a96a-ae820b273adc`, brain and transport `01f4cb67-7d82-415e-a25f-9f142e776a1b`, fixture teardown `f823be3a-6df0-411d-aea1-69a6be83b5e2`. No further specialists.

## Later notes, not integrated

After STARTED, two non-executable CTO comments landed on #271: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7269418140 and https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7269526667. They point at draft #298 and ask for a later reconciliation of route knowledge and an application-first Status projection. They say they do not supersede this assignment. That source was not edited into this branch.

Trajectory `leorami/human-trajectory-ops` #90 latest comment is STARTED https://github.com/leorami/human-trajectory-ops/issues/90#issuecomment-7269052586. That tree and the shared proxy were not touched.

## Still gated

- Merge of #299, or of the frozen CTO draft #297, into protected `main`.
- Merge of evidence draft #300. It must not merge.
- Setting `DEVPROXY_CALLIOPE_LOCAL_MODEL=1` on any running API. The fixed model identity is unverified.
- Any proxy replacement. V220's bind does not reach the loaded production file. The packet's order stays documentary.
- A live pixel of the owner session. No owner UAT was invited.
- The loaded API bytes remain unknown. No login, probe, or container inspection was used.

STOPPED.
