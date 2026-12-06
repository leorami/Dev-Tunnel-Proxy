# V236 exact execution return

RETURNED / STOPPED. One primary. No specialist spawned.

Hosted qualification on disposable GitHub CI passed for this existing non-live integrated integrity scope. That is not production readiness, not owner UAT, and not an activation. Protected `main` is still `590bcf2a980b434f533ddacac43a24a777a933e7`. This comment does not merge, deploy, re-pin, or cut a release.

**STARTED:** https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7455302911
**Handoff:** `origin/cto/devproxy-v236-exact-execution-20261206@c6e9f020278be7b4d2feb66451fe2956ec4a92aa` `docs/handoffs/DEVPROXY_V236_EXACT_EXECUTION.md` (blob `1c18917fdaa0993d285a6a8abc6c5fa9458aa6de`)
**Prior returned primary left untouched:** #271/7453847873 `engineer/devproxy-v236-final-recovery-20261205@b16dabcd3f90d3fea415a5f70805a7aec8b97179`
**Draft CTO #349** remained evidence only and was not edited.

### Source

- Branch: `engineer/devproxy-v236-exact-execution-20261206`
- Tested tip: `73e8353a84110d58543c1ceef3c63442d665142f`
- Tree: `90fbaa3e50883e65f36b557ff13c15e184ee3902`
- Worktree: `/private/tmp/devproxy-v236-exact-execution-20261206`
- Draft PR: against the frozen CTO branch `cto/devproxy-v236-exact-execution-20261206`, not `main`
- The receipt commit that adds only this file is not the hosted tip above

### RED then GREEN (exact packet execution)

| Commit | Result |
| --- | --- |
| RED `1adc19e9b08519fdf3af450fa6daeb423463f8d8` | `raw execution rejects a changed next-step payload before mutation and journals exact execution only once` failed: Missing expected exception (changed same-ID command accepted) |
| GREEN tip including `960103f100b1387ad5da2650d6a72cf0425bc3c4` and engineer `73e8353a84110d58543c1ceef3c63442d665142f` | same test passed; integrity/readiness/executor suites 47/47 locally after reconciliation |

### What closed

- Raw exported `runStep` routes through journaled `runSteps`; same-ID altered command/identity/phase is refused by exact serialized packet membership before mutation.
- Packet is cloned and frozen after digest verification; only the pinned sequence member executes.
- Existing mutated-command cases now assert membership refusal with observed zero destructive calls; lower-level rename/removal guards remain covered via isolated valid pinned packet fixtures.
- Exact already-completed inverse after recovery-end noops with no effects and does not open a new recovery on caller assertion; mutated completed identity is still membership-refused.

### Hosted evidence (tested tip `73e8353a84110d58543c1ceef3c63442d665142f`)

- V212 https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/47635062862 success — `runner-contract` `146036186608` 11/11; `full-current-contract` `146036253303` final 83/83; zero fail/skip
- V216 https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/47635065269 success (all 14 jobs)
  - `nginx-fixture` `146036283806` 29/29, zero fail/skip/cancel
  - Node24 shard0 `146036283860` and Node22 shard0 `146036283875` each 474/474 zero fail/skip/cancel; exact-execution and completed-inverse regressions GREEN on both
  - Shard totals per Node line: 474+434+369+406 = 1683 executions (not unique tests; +2 vs prior 1681 from the two new integrity assertions); zero fail/skip/cancel across eight pure-node shards
  - browser `146036283812` 100/100
  - installer-macos `146036283820` 18/18
  - libsignal-native `146036283809` 11/11
- V221 https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/47635067476 success — Node24 `146036201526` and Node22 `146036201306` each 133/133 zero fail/skip/cancel

Integrated proof on nginx job (original log):

- sourceCommit `73e8353a84110d58543c1ceef3c63442d665142f`
- sourceTree `90fbaa3e50883e65f36b557ff13c15e184ee3902`
- manifestDigest `1a70f603237a994df2b2061832f4b0492fdc2468ecfa3e8dc5036621160892b4`
- packetSha256 `8de34f00419bdd806d415764695d33a423f2f61ab51576553fa62d595810fe98`
- runnerDigest `d9fdd34f0aa5d3d2a451fa4c95f7c49c9c787449cdc381b9ee03350b9880f2d0`
- verifierDigest `75517e68afc2342d3b789dae04f74c629804fa3656acf9aa00ed8e0f0550ab1a`
- Closure 56 rows. Admin 401 after 5 attempts / 1175ms. Notifications 200 on first attempt / 43ms. Candidate exit 7, id `80fd564f08eeed0d399f3e6b192ccfc29a605f34aa127e422a4331730c82986a`, elapsed 2335ms, then removed. `proxyRoute.ok` true.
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
