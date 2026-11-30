# V226 engineer completion

The qualified source is unchanged from the frozen pin. The read-only nested-bind preflight and the hosted fixture were verified, not rewritten. A fresh non-running private stage now has the missing inert mountpoints. The owner Config API was not recreated. No document was switched. No nginx reload. No model flag. No owner UAT.

Disposition: `READY_FOR_CORRECTED_CUTOVER_AUTHORIZATION`.

## Authority

- STARTED: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7275343150
- Handoff: `origin/cto/devproxy-v226-readonly-mount-recovery-20261130@5e2e59f6a836c58341eb5b21d6228b2f6c78283a`
- Handoff blob: `e9935009190fb89e92fa508787d3b0fc63067d6c`
- The previous owner grant https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7271445707 was already exercised by the V225 attempt. It was not reused.
- Protected `main` at the start and at this return: `590bcf2a980b434f533ddacac43a24a777a933e7`
- Engineer branch: `engineer/devproxy-v226-readonly-mount-recovery-20261130`
- The pull request targets the frozen CTO pin. That pin was not updated.

## Who did the work

One primary, this Cursor session. No specialist was started.

## Source

- Tested tree, identical to the pin: `5e2e59f6a836c58341eb5b21d6228b2f6c78283a`
- Qualified V225 product preserved under it: `1ead6a1250577126494ed2b165ed1b1f5f64ffe7`
- This receipt is documentation on top of that pin. It does not change the preflight, the fixture, or the V225 product.

No in-scope defect showed up, so there is no new RED or GREEN product commit.

`utils/v226-readonly-bind-topology.cjs` stays metadata-only. It resolves each nested target in the deepest covering bind, rejects a missing target, a type mismatch, a symlink, a duplicate destination, and a writable `/app`, and it does not read secret bytes or start Docker. Local Node 22.19.0 and Node 24.22.3: `tests/security/v225-managed-recreate.test.cjs` plus `tests/security/rc1-nested-mount-targets.test.cjs`, 18 pass, 0 fail, on each.

## Hosted evidence already on the tested tree

- RED, missing module, run https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46395787210 at `dd27bc3bcb8613eb19e89fd07c64615cd1237bf5`. Shard 1 on Node 22 and Node 24: 420 tests, 419 pass, 1 fail. The failure is `Cannot find module '../../utils/v226-readonly-bind-topology.cjs'`.
- GREEN, run https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46395958594 at `ffd06bc7977e1af97cb1aa1878298f915b1077e6`. Shard 1 on Node 22 and Node 24: 427 pass, 0 fail. Nginx fixture 10/10.
- Final pin: V216 https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46396299945 success, V221 https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46396299881 success, V212 https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46396300023 success. All three are `5e2e59f6a836c58341eb5b21d6228b2f6c78283a`.

The Linux runner logged `V226_MISSING_TARGET_ENGINE_START=FAILED` and then `V226_NESTED_READONLY_CREATE_START=VERIFIED_SYNTHETIC`. It did not materialize the missing mountpoint. The metadata gate still rejects that graph. That runner is not Docker Desktop and is not owner-runtime proof. The fixture records the 64-character id before start, removes the created-but-unstartable candidate by that id, and checks the repaired graph. V198 and official latest libsignal did not run; this diff does not touch their path filters. Prior successes remain https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46363022381 and https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46097019203. Libsignal was not activated.

## What was actually missing

The restored API is still `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d`, image `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`, user `504:20`, read-only root, `CapDrop ALL`, `no-new-privileges`, address `172.18.0.6`. Loaded `utils/proxyConfigAPI.js` is `81782180cf7821e25f14378837c0a3f88c1234cf2a722ad194e341749c5fbdf3`. Docker 29.9.3, context `desktop-linux`. Inspect reports host paths, not a VM-translated path, so no path mapping was guessed.

The V225 candidate `stage/v225-source-20261130T094221Z` is the `/app` tree that failed. Docker stopped on the first nested mountpoint it could not create under the read-only `/app` bind. These first-level mountpoints were absent there: `.artifacts` (directory), `.env` (file), `apps` (directory), `overrides` (directory), and `build/sites-enabled` (directory; `build` itself exists). The child mountpoints are a different parent. `rc2-ipc` and the activation-secret mountpoint already exist under the persisted artifacts source, which is the checkout `.artifacts` directory, not the candidate tree. Those persisted sources were not modified. No placeholder secret was written.

