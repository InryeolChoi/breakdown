#!/usr/bin/env bash
# Frontend checks on the browser simulation (NEXT_PUBLIC_TRAVEL_API=mock): type check, unit tests
# and the production-build travel regression. No backend runs here; the real API is checked by
# scripts/ci-live.sh, which is the pre-release gate.
set -euo pipefail

root_dir="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root_dir"
mkdir -p build/ci-mock
export NEXT_PUBLIC_TRAVEL_API=mock
mock_url=http://127.0.0.1:13000

npm --prefix frontend run typecheck
# live*.test.mjs need the V1 Spring backend and run in scripts/ci-live.sh.
(cd frontend && node --test --test-reporter=tap $(ls tests/*.test.* | grep -v '^tests/live')) | tee build/ci-mock/node.tap

npm --prefix frontend run build
(
  cd frontend
  # Nothing should reach the backend in this build; an unused port makes any call fail loudly.
  export NODE_ENV=production PORT=13000 BACKEND_URL=http://127.0.0.1:9
  exec node server.mjs
) > build/ci-mock/frontend.log 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT
for _ in {1..90}; do
  if curl --silent --fail --max-time 2 "$mock_url/" >/dev/null; then break; fi
  kill -0 "$server_pid" 2>/dev/null || { tail -100 build/ci-mock/frontend.log >&2; exit 1; }
  sleep 1
done

COMPARE_URL="$mock_url" PLAYWRIGHT_JSON_OUTPUT_FILE="$root_dir/build/ci-mock/playwright.json" \
  npm --prefix frontend run test:e2e -- '(^|/)production-travel\.spec\.ts$' --reporter=json
python3 scripts/check-ci-results.py mock build/ci-mock/node.tap build/ci-mock/playwright.json
