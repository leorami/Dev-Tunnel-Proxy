#!/usr/bin/env bash
set -euo pipefail

# smart-build.sh
# PURPOSE: Dev utility for build/status/test. Root-level, proxy-aware.
# Commands: setup, up, down, restart, logs, reload, status, apply
# Test helpers: test:unit, test:thoughts, test:calliope, test:auditor, test:browser, test:all

# Project root
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE="docker compose"
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-dev-tunnel-proxy}"
PROXY_API_BASE_PATH="${PROXY_API_BASE_PATH:-/devproxy/api}"

# Color output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Load auto-scan settings from .artifacts/auto-scan-settings.json
load_auto_scan_settings() {
  local settings_file="$ROOT_DIR/.artifacts/auto-scan-settings.json"
  
  # If settings file exists, load it
  if [ -f "$settings_file" ]; then
    # Use jq if available, otherwise use grep/sed
    if command -v jq >/dev/null 2>&1; then
      export AUTO_SCAN_ENABLED=$(jq -r '.enabled // true' "$settings_file" | sed 's/true/1/;s/false/0/')
      export AUTO_SCAN_INTERVAL_SECONDS=$(jq -r '.intervalSeconds // 15' "$settings_file")
    else
      # Fallback to grep/sed parsing
      local enabled=$(grep -o '"enabled"[[:space:]]*:[[:space:]]*[a-z]*' "$settings_file" 2>/dev/null | sed 's/.*:[[:space:]]*//;s/true/1/;s/false/0/')
      local interval=$(grep -o '"intervalSeconds"[[:space:]]*:[[:space:]]*[0-9]*' "$settings_file" 2>/dev/null | sed 's/.*:[[:space:]]*//')
      export AUTO_SCAN_ENABLED="${enabled:-1}"
      export AUTO_SCAN_INTERVAL_SECONDS="${interval:-15}"
    fi
  else
    # Use defaults if file doesn't exist
    export AUTO_SCAN_ENABLED="${AUTO_SCAN_ENABLED:-1}"
    export AUTO_SCAN_INTERVAL_SECONDS="${AUTO_SCAN_INTERVAL_SECONDS:-15}"
  fi
}

