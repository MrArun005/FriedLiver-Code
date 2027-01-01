#!/bin/bash
# keep-key.sh <old FriedLiver.app> <new FriedLiver.app>: before the new one takes its place, gives it the saved key, so
# that macOS does not ask for the keychain password after an update (keep-key.c). Both must be closed.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
old="$1/Contents/MacOS/FriedLiver" new="$2/Contents/MacOS/FriedLiver"
[ -x "$old" ] && [ -x "$new" ] || { echo "usage: keep-key.sh <old app> <new app>" >&2; exit 2; }
# The key goes only from one FriedLiver to another signed by the same certificate.
signer() { codesign -d -r- "$1" 2>/dev/null | sed -n 's/^designated => //p'; }
codesign --verify "$1" "$2" 2>/dev/null && [ -n "$(signer "$2")" ] && [ "$(signer "$1")" = "$(signer "$2")" ] ||
	{ echo "The saved key was not moved: the two are not signed by the same certificate." >&2; exit 1; }
export ELECTRON_RUN_AS_NODE=1 KEEP_KEY_LIB="$here/keep-key.dylib" KEEP_KEY_OLD="$old" KEEP_KEY_LOAD='process.dlopen({exports:{}},process.env.KEEP_KEY_LIB)'
exec "$new" -e "$KEEP_KEY_LOAD"
