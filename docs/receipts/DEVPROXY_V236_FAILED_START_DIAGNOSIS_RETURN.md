# V236 failed-start diagnosis return

RETURNED / STOPPED. One primary. Outcome **UNCERTAIN_NO_AUTHORIZATION**. The rollback stands. The candidate root cause was not recovered. Operator glue gaps that the source itself demonstrates are closed and tested. This is not an activation, not a new release, and not a request to try again.

## Authority

- Handoff `origin/cto/devproxy-v236-failed-start-diagnosis-20261203@c7df4a568792731d4558e96c9bd4dcbc2e373c87:docs/handoffs/DEVPROXY_V236_FAILED_START_DIAGNOSIS.md`, blob `2b3d4618a2371fdd55b40074deba1aa28eb15cce`.
- STARTED: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7394564406
- Draft #339 was evidence only and was not edited.
- Activation remains RETURNED / STOPPED at https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7393185482. Authorization #271/7391890049 stays consumed. No second forward attempt.
- Protected `main` was not written. Tested source `9487158ba55b60cc4a63b6cb93cad3c4af6e9a76` was not changed. The owner checkout was not written. No model, Signal, or credential change. No owner UAT. No V237.

## What was recovered

Private stage `v236-release-20261203T065714Z` is still mode `0700`. These digests match the activation receipt and were not rewritten:

| Record | SHA-256 |
| --- | --- |
| Journal | `23aa2e6d9c0e154f15b8713fbc24097c1ff67dd52233c2e31c8aafc2d1e29e7b` |
| Packet named by the journal | `f65779fbe24fd60a16bf5437e08715ef13ce05ad50fd2a0b666825d0bb1dafa1` |
| Manifest file | `947c6f9deed89dbaac3678451d59e485f46055285322199a985fe95a93ceef61` |
| Inverse | `0b3a9f7df8c00fd7e0774151b37a8f52d6830b4fe016a1d002c36fd538349617` |
| READY | `0b771d24df2268984efd459929864883539620f178a80e73378c4d4e21bdf1ca` |
| PLAN | `3bb9af23660e8730f068a60fc76f8df4dfa02531f6aae5a31e572f74a54406f1` |
| Lock file | empty (`e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`) |
| CID file | `94fdd3615440a7d0e14f189ab979736935cd60e24a21e61c59cc950a5011e5a5` |

The journal has no per-step timestamp, HTTP status, curl exit code, or log excerpt. Saved stdout and stderr for the attempt were not on disk. `docker events` for `2026-12-03T21:30:00Z` through `2026-12-03T21:45:00Z` returned no retained events. The candidate container is gone, so its exit code, OOM flag, and restart count cannot be read.

Journal sequence, redacted to step and result:

- Forward `api-stop-immediate`, `api-rename-immediate`, `api-disconnect-network`, `api-create-candidate` (created `94fdd3615440`), `api-inspect-before-start`, and `api-start-candidate` all `ran`.
- `api-verify-loopback-admin-check` is `STEP_FAILED`. No later candidate probe exists. Notifications was not reached.
- Recovery `apiOnlyRecovery`: disable, stop, and remove-by-id `ran` (`neverStarted` false).
- `api-inverse-rename-retained` is `OPERATOR_REFUSED`, then the same step id `ran`. The journal does not store the refusal string. The activation receipt says the destination was the canonical name. The committed executor at `51193da459806dae15effebfa1458087afa55b456226d66e70615ff3de6bc2a4` does not contain a separate local patch; the activation worktree matches that hash. Two hypotheses remain open: `byName` still saw the canonical name, or a local allowlist edit was applied and then restored. Neither is proven from retained bytes.
- `api-inverse-start-retained` `ran`. `api-inverse-verify-loopback-admin-check` is `STEP_FAILED` and then `ran`. That second success is a repeated step, not an automatic retry. Routing and `api-inverse-verify-public-and-api` then `ran`.

Retry policy in the executor that ran: one injected verify call, then failure. There is no bounded poll in that code.

## Current retained runtime (read-only)

