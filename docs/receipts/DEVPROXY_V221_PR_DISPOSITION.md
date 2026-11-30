# V221 open-PR disposition

Read-only classification against `cto/devproxy-v221-pr-consolidation-20261129@059d9c041f126741a46f3cc9ecfdeb04eb17c516`. 188 open pull requests. 45 heads are ancestors of that seed (206 commits reachable). 143 are not. This is a path and blob triage, not a line-by-line reread of every historical draft. No pull request was closed, merged, or deleted.

The earlier CTO count (92 ancestors, 95 not, over an 835-commit walk) is not restated as this seed's ancestry. The lists below are the recount from the seed itself.

## Already in the seed

Do not merge or reapply. Heads: #229, #230, #232, #236, #238, #239, #241, #242, #244, #245, #247, #248, #250, #252, #254, #255, #257, #258, #260, #261, #263, #264, #266, #267, #269, #270, #272, #273, #274, #275, #276, #277, #278, #279, #280, #281, #282, #283, #284, #285, #286, #289, #292, #294, #295.

## Adopted into this candidate

Calliope local read-only model lane, ported from `219f9b9ec3` (#221) and wired into the current secure Ask handler. Default off. Requires an authenticated session, `readOnlyModelConsent: true`, and `DEVPROXY_CALLIOPE_LOCAL_MODEL=1`. A rejected or missing model falls back to deterministic explain, then local docs.

- #203, #205: grounded persona, prompt contract, and local completion client.
- #206, #208, #209: trusted 503 observation cache and session runtime.
- #219, #221: model-first ordering and fake-provider fallback. Retargeted at the current handler. The historical two-line patcher was not applied.

Compatible tests that already pass on this tree, copied byte-exact and registered in the pure-node release lane:

- #31 `tests/security/health-json-confidentiality.test.mjs` (`4b94de59a6ce`, blob `2c7b396a00a95e17b762dcde2ba601dd7d58b2f8`). Public `/health.json` stays minimal.
- #83 `tests/security/rc2-privacy-readonly-diagnostics.test.cjs` (`43a9d2c47e40`, blob `9d448ab8dc5ce6b2d93942ee9f7cb8c513912c25`). Diagnostics stay read-only.

Current `tests/security/rc2-local-calliope-api-contract.test.cjs` and `tests/security/v153-calliope-grounded-followup.test.cjs` are stricter than the #221 copies. Those current files were kept.

## Held

| PRs | Reason |
| --- | --- |
| #212, #214, #216, #217, #222, #210 | Installed-API overlay, release-identity compiler, or activation instructions. They patch historical API blobs or ask for a live cutover. Not applied. |
| #287, #288, #290, #293 | Evidence-only branches. Never merge. |
| #291 | Descriptor and design blobs were already copied in `119d61db5fe3171137284627562bcd4e7238a845`. Not an ancestor, and not reapplied. |
| #233, #235, #251 | V192 receipt `docs/receipts/DEVPROXY_V192_LIBSIGNAL_TWO_PEERS_ENGINEER_COMPLETION.md` is blob `1e4739ed80a78e0d54a6fe02f332112d12cb944f` on the seed and on #235. The two-peer test is the same blob on the seed, #233, #235, and #251. The peer fixture and `DEVPROXY_OFFICIAL_LIBSIGNAL_LATEST_VALIDATED.md` on the seed are the newer blobs (`1cee51c6ed38f4912498519b0c83a96ae438775d`, `f5ee288b79d2be89344a65cfddacd6d0233e8ba4`). Kept. |
| #123 | Old governance overlay. Superseded by current `AGENTS.md` and Origin. Not mirrored. |
| #151 | Stale operational documentation. Not copied over the refreshed state. |
| #199, #224 | Public or Origin screenshot capture. Not turned into a private screenshot transport. |
| #183, #184, #187, #188 | Separate observer authority and rendering surface. Not revived. |
| #2, #3, #5 | Old generic MCP gateway and command policy. Not revived in place of the current ingress. |
| #16, #37 | Opt-in source snapshot copier. Not added. |
| #46 | Unwired Compose guard. Not a deploy change, and not added as dead code. |
| #47 | Runtime-isolation policy pinned to an old image digest. Conflicts with the current Node 24 candidate. |
| #100 | Historical post-cutover receipt assessor. No current consumer. |
| #107 | Opt-in nginx process reproduction. Not added, and not run. |

## Not reapplied

These 103 heads are not ancestors and add no source or test path the seed lacks. Their diffs are older revisions of files this tree already carries. Reapplying them would roll the candidate backward. They stay open.

#7, #11, #12, #13, #15, #18, #20, #22, #24, #25, #27, #28, #29, #30, #32, #33, #34, #35, #38, #39, #40, #41, #42, #43, #44, #45, #48, #49, #50, #52, #53, #54, #55, #56, #57, #58, #59, #60, #61, #62, #63, #64, #65, #66, #67, #69, #70, #71, #72, #73, #74, #75, #76, #77, #78, #79, #85, #86, #87, #88, #89, #90, #91, #92, #93, #94, #95, #96, #97, #98, #99, #101, #102, #103, #104, #105, #106, #108, #110, #111, #113, #114, #115, #117, #118, #119, #120, #122, #124, #125, #126, #127, #128, #129, #131, #132, #133, #134, #148, #149, #152, #156, #227.

#79 is also inside protected `main`'s short history. That does not make it this candidate, and it was not reapplied.
