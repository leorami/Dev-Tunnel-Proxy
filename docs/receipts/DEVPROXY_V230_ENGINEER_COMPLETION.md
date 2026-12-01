# V230 engineer completion

Source and one non-running private package. The live V227 API was not replaced. No rollback was executed on the owner host. No model flag change. No Signal activation. No protected merge. This is not owner acceptance and not a visual approval.

## Authority

**STARTED:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7298298049
**Handoff:** `origin/cto/devproxy-v230-workspace-experience-20261130@c56489c9fbc1eaa7750b5556f4e6a1026f26cfb9` (blob `4be026ce7a69b622a20476a4f3de678ea9e8d3c4`, draft #317)
**Integrated candidate:** `9cc12b2cbe61890e3299968945481221af90cacb` merged as `f75ceb06221372bee26698698043212825a7fccf`. Parents are the frozen pin and that candidate. Common ancestor with the V229 return remains `b379bfcee744a9f6684d4d35d3e044eaac5c0429`.
**RED, pushed before implementation:** `57d9af130b439ca58e247c2a8b7b026d71a827c3`
**Tested source:** `4af2b889f898597fde3df1cf86041840424b6025`
This receipt is the only later commit. The hosted lanes below ran on the tested source, not on this receipt.

Draft pull request, base the frozen CTO pin, not protected main: https://github.com/leorami/Dev-Tunnel-Proxy/pull/321

Signal draft #318 was not edited. No specialist was started. One frontend integration. `human-trajectory-ops-app` was still running and was not interrupted.

## What the source does

Applications, Health, Reports, and Routes & configuration share one workspace nav. The compact Menu button stays on the header row, and the open nav wraps onto the next row instead of covering the page. Each context has one primary New route, in the same window. Reports keep a historical catalog, a selected observation, like-for-like comparison or an explained unavailable state, and secondary confirmed retention. `GET reports/read` is bounded and authenticated. It does not publish a filesystem path and it is not a public nginx alias.

The four destinations in the shared header are:

```javascript
['status', '/status', 'Applications'],
['health', '/health', 'Health'],
['reports', '/reports', 'Reports'],
['dashboard', '/dashboard/', 'Routes & configuration'],
```

The report page states its scope as: "Historical catalog, not live health. A selected report is one saved observation. It is not the current Health page."

## Tests

Hosted on `4af2b889f898597fde3df1cf86041840424b6025`. Counts are from the job logs, not from the green status alone.

- V216 `46562160365`: pure-node, each of Node 22 and Node 24, shards 433, 412, 371 and 386, zero fail or skip. Browser 76/76. Nginx fixture 10/10, including `V225_REHEARSAL_MS 6064` and `V226_NESTED_READONLY_CREATE_START=VERIFIED_SYNTHETIC`. Historical libsignal 11/11. Installer macOS 18/18. Lane manifest 2/2. Blocked-capability record 40, not executed.
- V221 `46562160401`: 133/133 on Node 22 and Node 24.
- V212 `46562160538`: runner contract 11/11. The last file in the full-current log is 83/83. That step printed `ALL TESTS PASSED`. Zero fail or skip in those logged summaries.
- Supported Node `46562160363`: both Node lines, step totals 8, 14, 5 and 60, zero fail or skip.
- Signal `46562167141`: official `@signalapp/libsignal-client` 0.108.7, 37/37, zero fail or skip.

Local Node 22.19.0 and Node 24.22.3. The nginx fixture lane was not started. It refused with `RELEASE_FIXTURE_REQUIRES_ISOLATED_HOSTED_CI`.

- V216 pure-node: 433, 412, 368 pass plus 3 skip, and 386 on each Node line. The three skips are `rc2-offline-upstream-native-nginx.integration`. They are not passes. The hosted pure-node shard that contains those cases is 371/371, and the hosted nginx fixture is the other equivalent.
- Browser journeys on this machine: 43/43 across the V230 workspace file, the shared shell, frontend truth, and the status header. The hosted browser lane is the 76/76 result above.

## Pixels

Synthetic originals, Linux runner, artifact `46562160545`, not committed. The capture recorded pull-request merge `ab94e0b21df03277a2e767a89a4c9312acfb8383`. That merge tree equals the tested tree `12cf3c11fce066abe4a05b01f3d175bf132e19fc`. An earlier capture showed the Menu button on the desktop row and below the links on a phone. That defect was fixed in the tested source and the capture was run again. The accepted frames were inspected. Desktop has the four destinations and no Menu button. The open compact nav is a row under the header. Reports show the catalog, UTC times, and the historical-not-live-health sentence. Routes keep one New route.

| Frame | Served | Viewport | Theme | SHA-256 |
| --- | --- | --- | --- | --- |
| applications-desktop-light.png | /status/status.html | 1365x900 | light | `4e045ae34915a9d771cab8f1c680519fb672128b7424d89e8e837801ec8304a9` |
| applications-compact-dark.png | /status/status.html | 390x844 | dark | `2ce41bca2486eb416032c533e740377b2b77c66abfe6c472e0ea42e6aa026740` |
| applications-compact-menu.png | /status/status.html | 390x844 | light | `962c97954de954aac6b668f72f426b008563edd2537a7d1958d0be2d1f67252c` |
| health-desktop-light.png | /status/health.html | 1365x900 | light | `ad7d03ba3ef90c55b7d5331c47ba6ddee775f833deef0c93e44eb02ac24ca8b3` |
| health-compact-dark.png | /status/health.html | 390x844 | dark | `fdf6f589b6bdbe8e311c0d6cb203d8d336ea6e0b614cd7294c9b65c3acda81f7` |
| reports-desktop-light.png | /status/reports.html | 1365x900 | light | `5a70f8d9bf9c4d4bb54bd8ca8a9b53763757d1d199f3d475bcbc7cc07d541f37` |
| reports-empty.png | /status/reports.html | 1365x900 | light | `6507002631096b67fd39e31b153252be54324f16f6c42b12c1d7d2dd45a30da1` |
| reports-compact-dark.png | /status/reports.html | 390x844 | dark | `6d19be983f84b650c0ecec17530eb0cb2b1cc9966bdb4c53f38807695f103822` |
| routes-desktop-light.png | /dashboard/ | 1365x900 | light | `0d565772d82e75787487b3e75f8b7eabdcb2e0d149470422fd0de6bbcbbd27f3` |
| routes-compact-menu.png | /dashboard/ | 390x844 | dark | `b0dbe7c90f1ff87881572028ab3ecd0db84f73f20c5621ff45ffe7ac71650e81` |

`BLOCKED_VISIBLE_PIXEL_TRANSPORT`. These are synthetic fixture frames. They are not canonical private owner pixels, and no owner screenshot was requested or committed.

## Private package

`/private/tmp/devproxy-v230-package-20261130`, directory mode 0700, file mode 0600, not a git checkout, not started, and not mounted into the running API. The V229 package was not overwritten. Its manifest still names source `b177c5fa324e7feebd3588eccd01e027c22128c2`. The V228 package was not overwritten.

- Manifest digest `82b0ace0ed1a63df5c9e2cceded8e848159f8349993d4fe37b74e0ebdd39628d`
- Inverse digest `ab6dbdefcea73181c4e094f329ca6cb5d551a36f6e82018a253fbec85cc22314`
- Bound to tested source `4af2b889f898597fde3df1cf86041840424b6025`
- `running` false and `activationAuthorized` false
- `bindImmediatePreimage` returned `IMMEDIATE_PREIMAGE_METADATA_MATCH`, rollback container `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, binding digest `b50ff80f95033e76177bb1f96ec8cf9444571c9ce38e2eb2271859ce957821fb`. `productionChangeAuthorized` and `liveAttested` are false. The stopped container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` was refused as the inverse.
- Loaded API file is still SHA-256 `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4` (157034 bytes). The package does not claim to be what is served.
- `assessNestedBindTargets` on the live mount graph returned `NESTED_BIND_TARGETS_READY`, 7 nested targets, no secret bytes, `productionChangeAuthorized` false.

Adoption, only after a later grant. Do not use this package as that grant.

1. Refuse unless the running API is `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, the image is `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`, and the address is `172.18.0.6`.
2. Keep proxy `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` unreloaded.
3. The immediate rollback is that running API, retained by the same id when it is stopped. The already stopped container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` is historical retention, not this transaction's inverse.

## Runtime baseline, read-only

- API still running, read-only root, user `504:20`, `no-new-privileges`, address `172.18.0.6`. Historical container still exited. Proxy still the same id.
- `http://127.0.0.1:8080/health.json` 200. `/` 200. `/status` 302 to `/admin/login?redirect=/status`. `POST /devproxy/api/ai/ask` with `Origin: https://evil.example` 403.
- No report refresh, no prune, and no login.

## Not done

No cutover, reload, merge, or new ingress. No future activation is granted. Origin `list_namespaces` was empty again before this receipt, so published Origin main was not re-read here. The last attested Origin main remains `c7fd045116783cd26d70c55583f0349b9896d0c2`. The registry still omits this repo. That gap is separate from `BLOCKED_VISIBLE_PIXEL_TRANSPORT`.
