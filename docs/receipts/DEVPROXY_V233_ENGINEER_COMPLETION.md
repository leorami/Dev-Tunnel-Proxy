# V233 engineer completion

Source verification and one non-running private package. The live API was not replaced. No rollback was executed. No model flag change. No Signal activation. No protected merge. This is not owner acceptance.

The decision is not READY_FOR_OWNER_ACTIVATION_DECISION.

**Blocker:** `BLOCKED_NO_LIVE_INVERSE`. The tested inverse is `rollbackWorkspace` in `scripts/v231-workspace-install.cjs`. `guarded()` calls `assertIsolated`, which refuses any target that is not under the temporary directory or that sits inside a git checkout. The running status and dashboard mounts are the owner checkout, not a temporary fixture. There is no exclusive-writer live transaction, and the private package does not contain the installer. Pointing the fixture inverse at the live mounts would bypass that guard. That was not done.

## Authority

**STARTED:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7334411738
**Handoff:** `origin/cto/devproxy-v233-workspace-inverse-preflight-20261201@ece9434909fa0e711ff4fd7bbe600c5849238a22:docs/handoffs/DEVPROXY_V233_WORKSPACE_INVERSE_PREFLIGHT.md` (blob `44be9d264c062799cdb12cb65431498d3e63300a`, draft #328)
**Parent:** V232 terminal #271/7324204103, tested `93d906e5aaba470e99caf4535056775f8d1d705c`, receipt-only `d13c10af8d853d3ab740be727b31788b50203a7b`, draft #327. That assignment was not reopened.
**Tested source:** `ece9434909fa0e711ff4fd7bbe600c5849238a22`
This receipt is the only later commit. The hosted lanes below ran on the tested source, not on this receipt.

Protected main remained `590bcf2a980b434f533ddacac43a24a777a933e7`. The frozen pin remained `ece9434909fa0e711ff4fd7bbe600c5849238a22`. No second primary was started. Signal #318 was not edited.

## What was verified

The RED at `c7231a0e32ef97b291113a3d85c3ebd25e3cfa90` is a real failure, not an expected label. Before the fix, `rollbackWorkspace` read each preimage inside the restore loop. A corrupt or missing first preimage still restored the later dashboard and then refused.

The fix at `009d36a0be47c1dc4c3140b76eb2a5d2933840be` reads and checks every required preimage, keeps those exact bytes, and probes metadata before the first destination write. Missing or corrupt custody throws `custody drift` or `ENOENT` with no destination or journal change. Later restores and unlinks do not run. The SIGKILL recovery test and the open-tab asset retention test were not changed and still pass. The temporary-directory guard and `bindImmediatePreimage` were not changed.

No source fix was required after that. Nothing in this acceptance boundary failed on the tested source.

## Observed RED

Hosted V216 run `46738572714` at `c7231a0e32ef97b291113a3d85c3ebd25e3cfa90`.

- Node 22 shard 3, job `142969274126`: 401 tests, 399 pass, 2 fail, 0 skipped.
- Node 24 shard 3, job `142969274102`: 401 tests, 399 pass, 2 fail, 0 skipped.

Both failures are `V233 refuses corrupt early custody before restoring any destination` and `V233 refuses missing early custody before restoring any destination`. The assertion is `expected: 'new dashboard'`, `actual: 'previous dashboard'`.

Local `node --test tests/security/v231-workspace-package.test.cjs` at the same commit:

- Node 22.19.0: 14 tests, 12 pass, 2 fail, 0 skipped. Same two names, same expected and actual, at line 340.
- Node 24.22.3: 14 tests, 12 pass, 2 fail, 0 skipped. Same two names and the same mismatch.

No service was started. The fixtures stayed under the temporary directory.

## Tests on the tested source

Hosted at `ece9434909fa0e711ff4fd7bbe600c5849238a22`. Counts are from the job logs. These three workflows run on every pull request. Supported Node, V201, and the V230 and V231 pixel workflows do not watch the paths in this change, so they were not re-run and are not claimed.

- V216 `46738832672`: pure-node, each of Node 22 and Node 24, shards 456, 411, 355 and 401, zero fail or skip. Shard 3 is 401 because the two RED cases now pass. Browser 100/100. Nginx fixture 10/10. Historical libsignal 11/11. Installer macOS 18/18. Lane manifest 2/2. Blocked-capability record 40, not executed.
- V221 `46738832432`: 133/133 on Node 22 and Node 24.
- V212 `46738832381`: runner contract 11/11. The last file in the full-current log is 83/83. That step printed `ALL TESTS PASSED`.

Local Node 22.19.0 and Node 24.22.3, one run each of `tests/security/v216-release-lanes.test.cjs`, `tests/security/v224-release-package.test.cjs`, and `tests/security/v231-workspace-package.test.cjs`: 28 pass, 0 fail, 0 skipped. That is 2, 12 and 14. The passing cases include both V233 refusals, `V232 recovers a killed install of all six documents and keeps the new immutable asset`, and `V232 inverse retains a newly introduced content-addressed asset for open tabs`.

## Private package

`/private/tmp/devproxy-v233-package-20261201`, directory mode 0700, file mode 0600, not a git checkout, not started, and not mounted. Staged from the tested source with `node scripts/v224-release-package.cjs --stage` on Node 22.19.0. Static top level is only `status/` and `dashboard/`.

- Manifest file SHA-256 `f956c7408032c48d85e49a12a4d01281e786ce290754c7d3f08db1e128ad1019`
- Manifest digest field `57e82eb21adc2d9d10721750610bb0bec6d65a4f01578e97eab3e65a914f8a77`
- Inverse file SHA-256 `7ecbd5eac0bb27acc791a00a438db0325fe827d6d356086e5662436ba43568c7`
- Workspace generation `97b9138f7a056a89f780a9f7d66cc89f7b81952e7f1e43832b39920ad0aa5abf`, the same as the V232 package
- Bound to tested source `ece9434909fa0e711ff4fd7bbe600c5849238a22`, tree `cc863fcf80ac849703d7a07c64e286742154ee92`
- `running` false and `activationAuthorized` false
- Twenty destinations, same file set as the V232 package

Against `/private/tmp/devproxy-v232-package-20261201`, the only changed files are `manifest.json` and `inverse.json`. The changed fields are `sourceCommit`, `sourceTree`, `workspace.sourceCommit`, the manifest digest, and the inverse `sourceCommit`. Staged static bytes and API closure bytes are identical. The installer script is not in the package. At the tested source its blob is `6836af23a0720bbcceae98e948ff2fd1fec66500` and its file SHA-256 is `697c189045ad5da8c409639d614c135dd1b8c3aee5131f6e548f744eb4778176`. The V232 tested blob was `d9bb46c0ce9bf2ae6e3834f1c02a38a792ebd94d`.

## Serving map, read again, not changed

Proxy `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` is running. Its status mount is the host `status/` directory at `/usr/share/nginx/html/status`, read-only. Its dashboard mount is the host `dashboard/public/` directory at `/usr/share/nginx/html/dashboard`, read-only. The live nginx config still maps `location = /` to `status/index.html`, `location ^~ /status` to `status.html`, `location ^~ /reports` to `reports.html`, `location ^~ /health` to `health.html`, and `location ^~ /dashboard` to `index.html`.

Observed responses, with nothing restarted: `http://127.0.0.1:8080/health.json` 200, `/` 200, `/status` 302 to `/admin/login?redirect=/status`, `POST /devproxy/api/ai/ask` with `Origin: https://evil.example` 403.

Current served document SHA-256, read from those mounted host files. They match the V232 observation. They are the dirty owner checkout, not the package bytes.

| Path | SHA-256 |
| --- | --- |
| status/index.html | `3f5f065ebacba4f5c01ade80d2eae92fa8498edc8fae0cc2bf0e238025fe0074` |
| status/login.html | `b78fe69043f6923bbba3471a35798679479499879436fdc7fbe11846fd7321b0` |
| status/status.html | `229f8153590695a624f6ba5d20b8b0fe6f84d0cda43d3e338a8ee0058ab0f46b` |
| status/health.html | `b466fe750239b532083c9cb652ad53a584de64bca90ef9636affc0dfc7b08c24` |
| status/reports.html | `5837868f634c59ed021ef5e584685b6c479e14a90492f10199ffefcf43f2c9b2` |
| dashboard/public/index.html | `3aa27387e1c19ecb0d32a5d78e1bf0a28d37f5fd396221fe89f3536a19772082` |

## Proposed activation, not executed

`bindImmediatePreimage` against the new manifest digest and the running API returned `IMMEDIATE_PREIMAGE_METADATA_MATCH`. Rollback container `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`. Binding digest `2d5308f1ecc1478c932b0408cefee3d02324da29dee88a496289a0afca66a300`. `productionChangeAuthorized` and `liveAttested` are false. Loaded `/app/utils/proxyConfigAPI.js` is still SHA-256 `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4`. The image is still `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`. The address is still `172.18.0.6`. The stopped container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` was refused as the inverse (`IMMEDIATE_PREIMAGE_MISMATCH`).

Any later owner grant would still have to pass this preflight at that moment. This package is not that grant.

1. Re-read the current bytes of every destination. Refuse if they differ from the preimage taken at the start of that same operation. The hashes above are the observation at this return, not a standing authorization.
2. Refuse unless the running API is still `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, the image is still `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`, the address is still `172.18.0.6`, and `proxyConfigAPI.js` is still `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4`.
3. Hold exclusive writer custody of both mounted roots before the first write. That custody does not exist. The proxy mounts are read-only inside the container, and the host directories remain the shared owner checkout.
4. Publish the packaged assets before the documents that reference them. Keep older hashed files that open tabs still request. On a rollback, keep the new hashed files as well.
5. Do not reload proxy `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192`. Do not restart unrelated containers. The API inverse is that same running API, retained by the same id when it is stopped. The already stopped container is historical retention, not this transaction's inverse.

Step 3 is the blocker. The fixture inverse cannot take that custody, and no other inverse was added.

## Origin

`list_namespaces` returned an empty list. There is no private source-matched original roundtrip in the existing Origin namespace from this session. Originals stay private. No substitute listener, public artifact, or courier was added.

Registration, fanout, and adoption are separate. The published registration remains owner-authorized main `48eafa6b734ea5bf3fe4d96d7eb396d5c7f5c548`. The post-publication notification run `46686252487` on `leorami/project-template` is `skipped`. Job `142780988603` (`propose_review_only`) is `skipped` and has zero steps. Full adoption was not verified.

`BLOCKED_VISIBLE_PIXEL_TRANSPORT`.

## Signal

#318 was not edited and is not integrated. The handoff pin `4c1fdf55235246db36891acbe6cc575efe8689c6` still has seven successful hosted workflows: V216 `46733744284`, V212 `46733744502`, V201 `46733744285`, libsignal compat `46733744291`, V198 `46733744307`, V221 `46733744429`, and V199 `46733744310`. Its changed paths do not overlap the V229-to-V232 delta (`fcf7b88e6dc55fa79d9dfb50b7d9c154a20c9a8b`..`d13c10af8d853d3ab740be727b31788b50203a7b`) and do not overlap this V233 delta.

During this return the open branch moved, without this engineer, to `18148b6426410f484b2c049e93011b22829401a6`. Those two later commits also do not overlap the V233 delta. They were not reviewed or activated here.

## Residual risk, not a new assignment

The fixture now refuses a bad early preimage before it writes. That does not make the fixture a live installer, a concurrent-writer lock, or a package that carries its own inverse program. No further source-only release closure is opened by this return.

## Not done

No cutover, reload, merge, or new ingress. No owner UAT. No further primary was started.
