#!/usr/bin/env bash
# Her packages for the system this runs on, into dist/: the setup and the zip on Windows, the AppImage and the .deb on
# Linux. Needs the packages of this folder and of extensions/friedliver-agents, and the programs of scripts/native.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f vendor/engine/dist/maya.js ] || node scripts/engine.js
node scripts/licences.js
rm -rf dist
case "$(uname -s)" in
Linux) npm run dist:linux ;;
*) node ../companion-cross/scripts/copy-vc-runtime.js && npm run dist:win ;;
esac
node scripts/check-package.js dist
ls -l dist | grep -E 'Maya-' || { echo "::error::no package was made"; exit 1; }
