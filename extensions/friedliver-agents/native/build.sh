#!/bin/sh
# Builds the macOS helpers into ../bin (or the folder of $1), ad-hoc signed:
# - friedliver-dictate ($1 if given): the composer mic's speech helper. Info.plist is embedded
#   (__TEXT,__info_plist): Speech checks the usage descriptions in-process.
# - friedliver-fsevents: the project index's change journal (FSEvents history since an event id).
# - friedliver-ui: reads and uses the controls in another app's window (the system_ui_* tools).
# - friedliver-pointer: the FriedLiver pointer, which shows on screen where and what app control acts on.
# - friedliver-screen: the whole desktop (system_screen, system_ui_point with screen) and OCR (system_ui_read ocr).
# - friedliver-office: LibreOffice's own Python, run from its library (system_document).
# - friedliver-brain: Apple's on-device model, for a small request said in other words (macOS 26; older ones say so).
# - keep-key: gives the saved key to the build that replaces this one, so an update asks for no keychain password.
# `build.sh --check` only type-checks (CI on every push).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
if [ "${1:-}" = "--check" ]; then
	swiftc -swift-version 5 -typecheck "$here/friedliver-dictate.swift"
	swiftc -swift-version 5 -typecheck "$here/friedliver-ui.swift"
	swiftc -swift-version 5 -typecheck "$here/friedliver-pointer.swift"
	swiftc -swift-version 5 -typecheck "$here/friedliver-screen.swift"
	swiftc -swift-version 5 -typecheck "$here/friedliver-office.swift"
	swiftc -swift-version 5 -typecheck "$here/friedliver-brain.swift"
	cc -Wall -Werror -fsyntax-only "$here/keep-key.c"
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
office="$(dirname "$out")/friedliver-office"
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macos12" -o "$office" "$here/friedliver-office.swift"
chmod 755 "$office"
codesign --force --sign - --identifier com.friedliver.office "$office"
echo "built $office"
brain="$(dirname "$out")/friedliver-brain"
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macos12" -o "$brain" "$here/friedliver-brain.swift"
chmod 755 "$brain"
codesign --force --sign - --identifier com.friedliver.brain "$brain"
echo "built $brain"
cc -Wall -Werror -O2 -dynamiclib -mmacosx-version-min=12.0 -framework Security -framework CoreFoundation -o "$(dirname "$out")/keep-key.dylib" "$here/keep-key.c"
install -m 755 "$here/keep-key.sh" "$(dirname "$out")/keep-key.sh"
codesign --force --sign - --identifier com.friedliver.keep-key "$(dirname "$out")/keep-key.dylib"
echo "built $(dirname "$out")/keep-key.dylib"
