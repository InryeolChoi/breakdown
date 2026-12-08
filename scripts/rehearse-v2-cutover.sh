#!/usr/bin/env bash
# Rehearses the first V2 cutover on an isolated copy of the production Compose stack (Caddy with a
# local CA, PostgreSQL with the production role split, the four app images) and nothing else:
# no production host, no shared database, fixture passwords only.
#
#   bash scripts/rehearse-v2-cutover.sh PREVIOUS_REF PREVIOUS_FRONTEND PREVIOUS_BACKEND CANDIDATE_FRONTEND CANDIDATE_BACKEND
#
# PREVIOUS_REF is the commit production runs (its compose file and Caddyfile); the images are what it
# runs. The candidate uses this checkout's compose file and Caddyfile. Steps follow
# docs/v2/RELEASE_CHECKLIST.md: V1 baseline → backup → backend with Flyway → gateway → frontend →
# HTTPS checks → backend restart → rollback to the previous images and files (active.json updated
# atomically) → V2 again → disaster recovery: restore a backup and switch the backend to it.
# Everything lives in one Compose project (printed at the start) with its own network and volumes,
# removed at the end; release state (active.json) is a file in the scratch directory.
# The site directory is laid out like production: not a work tree, its git directory a bare release
# history, image references in its .env and nowhere in the shell environment. Files, .env images and
# the release record change only through scripts/release-state.sh, as in the checklist.
# CUTOVER_BROWSER=1 also runs the guest browser scenarios of frontend/e2e/live-v2.spec.ts over HTTPS.
set -euo pipefail

