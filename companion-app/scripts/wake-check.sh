#!/bin/bash
# CI's check of the wake word on a real Mac: macOS speaks "Hey Maya, …" into a file (`say`), and the built app's own
# recognizer must hear it on the Mac alone, find "hey Maya" (her name; the default), and the request after it.
#   scripts/wake-check.sh [dist/Companion.app] [name] [out.json] [--send]
# WAKE_ALONE=1: her name alone, no "Hey" ("Maya, …"), as the Companion takes it (the name as the first thing said).
# With --send the request also goes to the FriedLiver window listening for voice (the scenario test's).
# WAKE_AGENTS=Pilot,Forge WAKE_SAY=Forge: the editor's named agents wake it too; "Hey Forge, …" must be heard as Forge's.
# Skipped, with the reason as a warning, where the runner has no on-device model or cannot allow speech recognition.
set -euo pipefail
cd "$(dirname "$0")/.."
app="${1:-dist/Companion.app}"
name="${2-Maya}"
work="$(mktemp -d)"
out="${3:-$work/wake.json}"
request="open TextEdit and type hello"
audio="${WAKE_AUDIO:-}"
if [ -z "$audio" ]; then
  audio="$work/said.aiff"
  greeting="Hey "
  if [ "${WAKE_ALONE:-}" = 1 ]; then greeting=""; fi
  say -o "$audio" "${greeting}${WAKE_SAY:-$name}, $request"
fi
test -s "$audio"
expect="${WAKE_EXPECT:-$request}"
send=()
if [ "${4:-}" = "--send" ]; then send=(--send); fi

# Speech recognition for the Companion and Dictation on, as voice-check.sh does (a runner has no one to ask).
db="$HOME/Library/Application Support/com.apple.TCC/TCC.db"
sqlite3 "$db" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags, last_modified) VALUES ('kTCCServiceSpeechRecognition', 'dev.friedliver.companion', 0, 2, 3, 1, 'UNUSED', 0, CAST(strftime('%s','now') AS INTEGER));" 2>/dev/null || echo "could not allow speech recognition up front"
defaults write com.apple.assistant.support "Dictation Enabled" -bool true || true
defaults write com.apple.HIToolbox AppleDictationAutoEnable -int 1 || true

rm -f "$out"
# An empty name: the Companion's own (Maya).
named=()
if [ -n "$name" ]; then named=(--name "$name"); fi
if [ -n "${WAKE_AGENTS:-}" ]; then named+=(--agents "$WAKE_AGENTS"); fi
open -W -n "$app" --args --wake-check "$audio" ${named[@]+"${named[@]}"} --out "$out" --expect "$expect" ${send[@]+"${send[@]}"} || true
if [ ! -s "$out" ]; then
  "$app/Contents/MacOS/Companion" --wake-check "$audio" ${named[@]+"${named[@]}"} --out "$out" --expect "$expect" ${send[@]+"${send[@]}"} || true
fi
test -s "$out" || { echo "::error::the wake word check wrote no result"; exit 1; }
cat "$out"; echo
status="$(jq -r .status "$out")"
case "$status" in
  ok)
    if [ "$(jq -r .wake "$out")" != "true" ]; then echo "::error::\"Hey $(jq -r .name "$out")\" was not heard (heard \"$(jq -r .transcript "$out")\")"; exit 1; fi
    if [ "$(jq -r .heard "$out")" != "true" ]; then echo "::error::the request after the wake word was not heard (\"$(jq -r .request "$out")\")"; exit 1; fi
    if [ -n "${WAKE_SAY:-}" ] && [ "$WAKE_SAY" != "$name" ] && [ "$(jq -r .to "$out")" != "$WAKE_SAY" ]; then echo "::error::\"Hey $WAKE_SAY\" was not heard as the named agent $WAKE_SAY (to: \"$(jq -r .to "$out")\")"; exit 1; fi
    echo "wake word check: passed, \"Hey $(jq -r .name "$out")\" and the request heard on the Mac itself"
    ;;
  skipped) echo "::warning title=Wake word check skipped::$(jq -r .reason "$out")" ;;
  *) echo "::error::wake word check failed: $(jq -r .reason "$out")"; exit 1 ;;
esac
