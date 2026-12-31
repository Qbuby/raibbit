#!/usr/bin/env bash
set -euo pipefail
export BITBOTH_IMAGE_KEY='' RAIBBIT_AI_KEY=''
export PORT=48705 RAIBBIT_HOST=127.0.0.1 RAIBBIT_DATA="$(mktemp -d)" RAIBBIT_AI_KEY='' TAVILY_API_KEY=''
export CHROMIUM_BIN="${CHROMIUM_BIN:-/usr/bin/chromium}" FILM_OUT="$RAIBBIT_DATA"
node tools/story-check.mjs
node server/index.mjs >"$FILM_OUT/quick.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
sleep 1
kill -0 "$pid"
echo "QA output: $RAIBBIT_DATA"
python3 tools/film-quick.py
node tools/film-recover.mjs
