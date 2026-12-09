#!/usr/bin/env bash
# Read-only snapshot of the production host before the first V2 cutover. Run it on the Lightsail host
# as the operator, from a session opened with a temporary SSH certificate:
#
#   ssh ... 'sudo bash -s' < scripts/inspect-production.sh > production-snapshot.txt
#
# It changes nothing: no container, file or database writes. It prints environment variable NAMES and
# whether each is set, never values; image digests, file hashes, sizes, versions and counts. Review the
# output before sharing it, and do not commit it.
set -uo pipefail
# The script itself arrives on stdin (bash -s): every command that could read stdin gets /dev/null,
# or it would swallow the rest of the script.

config=/etc/breakground-release.json
state=/var/lib/breakground-release
section() { printf '\n## %s\n' "$*"; }

section "Host"
date -u +%Y-%m-%dT%H:%M:%SZ
uname -srm
uptime
df -h / /var/lib/docker 2>/dev/null
free -m

section "Release configuration ($config, paths and origin only)"
project=$(python3 -c 'import json; print(json.load(open("'"$config"'"))["project_dir"])')
python3 -c 'import json; c = json.load(open("'"$config"'")); print({k: c[k] for k in ("project_dir", "origin", "backup_file") if k in c})'
for file in active.json pending.json failed.json; do
  if [[ -f "$state/$file" ]]; then echo "$file:"; cat "$state/$file"; echo; else echo "$file: absent"; fi
done

section "Checkout ($project)"
git -C "$project" rev-parse HEAD 2>&1 < /dev/null | head -1
git -C "$project" rev-parse --is-bare-repository --git-dir 2>&1 < /dev/null | tr '\n' ' '; echo
sha256sum "$project/compose.production.yml" "$project/deploy/Caddyfile" "$project/deploy/limit-db-roles.sql" 2>/dev/null

compose=(docker compose --project-directory "$project" --env-file "$project/.env" -f "$project/compose.production.yml")
cexec() { "${compose[@]}" exec -T "$@" < /dev/null; }

section "Running containers and images"
"${compose[@]}" ps --format 'table {{.Service}}\t{{.State}}\t{{.Status}}'
for service in frontend backend gateway postgres; do
  id=$("${compose[@]}" ps -q "$service")
  [[ -n "$id" ]] || { echo "$service: not running"; continue; }
  docker inspect --format "$service image={{.Config.Image}} id={{.Image}} created={{.Created}} restarts={{.RestartCount}} revision={{index .Config.Labels \"org.opencontainers.image.revision\"}}" "$id"
done
echo "active.json images resolved to local image IDs:"
python3 - "$state/active.json" <<'PY'
import json, subprocess, sys
try:
    active = json.load(open(sys.argv[1]))
except OSError:
    sys.exit("  active.json missing")
for service, ref in active.get("images", {}).items():
    result = subprocess.run(["docker", "image", "inspect", "--format", "{{.Id}}", ref], capture_output=True, text=True)
    print(f"  {service}: {ref} -> {result.stdout.strip() or 'NOT PRESENT LOCALLY'}")
PY

section "Environment variable names in $project/.env (values are not printed)"
stat -c '%a %U:%G %n' "$project/.env"
awk -F= '/^[A-Za-z_][A-Za-z0-9_]*=/ { name = $1; value = substr($0, length($1) + 2); print name, (value == "" ? "empty" : "set") }' "$project/.env" | sort

section "Gateway (Caddy) configuration"
cexec gateway caddy version
cexec gateway sh -c 'sha256sum /etc/caddy/Caddyfile'
cexec gateway caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile 2>&1 | tail -1

section "PostgreSQL"
psql=(cexec postgres psql -X -U breakground -d breakground -At)
"${psql[@]}" -c 'select version()'
"${psql[@]}" -c "select 'database size', pg_size_pretty(pg_database_size('breakground'))"
"${psql[@]}" -c "select 'flyway max', max(version::int) from flyway_schema_history where success"
"${psql[@]}" -c "select 'flyway failed rows', count(*) from flyway_schema_history where not success"
"${psql[@]}" -c "select 'role', rolname, rolsuper, rolcanlogin from pg_roles where rolname like 'breakground%' order by 1, 2"
"${psql[@]}" -c "select 'table owner', tableowner, count(*) from pg_tables where schemaname = 'public' group by 2"
"${psql[@]}" -c "select 'rows', relname, n_live_tup from pg_stat_user_tables order by relname"
"${psql[@]}" -c "select 'connections', usename, count(*) from pg_stat_activity where datname = 'breakground' group by 2"
"${psql[@]}" -c "select 'open rooms now', count(*) from room"

section "Backups"
backup=$(python3 -c 'import json; print(json.load(open("'"$config"'")).get("backup_file", ""))')
if [[ -n "$backup" && -f "$backup" ]]; then
  stat -c '%y %s bytes %a %U %n' "$backup"
  "${compose[@]}" exec -T postgres pg_restore --list < "$backup" > /dev/null 2>&1 && echo "pg_restore --list: ok" || echo "pg_restore --list: FAILED"
fi
ls -la "$(dirname "${backup:-/nonexistent/x}")" 2>/dev/null | tail -10
systemctl list-timers --all 2>/dev/null | grep -iE 'backup|breakground|pg_dump' || echo "no backup timer found"
crontab -l 2>/dev/null | grep -iE 'backup|pg_dump' || echo "no root crontab backup entry"

section "Recent backend log errors (last 24h, messages only)"
"${compose[@]}" logs --since 24h backend 2>/dev/null | grep -cE ' ERROR ' | sed 's/^/ERROR lines: /'
