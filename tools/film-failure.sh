#!/usr/bin/env bash
set -euo pipefail
export BITBOTH_IMAGE_KEY='' RAIBBIT_AI_KEY=''
bin="$(command -v node)"
empty="$(mktemp -d)"
RAIBBIT_DATA="$empty" PORT=48707 RAIBBIT_HOST=127.0.0.1 PATH="$empty" "$bin" server/index.mjs >"$empty/test.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
sleep .7
kill -0 "$pid"
node tools/film-failure.mjs
