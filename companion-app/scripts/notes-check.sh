#!/bin/bash
# CI's check of taking notes on a real Mac: macOS speaks a sentence into a file (`say`), the built app captures
# what the Mac plays (ScreenCaptureKit system audio, the "Others" side of a call) while `afplay` plays it, and
# its on-device recognizer must hear it. The call is saved as a notes file, and no audio file may appear
# anywhere during the run (only text is kept).
#   scripts/notes-check.sh [dist/Companion.app]
# Passes when the words are heard and nothing but text was written; fails when they are not; is SKIPPED, with
# the reason as a warning, where the runner can't: no Screen & System Audio Recording for the app, no sound
# output to play through, or no on-device speech model.
set -euo pipefail
cd "$(dirname "$0")/.."
app="${1:-dist/Companion.app}"
said="can you send the draft by Friday"
work="$(mktemp -d)"
notes="$work/notes"
say -o "$work/said.aiff" "$said"
test -s "$work/said.aiff"
touch "$work/marker"
sleep 1

# Allowed once as a person would allow them (a runner has no one to ask), as scripts/voice-check.sh does for
# speech: speech recognition in the user's privacy database, Screen & System Audio Recording in the system's.
now="CAST(strftime('%s','now') AS INTEGER)"
grant() { # database, service
  sqlite3 "$1" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags, last_modified) VALUES ('$2', 'dev.friedliver.companion', 0, 2, 3, 1, 'UNUSED', 0, $now);"
}
grant "$HOME/Library/Application Support/com.apple.TCC/TCC.db" kTCCServiceSpeechRecognition 2>/dev/null && echo "speech recognition allowed for the app" || echo "could not allow speech recognition up front"
if sudo -n true 2>/dev/null; then
  sudo sqlite3 "/Library/Application Support/com.apple.TCC/TCC.db" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags, last_modified) VALUES ('kTCCServiceScreenCapture', 'dev.friedliver.companion', 0, 2, 3, 1, 'UNUSED', 0, $now);" 2>"$work/tcc.err" \
    && echo "screen & system audio recording allowed for the app" || echo "could not allow screen & system audio recording up front: $(cat "$work/tcc.err")"
fi
defaults write com.apple.assistant.support "Dictation Enabled" -bool true || true
echo "sound output: $(system_profiler SPAudioDataType 2>/dev/null | grep -E 'Default Output Device: Yes' -B6 | head -1 | sed 's/^ *//')"

open -W -n "$app" --args --notes-check "$work/said.aiff" --out "$work/notes.json" --expect "$said" --folder "$notes" || true
if [ ! -s "$work/notes.json" ]; then
  echo "open gave no result; running the app's binary directly"
  "$app/Contents/MacOS/Companion" --notes-check "$work/said.aiff" --out "$work/notes.json" --expect "$said" --folder "$notes" || true
fi
test -s "$work/notes.json" || { echo "::error::the notes check wrote no result"; exit 1; }
cat "$work/notes.json"; echo

# Nothing but text: no audio file anywhere it could have written, other than the sentence it was given.
fresh="$(find "$work" "${TMPDIR:-/tmp}" /private/tmp "$HOME/Library/Caches" "$HOME/Library/Application Support/Companion" -newer "$work/marker" -type f \
  \( -iname '*.wav' -o -iname '*.aif' -o -iname '*.aiff' -o -iname '*.aifc' -o -iname '*.caf' -o -iname '*.m4a' -o -iname '*.mp3' -o -iname '*.flac' -o -iname '*.pcm' -o -iname '*.raw' \) \
  ! -path "$work/said.aiff" 2>/dev/null || true)"
if [ -n "$fresh" ]; then echo "::error::audio files were written while taking notes:"; echo "$fresh"; exit 1; fi
echo "no audio files were written during the run"

status="$(jq -r .status "$work/notes.json")"
case "$status" in
  ok)
    heard="$(jq -r .transcript "$work/notes.json")"
    echo "played \"$said\"; the others' side heard \"$heard\""
    if [ "$(jq -r .heard "$work/notes.json")" != "true" ]; then echo "::error::the system audio was not heard as what was played (heard \"$heard\")"; exit 1; fi
    if [ "$(jq -r .labelled "$work/notes.json")" != "true" ]; then echo "::error::what the Mac played was not labelled Others"; exit 1; fi
    file="$(jq -r .file "$work/notes.json")"
    test -s "$file" || { echo "::error::no notes file"; exit 1; }
    grep -q "] Others: " "$file" || { echo "::error::the notes file has no Others transcript"; cat "$file"; exit 1; }
    grep -q "<details>" "$file" || { echo "::error::the transcript is not folded away"; exit 1; }
    echo "notes file: $(basename "$file")"; cat "$file"
    echo "notes check: passed, the other side of a call heard on the Mac itself"
    ;;
  skipped)
    reason="$(jq -r .reason "$work/notes.json")"
    echo "::warning title=Notes check skipped::$reason"
    echo "notes check: SKIPPED ($reason)"
    ;;
  *)
    echo "::error::notes check failed: $(jq -r .reason "$work/notes.json")"
    exit 1
    ;;
esac
