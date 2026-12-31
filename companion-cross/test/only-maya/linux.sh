#!/bin/bash
# Only Maya is started, on Linux, end to end, with a real build that has patches/0250: she starts FriedLiver with no window;
# a spoken task is done in a real app; one that cannot be taken back waits for a click on the card under her, which a spoken
# yes does not give; FriedLiver is killed right after that click's step, comes back, says what it had done and may have
# done, and the same step asked for again waits on a card that says so. Her name, the words and her voice go through a sound
# device with no loudspeaker; the person's click is xdotool's. The agent is agent.mjs and the mail app paper-mail.py.
#   test/only-maya/linux.sh <folder of the built app> <out folder>
# ONLY_MAYA_PART=talk or =before runs talk.sh or before.sh instead, with all of this set up. It ends every Mousepad of its user:
# run it where nobody else has one, or with processes of its own (unshare --pid --fork --mount-proc).
# Needs: Xvfb openbox xdotool imagemagick pulseaudio dbus at-spi2-core python3-gi gir1.2-gtk-3.0 gir1.2-atspi-2.0 mousepad.
here=$(cd "$(dirname "$0")" && pwd)
if [ -z "$ONLY_MAYA_HOME" ]; then
  APP=$(cd "$1" && pwd); mkdir -p "$2"; OUT=$(cd "$2" && pwd); export APP OUT
  export ONLY_MAYA_HOME; ONLY_MAYA_HOME=$(mktemp -d)
  exec dbus-run-session "$0" 2> "$OUT/stderr.log"
fi
export HOME=$ONLY_MAYA_HOME XDG_CONFIG_HOME=$ONLY_MAYA_HOME/.config XDG_RUNTIME_DIR=$ONLY_MAYA_HOME/run XDG_DATA_HOME=$ONLY_MAYA_HOME/.local/share
export GTK_MODULES=gail:atk-bridge DISPLAY=${ONLY_MAYA_DISPLAY:-:94} CI=1 COMPANION_DEBUG=1 PULSE_SERVER=unix:$XDG_RUNTIME_DIR/p.sock
conf="$XDG_CONFIG_HOME/FriedLiver Companion"; link=$HOME/.friedliver/companion; journal=$HOME/.friedliver/journal
mkdir -p "$conf" "$HOME/data/User" "$XDG_DATA_HOME/applications" "$XDG_RUNTIME_DIR" "$HOME/bin"; chmod 700 "$XDG_RUNTIME_DIR"
[ -z "$WHISPER_MODELS" ] || cp -r "$WHISPER_MODELS" "$conf/whisper"
echo '{"setupDone":true,"wakeWord":true,"wakeSensitivity":"high","accurateSpeech":true,"hearing":"fast","speakReplies":true,"voice":"maya","autoUpdate":false}' > "$conf/settings.json"
cat > "$HOME/data/User/settings.json" <<J
{"friedliver.agents.claude.command":"$(command -v node)","friedliver.agents.claude.args":["$here/agent.mjs"],"friedliver.voice.agent":"claude","friedliver.system.enabled":true,"friedliver.system.appControl":"doit","security.workspace.trust.enabled":false,"update.mode":"none","telemetry.telemetryLevel":"off"}
J
PAPER_MAIL_LOG=$HOME/sent.log; export ONLY_MAYA_LOG=$OUT/agent.log; : > "$PAPER_MAIL_LOG"; : > "$ONLY_MAYA_LOG"
printf '[Desktop Entry]\nType=Application\nName=Paper Mail\nExec=/usr/bin/python3 %s/paper-mail.py %s\nTerminal=false\nCategories=Network;\n' "$here" "$PAPER_MAIL_LOG" > "$XDG_DATA_HOME/applications/paper-mail.desktop"
[ -z "$PYTHON_GI" ] || sed -i "s#/usr/bin/python3 #$PYTHON_GI #" "$XDG_DATA_HOME/applications/paper-mail.desktop"
# The app as Maya starts it, with folders of its own; its files are where she looks for them, beside the program.
ln -s "$APP/resources" "$HOME/bin/resources"
printf '#!/bin/bash\nexec "%s/friedliver" --no-sandbox "--user-data-dir=%s/data" "--extensions-dir=%s/ext" "$@"\n' "$APP" "$HOME" "$HOME" > "$HOME/bin/friedliver"; chmod +x "$HOME/bin/friedliver"
export COMPANION_FRIEDLIVER_BIN=$HOME/bin/friedliver

