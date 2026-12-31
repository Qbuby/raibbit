#!/usr/bin/env bash
# Run from the repository root, with disposable data. Requires an existing PNG plate.
export BITBOTH_IMAGE_KEY='' RAIBBIT_AI_KEY=''
set -euo pipefail
: "${PLATE:?Provide an absolute test PNG path in PLATE}"
: "${CHROMIUM_BIN:=/usr/bin/chromium}"
export CHROMIUM_BIN
node tools/film-check.mjs
export PORT=48705 RAIBBIT_DATA="$(mktemp -d)" RAIBBIT_AI_KEY=fixture RAIBBIT_AI_BASE=http://127.0.0.1:48706/v1 FIXTURE_AI=1 RAIBBIT_HOST=127.0.0.1
export FILM_OUT="$RAIBBIT_DATA"
node tools/film-mock.mjs &
mock=$!
node server/index.mjs >"$RAIBBIT_DATA/run.log" 2>&1 &
pid=$!
trap 'kill "$pid" "$mock" 2>/dev/null || true' EXIT
sleep 1
kill -0 "$pid" "$mock"
echo "QA output: $RAIBBIT_DATA"
python3 tools/film-browser.py
