# V221 engineer completion

**Status:** RETURNED / STOPPED. Source only. Not merged, not activated, not a production-readiness claim.

**Started:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7267871878
**Handoff:** `origin/cto/devproxy-v221-pr-consolidation-20261129@059d9c041f126741a46f3cc9ecfdeb04eb17c516:docs/handoffs/DEVPROXY_V221_PR_CONSOLIDATION.md`
**Branch:** `engineer/devproxy-v221-pr-consolidation-20261129`
**Draft:** https://github.com/leorami/Dev-Tunnel-Proxy/pull/296
**Protected main:** `590bcf2a980b434f533ddacac43a24a777a933e7`, unchanged.
**Tested commit:** `862f789699cb4d519521ff0b98ced152fe09b22b` (one commit ahead of the seed, zero behind). This receipt is a documentation commit on top of that SHA.

## What landed

The current secure `POST .../ai/ask` handler can try the reviewed local read-only model only when all of these are true: the caller is already authenticated, the body sets `readOnlyModelConsent` to boolean true, and the server has `DEVPROXY_CALLIOPE_LOCAL_MODEL=1`. The flag is off unless set. A missing, failed, or rejected model reply falls through to `explainLocalCalliopeCapability`, then `answerFromLocalProjectDocs`. With no consent, that path is the previous one. Replies that fail `validateGroundedReadOnlyReply` are not returned. Healing, execution, production change, live attestation, and network transfer stay false.

Modules and the V181/V182 tests are byte-exact from `219f9b9ec3` (#221). The V187 overlay compiler and installed-API patch were not ported. The handler tests are new and use an injected fake completion. No Ollama process, model download, or external call.

`utils/proxyConfigAPI.js` blob on the tested commit: `3b60914acb26faa40ee1b0385a4c5ea1f970f543`. That is a source identity, not a claim about the running process.

Diff against the seed: 19 files, +1463 / -8. No UI files.

## Tests

RED before the handler change: `tests/calliope/v221-consented-model-ask.test.cjs` failed on the consent schema and on the missing model-before-explain order.

GREEN after the change, local Node v24.22.3, no service started: the Calliope suite, the two adopted security tests, the current Ask contract, the V212 secure handler, and the release-lane manifest. 49 passed, 0 failed, 0 cancelled, 0 skipped, 0 todo.

Hosted, on `862f789699cb4d519521ff0b98ced152fe09b22b`:

- V221 lane, Node 22 and Node 24: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46348137337 — 75 passed, 0 failed, 0 skipped, 0 todo on each.
- V216 release lanes, including the two adopted tests: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46348137343
- Every check on draft #296 for that commit passed, including pure-node on 22 and 24, nginx-fixture, libsignal-native, and browser.

This is the PR's check set for that commit. It is not a claim that every historical suite was re-run by hand.

## PR dispositions

See [DEVPROXY_V221_PR_DISPOSITION.md](DEVPROXY_V221_PR_DISPOSITION.md). Recount against this seed: 188 open, 45 heads already ancestors, 143 not. Adopted the Calliope model lane and the #31 and #83 tests. Held activation overlays, evidence branches, observer, old MCP, screenshot transport, snapshots, and the other conflicts named there. 103 heads add no missing source path and were not reapplied. Nothing was closed or merged.

## Consumer compatibility

Coordination comment https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7267310560. Result: **UNKNOWN**.

No already-authorized channel in this assignment returns the process-loaded bytes of `utils/proxyConfigAPI.js`, the loaded `utils/admin-session-security.cjs`, or effective trusted-origin membership. Establishing that would need `docker exec`, a login, a new probe, or an HTTP request. None of those were used. The checkout, the nginx mount, and the frontend were not treated as the loaded API. No origin value, session, or credential is recorded here. The comparison targets remain blob `7a22ec61531ac7b39c01370e41196775904c274f` and policy blob `39b86e023ae24abdd747835b04803764cdb1c14c`.

## Future delivery and rollback

Not executed. The eight-prefix candidate was not edited. V220's decision stands: a single-file bind does not reach the loaded production file.

From the V220 return, the loaded file is production preimage git blob `d3d64a9c84ed64265abccee95a46e4c712ef67c1`, SHA256 `41fca1f8ec25bacfb202bbd4073835bef60499992485ba9227afce02f04f86b1`, size 19008, host and container inode `200730336`. The nginx master is pid 1 and has not reloaded since container start `2026-11-25T22:29:57.392889334Z`. The unused candidate is production blob `ba7772c19d8834baa92d45d598b0e04159b99dd8` (the preimage plus the eight `^~` prefixes).

A later delivery, only under a separate owner grant and only while Trajectory is idle, would: record a private preimage of the exact mounted file and its include closure; keep the route bundle and app auth; replace the one existing managed proxy as a whole, not by the bind that V220 showed does not reach the loaded file; keep that preimage as the rollback. A new mount topology needs its own isolated validation. It was not assumed to be atomic, and it was not started.

## Still gated

- Merge of #296, or of #295, into protected `main`.
- Setting `DEVPROXY_CALLIOPE_LOCAL_MODEL=1` on any running API. The source does not turn the model on.
- Any nginx reload, remount, or proxy replacement.
- Trajectory primary remains the recorded STARTED assignment #90/7267394198. Later #90/7268006941 says the owner reported completion, but no RETURNED source was published. That assignment was not edited, and the shared proxy was not touched.

No new credential, screenshot transport, or owner courier.
