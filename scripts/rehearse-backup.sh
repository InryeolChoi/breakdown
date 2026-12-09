#!/usr/bin/env bash
# Rehearses scripts/backup-postgres.py against an isolated PostgreSQL from compose.production.yml (its
# own Compose project, volume and network; nothing shared or in production is touched). The database
# holds production's schema (Flyway V1-V11 and their history). Checks: file modes, the atomic switch
# of backup_file, a real restore, the 7-day retention, and that each failure (database down, archive
# without Flyway history, a deployment holding the lock, a backup directory others can read) changes
# no file and says why.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
scratch=$(mktemp -d)
site="$scratch/site" state="$scratch/state" backups="$scratch/backups"
export COMPOSE_PROJECT_NAME="breakdoze-backup-tmp-$(basename "$scratch" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')"
mkdir -p "$site/deploy" "$state" "$backups"
chmod 700 "$backups"
: > "$state/deploy.lock"

step() { printf '== %s\n' "$*"; }
ok() { printf '  ok   %s\n' "$*"; }
fail() { printf 'FAILED: %s\n' "$*" >&2; exit 1; }
compose() { docker compose --project-directory "$site" --env-file "$site/.env" -f "$site/compose.production.yml" "$@"; }
psql_db() { compose exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U breakground -d "${DB:-breakground}" "$@"; }
backup() { python3 -I "$root/scripts/backup-postgres.py" --config "$scratch/release.json" --state-dir "$state" "$@"; }
listing() { (cd "$backups" && ls -A | LC_ALL=C sort); }
inode() { python3 -c 'import os,sys; print(os.stat(sys.argv[1]).st_ino)' "$1"; }
mode() { python3 -c 'import os,stat,sys; print(oct(stat.S_IMODE(os.stat(sys.argv[1]).st_mode)))' "$1"; }
cleanup() { compose down --volumes --remove-orphans > /dev/null 2>&1 || true; rm -rf "$scratch"; }
trap cleanup EXIT

expect_failure() { # name, expected message, then the backup arguments
  local name=$1 message=$2 before
  shift 2
  sleep 1 # dumps are named by the second
  before=$(listing; inode "$backups/pre-ssh-release.dump")
  if backup "$@" > "$scratch/out.txt" 2> "$scratch/err.txt"; then fail "$name: the backup succeeded"; fi
  grep -q "FAILED: .*$message" "$scratch/err.txt" || fail "$name: expected '$message', got: $(cat "$scratch/err.txt")"
  [[ "$(listing; inode "$backups/pre-ssh-release.dump")" == "$before" ]] || fail "$name: files changed"
  ok "$name: exit 1, no file changed ($(sed 's/^breakground-backup: //' "$scratch/err.txt"))"
}