if [[ $# != 5 ]]; then
  echo 'Usage: bash scripts/rehearse-v2-cutover.sh PREVIOUS_REF PREVIOUS_FRONTEND PREVIOUS_BACKEND CANDIDATE_FRONTEND CANDIDATE_BACKEND' >&2
  exit 2
fi
previous_ref=$1 previous_frontend=$2 previous_backend=$3 candidate_frontend=$4 candidate_backend=$5
for image in "$previous_frontend" "$previous_backend" "$candidate_frontend" "$candidate_backend"; do
  docker image inspect "$image" >/dev/null
done

root="$(cd "$(dirname "$0")/.." && pwd)"
previous_sha=$(git -C "$root" rev-parse "$previous_ref^{commit}")
candidate_sha=$(git -C "$root" rev-parse HEAD)
git -C "$root" diff --quiet HEAD -- compose.production.yml deploy/Caddyfile deploy/limit-db-roles.sql scripts/release-state.sh ||
  { echo 'Commit the deployment files first: the candidate files come from HEAD' >&2; exit 2; }
scratch="$(mktemp -d)"
site="$scratch/site"
state="$scratch/state"
mkdir -p "$state"
project="breakdoze-cutover-$(basename "$scratch" | tr '[:upper:].' '[:lower:]-')"
https_port=${CUTOVER_HTTPS_PORT:-19443}
origin="https://localhost:$https_port"
mkdir -p "$site/deploy"

export BREAKGROUND_SITE=localhost BREAKGROUND_TLS='tls internal' BREAKGROUND_PUBLIC_SITE=breakdoze.localhost
export BREAKGROUND_BIND_IP=127.0.0.1 BREAKGROUND_HTTP_PORT=${CUTOVER_HTTP_PORT:-19080} BREAKGROUND_HTTPS_PORT=$https_port
export BREAKGROUND_DB_PASSWORD=cutover-owner-fixture
# Configuration checks only: Google is never contacted, and no real client exists behind these values.
export BREAKDOZE_PUBLIC_URL="$origin"
export BREAKDOZE_OAUTH_GOOGLE_CLIENT_ID=cutover-not-a-client BREAKDOZE_OAUTH_GOOGLE_CLIENT_SECRET=cutover-not-a-secret

# Rehearsal-only limits so the browser scenarios' repeated rolls are not rate limited. Not for production.
cat > "$scratch/rehearsal-limits.yml" <<'YAML'
services:
  backend:
    environment:
      BREAKDOZE_TRAVEL_CANCELLATIONONEIN: '2'
      BREAKDOZE_TRAVEL_ROLLLIMIT_CAPACITY: '100000'
      BREAKDOZE_TRAVEL_GUESTROLLIPLIMIT_CAPACITY: '100000'
      BREAKDOZE_BUBBLE_POSTLIMIT_CAPACITY: '100000'
      BREAKDOZE_BUBBLE_REPORTLIMIT_CAPACITY: '100000'
      BREAKDOZE_BUBBLE_GUESTREPORTIPLIMIT_CAPACITY: '100000'
      RATE_LIMIT_SESSION_ISSUE_CAPACITY: '100000'
YAML

# Production layout: the release history is a bare repository the project directory points to.
git clone -q --bare "$root" "$scratch/history.git"
printf 'gitdir: %s\n' "$scratch/history.git" > "$site/.git"
( umask 077; printf 'BREAKGROUND_FRONTEND_IMAGE=%s\nBREAKGROUND_BACKEND_IMAGE=%s\n' "$previous_frontend" "$previous_backend" > "$site/.env" )
unset BREAKGROUND_FRONTEND_IMAGE BREAKGROUND_BACKEND_IMAGE

compose() {
  docker compose --env-file "$site/.env" -p "$project" --project-directory "$site" \
    -f "$site/compose.production.yml" -f "$scratch/rehearsal-limits.yml" "$@"
}
cleanup() {
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$scratch"
}
trap cleanup EXIT

started=$SECONDS
step() { printf '\n== [%ss] %s\n' "$((SECONDS - started))" "$*"; }
fail() { printf 'FAILED: %s\n' "$*" >&2; compose logs --tail 40 backend gateway >&2 || true; exit 1; }
expect() { # label actual expected
  if [[ "$2" == "$3" ]]; then printf '  ok   %s: %s\n' "$1" "$2"; else fail "$1: got '$2', expected '$3'"; fi
}
# Replace a file the way git checkout does (a new inode), so the gateway's bind mount behaves as on the host.
place() { cp "$1" "$2.next" && mv "$2.next" "$2"; }
# The checklist's host helper, pointed at this stack.
release() {
  P="$site" STATE="$state" RELEASE_COMPOSE_OVERRIDE="$scratch/rehearsal-limits.yml" RELEASE_ALLOW_TAGS=1 \
    COMPOSE_PROJECT_NAME="$project" bash "$root/scripts/release-state.sh" "$@" 2>&1 | sed 's/^/  /'
}
checkout_previous() { release place-files "$previous_sha"; }
checkout_candidate() { release place-files "$candidate_sha"; }
images() { release set-images "$1" "$2"; }
# owner: the app and Flyway log in as the database owner, as production did before the role split.
# split: breakground_app and breakground_flyway (deploy/limit-db-roles.sql).
roles_as() {
  if [[ $1 == owner ]]; then
    export BREAKGROUND_APP_DB_USER=breakground BREAKGROUND_FLYWAY_DB_USER=breakground
    export BREAKGROUND_APP_DB_PASSWORD=$BREAKGROUND_DB_PASSWORD BREAKGROUND_FLYWAY_DB_PASSWORD=$BREAKGROUND_DB_PASSWORD
  else
    export BREAKGROUND_APP_DB_USER=breakground_app BREAKGROUND_FLYWAY_DB_USER=breakground_flyway
    export BREAKGROUND_APP_DB_PASSWORD=cutover-app-fixture BREAKGROUND_FLYWAY_DB_PASSWORD=cutover-flyway-fixture
  fi
}
psql_owner() { compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U breakground -d "${DB:-breakground}" "$@"; }

https() { curl -sS --cacert "$scratch/ca.pem" --max-time 10 "$@"; }
code() { https -o /dev/null -w '%{http_code}' "$@"; }
wait_https() { # path expected-code
  for _ in {1..120}; do
    if [[ "$(code "$origin$1" 2>/dev/null || true)" == "$2" ]]; then return 0; fi
    sleep 1
  done
  fail "$origin$1 did not answer $2"
}
xsrf() { awk '$6 == "XSRF-TOKEN" { token = $7 } END { print token }' "$1"; }
json() { python3 -c "import json, sys; value = json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }
# A guest roll with the headers the browser sends. Prints the status; the body goes to $scratch/roll.json.
guest_roll() { # cookie-jar
  local me subject
  me=$(https -b "$1" -c "$1" "$origin/api/auth/me")
  subject=$(json 'value["rollSubject"]' <<< "$me")
  https -b "$1" -c "$1" -o "$scratch/roll.json" -w '%{http_code}' -X POST "$origin/api/travel/roll" \
    -H "Idempotency-Key: $(python3 -c 'import uuid; print(uuid.uuid4())')" \
    -H "X-XSRF-TOKEN: $(xsrf "$1")" -H "X-Roll-Subject: $subject"
}
open_rooms() {
  psql_owner -qc "UPDATE room SET weekday_open = TRUE, weekend_open = TRUE,
    open_at = ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul') - interval '10 minutes')::time,
    close_at = ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul') + interval '45 minutes')::time"
}
v1_checks() { # label
  local jar="$scratch/v1-$1.cookies" room
  expect "$1 GET /api/rooms" "$(code "$origin/api/rooms")" 200
  expect "$1 POST /api/anonymoususer" "$(code -b "$jar" -c "$jar" -X POST "$origin/api/anonymoususer" \
    -H 'Content-Type: application/json' -d '{"nickname":"전환검증"}')" 200
  room=$(https "$origin/api/rooms" | json 'value[0]["id"]')
  expect "$1 POST /api/rooms/$room/messages" "$(code -b "$jar" -c "$jar" -X POST "$origin/api/rooms/$room/messages" \
    -H 'Content-Type: application/json' -d '{"content":"전환 리허설"}')" 201
  # A WebSocket upgrade through Caddy; curl stops after the 101 and the timeout.
  local upgrade
  upgrade=$(https -b "$jar" --http1.1 -m 3 -o /dev/null -w '%{http_code}' -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
    -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' -H "Origin: $origin" \
    "$origin/ws/rooms/$room" 2>/dev/null || true)
  expect "$1 WebSocket /ws/rooms/$room" "$upgrade" 101
}
flyway_version() { psql_owner -Atc "select max(version::int) from flyway_schema_history where success"; }
caddyfile_hashes() { # prints "host container"; container is "unreadable" when the mount lost the file
  local inside
  inside=$(compose exec -T gateway sha256sum /etc/caddy/Caddyfile 2>/dev/null | cut -d' ' -f1 || true)
  printf '%s %s' "$(shasum -a 256 "$site/deploy/Caddyfile" | cut -d' ' -f1)" "${inside:-unreadable}"
}
wait_healthy_backend() {
  for _ in {1..90}; do
    [[ "$(docker inspect --format '{{.State.Health.Status}}' "$(compose ps -q backend)")" == healthy ]] && return 0
    sleep 2
  done
  fail "backend did not become healthy"
}

step "Isolated project: $project"
printf '  compose project %s, ports 127.0.0.1:%s/%s, site files %s\n' "$project" "$BREAKGROUND_HTTP_PORT" "$https_port" "$site"

step "V1 baseline: previous files and images ($previous_ref), Flyway V1-V11 as the owner"
checkout_previous
images "$previous_frontend" "$previous_backend"
roles_as owner
compose config --quiet
compose up --no-build -d --wait postgres
compose up --no-build -d gateway frontend backend
for _ in {1..30}; do
  compose cp gateway:/data/caddy/pki/authorities/local/root.crt "$scratch/ca.pem" >/dev/null 2>&1 && break
  sleep 1
done
test -s "$scratch/ca.pem"
wait_https /api/rooms 200
expect "flyway version" "$(flyway_version)" 11
docker network ls --filter "label=com.docker.compose.project=$project" --format '  network {{.Name}}'
docker volume ls --filter "label=com.docker.compose.project=$project" --format '  volume  {{.Name}}'

step "V1 baseline: production role split (deploy/limit-db-roles.sql), app as breakground_app"
roles_as split
compose exec -T -e BREAKGROUND_APP_DB_PASSWORD -e BREAKGROUND_FLYWAY_DB_PASSWORD postgres \
  psql -X -q -U breakground -d breakground -f - < "$root/deploy/limit-db-roles.sql"
compose up --no-build -d --no-deps backend
wait_https /api/rooms 200
open_rooms
v1_checks baseline
expect "V1 Caddy closes V2 API" "$(code "$origin/api/auth/me")" 404
release record "$previous_sha" "$previous_frontend" "$previous_backend"
release check "$previous_sha"
# The check must catch a .env that no longer names the recorded images (the automatic deployment
# passes images through the environment and leaves .env as it was).
images "$candidate_frontend" "$previous_backend" > /dev/null
if release check "$previous_sha" > "$scratch/drift.txt"; then fail "check missed .env drift"; fi
grep -q 'MISMATCH  .env frontend' "$scratch/drift.txt" || fail "check did not name the .env frontend"
printf '  ok   check reports .env drift and fails\n'
images "$previous_frontend" "$previous_backend" > /dev/null
# Production as found on 2026-12-08: no deploy/limit-db-roles.sql on the host. Step 0 places that
# file from the recorded release.
rm "$site/deploy/limit-db-roles.sql"
if release check "$previous_sha" > "$scratch/missing.txt"; then fail "check missed a missing file"; fi
grep -q 'MISMATCH  deploy/limit-db-roles.sql' "$scratch/missing.txt" || fail "check did not name the missing file"
# Only the missing file: replacing the mounted Caddyfile would leave the running gateway without it.
release place-files "$previous_sha" deploy/limit-db-roles.sql > /dev/null
release check "$previous_sha" > /dev/null
printf '  ok   check reports the missing roles script; placing that file alone restores consistency\n'

step "Backup before the cutover: pg_dump -Fc as the owner, then pg_restore --list"
backup_started=$SECONDS
compose exec -T postgres pg_dump -U breakground -Fc breakground > "$scratch/pre-v2.dump"
compose exec -T postgres pg_restore --list < "$scratch/pre-v2.dump" > /dev/null
printf '  ok   backup %s bytes in %ss\n' "$(wc -c < "$scratch/pre-v2.dump" | tr -d ' ')" "$((SECONDS - backup_started))"

step "Cutover 1/3: candidate backend with Flyway on (compose file from this checkout)"
checkout_candidate
compose config --quiet
images "$previous_frontend" "$candidate_backend"
compose up --no-build -d --no-deps --wait backend
compose logs backend > "$scratch/backend.log" 2>&1
grep -m1 -E 'Successfully applied [0-9]+ migrations' "$scratch/backend.log" | sed 's/.*: /  /'
expect "flyway version" "$(flyway_version)" 17
expect "flyway 12-17 succeeded, no failed rows" "$(psql_owner -Atc "select count(*) filter (where version::int between 12 and 17 and success) || '/' || count(*) filter (where not success) from flyway_schema_history")" 6/0
expect "V16 partial unique indexes: unique, valid, open trips only" "$(psql_owner -Atc "select string_agg(c.relname || ':' || i.indisunique || ':' || i.indisvalid || ':' || pg_get_expr(i.indpred, i.indrelid), ' | ' order by c.relname) from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname in ('uq_travel_session_member_open', 'uq_travel_session_guest_open')")" "uq_travel_session_guest_open:true:true:((ended_at IS NULL) AND (guest_hash IS NOT NULL)) | uq_travel_session_member_open:true:true:((ended_at IS NULL) AND (member_id IS NOT NULL))"
expect "V17 dropped the V13 non-unique open-trip indexes" "$(psql_owner -Atc "select count(*) from pg_class where relname in ('ix_travel_session_member_open', 'ix_travel_session_guest_open')")" 0
expect "V17 column" "$(psql_owner -Atc "select data_type || '(' || character_maximum_length || ') nullable=' || is_nullable from information_schema.columns where table_name = 'travel_session' and column_name = 'member_browser_hash'")" "character varying(64) nullable=YES"
expect "V17 CHECK constraint (validated)" "$(psql_owner -Atc "select convalidated || ' ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_travel_session_member_browser_hash'")" "true CHECK (((member_browser_hash IS NULL) OR ((member_id IS NOT NULL) AND ((member_browser_hash)::text ~ '^[0-9a-f]{64}\$'::text))))"
app_privileges="select string_agg(format('%s %s=%s', t, p, has_table_privilege('breakground_app', t, p)), ', ' order by t, p) from (values
  ('destination','SELECT'),('destination','UPDATE'),('destination','INSERT'),('destination','DELETE'),
  ('member','SELECT'),('member','INSERT'),('member','UPDATE'),('member','DELETE'),
  ('travel_session','SELECT'),('travel_session','INSERT'),('travel_session','UPDATE'),('travel_session','DELETE'),('travel_session','TRUNCATE'),
  ('bubble','SELECT'),('bubble','INSERT'),('bubble','UPDATE'),('bubble','DELETE'),
  ('bubble_report','SELECT'),('bubble_report','INSERT'),('bubble_report','DELETE'),('bubble_report','UPDATE'),
  ('flyway_schema_history','INSERT'),('flyway_schema_history','UPDATE')) as v(t, p)"
expect "app role table privileges" "$(psql_owner -Atc "$app_privileges")" "bubble DELETE=t, bubble INSERT=t, bubble SELECT=t, bubble UPDATE=t, bubble_report DELETE=t, bubble_report INSERT=t, bubble_report SELECT=t, bubble_report UPDATE=f, destination DELETE=f, destination INSERT=f, destination SELECT=t, destination UPDATE=f, flyway_schema_history INSERT=f, flyway_schema_history UPDATE=f, member DELETE=t, member INSERT=t, member SELECT=t, member UPDATE=t, travel_session DELETE=t, travel_session INSERT=t, travel_session SELECT=t, travel_session TRUNCATE=f, travel_session UPDATE=t"
expect "app role sequences and schema" "$(psql_owner -Atc "select has_sequence_privilege('breakground_app','member_id_seq','USAGE') || ' ' || has_sequence_privilege('breakground_app','bubble_report_id_seq','USAGE') || ' create=' || has_schema_privilege('breakground_app','public','CREATE')")" "true true create=false"
expect "app role DDL attempt" "$(compose exec -T -e PGPASSWORD="$BREAKGROUND_APP_DB_PASSWORD" postgres psql -X -h 127.0.0.1 -U breakground_app -d breakground -c 'CREATE TABLE app_ddl_probe (id int)' 2>&1 | grep -o 'permission denied for schema public')" "permission denied for schema public"
expect "backend container health" "$(docker inspect --format '{{.State.Health.Status}}' "$(compose ps -q backend)")" healthy
v1_checks "new backend, old gateway"

step "Cutover 2/3: gateway (validate the candidate file, then recreate the gateway)"
read -r host_hash container_hash <<< "$(caddyfile_hashes)"
case "$container_hash" in
  "$host_hash") seen='the new file' ;;
  unreadable) seen='no file at all (the mount lost it)' ;;
  *) seen="the old file (${container_hash:0:12})" ;;