get_ngrok_url() {
  # Env overrides
  if [ -n "${NGROK_STATIC_DOMAIN:-}" ]; then echo "https://${NGROK_STATIC_DOMAIN}"; return; fi
  if [ -n "${NGROK_DOMAIN:-}" ]; then echo "https://${NGROK_DOMAIN}"; return; fi
  
  # Local API (if ngrok running on host)
  for _ in 1 2 3; do
    url=$(curl -s --max-time 2 http://localhost:4040/api/tunnels 2>/dev/null | grep -o '"public_url":"https:[^"]*"' | head -n1 | sed -E 's/.*"public_url":"([^"]*)".*/\1/')
    [ -n "$url" ] && { echo "$url"; return; }
    sleep 0.5
  done
  
  # Check dev-ngrok container logs
  if docker ps --filter "name=dev-ngrok" --filter "status=running" | grep -q "dev-ngrok"; then
    url=$(docker logs dev-ngrok --tail 300 2>/dev/null | sed -n "s/.*using static domain '\([^']*\)'.*/https:\/\/\1/p" | head -n1)
    [ -n "$url" ] && { echo "$url"; return; }
    url=$(docker exec dev-ngrok curl -s --max-time 2 http://localhost:4040/api/tunnels 2>/dev/null | grep -o '"public_url":"https:[^"]*"' | head -n1 | sed -E 's/.*"public_url":"([^"]*)".*/\1/')
    [ -n "$url" ] && { echo "$url"; return; }
  fi
  
  echo ""
}

check_and_reindex_calliope() {
  # Check if documentation has changed and reindex Calliope's knowledge base if needed
  local docs_hash_file="$ROOT_DIR/.artifacts/calliope/docs-hash.txt"
  local reindex_script="$ROOT_DIR/scripts/reindex-calliope.sh"
  
  # Skip if reindex script doesn't exist
  if [ ! -f "$reindex_script" ]; then
    return 0
  fi
  
  # Calculate current hash of all documentation
  local current_hash=""
  if command -v shasum >/dev/null 2>&1; then
    # Find all markdown files and hash them
    current_hash=$(find "$ROOT_DIR/docs" "$ROOT_DIR/examples" "$ROOT_DIR" -maxdepth 1 -name "*.md" -type f 2>/dev/null | \
      sort | xargs shasum 2>/dev/null | shasum | cut -d' ' -f1)
  elif command -v sha1sum >/dev/null 2>&1; then
    current_hash=$(find "$ROOT_DIR/docs" "$ROOT_DIR/examples" "$ROOT_DIR" -maxdepth 1 -name "*.md" -type f 2>/dev/null | \
      sort | xargs sha1sum 2>/dev/null | sha1sum | cut -d' ' -f1)
  else
    # No hash utility available, skip check
    return 0
  fi
  
  # If we couldn't compute hash, skip
  if [ -z "$current_hash" ]; then
    return 0
  fi
  
  # Check if hash file exists and compare
  local needs_reindex=0
  if [ ! -f "$docs_hash_file" ]; then
    needs_reindex=1
    echo "📚 First-time documentation indexing needed"
  else
    local stored_hash
    stored_hash=$(cat "$docs_hash_file" 2>/dev/null || echo "")
    if [ "$current_hash" != "$stored_hash" ]; then
      needs_reindex=1
      echo "📚 Documentation changes detected - Calliope needs reindexing"
    fi
  fi
  
  # Reindex if needed
  if [ $needs_reindex -eq 1 ]; then
    # Check if Calliope API is running
    local api_base="${PROXY_API_BASE_PATH:-/devproxy/api}"
    if curl -s "http://localhost:3001${api_base}/ai/health" > /dev/null 2>&1; then
      echo "🧠 Updating Calliope's knowledge base..."
      if "$reindex_script" 2>&1 | grep -v "^#" | tail -5; then
        # Save new hash
        mkdir -p "$(dirname "$docs_hash_file")"
        echo "$current_hash" > "$docs_hash_file"
        echo "✅ Calliope's knowledge base updated"
      else
        echo "⚠️  Reindex failed, but continuing..."
      fi
    else
      echo "ℹ️  Calliope API not running yet - will reindex when available"
    fi
  fi
}

show_access_info() {
  echo ""
  echo "🌐 ACCESS INFORMATION======================================"
  
  # Get API base path from env or use default
  local api_base="${PROXY_API_BASE_PATH:-/devproxy/api}"
  
  echo "Local:   http://localhost:80"
  echo "API:     http://localhost:80${api_base}"
  
  local ngrok
  ngrok=$(get_ngrok_url)
  
  if [ -n "$ngrok" ]; then
    echo "Proxy:   ${ngrok}"
    echo "API:     ${ngrok}${api_base}"
    echo ""
    
    # Health checks
    local hc sc rc th
    hc=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "${ngrok}/health.json" 2>/dev/null || echo 000)
    sc=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "${ngrok}/status.json" 2>/dev/null || echo 000)
    rc=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "${ngrok}/routes.json" 2>/dev/null || echo 000)
    th=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://localhost:3001${api_base}/ai/thoughts" 2>/dev/null || echo 000)
    
    if [ "$hc" = "200" ]; then echo "Health:  ✅ OK (200)"; else echo "Health:  ❌ FAIL (${hc})"; fi
    if [ "$sc" = "200" ]; then echo "Status:  ✅ OK (200)"; else echo "Status:  ❌ FAIL (${sc})"; fi
    if [ "$rc" = "200" ]; then echo "Routes:  ✅ OK (200)"; else echo "Routes:  ❌ FAIL (${rc})"; fi
    if [ "$th" = "200" ]; then echo "Thoughts: ✅ OK (200)"; else echo "Thoughts: ❌ FAIL (${th})"; fi
    
    # Show Calliope status
    if [ "$th" = "200" ]; then
      local event_count
      event_count=$(curl -s "http://localhost:3001${PROXY_API_BASE_PATH}/ai/thoughts" 2>/dev/null | jq -r '.events | length' 2>/dev/null || echo 0)
      if [ "$event_count" -gt 0 ] 2>/dev/null; then
        echo "         (Calliope has ${event_count} thoughts in queue)"
      fi
    fi
  else
    echo "Proxy:   ❌ (Not configured or dev-ngrok not running)"
  fi
  echo "=========================================================="
  echo ""
}

ensure_network() {
  if ! docker network ls --format '{{.Name}}' | grep -qx 'devproxy'; then
    docker network create devproxy >/dev/null
    echo "✅ Created docker network: devproxy"
  fi
}

# P0 RC1: fail closed before any network/bundle/compose mutation when live drift is attested.
# Env disposable flags never authorize these entrypoints (see rc1-disposable-compose-bypass.RED.test.cjs).
rc1_premutation_guard() {
  local action="$1"
  local guard="$ROOT_DIR/scripts/rc1-drift-premutation-guard.cjs"
  if [ ! -f "$guard" ]; then
    echo "EVIDENCE_INCOMPLETE: missing rc1-drift-premutation-guard.cjs" >&2
    return 2
  fi
  if command -v node >/dev/null 2>&1; then
    ROOT_DIR="$ROOT_DIR" node "$guard" "$action"
    return $?
  fi
  echo "EVIDENCE_INCOMPLETE: node required for RC1 drift pre-mutation guard" >&2
  return 2
}

