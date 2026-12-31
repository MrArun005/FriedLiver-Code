import glob, json, os, shutil, socket, subprocess, sys, tempfile, threading, time, wave

app, clips = sys.argv[1], sys.argv[2]
home = os.path.expanduser("~")
link_dir = os.path.join(home, ".friedliver", "companion")
os.makedirs(link_dir, exist_ok=True)
feed = tempfile.mkdtemp()
address = os.path.join(link_dir, "voice-%d.sock" % os.getpid())
info = os.path.join(link_dir, "voice-%d.json" % os.getpid())
now = lambda: time.time() * 1000
seen, peer = [], [None]


def say(**o):
    try:
        if peer[0]:
            peer[0].sendall((json.dumps(dict(v=1, **o)) + "\n").encode())
    except OSError:
        raise SystemExit("::error::the Companion is gone: it ended with %s" % proc.poll())


def crash():
    """Why macOS says the app ended: the newest report's reason and the frames of the thread it ended in."""
    time.sleep(4)
    files = [f for f in glob.glob(os.path.join(home, "Library/Logs/DiagnosticReports/Companion*.ips")) if os.path.getmtime(f) * 1000 > started]
    for f in sorted(files, key=os.path.getmtime)[-1:]:
        body = json.loads(open(f).read().split("\n", 1)[1])
        print("crash:", json.dumps({k: body.get(k) for k in ("exception", "termination", "asi")}))
        images = body.get("usedImages", [])
        for t in body.get("threads", []):
            if t.get("triggered"):
                print("in", t.get("queue") or t.get("name"))
                for fr in t.get("frames", [])[:30]:
                    print("  ", images[fr["imageIndex"]].get("name"), fr.get("symbol"), fr.get("sourceFile", ""), fr.get("sourceLine", ""))


def serve(server):
    while True:
        try:
            s, _ = server.accept()
        except OSError:
            return
        threading.Thread(target=talk, args=(s,), daemon=True).start()


def talk(s):
    buf = b""
    while True:
        try:
            d = s.recv(4096)
        except OSError:
            return
        if not d:
            return
        buf += d
        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            m = json.loads(line)
            seen.append((now(), m["type"]))
            if m["type"] == "hello":
                peer[0] = s
                say(type="ready", workspace="ci", acks=True, holds=True)
            if m["type"] == "hold":
                say(type="held", on=True)
            if m["type"] == "go":
                say(type="held", on=False)
            if m["type"] == "stop":
                say(type="stopped")


server = socket.socket(socket.AF_UNIX)
server.bind(address)
server.listen(4)
threading.Thread(target=serve, args=(server,), daemon=True).start()
with open(info, "w") as f:
    json.dump(dict(version=1, pid=os.getpid(), address=address, token="c" * 32, focusedAt=now()), f)

subprocess.run(["defaults", "write", "dev.friedliver.companion", "wakeWord", "-bool", "false"])
subprocess.run(["defaults", "write", "dev.friedliver.companion", "wakeMuted", "-bool", "false"])
# Set up already: the first launch has a check of its own, which must find it not set up yet.
subprocess.run(["defaults", "write", "dev.friedliver.companion", "setupDone", "-bool", "true"])
started = now()
proc = subprocess.Popen([os.path.join(app, "Contents/MacOS/Companion")], env=dict(os.environ, COMPANION_EARS_FEED=feed), stdout=subprocess.DEVNULL, stderr=open(os.path.join(feed, "err"), "w"))


def log():
    try:
        return [(float(l.split(" ", 1)[0]), l.split(" ", 1)[1]) for l in open(os.path.join(feed, "log")).read().splitlines()]
    except OSError:
        return []


def wait(f, s):
    end = time.time() + s
    while time.time() < end:
        v = f()
        if v:
            return v
        time.sleep(0.01)


def after(at, kind):
    return next((t for t, k in seen if t >= at and k == kind), None)


def logged(at, text):
    return next((t for t, l in log() if t >= at and text in l), None)


