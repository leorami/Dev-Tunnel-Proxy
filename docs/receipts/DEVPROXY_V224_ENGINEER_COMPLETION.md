# V224 engineer completion

Qualified source and a private non-running package. No merge, no container change, no nginx reload, no model flag, and no owner UAT.

## Authority

- STARTED: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7271801206
- Handoff: `origin/cto/devproxy-v224-coherent-delivery-20261130@a516e9069911d09882ba57f9d8ec00f62a3c95d5`
- Handoff blob: `427b801201fe5b9b5b911623d01ebe8fd6a09377`
- Owner grant read before STARTED and again before the cutover decision: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7271445707
- Protected `main` at start: `590bcf2a980b434f533ddacac43a24a777a933e7`
- Engineer branch: `engineer/devproxy-v224-coherent-delivery-20261130`
- Draft PR: https://github.com/leorami/Dev-Tunnel-Proxy/pull/304
- The PR targets the frozen CTO branch. That branch was not updated.

## Who did the work

One primary, this Cursor session. No specialist was started. The Status cards and Calliope answers use one projection, `utils/status-application-projection.cjs`, and the v224 bundle embeds those bytes. A second writer would have been a second heuristic.

## Product commits

- RED: `af9927888b32530212b7393665879c730b6a644e`
- Fix: `423e85325574094d81d14e2a46d9d038284f4018`
- Qualified tip, including the browser assertion correction: `cd5b8c282eb7997a8728a239472a12054c7699c5`

This receipt is documentation on top of that tip. It is not a second qualification.

## What the source does

- A local HTTP success plus a tunnel transport failure is `mixed`, with each target named. It is not `ok-reported` and it is not a claim that the application is down. A transport failure with no HTTP reading stays `attention: unknown` for the existing assertion and is `disposition: transport`, distinct from `unmeasured`. The error string is not copied. Diagnose remains on mixed, failing, warning, unknown, and transport cards.
- Routes past the 512-card grouping window stay in `ungrouped` with placement `not-grouped`. `findRoute` reads the full metadata inventory. The Status section says they are not absent. Calliope's partial overview says the same.
- `openPathFor` accepts a single-slash route and rejects a network path, a backslash, a scheme, a control character, and `..`. The Open anchor is omitted when that check fails. Valid application routes still open. No live probe was added.
- New files: `status/common.v224-6162b8b4977b.css` (`6162b8b4977b06011816de5ab279997b5d9ef9939dbb1ecc985403c83b3ec799`) and `status/common.v224-cbf04e5980fd.js` (`cbf04e5980fd304c4874d57a16e15b5c4394f0a0af2ee7076dda5d460785c419`). The v215, v222, v223, and unversioned bundles were not edited.

## Hosted evidence on `cd5b8c282eb7997a8728a239472a12054c7699c5`

- V221: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46375966027 success, Node 22 and Node 24.
- V216: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46375965940 success, including nginx-fixture, browser, and pure-node shards on Node 22 and Node 24. The log scan found no failed, cancelled, or skipped count above zero.
- V212: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46375966215 success.
- Supported Node: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46375965998 success.
- V198 did not run. This diff does not touch its path filter. Prior success on ancestor `a22052611444169b15ca5be20456415c5d177f57`: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46363022381
- Official latest libsignal did not run. This diff does not touch its path filter. Prior success on ancestor `00b613b97bfe0e01827e4d8bf9cfff68ee64a4b4`: https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46097019203

The first browser push failed the unsafe-route assertion on purpose of the test, run https://github.com/leorami/Dev-Tunnel-Proxy/actions/runs/46375621677. The route was listed and had no Open link. The test had also demanded Diagnose on a 200/200 card. That demand was removed. The later browser job on this tip succeeded.

Browser frames from that lane are `SOURCE_RECONSTRUCTED_PREVIEW`. They are not in this branch. Owner pixels were not captured: `BLOCKED_VISIBLE_PIXEL_TRANSPORT`.

## Private package

Directory stamp `v224-release-20261130T074055Z` in the existing durable support directory, mode 0700. Not on GitHub.

- Manifest digest: `e0fe978141ec43288c80ce089b2714239ca07f223ffb4ee9b2f28ac8b829d494`
- Source commit inside the manifest: `cd5b8c282eb7997a8728a239472a12054c7699c5`
- Closure: 47 files, including the route grounder and the projection. Five static files. Installer remains `scripts/v216-frontend-install.cjs`, which still refuses a git checkout.
- Served document preimage, copied read-only, SHA-256: `status.html` `8ead4bbf3437c6364517a3f9834b732b7776fe7f60069c2eaa4a926255b43d35`, `health.html` `11380567f1dba63faf2ce52262a6edbc0f31ea829401c5cd62dfe150bf4834ac`, `reports.html` `ee545a532e43c26bf502656d74d477aa04ac9540f7e552e24f3896ffec8b399f`. These match the v215 rollback baseline.
- Loaded API: one `docker exec` read of `utils/proxyConfigAPI.js` matched the host bind. SHA-256 `81782180cf7821e25f14378837c0a3f88c1234cf2a722ad194e341749c5fbdf3`. Of the 47 closure paths, 4 are absent from the loaded tree, including the grounder and the projection, and 9 present files differ. Those loaded bytes were copied into the private preimage. Permissions were not changed.
- Report path was readable as uid 504, gid 20. Size 34313, mode 644. The body was not recorded.
- Selected nginx config SHA-256 `41fca1f8ec25bacfb202bbd4073835bef60499992485ba9227afce02f04f86b1`. Both API upstreams name `dev-proxy-config-api`. No `resolver` directive. Historical root Compose was not run.

## Activation

Not performed.

The grant covers this manifest, and Trajectory #90 is no longer in the earlier STARTED. Engineer-I RETURNED / STOPPED https://github.com/leorami/human-trajectory-ops/issues/90#issuecomment-7271831652. The later comment https://github.com/leorami/human-trajectory-ops/issues/90#issuecomment-7271957225 is an owner quality directive. It says no deployment. It is not a new STARTED.

The cutover is still not safe to run. Nginx resolves `dev-proxy-config-api` at startup and does not use a resolver, so replacing only the API can leave the proxy on the previous address. The grant allows the existing proxy to be recreated only when that is necessary, but the running containers have no Compose project labels. There is no recorded managed command that recreates both with the same identity, ports, network, and config, and the address inverse was not proven. A live restart to discover it is forbidden. Both containers were still the Nov 25 processes at the end of this assignment: proxy image `sha256:9b2ae98f11d8fee29d1f62e7eb08b0a3f2a43cae081b081fb48740154636f0b1`, API image `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`.

## One remaining gate

Do not activate until a managed operation can replace the existing API and the existing proxy in one transaction, using the staged preimages and this manifest digest, after the no-deployment directive is lifted for that exact operation. Do not invent a launcher, pin an address, or start a second runtime.

## Origin

Published `project-template` `main` was `c7fd045116783cd26d70c55583f0349b9896d0c2` at this boundary. The private registry was not re-read. No mirror was created. The registration gap stands.