cmd_setup() {
  # If project appears already set up, exit early
  if [ -f "$ROOT_DIR/.env" ] || [ -d "$ROOT_DIR/node_modules" ] || [ -f "$ROOT_DIR/.certs/dev.crt" ]; then
    echo "⚠️  Setup markers found (.env or node_modules or .certs/dev.crt)."
    echo "Skipping setup. To start services, run: ./smart-build.sh up"
    return 0
  fi
  
  ensure_network
  echo "==> Installing workspace dependencies..."
  if command -v npm >/dev/null 2>&1; then
    (cd "$ROOT_DIR" && npm install --workspaces)
  else
    echo "❌ npm not found. Please install Node.js/npm and re-run."
    exit 1
  fi
  
  # Create TLS certs if missing
  CERT_DIR="$ROOT_DIR/.certs"
  mkdir -p "$CERT_DIR"
  if [ ! -f "$CERT_DIR/dev.crt" ] || [ ! -f "$CERT_DIR/dev.key" ]; then
    if command -v openssl >/dev/null 2>&1; then
      echo "==> Generating self-signed TLS certs in .certs..."
      openssl req -x509 -nodes -newkey rsa:2048 -days 3650 \
        -subj "/CN=localhost" \
        -keyout "$CERT_DIR/dev.key" -out "$CERT_DIR/dev.crt" >/dev/null 2>&1 || true
    else
      echo "⚠️  openssl not found; skipping cert generation."
    fi
  fi
  
  # Pre-generate bundle
  if command -v node >/dev/null 2>&1; then
    node "$ROOT_DIR/utils/hardenUpstreams.js" || true
    node "$ROOT_DIR/utils/generateAppsBundle.js" || true
  else
    docker run --rm -v "$ROOT_DIR":/app -w /app node:24-alpine node utils/hardenUpstreams.js || true
    docker run --rm -v "$ROOT_DIR":/app -w /app node:24-alpine node utils/generateAppsBundle.js || true
  fi
  
  echo "✅ Setup complete. Run: ./smart-build.sh up"
}

cmd_up() {
  rc1_premutation_guard up || exit $?
  ensure_network
  load_auto_scan_settings
  echo "==> Regenerating app bundle..."
  if command -v node >/dev/null 2>&1; then
    node "$ROOT_DIR/utils/hardenUpstreams.js" || true
    node "$ROOT_DIR/utils/generateAppsBundle.js" || true
  else
    docker run --rm -v "$ROOT_DIR":/app -w /app node:24-alpine node utils/hardenUpstreams.js || true
    docker run --rm -v "$ROOT_DIR":/app -w /app node:24-alpine node utils/generateAppsBundle.js || true
  fi
  echo "==> Starting containers (auto-scan: ${AUTO_SCAN_ENABLED}, interval: ${AUTO_SCAN_INTERVAL_SECONDS}s)..."
  (cd "$ROOT_DIR" && $COMPOSE up -d --remove-orphans)
  sleep 2
  check_and_reindex_calliope
  show_access_info
}

cmd_down() {
  # Same P0 gate as up/restart/apply — ordinary down must not stop a drifted live stack.
  rc1_premutation_guard down || exit $?
  echo "==> Stopping containers..."
  (cd "$ROOT_DIR" && $COMPOSE stop)
}

cmd_restart() {
  # Guard BEFORE stop/network/bundle — drifted live must not be torn down by ordinary restart.
  rc1_premutation_guard restart || exit $?
  echo "==> Restarting containers (without removing them)..."
  # Stop services cleanly so we preserve container IDs and logs (including dev-ngrok)
  (cd "$ROOT_DIR" && $COMPOSE stop)

  ensure_network
  load_auto_scan_settings
  if command -v node >/dev/null 2>&1; then
    node "$ROOT_DIR/utils/hardenUpstreams.js" || true
    node "$ROOT_DIR/utils/generateAppsBundle.js" || true
  else
    docker run --rm -v "$ROOT_DIR":/app -w /app node:24-alpine node utils/hardenUpstreams.js || true
    docker run --rm -v "$ROOT_DIR":/app -w /app node:24-alpine node utils/generateAppsBundle.js || true
  fi

  # Bring everything back up, and remove any containers that no longer exist in the compose file
  echo "==> Starting containers (auto-scan: ${AUTO_SCAN_ENABLED}, interval: ${AUTO_SCAN_INTERVAL_SECONDS}s)..."
  (cd "$ROOT_DIR" && $COMPOSE up -d --remove-orphans)
  sleep 2
  check_and_reindex_calliope
  show_access_info
}

cmd_logs() {
  local svc="${1:-}"
  if [ -n "$svc" ]; then
    (cd "$ROOT_DIR" && $COMPOSE logs -f "$svc")
  else
    (cd "$ROOT_DIR" && $COMPOSE logs -f)
  fi
}

cmd_reload() {
  echo "==> Hot-reloading Nginx config..."
  "$ROOT_DIR/scripts/reload.sh"
  check_and_reindex_calliope
}

