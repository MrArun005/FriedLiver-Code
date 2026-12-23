#!/usr/bin/env bash
# The Mac Companion's zip, installed as people install it: unpacked, moved to Applications, its signature whole, opened by
# the system, and still running after 20 seconds from there. Run on a CI machine: it replaces /Applications/Companion.app.
#   scripts/install-check.sh dist/Companion-macos.zip
set -euo pipefail
zip=${1:?the zip}
app=/Applications/Companion.app
fail() { echo "::error::$*" >&2; exit 1; }
[ -n "${CI:-}" ] || fail "only on a CI machine: it replaces $app"
tmp=$(mktemp -d)
trap 'pkill -f "$app/Contents/MacOS/Companion" || true; rm -rf "$tmp" "$app"' EXIT
ditto -x -k "$zip" "$tmp"
[ -d "$tmp/Companion.app" ] || fail "the zip holds no Companion.app"
rm -rf "$app"
mv "$tmp/Companion.app" "$app"
codesign --verify --deep --strict --verbose=2 "$app"
/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist"
open -n "$app"
sleep 20
pgrep -f "$app/Contents/MacOS/Companion" > /dev/null || fail "the installed Companion is not running after 20 seconds"
echo "Companion.app: installed, opened, still up after 20 s"
