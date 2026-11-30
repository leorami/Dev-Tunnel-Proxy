# V222 delivery decision packet

Source only. This packet does not authorize a live change. No process was restarted, no proxy file was replaced, no model flag was set, and no owner session was used.

## What is known and what is not

- Protected `main` is `590bcf2a980b434f533ddacac43a24a777a933e7`.
- This candidate descends from frozen `cto/devproxy-v222-calliope-usable-consent-20261129@8bf2df8bf710d9f25e957eb2b598246f3d9fd390`.
- The loaded owner API bytes, the effective nginx route bundle, and the running model process were not read. Unknown stays unknown. A source flag, a port, or an earlier fixture is not evidence that a model is installed or approved.
- Trajectory `leorami/human-trajectory-ops` #90 was rechecked before this packet. The latest record is STARTED #7269052586, after RETURNED #7268399776 at `993ce542ef29c0f1d245ac86bd59946c191a7e51`. No shared proxy operation was performed.
- V220's single-file bind still cannot take an atomic replacement. This packet does not repeat that probe, rename a live file in place, regenerate routes, reload, or open a listener.

## Candidate bytes

New files, add only:

| Path | SHA-256 |
| --- | --- |
| `status/common.v222-24eeab798cad.css` | `24eeab798cad712a83e4365b0ab68a2848b4c6854ec45842ee50afbd95ae1aaa` |
| `status/common.v222-4ee198ef1ead.js` | `4ee198ef1ead39879734f427a16a661384d70f04721bfd8b5eaafaeba0c19493` |

Untouched, and still the rollback for an open tab:

| Path | SHA-256 |
| --- | --- |
| `status/common.v215-42c0928ec30a.css` | `42c0928ec30a12de732d3cf8d9469de001046d44d8fa107e6d66393139237b80` |
| `status/common.v215-dfd52e64df59.js` | `dfd52e64df59644e9f52562b745bdf5ce6334b3203677d14090d50548d3b7eda` |
| `status/common.css` | `42c0928ec30a12de732d3cf8d9469de001046d44d8fa107e6d66393139237b80` |
| `status/common.js` | `25f646c3ddd4c2ec1b710649b9921f4abd0c8f9af82bf8463575efb0b3e510b8` |
| `status/global.css` | `7ab24dbd0bddeba76a605e833f42b12c12ab455447c36eca643a23244354fa0b` |

Document switches, three references each (`common.v215-*` to `common.v222-*`, marker `v222`). `status/health.html` also gains `<script src="/status/config.js">` before the shared script.

| Document | Candidate SHA-256 | Seed `8bf2df8` SHA-256 |
| --- | --- | --- |
| `status/health.html` | `e826270f92cfdd50f129cae74f950561b22617a7df72550dacb2b32dbd2bc28b` | `11380567f1dba63faf2ce52262a6edbc0f31ea829401c5cd62dfe150bf4834ac` |
| `status/reports.html` | `b87ef5ab3824fb393650bec1a29dcac2e536451f9d0f8c52c3b6012649ae1ac1` | `ee545a532e43c26bf502656d74d477aa04ac9540f7e552e24f3896ffec8b399f` |
| `status/status.html` | `8a1563356f30f81614060eca80af36187dee65b2f4cb07fe1550fe886fb105b3` | `8ead4bbf3437c6364517a3f9834b732b7776fe7f60069c2eaa4a926255b43d35` |

API and fixture files a later replacement would have to carry together. Candidate SHA-256, then the seed preimage SHA-256:

