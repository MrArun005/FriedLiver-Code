#!/bin/bash
# Looks at a built Maya.app on a real Mac: pictures of every page into the folder given, then the app itself started as a
# person starts it, and its engine asked for one thing that needs no model.
set -euo pipefail
cd "$(dirname "$0")/.."
shots="$1"
mkdir -p "$shots"
app="$PWD/dist/Maya.app"
for page in rest-dark listening-dark type-dark busy-dark said-dark needs-dark idle-dark working-dark done-dark pay-dark question-dark settings-dark models-dark welcome-dark held-dark done-light pay-light settings-light; do
  "$app/Contents/MacOS/Maya" --picture "$page" & p=$!
  sleep 2.5
  kill -0 "$p" || { echo "::error::$page ended by itself"; exit 1; }
  screencapture -x "$shots/$page.png"
  kill "$p"; wait "$p" 2>/dev/null || true
done

# Her own voice, fetched and loaded; the second time it is there already.
"$app/Contents/MacOS/Maya" --voice
"$app/Contents/MacOS/Maya" --voice
# The second voice of a demo.
"$app/Contents/MacOS/Maya" --guest

open "$app"
for _ in $(seq 20); do pgrep -f "Resources/engine/dist/maya.js" >/dev/null && break; sleep 0.5; done
sleep 2
screencapture -x "$shots/started.png"
pid=$(pgrep -x Maya); engine=$(pgrep -f "Resources/engine/dist/maya.js")
echo "window $(ps -o rss= -p "$pid") KB, engine $(ps -o rss= -p "$engine") KB"
osascript -e 'quit app "Maya"' || kill "$pid"
for _ in $(seq 20); do pgrep -f "Resources/engine/dist/maya.js" >/dev/null || break; sleep 0.5; done
if pgrep -f "Resources/engine/dist/maya.js"; then echo "::error::her engine stayed after she quit"; exit 1; fi

data=$(mktemp -d)
node scripts/ask.mjs "$app/Contents/Resources/engine" "open TextEdit" "$data"
for _ in $(seq 10); do pgrep -x TextEdit >/dev/null && break; sleep 0.5; done
pgrep -x TextEdit || { echo "::error::TextEdit did not open"; exit 1; }
# Her log of that: a row to the request, with its step and its times.
cat "$data/logs/requests.csv"
grep -q "open TextEdit,,done" "$data/logs/requests.csv" || { echo "::error::the request is not in her log"; exit 1; }