cmd_status() {
  echo "==> Dev containers"
  (cd "$ROOT_DIR" && $COMPOSE ps) | cat
  echo ""
  echo "==> Networks"
  docker network ls | grep -E 'devproxy|NETWORK' || true
  show_access_info
}

cmd_apply() {
  rc1_premutation_guard apply || exit $?
  echo "==> Re-applying dev containers..."
  ensure_network
  if command -v node >/dev/null 2>&1; then
    node "$ROOT_DIR/utils/hardenUpstreams.js" || true
    node "$ROOT_DIR/utils/generateAppsBundle.js" || true
  else
    docker run --rm -v "$ROOT_DIR":/app -w /app node:24-alpine node utils/hardenUpstreams.js || true
    docker run --rm -v "$ROOT_DIR":/app -w /app node:24-alpine node utils/generateAppsBundle.js || true
  fi
  (cd "$ROOT_DIR" && $COMPOSE up -d --remove-orphans --force-recreate proxy proxy-config-api)
  (cd "$ROOT_DIR" && $COMPOSE up -d ngrok)
  sleep 2
  check_and_reindex_calliope
  show_access_info
}

cmd_install_app() {
  local name="${1:-}"
  local src="${2:-}"
  if [ -z "$name" ] || [ -z "$src" ]; then
    echo "Usage: ./smart-build.sh install-app NAME PATH/TO/snippet.conf"
    exit 1
  fi
  "$ROOT_DIR/scripts/install-app.sh" "$name" "$src"
  if command -v node >/dev/null 2>&1; then
    node "$ROOT_DIR/utils/hardenUpstreams.js" || true
  else
    docker run --rm -v "$ROOT_DIR":/app -w /app node:24-alpine node utils/hardenUpstreams.js || true
  fi
  cmd_reload
}

cmd_uninstall_app() {
  local name="${1:-}"
  if [ -z "$name" ]; then
    echo "Usage: ./smart-build.sh uninstall-app NAME"
    exit 1
  fi
  dest="$ROOT_DIR/apps/${name}.conf"
  if [ -f "$dest" ]; then
    rm -f "$dest"
    echo "✅ Removed $dest"
    cmd_reload
  else
    echo "❌ No such snippet: $dest"
  fi
}

