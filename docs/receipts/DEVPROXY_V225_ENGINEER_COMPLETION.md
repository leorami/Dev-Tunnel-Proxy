# V225 engineer completion

The qualified source is on the engineer branch. The authorized recreate did not start. The original Config API was restored and is serving. No document was switched. No nginx reload. No model flag. No owner UAT.

## Authority

- STARTED: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7274288544
- Handoff: `origin/cto/devproxy-v225-qualified-cutover-20261130@28723146359b5d137c9ae137b822a5d808acc972`
- Handoff blob: `b0fe2f3282671caa28300c4a5a5bf10b21d889a0`
- Owner grant read before STARTED and again before the recreate: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7271445707
- CI reconciliation read, not a new assignment: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7274239428
- Protected `main` at the start and at this return: `590bcf2a980b434f533ddacac43a24a777a933e7`
- Engineer branch: `engineer/devproxy-v225-qualified-cutover-20261130`
- Draft PR: https://github.com/leorami/Dev-Tunnel-Proxy/pull/306
- The PR targets the frozen CTO pin. That pin was not updated.

## Who did the work

One primary, this Cursor session. No specialist was started. Status cards and Calliope answers still share `utils/status-application-projection.cjs`.

## Product commits

- RED: `44d964dfcb0b4e80a911e3a77623ee934918fe64` (actual attention was `ok-reported`)
- Fix: `59a66a933e8021b4b24ed44fd4cdd7a9267e16e6`
- Qualified tip, including the hosted inverse fixture: `1ead6a1250577126494ed2b165ed1b1f5f64ffe7`

This receipt is documentation on top of that tip. It is not a second qualification.

## What the source does

- A 200 primary whose required MCP child has a transport error is `attention: warning`. It is not `ok-reported` and it is not `failing`. The child stays `disposition: transport`, the error text is not copied, and Diagnose remains on warning cards.
- A non-MCP child transport error does not change a clean primary. A primary 5xx stays `failing`.
- New files: `status/common.v225-6162b8b4977b.css` and `status/common.v225-3364ca42136a.js` (`3364ca42136a03479a314a4cdd2c586ab7c9ec5f22433819176244d2afc814bc`). The v215, v222, v223, and v224 bundles were not edited.
- Ordinary inventory questions still name the applications from that projection. The three composers load the same v225 bundle.

## Hosted evidence on `1ead6a1250577126494ed2b165ed1b1f5f64ffe7`

- V221: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46394154801 success.
- V216: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46394154793 success. Nginx fixture 9/9, including the forced-address rehearsal. Browser 61/61. Libsignal native pin 11/11. Pure-node jobs on Node 22 and Node 24 succeeded, which means the lane runner saw no fail, cancel, skip, or todo in those jobs.
- V212: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46394154590 success.
- Supported Node: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46394154591 success.
- V198 did not run. This diff does not touch its path filter. Prior success on ancestor `a22052611444169b15ca5be20456415c5d177f57`: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46363022381
- Official latest libsignal did not run. This diff does not touch its path filter. Prior success on ancestor `00b613b97bfe0e01827e4d8bf9cfff68ee64a4b4`: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46097019203

The hosted rehearsal logged `V225_REHEARSAL_MS 2926` and `reload_ms 2630`. It forced a new address, saw the stale static upstream, reloaded the same proxy once, restored the original container, reloaded once more, and restored a document preimage. No owner port was published. The listener deadline used for the live attempt stayed 45 seconds, and the reload deadline stayed 20 seconds.

Local Node 24 pure-node shard 2 skipped the three native-nginx cases in `tests/security/rc2-offline-upstream-native-nginx.integration.test.cjs`. That file refuses to start nginx on this host. The same file ran in the hosted pure-node jobs above. The skip is local-only.

Browser frames from the hosted lane are `SOURCE_RECONSTRUCTED_PREVIEW`. They are not owner pixels.

## Private package

Directory stamp `v225-release-20261130T094409Z` in the existing durable support directory, mode 0700. Not on GitHub. The earlier stamp `v225-release-20261130T094221Z` holds the inspect and the three document preimages.

