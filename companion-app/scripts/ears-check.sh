#!/bin/bash
# CI's check of "stop", "wait", "go on" and the mute control in the real app, on a real Mac, with no microphone: spoken
# clips go in where the microphone's sound would (COMPANION_EARS_FEED), a stand-in FriedLiver listens on the voice link and
# notes when each line arrives. What it cannot show is the microphone, the room and macOS's echo cancelling.
#   scripts/ears-check.sh dist/Companion.app
set -euo pipefail
cd "$(dirname "$0")/.."
app="$1"
test -f "$app/Contents/Resources/keywords/libsherpa-onnx-c-api.dylib" || { echo "::error::the small recognizer is not in the app"; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
db="$HOME/Library/Application Support/com.apple.TCC/TCC.db"
for service in kTCCServiceSpeechRecognition kTCCServiceMicrophone; do
  sqlite3 "$db" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags, last_modified) VALUES ('$service', 'dev.friedliver.companion', 0, 2, 3, 1, 'UNUSED', 0, CAST(strftime('%s','now') AS INTEGER));" 2>/dev/null || echo "could not allow $service up front"
done
echo "sound devices:"; system_profiler SPAudioDataType 2>/dev/null | grep -E '^ {8}[^ ]|Default|Input' || echo "none"
open -W -n "$app" --args --ears-mic-check --out "$work/mic.json" || true
[ -s "$work/mic.json" ] || "$app/Contents/MacOS/Companion" --ears-mic-check --out "$work/mic.json" || true
cat "$work/mic.json" 2>/dev/null || echo "::warning::no answer about the microphone"
echo
python3 scripts/ears-check.py "$app" ../companion-cross/test/fixtures/keywords
