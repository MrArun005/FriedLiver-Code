#!/bin/bash
# Opens Falkon on the demo dashboard, scaled for the 4K desktop, and maximizes it.
source /home/user/scripts/env.sh 2>/dev/null; export DISPLAY=:99
URL=${1:-http://localhost:8080/dash/}; [ -z "$1" ] && URL=http://localhost:8080/dash/
env QT_SCALE_FACTOR=2 QTWEBENGINE_DISABLE_SANDBOX=1 QT_LINUX_ACCESSIBILITY_ALWAYS_ON=1 \
  QTWEBENGINE_CHROMIUM_FLAGS="--no-sandbox --disable-gpu" setsid falkon "$URL" >/tmp/falkon.log 2>&1 < /dev/null &
for i in $(seq 1 30); do w=$(wmctrl -lx | awk 'tolower($3) ~ /falkon/ {print $1; exit}'); [ -n "$w" ] && break; sleep 0.5; done
sleep 1; wmctrl -i -r "$w" -b add,maximized_vert,maximized_horz; wmctrl -i -a "$w"; echo "falkon $w"
