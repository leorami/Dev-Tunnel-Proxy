# V227 engineer completion

One corrected release of the existing Config API and frontend. The qualified V225 product was not rewritten. No model flag. No Signal activation. No protected merge. This is not owner acceptance.

## Authority

- STARTED: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7288843882
- Authority: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7288691287
- Handoff: `origin/cto/devproxy-v227-corrected-release-20261130@5ac3eb9992155ce473201ab7cba3d8694d8d15b9`
- Prior package: `engineer/devproxy-v226-readonly-mount-recovery-20261130@9e928e3c65fe180bce2e5bcaae50c9431b4fbe0d`
- Qualified product retained: `1ead6a1250577126494ed2b165ed1b1f5f64ffe7`
- Idle check immediately before stop: Trajectory #90 latest comment #7288749142 is RETURNED/STOPPED for STARTED #7284869199.

## Private package

Stamp `v226-release-20261130T102200Z`, then a documented doc-byte correction before create.

- Prior content SHA-256 `da607cc796d5b48a66513b3266b7a7a334126927fd01226694d334a25374e08f` matched before the correction.
- Prior manifest SHA-256 `a6d6b2379da5c5499c8422170cef5dccd530c4f83ee5698a45d4bcee8adeb54a` matched.
- The retained baseline README, `docs/ARCHITECTURE.md`, and `docs/CALLIOPE_ASSISTANT.md` said Calliope heals routes. Those three files were replaced with the qualified Git bytes before any container create. Fresh content SHA-256 `b83f802433bd04cdeff93972a0fe987c78aa1b9767c8686bb502c984e898d34c`, 695 records.
- `assessNestedBindTargets` returned `NESTED_BIND_TARGETS_READY`, 7 targets, no secret bytes.
- Signal enrollment and mailbox environment variables were unset on the running API. Nonenrollment was preserved. `.signal-private` was not copied.
- Loaded `utils/proxyConfigAPI.js` is `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4`, the qualified blob.

## Cutover

Create and start were separate. The candidate id was journaled before start.

- Original, stopped and renamed to `dev-proxy-config-api-v227-preimage-20261130T190700Z`: `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d`
- New canonical API: `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`
- Image unchanged `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`
- Address stayed `172.18.0.6`. Proxy `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` was not reloaded and was not replaced. Worker pin still names that proxy.
- Listeners were ready in 877ms: local 3001 `/admin/check` 401, local 3002 notifications health 200.
- Public health 200, root 200, anonymous status document 302, foreign origin 403.
- Epoch unchanged. The persisted spool's newest file was many days old after startup. The historical scan file is still timestamped 2026-11-03 and was not rewritten.
- Three served documents were switched only after the authenticated API check. Served bytes match the qualified documents. Preimage hashes match the V226 record. Old asset names were left in place. Hashed `common.v225-*` assets were added.

## Acceptance

- R1: met. One canonical API, the original proxy, both listeners, qualified loaded source, report readable as uid 504, eight allowlisted docs readable, authenticated denial boundaries unchanged.
- R2: met on the canonical proxy. Twelve application cards, stale scan date visible, conflict count shown as historical, filter `/encast/` left that card visible, Open points at `/encast/`. Self-Check reported a read-only HTTP HEAD observation and said no repairs were attempted.
- R3: inventory, named encast, and the health-route question returned `local_route_report` with `usedAI` false and `healingPerformed` false. The model checkbox is present and not enabled. Logout made the next ask 302. Clear view is on the panel. Unknown-route and unknown-cause questions fell through to documentation; see defects.
- R4: desktop 1365x900 and phone 390x844 were exercised on a disposable tab. Dark theme text was `rgb(228, 236, 250)`. Keyboard Enter opened Health. Reports loaded the hashed assets. The disposable tab was restored to width 1001 and closed. The owner tab was not resized.
- R5: not rerun. The release reuses the V226 hosted lanes on `5e2e59f6a836c58341eb5b21d6228b2f6c78283a`: V216 run 46400154101, V221 run 46400154135, V212 run 46400154191. No new product test was required.
- R6: the original container is retained stopped under the preimage name. Inverse was not needed. The journal is the private `v227-release-20261130T190700Z` state file.

## Defects

The qualified Calliope guide still has an introduction sentence that says she fixes routing issues, below a banner that says secure mode is observation-only. An unknown route and an unknown-cause question returned documentation excerpts, including that introduction, instead of an explicit unknown answer. That is not a repair, and it is not safe to treat as a new router sprint in this release.

`https://127.0.0.1` is not a trusted login origin. The trusted loopback origins are port 8080. Login through the canonical ngrok origin works. Trusted origins were not changed.

Pixel disposition: `BLOCKED_VISIBLE_PIXEL_TRANSPORT`. Origin returned no namespaces. Original PNGs are in the private release directory only:

- desktop `6c89b55ef1c6a1edac0da21a39f156d75b75c6e2ca4e943b11a3507ea8584967`
- mobile `1039548f1360e3bb23e41560e6c629ad926492e22535f958b8f2fb73419845a5`

No owner UAT. No visual approval.

## Origin

Published `project-template` main was `c7fd045116783cd26d70c55583f0349b9896d0c2` at the handoff boundary and was not republished. No mirror.
