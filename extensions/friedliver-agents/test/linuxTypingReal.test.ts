// Typing on a real X server, of the test's own: what other programs can do to the keyboard while FriedLiver types (take
// every key, be there before, hold it, stop the helper), with plain X windows that count the keys they get. Only where
// Xvfb, openbox, xdotool and xinput are installed. The rest of typing on Linux is in linuxTyping.test.ts, without a desktop.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const HELPER = path.resolve(import.meta.dirname, '../native/linux/friedliver-linux.py');
const has = (tool: string) => spawnSync('which', [tool]).status === 0;
const READY = process.platform === 'linux' && ['python3', 'Xvfb', 'openbox', 'xdotool', 'xinput'].every(has);

/**
 * A window that counts its keys, told what to do by a line on standard input: "grab" (every key is its own from now on),
 * "text" (answers what they write; "slow": it takes 20 ms over each key, as a busy app), "count" (answers how many keys that write something it got). argv: name, and "popup" for a second window like a
 * tooltip; "popupgrab" one that takes every key, as an open menu does.
 */
const WINDOW = String.raw`
import ctypes as c, os, select, sys, time
l = c.CDLL('libX11.so.6'); V = c.c_void_p; U = c.c_ulong; I = c.c_int
l.XOpenDisplay.restype = V
for n in ('XDefaultRootWindow', 'XCreateSimpleWindow', 'XInternAtom', 'XkbKeycodeToKeysym'): getattr(l, n).restype = U
class Set(c.Structure):
    _fields_ = [('a', U * 4), ('i', I * 3), ('p', U * 2), ('s', I), ('em', c.c_long), ('dn', c.c_long), ('ov', I), ('cm', U), ('cu', U)]
for f, a in dict(XDefaultRootWindow=[V], XCreateSimpleWindow=[V, U, I, I, c.c_uint, c.c_uint, c.c_uint, U, U], XSelectInput=[V, U, c.c_long], XStoreName=[V, U, c.c_char_p], XMapRaised=[V, U], XSync=[V, I], XInternAtom=[V, c.c_char_p, I],
                 XPending=[V], XNextEvent=[V, V], XGrabKeyboard=[V, U, I, I, I, U], XChangeWindowAttributes=[V, U, U, V], XChangeProperty=[V, U, U, U, I, I, V, I], XkbKeycodeToKeysym=[V, c.c_ubyte, I, I]).items():
    getattr(l, f).argtypes = a
d = l.XOpenDisplay(None); root = l.XDefaultRootWindow(d)
def make(x, popup):
    w = l.XCreateSimpleWindow(d, root, x, 50, 200, 100, 1, 0, 0xffffff)
    l.XChangeProperty(d, w, l.XInternAtom(d, b'_NET_WM_PID', 0), 6, 32, 0, c.byref(c.c_ulong(os.getpid())), 1)
    l.XStoreName(d, w, sys.argv[1].encode())
    if popup:
        s = Set(); s.ov = 1
        l.XChangeWindowAttributes(d, w, 1 << 9, c.byref(s))
    l.XSelectInput(d, w, 1); l.XMapRaised(d, w)
    return w
w = make(50 if sys.argv[1] == 'app' else 400, False)
p = make(100, True) if 'popup' in sys.argv or 'popupgrab' in sys.argv else None
l.XSync(d, 0)
def grab(on):
    for _ in range(200):
        if l.XGrabKeyboard(d, on, 1, 1, 1, 0) == 0: return
        time.sleep(0.005)
if 'popupgrab' in sys.argv: grab(p)
l.XSync(d, 0)
print(w, flush=True)
keys, text, e = 0, '', (c.c_long * 32)()
l.XGetKeyboardMapping.argtypes = [V, c.c_ubyte, I, V]; l.XGetKeyboardMapping.restype = c.POINTER(U)
def take():
    global keys, text
    while l.XPending(d):
        l.XNextEvent(d, c.byref(e))
        if (e[0] & 0xffffffff) == 2 and 'slow' in sys.argv:
            time.sleep(0.02)
            # What the key means at the time the app comes to it.
            sym = l.XGetKeyboardMapping(d, (c.cast(e, c.POINTER(c.c_uint)))[21] & 0xff, 1, c.byref(I()))[0]
            text += '?' if not sym else chr(sym - 0x1000000 if sym > 0x1000000 else sym)
        if (e[0] & 0xffffffff) == 2 and l.XkbKeycodeToKeysym(d, (c.cast(e, c.POINTER(c.c_uint)))[21] & 0xff, 0, 0): keys += 1
while True:
    take()
    if select.select([sys.stdin], [], [], 0.002)[0]:
        line = sys.stdin.readline()
        if not line: break
        if line == 'grab\n': grab(w); l.XSync(d, 0); print('grabbed', flush=True)
        if line == 'text\n': l.XSync(d, 0); time.sleep(0.2); take(); print(text.encode('unicode_escape').decode(), flush=True)
        if line == 'count\n': l.XSync(d, 0); take(); print(keys, flush=True)
`;

