# REL-01 Engineer completion

**Lifecycle:** RETURNED  
**Activation:** HOLD — no protected `main` merge, nginx reload, Compose change, credential change, or owner-runtime cutover.

## Source

| Item | Value |
| --- | --- |
| Started from | `cto/pierloom-permanent-identity-20261211@2ff1c6d1f2771aa58a760e9f3f6ee7001cec1235` (draft #406) |
| Operational baseline | #401 `72f21c0ae7d29d06be9462720ecb224de1737804` |
| Engineer branch | `engineer/pierloom-permanent-identity-20261211` |
| Authoritative returned baseline | `756d47604830e5f7b713349a1b43fecd117b2fe9` |
| Qualified product SHA | `9eefd3f3f4c601797e3e670ad8838731300e6fa0` |
| Draft PR | [#410](https://github.com/leorami/pierloom/pull/410) |
| Excluded | AHE drafts #403–#405; project-first connectivity [#418](https://github.com/leorami/pierloom/pull/418) |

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

## Integrated experience

Continued the same Engineer-I assignment from `2046d77a800f0866a09242eb8ef18bbdefa7e75e`. No second REL-01 branch.

| Contribution | How it is present |
| --- | --- |
| Health evidence #411 | Cherry-picked on the engineer tip before this continue |
| Reports comparison #413 | Cherry-picked on the engineer tip before this continue |
| Historical conflict evidence #408 | Cherry-picked on the engineer tip before this continue |
| Notification review evidence #402 | Existing editor; hashed `notification-rules.v233-0f0d27eb8f55.js`; v232 asset retained |
| Complete route experience #415 → #417 | Proposed-route draft was already on the tip. `9eefd3f` adds the single `#routeCheckScope` note and `data-observation` states on the existing `#routeCheckEvidence` slot. One Check Route control, one pending guard, one proposed-route diagram |
| Project-first #418 | Not merged. `project-manifest-intake` is absent |

`tests/security/pierloom-identity.test.cjs` stays registered in the pure-node lane. Discovery is unchanged.

## Qualification on `9eefd3f3f4c601797e3e670ad8838731300e6fa0`

Local Node v24.22.3: identity, shared-asset hashes, Reports evidence, bounded Auto-Scan, notification rule review, admin session, notification bridge authorization, v224 package, v231 workspace package, v236 release integrity, route review, route-draft illustration, Health/Reports/conflict design tests, and the route-check observation harness — 180/180 pass, 0 fail. Node v25 was not used for the pin.

Local Playwright (no IDE browser tab resized): public entry, route review, and notification-rules browser — 31/31 pass.

Hosted checks on this SHA, all success, none failing:

- V216 lane-manifest, pure-node 22.x/24.x shards 0–3, nginx-fixture, libsignal-native, browser, installer-macos, blocked-capability-record — run 48896081727
- V221 calliope 22.x and 24.x — run 48896081790
- V212 runner-contract and full-current-contract — run 48896081999
- Node LTS source-contract 22.x and 24.x — run 48896081724
- V201 scoped — run 48896081679
- V230 capture — run 48896081678
- V231 capture — run 48896081752

`./smart-build.sh test:all` was not run on the owner Mac. The hosted nginx fixture did not skip.

## Original screenshots

Source-bound Chromium via the fixture harness. Not the installed owner runtime. Desktop 1365×900 and mobile 390×844. Files are local originals at `/private/tmp/pierloom-rel01-pixels/`.

| File | SHA-256 |
| --- | --- |
| welcome-desktop.png | `4c7b7d64e04ab556dded57b215f181c4a4e5467a674eb0f8c51895483106754f` |
| welcome-mobile.png | `7f1132bcc0f62ad5448ee9407cc5396e03b2ca0b511f23eddb190a69b2055fd8` |
| login-desktop.png | `c9bc89b5e06c4a02b462ca94508b0b2f27fb3d109995fde51238ff3900fce181` |
| login-mobile.png | `a23207cff119b618024f6de8674320c9a9c9e549fdc61ad8c95f25c2813b32d1` |
| applications-desktop.png | `544e60e1f40f2bf0a7c4e98cd4bff77db2f170113cb42a05aca19ceb4ef69356` |
| applications-mobile.png | `5b2114a36cfd700c4e9f4498deadc4e05c278d64719aa26bca5cad6084c93c97` |
| reports-desktop.png | `6215b5ed9df847324ceaa2f56c2e5c0a150196912d7d6c9aed1e0d61e7be7f61` |
| reports-mobile.png | `78babfdd134efbcea14510cfc5db969db7b421a40e70d1b342bb2eb307c1e5ca` |
| health-desktop.png | `a7a900daea2710ffd7c76d0ac3211fe22b2e9427c04901fdd6357551918208bf` |
| health-mobile.png | `142c6d9ca5e8e46ccf7fb54072aefc0b0f2d45f7646d49033a3c5eb47fde14d5` |
| routes-scope-desktop.png | `873ed9d14fb371d37e3dbadb556c26d06067897a178c4795215941b1da7b515e` |
| routes-scope-mobile.png | `725fa6a210abd3493dbc538649452185f2ba22870fbcf4f6570f805e18954c97` |
| routes-evidence-desktop.png | `637422fe15c3d8acb35d5a768ca5c3dd7f9cf1cd623d513dbb44df29a0c12711` |
| routes-evidence-mobile.png | `b443c0f10c170c9f3b2ff45fdf65859dbcae916e8c6c8690ba7f36f1a04cdab3` |
| routes-draft-desktop.png | `7c990be7f8ee7883ff2632475b2ee260372cbf6d76468765845a3b409cb05cb5` |
| routes-draft-mobile.png | `3349c465b4402e048ea2736f84f2dcc2eb4ffd06f9ec45028cfa6d22a4a9020b` |

Route evidence text on both sizes: `Route /alpha-web/: Reachable — no repair attempted`, observation `reachable`. The fixture fulfilled only that read-only audit response. The draft capture shows `/sample/` and `http://sample.invalid:3000` with install still unchecked.

## Activation

HOLD. No merge to `main`. No container replacement, nginx reload, Compose change, or credential change.

Observed running identities, left untouched, and they are the rollback generation:

- `dev-proxy` image `9b2ae98f11d8` (container id `3506d7fe0b81…`)
- `dev-proxy-config-api` image `f44b069ce4b5` (container id `5e8c6f5e8de4…`)

This branch does not claim those images match `9eefd3f`. Owner UAT and an explicit live cutover are still required.
