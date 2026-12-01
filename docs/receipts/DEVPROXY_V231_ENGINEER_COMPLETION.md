# V231 engineer completion

Source and one non-running private package. The live API was not replaced. No rollback was executed on the owner host. No model flag change. No Signal activation. No protected merge. This is not owner acceptance and not a visual approval.

## Authority

**STARTED:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7301850309
**Handoff:** `origin/cto/devproxy-v231-complete-workspace-release-20261130@9d77013423cb9842b196bd869ccdc4a73736bf09:docs/handoffs/DEVPROXY_V231_COMPLETE_WORKSPACE_RELEASE.md` (blob `2939f06d0e9043facf3b702a69ea192e4a10fb79`, draft #324)
**Integrated candidates:** public entry `f23dbb09e2fe26c2b1fb48fa2543bbc46355e482` and monitoring settings `e5aa30cb7665cd27f78f9f4aab5495d517de1588`. Evidence-only #320 and #323 were not merged. Signal #318 was not edited.
**RED, pushed before implementation:** `121f3bf`
**Tested source:** `fc1db760d9d0dc0ff64cc80d0972672fc7091825`
This receipt is the only later commit. The hosted lanes below ran on the tested source, not on this receipt.

Draft pull request, base the frozen CTO pin, not protected main: https://github.com/leorami/Dev-Tunnel-Proxy/pull/325

Protected main remained `590bcf2a980b434f533ddacac43a24a777a933e7`. The frozen pin remained `9d77013423cb9842b196bd869ccdc4a73736bf09`. No second primary was started.

Owner-direct #271/7316954295 is in this tested source. Header badges keep a fixed 36px square box, and the title beside them can wrap. The hosted browser lane includes that geometry check.

## What the source does

Settings mounts the monitoring component once, inside the existing Settings disclosure, and only after that disclosure is opened. The copy says reported configuration. It does not claim a live scanner state.

Report reads open the file and check the descriptor. A replaced file is not returned, including when Linux reuses the inode. Growth past the limit is refused as too large. File modification time and a validated observation time are labeled separately, with an explicit UTC zone. Comparison does not call empty or mismatched reports like-for-like.

Applications keep the conflict count and a link to the detail. The first conflicted card stays inside a 390px viewport with the menu closed. Applications, Health, Reports, and Routes share the workspace nav grammar. The release stage keeps `status/` and `dashboard/` on their own paths. The fixture installer can roll back to the immediate preimage. The historical stopped container is not that preimage.

## Tests

Hosted on `fc1db760d9d0dc0ff64cc80d0972672fc7091825`. Counts are from the job logs.

- V216 `46687137807`: pure-node, each of Node 22 and Node 24, shards 456, 411, 355 and 392, zero fail or skip. Browser 99/99. Nginx fixture 10/10, including `V225_REHEARSAL_MS 5630` and `V226_NESTED_READONLY_CREATE_START=VERIFIED_SYNTHETIC`. Historical libsignal 11/11. Installer macOS 18/18. Lane manifest 2/2. Blocked-capability record 40, not executed.
- V221 `46687137600`: 133/133 on Node 22 and Node 24.
- V212 `46687137707`: runner contract 11/11. The last file in the full-current log is 83/83. That step printed `ALL TESTS PASSED`. Zero fail or skip in those logged summaries.
- Supported Node `46687137818`: both Node lines, step totals 8, 14, 5 and 60, zero fail or skip.
- Signal `46687137574`: official `@signalapp/libsignal-client` 0.108.7, 37/37, zero fail or skip.

Local Node 22.19.0 and Node 24.22.3 on `3421eb3`, the commit before the badge-only change: pure-node 1611 pass, 0 fail, 3 skip. Those three skips are `rc2-offline-upstream-native-nginx.integration`. They are not passes. The hosted pure-node shards above contain those cases with zero skips, and the hosted nginx fixture is the other equivalent. The nginx fixture lane was not started locally. It refused with `RELEASE_FIXTURE_REQUIRES_ISOLATED_HOSTED_CI`.

The local browser lane on `3421eb3` was 89 pass and 2 fail. One fail is the macOS notifications probe of `127.0.0.1:17888/health`, which hosted Linux does not make. The other was the application counts sitting inside a closed disclosure. That is fixed in the tested source, and the hosted browser lane is the 99/99 result above. On this machine, the badge geometry test and the compact first-card test passed on the tested source.

## Pixels

Synthetic originals, Linux runner, artifact `46687137606`, not committed. The capture recorded pull-request merge `0d85d943d21259fa3fe85008d79c141fff5d293a`. Its parents are the frozen pin and the tested source. `status/status.html` is blob `340ecfe1e06e49bcd9e35401b18a75f81def2548` on both. All 15 downloaded frames match the manifest hashes and the recorded dimensions. The compact applications frame shows circular header badges, the conflict count, the first application card and its actions in the first viewport, and the menu closed.

| Frame | Served | Viewport | Theme | SHA-256 |
| --- | --- | --- | --- | --- |
| applications-compact-closed.png | /status/status.html | 390x844 | light | `6f61713e325b1e7cdb86ef8d66b1489e8b170e2fa45dee8f35719e92ff2b3d9c` |
| applications-compact-open.png | /status/status.html | 390x844 | light | `1fc00cfa9fd92358be202ac276456612b99b097d1aa2f74dfd902659576d3bd7` |
| routes-desktop.png | /dashboard/ | 1365x900 | light | `fbf1f2c81293920cad944ed9ae02ed2b111fbad11672dca5e5ae7aefa10d8527` |
| welcome-light.png | /status/index.html | 1365x900 | light | `2b7fd4c3dfba65269870cc82ffb93de30a13b442c766ccc06e8cf9f00af7fd8b` |
| welcome-dark.png | /status/index.html | 390x844 | dark | `b6b131cb0c79fe6fbc55fc555854715ff9192ce53f6e364ef5b60caf346b886a` |
| login-light.png | /status/login.html | 1365x900 | light | `3a159947c2373630cf6db2d3da6b1f5fce814590b35739d31d29c7cb55aadc9b` |
| login-dark.png | /status/login.html | 390x844 | dark | `37040c8a973287af38362f1af532a5af705ff5c80c414fb70648eacfa7dae4c6` |
| reports-selected-desktop.png | /status/reports.html | 1365x900 | light | `e74a8db36eb6d4b7a3371bbf508749d523781714e8a6d9ac1dec049d08db41ed` |
| reports-compared-desktop.png | /status/reports.html | 1365x900 | light | `3883b35bc989df6f8b04f8a249dc4903968a8b0558f34793b80db7f80a95d4b5` |
| reports-unavailable-compact.png | /status/reports.html | 390x844 | dark | `7334798254aac9e1af6b2afdfa0480d7312a77b4c548170a3a9fdb45605fa440` |
| reports-retention-desktop.png | /status/reports.html | 1365x900 | light | `491bc030a734e8193a2b0b799c781467cecc886932ddb5a44cf53eb2a0059cc9` |
| consent-desktop.png | /status/status.html | 1365x900 | light | `a7dc11d48d6429e6955029c018cc9d716cd941cfee186513ce929da3c979605e` |
| settings-unavailable-compact.png | /status/status.html | 390x844 | light | `10f7493c2b0737588ad7c83b3d61ec6230f459db3813f4e6e64de39697e9afde` |
| settings-uncertain-compact.png | /status/status.html | 390x844 | light | `54f79549508900c85fc2633e63884210ee9cf542f0ca495768532329c9ff94c6` |
| settings-saved-compact.png | /status/status.html | 390x844 | light | `3e93b73239de0bee542e6f941d35ed43ead3f074a722b55c83f57f29d5f2eda1` |

`BLOCKED_VISIBLE_PIXEL_TRANSPORT`. These are synthetic fixture frames. They are not canonical private owner pixels, and no owner screenshot was requested or committed.

## Private package

`/private/tmp/devproxy-v231-package-20261130`, directory mode 0700, file mode 0600, not a git checkout, not started, and not mounted into the running API. The V230 package was not overwritten.

- Manifest file SHA-256 `f05dce49eb55232f2f7f953b54e1fe1b66e896bd5c388f6e50560b0e05b17fdc`
- Manifest digest field `4c682dcfc1964f5a8e2a845dcea226e2820c7fba121cb254d5458c8b601ff4b7`
- Inverse file SHA-256 `ca503aa7365c74ac858cb2d77a507c4aec9e58e86bfd69e8da314e6f1a753091`
- Bound to tested source `fc1db760d9d0dc0ff64cc80d0972672fc7091825`
- `running` false and `activationAuthorized` false
- `bindImmediatePreimage` returned `IMMEDIATE_PREIMAGE_METADATA_MATCH`, rollback container `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, binding digest `ce301811a59b56e3678d4945643f91b2258e508fba45f7d047aac02d033d747d`. `productionChangeAuthorized` and `liveAttested` are false. The stopped container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` was refused as the inverse.
- Loaded API file is still SHA-256 `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4` (157034 bytes). The package does not claim to be what is served.

Adoption, only after a later grant. Do not use this package as that grant.

1. Refuse unless the running API is `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, the image is `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`, and the address is `172.18.0.6`.
2. Keep proxy `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` unreloaded.
3. The immediate rollback is that running API, retained by the same id when it is stopped. The already stopped container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` is historical retention, not this transaction's inverse.

## Runtime baseline, read-only

- API still running, read-only root, user `504:20`, `no-new-privileges`, capability drop `ALL`, address `172.18.0.6`. Historical container still exited. Proxy still the same id.
- `http://127.0.0.1:8080/health.json` 200. `/` 200. `/status` 302 to `/admin/login?redirect=/status`. `POST /devproxy/api/ai/ask` with `Origin: https://evil.example` 403.
- No report refresh, no prune, and no login.

## Not done

No cutover, reload, merge, or new ingress. No future activation is granted. Origin `list_namespaces` was empty again before this receipt, so published Origin main was not re-read here. The last attested Origin main remains `c7fd045116783cd26d70c55583f0349b9896d0c2`. The registry still omits this repo. That gap is separate from `BLOCKED_VISIBLE_PIXEL_TRANSPORT`.
