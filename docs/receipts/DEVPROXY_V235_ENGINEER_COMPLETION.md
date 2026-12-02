# V235 engineer completion

First-migration proof, verified pinned snapshots, explicit API closure resolution, disposable hardened API + workspace integration, and private digest-bound operator command packet. Live `dev-proxy` and `dev-proxy-config-api` were not stopped, restarted, recreated, or reloaded. Owner checkout was not written. No protected merge and no owner UAT were performed.

The decision is **READY_FOR_OWNER_ACTIVATION_DECISION**.

The owner still has to issue explicit bounded authorization interrupting both canonical `dev-proxy-config-api` and `dev-proxy` before any live migration occurs. This receipt does not authorize or execute production change.

## Authority and provenance

- **STARTED:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7359494502
- **Handoff:** `origin/cto/devproxy-v235-first-migration-proof-20261202@bfc169e2ea3520bd6ff2235b2d21cc4f4bf95beb:docs/handoffs/DEVPROXY_V235_FIRST_MIGRATION_PROOF.md` (draft [#332](https://github.com/leorami/Dev-Tunnel-Proxy/pull/332))
- **Engineer branch / draft PR:** `engineer/devproxy-v235-first-migration-proof-20261202`, draft [#334](https://github.com/leorami/Dev-Tunnel-Proxy/pull/334)
- **Tested source commit:** `040f5a2b80efd45892513966dc9aeaf6f9004ae8` (tree `d203acef39aa3b08f63f0cdc00aed771efba5f46`)
- **Receipt commit:** this single-file documentation commit on `engineer/devproxy-v235-first-migration-proof-20261202` after all hosted workflows completed green on `040f5a2b80efd45892513966dc9aeaf6f9004ae8`.
- **Protected `main`:** unchanged at `590bcf2a980b434f533ddacac43a24a777a933e7`.
- **Out-of-scope tracks preserved untouched:** Signal `#318` (`18148b6426410f484b2c049e93011b22829401a6`) and Origin registry/private canonical screenshot tracks were not modified.

## Reconciled CTO #332 RED logs and final test evidence

CTO draft `#332` progression reconciled directly from GitHub Actions logs:

- `930091175b7124b6c8ee67de623e51fb8a635515`: `V216` `46896189768` failed in `pure-node (22.x, 1)` (`143513284157`) and `pure-node (24.x, 1)` (`143513284330`, `414` pass / `2` fail / `0` skip) on `tests/security/v234-managed-workspace-snapshot.test.cjs` (`Missing expected exception` and `selectWorkspaceInverse is not a function`); `V212` `46896189726` and `V221` `46896189906` passed.
- `f409f868b5e0e3470aae8e5fe980a36be361247c`: `V216` `46896245815` `pure-node` passed; `nginx-fixture` `143513488340` failed (`10` pass / `1` fail: `missing snapshot was accepted` because full-tree walk error message did not match the test regex).
- `afe13523340fa378d280ccd6eb7ba7a06b75861f`: `V216` `46896272780` `nginx-fixture` failed `2/12` (`missing snapshot was accepted` + `unknown scenario`).
- `8936a3544cdedc07c8bbd024010cb619ba856e59`: aligned error wording and added `first-migration`; `V216` `46896307443`, `V212` `46896307523`, `V221` `46896307596` passed.
- `bfc169e2ea3520bd6ff2235b2d21cc4f4bf95beb`: `V216` `46896412036` (`14/14` jobs, `nginx-fixture` `12/12`, `V234_FIXTURE_ROUNDTRIP_MS 2067`), `V212` `46896412256`, `V221` `46896412396` passed.

Hosted CI runs on tested source commit `040f5a2b80efd45892513966dc9aeaf6f9004ae8` (`18/18` checks green):

- **V216 (`46981533667`):** `lane-manifest` `2/2`; `pure-node` (`22.x` & `24.x` shards `0..3`: `456/456`, `418/418`, `355/355`, `404/404`, `0` fail, `0` skip); `nginx-fixture` (`143823899271`: `15/15` pass, `0` fail, `0` skip; `V234_FIXTURE_ROUNDTRIP_MS 1489`, `V235_API_INTEGRATION_MS 16344`); `browser` (`100/100`); `installer-macos` (`18/18`); `libsignal-native` (`11/11`); `blocked-capability-record` (`40` records verified).
- **V212 (`46981533221`):** `runner-contract` (`11/11`); `full-current-contract` (`9/9`, `8/8`, `83/83`, `0` fail, `0` skip).
- **V221 (`46981534433`):** `calliope (22.x)` `133/133`, `calliope (24.x)` `133/133`.

Local verification on `040f5a2b80efd45892513966dc9aeaf6f9004ae8`:

- Node `22.19.0`: `v234-managed-workspace-snapshot`, `v216-release-lanes`, `v224-release-package`, `v225-managed-recreate`, `v231-workspace-package` (`46/46` pass, `0` fail, `0` skip).
- Node `24.22.3`: `v234-managed-workspace-snapshot`, `v216-release-lanes`, `v231-workspace-package` (`23/23` pass); `V221` + `v212-secure-release-runner` (`144/144` pass); `smart-build.sh test:unit` + `test:secure-contract` (`83/83` pass); Docker `tests/security/v234-managed-workspace-nginx.test.cjs` (`5/5` pass, `V234_FIXTURE_ROUNDTRIP_MS 2173`, `V235_API_INTEGRATION_MS 13121`).
- Earlier commit `8475820022b28192bee0fbda1cdaa83c32dbd723` also verified `v234-managed-workspace-nginx.test.cjs` (`5/5` pass) on pinned live-equivalent images (`rc1cutoverdisp-proxy@sha256:9b2ae98f11d8fee29d1f62e7eb08b0a3f2a43cae081b081fb48740154636f0b1` + `node@sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`).

## Concrete V235 implementation deltas

1. **Full inventory & pinned verification (`scripts/v234-managed-workspace-snapshot.cjs`):** `verifyManagedSnapshots` pins `expectedReadySha256` against `READY.json`, verifies `expectedBindings` (`beforeGeneration`, `nextGeneration`, `manifestDigest`, `observationDigest`, `candidateDigest`, `planSha256`, `bindingDigest`, `packetSha256`), validates `PLAN.json` non-authorization, and re-walks both snapshot trees to reject missing/extra/drifted files.
2. **First-migration exposure boundary (`selectWorkspaceInverse`, `rehearseDisposableCutover`):** Treats candidate proxy as exposed from first successful start (including post-start health-check failure), selecting `recreate-managed-baseline` (serving all six baseline documents plus the full hashed asset union, leaving owner checkout untouched and one serving container) while retaining `restore-retained-proxy` only before candidate start.
3. **Full spec preservation & private executable custody (`normalizeObservedProxy`, `normalizeObservedApi`, `writeCustodyPlan`, `buildPrivateOperatorPacket`):** Preserves entrypoint, cmd, workingDir, exposedPorts, non-maintainer compose labels, network aliases/address/IPAM metadata, IPC/cgroup/log/restart/tmpfs/security flags, and exact mount topology while keeping all env secret values out of artifacts; `executeProductionCutover` remains an explicit refusal.
4. **Explicit API replacement decision & hardened Docker integration (`compareApiClosures`, `prepareApiRuntimeRoot`, `rehearseCandidateApiAndProxyIntegration`):** Proves replacement of `dev-proxy-config-api` is **required**, stages the hardened read-only `/app` tree passing `assessNestedBindTargets` (`NESTED_BIND_TARGETS_READY`), and executes a disposable isolated cutover from baseline (`404 /devproxy/api/reports/read`) to candidate (`200 reports/read`, `200 local_documentation` Ask, `200 notifications`, `403` cross-origin), stale DNS `nginx -s reload`, candidate workspace asset union, and immediate API + managed-baseline proxy inverse (refusing the historical stopped container).

## Explicit API closure comparison (fresh read-only inspection)

Compared `040f5a2b80efd45892513966dc9aeaf6f9004ae8` packaged closure (`48` code files, `8` reviewed docs) against running `dev-proxy-config-api` (`5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`):

- **Replacement required:** `true` (`44/48` code files match, `3` differ, `1` missing; `8/8` reviewed docs differ).
- **Missing from running API:** `utils/reports-read.cjs` (`74dbc6da60eff423f21b8f83076f5383f75e842eef7c897ef230ea4f5b31f493`), required by V235 `status/reports.html` (`GET /devproxy/api/reports/read?name=...`).
- **Differing code closure files:** `utils/proxyConfigAPI.js` (running `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4` vs candidate `2e9483f7d283a3dc5ab4cf97ddf7ca8c4627d4b397a01d1568ec2b7a54911b00`), `utils/calliope-route-report-grounding.cjs` (`21f57d5bc0d85686fcc63d47d6a7f2af3e8fb412b33a0aa6061b26f6bc792c98`), `utils/rc2-local-calliope-evidence.cjs` (`a3e61ce60a670fdd6922314ea51cac9d29bf353518401388ff945de4479dfb98`).
- **Differing reviewed docs (`8/8`):** `README.md`, `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/CALLIOPE_ASSISTANT.md`, `docs/CONFIGURATION.md`, `docs/PRODUCTION_MODE.md`, `docs/USER_GUIDE.md`, `docs/TROUBLESHOOTING_NEXTJS_BASEPATH.md`.

## Fresh runtime observation (unchanged)

- **Canonical `dev-proxy`:** container ID `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` (`Up 6 days`), image `rc1cutoverdisp-proxy@sha256:9b2ae98f11d8fee29d1f62e7eb08b0a3f2a43cae081b081fb48740154636f0b1`, network `devproxy` (`172.18.0.2`, aliases `dev-proxy`, `proxy`, `IPAMConfig: null`), ports `127.0.0.1:443->443`, `127.0.0.1:8080->80`, restart `unless-stopped`, `ipc=private`, `cgroupns=private`, `log-driver=json-file`, `8` bind mounts.
- **Canonical `dev-proxy-config-api`:** container ID `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0` (`Up 2 days`), image `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`, user `504:20`, `--read-only`, `--cap-drop ALL`, `--security-opt no-new-privileges:true`, `tmpfs /tmp:rw,nosuid,nodev,size=64m`, network `devproxy` (`172.18.0.6`, alias `proxy-config-api`, `IPAMConfig: null`), ports `127.0.0.1:3001->3001`, `127.0.0.1:3002->3002`, `8` bind mounts, loaded `/app/utils/proxyConfigAPI.js` SHA-256 `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4`.
- **Refused historical API container:** `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` (`exited`), explicitly excluded from immediate rollback (`immediatePreimageBindingDigest` `824dc6d3443b62d9d635c8c20825928a0d21030f8f179b1559fab67aa1ca1191`).

## Private V235 stage, snapshots, and operator packet digests

Staged non-live in an owner-private (`0700`) durable directory outside the git checkout and outside all running mounts, with `api.env` (`0600`, SHA-256 `396e54842786d64647a1d6a317ddb423512d0f1c2c0ae17dec1b64c39ceb2403`) kept strictly private:

- **Package `manifest.json` file SHA-256:** `74d9085076e7a9ee12adbad8f9c8a72ed0c7d02bd129f040360c4edf42717d60`
- **Package `manifest.digest`:** `236031188866681db49ae6693fefe468a85dcf6c87b755d0b77f8d512d44beb5`
- **Package `inverse.json` file SHA-256:** `34c7b6e07126f992d7d17889857db6620c8a016f451f5b1850678f36e9b9cce3`
- **Workspace generation:** `97b9138f7a056a89f780a9f7d66cc89f7b81952e7f1e43832b39920ad0aa5abf`
- **Transition tool SHA-256 (`scripts/v234-managed-workspace-transition.cjs`):** `27cecea139fae5188ac2dab3e39a1bfc80a16e37a5ce79c173016a8b27e42e66`
- **Snapshot tool SHA-256 (`scripts/v234-managed-workspace-snapshot.cjs`):** `23f7d26967e6639c27e679015fc0c0f992605e07f85c8aa6d51334f72ce0636e`
- **API runtime root:** `56` files staged, `assessNestedBindTargets` = `NESTED_BIND_TARGETS_READY` (`7` checked mounts, `secretBytesRead: false`).
- **Baseline generation:** `07122eec9295bccd5fdae8be749b16efb6c03c919a24971beb72e93636359d71` (`30` entries, `13` hashed assets retained)
- **Candidate generation:** `41c9fbb5ed26d2b2b973306123d9f029c7e6f87b82d75d74ff9db1baba6aac41` (`30` entries, `13` hashed assets retained)
- **Observation digest:** `dd82cbb75f9bb0dc4f5d991d6742070fb87e9f0067e8ec4eb054cdf8d35d09c3`
- **Candidate digest:** `a7e6f30cac0e002f257879bce440eb523d08b32562927fe9dfa8f5494890049c`
- **`READY.json` SHA-256:** `263a952f980f01d5a6f1411fe423e04ee45e30c259d20a366174163cba307a69`
- **`PLAN.json` SHA-256:** `f53bfd623504b805d8d95f1f94537e2b039266bea26489c3ffaed906dcfdd7a6`
- **Mount-plan `bindingDigest`:** `a6fad02defc33897e38d214d26948d18038a0897a0bd218b4ab3d3f1394cf34c`
- **Private operator `packetSha256`:** `d06dbb2959ae267eaab0cb9e7c939498cbfac2112623aaa439bba3229181f016` (`productionChangeAuthorized: false`, `liveAttested: false`)

| Document | Baseline SHA-256 | Candidate SHA-256 |
| --- | --- | --- |
| `status/index.html` | `3f5f065ebacba4f5c01ade80d2eae92fa8498edc8fae0cc2bf0e238025fe0074` | `6fc66fd2a83c0beab167f030f66fe7daab431e2f8960268d9c9f5937eb7b9da0` |
| `status/login.html` | `b78fe69043f6923bbba3471a35798679479499879436fdc7fbe11846fd7321b0` | `ff30e1259beda2ad4f87807818e4776232967cd3a5290a871f1791e79339a880` |
| `status/status.html` | `229f8153590695a624f6ba5d20b8b0fe6f84d0cda43d3e338a8ee0058ab0f46b` | `3366192a96f1668cd92837e47447191fccef8d2d4bb9eca89e652d9949fcb7f1` |
| `status/health.html` | `b466fe750239b532083c9cb652ad53a584de64bca90ef9636affc0dfc7b08c24` | `c88775c19d515dc45e474db76edfbcc27f2f77531f6639238ff32cb0e08a8cf4` |
| `status/reports.html` | `5837868f634c59ed021ef5e584685b6c479e14a90492f10199ffefcf43f2c9b2` | `f7c8fbcd9fe9de826cdb365b7912fd9e42d7dee2dcf42f1009a32b494d721b3b` |
| `dashboard/public/index.html` | `3aa27387e1c19ecb0d32a5d78e1bf0a28d37f5fd396221fe89f3536a19772082` | `1c837f186f0652413c73457e8e6ca9b9270ea5dd0acc1492b42630f0a3906d37` |

Disclosed non-workspace runtime differences recorded in `PLAN.json`:

1. `networkSettings.ipAddress`: both live containers have `IPAMConfig: null`; replacement containers obtain dynamic bridge IPs on `devproxy` while preserving aliases (`proxy` / `proxy-config-api`); `dev-ngrok` resolves `dev-proxy:80` by DNS, and `nginx -t && nginx -s reload` handles API IP change if needed prior to proxy cutover.
2. `labels.compose`: replacement `dev-proxy` uses explicit `docker create` (not legacy root Compose), preserving non-maintainer Compose labels without legacy unsafe mounts.

Private operator packet execution order (not executed):

- **Forward:** `api-stop-immediate` -> `api-rename-immediate` -> `api-disconnect-network` -> `api-create-candidate` -> `api-inspect-before-start` -> `api-start-candidate` -> loopback `:3001`/`3002` + loaded closure checks -> conditional `nginx -t && nginx -s reload` -> `proxy-stop-retained` -> `proxy-rename-retained` -> `proxy-disconnect-network` -> `proxy-create-candidate` -> `proxy-inspect-before-start` -> `proxy-start-candidate` -> public & API route checks.
- **Pre-exposure inverse** (only if candidate proxy never started listening): `proxy-pre-exposure-cleanup-unstarted` -> `api-inverse-*` (immediate ID `5e8c6f5e...`) -> `proxy-pre-exposure-reconnect-retained` -> `proxy-pre-exposure-rename-retained` -> `proxy-pre-exposure-start-retained` (exact retained ID `3506d7fe...`).
- **Post-exposure rollback** (mandatory once candidate proxy starts): `proxy-post-exposure-disable-restart` -> `proxy-post-exposure-stop-candidate` -> `proxy-post-exposure-remove-candidate` -> `api-inverse-*` (immediate ID `5e8c6f5e...`, ahead of proxy start so `nginx.production.conf` static `upstream dev-proxy-config-api` resolves cleanly at startup) -> `proxy-post-exposure-create-managed-baseline` (`07122eec...`) -> `proxy-post-exposure-start-managed-baseline`.

## Required owner authorization for real migration

No production cutover has run. To authorize the one bounded real migration (which interrupts both canonical `dev-proxy-config-api` and canonical `dev-proxy`, leaves the owner checkout untouched, retains immediate preimages for bounded rollback, and forbids unsafe legacy Compose), the owner must issue exact written authorization naming this tested commit and packet digest:

> `AUTHORIZE V235 BOUNDED PRODUCTION MIGRATION for tested commit 040f5a2b80efd45892513966dc9aeaf6f9004ae8, manifest digest 236031188866681db49ae6693fefe468a85dcf6c87b755d0b77f8d512d44beb5, READY.json SHA-256 263a952f980f01d5a6f1411fe423e04ee45e30c259d20a366174163cba307a69, and private operator packet SHA-256 d06dbb2959ae267eaab0cb9e7c939498cbfac2112623aaa439bba3229181f016, explicitly interrupting both canonical dev-proxy-config-api (5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0) and canonical dev-proxy (3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192) with bounded pre-exposure and post-exposure managed-baseline rollback; no owner checkout writes, no protected branch merge, and no model/Signal/credential changes.`
