# V229 engineer completion

Source and one non-running private package. The live V227 API was not replaced. No rollback was executed on the owner host. No model flag change. No Signal activation. No protected merge. This is not owner acceptance and not a visual approval.

## Authority

**STARTED:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7294918351
**Handoff:** `origin/cto/devproxy-v229-release-integrity-20261130@b379bfcee744a9f6684d4d35d3e044eaac5c0429`
**Tested source:** `b177c5fa324e7feebd3588eccd01e027c22128c2`
This receipt is the only later commit. The hosted lanes below ran on the tested source, not on this receipt.

## Local reproducibility

The V228 local RED logs were read before any fix. They were not rerun until green.

- `rc1-v8-route-transaction-spool-integration`: `503 !== 200` and `503 !== 422`. The success and validation-denial cases took 564 ms and 279 ms against a 75 ms wall-clock deadline that also covers manifest reads, HMAC submit, fsync and the in-process host. The same two cases failed on the V227 tree. The no-host case stayed `503 ACTIVATION_INDETERMINATE`. This is fixture starvation, not a host rejection.
- `rc1-v10-loaded-config-identity-nonlive`: the success case returned `503 !== 200` once inside the Node 24 shard after 3369 ms. The ordinary fixture budget is 2000 ms. The 80 ms hang case passed and stayed quarantined.
- `rc2-worker-release-closure` on Node 22: `3 !== 2` after one deliberate sibling mutation. The implementation allows three whole snapshots. The extra read was another shared-ancestor mtime/ctime change during the bounded retry, then a stable match. It was not a false match and not a stage or file change.

The positive v8 cases now use an injected clock that does not advance and a wait that does not settle, so real spool work cannot consume the 75 ms budget. The no-host case still uses a real 75 ms deadline and still expects quarantine. The V10 success case keeps the ordinary 2000 ms number for the other cases and uses the fence's existing 20000 ms ceiling only for that success case, with the same frozen adapter clock. The 80 ms hang case is unchanged. The V207 test still performs the real sibling mutation and still requires exactly two complete reads; ancestor stats after that mutation are pinned so a later `/tmp` update cannot consume the second retry. Production timeouts, HMAC, fsync, identity, rollback, quarantine, replay and response checks were not weakened.

## Tests

Hosted on `b177c5fa324e7feebd3588eccd01e027c22128c2`. Counts are from the job logs, not from the green status alone.

- V216 `46538521954`: pure-node, each of Node 22 and Node 24, shards 438, 427, 351 and 382, zero fail or skip. Browser 61/61. Nginx fixture 10/10, including `V225_REHEARSAL_MS 8645` and `V226_NESTED_READONLY_CREATE_START=VERIFIED_SYNTHETIC`. Historical libsignal 11/11. Blocked-capability record 40, not executed.
- V221 `46538525145`: 133/133 on Node 22 and Node 24.
- V212 `46538528749`: runner contract 11/11. Full-current final file 82/82. Zero fail or skip in the logged summaries.
- Supported Node `46538532122`: both Node lines, step totals 8, 14, 5 and 59, zero fail or skip.
- Signal `46538536045`: official `@signalapp/libsignal-client` 0.108.7, 37/37, zero fail or skip.

Local Node 22.19.0 and Node 24.22.3. Nginx was not started.

- V216 pure-node: the same 438, 427, 348 pass plus 3 skip, and 382 on each Node line. The three skips are `rc2-offline-upstream-native-nginx.integration`. They are not passes. The hosted nginx shard is the equivalent and was 351/351.
- V221 file set: 133/133 on each Node line.
- Signal file set: 37/37 on each Node line after installing 0.108.7 in a temporary prefix outside the repo. Without `V192_LIBSIGNAL_PACKAGE_ROOT` the same files fail closed with `V192_LIBSIGNAL_PACKAGE_ROOT_REQUIRED`.
- Supported Node steps, run as separate processes the way the workflow runs them: 8, 14, 5 and 59, zero fail. One earlier combined process under load reported `WORKER_CLOSURE_UNSAFE` instead of `TEST_ONLY_WORKER_CLOSURE_MISMATCH` for a changed module. That file alone is 14/14 on both Node lines, and the hosted step is 14/14. The combined result is not counted as a pass.

## Private package

`/private/tmp/devproxy-v229-package-20261130`, directory mode 0700, not a git checkout, not started. The V228 package at `/private/tmp/devproxy-v228-package-20261130` was not overwritten.

- Manifest digest `6de6e7b37b97a2d782cf2d1027d6db2ce78d69e66a8fb5783e84c2bc8bf643b3`
- Bound to tested source `b177c5fa324e7feebd3588eccd01e027c22128c2`
- 52 files are byte-identical to the V228 package. The eight reviewed docs are the same bytes as the V228 `reviewed-docs` overlay, now staged inside `api-source` at mode 0600, uid 504, which is the runtime user.
- `bindImmediatePreimage` returned `IMMEDIATE_PREIMAGE_METADATA_MATCH`, rollback container `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, binding digest `db692639474c9deee67c98517da5b972db7ae185ba147d0776e1db41b5d959cc`. `productionChangeAuthorized` and `liveAttested` are false. The stopped container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` was refused as the inverse.
- Loaded API file is still SHA-256 `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4` (157034 bytes). The package does not claim to be what is served.
- `assessNestedBindTargets` on the live mount graph returned `NESTED_BIND_TARGETS_READY`, 7 nested targets, no secret bytes, `productionChangeAuthorized` false.
- Historical worker files outside this API closure, not staged: `scripts/rc2-supervised-mac-host-worker.cjs`, `utils/rc2-private-host-worker-pin.cjs`, `utils/rc2-exclusive-host-worker-service.cjs`, `utils/rc2-pending-host-worker.cjs`, `utils/rc2-mac-host-worker.cjs`, `utils/rc1-host-mount-locked-docker-driver.cjs`, `utils/host-execfile-adapter.cjs`.

Adoption, only after a later grant. Do not use this package as that grant.

1. Refuse unless the running API is `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, the image is `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`, and the address is `172.18.0.6`.
2. Keep proxy `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` unreloaded.
3. The immediate rollback is that running API, retained by the same id when it is stopped. The already stopped container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` is historical retention, not this transaction's inverse.

The hosted nginx fixture removed the failed candidate by its exact id and started the immediate preimage again. That rehearsal did not run on the owner host. The V228 receipt's inverse sentence is corrected in the tested source.

## Runtime baseline, read-only

- API still running, read-only root, user `504:20`, `no-new-privileges`, address `172.18.0.6`. Historical container still exited. Proxy still the same id.
- `http://127.0.0.1:8080/health.json` 200. `/` 200. `/status` 302. `POST /devproxy/api/ai/ask` with `Origin: https://evil.example` 403.
- No report refresh and no browser resize.

## Visual

`BLOCKED_VISIBLE_PIXEL_TRANSPORT`. Origin `list_namespaces` returned no namespaces at the start and again before this receipt. No UI change was made. No specialist was started: the three local failures were identified from the saved V228 logs and the adapter and snapshot source.

## Not done

No cutover, reload, merge, or new ingress. No future activation is granted. Origin `list_namespaces` was empty, so published Origin main was not re-read here; the last attested Origin main remains `c7fd045116783cd26d70c55583f0349b9896d0c2` and Core `fda5e7311b8e0cc692827ad0918fb8fdec1f0250`. The registry still omits this repo. Signal endpoint longevity remains #271/7292692860 and is not this closure.
