#!/usr/bin/env bash
# Required pre-release check against the real backend: a fresh PostgreSQL database migrated by
# Flyway, Spring Boot, and frontends built with NEXT_PUBLIC_TRAVEL_API=http. The mock-only
# frontend checks live in scripts/ci-frontend-mock.sh.
set -euo pipefail

root_dir="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root_dir"
mkdir -p build/ci

: "${PGPORT:=5432}"
# A *_it name: live-v2.spec.ts only edits the catalog of an integration database.
: "${CI_DB:=breakground_ci_it}"
if [[ ! "$CI_DB" =~ ^[a-z][a-z0-9_]*_it$ ]]; then
  printf 'CI_DB must be a PostgreSQL identifier ending in _it\n' >&2
  exit 2
fi
export PGHOST=127.0.0.1 PGPORT PGUSER=breakground PGPASSWORD=breakground
export SPRING_DATASOURCE_URL="jdbc:postgresql://127.0.0.1:$PGPORT/$CI_DB"
export SPRING_DATASOURCE_USERNAME="$PGUSER" SPRING_DATASOURCE_PASSWORD="$PGPASSWORD"
export SERVER_ADDRESS=127.0.0.1 SERVER_PORT=18080
export RATE_LIMIT_MESSAGE_CAPACITY=100000
export RATE_LIMIT_SESSION_ISSUE_CAPACITY=100000
export RATE_LIMIT_REPORT_CAPACITY=100000
production_url=http://127.0.0.1:13000
development_url=http://127.0.0.1:13101

# PostgreSQL only allows CREATE DATABASE outside a transaction. Requiring a fresh
# name also prevents the fixture from replacing room settings in an existing DB.
psql -X -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE $CI_DB"
./gradlew --no-daemon bootJar
# Test-only backend settings: the development login (refused on an HTTPS public URL), a 1/2
# cancellation chance so live-v2 rolls reach both outcomes quickly, and limits that a single
# browser suite cannot hit.
java -jar build/libs/breakground-0.0.1-SNAPSHOT.jar \
  --breakdoze.auth.dev-login-enabled=true \
  --breakdoze.travel.cancellation-one-in=2 \
  --breakdoze.travel.roll-limit.capacity=100000 \
  --breakdoze.travel.guest-roll-ip-limit.capacity=100000 \
  --breakdoze.bubble.post-limit.capacity=100000 \
  --breakdoze.bubble.report-limit.capacity=100000 \
  --breakdoze.bubble.guest-report-ip-limit.capacity=100000 \
  > build/ci/spring-live.log 2>&1 &
java_pid=$!
pids=("$java_pid")
cleanup() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
}
trap cleanup EXIT

wait_http() {
  for _ in {1..180}; do
    if curl --silent --fail --max-time 2 "$1" >/dev/null; then return 0; fi
    kill -0 "$2" 2>/dev/null || break
    sleep 1
  done
  printf 'Service unavailable: %s\n' "$1" >&2
  tail -100 build/ci/*-live.log >&2
  return 1
}

wait_http http://127.0.0.1:18080/rooms "$java_pid"
psql -X -v ON_ERROR_STOP=1 -d "$CI_DB" <<'SQL'
UPDATE room
SET weekday_open = TRUE,
    weekend_open = TRUE,
    open_at = ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul') - interval '10 minutes')::time,
    close_at = ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul') + interval '45 minutes')::time;
SQL

# Production build on the real API, as the release image builds it (explicit rather than the default).
NEXT_PUBLIC_TRAVEL_API=http npm --prefix frontend run build
(
  cd frontend
  export NODE_ENV=production PORT=13000 BACKEND_URL=http://127.0.0.1:18080
  exec node server.mjs
) > build/ci/frontend-live.log 2>&1 &
production_pid=$!
pids+=("$production_pid")
wait_http "$production_url/api/rooms" "$production_pid"
wait_http "$production_url/api/auth/me" "$production_pid"

(cd frontend && RUN_LIVE_TESTS=1 RUN_LIVE_DEPTH_TESTS=1 COMPARE_URL="$production_url" node --test --test-reporter=tap tests/*.test.*) | tee build/ci/node.tap

# V1 chat and mail-plane entry points on the production build.
COMPARE_URL="$production_url" PLAYWRIGHT_JSON_OUTPUT_FILE="$root_dir/build/ci/playwright-v1.json" \
  npm --prefix frontend run test:e2e -- '(^|/)(beta|mail-plane-round)\.spec\.ts$' --reporter=json
# V2 travel against the real API: guest and failure scenarios on the production build.
COMPARE_URL="$production_url" LIVE_V2=production LIVE_V2_DB="$CI_DB" LIVE_V2_PG_CONTAINER='' \
  PLAYWRIGHT_JSON_OUTPUT_FILE="$root_dir/build/ci/playwright-live-production.json" \
  npm --prefix frontend run test:e2e -- live-v2.spec.ts --grep 'production build' --reporter=json

# Member scenarios need the development login, which only a development bundle contains.
(
  cd frontend
  export PORT=13101 BACKEND_URL=http://127.0.0.1:18080 NEXT_PUBLIC_TRAVEL_API=http NEXT_PUBLIC_DEV_LOGIN=true
  exec node server.mjs
) > build/ci/frontend-dev-live.log 2>&1 &
development_pid=$!
pids+=("$development_pid")
wait_http "$development_url/" "$development_pid"
COMPARE_URL="$development_url" LIVE_V2=development LIVE_V2_DB="$CI_DB" LIVE_V2_PG_CONTAINER='' \
  PLAYWRIGHT_JSON_OUTPUT_FILE="$root_dir/build/ci/playwright-live-development.json" \
  npm --prefix frontend run test:e2e -- live-v2.spec.ts --grep 'development server' --reporter=json

python3 scripts/check-ci-results.py live build/test-results/test build/ci/node.tap \
  build/ci/playwright-v1.json build/ci/playwright-live-production.json build/ci/playwright-live-development.json
