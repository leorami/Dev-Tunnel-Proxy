# V228 engineer completion

Source and one non-running private package. The live V227 API was not replaced. No model flag change. No Signal activation. No protected merge. This is not owner acceptance and not a visual approval.

## Authority

- STARTED: https://github.com/leorami/Dev-Tunnel-Proxy/issues/271#issuecomment-7292632031
- Handoff: `origin/cto/devproxy-v228-calliope-truth-20261130@72a8dd3169164df378b8d060d9b2c5d318e0fe97`
- Handoff blob: `11ce9412b475402a5dd38b4316f7c4209a760ab4`
- Prior return: `engineer/devproxy-v227-corrected-release-20261130@df64715da929affb4b11d3de80d5612fca1f0891`
- Tested source before this receipt: `b060e5a9057c06e890683ee93837675b76bf5b6e`
- RED commit: `ffc837015b56bd0d4ac20de5aa5cf98ff93ff2f9`

## What changed

Unknown operational questions no longer fall through to historical documentation. A how-to that names a real route stays a documentation question. `online` and `offline` are treated as status words. A mixed question that hits one known route and one unknown hyphenated name reports both the reading and the gap. Each current paragraph in the eight allowlisted documents is at most 330 characters, so the model excerpt is the whole paragraph. Historical repair prose stays outside the markers and out of model evidence.

## Tested source versus served V227

- Candidate `utils/proxyConfigAPI.js` SHA-256 `31ae0b2353294cf6543ad32d6dbb7d47fb9ecf783df579b450f00d4edbf121e3`
- Loaded in the running API SHA-256 `b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4` (157034 bytes)
- These are different files. The package does not claim to be what is served.

## Private package

Directory mode 0700, not a git checkout, not started.

- V224 manifest digest `a88c300f82e152f3325066fbef324d081e14685030a9e1fa9c67b5c5f0e5d9d7`
- V228 adoption digest `a035f180a2e8c911a53d0805d4bdf992bb5b3e71c1520b9e25b3340f0537f9ca`
- Eight reviewed docs are in the package. Frontend assets are the existing hashed files, not a new bundle.
- `assessNestedBindTargets` on the live mount graph returned `NESTED_BIND_TARGETS_READY`, 7 nested targets, no secret bytes, `productionChangeAuthorized` false.

Adoption, only after a later grant and an idle shared runtime. Do not use this package as that grant.

1. Refuse if the running API is not `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, the image is not `sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c`, or the address is not `172.18.0.6`.
2. Keep proxy `3506d7fe0b819a2603e069b09cd8fe5483c9e514959f7c267e177dfe30942192` unreloaded.
3. CORRECTED by V229: the immediate rollback is the pre-transaction running API `5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0`, retained by that exact id when it is stopped. The already stopped container `5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d` is historical retention only. The earlier sentence that named that stopped id as the inverse is wrong and must not be followed.

## Runtime baseline, read-only

- API running, read-only root, user `504:20`, `no-new-privileges`. Preimage container exited. Proxy still up since 2026-11-25.
- `http://127.0.0.1:8080/health.json` 200. `/` 200. `/status` 302 to login. `POST /devproxy/api/ai/ask` with `Origin: https://evil.example` 403.
- No report refresh, no browser resize, no origin list change.

## Tests

Hosted on the frozen pin, checkout merge `f3a3543c361a3a5cb099861c9faa69d72a1c85a5`, zero file delta versus `72a8dd3`:

- V221 `46497643265`: Node 22 and Node 24, 128/128 each
- V216 `46497643343`: pure-node 431, 427, 351, 382 per Node line; browser 61/61; nginx 10/10; libsignal fixture 11/11
- V212 `46497643233` success
- supported Node `46497643239` success
- Signal `46497643305`: 78/78

Local on `b060e5a`, Node 22.19.0 and Node 24.22.3. Nginx was not started.

- V221 file set: 133/133 on each Node line. The five new tests are the difference from the pin's 128.
- Signal file set: 78/78 on each Node line.
- V216 pure-node, Node 22: shard 0 431/431, shard 1 425 pass and 2 fail, shard 2 348 pass and 3 skip, shard 3 382/382.
- V216 pure-node, Node 24: shard 0 430 pass and 1 fail, shard 1 425 pass and 2 fail, shard 2 348 pass and 3 skip, shard 3 382/382.
- The shard 2 skips are the three native-nginx cases. The hosted nginx lane is the equivalent, and it was not repeated on this Mac.
- `rc1-v8-route-transaction-spool-integration` returns 503 locally on the V227 tree as well. It is not a V228 regression. Hosted pure-node on the pin passed the same file.
- `rc1-v10-loaded-config-identity-nonlive` failed once inside the Node 24 lane and passed 10/10 alone on both this tree and the V227 tree.
- `rc2-worker-release-closure` is unchanged from the pin. Node 24 passes 14/14 alone. Node 22 fails one V207 snapshot-count assertion on this Mac (`3 !== 2`) and passes 14/14 on the V227 tree. Hosted Ubuntu Node 22 on the pin passed the file. The test was not weakened.
- Blocked-capability record: 40 files, not executed, not counted as passes.
- `smart-build.sh test:all` and the nginx lane were not run here. Both can start nginx. Hosted V212 and V216 on the pin remain the full-lane evidence for that part.

## Visual

`BLOCKED_VISIBLE_PIXEL_TRANSPORT`. Origin `list_namespaces` returned no namespaces. No other approved byte transport was available. The V227 PNGs were not copied or uploaded. Published hashes only: desktop `6c89b55ef1c6a1edac0da21a39f156d75b75c6e2ca4e943b11a3507ea8584967`, mobile `1039548f1360e3bb23e41560e6c629ad926492e22535f958b8f2fb73419845a5`. No synthetic substitute.

## Specialists

One read-only explore pass audited the eight current blocks on the pin before the excerpt edit. It is [corpus audit](e6cba4f5-8561-4c8f-b0b1-616d4d1e6284). Truncation of the consent sentence and the "does not apply a fix" sentence was fixed by shortening the paragraphs. Its compose finding does not describe the installed API: that process is uid 504, read-only, with `no-new-privileges`. The current blocks were left matching that installed shape. No second writer.

## Not done

No cutover, reload, merge, or new ingress. Trajectory `human-trajectory-ops` #90 was STARTED at #7292209537, so this assignment did not touch that runtime. Origin main remains `c7fd045116783cd26d70c55583f0349b9896d0c2`; Core blob `fda5e7311b8e0cc692827ad0918fb8fdec1f0250`. Registry still omits this repo. No adoption claim.
