#!/bin/bash
# Builds Companion.app into dist/: the release binary, Info.plist and the characters, signed ad hoc
# (no certificate needed; macOS asks once before the first open). Run on a Mac: scripts/bundle.sh
set -euo pipefail
cd "$(dirname "$0")/.."

swift build -c release
bin="$(swift build -c release --show-bin-path)/Companion"

app="dist/Companion.app"
rm -rf dist
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/characters"
cp "$bin" "$app/Contents/MacOS/Companion"
cp Info.plist "$app/Contents/Info.plist"
cp Resources/characters/*.svg "$app/Contents/Resources/characters/"

codesign --force --sign - "$app"
codesign --verify --strict "$app"
(cd dist && ditto -c -k --keepParent Companion.app Companion-macos.zip)
echo "built $app and dist/Companion-macos.zip"
