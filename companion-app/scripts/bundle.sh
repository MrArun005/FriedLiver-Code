#!/bin/bash
# Builds Companion.app into dist/: the release binary, Info.plist and the characters. Run on a Mac.
#
#   scripts/bundle.sh                              ad-hoc signature (no certificate needed)
#   VERSION=0.2.0 MACOS_SIGN_IDENTITY=… [MACOS_SIGN_KEYCHAIN=…] scripts/bundle.sh
#                                                  a release: that version, signed with that certificate, so
#                                                  a running copy can check the next one against it
set -euo pipefail
cd "$(dirname "$0")/.."

version="${VERSION:-}"
if [ -n "$version" ] && ! [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "VERSION looks like 0.2.0, not $version" >&2
  exit 1
fi

swift build -c release
bin="$(swift build -c release --show-bin-path)/Companion"

app="dist/Companion.app"
rm -rf dist
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/characters"
cp "$bin" "$app/Contents/MacOS/Companion"
cp Info.plist "$app/Contents/Info.plist"
cp Resources/characters/*.svg "$app/Contents/Resources/characters/"
# The powers are drawn by the same code as in the cross-platform Companion.
cp -R ../companion-cross/src/maya-replies "$app/Contents/Resources/"
cp ../companion-cross/src/powers.js "$app/Contents/Resources/powers.js"
cp ../companion-cross/src/codex-chat.js "$app/Contents/Resources/codex-chat.js"
cp ../companion-cross/src/test-tasks.json "$app/Contents/Resources/test-tasks.json"
# whisper-cli for Wake Word › Accurate Speech, when built (../companion-cross/scripts/build-whisper.sh, pinned source).
if [ -x ../companion-cross/vendor/whisper/whisper-cli ]; then
  mkdir -p "$app/Contents/Resources/whisper"
  cp ../companion-cross/vendor/whisper/whisper-cli ../companion-cross/vendor/whisper/LICENSE.txt ../companion-cross/vendor/whisper/SOURCE.txt "$app/Contents/Resources/whisper/"
fi
# The small recognizer for "stop" and "wait" (scripts/fetch-keywords.sh), with the model the other Companions use.
if [ -f vendor/keywords/libsherpa-onnx-c-api.dylib ]; then
  mkdir -p "$app/Contents/Resources/keywords"
  cp vendor/keywords/* ../companion-cross/keywords/* "$app/Contents/Resources/keywords/"
else
  echo "warning: no small recognizer for stop and wait in this build (scripts/fetch-keywords.sh)" >&2
fi
if [ -n "$version" ]; then
  /usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $version" "$app/Contents/Info.plist"
fi

identity="${MACOS_SIGN_IDENTITY:-}"
if [ -n "$identity" ]; then
  args=(--force --sign "$identity" --timestamp=none --identifier dev.friedliver.companion)
  if [ -n "${MACOS_SIGN_KEYCHAIN:-}" ]; then args+=(--keychain "$MACOS_SIGN_KEYCHAIN"); fi
  [ -x "$app/Contents/Resources/whisper/whisper-cli" ] && codesign "${args[@]}" "$app/Contents/Resources/whisper/whisper-cli"
  for lib in "$app"/Contents/Resources/keywords/*.dylib; do [ -f "$lib" ] && codesign "${args[@]}" "$lib"; done
  codesign "${args[@]}" "$app"
else
  [ -x "$app/Contents/Resources/whisper/whisper-cli" ] && codesign --force --sign - "$app/Contents/Resources/whisper/whisper-cli"
  for lib in "$app"/Contents/Resources/keywords/*.dylib; do [ -f "$lib" ] && codesign --force --sign - "$lib"; done
  codesign --force --sign - "$app"
fi
codesign --verify --strict "$app"
(cd dist && ditto -c -k --keepParent Companion.app Companion-macos.zip)
echo "built $app and dist/Companion-macos.zip"
