# V223 engineer completion

Source only. No merge, no deploy, no nginx reload, no model flag, no new listener, and no owner UAT.

## Authority

- STARTED: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7270765143
- Handoff: `origin/cto/devproxy-v223-application-intelligence-20261129@a22052611444169b15ca5be20456415c5d177f57`
- Handoff blob: `5982f59676889120c4fdac21ae280ae878dcbcd7`
- Protected `main` rechecked at start: `590bcf2a980b434f533ddacac43a24a777a933e7`
- Engineer branch: `engineer/devproxy-v223-application-intelligence-20261129`
- Pull request targets the frozen CTO branch. The CTO branch was not updated.

## Who did the work

One primary, this Cursor session. No second provider was started. Lane A and Lane B share one projection implementation, `utils/status-application-projection.cjs`, and the browser bundle embeds those exact bytes. Two writers would have been two heuristics. The primary wrote both lanes, the bundle, and this receipt.

## What landed

- Application cards are the default Status grid. Technical routes stay inside the owning card or in one collapsed Infrastructure section. Search that hits a hidden path opens that section. A failed projection shows "Application view unavailable" and still lists every route.
- HTTP 2xx is `ok-reported`, not healthy. A raw 404 is `reported`, not down. A required MCP failure is a warning. A producer `{error}` row is `transport_error` and the error string is not copied.
- Calliope uses the same projection. A readable name does not steal the inventory question, and the word "status" does not. A cause question says the cause is unknown and points at the existing read-only Diagnose. It does not run one.
- `local_route_report` is labeled "Scan evidence (last scan …)" on the shared composer and on the Status composer. Consented local AI stays a separate label. A route-evidence question is not swallowed by the local repair follow-up.
- Measured inventory used for the bound: 28 routes, 34313 bytes. Above 512 routes the projection is partial and says how many were omitted.
- v215 and v222 bundles were not edited. New files: `status/common.v223-690b457cf425.css`, `status/common.v223-52b33a397593.js`.

## Prior source

- #298 is already in the CTO pin. It was not reapplied.
- #300 is evidence-only and was not merged.
- V222 local Mac failures that were real fixture-path bugs are fixed by canonicalizing `os.tmpdir()` before the strict realpath check. Assertions were not weakened. The native nginx integration still skips on this Mac because `nginx -v` is not available, and starting it is forbidden on the owner host. The V216 lane at the CTO pin passed that file in hosted CI: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46363022475

## Tests run here

- Node v22.19.0 and v24.22.3: `node --test tests/calliope/*.test.cjs tests/security/v215-versioned-shared-assets.test.cjs tests/security/v222-calliope-consent-ui.test.cjs` — 67 passed, 0 failed, on each.
- Node v22.19.0 pure-node shards 1–3: 409, 422, and 394 passed, 0 failed, 0 skipped.
- Node v22.19.0 pure-node shard 0: 350 passed, 0 failed, 3 skipped. The skips are `tests/security/rc2-offline-upstream-native-nginx.integration.test.cjs`, which spawns host nginx. Not run as a service here.
- RED before the projection change: 7 new assertions failed (transport text dropped, space-form name unmatched, no attention, over-cap report discarded). They pass after the change.
- Node v22.19.0 browser lane, Playwright 1.56, fixture host `devproxy-fixture.invalid`: 57 passed, 0 failed, 0 skipped. Screenshots are `SOURCE_RECONSTRUCTED_PREVIEW` only and are not committed.

## Runtime and policy

The delivery packet records the image ids, the served document hashes, and the 28-route count. No container was changed. Trajectory #90 engineer terminal was still #7269881554, with READY #7270184535 after it. No shared runtime operation. Origin namespace list for this session was empty, so the Core and registry blobs were not re-read. No mirror. The public repo is still not in the registry.

## Not claimed

Hosted workflow results for this branch are in the pull request, not in this file until they finish. Owner pixels were not captured. This is not product delivery and not an invitation to owner UAT.

## Next safe decision

Qualify the source, or do not. A live document switch is the order in the V222 delivery packet's V223 section, and it needs a fresh explicit owner grant plus an idle Trajectory boundary. Model enablement is not part of that order.
