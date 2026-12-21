#!/bin/bash
# Records one 4K take of the voice demo: screen + the sandbox's sound (Maya and the spoken request).
source /home/user/scripts/env.sh 2>/dev/null; export DISPLAY=:99 NO_PROXY=127.0.0.1,localhost
OUT=${1:-/home/user/rec/take-4k.mp4}; RAW=${OUT%.mp4}.raw.nut; WAV=${WAV:-/home/user/mayatts/request-dash2.wav}
island() { /opt/node22/bin/node /home/user/tools/cdp-eval.mjs island "document.body.innerText" 2>/dev/null; }
nice -n 19 ffmpeg -loglevel error -y -thread_queue_size 1024 -f x11grab -framerate 15 -video_size 3840x2160 -i :99 \
  -thread_queue_size 1024 -f pulse -i fl.monitor -thread_queue_size 1024 -f pulse -i spk.monitor -filter_complex "[1:a][2:a]amix=inputs=2:normalize=0[a]" -map 0:v -map "[a]" -c:v rawvideo -pix_fmt yuv420p -c:a pcm_s16le "$RAW" &
FF=$!
sleep 3
(HOLD_MS=${HOLD_MS:-800} IDLE_MS=600000 /opt/node22/bin/node /home/user/tools/approve-cards.mjs > /tmp/approve.log 2>&1 &)
xdotool key ctrl+alt+space; sleep 1.5; paplay -d fl "$WAV"
sleep 15; start=$(date +%s)
while :; do
  s=$(island); [[ "$s" == *ready* ]] && break
  [ $(( $(date +%s) - start )) -gt 480 ] && break
  sleep 2
done
sleep 7
kill -INT $FF; wait $FF; pkill -f approve-cards.mjs
echo "raw kept: $RAW"
echo "take done"