esac
printf '  note after the files are replaced by rename, the running gateway sees %s; host file %s\n' "$seen" "${host_hash:0:12}"
# Validate the candidate exactly as the gateway will read it: same image, same mount, same environment.
compose run --rm --no-deps -T gateway caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile 2>&1 | tail -1 | sed 's/^/  /'
compose up --no-build -d --no-deps --force-recreate gateway
read -r host_hash container_hash <<< "$(caddyfile_hashes)"
expect "gateway reads the candidate Caddyfile" "$container_hash" "$host_hash"
expect "gateway environment" "$(compose exec -T gateway printenv BREAKDOZE_OAUTH_PROVIDERS)" google
wait_https /api/auth/me 200
expect "certificate kept across gateway recreation" "$(code "$origin/minimal")" 200

step "Cutover 3/3: candidate frontend"
images "$candidate_frontend" "$candidate_backend"
compose up --no-build -d --no-deps frontend
wait_https / 200
release record "$candidate_sha" "$candidate_frontend" "$candidate_backend"
release check "$candidate_sha"

step "V2 over HTTPS"
guest="$scratch/guest.cookies"
https -b "$guest" -c "$guest" -D "$scratch/me.headers" -o "$scratch/me.json" "$origin/api/auth/me"
expect "GET /api/auth/me" "$(json 'value["authenticated"]' < "$scratch/me.json")" False
expect "login providers" "$(json 'value["loginProviders"]' < "$scratch/me.json")" "['google']"
cookie_flags() { grep -i "^set-cookie: $1=" "$scratch/me.headers" | tr 'A-Z' 'a-z' | python3 -c 'import sys; c = sys.stdin.read(); print("secure" in c, "httponly" in c, "samesite=lax" in c)'; }
expect "guest cookie Secure HttpOnly Lax" "$(cookie_flags breakdoze_guest)" "True True True"
expect "XSRF cookie Secure, readable by script, Lax" "$(cookie_flags XSRF-TOKEN)" "True False True"
expect "security headers" "$(https -D - -o /dev/null "$origin/" | grep -ciE "^(x-frame-options: DENY|content-security-policy: frame-ancestors 'none')" | tr -d ' ')" 2
expect "POST /api/auth/dev-login" "$(code -b "$guest" -X POST "$origin/api/auth/dev-login" -H "X-XSRF-TOKEN: $(xsrf "$guest")" -H 'Content-Type: application/json' -d '{"subject":"x"}')" 404
expect "GET /api/actuator/health from outside" "$(code "$origin/api/actuator/health")" 404
expect "POST without CSRF token" "$(code -b "$guest" -X POST "$origin/api/travel/roll" -H "Idempotency-Key: $(python3 -c 'import uuid; print(uuid.uuid4())')")" 403
expect "GET /api/destinations" "$(https -b "$guest" "$origin/api/destinations" | json 'len(value["items"])')" 7
expect "guest roll" "$(guest_roll "$guest")" 201
trip=$(json 'value["sessionId"]' < "$scratch/roll.json")
slug=$(json 'value["destination"]["slug"]' < "$scratch/roll.json")
expect "GET own trip" "$(code -b "$guest" "$origin/api/travel/sessions/$trip")" 200
expect "another browser sees no trip" "$(code "$origin/api/travel/sessions/$trip")" 404
expect "GET bubbles of $slug" "$(code -b "$guest" "$origin/api/destinations/$slug/bubbles?limit=5")" 200
expect "guest cannot post a bubble" "$(code -b "$guest" -X POST "$origin/api/destinations/$slug/bubbles" -H "X-XSRF-TOKEN: $(xsrf "$guest")" -H 'Content-Type: application/json' -d '{"content":"x"}')" 401
https -b "$guest" -c "$guest" -D "$scratch/login.headers" -o /dev/null "$origin/api/oauth2/authorization/google"
location=$(awk 'tolower($1) == "location:" { print $2 }' "$scratch/login.headers" | tr -d '\r')
expect "Google authorization redirect_uri" "$(python3 -c 'import sys, urllib.parse as u; q = u.parse_qs(u.urlparse(sys.argv[1]).query); print(u.urlparse(sys.argv[1]).netloc, q["redirect_uri"][0], q["code_challenge_method"][0])' "$location")" "accounts.google.com $origin/api/login/oauth2/code/google S256"
expect "login session cookie Secure HttpOnly" "$(grep -i '^set-cookie: BREAKDOZE_SESSION=' "$scratch/login.headers" | tr 'A-Z' 'a-z' | python3 -c 'import sys; c = sys.stdin.read(); print("secure" in c, "httponly" in c)')" "True True"
expect "Apple login start closed at the gateway" "$(code "$origin/api/oauth2/authorization/apple")" 404
apple_post=$(code -X POST "$origin/api/login/oauth2/code/apple" -d 'state=x&code=y')
printf '  note POST /api/login/oauth2/code/apple without Apple configured → %s\n' "$apple_post"
[[ "$apple_post" != 5* ]] || fail "Apple callback without configuration answered $apple_post"
v1_checks "V2"

