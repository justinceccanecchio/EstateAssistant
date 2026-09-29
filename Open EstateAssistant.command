#!/bin/bash
# Double-click to start EstateAssistant and open it in your browser.
# Keep this window open while you use the site; close it (or press Control+C) to stop.
cd "$(dirname "$0")" || exit 1
URL="http://localhost:3000"

if curl -s -o /dev/null "$URL"; then
  echo "EstateAssistant is already running. Opening $URL"
  open "$URL"
  exit 0
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js isn't installed. Get it from https://nodejs.org (LTS), then double-click this file again."
  read -r -p "Press Return to close."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "First run: installing (this takes a minute)…"
  npm install || { read -r -p "Install failed. Press Return to close."; exit 1; }
fi

echo "Starting EstateAssistant…"
npm run dev -- --port 3000 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT

# Wait until the site answers, then open it.
for _ in $(seq 1 90); do
  if curl -s -o /dev/null "$URL"; then open "$URL"; break; fi
  sleep 1
done

echo ""
echo "EstateAssistant is running at $URL — keep this window open while you use it."
wait $SERVER
