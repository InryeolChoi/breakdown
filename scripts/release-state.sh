#!/usr/bin/env bash
# Keeps the four records of the release on the production host in step, for a manual cutover or
# rollback (docs/v2/RELEASE_CHECKLIST.md):
#   files       compose.production.yml, deploy/Caddyfile, deploy/limit-db-roles.sql in $P
#   .env        BREAKGROUND_FRONTEND_IMAGE and BREAKGROUND_BACKEND_IMAGE
#   containers  the images the frontend and backend containers run
#   record      $STATE/active.json, the baseline scripts/deploy-verified-release.py checks
#
#   P=/home/ubuntu/breakground bash release-state.sh place-files SHA [FILE...]
#   P=... bash release-state.sh set-images FRONTEND_REF BACKEND_REF
#   P=... bash release-state.sh record SHA FRONTEND_REF BACKEND_REF
#   P=... bash release-state.sh check SHA
#
# $P is not a work tree: its git directory holds the release history (scripts/deploy-verified-release.py
# fetches main into it), so files come out with `git show SHA:path`. Each file is replaced by rename,
# as git checkout would. The running gateway mounts deploy/Caddyfile as a single file: after a rename
# it no longer sees the file on disk (Linux keeps the old content; Docker Desktop could not open it in
# the rehearsal) until it is recreated. Name FILEs to replace only those, e.g. a missing roles script.
# Nothing here prints .env values other than the two image references.
set -euo pipefail

P=${P:?Set P to the project directory}
STATE=${STATE:-/var/lib/breakground-release}
FILES=(compose.production.yml deploy/Caddyfile deploy/limit-db-roles.sql)
compose=(docker compose --project-directory "$P" --env-file "$P/.env" -f "$P/compose.production.yml")
if [[ -n "${RELEASE_COMPOSE_OVERRIDE:-}" ]]; then compose+=(-f "$RELEASE_COMPOSE_OVERRIDE"); fi

fail() { printf 'release-state: %s\n' "$*" >&2; exit 1; }
valid_sha() { [[ "$1" =~ ^[0-9a-f]{40}$ ]] || fail "not a full commit SHA: $1"; }
valid_ref() {
  [[ -n "$1" && "$1" != *[[:space:]]* ]] || fail "bad image reference"
  # Production runs digests only; the isolated rehearsal also runs locally built tags.
  [[ "$1" == *@sha256:* || "${RELEASE_ALLOW_TAGS:-}" == 1 ]] || fail "not a digest reference: $1"
}
sha256() { sha256sum "$1" 2>/dev/null | cut -d' ' -f1 || shasum -a 256 "$1" | cut -d' ' -f1; }

