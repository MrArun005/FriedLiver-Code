#!/bin/sh
# A real check of friedliver-ui on a Mac with a desktop (CI's macOS runner): builds it, opens TextEdit with a
# new document, reads its window, fills the text area, reads it back, and sends a key; then the pointer
# tools: the window's frame against a real screenshot of it, what is under its centre, a real click, typing
# read back, scroll, drag, and points outside the window refused. Where macOS has not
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
# Screen and pointer (system_ui_point, system_ui_type): pixels of the window's screenshot, the real mouse.
python3 - "$ui" "$pid" "$bin" <<'PY'
import functools, json, os, struct, subprocess, sys, time
print = functools.partial(print, flush=True)
ui, pid, tmp = sys.argv[1], sys.argv[2], sys.argv[3]
def run(*args, text=None):
    r = subprocess.run([ui, *args], input=text, capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, (args, r.stderr)
    return json.loads(r.stdout.strip().splitlines()[-1])
def area_value():
    nodes = run("read", pid, "-", "0", "14", "400")["nodes"]
    return next(n for n in nodes if n["role"] == "text area").get("value", "")
w = run("window", pid)
print("window", w)
assert isinstance(w.get("id"), int) and w["width"] > 100 and w["height"] > 100 and w["scale"] >= 1, w
pw, ph = round(w["width"] * w["scale"]), round(w["height"] * w["scale"])
# The contract: a screenshot of that window (as system_screenshot_window takes it) is width x scale pixels wide.
shot = os.path.join(tmp, "window.png")
taken = subprocess.run(["/usr/sbin/screencapture", "-x", "-o", f"-l{w['id']}", shot], capture_output=True, text=True, timeout=30)
if taken.returncode == 0 and os.path.exists(shot) and os.path.getsize(shot) > 24:
    with open(shot, "rb") as f:
        head = f.read(24)
    size = struct.unpack(">II", head[16:24])
    print("screenshot", size, "expected", (pw, ph))
    assert size == (pw, ph), ("the screenshot's pixels are the window's points times its scale", size, (pw, ph))
else:
    print("::warning::screencapture could not take the window here (Screen Recording?): the pixel size was not compared", taken.stderr.strip())
cx, cy = pw // 2, ph // 2
at = run("point", pid, str(cx), str(cy))
print("point", cx, cy, at)
assert at["role"] == "text area" and at["secure"] is False and at["window"] == w["id"] and at["width"] == pw and at["height"] == ph, at
expect = json.dumps({"window": at["window"], "role": at["role"], "name": at["name"]})
# Nothing happens when what is under the point is not what was approved.
assert run("pointer", pid, "click", str(cx), str(cy), "0", "0", text=json.dumps({"window": at["window"], "role": "button", "name": "Send"})).get("error") == "changed"
# Typing replaces a selection: with everything selected, the text becomes what was typed.
assert run("keys", pid, "cmd", "a").get("ok") is True
time.sleep(0.3)
assert run("type", pid, text="replaced").get("ok") is True
time.sleep(0.6)
value = area_value()
print("typed over a selection", repr(value))
assert value == "replaced", value
# A real click below the text puts the caret at its end and clears the selection: typing then adds to it.
assert run("keys", pid, "cmd", "a").get("ok") is True
time.sleep(0.3)
assert run("pointer", pid, "click", str(cx), str(cy), "0", "0", text=expect).get("ok") is True
time.sleep(0.4)
focused = run("focused", pid)
print("focused", focused)
assert focused.get("role") == "text area" and focused.get("secure") is False, focused
assert run("type", pid, text=" typed by pointer").get("ok") is True
time.sleep(0.6)
value = area_value()
print("typed after a click", repr(value))
assert value == "replaced typed by pointer", value
assert run("pointer", pid, "scroll", str(cx), str(cy), "0", "3", text=expect).get("ok") is True
assert run("pointer", pid, "scroll", str(cx), str(cy), "0", "-3", text=expect).get("ok") is True
assert run("pointer", pid, "double_click", str(cx), str(cy), "0", "0", text=expect).get("ok") is True
assert run("pointer", pid, "move", str(cx), str(cy), "0", "0", text=expect).get("ok") is True
assert run("pointer", pid, "drag", str(cx), str(cy), str(cx + 40), str(cy + 10), text=expect).get("ok") is True
# Outside the window: refused, with the window's size in screenshot pixels.
far = run("point", pid, str(pw * 4), str(ph * 4))
assert far.get("error") == "outside" and far.get("width") == pw, far
assert run("pointer", pid, "click", str(pw + 5), "5", "0", "0", text=expect).get("error") == "outside"
assert run("pointer", pid, "drag", str(cx), str(cy), str(pw * 2), str(cy), text=expect).get("error") == "outside"
assert "error" in run("type", pid, text="")
print("friedliver-ui: window, point, click, type, scroll, double click, move, drag, a changed target and points outside all behave on a real window")
PY
kill "$pid" 2>/dev/null || true