pids=()
end() { kill "${pids[@]}" 2>/dev/null; sleep 1; pkill -9 -f "$APP/friedliver"; pkill -f "$here/paper-mail.py"; pkill -u "$(id -u)" -f "^mousepad"; cp "$HOME/maya.log" "$PAPER_MAIL_LOG" "$OUT/" 2>/dev/null; cp -r "$HOME/data/logs" "$OUT/logs" 2>/dev/null; }
trap end EXIT
pulseaudio -n --daemonize=no --exit-idle-time=-1 --disable-shm=1 -L "module-native-protocol-unix auth-anonymous=1 socket=$XDG_RUNTIME_DIR/p.sock" -L "module-null-sink sink_name=room rate=48000" > "$OUT/pulse.log" 2>&1 & pids+=($!)
Xvfb "$DISPLAY" -screen 0 1600x1000x24 -nolisten tcp > /dev/null 2>&1 & pids+=($!)
for _ in $(seq 50); do xprop -root > /dev/null 2>&1 && break; sleep 0.1; done
openbox > /dev/null 2>&1 & pids+=($!); sleep 1
/usr/libexec/at-spi-bus-launcher --launch-immediately > /dev/null 2>&1 & pids+=($!); sleep 1
AT_SPI_BUS_ADDRESS=$(gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus --method org.a11y.Bus.GetAddress | sed "s/^('//;s/',)$//"); export AT_SPI_BUS_ADDRESS
xprop -root -f AT_SPI_BUS 8s -set AT_SPI_BUS "$AT_SPI_BUS_ADDRESS"
pactl set-default-sink room; pactl load-module module-remap-source master=room.monitor source_name=roommic source_properties=device.description=Mic > /dev/null; pactl set-default-source roommic

T0=$(date +%s%3N); bad=0
t() { echo "$(( $(date +%s%3N) - T0 )) ms: $*"; }
ok() { if eval "$2"; then t "ok   $1"; else t "BAD  $1"; echo "::error::only-maya: $1"; bad=$((bad + 1)); fi; }
shot() { import -window root "$OUT/$1.png"; }
wait_() { for _ in $(seq $(($1 * 10))); do eval "$2" && return 0; sleep 0.1; done; return 1; }
say() { paplay --device=room "$here/clips/$1.wav"; t "said: $1"; }
window() { xdotool search --onlyvisible --name FriedLiver 2>/dev/null | head -1; }
newest() { ls -t "$link"/voice-*.json 2>/dev/null | head -1; }
sent() { wc -l < "$PAPER_MAIL_LOG"; }
sends() { grep -c 'call system_ui_act' "$ONLY_MAYA_LOG"; }
spoke() { grep -c "maya says: .*$1" "$HOME/maya.log"; }
procs() { pgrep -f "$APP/friedliver" || true; pgrep -f "electron/dist/electron" || true; }
ticks() { for p in $(procs); do sed 's/.*) //' "/proc/$p/stat" 2>/dev/null; done | awk '{t+=$12+$13} END {print t+0}'; }
idle() { a=$(ticks); sleep "$1"; b=$(ticks); t "idle for $1 s: $(( (b - a) * 100 / $(getconf CLK_TCK) / $1 )) % of a core, $(for p in $(procs); do awk '/^Pss:/{print $2}' "/proc/$p/smaps_rollup" 2>/dev/null; done | awk '{m+=$1} END {printf "%d", m/1024}') MB, what they share counted once"; }
card() { wait_ 30 '[ -n "$(window)" ]' && sleep 3; }
allow() { eval "$(xdotool getwindowgeometry --shell "$(window)")"; at=$(node "$here/allow.js" "$X" "$Y" "$WIDTH" "$HEIGHT"); t "clicks Allow at ${at:-nowhere}"; [ -n "$at" ] && xdotool mousemove $at click 1; }

