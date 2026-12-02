# V234 engineer completion

Digest-bound static snapshots and one disposable proxy rehearsal. The live proxy was not recreated. The live API was not replaced. No owner checkout write, protected merge, or owner UAT. This is not owner acceptance.

The decision is **READY_FOR_OWNER_ACTIVATION_DECISION**.

The owner still has to authorize the one bounded recreation of the canonical proxy. This receipt does not perform it.

## Authority

**STARTED:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7335381917
**Handoff:** `origin/cto/devproxy-v234-managed-workspace-cutover-20261201@c6b35dfefca3b1984132a0dd1e571b184025dafc:docs/handoffs/DEVPROXY_V234_MANAGED_WORKSPACE_CUTOVER.md` (blob `c80d6d5f2054cbaed083c13dc38fd9b8f342f09e`, draft #330)
**Parent:** V233 terminal #271/7334509747, STARTED #271/7334411738, tested `ece9434909fa0e711ff4fd7bbe600c5849238a22`, receipt-only `af3595344d075e773e25be9639185b6247a3f756`, draft #329. That assignment was not reopened.
**Tested source:** `07ebe0085f5d6adc447c011feb947dbfa8a66399`
This receipt is the only later commit. The hosted lanes below ran on the tested source, not on this receipt.

Protected main remained `590bcf2a980b434f533ddacac43a24a777a933e7`. No second primary was started. Signal #318 was not edited.

## What was verified

The pure planner already accepts the observed proxy shape, including the eight live binds and paths that contain spaces. It was not changed. It remains a plan: `productionChangeAuthorized` and `liveAttested` stay false.

`scripts/v234-managed-workspace-snapshot.cjs` is the executable preparation and inverse. It reads the observed spec, builds two generations under a private managed root, and refuses a symlink, a git checkout, an overlapping root, a stale observation, a missing or corrupt snapshot, or two different byte strings for one hashed name. The candidate documents come from the staged package. Referenced public assets the package does not replace stay with the observed bytes. Both generations keep the union of content-addressed assets. The program throws `production change is not authorized` if asked to perform the live cutover. The V233 temporary-directory installer guard was not changed.

## Disposable rehearsal

Local Node v25.9.0 ran `tests/security/v234-managed-workspace-nginx.test.cjs` with the canonical proxy image `rc1cutoverdisp-proxy@sha256:9b2ae98f11d8fee29d1f62e7eb08b0a3f2a43cae081b081fb48740154636f0b1`. The round trip was 2412 ms. The fixture published no host ports, mounted no owner files, and left the live proxy and API ids unchanged.

Hosted V216 nginx fixture job `143233112012` on `nginx:1.26.3-alpine` ran the same program. `V234_FIXTURE_ROUNDTRIP_MS 2896`. The lane total is 11 tests, 11 pass, 0 fail, 0 skipped.

Both runs proved:

- baseline documents, then candidate documents, then the baseline documents again
- one serving container at a time, under one fixture name and address
- the retained proxy id restored after the inverse
- old and new hashed assets fetched after the candidate and after the rollback
- a failed candidate route check removed only that candidate and restored the retained id
- a stop with no replacement restored the retained id
- an unverified API result did not switch the static mounts
- stale, missing, and corrupt snapshots refused before a container was created
- removal of the retained container was refused before the candidate was verified
- a separate fallback created a new container from the baseline snapshot and served the baseline documents plus the new hashed asset

The hosted API lane in the same job ran `rehearseIsolated`. `V225_REHEARSAL_MS 6242`, reload 3172 ms, 2 tests, 2 pass, 0 fail, 0 skipped. The immediate running API id was restored. The historical stopped container was not accepted as the inverse.

## Hosted lanes on the tested source

- V216 `46814606615`: pure-node, Node 22 and Node 24, shards 456, 414, 355, and 404, each with zero fail or skip. Shard 1 includes the three new snapshot tests. Browser 100/100. Nginx fixture 11/11. Historical libsignal 11/11. Installer macOS 18/18. Lane manifest 2/2. Blocked-capability record 40, not executed. Runner-facing checks passed.
- V221 `46814606545`: 133/133 on Node 22 and Node 24.
- V212 `46814606580`: runner contract 11/11. The full-current log ends at 83/83 and prints `ALL TESTS PASSED`.

Local Node 22.19.0 and Node 24.22.3 each ran the three snapshot tests and the two lane-manifest tests: 5 pass, 0 fail, 0 skipped. Local Node v25.9.0 ran `v224-release-package`, `v225-managed-recreate`, `v231-workspace-package`, and the snapshot unit file together: 40 pass, 0 fail, 0 skipped.

## Private package and snapshots

`/private/tmp/devproxy-v234-package-20261201`, directory mode 0700, not a git checkout, not started, and not mounted. Staged from the tested source with `node scripts/v224-release-package.cjs --stage`.

- Manifest file SHA-256 `0094f8b34e717327486d7a81222deacb3831829e0823372aef31e2c3ad31ad4f`
- Manifest digest `583aef0ed697bf543b7c70232bac6b6af26d56841893becda6fded9851316567`
- Inverse file SHA-256 `05b68d4ded8dac1d214254d41422144f518985e88617852f56854ff8c5072850`
- Workspace generation `97b9138f7a056a89f780a9f7d66cc89f7b81952e7f1e43832b39920ad0aa5abf`
- Bound to tested source `07ebe0085f5d6adc447c011feb947dbfa8a66399`, tree `d69ba9184eaa2590c93f5be8c95fd38f2b799b2f`
- Planner SHA-256 `27cecea139fae5188ac2dab3e39a1bfc80a16e37a5ce79c173016a8b27e42e66`
- Snapshot program SHA-256 `3e540c3a85c57d0440174c79376e6004c02bdf3ed5ca0d8ddd02352c83f58ff6`
- `running` false, `activationAuthorized` false, `liveInverseVerified` false

The private managed root is the new `v234-managed-workspace` directory beside the existing durable stage. Mode 0700. It is outside the git checkout and outside the API source mount. Both generations were re-read after writing: 30 files each, 13 hashed names in both, zero byte mismatches.

- Baseline generation `07122eec9295bccd5fdae8be749b16efb6c03c919a24971beb72e93636359d71`
- Candidate generation `41c9fbb5ed26d2b2b973306123d9f029c7e6f87b82d75d74ff9db1baba6aac41`
- Observation digest `dd82cbb75f9bb0dc4f5d991d6742070fb87e9f0067e8ec4eb054cdf8d35d09c3`
- Candidate digest `a7e6f30cac0e002f257879bce440eb523d08b32562927fe9dfa8f5494890049c`
- Mount-plan binding digest `6b6a257b59440c833890f5d1f67e4a1cf91dd9da606d73012abd165350964f95`
- `READY.json` SHA-256 `3fe803f8c65654359b6f71bf906cfd258ff72246f9d3e04f13fb204b834be503`
- `PLAN.json` SHA-256 `b39a183d11858b5e810be977a234e9dadbd65fb6ee8c9e26c6c9e496b583a97a`

`PLAN.json` holds the ordered commands and the absolute snapshot paths. It stays in that private directory.

Current served document SHA-256, copied into the baseline generation. They match the V233 observation.

| Path | Baseline SHA-256 | Candidate SHA-256 |
| --- | --- | --- |
| status/index.html | `3f5f065ebacba4f5c01ade80d2eae92fa8498edc8fae0cc2bf0e238025fe0074` | `6fc66fd2a83c0beab167f030f66fe7daab431e2f8960268d9c9f5937eb7b9da0` |
| status/login.html | `b78fe69043f6923bbba3471a35798679479499879436fdc7fbe11846fd7321b0` | `ff30e1259beda2ad4f87807818e4776232967cd3a5290a871f1791e79339a880` |
| status/status.html | `229f8153590695a624f6ba5d20b8b0fe6f84d0cda43d3e338a8ee0058ab0f46b` | `3366192a96f1668cd92837e47447191fccef8d2d4bb9eca89e652d9949fcb7f1` |
| status/health.html | `b466fe750239b532083c9cb652ad53a584de64bca90ef9636affc0dfc7b08c24` | `c88775c19d515dc45e474db76edfbcc27f2f77531f6639238ff32cb0e08a8cf4` |
| status/reports.html | `5837868f634c59ed021ef5e584685b6c479e14a90492f10199ffefcf43f2c9b2` | `f7c8fbcd9fe9de826cdb365b7912fd9e42d7dee2dcf42f1009a32b494d721b3b` |
| dashboard/public/index.html | `3aa27387e1c19ecb0d32a5d78e1bf0a28d37f5fd396221fe89f3536a19772082` | `1c837f186f0652413c73457e8e6ca9b9270ea5dd0acc1492b42630f0a3906d37` |

## Current runtime, read again, not changed

Proxy `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` is running. Image `rc1cutoverdisp-proxy@sha256:9b2ae98f11d8fee29d1f62e7eb08b0a3f2a43cae081b081fb48740154636f0b1`. Restart `unless-stopped`. Network `devproxy`. Published ports `127.0.0.1:8080` and `127.0.0.1:443`. Eight binds. The derived candidate and inverse change only `/usr/share/nginx/html/status` and `/usr/share/nginx/html/dashboard`. The proxy is not privileged.

API `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0` is running. Image `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`. Address `172.18.0.6`. User `504:20`. Read-only root, capability drop `ALL`, `no-new-privileges`. Loaded `proxyConfigAPI.js` SHA-256 `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4`.

`bindImmediatePreimage` against the new manifest digest and that running API returned `IMMEDIATE_PREIMAGE_METADATA_MATCH`. Rollback container `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`. Binding digest `2b14858ff81b7491523b87d0858874f34a24004de2f9cf2c54305f1b6a7ce7c3`. The stopped container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` was refused.

The proxy inverse may be a new container created from the baseline snapshot and the observed spec. The fixture restored the same proxy id when the retained container was still available, and it also created a new id from the baseline spec when that was the selected fallback. The API inverse remains the running API id above.

## Activation order, not executed

Any later owner grant has to pass this preflight at that moment.

1. Re-read the proxy and API identities. Refuse unless the proxy is still `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` on image `sha256:9b2ae98f11d8fee29d1f62e7eb08b0a3f2a43cae081b081fb48740154636f0b1`, and the API is still `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0` on image `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c` at `172.18.0.6` with `proxyConfigAPI.js` still `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4`.
2. Recompute the observation digest. Refuse unless it is still `dd82cbb75f9bb0dc4f5d991d6742070fb87e9f0067e8ec4eb054cdf8d35d09c3`. Verify `READY.json` and both generations.
3. Verify the API candidate through the existing hardened path. If that verification fails, leave the static mounts on the baseline generation.
4. Stop the canonical proxy, retain its container id, and free its name, `devproxy` address, and host ports `127.0.0.1:8080` and `127.0.0.1:443`. Start one replacement from the candidate generation and the rest of the observed spec.
5. Fetch the six documents and the retained hashed assets. On failure, remove the candidate and start the retained proxy id.
6. The inverse stops the candidate and starts the retained proxy id. If that retained container cannot start, create one new container from the baseline generation and the observed spec.

The expected interruption is that one proxy recreation. During it, `127.0.0.1:8080` and `127.0.0.1:443` do not answer. The disposable sequence finished in 2412 ms locally and 2896 ms on the hosted runner. Those figures are the fixture, including its checks. They are the shape of the live window, measured on the fixture rather than on the canonical proxy. The API container stays the same id. Unrelated containers stay as they are.

## Origin and Signal

`list_namespaces` returned an empty list. There is no private source-matched original roundtrip from this session. Originals stay private. No substitute listener, public artifact, or courier was added. `BLOCKED_VISIBLE_PIXEL_TRANSPORT`.

#318 was not edited and is not integrated. The handoff records seven successful hosted workflows at `18148b6426410f484b2c049e93011b22829401a6`.

## Not done

No live recreation, reload, merge, or new ingress. No owner UAT. No further primary was started.
