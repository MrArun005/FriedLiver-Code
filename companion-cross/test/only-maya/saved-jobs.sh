#!/bin/bash
# Saved jobs end to end on Linux, in a real build with patches/0250 (saved-jobs.js says what is checked). It runs with
# processes, a display and a home of its own, so that it ends no program of anyone else's.
#   test/only-maya/saved-jobs.sh <folder of the built app> <out folder>      (root, or a user who may unshare)
# Needs: Xvfb openbox xdotool imagemagick dbus at-spi2-core python3-gi gir1.2-gtk-3.0 gir1.2-atspi-2.0.
here=$(cd "$(dirname "$0")" && pwd)
if [ -z "$JOBS_HOME" ]; then
  APP=$(cd "$1" && pwd); mkdir -p "$2"; OUT=$(cd "$2" && pwd); JOBS_HOME=$(mktemp -d); export APP OUT JOBS_HOME
  exec unshare --pid --fork --mount-proc --kill-child dbus-run-session "$0"
fi
export HOME=$JOBS_HOME XDG_CONFIG_HOME=$JOBS_HOME/.config XDG_RUNTIME_DIR=$JOBS_HOME/run XDG_DATA_HOME=$JOBS_HOME/.local/share
export GTK_MODULES=gail:atk-bridge DISPLAY=${JOBS_DISPLAY:-:94} CI=1 ONLY_MAYA_LOG=$OUT/agent.log
mkdir -p "$HOME/data/User/globalStorage" "$XDG_DATA_HOME/applications" "$XDG_RUNTIME_DIR" "$HOME/bin"; chmod 700 "$XDG_RUNTIME_DIR"; : > "$ONLY_MAYA_LOG"
cat > "$HOME/data/User/settings.json" <<J
{"friedliver.agents.claude.command":"$(command -v node)","friedliver.agents.claude.args":["$here/agent.mjs"],"friedliver.voice.agent":"claude","friedliver.system.enabled":true,"friedliver.system.fullAutoAllowed":true,"friedliver.system.handsFree":true,"security.workspace.trust.enabled":false,"update.mode":"none","telemetry.telemetryLevel":"off"}
J
# Full auto as its person confirmed it: this profile is the test's own (shared/session.ts, FULL_AUTO_WORDING).
python3 -c 'import sqlite3, sys; d = sqlite3.connect(sys.argv[1]); d.execute("CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)"); d.execute("INSERT INTO ItemTable VALUES (?, ?)", ("friedliver.friedliver-agents", "{\"friedliver.fullAuto.agreed\":2}")); d.commit()' "$HOME/data/User/globalStorage/state.vscdb"
printf '[Desktop Entry]\nType=Application\nName=Paper Form\nExec=%s %s/paper-form.py %s/kind %s/form.log\nTerminal=false\nCategories=Office;\n' "${PYTHON_GI:-/usr/bin/python3}" "$here" "$HOME" "$HOME" > "$XDG_DATA_HOME/applications/paper-form.desktop"
printf '#!/bin/bash\nexec "%s/friedliver" --no-sandbox "--user-data-dir=%s/data" "--extensions-dir=%s/ext" "$@"\n' "$APP" "$HOME" "$HOME" > "$HOME/bin/friedliver"; chmod +x "$HOME/bin/friedliver"
rm -f "/tmp/.X${DISPLAY#:}-lock" "/tmp/.X11-unix/X${DISPLAY#:}" # an ended run's: its number may be anyone's
Xvfb "$DISPLAY" -screen 0 1600x1000x24 -nolisten tcp > /dev/null 2>&1 &
for _ in $(seq 50); do xprop -root > /dev/null 2>&1 && break; sleep 0.1; done
openbox > /dev/null 2>&1 & sleep 1
/usr/libexec/at-spi-bus-launcher --launch-immediately > /dev/null 2>&1 & sleep 1
AT_SPI_BUS_ADDRESS=$(gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus --method org.a11y.Bus.GetAddress | sed "s/^('//;s/',)$//"); export AT_SPI_BUS_ADDRESS
xprop -root -f AT_SPI_BUS 8s -set AT_SPI_BUS "$AT_SPI_BUS_ADDRESS"
node "$here/saved-jobs.js" "$HOME/bin/friedliver" "$OUT"; code=$?
cp -r "$HOME/data/logs" "$OUT/logs" 2>/dev/null
exit $code