if [[ "${CUTOVER_BROWSER:-}" == 1 ]]; then
  step "Guest browser scenarios over HTTPS (frontend/e2e/live-v2.spec.ts, production build)"
  # Left to scripts/ci-live.sh: the catalog-changing scenarios need a *_it database, and three need
  # what this production-configured stack refuses on purpose. Two make their member fixture through
  # the development login (404 here, checked above), and the first expects no login provider (Google
  # is configured here; the provider list is checked above).
  cat > "$scratch/playwright.config.ts" <<TS
import base from '$root/frontend/playwright.config';
export default {...base, testDir: '$root/frontend/e2e', outputDir: '$scratch/test-results',
  use: {...base.use, ignoreHTTPSErrors: true}};
TS
  (cd "$root/frontend" && COMPARE_URL="$origin" LIVE_V2=production npx playwright test \
    --config "$scratch/playwright.config.ts" live-v2.spec.ts --grep 'production build' \
    --grep-invert 'DESTINATION_(FORBIDDEN|UNAVAILABLE)|회원 전용으로 바뀌|개발 로그인은 없다|남의 세션은 없는|작성하려 하면 로그인을' --reporter=line)
fi

step "Backend restart: login sessions are in memory, trips are in the database"
compose restart backend >/dev/null
wait_healthy_backend
wait_https /api/auth/me 200
expect "guest trip after restart" "$(code -b "$guest" "$origin/api/travel/sessions/$trip")" 200
expect "end trip" "$(code -b "$guest" -c "$guest" -X POST "$origin/api/travel/sessions/$trip/end" -H "X-XSRF-TOKEN: $(xsrf "$guest")")" 200
expect "roll again" "$(guest_roll "$guest")" 201
trip=$(json 'value["sessionId"]' < "$scratch/roll.json")

