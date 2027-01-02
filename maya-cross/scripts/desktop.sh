#!/usr/bin/env bash
# Runs a check on a desktop: on Linux a screen, a window manager and a session bus of its own; on Windows the runner's.
#   scripts/desktop.sh <command…>
set -euo pipefail
if [ "$(uname -s)" != Linux ]; then exec "$@"; fi
exec xvfb-run -a -s "-screen 0 1280x900x24" dbus-run-session -- bash -c 'openbox > /dev/null 2>&1 & sleep 1; xsetroot -solid "#4a6ea0"; "$@"' desktop "$@"
