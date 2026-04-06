#!/usr/bin/env bash
# ============================================================
# Pangcah AI Frontend Team — One-Click Setup
# ============================================================
# Usage: ./scripts/setup-ai-team.sh
# ============================================================
set -euo pipefail

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
BLUE='\033[0;34m'
NC='\033[0m'

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo ""
echo "========================================="
echo "  Pangcah AI Frontend Team Setup"
echo "========================================="
echo ""
echo -e "  Project: ${BLUE}${PROJECT_ROOT}${NC}"
echo ""

PASS=0
FAIL=0
SKIP=0

check() {
  local name="$1"
  local result="$2"
  local msg="${3:-}"
  case "$result" in
    pass) echo -e "  [${GREEN}PASS${NC}] $name"; PASS=$((PASS + 1)) ;;
    fail) echo -e "  [${RED}FAIL${NC}] $name — $msg"; FAIL=$((FAIL + 1)) ;;
    skip) echo -e "  [${YELLOW}SKIP${NC}] $name — $msg"; SKIP=$((SKIP + 1)) ;;
  esac
}

# ── 1. MCP Server ────────────────────────────────────────

echo "--- MCP Server ---"

if [ -f "$PROJECT_ROOT/.mcp.json" ]; then
  check ".mcp.json exists" "pass"
else
  check ".mcp.json exists" "fail" "Missing .mcp.json"
fi

if [ -f "$PROJECT_ROOT/pangcah-mcp-ts/dist/index.js" ]; then
  RESULT=$(echo '{"jsonrpc":"2.0","method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"1.0"}},"id":1}' | node "$PROJECT_ROOT/pangcah-mcp-ts/dist/index.js" 2>/dev/null | head -1)
  if echo "$RESULT" | grep -q '"protocolVersion"'; then
    check "MCP TypeScript Server" "pass"
  else
    check "MCP TypeScript Server" "fail" "Built but not responding"
  fi
else
  check "MCP TypeScript Server" "fail" "Run: cd pangcah-mcp-ts && npm install && npm run build"
fi

if [ -f "$PROJECT_ROOT/pangcah-mcp-rust/target/release/pangcah-mcp" ]; then
  check "MCP Rust Server" "pass"
else
  check "MCP Rust Server" "fail" "Run: cd pangcah-mcp-rust && cargo build --release"
fi

echo ""

# ── 2. CI/CD ─────────────────────────────────────────────

echo "--- CI/CD ---"

for f in test.yml deploy.yml security-scan.yml; do
  if [ -f "$PROJECT_ROOT/.github/workflows/$f" ]; then
    check "Workflow: $f" "pass"
  else
    check "Workflow: $f" "fail" "Missing from .github/workflows/"
  fi
done

if [ -x "$PROJECT_ROOT/scripts/pre-deploy-check.sh" ]; then
  check "Pre-deploy script" "pass"
else
  check "Pre-deploy script" "fail" "Not found or not executable"
fi

echo ""

# ── 3. Django Middleware ─────────────────────────────────

echo "--- Django Integration ---"

if [ -f "$PROJECT_ROOT/backend-django/pangcah_accounting/middleware/mcp_auth.py" ]; then
  check "MCP Auth Middleware" "pass"
else
  check "MCP Auth Middleware" "fail" "middleware/mcp_auth.py not found"
fi

if grep -q "mcp_auth.MCPAuthMiddleware" "$PROJECT_ROOT/backend-django/pangcah_accounting/settings/base.py" 2>/dev/null; then
  check "Middleware in settings" "pass"
else
  check "Middleware in settings" "fail" "Not added to MIDDLEWARE in base.py"
fi

if [ -f "$PROJECT_ROOT/backend-django/pangcah_accounting/internal_api.py" ]; then
  check "Internal API endpoints" "pass"
else
  check "Internal API endpoints" "fail" "internal_api.py not found"
fi

if [ -f "$PROJECT_ROOT/backend-django/pangcah_accounting/webhook.py" ]; then
  check "Webhook sender" "pass"
else
  check "Webhook sender" "fail" "webhook.py not found"
fi

if [ -f "$PROJECT_ROOT/backend-django/apps/expenses/migrations/0003_rls_policies.py" ]; then
  check "RLS migration" "pass"
else
  check "RLS migration" "fail" "0003_rls_policies.py not found"
fi

echo ""

# ── Summary ──────────────────────────────────────────────

TOTAL=$((PASS + FAIL + SKIP))
echo "========================================="
echo -e "  ${GREEN}PASS: $PASS${NC} / ${RED}FAIL: $FAIL${NC} / ${YELLOW}SKIP: $SKIP${NC}  (Total: $TOTAL)"
echo "========================================="

if [ "$FAIL" -eq 0 ]; then
  echo ""
  echo -e "  ${GREEN}All checks passed!${NC}"
  echo ""
  echo "  Next steps:"
  echo "    1. Set MCP_INTERNAL_SECRET in your Django .env"
  echo "    2. Run: python manage.py migrate (applies RLS policies)"
fi

echo ""