step "Rollback: previous images, compose file and Caddyfile; V2 data stays"
counts="select (select count(*) from travel_session) || '/' || (select count(*) from destination)"
before=$(psql_owner -Atc "$counts")
checkout_previous
images "$previous_frontend" "$previous_backend"
compose up --no-build -d --no-deps frontend backend
compose run --rm --no-deps -T gateway caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile 2>&1 | tail -1 | sed 's/^/  /'
compose up --no-build -d --no-deps --force-recreate gateway
read -r host_hash container_hash <<< "$(caddyfile_hashes)"
expect "gateway reads the previous Caddyfile" "$container_hash" "$host_hash"
wait_https /api/rooms 200
expect "previous home redirect" "$(code "$origin/")" "$(git -C "$root" show "$previous_ref:deploy/Caddyfile" | grep -q 'redir \* /minimal' && echo 302 || echo 200)"
v1_checks rollback
expect "V2 API closed again" "$(code "$origin/api/auth/me")" 404
expect "flyway version unchanged" "$(flyway_version)" 17
expect "V2 rows kept (trips/catalog)" "$(psql_owner -Atc "$counts")" "$before"
release record "$previous_sha" "$previous_frontend" "$previous_backend"
release check "$previous_sha"

step "V2 again after the rollback"
checkout_candidate
images "$candidate_frontend" "$candidate_backend"
compose up --no-build -d --no-deps --wait backend
compose up --no-build -d --no-deps --force-recreate gateway
compose up --no-build -d --no-deps frontend
wait_https /api/auth/me 200
wait_https / 200
compose logs backend > "$scratch/backend.log" 2>&1
grep -m1 -E 'is up to date' "$scratch/backend.log" | sed 's/.*: /  /' || true
expect "guest trip from before the rollback" "$(code -b "$guest" "$origin/api/travel/sessions/$trip")" 200
expect "replacing roll" "$(guest_roll "$guest")" 201
trip=$(json 'value["sessionId"]' < "$scratch/roll.json")
v1_checks "V2 again"
release record "$candidate_sha" "$candidate_frontend" "$candidate_backend"
release check "$candidate_sha"