/** What each script starts with: a server and a window manager of its own, ended with everything else however it ends. */
const START = String.raw`
import atexit, json, os, re, signal, subprocess, sys, time
HELPER, WINDOW = sys.argv[1], sys.argv[2]
kids = []
def run(*a, **k):
    p = subprocess.Popen(list(a), **{'stdin': subprocess.PIPE, 'stdout': subprocess.PIPE, 'stderr': subprocess.DEVNULL, 'text': True, **k}); kids.append(p); return p
@atexit.register
def end():
    for p in reversed(kids):
        if p.poll() is None: p.kill()
r, w = os.pipe()
run('Xvfb', '-displayfd', str(w), '-screen', '0', '900x600x24', '-nolisten', 'tcp', pass_fds=(w,))
os.environ['DISPLAY'] = ':' + os.read(r, 16).decode().strip()
os.environ['FL_LINUX_REEXEC'] = '1'
run('openbox')
for _ in range(200):
    if '_NET_SUPPORTING_WM_CHECK(WINDOW)' in subprocess.run(['xprop', '-root', '_NET_SUPPORTING_WM_CHECK'], capture_output=True, text=True).stdout: break
    time.sleep(0.02)
def window(name, *a):
    p = run(sys.executable, '-I', '-c', WINDOW, name, *a); p.w = int(p.stdout.readline()); return p
def ask(p, what):
    p.stdin.write(what + '\n'); p.stdin.flush(); return p.stdout.readline().strip()
def front(p):
    for _ in range(100):
        subprocess.run(['xdotool', 'windowactivate', str(p.w)], stderr=subprocess.DEVNULL); time.sleep(0.03)
        if subprocess.run(['xdotool', 'getactivewindow'], capture_output=True, text=True).stdout.strip() == str(p.w): time.sleep(0.1); return
    raise SystemExit('the window did not come to the front')
CHILD = '''
import importlib.util, os, sys
sp = importlib.util.spec_from_file_location('h', sys.argv[1]); h = importlib.util.module_from_spec(sp); pid, body = int(sys.argv[2]), sys.argv[3]; sys.argv = ['h']; sp.loader.exec_module(h)
exec(body)
'''
def helper(p, body): return run(sys.executable, '-B', '-c', CHILD, HELPER, str(p.pid), body)
def typing(p, n): return helper(p, "kb = h.Keyboard(pid); print('on', flush=True); h.type_text('ab' * %d, kb, 8); print('{}', flush=True)" % (n // 2))
def said(p): return json.loads(p.communicate()[0].strip().split('\n')[-1])
def down():
    out = subprocess.run(['xinput', 'query-state', 'Virtual core XTEST keyboard'], capture_output=True, text=True).stdout
    return re.findall(r'key\[(\d+)\]=down', out)
`;
function desktop(body: string): unknown {
  const r = spawnSync('python3', ['-I', '-B', '-c', `${START}\n${body}`, HELPER, WINDOW], { encoding: 'utf8', timeout: 60_000 });
  expect(r.stderr).toBe('');
  return JSON.parse(r.stdout.trim().split('\n').pop()!);
}