place_files() {
  local sha=$1 file
  shift
  local chosen=("${FILES[@]}")
  if (( $# )); then
    chosen=("$@")
    for file in "${chosen[@]}"; do
      [[ " ${FILES[*]} " == *" $file "* ]] || fail "not a release file: $file"
    done
  fi
  valid_sha "$sha"
  git -C "$P" cat-file -e "$sha^{commit}" 2>/dev/null || fail "$sha is not in the release history; fetch main first"
  for file in "${chosen[@]}"; do
    git -C "$P" cat-file -e "$sha:$file" 2>/dev/null || fail "$sha has no $file"
  done
  for file in "${chosen[@]}"; do
    mkdir -p "$(dirname "$P/$file")"
    git -C "$P" show "$sha:$file" > "$P/$file.next"
    chmod 644 "$P/$file.next"
    mv -f "$P/$file.next" "$P/$file"
    printf 'placed %s %s\n' "$file" "$(sha256 "$P/$file" | cut -c1-12)"
  done
}

set_images() {
  valid_ref "$1"; valid_ref "$2"
  python3 - "$P/.env" "$1" "$2" <<'PY'
import os, sys, tempfile
path, frontend, backend = sys.argv[1:]
wanted = {"BREAKGROUND_FRONTEND_IMAGE": frontend, "BREAKGROUND_BACKEND_IMAGE": backend}
status = os.stat(path)
lines, seen = [], set()
with open(path) as env:
    for line in env:
        name = line.split("=", 1)[0]
        if name in wanted:
            line = f"{name}={wanted[name]}\n"
            seen.add(name)
        lines.append(line)
for name in wanted.keys() - seen:
    if lines and not lines[-1].endswith("\n"):
        lines[-1] += "\n"
    lines.append(f"{name}={wanted[name]}\n")
with tempfile.NamedTemporaryFile("w", dir=os.path.dirname(path), delete=False) as tmp:
    tmp.writelines(lines)
    tmp.flush()
    os.fsync(tmp.fileno())
os.chmod(tmp.name, status.st_mode & 0o777)
if os.geteuid() == 0:
    os.chown(tmp.name, status.st_uid, status.st_gid)
os.replace(tmp.name, path)
print(f"set .env images frontend={frontend} backend={backend}")
PY
}

record() {
  valid_sha "$1"; valid_ref "$2"; valid_ref "$3"
  # The same write as scripts/deploy-verified-release.py: temporary file, fsync, rename.
  python3 - "$STATE/active.json" "$1" "$2" "$3" <<'PY'
import json, os, sys, tempfile
path, sha, frontend, backend = sys.argv[1:]
with tempfile.NamedTemporaryFile("w", dir=os.path.dirname(path), delete=False) as tmp:
    json.dump({"sha": sha, "images": {"frontend": frontend, "backend": backend}}, tmp)
    tmp.flush()
    os.fsync(tmp.fileno())
os.replace(tmp.name, path)
print(f"recorded {sha}")
PY
}

check() {
  local sha=$1 problems=0 file expected actual service ref running
  valid_sha "$sha"
  ok() { printf '  ok        %s\n' "$*"; }
  bad() { printf '  MISMATCH  %s\n' "$*"; problems=$((problems + 1)); }

  # 1. Release record
  local active_sha active_frontend active_backend
  read -r active_sha active_frontend active_backend < <(python3 -c '
import json, sys
a = json.load(open(sys.argv[1]))
print(a["sha"], a["images"]["frontend"], a["images"]["backend"])' "$STATE/active.json")
  [[ "$active_sha" == "$sha" ]] && ok "active.json sha $sha" || bad "active.json sha $active_sha, expected $sha"

  # 2. .env image references equal the record
  local env_frontend env_backend
  env_frontend=$(sed -n 's/^BREAKGROUND_FRONTEND_IMAGE=//p' "$P/.env" | tail -1)
  env_backend=$(sed -n 's/^BREAKGROUND_BACKEND_IMAGE=//p' "$P/.env" | tail -1)
  [[ "$env_frontend" == "$active_frontend" ]] && ok ".env frontend = active.json" || bad ".env frontend $env_frontend, active.json $active_frontend"
  [[ "$env_backend" == "$active_backend" ]] && ok ".env backend = active.json" || bad ".env backend $env_backend, active.json $active_backend"

  # 3. Running containers equal the record
  for service in frontend backend; do
    [[ $service == frontend ]] && ref=$active_frontend || ref=$active_backend
    expected=$(docker image inspect --format '{{.Id}}' "$ref" 2>/dev/null || echo "not present")
    running=$(docker inspect --format '{{.Image}}' "$("${compose[@]}" ps -q "$service" < /dev/null)" 2>/dev/null || echo "not running")
    [[ "$running" == "$expected" ]] && ok "running $service = active.json ($running)" || bad "running $service $running, active.json $ref -> $expected"
  done

  # 4. Files equal the release commit, and the gateway reads the Caddyfile on disk
  for file in "${FILES[@]}"; do
    expected=$(git -C "$P" show "$sha:$file" 2>/dev/null | { sha256sum 2>/dev/null || shasum -a 256; } | cut -d' ' -f1)
    actual=$(sha256 "$P/$file" 2>/dev/null || echo missing)
    [[ "$actual" == "$expected" ]] && ok "$file = $sha" || bad "$file differs from $sha"
  done
  actual=$("${compose[@]}" exec -T gateway sha256sum /etc/caddy/Caddyfile < /dev/null 2>/dev/null | cut -d' ' -f1 || true)
  if [[ -z "$actual" ]]; then bad "gateway cannot open /etc/caddy/Caddyfile (recreate the gateway)"
  elif [[ "$actual" == "$(sha256 "$P/deploy/Caddyfile")" ]]; then ok "gateway reads deploy/Caddyfile"
  else bad "gateway reads another Caddyfile (recreate the gateway)"; fi

  if (( problems )); then fail "$problems mismatch(es) for $sha"; fi
  echo "release state consistent: $sha"
}

case "${1:-}" in
  place-files) [[ $# -ge 2 ]] || fail "usage: place-files SHA [FILE...]"; shift; place_files "$@" ;;
  set-images) [[ $# == 3 ]] || fail "usage: set-images FRONTEND_REF BACKEND_REF"; set_images "$2" "$3" ;;
  record) [[ $# == 4 ]] || fail "usage: record SHA FRONTEND_REF BACKEND_REF"; record "$2" "$3" "$4" ;;
  check) [[ $# == 2 ]] || fail "usage: check SHA"; check "$2" ;;
  *) fail "usage: place-files | set-images | record | check" ;;
esac
