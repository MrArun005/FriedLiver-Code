#!/bin/bash
# The Companion's first launch on a real Mac (companion-app.yml): with no settings, its setup window (Set Up Maya) shows
# by itself, with Only Maya on (no character to pick, Maya's name the wake word); used through Accessibility as a
# person's clicks would (Only Maya off, Owl, Only Maya on again, then Done) where macOS lets this runner do that; a
# choice FriedLiver's setup writes (Panda) must be taken by the running Companion by itself. Started again after Done,
# the setup shows only while something talking needs is missing, and says what; with no way to call her (the wake word
# off and no talk shortcut), it must show. Pictures go to shots/.
#   scripts/setup-check.sh dist/Companion.app
set -u
app="${1:-dist/Companion.app}"
domain=dev.friedliver.companion
shared="$HOME/.friedliver/companion/setup.json"
mkdir -p shots "$(dirname "$shared")"
defaults delete "$domain" >/dev/null 2>&1 || true
rm -f "$shared"
fail() { echo "::error::$1"; kill "$pid" 2>/dev/null; exit 1; }

"$app/Contents/MacOS/Companion" &
pid=$!
sleep 7
kill -0 "$pid" 2>/dev/null || { echo "::error::Companion exited on its first launch"; exit 1; }
windows=$(swift scripts/setup-ax.swift "$pid" windows)
echo "$windows"
screencapture -x shots/macos-setup-first-launch.png || echo "::warning::no picture of the screen could be taken"
# Its title shows where this runner allows window titles (Screen Recording); else its size (560 x 720 and a title bar).
shows='Set Up Maya|" 5[56][0-9]x7[0-9][0-9] layer 0'
echo "$windows" | grep -Eq "$shows" || fail "the setup window did not show on the first launch"

only="Only Maya (Hide the Character)"
controls=$(swift scripts/setup-ax.swift "$pid" list)
echo "$controls"
if echo "$controls" | head -1 | grep -q '^trusted'; then
  for want in Done "Open FriedLiver's setup"; do
    echo "$controls" | grep -qF "AXButton $want" || fail "the setup window has no $want button"
  done
  echo "$controls" | grep -qF "AXCheckBox $only" || fail "no $only checkbox"
  for row in Microphone "Speech Recognition" "Accurate Speech"; do
    echo "$controls" | grep -qF "$row" || fail "no $row row"
  done
  echo "$controls" | grep -q 'Hey Maya' || fail "the wake word is not Maya's name while only she shows"
  if echo "$controls" | grep -q 'AXButton Owl'; then fail "a character to pick while Only Maya is on"; fi
  # Only Maya off: the characters come back to pick from.
  swift scripts/setup-ax.swift "$pid" press "$only"
  sleep 2
  [ "$(defaults read "$domain" onlyMaya 2>/dev/null)" = 0 ] || fail "unticking Only Maya did not turn it off"
  controls=$(swift scripts/setup-ax.swift "$pid" list)
  for want in Bolt Owl Panda; do
    echo "$controls" | grep -q "AXButton $want" || fail "with Only Maya off the setup window has no $want button"
  done
  swift scripts/setup-ax.swift "$pid" press Owl
  sleep 2
  [ "$(defaults read "$domain" character 2>/dev/null)" = owl ] || fail "picking Owl did not choose Owl"
  grep -q '"character":"owl"' "$shared" || fail "the choice was not shared for FriedLiver"
  swift scripts/setup-ax.swift "$pid" list | grep -q 'Hey Owl' || fail "the wake phrase did not follow the character"
  screencapture -x shots/macos-setup-owl.png || true
  # Only Maya on again: her name is the wake word again.
  swift scripts/setup-ax.swift "$pid" press "$only"
  sleep 2
  [ "$(defaults read "$domain" onlyMaya 2>/dev/null)" = 1 ] || fail "ticking Only Maya did not turn it on"
  swift scripts/setup-ax.swift "$pid" list | grep -q 'Hey Maya' || fail "the wake phrase did not go back to Maya"
  swift scripts/setup-ax.swift "$pid" press Done
  sleep 2
  [ "$(defaults read "$domain" setupDone 2>/dev/null)" = 1 ] || fail "Done did not finish the setup"
else
  echo "::warning::this runner does not let the check use Accessibility: the window was seen but not clicked; Done is set directly"
  defaults write "$domain" setupDone -bool true
fi

# FriedLiver's setup picks Panda (wake word off, so nothing starts listening on the runner): taken by itself.
printf '{"v":1,"character":"panda","wake":false,"at":%s,"by":"editor"}' "$(( $(date +%s) * 1000 + 1000 ))" > "$shared"
sleep 5
[ "$(defaults read "$domain" character 2>/dev/null)" = panda ] || fail "the character chosen in FriedLiver was not taken"
screencapture -x shots/macos-setup-panda-from-friedliver.png || true
kill "$pid"
sleep 2

# Finished: started again, the setup shows only while something talking needs is missing (a runner may never allow the
# microphone), and then it says what.
"$app/Contents/MacOS/Companion" &
pid=$!
sleep 7
again=$(swift scripts/setup-ax.swift "$pid" windows)
echo "$again"
if echo "$again" | grep -Eq "$shows"; then
  controls=$(swift scripts/setup-ax.swift "$pid" list)
  echo "$controls"
  if echo "$controls" | head -1 | grep -q '^trusted'; then
    echo "$controls" | grep -q 'Maya still needs' || fail "the setup showed again after it was finished, with nothing missing"
  else
    echo "::warning::the setup showed again; this runner does not let the check read why"
  fi
  screencapture -x shots/macos-setup-something-missing.png || true
fi
kill "$pid"
sleep 2

# No way to call her (the wake word is off, and the talk shortcut turned off): it must show, and say so.
defaults write "$domain" voiceShortcut off
"$app/Contents/MacOS/Companion" &
pid=$!
sleep 7
missing=$(swift scripts/setup-ax.swift "$pid" windows)
echo "$missing"
echo "$missing" | grep -Eq "$shows" || fail "the setup did not show with no way to call her"
controls=$(swift scripts/setup-ax.swift "$pid" list)
if echo "$controls" | head -1 | grep -q '^trusted'; then
  echo "$controls" | grep -q 'a way to call her' || fail "the setup did not say what is missing"
fi
screencapture -x shots/macos-setup-no-way-to-call.png || true
kill "$pid"
defaults delete "$domain" voiceShortcut >/dev/null 2>&1 || true
echo "setup-check: all checks pass"
