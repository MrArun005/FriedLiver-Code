#!/usr/bin/env bash
# A room with an echo, of PulseAudio's: what is played is what the microphone hears (a plain source, as a real one is).
#   test/voice/room.sh
set -euo pipefail
pulseaudio --check 2> /dev/null || pulseaudio --start --exit-idle-time=-1 --disallow-exit -n -L module-native-protocol-unix -L "module-null-sink sink_name=room" -L "module-remap-source master=room.monitor source_name=mic"
pactl set-default-sink room
pactl set-default-source mic
pactl info | grep -E 'Default (Sink|Source)'
