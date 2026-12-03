# V236 authorized activation return

RETURNED / STOPPED. One primary. Outcome **ROLLED_BACK_VERIFIED**. The forward migration did not stay up, the retained API and proxy identities were restored, and the pinned route checks passed after that restoration. This is not an activation and not owner acceptance.

## Authority

- Handoff `origin/cto/devproxy-v236-authorized-activation-20261203@ae2d908318d35b089dbd4e57112026eedb6d770e:docs/handoffs/DEVPROXY_V236_AUTHORIZED_ACTIVATION.md`, blob `dc29d3d7732f61129acfdaa0d47620d7acfa7724`. Draft #337 was not edited.
- STARTED: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7392812575
- Owner authorization #271/7391890049, under CTO checkpoint #271/7391216837 and Engineer-I receipt #271/7370551162.
- Tested source `9487158ba55b60cc4a63b6cb93cad3c4af6e9a76`, tree `a1a761d007711e66ad7067b3ac85507aa0347ea4`.
- Accepted implementation receipt `929fb680737a3f632b151967c34b5641f39799c4` (draft #336) was not edited. No STARTED was fabricated for that earlier receipt.
- Packet `f65779fbe24fd60a16bf5437e08715ef13ce05ad50fd2a0b666825d0bb1dafa1`, 55 steps. The superseded V235 packet was not used.
- Protected `main` remained `590bcf2a980b434f533ddacac43a24a777a933e7`. The owner checkout remained `150d0e792bfca886a1509d07618aa2c5eedd5500` with the same pre-start status fingerprint. No merge, model change, Signal activation, or credential change.

## Preflight before the interruption

Hosted runs on the tested source were the original ones: V216 `47053558996` (14/14, nginx job `144071332662` 25/25 with the packet file 10/10), V212 `47053559005` (2/2), and V221 `47053558985` (2/2).

The private stage `v236-release-20261203T065714Z` matched the pinned bytes: manifest digest `5b94b739d0067ac0deebe59f71d63a45b568d9d8e0d8d866af46bc93c51a1ef1`, manifest file `947c6f9deed89dbaac3678451d59e485f46055285322199a985fe95a93ceef61`, inverse `0b3a9f7df8c00fd7e0774151b37a8f52d6830b4fe016a1d002c36fd538349617`, READY `0b771d24df2268984efd459929864883539620f178a80e73378c4d4e21bdf1ca`, PLAN `3bb9af23660e8730f068a60fc76f8df4dfa02531f6aae5a31e572f74a54406f1`, binding `d53675d62822af46007c87bd3ee9d95f7f8fbb11b5ff163d2afde518dc086266`, generations `07122eec9295bccd5fdae8be749b16efb6c03c919a24971beb72e93636359d71` and `41c9fbb5ed26d2b2b973306123d9f029c7e6f87b82d75d74ff9db1baba6aac41`. A fresh manifest build from the tested commit matched all 48 closure files and 8 reviewed docs. `operator-state` was empty. Nested bind assessment was `NESTED_BIND_TARGETS_READY`. Live proxy `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` was still started `2026-11-25T22:29:57.392889334Z`. Live API `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0` was still started `2026-11-30T19:10:17.845955678Z`, loaded `proxyConfigAPI.js` `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4`. Loopback admin was 401 and notifications health was 200. No second operator was present. `executeProductionCutover` still refuses. The read-only recovery selection was `apiOnlyRecovery`.

## What the one attempt did

Authorization was consumed. The first interruption was `docker stop` of the retained API `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`. The forward packet then renamed it to its preimage, disconnected it, created and started candidate `94fdd3615440a7d0e14f189ab979736935cd60e24a21e61c59cc950a5011e5a5`, and failed at `api-verify-loopback-admin-check` (`STEP_FAILED`) before any proxy stop, rename, or reload. The retained proxy never left `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` and its start time did not change. There was no second forward attempt.

The observed inverse was `apiOnlyRecovery`. It disabled, stopped, and removed the candidate by that ID (`neverStarted` false). It reconnected the retained API. The operator runner then wrongly refused the pinned rename because the destination was the canonical name. The retained API was stopped, connected, and still named `dev-proxy-config-api-v235-preimage-41c9fbb5ed26`. The runner was corrected so a canonical name is refused as the object of stop, start, or removal, while the pinned rename destination remains allowed. The same inverse, not a new forward, then renamed and started the retained API at `2026-12-03T21:40:12.244541964Z`.

The first post-start admin probe ran before the process accepted connections. The same probe, repeated once the retained API was listening, returned 401. The pinned routing comparison found the restored API address unchanged and did not reload nginx. Public `http://127.0.0.1:8080/health.json`, `/`, and `/devproxy/api/ai/health` returned 200. Notifications health on loopback returned 200. The loaded `proxyConfigAPI.js` hash was again `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4`. The candidate ID no longer exists. No additional recovery reload was used, because the forward path never reloaded nginx.

Journal SHA-256 `23aa2e6d9c0e154f15b8713fbc24097c1ff67dd52233c2e31c8aafc2d1e29e7b`. The journal, lock, and candidate CID record were left in place.

## Not claimed

Engineer UAT on the candidate application was not run, because the forward attempt did not remain in service. No owner UAT was invited. No visual approval is claimed. No V237 assignment is opened.