step "Disaster recovery 1/4: backup of the V2 database, then writes the restore will lose"
compose exec -T postgres pg_dump -U breakground -Fc breakground > "$scratch/v2.dump"
compose exec -T postgres pg_restore --list < "$scratch/v2.dump" > /dev/null
at_backup=$(psql_owner -Atc "select count(*) from travel_session")
expect "write after the backup (replacing roll)" "$(guest_roll "$guest")" 201
lost_trip=$(json 'value["sessionId"]' < "$scratch/roll.json")
expect "trips now" "$(psql_owner -Atc "select count(*) from travel_session")" "$((at_backup + 1))"

step "Disaster recovery 2/4: stop writes (backend), restore into breakground_restore, roles and checks"
compose stop backend >/dev/null
restore_started=$SECONDS
DB=postgres psql_owner -qc "CREATE DATABASE breakground_restore OWNER breakground"
compose exec -T postgres pg_restore -U breakground --exit-on-error -d breakground_restore < "$scratch/v2.dump"
compose exec -T -e BREAKGROUND_APP_DB_PASSWORD -e BREAKGROUND_FLYWAY_DB_PASSWORD postgres \
  psql -X -q -U breakground -d breakground_restore -f - < "$root/deploy/limit-db-roles.sql"
printf '  ok   restore and role script in %ss\n' "$((SECONDS - restore_started))"
expect "restored flyway version" "$(DB=breakground_restore flyway_version)" 17
expect "restored table owners" "$(DB=breakground_restore psql_owner -Atc "select string_agg(distinct tableowner, ',') from pg_tables where schemaname = 'public'")" breakground_flyway
expect "restored app privileges" "$(DB=breakground_restore psql_owner -Atc "$app_privileges")" "$(psql_owner -Atc "$app_privileges")"
expect "restored trips (the post-backup write is absent)" "$(DB=breakground_restore psql_owner -Atc "select count(*) from travel_session")" "$at_backup"