cd "$here/../.." || exit 1
[ -z "$ONLY_MAYA_PART" ] || { . "$here/$ONLY_MAYA_PART.sh"; exit; }
"$(node -p "require('electron')")" . --no-sandbox > >(while IFS= read -r l; do echo "$(( $(date +%s%3N) - T0 )) $l"; done > "$HOME/maya.log") 2>&1 & pids+=($!)
ok "FriedLiver listens" "wait_ 60 '[ -n \"\$(newest)\" ]'"; first=$(newest)
ok "whisper is ready" "wait_ 120 'grep -q \"companion-mic): open\" \"\$HOME/maya.log\"'"; sleep 10
ok "no window" '[ -z "$(window)" ]'; shot 1-behind; sleep 20; idle 20

say note
ok "the note is written" "wait_ 30 'grep -q \"said system_ui_type .*Typed 16\" \"\$ONLY_MAYA_LOG\"'"; sleep 2; shot 2-note
ok "still no window" '[ -z "$(window)" ]'; sleep 8

say report
ok "the send waits on a card under her" "wait_ 40 '[ \"\$(sends)\" = 1 ]' && card"; shot 3-card
ok "nothing sent yet, and she says that it needs a click" '[ "$(sent)" = 0 ] && [ "$(spoke "needs your click")" = 1 ]'; sleep 4
say yes; sleep 8
ok "a spoken yes sends nothing" '[ "$(sent)" = 0 ] && [ -n "$(window)" ]'; shot 4-yes
allow
ok "the click sends it, once" "wait_ 15 '[ \"\$(sent)\" = 1 ]'"
ok "the card's window closes" "wait_ 15 '[ -z \"\$(window)\" ]'"; sleep 10

say invoice
ok "the second send waits on a card" "wait_ 40 '[ \"\$(sends)\" = 2 ]' && card"
allow
ok "sent" "wait_ 15 '[ \"\$(sent)\" = 2 ]'"
pkill -9 -f "$APP/friedliver"; t "FriedLiver killed"
ok "it was written down before it was done" 'grep -q "\"t\":\"begin\".*Send.*\"final\":true" "$journal"/work-*.jsonl'
ok "it is back" "wait_ 40 '[ -n \"\$(newest)\" ] && [ \"\$(newest)\" != \"$first\" ]'"
ok "with no window" '[ -z "$(window)" ]'
ok "she says what may have gone through" "wait_ 15 '[ \"\$(spoke \"This may have gone through\")\" = 1 ]'"; shot 5-back; sleep 15
ok "nothing was sent again" '[ "$(sent)" = 2 ]'

say invoice
ok "asked for again, it waits on a card" "wait_ 40 '[ \"\$(sends)\" = 3 ]' && card"; shot 6-again
ok "not sent without a click" '[ "$(sent)" = 2 ]'
# Long enough for the app to have remembered which windows it has: the card's must not come back without its card.
sleep 65; again=$(newest); pkill -9 -f "$APP/friedliver"; t "FriedLiver killed, a minute into the card"
ok "it is back again" "wait_ 40 '[ -n \"\$(newest)\" ] && [ \"\$(newest)\" != \"$again\" ]'"; sleep 6
ok "again with no window" '[ -z "$(window)" ]'; shot 7-back
ok "still nothing sent" '[ "$(sent)" = 2 ]'
grep -o "maya says: .*" "$HOME/maya.log"
t "$bad wrong"; [ "$bad" = 0 ]
