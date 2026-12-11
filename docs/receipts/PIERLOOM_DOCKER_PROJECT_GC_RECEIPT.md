# Docker project GC receipt

**Lifecycle:** RETURNED. No resources removed.

## Source

Adopted unchanged from `leorami/project-template` `cto/origin-project-docker-gc-20261211@83c8f5d33e9ea4e014202640bb528f9e811e47e2`.

- `scripts/docker-project-gc.py` SHA-256 `5ac4ef4f43ecbb732a3be4407526ecc8a299c28002956cad4b22eb3f7153f3d1`
- `scripts/test_docker_project_gc.py` SHA-256 `37f7cceaff77376a17a36c6d7139639717c90f9c0b05ecbfe2f77d630bdcb9c2`

## Scope

Compose project `dev-tunnel-proxy` from `/Users/leorami/Development/dev-tunnel-proxy` (`docker-compose.yml` + `docker-compose.override.yml`). The running proxy container is labeled `rc1cutoverdisp` and was previewed separately. Other Compose projects were not in scope.

## Tests

`python3 scripts/test_docker_project_gc.py -v` — 6 tests, OK.

## Preview

`dev-tunnel-proxy`: 0 image candidates, 0 volume candidates. Declared volume `dev-tunnel-proxy_nginx_cache` protected.

`rc1cutoverdisp`: 0 candidates. Running image `sha256:9b2ae98f11d8fee29d1f62e7eb08b0a3f2a43cae081b081fb48740154636f0b1` protected.

No `--apply`. No `docker system prune`. No forced deletion.

## Preservation and health

Containers `dev-proxy`, `dev-proxy-config-api`, and `dev-ngrok` stayed up. `http://127.0.0.1:8080/health.json` returned 200 `{"status":"ok"}` before and after the preview.

Image sizes unchanged: proxy 76210821 bytes, config API 238371403 bytes, ngrok 324970143 bytes. `docker system df` did not return within 20 seconds, so daemon-wide reclaim is not claimed. Reclaimed storage: **0**.