| Path | Candidate | Seed preimage |
| --- | --- | --- |
| `utils/proxyConfigAPI.js` | `9f69293830686789382c3a8a3bbe9b285a146f316663ee558dbf2571ff6c6a77` | `55e0eb0af69ec4e5efb6b44ed3e55e68ab4e58fc81b32bbc3b2eec8c9744d867` |
| `utils/calliope-owner-session-brain.cjs` | `206fbdd2e7d0d3e4767057305143cdbf2f9c40c206fed149210c4c0c20d00e4f` | `3f905d3bc41d1b000f8766d2f0f58d6ba78ad9cf4109e55678b92b9d6b29884a` |
| `utils/calliope-local-model-complete.cjs` | `fa2ece71d74f3f8ece94d6ba090b654b28f24fc05c0623d40649b8cc0d905279` | `70ed053d2d7cb5df1d3a262930ff280a50373286bb94876cb40071242714121b` |
| `utils/rc1-v8-api-host-closeout-nonlive.cjs` | `f939edd2cf0357e47063fa4d6d7fd0c105835765ee297f2427778cc8f2def901` | `85f6babba5e0a009ee49d1d90699352956407fdb80ee5a5b5465d9bbcd75129f` |
| `utils/rc1-v10-loaded-config-identity-nonlive.cjs` | `27cb91ef374dae01bf6787edb953a369919b2c06e69e77c78ffe9a2f77a6c7c3` | `2a0ec66396d04be09218fae0e8a0887c6490bdb72bfb7a2dddec95bc3bd041fa` |

`utils/calliope-owner-session-runtime.cjs` is unchanged at `022c983c7b1397e37c76478f399264a5ab811ddaeb5847e4fd705486c79691b7`. The local-model client still has no caller-supplied host or model. The only endpoints remain `127.0.0.1:11434` and `host.docker.internal:11434`, model `qwen3:4b-instruct-2507-q4_K_M`. That identity is not verified against a running process.

## Model policy

`DEVPROXY_CALLIOPE_LOCAL_MODEL` stays unset. The UI checkbox does nothing to the server until that flag is separately granted. Public `/config` and `ai/health` do not grow a capability field. `localModel.outcome` on an authenticated Ask is `used`, `not_enabled`, or `unavailable`. It is not a reachability proof.

## Order, if an owner later authorizes one existing managed replacement

Each step has a preflight and an inverse. Stop on the first failed preflight. Do not reload, recreate, or enable the model inside this order.

1. Preflight: the three v215 files and `common.js`, `common.css`, and `global.css` still match the table above, and the two v222 names are absent. Action: add only the two v222 files. Inverse: delete those two names. Open tabs keep the v215 names.
2. Preflight: the loaded API bytes are read through an already authorized mechanism and match the seed preimage, or the read is still unknown and the owner accepts that explicitly. Action: one existing managed application replacement of the changed API files, not a single-file bind overwrite and not a new listener. Inverse: restore the seed preimage bytes of those files. The nonlive spool drain is test-only and is not a live worker.
3. Preflight: the new asset bytes match the table and the documents on disk still match the seed. Action: switch the three document references. Inverse: restore the three seed documents. Assets from step 1 can stay; old names still resolve.
4. Preflight: an authenticated Ask without the checkbox still returns `usedAI: false`, and public health is unchanged. Action: record that verification. Inverse: steps 3 then 2 then 1.
5. The model flag is a separate decision after step 4. It stays off in this packet. Inverse: unset the flag. No provider download, no tool execution, no cloud fallback.

## One decision

Qualify this source candidate, or do not. Live replacement, model enablement, protected merge, and owner UAT are not included.

## V223 successor — one replacement, still not authorized

V223 does not add a second app, a second listener, or a model flag. The V222 order above remains the inverse back to the V222 documents. The next live step, if the owner later authorizes it on an idle Trajectory boundary, is one managed replacement of the components below. V220 already showed the read-only single-file bind cannot take a host rename. This packet does not repeat that probe and does not overwrite a live file in place.

Observed once, read-only, on 2026-11-30 before any source edit. No container was restarted.

