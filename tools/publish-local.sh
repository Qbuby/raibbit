#!/usr/bin/env bash
# Entirely disposable accounts and ledger. No real provider tokens.
set -euo pipefail
export PORT=48709 RAIBBIT_DATA="$(mktemp -d)" RAIBBIT_AI_KEY='' TAVILY_API_KEY='' RAIBBIT_HOST=127.0.0.1 RAIBBIT_CAN_RECONCILE=1
export CHROMIUM_BIN="${CHROMIUM_BIN:-/usr/bin/chromium}"
BITBOTH_IMAGE_KEY=local-test-fixture BITBOTH_IMAGE_REGION=cn RAIBBIT_AI_BASE=https://api.minimaxi.com/v1 BITBOTH_IMAGE_MODEL=MiniMax-H3-Image NODE_OPTIONS="--import=./tools/minimax-fixture.mjs" node server/index.mjs >"$RAIBBIT_DATA/test.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
sleep 1
kill -0 "$pid"
echo "Output: $RAIBBIT_DATA"
python3 tools/publish-browser.py
