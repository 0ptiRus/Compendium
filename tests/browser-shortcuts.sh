#!/usr/bin/env bash
# Run from a checkout with npm dependencies installed. No real library is opened.
set -euo pipefail
cd "$(dirname "$0")/.."
chrome=${CHROME_BIN:-chromium}
port=${COMPENDIUM_TEST_PORT:-47131}
scratch=$(mktemp -d "${TMPDIR:-/tmp}/compendium-keys.XXXXXX")
./node_modules/.bin/vite --host 127.0.0.1 --port "$port" --strictPort >"$scratch/vite.log" 2>&1 &
server=$!
cleanup() { kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; rm -rf -- "$scratch"; }
trap cleanup EXIT
fixture=${1:-keyboard-shortcuts.html}
url="http://127.0.0.1:$port/tests/$fixture"
for ((i=0;i<60;i++)); do
  kill -0 "$server" 2>/dev/null || { awk '{print}' "$scratch/vite.log"; exit 1; }
  if curl -q --fail --silent "$url" >/dev/null; then break; fi
  sleep .2
done
"$chrome" --headless --disable-gpu --disable-background-networking --no-first-run \
  --user-data-dir="$scratch/chrome" --window-size="${COMPENDIUM_TEST_WINDOW:-1280,920}" --virtual-time-budget=7000 \
  --dump-dom "$url" > "$scratch/dom.html" 2> "$scratch/chrome.log" || { awk '{print}' "$scratch/chrome.log"; exit 1; }
awk '/^<pre id="result">/{print; if(/>PASS:/) ok=1} END{exit !ok}' "$scratch/dom.html"
