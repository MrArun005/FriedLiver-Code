#!/bin/sh
# Builds the macOS helpers into ../bin (or the folder of $1), ad-hoc signed:
# - friedliver-dictate ($1 if given): the composer mic's speech helper. Info.plist is embedded
#   (__TEXT,__info_plist): Speech checks the usage descriptions in-process.
# - friedliver-fsevents: the project index's change journal (FSEvents history since an event id).
# - friedliver-ui: reads and uses the controls in another app's window (the system_ui_* tools).
# - friedliver-pointer: the FriedLiver pointer, which shows on screen where and what app control acts on.
# - friedliver-screen: the whole desktop (system_screen, system_ui_point with screen) and OCR (system_ui_read ocr).
# `build.sh --check` only type-checks (CI on every push).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
if [ "${1:-}" = "--check" ]; then
	swiftc -swift-version 5 -typecheck "$here/friedliver-dictate.swift"
	swiftc -swift-version 5 -typecheck "$here/friedliver-ui.swift"
	swiftc -swift-version 5 -typecheck "$here/friedliver-pointer.swift"
	swiftc -swift-version 5 -typecheck "$here/friedliver-screen.swift"
	exec swiftc -swift-version 5 -typecheck "$here/friedliver-fsevents.swift"
fi
out=${1:-"$here/../bin/friedliver-dictate"}
mkdir -p "$(dirname "$out")"
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macos12" \
	-Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker "$here/Info.plist" \
	-o "$out" "$here/friedliver-dictate.swift"
chmod 755 "$out"
codesign --force --sign - --identifier com.friedliver.dictate "$out"
echo "built $out"
journal="$(dirname "$out")/friedliver-fsevents"
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macos12" -o "$journal" "$here/friedliver-fsevents.swift"
chmod 755 "$journal"
codesign --force --sign - --identifier com.friedliver.fsevents "$journal"
echo "built $journal"
ui="$(dirname "$out")/friedliver-ui"
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macos12" -o "$ui" "$here/friedliver-ui.swift"
chmod 755 "$ui"
codesign --force --sign - --identifier com.friedliver.ui "$ui"
echo "built $ui"
pointer="$(dirname "$out")/friedliver-pointer"
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macos12" -o "$pointer" "$here/friedliver-pointer.swift"
chmod 755 "$pointer"
codesign --force --sign - --identifier com.friedliver.pointer "$pointer"
echo "built $pointer"
scr="$(dirname "$out")/friedliver-screen"
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macos12" -o "$scr" "$here/friedliver-screen.swift"
chmod 755 "$scr"
codesign --force --sign - --identifier com.friedliver.screen "$scr"
echo "built $scr"