step "Disaster recovery 3/4: switch the database the backend uses (rename; the damaged one is kept)"
expect "no sessions on breakground" "$(DB=postgres psql_owner -Atc "select count(*) from pg_stat_activity where datname = 'breakground'")" 0
DB=postgres psql_owner -qc "ALTER DATABASE breakground RENAME TO breakground_before_restore"
DB=postgres psql_owner -qc "ALTER DATABASE breakground_restore RENAME TO breakground"
compose up --no-build -d --no-deps --wait backend
wait_https /api/auth/me 200

step "Disaster recovery 4/4: HTTPS on the restored database, original preserved"
expect "backend container health" "$(docker inspect --format '{{.State.Health.Status}}' "$(compose ps -q backend)")" healthy
expect "trip written after the backup is gone" "$(code -b "$guest" "$origin/api/travel/sessions/$lost_trip")" 404
expect "trips in the serving database" "$(psql_owner -Atc "select count(*) from travel_session")" "$at_backup"
expect "original kept as breakground_before_restore" "$(DB=breakground_before_restore psql_owner -Atc "select count(*) from travel_session")" "$((at_backup + 1))"
expect "guest roll on the restored database" "$(guest_roll "$guest")" 201
v1_checks restored
release check "$candidate_sha"

step "Cutover rehearsal passed"