The stage root is owned by uid 504, its path is not a symlink, and it does not overlap the active product bind, the owner checkout, or the V225 preimages. Three report symlinks (`health.json`, `status.json`, `routes.json`) point into `.artifacts/reports` and match the running product. They are not the mountpoints above.

## Private stage

Stamp `v226-release-20261130T102200Z`, mode 0700, in the existing durable support directory. Not on GitHub.

- Candidate content SHA-256: `da607cc796d5b48a66513b3266b7a7a334126927fd01226694d334a25374e08f`
- Private manifest digest: `a6d6b2379da5c5499c8422170cef5dccd530c4f83ee5698a45d4bcee8adeb54a`
- RC1 helper, after empty `apps` and `overrides` mountpoints were created so its structure contract matched: `STAGED_PRIVATE_MOUNT_TARGETS_ONLY`. It added `.artifacts`, `build/sites-enabled`, and an empty mode-0600 `.env`. `productionChangeAuthorized` is false. This digest is not permission to recreate.

The intended mount array changes only the `/app` source. Every other destination, type, and read-only flag stays the current one. `assessNestedBindTargets` on that array returned `NESTED_BIND_TARGETS_READY`, `checked` 7, `secretBytesRead` false.

Require closure of the three live entrypoints is 47 files, 0 missing, Node builtins only. `status/login.html` is `b78fe69043f6923bbba3471a35798679479499879436fdc7fbe11846fd7321b0`, the same as the V225 manifest. The eight local-doc allowlist files are present, regular, and readable. This tree is not a clean checkout of `1ead6a1250577126494ed2b165ed1b1f5f64ffe7`. README, `docs/ARCHITECTURE.md`, and `docs/CALLIOPE_ASSISTANT.md` are the running baseline bytes, not the qualified Git bytes.

`.signal-private` was not copied. A hardlink onto the product directory was refused with `EPERM`. The product directory inode `275856987` is still the private mutable identity. The V225 stage already holds a separate copy; this stage did not add another. No Signal activation.

Served documents, from the proxy's status bind, still match the V225 preimages: `status.html` `8ead4bbf3437c6364517a3f9834b732b7776fe7f60069c2eaa4a926255b43d35`, `health.html` `11380567f1dba63faf2ce52262a6edbc0f31ea829401c5cd62dfe150bf4834ac`, `reports.html` `ee545a532e43c26bf502656d74d477aa04ac9540f7e552e24f3896ffec8b399f`. The copies inside the product stage and this candidate do not match those served bytes. They were left as retained baseline files.

## Baseline observed, not changed

Proxy `3506d7fe0b81` still started `2026-11-25T22:29:57Z`. Worker pin names that same proxy id. Local `3001 /admin/check` is 401. Local `3002 /devproxy/api/notifications/health` is 200. Public `/health.json` 200, `/` 200, anonymous `/status/status.html` 302, anonymous `/devproxy/api/config/` 302, foreign origin on that config route 403.

## Acceptance

- R1: not met for the candidate. Observed for the restored baseline: one API, the original proxy, the original listeners, and the original three served documents.
- R2, R3, R4: not run. No candidate page was served.
- R5: met for the tested tree named above, by the hosted lanes on that SHA. The local Node 22 and Node 24 runs cover the preflight and the RC1 helper only.
- R6: not run on the owner. The hosted fixture on the tested tree removed a created-but-unstartable candidate by exact id. No owner container was stopped.

Pixel disposition: `BLOCKED_VISIBLE_PIXEL_TRANSPORT`. No public screenshot.

## Gate

No new corrected-transaction grant was present. Trajectory #90 latest at the start was authentic STARTED #7274867420, so the shared runtime was not idle. No owner Docker create, start, stop, rename, or remove. The package is ready for one later corrected transaction and is not itself that authorization.

## Origin

Published `project-template` `main` is `c7fd045116783cd26d70c55583f0349b9896d0c2`. Core blob `fda5e7311b8e0cc692827ad0918fb8fdec1f0250` matches. No private mirror was created. Registration remains absent.
