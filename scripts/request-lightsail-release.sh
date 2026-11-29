#!/usr/bin/env bash
set -euo pipefail

if [[ ! "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ || ! "$RELEASE_RUN" =~ ^[1-9][0-9]*$ ||
      ! "$SSM_MANAGED_NODE" =~ ^mi-[a-f0-9]+$ ]]; then
  echo 'Expected a full SHA, a numeric release run and a Lightsail managed node ID.' >&2
  exit 2
fi
: "${AWS_ACCESS_KEY_ID:?Missing production AWS access key}"
: "${AWS_SECRET_ACCESS_KEY:?Missing production AWS secret key}"

parameters="$(jq -cn --arg sha "$RELEASE_SHA" --arg run "$RELEASE_RUN" '{ReleaseSha:[$sha],ReleaseRun:[$run]}')"
command_id="$(aws ssm send-command \
  --document-name Breakground-DeployApprovedRelease \
  --document-version 1 \
  --instance-ids "$SSM_MANAGED_NODE" \
  --parameters "$parameters" \
  --timeout-seconds 60 \
  --query 'Command.CommandId' --output text)"
[[ "$command_id" =~ ^[0-9a-f-]{36}$ ]]
printf 'SSM command %s for release %s\n' "$command_id" "$RELEASE_SHA"

deadline=$((SECONDS + 1380))
while (( SECONDS < deadline )); do
  if ! response="$(aws ssm get-command-invocation --command-id "$command_id" \
      --instance-id "$SSM_MANAGED_NODE" --query Status --output text 2>&1)"; then
    if [[ "$response" != *InvocationDoesNotExist* ]]; then
      printf 'Could not read status for SSM command %s. Inspect it before retrying.\n' "$command_id" >&2
      exit 1
    fi
  else
    case "$response" in
      Success) echo 'Deployment command completed successfully.'; exit 0 ;;
      Pending|InProgress|Delayed|Cancelling) ;;
      *) printf 'Deployment command %s ended with status %s.\n' "$command_id" "$response" >&2; exit 1 ;;
    esac
  fi
  sleep 5
done

printf 'Timed out waiting for SSM command %s. Inspect its state before retrying.\n' "$command_id" >&2
exit 1
