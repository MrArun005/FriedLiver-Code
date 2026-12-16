#!/bin/bash
# The Companion's first launch on a real Mac (companion-app.yml): with no settings, its setup window shows by itself;
# used through Accessibility as a person's clicks would (Owl, then Done) where macOS lets this runner do that; a choice
# FriedLiver's setup writes (Panda) must be taken by the running Companion by itself; started again after Done, the
# setup does not show. Pictures go to shots/.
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
# Its title shows where this runner allows window titles (Screen Recording); else its size (560 x 640 and a title bar).
echo "$windows" | grep -Eq 'Set Up Companion|" 5[56][0-9]x6[0-9][0-9] layer 0' || fail "the setup window did not show on the first launch"

controls=$(swift scripts/setup-ax.swift "$pid" list)
echo "$controls"
if echo "$controls" | head -1 | grep -q '^trusted'; then
  for want in Bolt Owl Panda Done "Continue in FriedLiver"; do
    echo "$controls" | grep -q "AXButton $want" || fail "the setup window has no $want button"
  done
  echo "$controls" | grep -q "Microphone" || fail "no Microphone row"
  echo "$controls" | grep -q "Speech Recognition" || fail "no Speech Recognition row"
  swift scripts/setup-ax.swift "$pid" press Owl
  sleep 2
  [ "$(defaults read "$domain" character 2>/dev/null)" = owl ] || fail "picking Owl did not choose Owl"
  grep -q '"character":"owl"' "$shared" || fail "the choice was not shared for FriedLiver"
  swift scripts/setup-ax.swift "$pid" list | grep -q 'Hey Owl' || fail "the wake phrase did not follow the character"
  screencapture -x shots/macos-setup-owl.png || true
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

# Finished: started again, no setup window.
"$app/Contents/MacOS/Companion" &
pid=$!
sleep 7
again=$(swift scripts/setup-ax.swift "$pid" windows)
echo "$again"
if echo "$again" | grep -Eq 'Set Up Companion|" 5[56][0-9]x6[0-9][0-9] layer 0'; then fail "the setup showed again after it was finished"; fi
kill "$pid"
echo "setup-check: all checks pass"
