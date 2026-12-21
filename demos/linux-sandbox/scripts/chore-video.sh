#!/bin/bash
# Records one everyday chore by voice as an uncut 4K video (sandbox only, made-up data).
# Usage: chore-video.sh <name> [browser-start-url]. MAX_S caps a stuck run; FPS sets the frame rate.
source /home/user/scripts/env.sh 2>/dev/null; export DISPLAY=:99 NO_PROXY=127.0.0.1,localhost
N=$1; URL=$2; OUT=/home/user/rec/chores; MAX_S=${MAX_S:-150}; FPS=${FPS:-15}; mkdir -p $OUT
island() { /opt/node22/bin/node /home/user/tools/cdp-eval.mjs island "document.body.innerText" 2>/dev/null; }
flwin() { wmctrl -lx | awk 'tolower($3) ~ /friedliver\.friedliver/ {print $1; exit}'; }
printf "To do\n- Pay the water bill\n- Book car service\n- Return library books\n" > /root/Documents/todo.txt
cp /home/user/rec/chore-data/December-expenses.ods /root/Documents/
rm -rf /root/Documents/Bills /root/Documents/groceries.odt; cp /home/user/rec/chore-data/downloads/* /root/Downloads/ 2>/dev/null
for cls in falkon mousepad xfce4-terminal libreoffice soffice; do wmctrl -x -c "$cls" 2>/dev/null; done; sleep 2
pkill -x falkon; pkill -x mousepad; pkill -x xfce4-terminal; for i in 1 2 3 4 5 6; do pgrep -f soffice.bin >/dev/null || break; sleep 1; done
[ -n "$URL" ] && /home/user/scripts/open-dash.sh "$URL" >/dev/null && sleep 3
w=$(flwin); [ -n "$w" ] && xdotool windowminimize $((w))
cp /home/user/demo-agent/chore-$N.json /home/user/demo-agent/script.json; : > /tmp/fox-steps.log
RAW=$OUT/$N.raw.nut
nice -n 19 ffmpeg -loglevel error -y -thread_queue_size 1024 -f x11grab -framerate $FPS -video_size 3840x2160 -i :99 \
  -thread_queue_size 1024 -f pulse -i fl.monitor -thread_queue_size 1024 -f pulse -i spk.monitor -filter_complex "[1:a][2:a]amix=inputs=2:normalize=0[a]" \
  -map 0:v -map "[a]" -c:v rawvideo -pix_fmt yuv420p -c:a pcm_s16le "$RAW" &
FF=$!; sleep 2
: > $OUT/$N-approve.log
xdotool key ctrl+alt+space; sleep 1.5; paplay -d fl /home/user/mayatts/chore-$N.wav
start=$(date +%s); since=0
while :; do
  s=$(island); el=$(( $(date +%s) - start ))
  if [[ "$s" == *"needs you"* ]]; then
    [ $since -eq 0 ] && since=$(date +%s%N)
    if [ $(( ($(date +%s%N) - since) / 1000000 )) -ge 800 ]; then
      # Allow once, also when the card waits in a chat that is not in front ("Show" first).
      w=$(flwin); wmctrl -i -a $w; sleep 1.2; xdotool mousemove 3070 1608 click 1; sleep 0.8; xdotool key --window $((w)) Return
      echo "$(date +%T) allowed: $s" >> $OUT/$N-approve.log; sleep 0.8; xdotool windowminimize $((w)); sleep 0.9; xdotool windowminimize $((w)); since=0
    fi
  else since=0; fi
  [ $el -gt 8 ] && [[ "$s" == *ready* ]] && break
  [ $el -gt $MAX_S ] && { echo "capped at ${MAX_S}s: $s" | tee -a $OUT/$N-approve.log; break; }
  sleep 0.4
done
sleep 4; kill -INT $FF; wait $FF
cp /tmp/fox-steps.log $OUT/$N-steps.log
echo "recorded $N"
