#!/usr/bin/env bash
set -euo pipefail

: "${LIGHTSAIL_SSH_KEY:?Configure the dedicated deployment key}"
: "${LIGHTSAIL_KNOWN_HOSTS:?Configure the trusted server host key}"
if [[ ! "${LIGHTSAIL_HOST:-}" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ||
      ! "${RELEASE_RUN:-}" =~ ^[1-9][0-9]{0,19}$ ]]; then
  echo 'Expected a Lightsail host and a numeric GitHub release run ID.' >&2
  exit 2
fi

umask 077
ssh_dir="$(mktemp -d)"
trap 'rm -rf "$ssh_dir"' EXIT
printf '%s\n' "$LIGHTSAIL_SSH_KEY" > "$ssh_dir/key"
printf '%s\n' "$LIGHTSAIL_KNOWN_HOSTS" > "$ssh_dir/known_hosts"
unset LIGHTSAIL_SSH_KEY LIGHTSAIL_KNOWN_HOSTS

printf '%s\n' "$RELEASE_RUN" | ssh -F /dev/null -T -i "$ssh_dir/key" \
  -o BatchMode=yes -o IdentitiesOnly=yes -o IdentityAgent=none -o PreferredAuthentications=publickey \
  -o StrictHostKeyChecking=yes -o UpdateHostKeys=no \
  -o "UserKnownHostsFile=$ssh_dir/known_hosts" -o GlobalKnownHostsFile=/dev/null \
  -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
  "breakground-deploy@$LIGHTSAIL_HOST"
