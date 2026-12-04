# V236 operator proof return

RETURNED / STOPPED. One primary. The operator boundary was qualified on hosted Linux only. This is not an activation, not a new application release, and not a request to try the removed candidate again.

The root cause of the removed candidate is unknown. Nothing in this run recovered it.

## Authority

- Handoff `origin/cto/devproxy-v236-operator-proof-20261203@0a7f1afd129fed146a6c75f3f9076ea44d9a6e15:docs/handoffs/DEVPROXY_V236_OPERATOR_PROOF.md`, file SHA-256 `4dc9067c94f10010e4106bd5ad107331112b25f6685f4acd595d47b6fe12cd6c`.
- STARTED: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7396152419
- Draft #341 at `0a7f1afd129fed146a6c75f3f9076ea44d9a6e15` was evidence only and was not edited.
- Diagnosis branch `engineer/devproxy-v236-failed-start-diagnosis-20261203` remains `6d7a198b582bc215c894dcf2257dcdaf38bd55da`. Its return stays https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7394809406.
- Activation authority #271/7391890049 stays consumed. No second forward attempt.
- Protected `main` is still `590bcf2a980b434f533ddacac43a24a777a933e7`. Original application source `9487158ba55b60cc4a63b6cb93cad3c4af6e9a76` was not replaced. The owner checkout was not written. No model, Signal, or credential change. No owner UAT.

## Tested source

The hosted suites below ran on `64c380ea34ce443877fdc741cdcc8f18daf08689`. The commit that adds this receipt changes only this file. Draft #342 is `engineer/devproxy-v236-operator-proof-20261203` against the CTO branch. It was not merged. The worktree was `/private/tmp/devproxy-v236-operator-proof`.

| File | SHA-256 |
| --- | --- |
| `scripts/v236-operator-packet-executor.cjs` (runner) | `d2278265bf7d1aed1b1a4e8d6c9afbdfd7ea2d77ec7b6f09824fd5f73e58c83d` |
| `scripts/v236-operator-adapter.cjs` (verifier) | `46fe460d9dff3ce3c30fa86557361ca2894d87e61a44bf0dd671707d36adb391` |
| `scripts/v236-hardened-candidate-startup.cjs` | `9ce5138d362528d8e5dd4f45f0cb9c500037fdf9251672ce37c15453bf80f2cd` |

No owner packet was staged. The rehearsal builder still puts `sourceCommit` of forty `1`s and `manifestDigest` of sixty-four `a`s into the packet body. The adapter separately refuses to run unless `testedSource` is the git HEAD above, the runner digest is the executor file, and the verifier digest is the adapter file. A step that is not an exact JSON member of that packet is refused. A local sim build produced a path-specific `packetSha256` of `9e0d50142d1cfe0ff0e2fbda90fedf9ad4933c38913f3a32284a61b3fda182c9`. That digest includes temporary paths and the placeholder fields. It is not a pin and it was not staged.

The old stage, journal, and original CID were not opened or rewritten.

## RED, then the hosted suites

Isolated pure-node tests, not live services:

- At `d50535e3fea12c495a63e95b647890da9800ad9b`, `tests/security/v236-readiness-allowlist.test.cjs`: 8 tests, 5 pass, 3 fail. The deadline accepted a late 401 (`true !== false`). Identity drift during the probe accepted success. The per-probe timeouts were `[800, 800]` rather than `[400, 150]`.
- At `6d7a198b582bc215c894dcf2257dcdaf38bd55da`, `tests/security/v216-release-lanes.test.cjs`: 2 tests, 1 pass, 1 fail. The lane list expected `tests/security/v236-owner-fixture-gap.test.cjs` and `tests/security/v236-readiness-allowlist.test.cjs`, and discovery did not contain them.

Original hosted jobs, from the diagnosis return, are not reclassified:

| Suite | Run | Result |
| --- | --- | --- |
| V216 | `47221897146`, lane-manifest job `144666028509` | failure |
| V221 | `47221897101` | both jobs failure, same unregistered tests |
| V212 | `47221897066` | success |

On `64c380ea34ce443877fdc741cdcc8f18daf08689`:

| Suite | Run | Result |
| --- | --- | --- |
| V212 `devproxy-v212-secure-release.yml` | https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/47243607986 | success. `runner-contract` job `144740461236`. `full-current-contract` job `144740651959`. |
| V221 `devproxy-v221-calliope-consolidation.yml` | https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/47243607928 | success. `calliope (22.x)` job `144740461135`, 133 tests, 133 pass, 0 fail. `calliope (24.x)` job `144740461750`, success. |
| V216 `devproxy-v216-release-lanes.yml` | https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/47245778579 | success, including `nginx-fixture` job `144748739571`, 27 tests, 27 pass, 0 fail. |

