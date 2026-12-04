#!/usr/bin/env bash
# Builds this repository's server and starts it in the background as a hub for the hub flow,
# on port 8080 of this machine, with a fixed set-up code and mDNS off unless E2E_HUB_MDNS=on. Its log goes to
# $E2E_OUT/hub.log. Waits until it answers.
#
#   E2E_OUT=/tmp/e2e bash apps/pos/e2e/scripts/hub.sh
set -euo pipefail

root=$(cd "$(dirname "$0")/../../../.." && pwd)
out=${E2E_OUT:-$root/apps/pos/.e2e}
mkdir -p "$out"
data=$(mktemp -d)

pnpm --dir "$root" --filter @openkedai/server build
PORT=8080 \
  OPENKEDAI_HOST=0.0.0.0 \
  OPENKEDAI_DATA_DIR="$data" \
  OPENKEDAI_SETUP_CODE="${E2E_HUB_SETUP_CODE:-E2EH-2345}" \
  OPENKEDAI_HUB_NAME="E2E hub" \
  OPENKEDAI_MDNS="${E2E_HUB_MDNS:-off}" \
  nohup node "$root/apps/server/dist/main.js" >"$out/hub.log" 2>&1 &

for _ in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:8080/health >/dev/null 2>&1; then
    echo "Hub is up on port 8080"
    exit 0
  fi
  sleep 1
done
echo "The hub didn't start:"
cat "$out/hub.log"
exit 1