- Helper digest: `1fced7d1748409f1e9987749567401a6f1e3f408e55173637cd1abec69c7764d` for source `1ead6a1250577126494ed2b165ed1b1f5f64ffe7`. Helper code `V225_RELEASE_PACKAGE`. `productionChangeAuthorized` and `deployed` are false. This digest is not permission to recreate.
- Private manifest digest: `f67bc8d668506695359190c11769725ed9e66bf17a02bd2a64b4a5cb0acbad81`
- Non-running source root stamp `v225-source-20261130T094221Z`, next to the active product bind, not replacing it. Thirteen closure files were overlaid from the Git blobs. Login page hash matches the candidate. README, `docs/ARCHITECTURE.md`, and `docs/CALLIOPE_ASSISTANT.md` differ from the candidate and were kept as the running baseline. Eight `.signal-private` files stayed mode 600, the same as the running tree.
- Served document preimage, copied before the attempt: `status.html` `8ead4bbf3437c6364517a3f9834b732b7776fe7f60069c2eaa4a926255b43d35`, `health.html` `11380567f1dba63faf2ce52262a6edbc0f31ea829401c5cd62dfe150bf4834ac`, `reports.html` `ee545a532e43c26bf502656d74d477aa04ac9540f7e552e24f3896ffec8b399f`. Mode 644. These hashes still match the served files.
- The API upstreams are static names `dev-proxy-config-api:3001` and `:3002`. `open_file_cache` is absent. `resolver` appears only on other variable upstreams. It does not cover the Config API.

## Activation

Not performed. The original API is the running API.

Fresh check before the attempt: Trajectory #90 latest comment #7274657154 is a continuity checkpoint of terminal #7271831652, not a new STARTED. Issue #271 latest comment was the V225 STARTED. The worker pin matched the proxy. The API container was still `5029fb453742`, image `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`, address `172.18.0.6`.

The attempt stopped `dev-proxy-config-api` and renamed it to `dev-proxy-config-api-v215-preimage-20261130T094221Z`. `docker run` of the replacement failed before the process started:

`rootfs at "/app/.artifacts": create mountpoint for /app/.artifacts mount: ... read-only file system`

Current Docker cannot create the nested binds on a read-only root. The failed container `90f8181e4035` was created and never started. It was removed. The preimage was renamed back to `dev-proxy-config-api` and started. The automated inverse had stopped at an identity check because that failed container had no recorded id; the manual restore is the one that completed.

After restore: loaded `utils/proxyConfigAPI.js` is `81782180cf7821e25f14378837c0a3f88c1234cf2a722ad194e341749c5fbdf3`. Address `172.18.0.6`. Local `3001 /admin/check` is 401. Local `3002 /devproxy/api/notifications/health` is 200. Proxy container `3506d7fe0b81` still started `2026-11-25T22:29:57Z`. No reload. Public health 200, root 200, anonymous private API 302, foreign origin 403. Epoch and session-file hashes match the pre-attempt values. The worker pin still matches the proxy. The two copied v225 asset files were removed because no document referenced them. There was no second recreate.

## Acceptance

- R1: not met for the candidate. The canonical API is the restored preimage. One API, the original proxy, the original listeners, and the original three documents. No extra container remains.
- R2, R3, R4: not run on the candidate. The served pages are still the v215 documents. Hosted browser 61/61 is a source preview, not the canonical app.
- R5: met for the source tip named above. The local native-nginx skip is the hosted-only guard, and those cases passed in the hosted pure-node jobs.
- R6: the preimage was retained and then restored to the canonical name. The post-restore checks above match the pre-attempt boundary. The open defect is the Docker read-only nested-mount create. It is not an application-card defect.

Pixel disposition: `BLOCKED_VISIBLE_PIXEL_TRANSPORT`. No canonical candidate page was served, so no owner-original PNG was captured. No public screenshot.

## One remaining blocker

Do not recreate the API again until a create path can apply the same read-only root and the same nested binds. Do not drop read-only, pin an address, reload nginx, or switch the documents while the API is still the preimage. This receipt is not a request for a second grant.

## Origin

Published `project-template` `main` was `c7fd045116783cd26d70c55583f0349b9896d0c2` at the V224 boundary and was not re-published for this return. The private registry was not re-read. No mirror was created. The registration gap stands.