| Check | Result |
| --- | --- |
| API id and start | `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, started `2026-12-03T21:40:12.244541964Z`, restart count 0, not OOM, user `504:20`, read-only root, `cap_drop ALL`, `no-new-privileges` |
| Proxy id and start | `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192`, started `2026-11-25T22:29:57.392889334Z` (unchanged) |
| Loaded `proxyConfigAPI.js` | `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4` |
| Staged candidate `proxyConfigAPI.js` | `2e9483f7d283a3dc5ab4cf97ddf7ca8c4627d4b397a01d1568ec2b7a54911b00` (not what is loaded) |
| Loopback `127.0.0.1:3001/admin/check` | 401 |
| Loopback `127.0.0.1:3002/devproxy/api/notifications/health` | 200 |
| Loopback `127.0.0.1:8080/health.json`, `/`, `/devproxy/api/ai/health` | 200, 200, 200 |

Publish bindings are loopback only: API `127.0.0.1:3001` and `127.0.0.1:3002`, proxy `127.0.0.1:8080` and `127.0.0.1:443`. Those 8080 results are not an external ingress check. No non-loopback publish was observed.

Container-not-running interval for the retained API, from Docker `FinishedAt` `2026-12-03T21:38:44.58243959Z` to `StartedAt` `2026-12-03T21:40:12.244541964Z`, is 87.662 seconds. The moment the process accepted connections is not independently timestamped. The journal file mtime is `2026-12-03T21:40:50Z`, which only bounds the end of the recorded steps.

## Glue that was wrong in source, and what changed

These are qualification gaps. They are not a demonstration that the removed candidate died of a slow listen.

- Readiness helper `pollReadiness` retries only `ECONNREFUSED`, `ETIMEDOUT`, `TIMEOUT`, and `ECONNRESET`, with a monotonic deadline, 250ms spacing, and a per-probe timeout. Any other HTTP status, a changed id, a restart, or a health change stops the probe. Admin expects 401 and notifications expects 200 as separate checks. The default 10 second deadline matches the existing 40 by 250ms fixture shape. No retained measurement shows the candidate became ready inside or outside that window, so 10 seconds is not claimed to be sufficient.
- Rename of the retained full id is allowed only when the destination is the pinned canonical name or the pinned preimage name. The canonical name as the object, any other destination, a foreign id, `rm -f`, and a non-docker argv are refused. Network aliases are not treated as the object.
- Before `rm` of a candidate, a redacted diagnostic row is journaled. A throwing collector is recorded as `diagnostic-failed` and does not stop removal. Secret-shaped assignment text is stripped. The historical journal was not rewritten, so it still has no diagnostic row.
- The rehearsal verifier no longer treats every loopback step as admin 401.

New executor SHA-256 `2941d57ea43a43d9b86d2336c32f917079c7f74d06f505131ff378a4d81b379e`. Rehearsal SHA-256 `25f396d81430aa2f0b11a5c5a0b9472a2d746fc5dcb76d623329aa9029f72ca1`. The approved packet still pins executor `51193da459806dae15effebfa1458087afa55b456226d66e70615ff3de6bc2a4`. This executor will refuse that packet. No replacement packet was staged.

Local `node --test` on `tests/security/v236-readiness-allowlist.test.cjs` and `tests/security/v236-operator-packet-executor.test.cjs`: 19 pass, 0 fail. The disposable nginx lane was not used as evidence. An accidental start of that lane was stopped and its `v236fx*` containers and network were removed. The retained API and proxy ids and start times were unchanged after that cleanup.

## Fixture versus owner, verified and not verified

Verified from the running retained containers and from `scripts/v234-managed-workspace-snapshot.cjs` as text:

- Owner API user is `504:20`. The fixture sets the user from `process.getuid()` / `process.getgid()`.
- Owner API image is `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`. The fixture default is `node@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5`.
- Owner API root is read-only, capabilities are dropped, and no-new-privileges is set. Ports are loopback. The staged runtime tree has 56 files, which is the 48-file plus eight-doc closure shape, but that count is not a byte-for-byte proof of the removed container's mounts.
- Loaded API hash and staged candidate hash differ, so a source mismatch is possible and unproven.

Not verified, because the candidate is gone and this assignment does not start owner-host services:

- Mac Docker Desktop UID mapping for the stage path.
- Whether the private stage mode `0700` was readable inside the candidate.
- The candidate's env parsing and spool creation.
- The candidate's exit, OOM, and restart count.
- That a longer retry would have made the candidate pass.

## Decision

No new authorization wording. A fresh non-running stage would claim a readiness the evidence does not support.

Smallest remaining proof, if a later assignment is opened: a candidate that is still inspectable, with redacted stdout/stderr, exit code, restart count, and the first probe class and elapsed time. Those records were not kept, and this assignment must not recreate the candidate to obtain them.

App source was not changed. The staged candidate file differs from the loaded file, and that difference was not shown to be the crash. No RED app-source patch is proposed.
