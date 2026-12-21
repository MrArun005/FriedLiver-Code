#!/bin/bash
# Runs one everyday chore by voice, uncut: resets the made-up files, plays the spoken request into the virtual mic,
# records the sound, and logs each agent step. Usage: run-chore.sh <name> [browser-start-url]
source /home/user/scripts/env.sh 2>/dev/null; export DISPLAY=:99 NO_PROXY=127.0.0.1,localhost
N=$1; URL=$2; OUT=/home/user/rec/chores; mkdir -p $OUT
island() { /opt/node22/bin/node /home/user/tools/cdp-eval.mjs island "document.body.innerText" 2>/dev/null; }
# Fresh made-up files.
printf "To do\n- Pay the water bill\n- Book car service\n- Return library books\n" > /root/Documents/todo.txt
cp /home/user/rec/chore-data/December-expenses.ods /root/Documents/
rm -rf /root/Documents/Bills /root/Documents/groceries.odt; cp /home/user/rec/chore-data/downloads/* /root/Downloads/ 2>/dev/null
for cls in falkon mousepad xfce4-terminal libreoffice soffice; do wmctrl -x -c "$cls" 2>/dev/null; done; sleep 2
pkill -x falkon; pkill -x mousepad; pkill -x xfce4-terminal; for i in 1 2 3 4 5 6; do pgrep -f soffice.bin >/dev/null || break; sleep 1; done; pgrep -f soffice.bin >/dev/null && echo "LibreOffice still open"
[ -n "$URL" ] && /home/user/scripts/open-dash.sh "$URL" >/dev/null && sleep 3
fl=$(wmctrl -lx | awk 'tolower($3) ~ /friedliver\.friedliver/ {print $1; exit}'); [ -n "$fl" ] && xdotool windowminimize "$(printf %d $fl)"
cp /home/user/demo-agent/chore-$N.json /home/user/demo-agent/script.json
: > /tmp/fox-steps.log
ffmpeg -loglevel error -y -f pulse -i fl.monitor -f pulse -i spk.monitor -filter_complex "[0:a][1:a]amix=inputs=2:normalize=0" $OUT/$N.wav &
FF=$!; sleep 1
(HOLD_MS=800 IDLE_MS=600000 /opt/node22/bin/node /home/user/tools/approve-cards.mjs > $OUT/$N-approve.log 2>&1 &)
T0=$(date +%s.%N)
xdotool key ctrl+alt+space; sleep 1.5; paplay -d fl /home/user/mayatts/chore-$N.wav
sleep 10; start=$(date +%s)
while :; do s=$(island); [[ "$s" == *ready* ]] && break; [ $(( $(date +%s) - start )) -gt 300 ] && { echo "timed out: $s"; break; }; sleep 1; done
sleep 3; kill -INT $FF; wait $FF; pkill -f approve-cards.mjs
cp /tmp/fox-steps.log $OUT/$N-steps.log
ffmpeg -loglevel error -y -f x11grab -video_size 3840x2160 -i :99 -frames:v 1 -vf scale=1280:720 $OUT/$N-end.png
ffmpeg -hide_banner -i $OUT/$N.wav -af "silencedetect=n=-40dB:d=0.6" -f null - 2>&1 | grep -oE "silence_(start|end): [0-9.]+" | tr '\n' ' ' > $OUT/$N-silence.txt
echo "T0 $T0" >> $OUT/$N-silence.txt
echo done $N
