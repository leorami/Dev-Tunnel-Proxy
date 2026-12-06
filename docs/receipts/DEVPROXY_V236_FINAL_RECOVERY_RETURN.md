# V236 final recovery return

RETURNED / STOPPED. One primary. No specialist spawned.

Hosted qualification on disposable GitHub CI passed for this existing non-live integrated integrity scope. That is not production readiness, not owner UAT, and not an activation. Protected `main` is still `590bcf2a980b434f533ddacac43a24a777a933e7`. This comment does not merge, deploy, re-pin, or cut a release.

**STARTED:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7453749380
**Handoff:** `origin/cto/devproxy-v236-final-recovery-20261205@ade65b31278cfbb8c002cfa1c537d4d9f8c461c1` `docs/handoffs/DEVPROXY_V236_FINAL_RECOVERY.md` (blob `5f71c93061a6dc26bc29a1a40bc6ec8bbdffc514`)
**Prior returned primary left untouched:** #271/7446247688 `engineer/devproxy-v236-integrated-acceptance-20261204@a7ab003fc123b80e60b2b4d765232578fd385c19`
**Draft CTO #347** remained evidence only and was not edited.

### Source

- Branch: `engineer/devproxy-v236-final-recovery-20261205`
- Tested tip: `4c1ec187a91206456fa722c4c185b4f0ccf1f3c9`
- Tree: `74c00a4aa60afb1819f1f6ae7d4a6050f144dd25`
- Worktree: `/private/tmp/devproxy-v236-final-recovery-20261205`
- Draft PR: against the frozen CTO branch `cto/devproxy-v236-final-recovery-20261205`, not `main`
- The receipt commit that adds only this file is not the hosted tip above

### RED then GREEN (uncertain-start)

| Commit | Result |
| --- | --- |
| RED `e50d4b77fef03920e5a4ce62d1d407f4b1de44c9` | `absent proxy after an uncertain start never selects the pre-exposure inverse` failed: actual `preExposureRecovery`, expected `postExposureRollback` |
| GREEN tip including `d2b45870b5ffa6ff8ce6d57383f700552320901b` and engineer `4c1ec187a91206456fa722c4c185b4f0ccf1f3c9` | same test passed; integrity suite 16/16 locally after gates |

Explicit observed-never-started removal and genuine pre-exposure inverse stay intact. An open or failed start-begin without exposure/completion is not treated as `neverStarted`.

### What closed

- Raw exported `runStep` now refuses non-members and out-of-order steps before side effects (`exact packet membership` / `exact next step required`).
- `ownerRuntime: true` is never real-mode authorization; synthetic cannot install owner runtime; real mode requires verified custody.
- `diagnoseAndRemove` authorizes by exact packet-created full CID + durable create journal + observed exited state. A packet candidate holding an owner-shaped name (`dev-proxy-config-api`) is removable; foreign/retained targets remain refused. Removal is never by name.
- Integrated hosted proof requires restored managed baseline generation mounts/bytes and route after rollback, not merely a fixture page or process exit.

### Hosted evidence (tested tip `4c1ec187a91206456fa722c4c185b4f0ccf1f3c9`)

- V212 https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/47623716502 success — `runner-contract` `146000320048` 11/11; `full-current-contract` `146000413935` final 83/83; zero fail/skip
- V216 https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/47623719058 success (all 14 jobs)
  - `nginx-fixture` `146000389535` 29/29, zero fail/skip/cancel
  - Node24 shard0 `146000389616` and Node22 shard0 `146000389662` each 472/472 zero fail/skip/cancel; uncertain-start regression GREEN on both
  - Shard totals per Node line: 472+434+369+406 = 1681 executions (not unique tests); zero fail/skip/cancel across eight pure-node shards
  - browser `146000389510` 100/100
- V221 https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/47623721396 success — Node24 `146000334621` and Node22 `146000334813` each 133/133 zero fail/skip/cancel

Integrated proof on nginx job (original log):

- sourceCommit `4c1ec187a91206456fa722c4c185b4f0ccf1f3c9`
- sourceTree `74c00a4aa60afb1819f1f6ae7d4a6050f144dd25`
- manifestDigest `a64da3755b78a488c4b4688b4fcd56edf5a4dca723f24709afc04ac396133525`
- packetSha256 `631aa1228b1d952e40f243ddc810a2dacd6474a579dca52dafcb7e46ddeab75c`
- runnerDigest `19c8c228526b8eb3645867f7eb7d5f577a55f03725405cf439f5be1636850b0e`
- verifierDigest `75517e68afc2342d3b789dae04f74c629804fa3656acf9aa00ed8e0f0550ab1a`
- Closure 56 rows. Admin 401 after 5 attempts / 1248ms. Notifications 200 on first attempt / 64ms. Candidate exit 7, id `b48acbfdd3bc76297118ade78982d86949f56e0200e49e86d02cd8f21a7a4336`, elapsed 2795ms, then removed. `proxyRoute.ok` true.
- Image used: `sha256:b791832e17c3a8a5897bdb5087381ffbc07b77bc634d204bf603b5f63c1ffe57` (linux/amd64)

### Residuals (not a pass of those boundaries)

- Mac Docker Desktop bind semantics remain unproven (`MAC_BIND_RESIDUAL.proven` false).
- The pinned owner API image is arm64 and was not usable on the hosted amd64 daemon; the proof used the closest pinned Node image and recorded that difference.
- Independent external ingress was not proven.
- No owner-host service was started, and no activation is requested.

### Minimal owner-only gate (not an activation request)

Under current authority this non-live scope is complete. A separate owner-only gate, if authorized later, would need to prove only:

1. Mac Docker Desktop bind semantics for the managed workspace mounts on the owner host
2. Exact owner API and proxy image identities (arm64 pins) rather than the Linux CI substitute
3. Independent ingress reachability outside the disposable hosted fixture network

That gate is not requested here, does not authorize activation, and must not run owner-host fixtures under this assignment.

STOPPED. No automatic redispatch. No new release.