cmd_list_apps() {
  echo "==> Installed apps:"
  ls -1 "$ROOT_DIR/apps"/*.conf 2>/dev/null | xargs -n1 basename | sed 's/.conf$//' || echo "(none)"
}

cmd_reindex() {
  echo "🧠 Manually triggering Calliope knowledge base reindex..."
  local reindex_script="$ROOT_DIR/scripts/reindex-calliope.sh"
  local api_base="${PROXY_API_BASE_PATH:-/devproxy/api}"
  
  if [ ! -f "$reindex_script" ]; then
    echo "❌ Reindex script not found: $reindex_script"
    exit 1
  fi
  
  if ! curl -s "http://localhost:3001${api_base}/ai/health" > /dev/null 2>&1; then
    echo "❌ Calliope API is not running on port 3001"
    echo "   Start it with: ./smart-build.sh up"
    exit 1
  fi
  
  "$reindex_script"
  
  # Update hash to prevent auto-reindex
  local docs_hash_file="$ROOT_DIR/.artifacts/calliope/docs-hash.txt"
  if command -v shasum >/dev/null 2>&1; then
    local current_hash
    current_hash=$(find "$ROOT_DIR/docs" "$ROOT_DIR/examples" "$ROOT_DIR" -maxdepth 1 -name "*.md" -type f 2>/dev/null | \
      sort | xargs shasum 2>/dev/null | shasum | cut -d' ' -f1)
    if [ -n "$current_hash" ]; then
      mkdir -p "$(dirname "$docs_hash_file")"
      echo "$current_hash" > "$docs_hash_file"
    fi
  fi
}

# -----------------
# Test runner helpers
# -----------------

# Test runner with progress indicator
run_test_with_progress() {
  local test_name="$1"
  local test_cmd="$2"
  local start_time end_time duration
  
  echo -e "\n${BLUE}════════════════════════════════════════════════════════════════${NC}"
  echo -e "${BLUE}▶ ${test_name}${NC}"
  echo -e "${BLUE}════════════════════════════════════════════════════════════════${NC}"
  
  start_time=$(date +%s)
  
  # Run test and capture exit code
  if strict_test_counts "$test_cmd"; then
    end_time=$(date +%s)
    duration=$((end_time - start_time))
    echo -e "\n${GREEN}✓ ${test_name} passed (${duration}s)${NC}"
    return 0
  else
    end_time=$(date +%s)
    duration=$((end_time - start_time))
    echo -e "\n${RED}✗ ${test_name} FAILED (${duration}s)${NC}"
    echo -e "${RED}════════════════════════════════════════════════════════════════${NC}"
    return 1
  fi
}

# Release tests run only in a disposable, independently verified hosted CI
# checkout. These environment checks are a misuse guard, not authorization.
require_isolated_release_ci() {
  if [[ "${GITHUB_ACTIONS:-}" != "true" || "${RUNNER_ENVIRONMENT:-}" != "github-hosted" ||
        "$(uname -s)" != "Linux" || -z "${GITHUB_WORKSPACE:-}" ||
        "$ROOT_DIR" != "$GITHUB_WORKSPACE" || -z "${RUNNER_TEMP:-}" ]]; then
    echo "RELEASE_FIXTURE_REQUIRES_ISOLATED_HOSTED_CI" >&2
    return 1
  fi
}

# Require actual Node test summaries, not exit zero alone or an absent fixture.
strict_test_counts() {
  local log rc=0
  log=$(mktemp "${TMPDIR:-/tmp}/devproxy-test.XXXXXXXX") || return 1
  if eval "$1" >"$log" 2>&1; then :; else rc=$?; fi
  cat "$log"
  if ! awk '
    ($1 == "#" || $1 == "ℹ") && $3 ~ /^[0-9]+$/ {
      if ($2=="tests") { tests+=$3; groups++ }
      if ($2=="pass") { passed+=$3; pass_groups++ }
      if ($2=="fail" || $2=="cancelled" || $2=="skipped" || $2=="todo") { bad+=$3; count[$2]++ }
    }
    END { exit !(groups>0 && tests>0 && pass_groups==groups &&
      count["fail"]==groups && count["cancelled"]==groups &&
      count["skipped"]==groups && count["todo"]==groups && passed==tests && bad==0) }
  ' "$log"; then
    echo "TEST_COUNTS_NOT_STRICT_GREEN" >&2
    rc=1
  fi
  rm -f "$log"
  return "$rc"
}

cmd_test_nginx_fixture() {
  require_isolated_release_ci || return 1
  docker image inspect nginx:1.26.3-alpine >/dev/null || return 1
  strict_test_counts "node --test '$ROOT_DIR/tests/security/v171-four-auth-prefix-nginx.test.cjs' '$ROOT_DIR/tests/security/v190-eight-api-native-nginx.test.cjs' '$ROOT_DIR/tests/security/v215-frontend-install-nginx.test.cjs' '$ROOT_DIR/tests/security/v216-frontend-install-nginx.test.cjs'"
}

cmd_test_secure_contract() {
  strict_test_counts "node --test '$ROOT_DIR/tests/security/v212-secure-release-api.test.cjs' '$ROOT_DIR/tests/security/rc2-local-calliope-api-contract.test.cjs' '$ROOT_DIR/tests/security/rc2-local-calliope-evidence.test.cjs' '$ROOT_DIR/tests/security/rc2-local-calliope-observe-explain.test.cjs' '$ROOT_DIR/tests/security/rc2-secure-http-audit.test.cjs' '$ROOT_DIR/tests/security/rc2-readonly-app-http-scan.test.cjs' '$ROOT_DIR/tests/security/rc2-app-http-scan-api-contract.test.cjs' '$ROOT_DIR/tests/security/rc2-secure-self-check.test.cjs' '$ROOT_DIR/tests/security/rc2-secure-self-check-fail-closed.test.cjs' '$ROOT_DIR/tests/security/rc2-self-check-api-contract.test.cjs' '$ROOT_DIR/tests/security/v203-supported-node-runtime.test.cjs' '$ROOT_DIR/tests/security/v214-shared-shell.test.cjs' '$ROOT_DIR/tests/security/v215-versioned-shared-assets.test.cjs' '$ROOT_DIR/tests/security/v216-response-contract.test.cjs' '$ROOT_DIR/tests/security/v216-frontend-install.test.cjs'"
}

cmd_test_thoughts() {
  echo "Current secure contract: authenticated empty thoughts stub; no live stream or heal claim."
  cmd_test_secure_contract
}

cmd_test_calliope() {
  echo "Current secure contract: local documented Ask and bounded HEAD observation; no external AI or browser-audit claim."
  cmd_test_secure_contract
}

cmd_test_auditor() {
  echo "Historical browser auditor is not a supported secure-mode release test; use test:secure-contract for current HEAD observations." >&2
  return 1
}

cmd_test_browser() {
  echo "Historical browser diagnostic is not an ordinary release command. Use the approved canonical-app visual verification contract." >&2
  return 1
}

cmd_test_mixed_content() {
  echo "Historical network diagnostic is not an ordinary release command. Use the approved canonical-app verification contract." >&2
  return 1
}

cmd_test_unit() {
  if [ "${DRY_RUN:-}" = "1" ]; then
    echo "DRY RUN: would run unit tests"
    return 0
  fi
  
  local test_result=0
  run_test_with_progress "Unit Tests (collect-docs)" \
    "node '$ROOT_DIR/test/collect-docs.test.js'" || test_result=1
  
  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Unit Tests (embeddings)" \
      "node '$ROOT_DIR/test/calliope-embeddings-integration.test.js'" || test_result=1
  fi
  
  if [ $test_result -eq 0 ] && [ -f "$ROOT_DIR/tests/docs/v177-current-capability-truth.test.cjs" ]; then
    run_test_with_progress "V177 Calliope capability docs truth" \
      "node --test '$ROOT_DIR/tests/docs/v177-current-capability-truth.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Production Nginx four-prefix auth parity" \
      "node --test '$ROOT_DIR/tests/security/v179-production-auth-prefix-parity.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Management perimeter security (source-only, safe)" \
      "node --test '$ROOT_DIR/tests/security/management-perimeter.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Admin password/session security (test-owned temporary files)" \
      "node --test '$ROOT_DIR/tests/security/admin-session-foundation.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Trusted-origin CSRF boundary (pure)" \
      "node --test '$ROOT_DIR/tests/security/trusted-origin-csrf.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Trusted-origin Compose forwarding (source-only)" \
      "node --test '$ROOT_DIR/tests/security/trusted-origin-compose-gate.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Public health report confidentiality (source-only)" \
      "node --test '$ROOT_DIR/tests/security/public-health-privacy.test.mjs'" || test_result=1
  fi


  if [ $test_result -eq 0 ]; then
    run_test_with_progress "macOS bridge authorization (mock-only, no Messages)" \
      "node --test '$ROOT_DIR/tests/security/notification-bridge-authorization.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Same-origin login destination" \
      "node --test '$ROOT_DIR/tests/security/login-redirect-same-origin.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Integrated security release source invariants" \
      "node --test '$ROOT_DIR/tests/security/security-release-integration.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Production Compose and mode-switch packaging gate (source-only)" \
      "node --test '$ROOT_DIR/tests/security/production-packaging-gate.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Fail-closed owner release decision (pure, no live reads)" \
      "node --test '$ROOT_DIR/tests/security/release-decision-readonly.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Private rollback image export (fake Docker, test-only HOME)" \
      "node --test '$ROOT_DIR/tests/security/private-rollback-export.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Private config backup and isolated file restore (test-owned only)" \
      "node --test '$ROOT_DIR/tests/security/private-config-snapshot.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Safe nginx reload (fake node/docker, test-owned files only)" \
      "node --test '$ROOT_DIR/tests/security/nginx-safe-reload.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Read-only nginx startup fail-closed (fake nginx only)" \
      "node --test '$ROOT_DIR/tests/security/nginx-readonly-startup.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Route precedence mtime restore (isolated extract only)" \
      "node --test '$ROOT_DIR/tests/security/restore-route-precedence.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Recovery image tag binding (pure, no Docker)" \
      "node --test '$ROOT_DIR/tests/security/recovery-image-tag-binding.test.mjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC1 release drift policy (fixtures only)" \
      "node --test '$ROOT_DIR/tests/security/rc1-release-drift-policy.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC1 drift pre-mutation guard (fixtures only)" \
      "node --test '$ROOT_DIR/tests/security/rc1-release-drift-guard.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC1 empty read-only source mountpoint (test-owned temp directories only)" \
      "node --test '$ROOT_DIR/tests/security/rc1-empty-dotenv-target.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC1 private nested mountpoint completeness (fixtures only)" \
      "node --test '$ROOT_DIR/tests/security/rc1-nested-mount-targets.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC1 API-only RO postcutover evidence contract (synthetic fixtures only)" \
      "node --test '$ROOT_DIR/tests/security/rc1-api-only-postcheck.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC1 disposable Compose bypass denial (fixtures only)" \
      "node --test '$ROOT_DIR/tests/security/rc1-disposable-compose-bypass.RED.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "P0 restoration evidence contract (fixtures only)" \
      "node --test '$ROOT_DIR/tests/security/p0-restoration-evidence.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC1 security-safe rollback provenance (fixtures only)" \
      "node --test '$ROOT_DIR/tests/security/rc1-secure-rollback-contract.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC1 cutover preflight/parity/mount (fixtures only)" \
      "node --test '$ROOT_DIR/tests/security/rc1-cutover-preflight.test.mjs' '$ROOT_DIR/tests/security/rc1-config-parity.test.cjs' '$ROOT_DIR/tests/security/rc1-mount-continuity.test.cjs'" || test_result=1
  fi

  # RC2 owner-browser, public-health and cold-start regressions are source-only
  # and DO NOT issue live HTTP, Docker, ngrok or Messages operations.
  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC2 postcutover browser/privacy/restart source contracts (fixtures only)" \
      "node --test '$ROOT_DIR/tests/security/rc2-private-owner-browser-origin-parity.test.cjs' '$ROOT_DIR/tests/security/rc2-public-calliope-health-privacy.test.cjs' '$ROOT_DIR/tests/security/rc2-public-health-route-privacy-integration.test.cjs' '$ROOT_DIR/tests/security/rc2-cold-start-availability-contract.test.cjs' '$ROOT_DIR/tests/security/rc2-isolated-nonroot-restore-candidate.test.cjs' '$ROOT_DIR/tests/security/rc2-production-compose-candidate.test.cjs' '$ROOT_DIR/tests/security/rc2-v83-production-compose-candidate.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC2 supervised-only Mac worker authorization (test-owned private fixtures)" \
      "node --test '$ROOT_DIR/tests/security/rc2-supervisor-only-direct-cli-guard.test.cjs' '$ROOT_DIR/tests/security/rc2-supervised-mac-host-worker.test.cjs' '$ROOT_DIR/tests/security/rc2-private-host-worker-pin.test.cjs' '$ROOT_DIR/tests/security/rc2-exclusive-host-worker-service.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC2 pending host worker deterministic refusal and crash quarantine (test-owned only)" \
      "node --test '$ROOT_DIR/tests/security/rc2-pending-host-worker.test.cjs' '$ROOT_DIR/tests/security/rc2-pending-terminal-refusal.test.cjs' '$ROOT_DIR/tests/security/rc2-worker-only-recovery-preflight.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC2 per-user launchd worker candidate (source-only, no installation)" \
      "node --test '$ROOT_DIR/tests/security/rc2-macos-worker-launchagent-candidate.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "P2 configured app backend DNS startup hypothesis (source-only, no owner data)" \
      "node --test '$ROOT_DIR/tests/security/rc2-nginx-startup-dns-exposure.test.cjs' '$ROOT_DIR/tests/security/rc2-generated-offline-app-bundle.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC2 worker stage drift and LaunchAgent provenance (read-only fixtures)" \
      "node --test '$ROOT_DIR/tests/security/rc2-reviewed-worker-source-stage.test.cjs' '$ROOT_DIR/tests/security/rc2-worker-launchagent-path-provenance.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC2 worker release closure provenance (source-only offline fixtures)" \
      "node --test '$ROOT_DIR/tests/security/rc2-worker-release-closure.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC2 V120 signed refusal cutover integration (test-owned fixtures)" \
      "node --test '$ROOT_DIR/tests/security/rc2-v120-signed-refusal-cutover-integration.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Notification bridge read-only policy probe (loopback status GETs only)" \
      "node --test '$ROOT_DIR/tests/security/notification-bridge-readonly-policy-probe.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Notification bridge containment policy (pure identity gates)" \
      "node --test '$ROOT_DIR/tests/security/notification-bridge-containment-policy.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Notification launcher explicit runtime pin (synthetic engine only)" \
      "node --test '$ROOT_DIR/tests/security/v209-notification-pinned-runtime.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Paired status page script trust and safe HTML sinks" \
      "node --test '$ROOT_DIR/tests/security/notification-bridge-status-thirdparty-script-trust.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "V210 historical status report trust (source only)" \
      "node --test '$ROOT_DIR/tests/security/v210-status-report-trust.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Calliope status chat single-flight and honest observation" \
      "node --test '$ROOT_DIR/tests/security/calliope-status-chat-singleflight.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Calliope async history, honest cancel, distinct-route observation regressions" \
      "node --test '$ROOT_DIR/tests/security/calliope-async-history-and-cancel-consistency.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Shared Health/Reports Calliope single-flight and honest self-check" \
      "node --test '$ROOT_DIR/tests/security/calliope-crosspage-singleflight.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "V151 preserved Calliope composer/layout with security invariants" \
      "node --test '$ROOT_DIR/tests/security/v151-calliope-preserve-integrate.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "V153 grounded Calliope repair follow-up after route HEAD observation" \
      "node --test '$ROOT_DIR/tests/security/v153-calliope-grounded-followup.test.cjs'" || test_result=1
  fi

  if [ -f "$ROOT_DIR/tests/security/v160-status-calliope-experience.test.cjs" ]; then
    run_test_with_progress "V160 Status/Calliope one-send truthful hierarchy UX" \
      "node --test '$ROOT_DIR/tests/security/v160-status-calliope-experience.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "Create-route explicit install intent (#154, source/unit only)" \
      "node --test '$ROOT_DIR/tests/security/v154-create-route-install-intent.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "V162 secure Dashboard truthful Check Route (no blocked Heal/Reindex)" \
      "node --test '$ROOT_DIR/tests/security/v162-secure-dashboard-truthful-actions.test.cjs' '$ROOT_DIR/tests/security/pierloom-route-review.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "V212 safe release runner contract" \
      "node --test '$ROOT_DIR/tests/security/v212-secure-release-runner.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "V138 Reports async catalog and filesystem IO quarantine" \
      "node --test '$ROOT_DIR/tests/security/reports-list-contract.test.cjs'" || test_result=1
      "node --test '$ROOT_DIR/tests/security/pierloom-reports-evidence.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC2 approved API-only postcheck and static nginx DNS rollback (source-only)" \
      "node --test '$ROOT_DIR/tests/security/rc2-approved-api-only-postcheck.test.cjs'" || test_result=1
  fi

  if [ $test_result -eq 0 ]; then
    run_test_with_progress "RC2 live durable mount source protections (source-only, no Mac actions)" \
      "node --test '$ROOT_DIR/tests/security/rc2-live-durable-mount-paths.test.cjs'" || test_result=1
  fi

  return $test_result
}

cmd_test_all() {
  local start_time end_time total_duration
  local failed=0
  
  echo -e "\n${YELLOW}╔════════════════════════════════════════════════════════════════╗${NC}"
  echo -e "${YELLOW}║                  RUNNING FULL TEST SUITE                       ║${NC}"
  echo -e "${YELLOW}╚════════════════════════════════════════════════════════════════╝${NC}\n"
  
  if [ "${DRY_RUN:-}" = "1" ]; then
    echo "DRY RUN: full release tests were not executed" >&2
    return 1
  fi
  
  require_isolated_release_ci || return 1
  start_time=$(date +%s)

  # All current-contract lanes are mandatory; a failed lane cannot be green.
  cmd_test_unit || failed=1
  cmd_test_nginx_fixture || failed=1
  cmd_test_secure_contract || failed=1
  
  end_time=$(date +%s)
  total_duration=$((end_time - start_time))
  
  if [ $failed -eq 0 ]; then
    echo -e "\n${GREEN}╔════════════════════════════════════════════════════════════════╗${NC}"
    echo -e "${GREEN}║              ✓ ALL TESTS PASSED (${total_duration}s)                    ║${NC}"
    echo -e "${GREEN}╚════════════════════════════════════════════════════════════════╝${NC}\n"
    return 0
  else
    echo -e "\n${RED}╔════════════════════════════════════════════════════════════════╗${NC}"
    echo -e "${RED}║              ✗ TESTS FAILED (${total_duration}s)                       ║${NC}"
    echo -e "${RED}╚════════════════════════════════════════════════════════════════╝${NC}\n"
    return 1
  fi
}

usage() {
  cat <<'USAGE'
smart-build.sh - Dev utility for dev-tunnel-proxy

Commands:
  setup           Install deps, prepare certs, pre-generate bundle
  up              Start proxy + ngrok (detached)
  down            Stop and remove containers
  restart         Down then up (recreates containers)
  logs [service]  Tail logs (default: all). service=proxy|ngrok|config-api
  reload          Hot reload Nginx config
  status          Show container status, access URLs, and health checks
  apply           Re-apply containers (force recreate)
  
  install-app NAME PATH/TO/snippet.conf    Install app config
  uninstall-app NAME                       Remove app config
  list-apps                                List installed apps
  
  reindex         Manually reindex Calliope's knowledge base
                  (Auto-reindexing happens on up/restart/reload/apply
                   when documentation changes are detected)
  
  # Tests
  test:unit            Run source/unit tests in an isolated checkout (no nginx container)
  test:thoughts        Test current secure thoughts/Ask contract (not a live stream)
  test:calliope        Test current secure local Ask and observation contract
  test:auditor         Historical browser auditor; unavailable in secure release
  test:browser         Historical diagnostic; use approved visual verification
  test:mixed-content   Historical diagnostic; use approved visual verification
  test:secure-contract Test actual secure handler and current observation contracts
  test:all             Full current secure-mode candidate (hosted CI only)

Examples:
  ./smart-build.sh setup          # First-time setup
  ./smart-build.sh up             # Start everything (auto-reindexes if docs changed)
  ./smart-build.sh status         # Check status and health
  ./smart-build.sh reindex        # Force reindex Calliope's knowledge
  ./smart-build.sh test:all       # Run all tests
  ./smart-build.sh logs proxy     # Watch proxy logs
  ./smart-build.sh reload         # Reload nginx after config change
USAGE
}

main() {
  local cmd="${1:-status}"
  shift || true
  
  case "$cmd" in
    setup) cmd_setup;;
    up) cmd_up;;
    down) cmd_down;;
    restart) cmd_restart;;
    logs) cmd_logs "$@";;
    reload) cmd_reload;;
    status) cmd_status;;
    apply) cmd_apply;;
    install-app) cmd_install_app "$@";;
    uninstall-app) cmd_uninstall_app "$@";;
    list-apps) cmd_list_apps;;
    reindex) cmd_reindex;;
    
    # Tests
    test:unit) cmd_test_unit;;
    test:thoughts) cmd_test_thoughts;;
    test:calliope) cmd_test_calliope;;
    test:auditor) cmd_test_auditor;;
    test:browser) cmd_test_browser;;
    test:mixed-content) cmd_test_mixed_content;;
    test:secure-contract) cmd_test_secure_contract;;
    test:all) cmd_test_all;;
    
    ""|"help"|"-h"|"--help") usage;;
    *) echo "❌ Unknown command: $cmd"; usage; exit 1;;
  esac
}

main "$@"
