#!/bin/sh
# A real check of friedliver-ui on a Mac with a desktop (CI's macOS runner): builds it, opens TextEdit with a
# new document, reads its window, fills the text area, reads it back, and sends a key. Where macOS has not
# let this process use Accessibility it says so and stops without failing: that is the machine's setting,
# not the helper's fault. Never run on someone's own desktop without meaning to: it opens TextEdit.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
bin=$(mktemp -d)
"$here/build.sh" "$bin/friedliver-dictate" > /dev/null
ui="$bin/friedliver-ui"
file="$bin/friedliver-ui-check.txt"
printf 'before' > "$file"
open -a TextEdit "$file"
pid=""
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
	pid=$(pgrep -x TextEdit | head -1 || true)
	[ -n "$pid" ] && break
	sleep 0.5
done
[ -n "$pid" ] || { echo "TextEdit did not start"; exit 1; }
sleep 3
out=$("$ui" read "$pid" - 1 14 400)
case "$out" in
*'"trusted":false'*) echo "::warning::macOS has not granted Accessibility here: friedliver-ui was built but not exercised"; kill "$pid" 2>/dev/null || true; exit 0 ;;
esac
echo "$out" | head -c 1500; echo
python3 - "$ui" "$pid" "$out" <<'PY'
import json, subprocess, sys, time
ui, pid, out = sys.argv[1], sys.argv[2], sys.argv[3]
def run(*args, text=None):
    r = subprocess.run([ui, *args], input=text, capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, (args, r.stderr)
    return json.loads(r.stdout.strip().splitlines()[-1])
first = json.loads(out)
assert first["trusted"] is True and first["nodes"], "the window was read"
area = next((n for n in first["nodes"] if n["role"] == "text area"), None)
assert area, ("a text area in TextEdit's window", [n["role"] for n in first["nodes"]][:40])
assert area.get("value") == "before", area
assert any(n["id"].startswith("1") for n in first["nodes"]), "the menu bar was read when asked for"
d = run("describe", pid, area["id"])
assert d["role"] == "text area" and d["secure"] is False, d
assert run("act", pid, area["id"], "set", text="written by friedliver-ui").get("ok") is True
time.sleep(0.5)
again = run("read", pid, "-", "0", "14", "400")
now = next(n for n in again["nodes"] if n["role"] == "text area")
assert now.get("value") == "written by friedliver-ui", now
assert all(not n["id"].startswith("1") for n in again["nodes"]), "no menu bar unless asked for"
assert run("describe", pid, "0.250.250").get("error") == "gone"
assert run("keys", pid, "cmd", "a").get("ok") is True
assert run("keys", pid, "-", "nope").get("error")
inside = run("read", pid, area["id"], "0", "14", "400")
assert inside["nodes"] and inside["nodes"][0]["id"] == area["id"], "reading from a control starts at it"
print("friedliver-ui: read, describe, set, keys and a stale id all behave on a real window")
PY
kill "$pid" 2>/dev/null || true