- `dev-proxy` image `sha256:9b2ae98f11d8fee29d1f62e7eb08b0a3f2a43cae081b081fb48740154636f0b1`, created 2026-11-06, running. Its `/usr/share/nginx/html/status` mount is the owner checkout, not this candidate.
- `dev-proxy-config-api` image `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`, created 2026-11-25, running.
- Selected nginx config `/Users/leorami/Library/Application Support/devproxy-rc2-durable/stage/overlay/default.production.conf`, 19008 bytes, SHA-256 `41fca1f8ec25bacfb202bbd4073835bef60499992485ba9227afce02f04f86b1`.
- Served status documents in that mount: `status.html` `8ead4bbf3437c6364517a3f9834b732b7776fe7f60069c2eaa4a926255b43d35`, `health.html` `11380567f1dba63faf2ce52262a6edbc0f31ea829401c5cd62dfe150bf4834ac`, `reports.html` `ee545a532e43c26bf502656d74d477aa04ac9540f7e552e24f3896ffec8b399f`. The v222 and v223 bundles are not in that directory.
- Existing scan report: 34313 bytes, 28 routes, summary targets `local-proxy` and `ngrok`, `generatedAt` present. Route names and bodies were not recorded. `PROCESS_ROUTE_LIMIT` in the projection is 512, headroom over that measured 28, and a larger report is an explicit partial result.

Add only:

| Path | SHA-256 |
| --- | --- |
| `status/common.v223-690b457cf425.css` | `690b457cf42507dc763bea5f488f2dd61eb3a3905008523c37efc71df11e651d` |
| `status/common.v223-52b33a397593.js` | `52b33a397593ecf00e04a4ee5c6cf8a6f1a90a5051fd752c557ee50aca5ae8c8` |

The v223 script contains the exact bytes of `utils/status-application-projection.cjs` (`dc21261fcc0c43f4f4d02e000daf6b44f7aa2fb0421e89923de9e051365b524d`). v215 and v222 bytes in the tables above stay. `utils/proxyConfigAPI.js` is unchanged in this successor (`b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4` at the V223 pin plus this branch's other edits). Changed with the projection: `utils/calliope-route-report-grounding.cjs` `343c28a3b819a4b27807ff3bb441af587740f47c3e19e05e3fde7baefdfa586d`.

Document targets, three references each, marker `v223`:

| Document | Candidate SHA-256 |
| --- | --- |
| `status/health.html` | `393ee479f0a39bb15ff05148f8a678903ef1c5043bb5bb29c520b113b4e2815b` |
| `status/reports.html` | `acfb11d7e519ff3c286a50410b81250b60ee507e86d17210de6d6cf708d565e2` |
| `status/status.html` | `cc3cc00a7844fad9757a924940eeb14b3caa32a81c487b61541866df8feb362a` |

Order, still gated. Stop on the first failed preflight. No reload, no recreate, no model flag.

1. Preflight: the running image ids and the three served document hashes still match this section, and the two v223 names are absent on the served tree. Action: add only the two v223 files next to the existing served files. Inverse: delete those two names. Open tabs keep the names they already loaded.
2. Preflight: the two new files match the table. Action: switch the three served documents to the candidate bytes in one replacement. Inverse: restore the three served hashes in this section. Owner route data, promotions, and the scan report are not part of the replacement.
3. Preflight: an authenticated Ask with the model flag unset still returns `usedAI: false`. The grounding module change is source for the API image, which is not the running Nov 25 image. Shipping that module is a separate explicit grant, not this document switch, and not a single-file bind. Inverse of a later API grant: restore the previous API image. Do not enable `DEVPROXY_CALLIOPE_LOCAL_MODEL`.

Trajectory `leorami/human-trajectory-ops` #90 was rechecked before this section. The engineer terminal is still #7269881554. Comment #7270184535 after it is a READY record, not a shared-runtime claim. No shared proxy operation was performed. Origin namespaces visible to this session were empty, so Core blob `fda5e7311b8e0cc692827ad0918fb8fdec1f0250` and registry blob `60d1ad8497f921333aa470ea794716070f6cfe69` were not re-read. No private mirror was created. The registration gap stands.