def end_of_speech(path):
    w = wave.open(path)
    d = w.readframes(w.getnframes())
    v = [int.from_bytes(d[i:i + 2], "little", signed=True) for i in range(0, len(d), 2)]
    last = 0
    for i in range(0, len(v) - 320, 320):
        if (sum(x * x for x in v[i:i + 320]) / 320) ** 0.5 > 200:
            last = i + 320
    return last / 16


def play(name):
    src = os.path.join(clips, "lj-%s.wav" % name)
    at = now()
    shutil.copy(src, os.path.join(feed, "part"))
    os.rename(os.path.join(feed, "part"), os.path.join(feed, "clip.wav"))
    t = wait(lambda: logged(at, "clip"), 5) or at
    return at, t + end_of_speech(src)


rows, failed = [], []


def row(**r):
    rows.append(r)
    print(json.dumps(r), flush=True)
    if not r["ok"]:
        failed.append(r)


try:
    if not wait(lambda: peer[0], 30):
        raise SystemExit("::error::the Companion did not connect to the stand-in FriedLiver")
    time.sleep(3)
    for turn in range(2):
        for name, kind in [("stop-0", "stop"), ("stop-2", "stop"), ("wait-1", "hold"), ("stop-5", "stop"), ("stop-5", "stop")]:
            say(type="started", agent="", text="x")
            if not wait(lambda: any("open" == l for _, l in log()[-6:]), 8) and not wait(lambda: logged(0, "open"), 1):
                row(case=name, ok=False, why="its ears did not open")
                continue
            time.sleep(5)  # what she says of it ("On it.") is over
            at, word = play(name)
            got = wait(lambda: after(at, kind), 6)
            first = min([t for t in (after(at, "hold"), after(at, "stop")) if t] or [None], key=lambda t: t or 0)
            r = dict(case=name, ok=bool(got), heldMs=first and round(first - word), toldMs=got and round(got - word))
            if kind == "hold" and got:
                time.sleep(1.5)
                r["ok"] = after(at, "stop") is None and after(at, "go") is None  # and it stays held
            row(**r)
            say(type="stopped")
            time.sleep(2.5)
    # "Don't stop.": nothing is stopped; "Stop the music.": her own command, not the work's.
    say(type="started", agent="", text="x")
    time.sleep(5)
    at, _ = play("none-0")
    time.sleep(5)
    row(case="don't stop", ok=after(at, "stop") is None, held=after(at, "hold") is not None)
    say(type="stopped")
    time.sleep(2.5)
    # Over her voice: she is saying a long answer.
    say(type="started", agent="", text="x")
    time.sleep(3)
    at0 = now()
    say(type="said", agent="ci", text="The total of the five prices is four thousand two hundred and ten, and the sheet is saved in your folder. I also set the column to two places, as you asked last time, and the first row stays in view.")
    time.sleep(2.5)
    at, word = play("stop-0")
    got = wait(lambda: after(at, "stop"), 6)
    row(case="over her voice", ok=bool(got), toldMs=got and round(got - word))
    time.sleep(3)
    # The mute control: closed at once, and nothing counts then.
    say(type="started", agent="", text="x")
    time.sleep(4)
    at = now()
    open(os.path.join(feed, "mute"), "w").close()
    line = wait(lambda: next((l for t, l in log() if t >= at and l.startswith("mute")), None), 5)
    at, _ = play("stop-0")
    time.sleep(4)
    row(case="muted", ok=bool(line) and "open false" in line and after(at, "stop") is None and after(at, "hold") is None, said=line)
    alive = proc.poll() is None
    row(case="still running", ok=alive)
finally:
    if proc.poll() is not None:
        crash()
    proc.kill()
    subprocess.run(["defaults", "delete", "dev.friedliver.companion", "setupDone"])
    print(open(os.path.join(feed, "err")).read()[-3000:])
    subprocess.run(["defaults", "write", "dev.friedliver.companion", "wakeMuted", "-bool", "false"])
    for f in (address, info):
        try:
            os.unlink(f)
        except OSError:
            pass
    print("\n".join(l for _, l in log())[-6000:])
if failed:
    raise SystemExit("::error::%d of %d checks of the stop words failed" % (len(failed), len(rows)))
print("the stop words in the real app: ok")
