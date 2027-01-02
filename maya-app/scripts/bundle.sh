#!/bin/bash
# Builds Maya.app into dist/: her window, a Node of her own, her engine's two scripts and the Mac helpers. Run on a Mac,
# with extensions/friedliver-agents' packages installed. Signed with MACOS_SIGN_IDENTITY when given, else ad hoc.
set -euo pipefail
cd "$(dirname "$0")/.."
ext="$PWD/../extensions/friedliver-agents"

swift build -c release & window=$!
(cd "$ext" && node esbuild.mjs --production && native/build.sh) & engine=$!
wait "$window"; wait "$engine"

rm -rf dist
app=dist/Maya.app
to="$app/Contents/Resources/engine"
mkdir -p "$app/Contents/MacOS" "$to/dist" "$to/bin"
cp "$(swift build -c release --show-bin-path)/Maya" "$app/Contents/MacOS/Maya"
cp Info.plist "$app/Contents/Info.plist"
swift scripts/icon.swift dist/Maya.iconset
iconutil -c icns dist/Maya.iconset -o "$app/Contents/Resources/Maya.icns"
rm -rf dist/Maya.iconset
# The Node that builds this is the one it runs on (setup-node checks its download).
cp "$(node -p process.execPath)" "$to/node"
chmod 755 "$to/node"
cp engine/maya.js "$ext/dist/bridge.js" "$ext/dist/openai-agent.js" "$ext/dist/agy-acp.js" "$to/dist/"
for h in ui pointer screen office brain dictate; do cp "$ext/bin/friedliver-$h" "$to/bin/"; done

args=(--force --sign "${MACOS_SIGN_IDENTITY:--}" --timestamp=none)
if [ -n "${MACOS_SIGN_KEYCHAIN:-}" ]; then args+=(--keychain "$MACOS_SIGN_KEYCHAIN"); fi
for h in "$to"/bin/*; do codesign "${args[@]}" --identifier "dev.friedliver.maya.$(basename "$h" | sed 's/friedliver-//')" "$h"; done
codesign "${args[@]}" --identifier dev.friedliver.maya.node "$to/node"
codesign "${args[@]}" --identifier dev.friedliver.maya "$app"
codesign --verify --deep --strict "$app"
ditto -c -k --keepParent "$app" dist/Maya-macos.zip
du -sh "$app" dist/Maya-macos.zip
