#!/usr/bin/env bash
# Pangcah Accounting — Pre-Deploy Check Script
# Usage: ./scripts/pre-deploy-check.sh [staging|production]
set -euo pipefail

ENV="${1:-staging}"
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo "========================================="
echo "  Pangcah Pre-Deploy Check ($ENV)"
echo "========================================="

CHECKS_PASSED=0
CHECKS_TOTAL=0

check() {
  local name="$1"
  local cmd="$2"
  CHECKS_TOTAL=$((CHECKS_TOTAL + 1))
  echo -n "  [$CHECKS_TOTAL] $name ... "
  if eval "$cmd" > /dev/null 2>&1; then
    echo -e "${GREEN}PASS${NC}"
    CHECKS_PASSED=$((CHECKS_PASSED + 1))
  else
    echo -e "${RED}FAIL${NC}"
  fi
}

echo ""
echo "--- Test Suite ---"
check "Django tests" "cd backend-django && python manage.py test --verbosity=0"
check "Frontend build" "cd frontend && npm run build"

echo ""
echo "--- Security ---"
check "No high-severity CVEs" "cd frontend && npm audit --audit-level=high"
check "Secrets not in codebase" "! grep -r 'DJANGO_SECRET\|API_KEY=' --include='*.py' --include='*.ts' backend-django/ frontend/src/"

echo ""
echo "========================================="
if [ "$CHECKS_PASSED" -eq "$CHECKS_TOTAL" ]; then
  echo -e "  Result: ${GREEN}ALL $CHECKS_TOTAL CHECKS PASSED${NC}"
  echo "  Ready to deploy to $ENV"
  exit 0
else
  echo -e "  Result: ${RED}$CHECKS_PASSED / $CHECKS_TOTAL PASSED${NC}"
  echo -e "  ${YELLOW}Deploy blocked — fix failing checks first${NC}"
  exit 1
fi
