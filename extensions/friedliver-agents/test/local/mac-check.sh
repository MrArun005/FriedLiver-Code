#!/bin/bash
# The five checks CI's Macs cannot do or could not do, on a Mac of your own (docs/MAC-LOCAL-CHECK.md). It uses only files it
# makes in a temporary folder, records no video, and sends nothing anywhere: the result is a file on your Desktop.
#   test/local/mac-check.sh <commit>
set -euo pipefail
# CI's own clean-up closes windows and quits apps: never here, whatever the shell has set.
unset CI
stop() { printf '\nNot run: %s\n' "$1" >&2; exit 2; }
want=${1:-}
[[ "$want" =~ ^[0-9a-f]{40}$ ]] || stop "give the whole commit id (40 letters and digits) you were asked to test."
cd "$(dirname "$0")/../.."
[ "$(uname -s)" = Darwin ] || stop "this is for a Mac."
[ "$(uname -m)" = arm64 ] || stop "this is for a Mac with Apple Silicon."
[ "$(git rev-parse HEAD)" = "$want" ] || stop "this folder is at $(git rev-parse HEAD), not at the commit asked for."
[ -z "$(git status --porcelain)" ] || stop "files were changed in this folder; make a fresh copy."
command -v node >/dev/null || stop "Node.js 22 is missing (https://nodejs.org)."
[ "$(node -p 'process.versions.node.split(".")[0]')" = 22 ] || stop "Node.js 22 is needed; this is $(node -v)."
xcrun --find swiftc >/dev/null 2>&1 || stop "Apple's command line tools are missing: run  xcode-select --install"
for app in Safari "Script Editor"; do
	if pgrep -xq "$app"; then stop "$app is open. Save what you need and quit it first: the check opens and quits it."; fi
done
[ -d node_modules ] || npm ci --no-audit --no-fund
out=$(mktemp -d)
trap 'rm -rf "$out"; exit 130' INT TERM
echo "Please do not touch the mouse or the keyboard for about three minutes."
code=0
FRIEDLIVER_COVERAGE=1 FRIEDLIVER_COVERAGE_OWN_MAC=1 FRIEDLIVER_COVERAGE_DIR="$out" npx vitest run test/appControlCoverage.test.ts 2>&1 | tee "$out/log.txt" || code=$?
file="$out/app-control-coverage-macos.json"
[ -f "$file" ] || stop "no result was written. The log is $out/log.txt (delete it when you are done)"
[ "$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).tasks.length' "$file")" = 5 ] || stop "not all five checks ran, so there is no result to send. Is Terminal turned on under Accessibility and Screen Recording (step 2 of docs/MAC-LOCAL-CHECK.md)? The log is $out/log.txt (delete it when you are done)"
result="$HOME/Desktop/friedliver-mac-check-${want:0:7}.json"
node -e '
const fs = require("fs");
const [from, to, commit, model, macos, code] = process.argv.slice(1);
const r = JSON.parse(fs.readFileSync(from, "utf8").split(process.env.HOME).join("~"));
fs.writeFileSync(to, JSON.stringify({ commit, model, macos, testExit: Number(code), at: r.at, tasks: r.tasks.map(({ group, task, result, seconds, steps, note }) => ({ group, task, result, seconds, steps, note })) }, null, 2) + "\n");
for (const t of r.tasks) console.log(t.result.padEnd(10), t.task, t.result === "works" ? "" : "- " + t.note);
' "$file" "$result" "$want" "$(sysctl -n hw.model)" "$(sw_vers -productVersion)" "$code"
echo
echo "The result is on your Desktop: $(basename "$result"). Open it, look at it, and send it back."
[ "$code" = 0 ] || { echo "The test program itself ended with an error ($code). Its log: $out/log.txt (delete it when you are done)"; exit 1; }
rm -rf "$out"
