#!/bin/bash
# The Companion's first launch on a real Mac (companion-app.yml): with no settings, its setup window (Set Up Maya) shows
# by itself, says "Hey Maya" and offers no character to pick, with the helper hidden; used through Accessibility as a
# person's clicks would (Show the Helper on, then off again, then Done) where macOS lets this runner do that: the
# helper never changes the wake word. The helper's look FriedLiver's setup writes (Panda) must be taken by the running
# Companion by itself, and must not name her. Started again after Done,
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

helper="Show the Helper (capture, copy, read)"
controls=$(swift scripts/setup-ax.swift "$pid" list)
echo "$controls"
if echo "$controls" | head -1 | grep -q '^trusted'; then
  for want in Done "Open FriedLiver's setup"; do
    echo "$controls" | grep -qF "AXButton $want" || fail "the setup window has no $want button"
  done
  echo "$controls" | grep -qF "AXCheckBox $helper" || fail "no $helper checkbox"
  for row in Microphone "Speech Recognition" "Accurate Speech"; do
    echo "$controls" | grep -qF "$row" || fail "no $row row"
  done
  echo "$controls" | grep -q 'Hey Maya' || fail "the wake word is not Maya's name"
  for look in Bolt Owl Panda Thunder; do
    if echo "$controls" | grep -q "AXButton $look"; then fail "a character to pick ($look): the setup asks for none"; fi
  done
  # Show the Helper: the helper comes out; the wake word stays hers, and there is still no character to pick.
  swift scripts/setup-ax.swift "$pid" press "$helper"
  sleep 2
  [ "$(defaults read "$domain" onlyMaya 2>/dev/null)" = 0 ] || fail "ticking Show the Helper did not show it"
  controls=$(swift scripts/setup-ax.swift "$pid" list)
  echo "$controls" | grep -q 'Hey Maya' || fail "showing the helper changed the wake word"
  if echo "$controls" | grep -q 'AXButton Owl'; then fail "showing the helper offered a character to pick"; fi
  screencapture -x shots/macos-setup-helper-shown.png || true
  # And hidden again.
  swift scripts/setup-ax.swift "$pid" press "$helper"
  sleep 2
  [ "$(defaults read "$domain" onlyMaya 2>/dev/null)" = 1 ] || fail "unticking Show the Helper did not hide it"
  swift scripts/setup-ax.swift "$pid" list | grep -q 'Hey Maya' || fail "the wake phrase is not Maya's"
  swift scripts/setup-ax.swift "$pid" press Done
  sleep 2
  [ "$(defaults read "$domain" setupDone 2>/dev/null)" = 1 ] || fail "Done did not finish the setup"
else
  echo "::warning::this runner does not let the check use Accessibility: the window was seen but not clicked; Done is set directly"
  defaults write "$domain" setupDone -bool true
fi

# FriedLiver's setup writes the helper's look, Panda (wake word off, so nothing starts listening on the runner): taken
# by itself, and it does not name her.
printf '{"v":1,"character":"panda","wake":false,"at":%s,"by":"editor"}' "$(( $(date +%s) * 1000 + 1000 ))" > "$shared"
sleep 5
[ "$(defaults read "$domain" character 2>/dev/null)" = panda ] || fail "the helper's look chosen in FriedLiver was not taken"
if defaults read "$domain" wakeName >/dev/null 2>&1; then fail "the look gave her a name of its own"; fi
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
