#!/bin/bash
# Resets the sandbox desktop before a demo take. Closes windows through the window manager only, so no key press can
# reach another app.
source /home/user/scripts/env.sh 2>/dev/null; export DISPLAY=:99
for i in 1 2 3; do
  for cls in falkon mousepad xfce4-terminal; do wmctrl -x -c "$cls" 2>/dev/null; done
  sleep 1.5
done
pkill -f "vite.*5174" 2>/dev/null
for app in falkon mousepad xfce4-terminal; do pkill -x "$app" 2>/dev/null; done
rm -rf /home/user/ws/demo-proj/snake-game
find /root/.config/falkon -name session.dat -delete 2>/dev/null
rm -f /tmp/wwrap.out /tmp/vite-snake.log
fl=$(wmctrl -lx | awk 'tolower($3) ~ /friedliver/ && tolower($3) !~ /companion/ {print $1; exit}')
[ -n "$fl" ] && xdotool windowminimize "$(printf %d "$fl")"
echo "reset done (FriedLiver window: ${fl:-none})"
