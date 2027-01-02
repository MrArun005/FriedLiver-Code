#!/usr/bin/env bash
# Her packages for the system this runs on, into dist/: the setup and the zip on Windows, the AppImage and the .deb on
# Linux. Needs the packages of this folder and of extensions/friedliver-agents, and what scripts/native.sh builds with.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f vendor/engine/dist/maya.js ] || node scripts/engine.js
scripts/native.sh
node scripts/licences.js
rm -rf dist
case "$(uname -s)" in
Linux) npm run dist:linux ;;
*) npm run dist:win ;;
esac
node scripts/check-package.js dist
ls -l dist | grep -E 'Maya-' || { echo "::error::no package was made"; exit 1; }