An earlier V216 run on the same SHA, `47243607925`, was cancelled. Its `pure-node (24.x, 0)` job `144740622894` stayed in progress with no steps. That cancelled run is not the qualification. Its nginx job had already printed the same startup result before the cancel.

Local pure tests on this SHA, before this receipt: 32 pass, 0 fail. Those local tests are not the qualification. The hosted runs above are.

## What the adapter now refuses or records

Hosted packet scenarios go through `createPrivateOperatorAdapter`. The candidate probe identity is the observed CID for a candidate step and the retained id for an `api-inverse-` step. A caller pin that names a different id is `OPERATOR_REFUSED`.

`pollReadiness` uses a monotonic deadline. It retries only `ECONNREFUSED`, `ETIMEDOUT`, `TIMEOUT`, and `ECONNRESET`. Any other HTTP status stops the probe. A response that arrives after the deadline is not success. Each probe is capped by the time remaining. The restart count is the top-level inspect `RestartCount`. A missing count is unknown, not zero, and the probe does not succeed. Running state, start time, and health are pinned before and after the probe. Admin expects 401 and notifications expects 200 as separate checks.

Public journal diagnostics allow only a classified `klass`, a container status, a 64-hex id, and numeric elapsed, restart, and exit fields. Log text is not public diagnostic material. A diagnostic write that throws does not skip removal and does not count as recovery. A journal failure after a step does not report success.

The API-only inverse reloads when the forward routing step reloaded or when no forward routing result was recorded. Loaded closure comparison uses `path sha256` stdout, not the exit code alone.

## Hosted startup and rollback

`nginx-fixture` job `144748739571` ran the real candidate closure and the real command on a disposable container. The recorded line was:

`V236_HARDENED_STARTUP` ready true, closure 48, reviewed docs 8, loaded closure match true, user `504:20`, read-only root, restart count 0, admin 401 in about 216 ms, notifications 200 in about 4 ms, published host ports 32768 and 32769 on `127.0.0.1` (not 3001 or 3002). A second container with the same hardening exited 7. That exit was recorded, the container was removed, and the candidate was then stopped and removed (`rollbackRemoved` true). Elapsed startup time was 327 ms.

Image used: `node@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5`, resolved id `sha256:b791832e17c3a8a5897bdb5087381ffbc07b77bc634d204bf603b5f63c1ffe57`, `linux/amd64`. The inspected image id matched that resolved id.

The owner API image `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c` was not pulled. It is `linux/arm64` and the daemon was `x86_64`. The owner proxy image `sha256:9b2ae98f11d8fee29d1f62e7eb08b0a3f2a43cae081b081fb48740154636f0b1` was not on the daemon. This proof did not start a proxy. No owner secret or private path was put in the job. The env file is synthetic and mode `0644` so the docker client can read it. The Linux runner chowns the disposable tree to `504:20` because the runner uid is not the Mac owner uid. The spool parent was mode `1770` and group 20; the API user creates the spool child.

## Residuals, and the approval that was not used

These are not proven by the hosted run:

- Mac Docker Desktop bind semantics. The smallest preflight, which was not run: one disposable container, a non-canonical name, user `504:20`, read-only root, publish `127.0.0.1:<ephemeral>:3001` only, curl that ephemeral port from the Mac host, then remove the container. Do not bind 3001, 3002, 8080, or 443, and do not use the names `dev-proxy` or `dev-proxy-config-api`.
- The owner API and proxy image digests on the owner machine. The hosted proof used the closest already-pinned `linux/amd64` node image and did not start the owner proxy.
- A packet whose `sourceCommit` and manifest digest are the real reviewed tree. The rehearsal placeholders are still in the builder. No replacement packet was staged.
- External ingress. Loopback publication on ephemeral ports is not an ingress check.
- The removed candidate's exit, OOM flag, restart count, and logs. Those records were not kept. This assignment did not recreate that container.

A fresh private non-running stage is not justified. The evidence does not identify why the candidate was removed, and a stage would not answer that. Any later live activation would need a new owner decision, a new packet that pins runner `d2278265bf7d1aed1b1a4e8d6c9afbdfd7ea2d77ec7b6f09824fd5f73e58c83d`, and a new observation. That decision was not requested and was not performed.

No automatic reattempt. No second primary.
