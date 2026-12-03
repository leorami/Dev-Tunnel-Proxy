# V236 engineer completion

Identity-bound private operator packet. Every candidate and managed-baseline operand is now resolved from fresh Docker inspect, a securely read private CID record, the immutable retained full ID and a durable stage journal. The canonical name is never a destructive target. The actual emitted packet was executed and recovered in ten failure scenarios in disposable containers on hosted CI. Live `dev-proxy` and `dev-proxy-config-api` were not stopped, restarted, recreated, reloaded or written. The owner checkout was not written. No protected merge and no owner UAT were performed.

The decision is **READY_FOR_OWNER_ACTIVATION_DECISION** for the new packet only. The superseded V235 packet `d06dbb2959ae267eaab0cb9e7c939498cbfac2112623aaa439bba3229181f016` must not be authorized.

## Authority and provenance

- **Handoff:** `origin/cto/devproxy-v236-identity-bound-inverse-20261202@cf660526178e73eaca820279e8ef1cdbd04ca6e7:docs/handoffs/DEVPROXY_V236_IDENTITY_BOUND_INVERSE.md` (draft [#335](https://github.com/leorami/Dev-Tunnel-Proxy/pull/335)). The frozen branch tip was re-read before and after the work and did not move.
- **Engineer branch / draft PR:** `engineer/devproxy-v236-identity-bound-inverse-20261202`, draft [#336](https://github.com/leorami/Dev-Tunnel-Proxy/pull/336), base is the frozen CTO branch.
- **Lifecycle:** no STARTED comment was posted before execution. This receipt and the matching RETURNED/STOPPED comment on #271 are the only lifecycle records.
- **Tested source commit:** `9487158ba55b60cc4a63b6cb93cad3c4af6e9a76`.
- **Receipt commit:** the single-file documentation commit after the tested source, pushed after all hosted workflows were green on it.
- **Protected `main`:** unchanged at `590bcf2a980b434f533ddacac43a24a777a933e7`.
- **Out of scope and untouched:** Signal `#318` and `#333`, Origin registry, credentials, models.

## Delta from the frozen handoff (`cf66052`)

Source commits `29fcc79`, `aae02af`, `9487158`; eight paths, no existing test weakened.

1. **Packet (`scripts/v234-managed-workspace-snapshot.cjs`, packet version `v236-private-operator-packet-v1`):**
   - Candidate create steps carry a structured identity: retained full ID, canonical name, preimage name, private CID file, create step, expected image, expected mounts, network.
   - `proxy-post-exposure-create-managed-baseline` now writes its own private CID file. Its inspect and start steps use `@candidate-id` with a `baseline` identity, so the new managed-baseline container is identity-verified before it starts. The former `docker start dev-proxy` is gone.
   - `api-verify-loaded-closure` runs against the resolved candidate ID, not the canonical name.
   - Retained originals are disconnected by full ID, not by preimage name. Reconnect keeps the original aliases.
   - The API-only inverse now ends with a conditional, validated nginx routing reload (`nginx -t`, then `reload` only if the restored API address differs) and a public/API route check. Pre-exposure and post-exposure inverses end with route checks.
   - The packet pins the executor's SHA-256, and the executor refuses bytes that differ from that pin.
   - Entrypoint arguments beyond the first element are no longer dropped from the recreate argv.
2. **Executor (`scripts/v236-operator-packet-executor.cjs`, new):**
   - It takes an injected Docker runner and ships none, so production execution stays refused. `executeProductionCutover` is unchanged and still refuses.
   - The CID record must be an absent, empty, or full-ID regular file owned by the caller in a private directory, never a symlink.
   - Refused: foreign canonical name, empty or invalid CID record (ambiguous create), CID naming the retained original or another identity, candidate image or mounts differing from the verified spec, missing retained ID, broken or foreign journal, forced removal, removal of a running container.
   - A proven uncreated candidate is skipped, not removed.
   - Stop, rename, disconnect, reconnect and start of each retained ID are decided from observed state. A step is a no-op only when verified already correct.
   - The recovery kind is derived from observed state (`apiOnlyRecovery`, `preExposureRecovery`, `postExposureRollback`). An operator-requested kind that disagrees is refused. After the candidate has started, only the managed baseline is restored; the retained checkout proxy is never restarted.
   - `StageJournal` is append-only and hash-chained, mode `0600`, `fsync` on every append.
3. **Proof harness (`scripts/v236-operator-packet-rehearsal.cjs`, `tests/security/v236-*`, `tests/security/fixtures/v236-sim-docker.cjs`):** builds the real packet from observed inspect data with `buildPrivateOperatorPacket` and runs it. Two backends: a strict in-memory Docker model (pure-node lane) and disposable containers (nginx-fixture lane). Both lanes registered in `tests/release-lanes.json` and the pinned lane test.

## Recovery matrix (actual emitted packet, disposable containers on hosted CI)

All ten passed in V216 job `144071332662`. Wall time in ms: `V236_PACKET_*`.

| Scenario | Observed state, selected inverse | Proven |
| --- | --- | --- |
| fail before first stop (`2025`) | nothing mutated, `apiOnlyRecovery` | zero destructive argv; proxy and API inspect byte-equal to before; baseline routes |
| after proxy stop, before rename (`3955`) | `preExposureRecovery` | unstarted-candidate cleanup skipped; API candidate removed by ID; retained API and proxy restored by ID with aliases; routes |
| after rename and disconnect, before create (`4083`) | `preExposureRecovery` | reconnect and rename actually run; original aliases restored; start by retained ID |
| ambiguous create (`2433`) | refusal | empty CID record plus a stray container that holds the canonical name: stray and retained proxy untouched |
| foreign canonical name (`2430`) | refusal | no CID record and a foreign holder of the canonical name: refused, foreign container and retained proxy untouched |
| ambiguous start, fault injected so `start` reports failure (`4841`) | `postExposureRollback` | exposure journaled before start; candidate removed by ID; baseline created with its own CID and verified before start; retained proxy not restarted |
| candidate never started, fault injected so `start` is dropped (`4339`) | `preExposureRecovery` | candidate proven unstarted from Docker state, removed by ID only; retained proxy restored by ID |
| candidate health failure, injected at the `proxy-verify-public-and-api` step (`4846`) | `postExposureRollback` | as above, plus served workspace is the managed baseline with the old and new hashed assets |
| API-only failure, injected at `api-verify-loopback-admin-check`, proxy ID unchanged (`2901`) | `apiOnlyRecovery` | proxy inspect (ID, start time) unchanged; proxy only touched by `exec`; candidate API removed by ID; retained API restored with alias; routes |
| completed candidate rollback (`5630`) | `postExposureRollback` | candidate workspace and candidate API served first, then baseline workspace with both assets and baseline API |

Every scenario audits the full argv log. Each `stop`, `start`, `rm`, `update`, `rename` and `network connect|disconnect` target is a 64-hex ID. No `rm -f`. No retained original is ever an `rm` target. Both retained originals still exist with their original IDs after every run. The disposable backend refuses any argument that names or resolves to a live container and asserts that the live container IDs are unchanged at cleanup. Only the harness's own end-of-scenario cleanup uses `rm -f`, on disposable containers by ID; the packet never does.

## Evidence

CTO reconciliation, taken from the CTO's own comment and not re-derived here: RED `dfcf0e288ab9a01a0ac5bb878d48b01bc57b221a` (V216 `46993065549`, original job `143865199903`); the frozen handoff source `cf660526178e73eaca820279e8ef1cdbd04ca6e7` is GREEN in V216 `46993226672`, V212 `46993226783`, V221 `46993226649`.

Engineer RED, from hosted logs:

- `29fcc793b7305bc8da8b32e6b8f710987a5895c2`: V216 `47052125222`, `nginx-fixture` job `144066519282`, 8 of 10 new scenarios passed. `fail-before-first-stop` and `api-only-failure` failed because Docker does not keep `Mounts` order between inspect calls, so a byte-equality comparison failed. Fixed in the executor by normalizing mount order.
- `aae02af60b981f64da0303ea2a2fee6809b13f27`: V216 `47052826567`, job `144068853886`, 9 of 10 passed, then the per-file lane timeout was hit (`ETIMEDOUT`, 190 s). Cause: the Node fixture API was PID 1 without a `SIGTERM` handler, so every `docker stop` waited out its 10 s grace period. Fixed in the fixture server.

Tested source `9487158ba55b60cc4a63b6cb93cad3c4af6e9a76`, hosted, all green:

Counts below are the sums of the per-file `node:test` summaries in the raw job logs (not job status alone). Every job: `0` fail, `0` cancelled, `0` skipped.

- **V216 `47053558996`** (all 14 jobs success, head `9487158`):
  - `pure-node`, same on `22.x` and `24.x`: shard 0 `912/912`, shard 1 `838/838`, shard 2 `738/738`, shard 3 `808/808`. Jobs `144071332844`, `144071332821`, `144071332812`, `144071332854` (22.x) and `144071332879`, `144071332848`, `144071332789`, `144071332853` (24.x).
  - `nginx-fixture` job `144071332662`: `25/25` over seven files (`3, 3, 1, 1, 2, 5, 10`), the last being the V236 file: `10/10`. `V234_FIXTURE_ROUNDTRIP_MS 2128`, `V235_API_INTEGRATION_MS 17911`.
  - `browser` job `144071332603`: `100/100`. `libsignal-native` job `144071332684`: `11/11`. `lane-manifest`, `installer-macos` and `blocked-capability-record` succeeded.
- **V212 `47053559005`:** `runner-contract` job `144071231148` `11/11`; `full-current-contract` job `144071368868` `736/736` over the per-file summaries.
- **V221 `47053558985`:** `calliope (22.x)` job `144071231961` `133/133`; `calliope (24.x)` job `144071232284` `133/133`.

V236 scenario timings from job `144071332662` (ms): `FAIL_BEFORE_FIRST_STOP 2025`, `AFTER_STOP_BEFORE_RENAME 3955`, `AFTER_RENAME_DISCONNECT_BEFORE_CREATE 4083`, `AMBIGUOUS_CREATE 2433`, `FOREIGN_CANONICAL_NAME 2430`, `AMBIGUOUS_START 4841`, `CANDIDATE_NEVER_STARTED 4339`, `CANDIDATE_HEALTH_FAILURE 4846`, `API_ONLY_FAILURE 2901`, `COMPLETED_CANDIDATE_ROLLBACK 5630`.

Local, same commit:

- Node `22.19.0`, `24.22.3` and the default `25.9.0`, on the tested tree: `v234-managed-workspace-snapshot` `8/8`, `v236-operator-packet-executor` `14/14` (the same ten scenarios on the strict in-memory Docker model, plus static and refusal tests), `v216-release-lanes` `2/2`, `v224-release-package` `15/15`, `v225-managed-recreate` `8/8`, `v231-workspace-package` `14/14`: `61/61` pass, `0` fail, `0` skip on each Node version.
- Local mutation checks showed the new tests fail when exposure is mis-selected or forced removal is allowed.
- The disposable-container scenarios were **not** run on this owner host. `AGENTS.md` forbids fixtures that start services on the owner host, so those ten ran only in hosted CI. The only local Docker use was read-only `inspect` and one read-only `exec` of the loaded API hash.

## Private stage, hashes and fresh identities

Staged non-live in an owner-private (`0700`) durable directory outside any checkout and outside every running mount. `api.env` is `0600` (SHA-256 `396e54842786d64647a1d6a317ddb423512d0f1c2c0ae17dec1b64c39ceb2403`); no value was printed. `operator-state` (`0700`) is empty and holds the future CID records and journal.

- **Package `manifest.digest`:** `5b94b739d0067ac0deebe59f71d63a45b568d9d8e0d8d866af46bc93c51a1ef1`
- **`manifest.json` file SHA-256:** `947c6f9deed89dbaac3678451d59e485f46055285322199a985fe95a93ceef61`
- **`inverse.json` file SHA-256:** `0b3a9f7df8c00fd7e0774151b37a8f52d6830b4fe016a1d002c36fd538349617`
- **`READY.json` SHA-256:** `0b771d24df2268984efd459929864883539620f178a80e73378c4d4e21bdf1ca`
- **`PLAN.json` SHA-256:** `3bb9af23660e8730f068a60fc76f8df4dfa02531f6aae5a31e572f74a54406f1`
- **Mount-plan `bindingDigest`:** `d53675d62822af46007c87bd3ee9d95f7f8fbb11b5ff163d2afde518dc086266`
- **Private operator `packetSha256`:** `f65779fbe24fd60a16bf5437e08715ef13ce05ad50fd2a0b666825d0bb1dafa1` (`productionChangeAuthorized: false`, `liveAttested: false`, 55 steps)
- **Baseline generation:** `07122eec9295bccd5fdae8be749b16efb6c03c919a24971beb72e93636359d71`; **candidate generation:** `41c9fbb5ed26d2b2b973306123d9f029c7e6f87b82d75d74ff9db1baba6aac41`
- **Observation digest:** `dd82cbb75f9bb0dc4f5d991d6742070fb87e9f0067e8ec4eb054cdf8d35d09c3`; **candidate digest:** `a7e6f30cac0e002f257879bce440eb523d08b32562927fe9dfa8f5494890049c`
- **Executor SHA-256 pinned by the packet:** equals the tested commit's `scripts/v236-operator-packet-executor.cjs`.

Fresh runtime, re-inspected read-only, identities unchanged from V235 and unchanged by staging:

- `dev-proxy` `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192`, started `2026-11-25T22:29:57Z`.
- `dev-proxy-config-api` `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, started `2026-11-30T19:10:17Z`, loaded `proxyConfigAPI.js` SHA-256 `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4`.
- API closure comparison: replacement still required (missing `utils/reports-read.cjs`; differing `utils/proxyConfigAPI.js`, `utils/calliope-route-report-grounding.cjs`, `utils/rc2-local-calliope-evidence.cjs`).
- Refused historical API container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` stays excluded.
- Owner checkout tree and status fingerprint identical before and after staging.

Independent verification in a separate process after staging, all true: READY and PLAN SHA-256 recomputed from bytes; packet digest recomputed and equal to the pin; `verifyManagedSnapshots` with the pinned bindings; fresh `buildManifest` of the tested commit equals the staged manifest; staged API runtime matches the packaged closure; no shell substitution; no executable shell on any identity step; no canonical-name destructive target; no forced removal. The actual private packet evaluated read-only against the live runtime (inspect only) selects `apiOnlyRecovery`, which is the correct answer for an untouched runtime.

## Limits, stated plainly

- The executor is not wired to a production Docker runner. It refuses without an injected runner. After authorization the operator injects a runner for this exact pinned packet; that is the only step between this receipt and execution.
- Pure guard `resolveCandidateOperatorStep` is still only a guard. The execution proof is the ten container scenarios, run against the emitted packet.
- The ambiguous start, dropped start, health failure and API-only failure are faults injected at the Docker-runner and verify-step boundary, not naturally occurring failures. The Docker state they leave behind is real.
- The scenario fixtures use a small Node API and an nginx proxy with a static upstream, not the packaged hardened API. The packaged hardened API and workspace are still proven by the unchanged V235 integration test (hosted `5/5`).
- A fixture cannot publish host ports, so the harness strips `-p` flags from `docker create` and records the loopback port bindings in the observed row so the real normalizer still applies. Everything else in the argv runs unmodified.
- The conditional reload after an API address change is exercised in the API-only scenario, but whether Docker hands the restored API a different address in a given run is not controlled, so the "changed address" branch is not guaranteed to be hit.

## Required owner authorization for real migration

No production change has been made. To authorize the one bounded migration, the owner must issue exact written authorization naming the tested commit and packet digest:

> `AUTHORIZE V236 BOUNDED PRODUCTION MIGRATION for tested commit 9487158ba55b60cc4a63b6cb93cad3c4af6e9a76, manifest digest 5b94b739d0067ac0deebe59f71d63a45b568d9d8e0d8d866af46bc93c51a1ef1, READY.json SHA-256 0b771d24df2268984efd459929864883539620f178a80e73378c4d4e21bdf1ca, and private operator packet SHA-256 f65779fbe24fd60a16bf5437e08715ef13ce05ad50fd2a0b666825d0bb1dafa1, explicitly interrupting both canonical dev-proxy-config-api (5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0) and canonical dev-proxy (3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192) with bounded identity-bound API-only, pre-exposure and post-exposure managed-baseline recovery; no owner checkout writes, no protected branch merge, and no model, Signal or credential changes.`
