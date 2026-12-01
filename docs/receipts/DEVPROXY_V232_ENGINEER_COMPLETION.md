# V232 engineer completion

Source and one non-running private package. The live API was not replaced. No rollback was executed on the owner host. No model flag change. No Signal activation. No protected merge. This is not owner acceptance and not a visual approval.

## Authority

**STARTED:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7323086646
**Handoff:** `origin/cto/devproxy-v232-workspace-release-closure-20261201@f030d6e3aee0680459f15d96e4cd592a39c9be97:docs/handoffs/DEVPROXY_V232_WORKSPACE_RELEASE_CLOSURE.md` (blob `b37ba51810541ac84e8583377e00c80ceac511b7`, draft #326)
**Parent:** V231 terminal #271/7317314292, tested `fc1db760d9d0dc0ff64cc80d0972672fc7091825`, receipt-only `cf7a1e2996d374ba0b85762fc6234d6f353fb594`, draft #325. That assignment was not reopened.
**Tested source:** `93d906e5aaba470e99caf4535056775f8d1d705c`
This receipt is the only later commit. The hosted lanes below ran on the tested source, not on this receipt.

Draft pull request, base the frozen CTO pin, not protected main: https://github.com/leorami/Dev-Tunnel-Proxy/pull/327

Protected main remained `590bcf2a980b434f533ddacac43a24a777a933e7`. The frozen pin remained `f030d6e3aee0680459f15d96e4cd592a39c9be97`. `status/status.html` is still blob `340ecfe1e06e49bcd9e35401b18a75f81def2548`. No second primary was started. Signal #318 moved independently and was not edited.

## What the source does

The release manifest has one ordered workspace list: the six HTML documents, then the content-addressed assets those documents reference, then every other tracked hashed status asset kept for open tabs, then `status/monitoring-settings.js`. Stage writes only `static/status/` and `static/dashboard/`. The old three-document helper is recorded as `legacy-v216-three-document` and is not the current installer.

The fixture installer preflights every destination before it writes. It refuses a duplicate path, a symlink, a non-regular file, a hardlink, a bad journal, and a stale generation. Rollback checks every inverse step before any restore. It puts the previous bytes back with the recorded metadata, and it leaves a newer destination alone. A newly introduced content-addressed asset is kept. A process killed with `SIGKILL` is recovered by a later process from the journal. A thrown partial failure still rolls back inside the same process. The temporary-directory guard and the API immediate-preimage guard are unchanged. The stopped container is not the inverse.

Selected report names use `var(--accent)`, which both themes already define. The outline stays after blur. Keyboard focus uses a larger offset. The header badges were not redesigned.

## Observed RED before the fix

Local `node --test tests/security/v231-workspace-package.test.cjs` on the pin failed the four new cases and no others in that file. Hosted V216 run `46696626013`, Node 24 shard 3 job `142818570749`, was 392 pass and 4 fail, the same four cases. Hosted browser run `46696967041` job `142819757146` failed `outlineStyle` `none` against `solid`. Hosted `tests/security/v201-origin-adoption.test.cjs` failed because it still expected `PENDING_ORIGIN_REGISTRY` after the lock had been set to `REGISTRATION_PUBLISHED_VERIFIED`.

## Tests

Hosted on `93d906e5aaba470e99caf4535056775f8d1d705c`. Counts are from the job logs.

- V216 `46733738027`: pure-node, each of Node 22 and Node 24, shards 456, 411, 355 and 399, zero fail or skip. Browser 100/100. Nginx fixture 10/10. Historical libsignal 11/11. Installer macOS 18/18. Lane manifest 2/2. Blocked-capability record 40, not executed.
- V221 `46733737722`: 133/133 on Node 22 and Node 24.
- V212 `46733737852`: runner contract 11/11. The last file in the full-current log is 83/83. That step printed `ALL TESTS PASSED`.
- Supported Node `46733737710`: both Node lines succeeded. The Node 22 log steps are 8, 14, 5 and 60, zero fail or skip.
- V201 `46733737699`: success. The consumer test now expects `REGISTRATION_PUBLISHED_VERIFIED`, published main `48eafa6b734ea5bf3fe4d96d7eb396d5c7f5c548`, `public-consumer-reference-only`, and `NOT_VERIFIED_FULL_ADOPTION`.

Local Node 22.19.0 and Node 24.22.3 on the tested source: the same pure-node shard counts, except shard 2 recorded 352 pass and 3 skip. Those three skips are the native nginx cases in `rc2-offline-upstream-native-nginx`. They are not passes. The hosted pure-node shard 2 contains them with zero skips, and the hosted nginx fixture is 10/10. The nginx fixture lane was not started locally. It refused with `RELEASE_FIXTURE_REQUIRES_ISOLATED_HOSTED_CI`.

One local Node 22 run of the supported-node file list in parallel failed `rc2-worker-release-closure` with `WORKER_CLOSURE_UNSAFE` instead of the mismatch code. The same file passed three times on its own, the serial pure-node lane passed it, and hosted Node 22 step "Worker closure" was 14/14. That race is not a V232 product failure.

Local browser lane, with the existing Playwright Chromium, was 100/100, including the Mac notification assertion below. Hosted Linux browser 100/100 does not run that Mac branch and is not counted as the local result.

## Mac notification probe

`http://127.0.0.1:17888/health` returned no HTTP status. `com.leorami.devtunnelproxy.notifications.bridge` is not loaded in the user launchd domain. Nothing was started or restarted.

The status page probes that health URL only when `navigator.platform` contains `MAC`. The browser harness was aborting it as an unknown external request, which is why the earlier local Mac lane failed. The probe is now recorded as a local health read and is not sent to the owner bridge. On this Mac the page then says the bridge is not running. That is the expected report while the bridge is down.

## Pixels

One changed local original, not committed: `/private/tmp/devproxy-v232-pixels/reports-compared-desktop.png`, 1365x900, SHA-256 `abc6fb8ef94e8350f617ab4757f79e0edd18a42d86030dae969299e002e93425`. Both selected report names keep a visible accent outline after blur. The unselected name does not. Header badges were not recaptured.

Hosted synthetic workflows `46733737652` and `46733737749` succeeded. They are not canonical owner pixels.

`BLOCKED_VISIBLE_PIXEL_TRANSPORT`.

## Private package

`/private/tmp/devproxy-v232-package-20261201`, directory mode 0700, file mode 0600, not a git checkout, not started, and not mounted. Static top level is only `status/` and `dashboard/`.

- Manifest file SHA-256 `d332e69016e8e62f7c75c73d93fada4b2b9e2999ba073317ba723e6851ce4742`
- Manifest digest field `ff80d3b43fa1854cc908010cf2da4d40a05d4e21508d0c7d290653c95d965d3c`
- Inverse file SHA-256 `873e912f1fb51b42bb5e6562f5f54c030c3442b7685e8273994cf22a02dc3a31`
- Workspace generation `97b9138f7a056a89f780a9f7d66cc89f7b81952e7f1e43832b39920ad0aa5abf`
- Bound to tested source `93d906e5aaba470e99caf4535056775f8d1d705c`
- `running` false and `activationAuthorized` false
- Twenty destinations: six HTML documents plus tracked hashed assets and `monitoring-settings.js`

## Serving map, read from the running proxy

Proxy `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` is running. Its status mount is the host `status/` directory at `/usr/share/nginx/html/status`, read-only. Its dashboard mount is the host `dashboard/public/` directory at `/usr/share/nginx/html/dashboard`, read-only. The live nginx config maps:

- `location = /` to `status/index.html`
- `location ^~ /status` to the status directory, index `status.html`
- `location ^~ /reports` to the status directory, index `reports.html`
- `location ^~ /health` to the status directory, index `health.html`
- `location ^~ /dashboard` to the dashboard directory, index `index.html`

Observed responses, unchanged by this work: `http://127.0.0.1:8080/health.json` 200, `/` 200, `/status` 302 to `/admin/login?redirect=/status`, `POST /devproxy/api/ai/ask` with `Origin: https://evil.example` 403.

Current served document SHA-256, the immediate static preimage if a later activation is approved:

| Path | SHA-256 |
| --- | --- |
| status/index.html | `3f5f065ebacba4f5c01ade80d2eae92fa8498edc8fae0cc2bf0e238025fe0074` |
| status/login.html | `b78fe69043f6923bbba3471a35798679479499879436fdc7fbe11846fd7321b0` |
| status/status.html | `229f8153590695a624f6ba5d20b8b0fe6f84d0cda43d3e338a8ee0058ab0f46b` |
| status/health.html | `b466fe750239b532083c9cb652ad53a584de64bca90ef9636affc0dfc7b08c24` |
| status/reports.html | `5837868f634c59ed021ef5e584685b6c479e14a90492f10199ffefcf43f2c9b2` |
| dashboard/public/index.html | `3aa27387e1c19ecb0d32a5d78e1bf0a28d37f5fd396221fe89f3536a19772082` |

These hashes are the dirty owner checkout that is mounted now. They are not the package bytes.

## Proposed activation, not executed

`bindImmediatePreimage` returned `IMMEDIATE_PREIMAGE_METADATA_MATCH` for the running API. Rollback container `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`. Binding digest `42550e8268dbd4fe9b15c782c1412d2008ff1d2ae98b742a83548a4c31bdc9f0`. `productionChangeAuthorized` and `liveAttested` are false. Loaded `/app/utils/proxyConfigAPI.js` is still SHA-256 `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4`. The stopped container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` was refused as the inverse.

Adoption, only after a later grant. Do not use this package as that grant.

1. Refuse unless the running API is `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, the image is `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`, the address is `172.18.0.6`, and `proxyConfigAPI.js` is still `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4`.
2. Keep proxy `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` unreloaded.
3. Switch only the six workspace documents and the packaged assets under the two mounted roots. Keep older hashed files that open tabs still request, and keep the new hashed files on rollback.
4. The immediate API rollback is that same running API, retained by the same id when it is stopped. The already stopped container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` is historical retention, not this transaction's inverse.

## Origin

`list_namespaces` is empty. There is no private source-matched original roundtrip in the existing Origin namespace from this session. Originals stay private. No substitute listener, public artifact, or courier was added. Published registration remains the owner-authorized main `48eafa6b734ea5bf3fe4d96d7eb396d5c7f5c548` recorded by the CTO. Fanout and full adoption were not verified. Private canonical transport is still a separate P0.

## Not done

No cutover, reload, merge, or new ingress. No owner UAT. No further primary was started.
