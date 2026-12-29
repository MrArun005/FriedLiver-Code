#!/bin/bash
# bash run.sh steps | race | slow | plan      (Linux, on a virtual screen: your own desktop is not touched)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd); . "$HERE/config.env"; WHAT=${1:?steps, race, slow or plan}
mkdir -p "$WORK"; rm -f "$WORK"/cmd.json "$WORK"/state.json; PIDS=()
stop() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done; }; trap stop EXIT
EXT="$FRIEDLIVER_REPO/extensions/friedliver-agents"
export N NS WORK NOCA_PYTHON DISPLAY="$BENCH_DISPLAY" GNOME_ACCESSIBILITY=1 NO_AT_BRIDGE=0 GTK_MODULES=gail:atk-bridge XDG_SESSION_TYPE=x11
export OUT="$WORK/rows.json" FL_BIN="$EXT/bin" NOCA_URL="https://localhost:$NOCA_PORT"
sh "$EXT/native/linux/install.sh" >/dev/null
Xvfb "$DISPLAY" -screen 0 "$SCREEN" -nolisten tcp >"$WORK/xvfb.log" 2>&1 & PIDS+=($!); sleep 1.5
eval "$(dbus-launch --sh-syntax)"; PIDS+=("$DBUS_SESSION_BUS_PID")
for l in /usr/libexec/at-spi-bus-launcher /usr/lib/at-spi2-core/at-spi-bus-launcher; do [ -x "$l" ] && { "$l" --launch-immediately >"$WORK/atspi.log" 2>&1 & PIDS+=($!); break; }; done
openbox >"$WORK/openbox.log" 2>&1 & PIDS+=($!); sleep 1.5
if [ "$WHAT" = race ]; then
  C="$WORK/cred"; mkdir -p "$C"; chmod 700 "$C"
  (umask 077; openssl req -x509 -newkey rsa:3072 -noenc -sha256 -days 2 -keyout "$C/key.pem" -out "$C/cert.pem" -subj /CN=localhost -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' -addext 'basicConstraints=critical,CA:FALSE' -addext 'extendedKeyUsage=serverAuth' 2>/dev/null; openssl rand -hex 32 >"$C/token")
  export NOCA_SERVICE_AUTH_TOKEN_FILE="$C/token" NOCA_SERVICE_TLS_CERT_FILE="$C/cert.pem" NOCA_SERVICE_TLS_KEY_FILE="$C/key.pem" NOCA_SERVICE_TLS_CA_FILE="$C/cert.pem" COMPUTER_INTERACTION_HOST=127.0.0.1 COMPUTER_INTERACTION_PORT="$NOCA_PORT"
  (cd "$NOCA_REPO/controllers" && exec "$NOCA_PYTHON" -m computer_controller.run_server) >"$WORK/noca.log" 2>&1 & PIDS+=($!)
fi
echo '{"title":"Probe"}' >"$WORK/config.json"
"$GI_PYTHON" "$HERE/fixture.py" "$WORK" >"$WORK/fixture.log" 2>&1 & PIDS+=($!); sleep 7
SRC=$WHAT; [ "$WHAT" = steps ] && SRC=race
sed "s#FRIEDLIVER_SRC#$EXT/src#" "$HERE/$SRC.ts" >"$WORK/$WHAT.ts"
npx --yes esbuild "$WORK/$WHAT.ts" --bundle --platform=node --outfile="$WORK/$WHAT.js" --log-level=error
node "$WORK/$WHAT.js"