step "Isolated PostgreSQL 17 from compose.production.yml ($COMPOSE_PROJECT_NAME)"
cp "$root/compose.production.yml" "$site/"
cp "$root/deploy/Caddyfile" "$site/deploy/"
( umask 077; printf '%s\n' BREAKGROUND_SITE=localhost BREAKGROUND_DB_PASSWORD=backup-rehearsal-fixture \
    BREAKDOZE_PUBLIC_URL=https://localhost > "$site/.env" )
compose up -d --wait postgres > /dev/null 2>&1
printf '{"project_dir": "%s", "origin": "https://localhost", "backup_file": "%s"}\n' \
  "$site" "$backups/pre-ssh-release.dump" > "$scratch/release.json"

step "Production schema: Flyway V1-V11 and their history rows"
psql_db <<'SQL'
CREATE TABLE flyway_schema_history (installed_rank INT PRIMARY KEY, version VARCHAR(50), description VARCHAR(200) NOT NULL,
  type VARCHAR(20) NOT NULL, script VARCHAR(1000) NOT NULL, checksum INT, installed_by VARCHAR(100) NOT NULL,
  installed_on TIMESTAMP NOT NULL DEFAULT now(), execution_time INT NOT NULL, success BOOLEAN NOT NULL);
SQL
for version in $(seq 1 11); do
  file=$(ls "$root/src/main/resources/db/migration/V${version}__"*.sql)
  psql_db < "$file"
  psql_db -c "INSERT INTO flyway_schema_history VALUES ($version, '$version', 'fixture', 'SQL', '$(basename "$file")', 0, 'breakground', now(), 1, TRUE)"
done
counts_sql="SELECT string_agg(format('%s=%s', c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text), ' ' ORDER BY c.relname)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r'"
source_counts=$(psql_db -Atc "$counts_sql")
ok "$source_counts"

step "A backup made by hand before this job (like production's pre-ssh-release.dump)"
compose exec -T postgres pg_dump -U breakground -Fc breakground > "$backups/pre-ssh-release.dump"
chmod 600 "$backups/pre-ssh-release.dump"
manual_sum=$(shasum -a 256 < "$backups/pre-ssh-release.dump")

step "First run: dump, verify, keep the earlier file, switch backup_file atomically"
backup > "$scratch/out.txt"
sed 's/^/  | /' "$scratch/out.txt"
first=$(cd "$backups" && ls breakground-*.dump)
[[ $(wc -w <<< "$first") -eq 1 ]] || fail "expected one dated dump, got: $first"
[[ $(inode "$backups/pre-ssh-release.dump") == $(inode "$backups/$first") ]] || fail "backup_file is not the new dump"
previous=$(cd "$backups" && ls pre-ssh-release.dump.previous.*)
[[ $(shasum -a 256 < "$backups/$previous") == "$manual_sum" ]] || fail "the earlier backup was not kept intact"
for file in "$first" pre-ssh-release.dump "$previous"; do
  [[ $(mode "$backups/$file") == 0o600 ]] || fail "$file is $(mode "$backups/$file"), expected 0o600"
done
[[ $(mode "$backups") == 0o700 ]] || fail "backup directory mode changed"
! ls -A "$backups" | grep -q partial || fail "a temporary file was left"
ok "backup_file -> $first; earlier file kept as $previous; all files 0600, directory 0700, no temporary file"

step "Real restore of backup_file into a new database, row counts compared"
psql_db -c "CREATE DATABASE restore_check" > /dev/null
compose exec -T postgres pg_restore -U breakground --exit-on-error -d restore_check < "$backups/pre-ssh-release.dump"
restored_counts=$(DB=restore_check psql_db -Atc "$counts_sql")
[[ "$restored_counts" == "$source_counts" ]] || fail "restored counts differ: $restored_counts"
[[ $(DB=restore_check psql_db -Atc "SELECT max(version::int) FROM flyway_schema_history WHERE success") == 11 ]] || fail "Flyway history not restored"
ok "restore_check has the same rows in every table and Flyway at 11"

step "Retention: dated dumps older than 7 days go, after a successful run only"
python3 - "$backups" <<'PY'
import datetime, os, sys, time
directory = sys.argv[1]
now = datetime.datetime.now(datetime.timezone.utc)
for days in range(1, 10):  # named as made at the same time on each of the last nine days
    name = (now - datetime.timedelta(days=days)).strftime("breakground-%Y%m%dT%H%M%SZ.dump")
    with open(os.path.join(directory, name), "wb") as f: f.write(b"fixture")
for name in ("notes.txt", "breakground-latest.dump"): open(os.path.join(directory, name), "w").close()
for name, age in ((".breakground-old.partial", 7200), (".breakground-recent.partial", 60)):
    path = os.path.join(directory, name); open(path, "w").close(); os.utime(path, (time.time() - age,) * 2)
PY
aged_before=$(cd "$backups" && ls breakground-2*.dump | grep -v "$first")
compose stop postgres > /dev/null 2>&1
expect_failure "database down" "pg_dump failed"
compose start postgres > /dev/null 2>&1
compose up -d --wait postgres > /dev/null 2>&1
[[ "$(cd "$backups" && ls breakground-2*.dump | grep -v "$first")" == "$aged_before" ]] || fail "a failed run removed old dumps"
ok "the failed run removed nothing"
sleep 1
backup > "$scratch/out.txt"
sed 's/^/  | /' "$scratch/out.txt"
python3 - "$backups" "$first" <<'PY'
import datetime, os, re, sys
directory, first = sys.argv[1:]
now = datetime.datetime.now(datetime.timezone.utc)
names = set(os.listdir(directory))
ages = {}
for name in names:
    m = re.fullmatch(r"breakground-(\d{8}T\d{6}Z)\.dump", name)
    if m: ages[name] = (now - datetime.datetime.strptime(m.group(1), "%Y%m%dT%H%M%SZ").replace(tzinfo=datetime.timezone.utc)).days
old = sorted(n for n, d in ages.items() if d >= 7)
assert not old, f"kept older than 7 days: {old}"
kept_days = sorted(d for n, d in ages.items() if d >= 1)
assert kept_days == [1, 2, 3, 4, 5, 6], kept_days
assert first in names, "the earlier run's dump went"
for name in ("notes.txt", "breakground-latest.dump", ".breakground-recent.partial"):
    assert name in names, f"{name} went"
assert ".breakground-old.partial" not in names, "an hour-old temporary file stayed"
assert any(n.startswith("pre-ssh-release.dump.previous.") for n in names)
print(f"  ok   kept today's two and the six from days 1-6; days 7-9 and an old temporary file removed; other files untouched")
PY

step "Failures change nothing"
psql_db -c "ALTER TABLE flyway_schema_history RENAME TO flyway_history_hidden"
expect_failure "archive without Flyway history" "no flyway_schema_history data"
psql_db -c "ALTER TABLE flyway_history_hidden RENAME TO flyway_schema_history"
python3 -c 'import fcntl,sys,time; f=open(sys.argv[1],"a"); fcntl.flock(f,fcntl.LOCK_EX); print("held",flush=True); time.sleep(20)' \
  "$state/deploy.lock" > "$scratch/holder.txt" &
holder=$!
until grep -q held "$scratch/holder.txt" 2>/dev/null; do sleep 0.2; done
expect_failure "deployment holds the lock" "held .*deploy.lock for 3 s" --lock-wait 3
kill "$holder" 2>/dev/null || true; wait "$holder" 2>/dev/null || true
# The manual release shell holds the lock on fd 9 and passes it on (RELEASE_CHECKLIST.md, step 1).
sleep 1
python3 - "$state/deploy.lock" "$root/scripts/backup-postgres.py" "$scratch/release.json" "$state" <<'PY'
import fcntl, os, subprocess, sys
lock, program, config, state = sys.argv[1:]
held = os.open(lock, os.O_WRONLY | os.O_APPEND)
fcntl.flock(held, fcntl.LOCK_EX)
os.dup2(held, 9)
base = ("python3", "-I", program, "--config", config, "--state-dir", state, "--lock-wait", "3")
done = subprocess.run((*base, "--lock-fd", "9"), pass_fds=(9,), capture_output=True, text=True)
assert done.returncode == 0, done.stderr
other = os.open(config, os.O_RDONLY)
os.dup2(other, 8)
wrong = subprocess.run((*base, "--lock-fd", "8"), pass_fds=(8,), capture_output=True, text=True)
assert wrong.returncode == 1 and "is not" in wrong.stderr, wrong.stderr
print("  ok   with the lock held by the caller on fd 9, --lock-fd 9 backs up at once; another descriptor is refused")
PY
chmod 750 "$backups"
expect_failure "backup directory readable by others" "must not be readable"
chmod 700 "$backups"

step "Backup rehearsal passed"