describe.skipIf(!READY)('typing on a real X server', () => {
  it('stops when a window that was open all along takes every key', () => {
    const out = desktop(`
other, app = window('other'), window('app'); front(app)
t = typing(app, 200); t.stdout.readline(); time.sleep(0.5); ask(other, 'grab'); s = said(t); time.sleep(0.2)
print(json.dumps({'other': int(ask(other, 'count')), 'app': int(ask(app, 'count')), **s}))`) as Record<string, number>;
    expect(out).toMatchObject({ other: 0, error: expect.stringMatching(/^another window took the keyboard/), of: 200 });
    // Every character said to be typed is in the app.
    expect(out.typed).toBe(out.app);
    expect(out.app).toBeGreaterThan(0);
  });

  it("types nothing into a prompt that has every key already, whatever tooltip the app shows; and into the app's own open list it does", () => {
    const before = (popup: string, grab: boolean) => desktop(`
other, app = window('other'), window('app', '${popup}'); front(app)
${grab ? "ask(other, 'grab')" : ''}
s = said(typing(app, 40)); time.sleep(0.2)
print(json.dumps({'other': int(ask(other, 'count')), 'app': int(ask(app, 'count')), **s}))`);
    expect(before('popup', true)).toMatchObject({ other: 0, app: 0, typed: 0 });
    expect(before('popup', false)).toEqual({ other: 0, app: 40 });
    expect(before('popupgrab', false)).toEqual({ other: 0, app: 40 });
  });

  it('every character on no key arrives, in an app that is slow to take its keys, and the keys are as before afterwards', () => {
    const out = desktop(`
app = window('app', 'slow'); front(app)
keymap = lambda: subprocess.run(['xmodmap', '-pke'], capture_output=True, text=True).stdout
was = keymap()
t = helper(app, "kb = h.Keyboard(pid); h.type_text('a\\u00e9\\u6f22b\\U0001f600\\u0301\\u00e9\\u5b57', kb, 8); h.finish({})"); t.communicate()
print(json.dumps({'text': ask(app, 'text').encode().decode('unicode_escape').encode('utf-16', 'surrogatepass').decode('utf-16'), 'same': keymap() == was}))`);
    expect(out).toEqual({ text: 'aé漢b😀\u0301é字', same: true });
  });

  it('leaves no key down wherever it is stopped', () => {
    const out = desktop(`
app = window('app'); front(app); stuck = 0
for i in range(24):
    t = typing(app, 2000); t.stdout.readline(); time.sleep(0.15 + i * 0.0013); (t.terminate if i % 2 else t.kill)(); t.wait(); time.sleep(0.02)
    left = down(); stuck += len(left)
    for k in left: subprocess.run(['xdotool', 'keyup', k])
print(json.dumps({'stuck': stuck, 'typed': int(ask(app, 'count')) > 100}))`);
    expect(out).toEqual({ stuck: 0, typed: true });
  });

  it('a key that was left down is let go when asked (release typed)', () => {
    const out = desktop(`
app = window('app'); front(app); subprocess.run(['xdotool', 'keydown', 'a']); was = down()
r = subprocess.run([sys.executable, '-I', '-B', HELPER, 'release', str(app.pid), 'typed', '0'], capture_output=True, text=True, env={**os.environ, 'FL_LINUX_MODE': 'ui'}).stdout
print(json.dumps({'was': len(was), 'now': len(down()), 'said': json.loads(r)}))`);
    expect(out).toEqual({ was: 1, now: 0, said: { trusted: true, ok: true } });
  });

  it('does not hang the desktop when it freezes while it holds the X server', () => {
    const out = desktop(`
app = window('app'); front(app)
t = helper(app, "L = h.xlib(); L.keyboard(); L.alone(True); print('held', flush=True); import time; time.sleep(30)"); t.stdout.readline(); os.kill(t.pid, signal.SIGSTOP)
began = time.time()
try: subprocess.run(['xdotool', 'getmouselocation'], timeout=8, capture_output=True); s = time.time() - began
except subprocess.TimeoutExpired: s = 99
# One that does not freeze goes on as before.
u = helper(app, "import time; L = h.xlib(); L.keyboard()\\nfor _ in range(3): L.alone(True); L.alone(False); time.sleep(0.6)\\nprint('fine')")
print(json.dumps({'s': s, 'ended': t.wait(5), 'other': u.communicate()[0].strip()}))`) as { s: number };
    expect(out).toMatchObject({ ended: -9, other: 'fine' });
    expect(out.s).toBeLessThan(2.5);
  });
});
