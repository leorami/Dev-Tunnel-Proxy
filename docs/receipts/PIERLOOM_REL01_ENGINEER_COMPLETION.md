# REL-01 Engineer completion

**Lifecycle:** RETURNED  
**Activation:** HOLD — no protected `main` merge, nginx reload, Compose change, credential change, or owner-runtime cutover.

## Source

| Item | Value |
| --- | --- |
| Started from | `cto/pierloom-permanent-identity-20261211@2ff1c6d1f2771aa58a760e9f3f6ee7001cec1235` (draft #406) |
| Operational baseline | #401 `72f21c0ae7d29d06be9462720ecb224de1737804` |
| Engineer branch | `engineer/pierloom-permanent-identity-20261211` |
| Draft PR | [#410](https://github.com/leorami/pierloom/pull/410) |
| Excluded | AHE drafts #403–#405 |

## Rename

In-place rename of repository ID **1049333078**.

- `gh api repos/leorami/pierloom` → id `1049333078`
- `gh api repos/leorami/Dev-Tunnel-Proxy` follows the redirect to the same id
- `https://github.com/leorami/Dev-Tunnel-Proxy` → HTTP 301 `location: https://github.com/leorami/pierloom`
- Frozen SHAs `2ff1c6d1…`, `72f21c0a…`, and the engineer tip still resolve
- Description set to the canonical Pierloom sentence
- GitHub has no public social-preview upload API (`PUT /repos/leorami/pierloom/social-preview` returned 404). Welcome page `og:title`, `og:description`, and `og:image` point at the mark. The GitHub settings social card was not uploaded.

Origin: the local `project-template` checkout has no `Dev-Tunnel-Proxy` or `1049333078` registry entry to migrate. Trajectory references found are historical documents, not a live slug fetch. Sibling install scripts use a filesystem checkout path, not the GitHub slug. Calliope provenance accepts `leorami/pierloom` and the redirect alias, and rejects any other slug.

## Preserved

Docker container names, Compose project `dev-tunnel-proxy`, network `devproxy`, `/devproxy/api`, `DEVPROXY_*`, LaunchAgent labels `com.leorami.devtunnelproxy.*`, wrapper filename, and `~/Library/Application Support/Dev Tunnel Proxy/`. Unversioned `status/common.js` stays the frozen V214 bytes. Historical hashed shells were not rewritten.

## Qualification run on the engineer tip

- Identity, v215/v222 shared-asset hashes, Calliope teaching/lesson tests: pass
- Reports evidence, bounded Auto-Scan, notification rule review, admin session, notification bridge authorization: pass
- v224 release package, v231 workspace package, v236 custody: pass after the identity commit (dirty-tree drift is rejected by design)
- Public entry Playwright: mark geometry plus 320×640, 390×844, and 1365×900 light/dark: pass
- Source-bound Chromium captures (not the installed owner runtime) showed wordmark `pierloom` and the approved mark on Applications, Health, Reports, and Routes at desktop and mobile

`./smart-build.sh test:all` was not run on the owner Mac. Hosted CI on this tip is the remaining gate for V212/V216/V221; those workflows were already green on #401 and will run on the pushed engineer branch.

## Release gate

Readiness is not activation. Owner UAT and an explicit live cutover are still required before this source is the running product. Rollback remains the existing private image/config contracts; this change does not replace them.
