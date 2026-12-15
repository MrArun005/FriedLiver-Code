#!/bin/bash
# CI's check of voice on a real Mac: macOS speaks a sentence into a file (`say`), and the built app's own
# recognizer must hear it on the Mac alone (on-device recognition required; the file never leaves the runner).
#   scripts/voice-check.sh [dist/Companion.app]
# Passes when the words are heard (3 in 4 of them, and "TextEdit" spelled as one word, as the recognizer is told
# through contextualStrings); fails when they are not or recognition errs; is SKIPPED, with the reason
# as a warning on the run, when the runner has no on-device speech model or cannot allow speech recognition.
set -euo pipefail
cd "$(dirname "$0")/.."
app="${1:-dist/Companion.app}"
said="open TextEdit and type hello"
work="$(mktemp -d)"
say -o "$work/said.aiff" "$said"
test -s "$work/said.aiff"

# Speech recognition for the Companion, allowed once as a person would allow it (a runner has no one to ask).
# Runner images allow writing the user's privacy database; where it is refused, the check reports why it skipped.
db="$HOME/Library/Application Support/com.apple.TCC/TCC.db"
if sqlite3 "$db" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags, last_modified) VALUES ('kTCCServiceSpeechRecognition', 'dev.friedliver.companion', 0, 2, 3, 1, 'UNUSED', 0, CAST(strftime('%s','now') AS INTEGER));" 2>"$work/tcc.err"; then
  echo "speech recognition allowed for dev.friedliver.companion in the user's privacy database"
else
  echo "could not allow speech recognition up front: $(cat "$work/tcc.err")"
fi

# Dictation on, as a person turns it on once in System Settings › Keyboard (runner images ship with it off, and
# Speech then refuses even on-device recognition).
defaults write com.apple.assistant.support "Dictation Enabled" -bool true || true
defaults write com.apple.HIToolbox AppleDictationAutoEnable -int 1 || true
defaults write com.apple.assistant.support "Assistant Enabled" -bool true || true
killall -q assistantd corespeechd localspeechrecognition 2>/dev/null || true
sleep 2

# Through Launch Services, so macOS asks about the app itself and not about the shell that started it.
open -W -n "$app" --args --voice-check "$work/said.aiff" --out "$work/voice.json" --expect "$said" --app TextEdit || true
if [ ! -s "$work/voice.json" ]; then
  echo "open gave no result; running the app's binary directly"
  "$app/Contents/MacOS/Companion" --voice-check "$work/said.aiff" --out "$work/voice.json" --expect "$said" --app TextEdit || true
fi
test -s "$work/voice.json" || { echo "::error::the voice check wrote no result"; exit 1; }
cat "$work/voice.json"; echo
status="$(jq -r .status "$work/voice.json")"
case "$status" in
  ok)
    heard="$(jq -r .transcript "$work/voice.json")"
    echo "said \"$said\", heard \"$heard\""
    if [ "$(jq -r .heard "$work/voice.json")" != "true" ]; then echo "::error::the recognizer did not hear what was said (heard \"$heard\")"; exit 1; fi
    if [ "$(jq -r .named "$work/voice.json")" != "true" ]; then echo "::error::the app's name did not come back as TextEdit (heard \"$heard\")"; exit 1; fi
    echo "voice check: passed, recognized on the Mac itself"
    ;;
  skipped)
    reason="$(jq -r .reason "$work/voice.json")"
    echo "::warning title=Voice check skipped::$reason"
    echo "voice check: SKIPPED ($reason)"
    ;;
  *)
    echo "::error::voice check failed: $(jq -r .reason "$work/voice.json")"
    exit 1
    ;;
esac
