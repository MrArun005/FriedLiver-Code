// Typing on Linux, the part that needs no desktop: how native/linux/friedliver-linux.py splits text into lines and
// Return keys, and that it waits for a typed line to show in the field before pressing Return (a URL typed with a
// newline into an address bar went to "…/fil" when Return came straight after the typing). The helper is loaded as a
// module by python3 (no X display, no AT-SPI) with the field's text stood in for; skipped where there is no python3.
import { describe, expect, it } from 'vitest';
import { py, python } from './linuxPy';
import { TYPED_CASES } from './typedCases';

// The clock and sleeps are only as fine as the system's timer (about 16 ms on Windows).
const SLACK = 0.04;

/** The app's process is there (its /proc entry, which only Linux has), so that the helper's whole `type` runs on any system. */
const THERE = "there = os.path.exists\nos.path.exists = lambda p: str(p) == f'/proc/{os.getpid()}' or there(p)";

describe.skipIf(!python)('typing on Linux: into what is no text field', () => {
  it('goes to a cell, a canvas or a plain window, and never to a button, a menu, a list or a dialog', () => {
    const out = py(
      [
        'h.role_word = lambda e: e',
        'on = ["cell", "table", "group", "image", "canvas", "button", "menu item", "checkbox", "list", "link", "tab"]',
        'print(json.dumps({"on": {r: h.types_unchecked("window", r) for r in on}, "window": h.types_unchecked("window", None), "dialog": h.types_unchecked("dialog", None)}))',
      ].join('\n'),
    );
    const yes = { cell: true, table: true, group: true, image: true, canvas: true };
    const no = { button: false, 'menu item': false, checkbox: false, list: false, link: false, tab: false };
    expect(out).toEqual({ on: { ...yes, ...no }, window: true, dialog: false });
  });

  it('finds the field that has the keyboard past a tab that says it has it too', () => {
    const find = (kids: string) =>
      py(
        [
          'h.states = lambda e: e',
          'h.has = lambda e, s, st=None: s in e["s"]',
          'h.kids = lambda e: e.get("k", [])',
          'h.child_count = lambda e: 17179869184 if e.get("k", 0) is None else 0',
          'h.is_secure = lambda e: e["n"] == "password"',
          'h.role_name = lambda e: e["n"]',
          `r = h.focused_in({"n": "frame", "s": ["SHOWING"], "k": ${kids}})`,
          'print(json.dumps(r and r["n"]))',
        ].join('\n'),
      );
    const tab = '{"n": "page tab", "s": ["SHOWING", "FOCUSED"]}';
    expect(find(`[${tab}, {"n": "entry", "s": ["SHOWING", "FOCUSED"]}]`)).toBe('entry');
    expect(find(`[${tab}, {"n": "password", "s": ["SHOWING", "FOCUSED"]}]`)).toBe('password');
    expect(find(`[${tab}]`)).toBe('page tab');
    expect(find('[]')).toBeNull();
    // A sheet that has the keyboard is the answer: its cells are never gone through.
    expect(find('[{"n": "table", "s": ["SHOWING", "FOCUSED"], "k": None}, {"n": "entry", "s": ["SHOWING", "FOCUSED"]}]')).toBe('table');
    expect(find('[{"n": "table", "s": ["SHOWING"], "k": None}, {"n": "entry", "s": ["SHOWING", "FOCUSED"]}]')).toBe('entry');
    expect(find('[{"n": "table", "s": ["SHOWING"], "k": None}]')).toBeNull();
    expect(find(`[${tab}, {"n": "table", "s": ["SHOWING"], "k": None}, {"n": "entry", "s": ["SHOWING", "FOCUSED"]}]`)).toBe('entry');
  });

  it('works in the dialog that waits over the window, not in the window under it', () => {
    const over = (state: string) =>
      py(
        [
          'h.stacking = lambda: [9, 20, 10]',
          'h.window_pid = lambda w: 1 if w != 9 else 2',
          'h.geometry = lambda w: {"x": 0}',
          `h.prop = lambda w, n: ("window id # 0xa" if n == "WM_TRANSIENT_FOR" else "${state}") if w == 20 else ""`,
          'print(json.dumps(h.dialog_over(10, 1)))',
        ].join('\n'),
      );
    expect(over('_NET_WM_STATE(ATOM) = _NET_WM_STATE_MODAL')).toBe(20);
    expect(over('')).toBe(10);
  });
});

describe.skipIf(!python)('typing on Linux: lines and Return', () => {
  it('types each line and presses Return between, after the line just typed', () => {
    const steps = (v: string) => py(`print(json.dumps(h.typing_steps(${JSON.stringify(v)})))`);
    expect(steps('https://example.com/file\n')).toEqual([['type', 'https://example.com/file'], ['return', 'https://example.com/file']]);
    expect(steps('one\r\ntwo\rthree')).toEqual([['type', 'one'], ['return', 'one'], ['type', 'two'], ['return', 'two'], ['type', 'three']]);
    expect(steps('a\n\nb')).toEqual([['type', 'a'], ['return', 'a'], ['return', ''], ['type', 'b']]);
    expect(steps('\n')).toEqual([['return', '']]);
    expect(steps('plain')).toEqual([['type', 'plain']]);
  });

  it('presses Return as soon as the line shows in the field, and not when it never does', () => {
    const out = py(
      [
        'h.RETURN_WAIT_S = 0.3',
        // The field fills a moment after the typing returns, as an address bar does.
        'start = time.monotonic()',
        'h.text_of = lambda f: f["text"] if time.monotonic() - start > f["after"] else f["text"][:-2]',
        'fills = {"text": "https://example.com/file", "after": 0.1}',
        'arrived = h.line_arrived(fills, "https://example.com/file")',
        'took = time.monotonic() - start',
        'start = time.monotonic()',
        'never = h.line_arrived({"text": "/fil", "after": 99}, "https://example.com/file")',
        'waited = time.monotonic() - start',
        'print(json.dumps({"arrived": arrived, "took": took, "never": never, "waited": waited}))',
      ].join('\n'),
    ) as { arrived: boolean; took: number; never: boolean; waited: number };
    expect(out.arrived).toBe(true);
    expect(out.took).toBeGreaterThanOrEqual(0.1 - SLACK);
    expect(out.took).toBeLessThan(0.3);
    expect(out.never).toBe(false);
    expect(out.waited).toBeGreaterThanOrEqual(0.3 - SLACK);
  });

  it('pauses briefly where the field cannot be read, and not at all after an empty line', () => {
    const out = py(
      [
        'h.text_of = lambda f: None',
        'start = time.monotonic()',
        'unread = h.line_arrived(object(), "x")',
        'none = h.line_arrived(None, "x")',
        'paused = time.monotonic() - start',
        'start = time.monotonic()',
        'empty = h.line_arrived(None, "")',
        'print(json.dumps({"unread": unread, "none": none, "paused": paused, "empty": empty, "emptyTook": time.monotonic() - start, "pause": h.RETURN_PAUSE_S}))',
      ].join('\n'),
    ) as { unread: boolean; none: boolean; paused: number; empty: boolean; emptyTook: number; pause: number };
    expect([out.unread, out.none, out.empty]).toEqual([true, true, true]);
    expect(out.paused).toBeGreaterThanOrEqual(2 * out.pause - SLACK);
    expect(out.paused).toBeLessThan(2 * out.pause + 0.5);
    expect(out.emptyTook).toBeLessThan(out.pause);
  });

  it('a line the app tidied up (a capital, curly quotes, a no-break space) has arrived', () => {
    const arrived = (field: string, line: string) => py(`h.RETURN_WAIT_S = 0.05\nh.text_of = lambda f: f\nprint(json.dumps(h.line_arrived(${JSON.stringify(field)}, ${JSON.stringify(line)})))`);
    expect(arrived('Hello', 'hello')).toBe(true);
    expect(arrived('it\u2019s \u201cdone\u201d\u00a0', 'it\'s "done" ')).toBe(true);
    expect(arrived('helo', 'hello')).toBe(false);
  });

  it("another app's window of the same process is not the window to work in; its own dialog is", () => {
    const other = (transient: string, theirs: string) =>
      py([
        'h.active_window = lambda: 2',
        'h.window_pid = lambda w: 7',
        `h.prop = lambda w, name: ${JSON.stringify(transient)}`,
        `h.window_classes = lambda w: ["libreoffice", "libreoffice-calc"] if w == 1 else ["libreoffice", ${JSON.stringify(theirs)}]`,
        'print(json.dumps(h.other_app_in_front(1)))',
      ].join('\n'));
    expect(other('WM_TRANSIENT_FOR:  not found.', 'libreoffice-writer')).toBe(true);
    expect(other('WM_TRANSIENT_FOR:  not found.', 'libreoffice-calc')).toBe(false);
    expect(other('WM_TRANSIENT_FOR(WINDOW): window id # 0x1', 'soffice')).toBe(false);
  });

  it.skipIf(process.platform !== 'linux')('serve: a request that reads its input comes to the end of it and answers', () => {
    const b64 = (v: unknown) => Buffer.from(JSON.stringify(v), 'utf8').toString('base64');
    // copy reads all of its input first; with no xclip, or no display, it then says so. Before, it never ended.
    const out = py(
      [
        'import base64, subprocess, threading',
        'p = subprocess.Popen([sys.executable, "-I", "-B", sys.argv[1], "serve"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)',
        'threading.Timer(12, p.kill).start()',
        `p.stdin.write(b"${b64({ id: '1', op: 'ui', data: { args: ['copy'], env: {}, input: 'hello' } })}\\n"); p.stdin.flush()`,
        'lines = [json.loads(base64.b64decode(p.stdout.readline() or b"e30=")) for _ in range(2)]',
        'print(json.dumps([l.get("id") for l in lines]), flush=True)',
        'p.kill()',
        'import os; os._exit(0)',
      ].join('\n'),
    );
    expect(out).toEqual(['ready', '1']);
  });
});

it.skipIf(!python)('falls back to the sole active X11 client only when it is unambiguous', () => {
  expect(py([
    'from types import SimpleNamespace',
    'h.WAYLAND = False',
    'props = {"_NET_CLIENT_LIST_STACKING": "", "_NET_CLIENT_LIST": "0x12", "_NET_ACTIVE_WINDOW": "0x12, 0x0"}',
    'h.x = lambda *args: SimpleNamespace(returncode=1, stdout=props.get(args[-1], ""))',
    'cases = [h.stacking()]',
    'props["_NET_ACTIVE_WINDOW"] = "0x14"',
    'cases.append(h.stacking())',
    'props["_NET_CLIENT_LIST"] = "0x12, 0x14"',
    'cases.append(h.stacking())',
    'props["_NET_CLIENT_LIST_STACKING"] = "0x12, 0x14"',
    'cases.append(h.stacking())',
    'print(json.dumps(cases))',
  ].join('\n'))).toEqual([[18], [], [], [20, 18]]);
});

describe.skipIf(!python)('a short text for something that is no text field', () => {
  it('never has the same key twice in one piece: KCalc takes no key whose button is still going down', () => {
    expect(py('print(json.dumps([h.unhurried(t) for t in ["48879", "100200", "555", "12", ""]]))')).toEqual([['48', '879'], ['10', '02', '0', '0'], ['5', '5', '5'], ['12'], []]);
  });
});

describe.skipIf(!python)("a window's picture", () => {
  /** `menus_over` for window 5 of process 701, with other windows: [id, pid, x, y, is a client on top]. */
  const over = (...windows: [number, number, number, boolean][]) =>
    py(`
ws = {5: (701, 0)}
clients = [5]
for w, pid, x, client in ${JSON.stringify(windows).replaceAll('true', 'True').replaceAll('false', 'False')}:
    ws[w] = (pid, x)
    if client:
        clients.insert(0, w)
h.stacking = lambda: clients
h.window_pid = lambda w: ws[w][0]
h.geometry = lambda w: {'x': ws[w][1], 'y': 0, 'width': 100, 'height': 100}
class R: pass
def x(*a, **k):
    r = R()
    r.stdout = '\\n'.join('     %#x (has no name): ()  100x100+%d+0  +0+0' % (w, ws[w][1]) for w in ws if w != 5) if '-root' in a else '  0 children.'
    return r
h.x = x
print(json.dumps(h.menus_over(5)))
`);

  it('takes in its own open menu, and nothing of another program', () => {
    expect(over(), 'no menu').toBe(false);
    expect(over([9, 701, 50, false]), 'its own menu').toBe(true);
    expect(over([9, 701, 500, false]), 'its menu, elsewhere').toBe(false);
    expect(over([9, 702, 50, false]), "another program's popup").toBe(false);
    expect(over([9, 701, 50, false], [10, 702, 50, true]), 'another window over it').toBe(false);
  });
});

/**
 * Typing with the desktop stood in for: window 5 (process 7) has the keyboard, and `at` (Python, run after each key with
 * `n`, how many were sent) changes what has it. `lib`: libX11's answers, which `Keyboard` asks directly.
 */
const typed = (text: string, at: string, setup = '') =>
  py(`
import io, contextlib
now = {'active': 5, 'focus': [51, 5, 90], 'popup': False, 'grab': False, 'mine': False, 'within': '', 'mods': False, 'slip': None}
pids = {5: 7, 6: 7, 51: None, 90: None, 8: 9}
sent, asked = [], []
class Lib:
    root = 1
    def children(self, w): return (0, [90, *([6] if now['popup'] else [])])
    def focus_chain(self): return now['focus']
    # X says only that some program has every key; whether it is the app's own (its open list) is told by a key that reaches it.
    def grabbed(self, w=None): return now['grab']
    def listen(self, w): return {'to': w}
    def reaches(self, ear): return now['mine']
    # As the helper had them before (21b5d24), so that these tests can be run on it.
    def watch_mapped(self): pass
    def mapped(self): return []
    def prop(self, w, name): return ('WINDOW', 32, [now['active']])
    def keyboard(self): return {**{ord(c): (ord(c), False) for c in 'abcdefghijklmnopqrstuvwxyz '}, 0xFFE1: (50, False), ord('A'): (ord('a'), True)}
    # No key to spare for a character on none, unless now['spare']: then xdotool types it.
    def bind(self, sym): return sym if now.get('spare') else None
    def unmodified(self): return not now['mods']
    def alone(self, yes):
        # What another program did between the last look and the server being held.
        if yes and now['slip']:
            now['slip'], change = None, now['slip']
            now.update(change)
    def strike(self, codes, down=True):
        if down:
            sent.append(''.join('⇧' if c == 50 else chr(c) for c in codes))
            after()
class T:
    def type(self, ch, delay): sent.append('xdotool ' + ch); after(); return True
    def close(self): pass
def after():
    n = len(sent)
    ${at || 'pass'}
lib = Lib()
h.WORKER, h.Typist, h.xlib = True, T, lambda: lib
h.active_window, h.window_pid, h.stacking = lambda: now['active'], lambda w: pids.get(w), lambda: [5]
h.geometry = lambda w: {'x': 0, 'y': 0, 'width': 9, 'height': 9}
${setup}
kb = h.Keyboard(7, lambda: asked.append(1) or now['within'])
said = io.StringIO()
try:
    with contextlib.redirect_stdout(said): h.type_text(${JSON.stringify(text)}, kb, 0)
except h.Finished: pass
print(json.dumps({'sent': sent, 'asked': len(asked), 'error': json.loads(said.getvalue() or '{}').get('error', '')}))
`) as { sent: string[]; asked: number; error: string };
const stopped = (why: string, n: number, of: number) => `${why}, so typing stopped after ${n} of ${of} characters: the text is not all typed`;

describe.skipIf(!python)('a prompt that comes up while text is typed on Linux', () => {
  it('gets none of it: what has the keyboard is looked at before every character', () => {
    expect(typed('hello', '')).toMatchObject({ sent: [...'hello'], error: '' });
    const other = stopped('another window took the keyboard', 2, 5);
    expect(typed('hello', "if n == 2: now['active'] = 8"), 'another window in front').toMatchObject({ sent: ['h', 'e'], error: other });
    expect(typed('hello', "if n == 2: now['active'] = 6"), "another window of the app's own").toMatchObject({ sent: ['h', 'e'], error: other });
    expect(typed('hello', "if n == 2: now['focus'] = [8]"), 'the keyboard alone, with the window still the active one').toMatchObject({ sent: ['h', 'e'], error: other });
    expect(typed('hello', "if n == 2: now['focus'] = []"), 'nothing').toMatchObject({ sent: ['h', 'e'], error: other });
    expect(typed('hello', "if n == 2: now['grab'] = True"), 'every key taken by a grab, by a window that was there before').toMatchObject({ sent: ['h', 'e'], error: other });
    expect(typed('hello', "if n == 2: now['within'] = kb.PASSWORD"), 'a password field of the same window').toMatchObject({ sent: ['h', 'e'], error: stopped('a password field took the keyboard', 2, 5) });
    expect(typed('hello', '', "now['grab'] = True"), 'taken before the first').toMatchObject({ sent: [], error: stopped('another window took the keyboard', 0, 5) });
  });

  it('that comes up after the last look, before the key, gets none of it either', () => {
    for (const change of ["{'active': 8, 'focus': [8]}", "{'focus': [8]}", "{'grab': True}"]) {
      // The app is asked once more first, so the change comes after that look too.
      expect(typed('hello', `if n == 2: now['slip'] = ${change}`), change).toMatchObject({ sent: ['h', 'e'], error: stopped('another window took the keyboard', 2, 5) });
    }
  });

  it("goes on into the app's own open list, but not where a tooltip of the app hides that another program has the keys", () => {
    expect(typed('hello', "if n == 2: now.update(popup=True, grab=True, mine=True)")).toMatchObject({ sent: [...'hello'], error: '' });
    const none = { sent: [], error: stopped('another window took the keyboard', 0, 5) };
    expect(typed('hello', '', 'now.update(popup=True, grab=True)'), 'there before').toMatchObject(none);
    expect(typed('hello', '', 'now.update(popup=True, grab=True)\nLib.listen = lambda self, w: None'), 'X cannot say who').toMatchObject(none);
    expect(typed('hello', "if n == 2: now.update(popup=True, grab=True)")).toMatchObject({ sent: ['h', 'e'] });
  });

  it('stops it where what has the keyboard cannot be told', () => {
    expect(typed('hello', "if n == 2: del now['active']")).toMatchObject({ sent: ['h', 'e'], error: stopped('what has the keyboard could not be told', 2, 5) });
  });

  it('is looked for the same way before what only xdotool can type', () => {
    expect(typed('aAé', '')).toMatchObject({ sent: ['a', '⇧a', 'xdotool é'], error: '' });
    expect(typed('aé', '', "now['spare'] = True")).toMatchObject({ sent: ['a', String.fromCharCode(0xe9)], error: '' });
    expect(typed('ab', '', "now['mods'] = True"), 'a key held down').toMatchObject({ sent: ['xdotool a', 'xdotool b'], error: '' });
    expect(typed('éüß', "if n == 2: now['active'] = 8")).toMatchObject({ sent: ['xdotool é', 'xdotool ü'], error: stopped('another window took the keyboard', 2, 3) });
  });

  /** `within` answers only after `s` seconds. */
  const slow = (s: number, most = 30) => `own = h.Keyboard.lost\ndef lost(kb):\n    kb.within, kb.most = lambda: time.sleep(${s}) or now['within'], ${most}\n    return own(kb)\nh.Keyboard.lost = lost`;
  it('is asked of a slow app before every character too', () => {
    expect(typed('hello', '', slow(0.03))).toMatchObject({ sent: [...'hello'], error: '' });
    expect(typed('hello there', "if n == 2: now['within'] = kb.PASSWORD", slow(0.03))).toMatchObject({ sent: ['h', 'e'], error: stopped('a password field took the keyboard', 2, 11) });
  });

  it('is typed nothing into, or no more, where the app takes too long to say', () => {
    const late = 'the app takes too long to say what has the keyboard';
    expect(typed('hello there', '', slow(0.05, 0.2)), 'before the first').toMatchObject({ sent: [], error: stopped(late, 0, 11) });
    const later = typed('hello there', "if n == 2: kb.spent = 99", slow(0.001));
    expect(later).toMatchObject({ sent: ['h', 'e'], error: stopped(late, 2, 11) });
  });

  it('is not asked after of an app that answers nothing at all: once, then only X says where the keys go', () => {
    // As the library raises it when the app does not reply in time.
    const silent = "class GError(Exception): pass\ndef within():\n    asked.append(1)\n    raise GError('atspi_error: timeout from dbind (1)')\nown = h.Keyboard.__init__\ndef init(kb, pid, w=None): own(kb, pid, within)\nh.Keyboard.__init__ = init";
    expect(typed('hello there', '', silent)).toMatchObject({ sent: [...'hello there'], asked: 1, error: '' });
    expect(typed('hello there', "if n == 2: now['active'] = 8", silent), 'another window').toMatchObject({ sent: ['h', 'e'], asked: 1, error: stopped('another window took the keyboard', 2, 11) });
    expect(typed('hello there', "if n == 2: now['grab'] = True", silent), 'every key taken').toMatchObject({ sent: ['h', 'e'], error: stopped('another window took the keyboard', 2, 11) });
    // Any other error is not taken for silence.
    expect(typed('hello', '', silent.replace('timeout from dbind', 'something else'))).toMatchObject({ sent: [], error: stopped('what has the keyboard could not be told', 0, 5) });
  });

  it('gets no single key', () => {
    const key = (change: string) => (typed('', '', `kb = h.Keyboard(7)\nnow.update(${change})\nlib.l = type('L', (), {'XStringToKeysym': type('F', (), {'__call__': lambda s, n: ord('a')})()})()\nlib.c = __import__('ctypes')\nsent.append(repr(kb.key('a')))`) as { sent: string[] }).sent;
    expect(key('')).toEqual(['a', "('', True)"]);
    expect(key('active=8')).toEqual(["('another window took the keyboard', False)"]);
  });
});

/** The helper's whole `type` for an app whose field `a` has the keyboard until `n` steps (lines, Returns) were sent, and `b` after. */
const typeSteps = (text: string, after: number, b: { secure?: boolean }) =>
  py(`
import io, contextlib, os
${THERE}
sent = []
class F:
    def __init__(self, name, secure): self.name, self.secure = name, secure
    def clear_cache_single(self): pass
    def get_collection_iface(self): return None
a, b = F('a', False), F('b', ${b.secure ? 'True' : 'False'})
at = lambda: b if len(sent) >= ${after} else a
class K:
    WINDOW, PASSWORD, mute = 'another window took the keyboard', 'a password field took the keyboard', False
    def __init__(self, pid, within=None): self.within = None
    def lost(self): return self.within() if self.within else ''
    def key(self, combo):
        why = self.lost()
        if not why: sent.append(combo)
        return why, not why
def type_text(text, kb, delay, done=0, of=0):
    h.stop_if(kb.lost(), done, of)
    sent.append(text)
h.Keyboard, h.type_text, h.WORKER, h.MODE = K, type_text, True, 'ui'
h.ARGS = ['type', str(os.getpid())]
h.INPUT = {'ui': ()}
h.read_stdin = lambda: ${JSON.stringify(text)}
h.front_window, h.window_title, h.atspi_app, h.roots, h.other_app_in_front = lambda p: 5, lambda w: '', lambda p: 1, lambda *q: [F('front', False), None], lambda w: False
h.bring_to_front, h.focused_in, h.is_secure, h.takes_text = lambda p, w: True, lambda f: at(), lambda e: e.secure, lambda e: True
h.has = lambda e, name, st=None: name == 'FOCUSED' and e is at()
h.text_of, h.picture, h.line_arrived, h.focused_pid = lambda e: None, lambda w: None, lambda *q: True, lambda: os.getpid()
said = io.StringIO()
try:
    with contextlib.redirect_stdout(said): h.ui_main()
except h.Finished: pass
print(json.dumps({'sent': sent, 'said': json.loads(said.getvalue())}))
`) as { sent: string[]; said: { error?: string; typed?: number; of?: number; ok?: boolean } };

describe.skipIf(!python)('a Return that moves the keyboard on to a password field', () => {
  it('ends the typing, and how much was typed before is said', () => {
    // After the Return, and after the next line, before its own Return.
    expect(typeSteps('sam\nhello\n', 2, { secure: true })).toEqual({ sent: ['sam', 'Return'], said: { trusted: true, error: stopped('a password field took the keyboard', 4, 10), typed: 4, of: 10 } });
    expect(typeSteps('sam\nhello\n', 3, { secure: true })).toEqual({ sent: ['sam', 'Return', 'hello'], said: { trusted: true, error: stopped('a password field took the keyboard', 9, 10), typed: 9, of: 10 } });
    expect(typeSteps('sam\nhello\n', 2, {})).toMatchObject({ sent: ['sam', 'Return', 'hello', 'Return'], said: { ok: true } });
  });
});

/** The helper's whole `type` into a field that held `before`, with the cursor at `at` (or [from, to] selected), and holds `after` once it was typed. */
type Typing = { before: string; at: number | [number, number]; typed: string; after: string };
type Typed = { ok?: boolean; held?: boolean; rewritten?: string; error?: string; typed?: number };
/** Each case in a process of its own, forked from one that has the helper loaded: loading it for each took half a minute on a slow Mac. */
const typedAll = (cases: readonly Typing[]): Typed[] => (process.platform === 'win32' && cases.length > 1 ? cases.flatMap((c) => typedAll([c])) : typedHere(cases));
const typedHere = (cases: readonly Typing[]) => py(`
import io, contextlib, os
${THERE}
def case(before, a, b, value, after):
  sent = []
  class F:
      def clear_cache_single(self): pass
  f = F()
  class K:
      PASSWORD, mute = '', False
      def __init__(self, pid, within=None): self.within = None
  class Text:
      @staticmethod
      def get_n_selections(e): return 0 if a == b else 1
      @staticmethod
      def get_selection(e, n): return type('R', (), {'start_offset': a, 'end_offset': b})
      @staticmethod
      def get_caret_offset(e): return a
  h.Atspi = type('A', (), {'Text': Text, 'set_timeout': lambda *q: None})
  h.Keyboard, h.type_text, h.WORKER, h.MODE, h.ARRIVE_S = K, lambda *q: sent.append(q[0]), True, 'ui', 0.1
  h.ARGS, h.INPUT, h.read_stdin = ['type', str(os.getpid())], {'ui': ()}, lambda: value
  h.front_window, h.window_title, h.atspi_app, h.roots, h.other_app_in_front = lambda p: 5, lambda w: '', lambda p: 1, lambda *q: [F(), None], lambda w: False
  h.bring_to_front, h.focused_in, h.is_secure, h.takes_text, h.has = lambda p, w: True, lambda g: f, lambda e: False, lambda e: True, lambda e, name, st=None: name == 'FOCUSED'
  h.text_of, h.picture, h.focused_pid = lambda e: after if sent else before, lambda w: None, lambda: os.getpid()
  said = io.StringIO()
  try:
      with contextlib.redirect_stdout(said): h.ui_main()
  except h.Finished: pass
  return json.loads(said.getvalue())
out = []
for c in json.loads(${JSON.stringify(JSON.stringify(cases.map((c) => [c.before, ...(typeof c.at === 'number' ? [c.at, c.at] : c.at), c.typed, c.after])))}):
  # Windows has no fork: there each case comes alone (typedAll below).
  if not hasattr(os, 'fork'):
    out.append(case(*c))
    continue
  r, w = os.pipe()
  if not os.fork():
    try: os.write(w, json.dumps(case(*c)).encode())
    finally: os._exit(0)
  os.close(w)
  with os.fdopen(r) as f: out.append(json.loads(f.read()))
  os.wait()
print(json.dumps(out))
`) as Typed[];
const typedInto = (before: string, at: number | [number, number], typed: string, after: string) => typedAll([{ before, at, typed, after }])[0];

describe.skipIf(!python)('typed text read back on Linux', () => {
  it('a character that did not arrive is said, also where the field held the same text before', () => {
    const was = 'quick é end ';
    for (const [value, came, lacks] of [['quick é end ', 'quick  end ', 'é'], ['漢字 ok', '字 ok', '漢'], ['ok 😀', 'ok ', '😀'], ['aaa', 'aa', 'a'], ['hello world', 'helloworld', ' ']] as const) {
      const before = value + was;
      const r = typedInto(before, before.length, value, before + came);
      expect(r.error, value).toContain('came out wrong');
      expect(r.error, value).toMatch(new RegExp(`without '${lacks}'$`, 'u'));
      expect(r).not.toHaveProperty('ok');
    }
    // One taken for another key.
    expect(typedInto('', 0, 'é漢', '漢漢').error).toContain("without 'é'");
    // Over what was selected.
    expect(typedInto('old é text', [0, 10], 'new é text', 'new  text').error).toContain("without 'é'");
  });

  it('is judged by the same rule as on Windows and the Mac', () => {
    const all = typedAll(TYPED_CASES);
    expect(all).toHaveLength(TYPED_CASES.length);
    for (const [i, c] of TYPED_CASES.entries()) {
      const r = all[i];
      const is = r.error ? 'wrong' : r.rewritten ? 'rewritten' : r.held ? 'in' : '';
      expect(is, `${c.typed} in ${c.before}: ${c.after}`).toBe(c.is);
    }
  });

  it('one that arrived is held: at the end, in the middle, over the same text, composed another way, with a capital', () => {
    const was = 'quick é end ';
    expect(typedInto(was, was.length, was, was + was)).toMatchObject({ ok: true, held: true });
    expect(typedInto('ab', 1, '漢😀', 'a漢😀b')).toMatchObject({ ok: true, held: true });
    expect(typedInto(was, [0, was.length], was, was)).toMatchObject({ ok: true, held: true });
    expect(typedInto('', 0, 'cafe\u0301', 'caf\u00e9')).toMatchObject({ ok: true, held: true });
    expect(typedInto('', 0, 'hello', 'Hello')).toMatchObject({ ok: true, held: true });
    // Into a number that is written anew.
    expect(typedInto('1,234', 5, '5', '12,345')).toMatchObject({ ok: true });
    // An address bar's completion, an editor's bracket.
    expect(typedInto('', 0, 'goo', 'google.com')).toMatchObject({ ok: true });
  });

  it('is no error where the app writes it its own way, and what it shows is told', () => {
    for (const [before, value, after] of [['', '1234567', '1,234,567'], ['', '3/4/2026', '03/04/2026'], ['', 'teh cat', 'the cat'], ['', 'so :) then', 'so 🙂 then'], ['', 'a -- b', 'a — b'], ['x = ', 'f(1)', 'x = f( 1 )']] as const) {
      const r = typedInto(before, before.length, value, after);
      expect(r, value).toMatchObject({ ok: true, rewritten: after });
      expect(r).not.toHaveProperty('error');
    }
  });
});

/** `act … press` on a GTK button: whether a real click was made, with the pointer at `at` before, and what the app says is at the button's centre. */
const pressed = (over: { role?: string; toolkit?: string; under?: string; at?: string } = {}) =>
  py(`
class C:
    def get_extents(self, kind): return type('B', (), {'x': 10, 'y': 10, 'width': 20, 'height': 20})
    def contains(self, x, y, kind): return True
class E:
    def get_toolkit_name(self): return ${JSON.stringify(over.toolkit ?? 'gtk')}
    def get_component_iface(self): return C()
ran, at = [], [${JSON.stringify(over.at ?? 'x:1 y:1')}]
def x(*args, **k):
    r = type('R', (), {'returncode': 0, 'stdout': at[0] if args[1] == 'getmouselocation' else ''})
    if args[1] == 'mousemove': at[0] = f'x:{args[2]} y:{args[3]}'
    if args[1] in ('mousemove', 'click'): ran.append(' '.join(args[1:]))
    return r
h.Atspi = type('A', (), {'CoordType': type('T', (), {'SCREEN': 0})})
h.x, h.SETTLE_S, h.role_name, h.has = x, 0, lambda e: ${JSON.stringify(over.role ?? 'push button')}, lambda e, s: True
h.extents, h.active_window, h.geometry, h.owner_at = lambda e: (10, 10, 20, 20), lambda: 5, lambda w: {'x': 0, 'y': 0, 'width': 99, 'height': 99}, lambda x, y: (7, 5)
h.under = lambda front, x, y: {'id': ${JSON.stringify(over.under ?? '0.1')}}
print(json.dumps({'ok': h.click_button(E(), 5, None, '0.1'), 'ran': ran}))
`) as { ok: boolean; ran: string[] };

describe.skipIf(!python)("a GTK button's press", () => {
  it('is a real click, so that a dialog it opens is not opened from inside an AT-SPI call (Xournal++ Save: it then hung at the first key)', () => {
    expect(pressed()).toEqual({ ok: true, ran: ['mousemove 20 20', 'click 1'] });
    // The same button again, with the pointer there already.
    expect(pressed({ at: 'x:20 y:20' })).toEqual({ ok: true, ran: ['mousemove 20 20', 'click 1'] });
  });
  it('is left to AT-SPI where the button is not what is there, for other controls and other toolkits', () => {
    for (const over of [{ under: '0.2' }, { role: 'toggle button' }, { toolkit: 'Chromium' }, { toolkit: 'Qt' }]) expect(pressed(over), JSON.stringify(over)).toEqual({ ok: false, ran: [] });
  });
});

/**
 * The helper's whole `type` into a Qt window whose panel says it has the keyboard while something in it does (a stand-in for
 * the app: every question goes to its controls). After `at` characters `then` (Python) moves the keyboard on.
 */
const intoPanel = (at: number, then: string, setup = '', args = "['type', str(os.getpid())]") =>
  py(`
import io, contextlib, os
${THERE}
class St:
    def __init__(self, *on): self.on = on
    def contains(self, s): return s in self.on
    def is_empty(self): return not self.on
class E:
    def __init__(self, name, role, kids=()): self.name, self.role, self.kids, self.broken, self.mute, self.lost = name, role, list(kids), False, 0, 0
    def get_role_name(self): return self.role
    def get_name(self): return self.name
    def get_collection_iface(self): return None
    def clear_cache_single(self): pass
    def get_child_count(self):
        if self.broken: raise RuntimeError('gone')
        return len(self.kids)
    def get_child_at_index(self, i):
        if self.lost: self.lost -= 1; return None
        return self.kids[i]
    def get_state_set(self):
        if self.mute: self.mute -= 1; return St()
        return St('SHOWING', 'ENABLED', *(['FOCUSED'] if self is now[0] or now[0] in self.under() else []), *(['EDITABLE'] if self.role in ('text', 'password text') else []))
    # A panel has the keyboard while anything in it has; the window itself does not say so.
    def under(self): return [] if self is front else [n for k in self.kids if k for n in [k, *k.under()]]
class T(E):
    def get_state_set(self): return St('SHOWING', 'FOCUSED')
term, plain, secret, beside = E('term', 'filler'), E('plain', 'text'), E('secret', 'password text'), E('beside', 'password text')
inner = E('inner', 'panel', [term, plain, secret])
dock = E('dock', 'frame', [inner])
front = E('front', 'frame', [E('b1', 'push button'), dock, beside])
now, got = [term], {}
class K(h.Keyboard):
    def __init__(self, pid, within=None): self.within, self.mute, self.spent, self.most, self.w, self.lib = None, False, 0.0, 30, 5, None
    def press(self, syms):
        why = self.lost()
        if why: return why
        got[now[0].name] = got.get(now[0].name, 0) + 1
        if sum(got.values()) == ${at}: move()
        return ''
def move():
    ${then}
h.Atspi = type('A', (), {'StateType': type('T', (), {n: n for n in ('SHOWING', 'ENABLED', 'FOCUSED', 'EDITABLE', 'SINGLE_LINE', 'MULTI_LINE', 'ACTIVE')}), 'set_timeout': staticmethod(lambda *a: None)})
h.Keyboard, h.WORKER, h.MODE = K, True, 'ui'
h.ARGS, h.INPUT, h.read_stdin = ${args}, {'ui': ()}, lambda: 'x' * 40
h.front_window, h.window_title, h.atspi_app, h.roots, h.other_app_in_front = lambda p: 5, lambda w: '', lambda p: 1, lambda *q: [front, None], lambda w: False
h.active_window, h.bring_to_front, h.focused_pid, h.process_name = lambda: 5, lambda p, w: True, lambda: os.getpid(), lambda p: 'qtapp'
h.from_chromium, h.text_of, h.picture, h.dialog_window = lambda e: False, lambda e: None, lambda w: None, lambda *q: {}
${setup}
said = io.StringIO()
try:
    with contextlib.redirect_stdout(said): h.ui_main()
except h.Finished: pass
print(json.dumps({'got': got, 'said': json.loads(said.getvalue())}))
`) as { got: Record<string, number>; said: { error?: string; typed?: number; ok?: boolean; role?: string; name?: string } };

describe.skipIf(!python)('what Return and Space press in a panel that says it has the keyboard (Qt)', () => {
  /** What the helper says has the keyboard, which the gate weighs, and what the key is held to (FL_UI_EXPECT). */
  const has = (setup: string, cmd = 'describe') => intoPanel(0, 'pass', `h.window_identity, h.dialog_question, h.dialog_default, h.framed = lambda f: 'w', lambda e: '', lambda e: '', lambda e, f: {}\ndock.name = 'Command Window'\n${setup}`, `['${cmd}', str(os.getpid()), '-']`).said;

  it('is the button in it, not the panel: "Pay now" was pressed as window “Command Window” (24 Dec)', () => {
    for (const name of ['Pay now', 'Delete', 'Send', 'Zoom in']) expect(has(`b = E('${name}', 'push button'); inner.kids.append(b); now[0] = b`), name).toMatchObject({ role: 'button', name });
  });

  it('is the field in it, or the editor, with its own name', () => {
    expect(has("plain.name = 'Search'; now[0] = plain")).toMatchObject({ role: 'text area', name: 'Search' });
    expect(has("e = E('Notes', 'text'); inner.kids.append(e); now[0] = e")).toMatchObject({ role: 'text area', name: 'Notes' });
    // What draws its text, in it, says so with it.
    expect(has("v = E('', 'filler'); e = E('Notes', 'text', [v]); inner.kids.append(e); now[0] = v")).toMatchObject({ role: 'text area', name: 'Notes' });
  });

  it("stays the panel by name where what is in it says nothing: Octave's command line is still known for one", () => {
    expect(has("term.name = ''")).toMatchObject({ role: 'window', name: 'Command Window' });
    expect(has("plain.name = ''; now[0] = plain")).toMatchObject({ role: 'text area', name: 'Command Window' });
    // A button with no name does not borrow the panel's.
    expect(has("b = E('', 'push button'); inner.kids.append(b); now[0] = b")).toMatchObject({ role: 'button', name: '' });
  });

  it('is not told where the panel cannot be read, or is too large: no answer, so nothing is pressed', () => {
    for (const how of ['inner.broken = True', 'inner.lost = 99', 'term.mute = 99', "inner.kids[:0] = [E('row', 'label')] * 5000"]) expect(has(`term.name = ''\n${how}`), how).toEqual({ trusted: true, error: 'what has the keyboard could not be told' });
  });
});

describe.skipIf(!python)('a panel that says it has the keyboard for what is in it (Qt)', () => {
  const PASSWORD = stopped('a password field took the keyboard', 10, 40);
  const UNTOLD = stopped('what has the keyboard could not be told', 10, 40);

  it('ends the typing when a password field in it takes the keyboard, as one beside it does: no character goes there (24 Dec)', () => {
    for (const to of ['secret', 'beside']) expect(intoPanel(10, `now[0] = ${to}`), to).toMatchObject({ got: { term: 10 }, said: { error: PASSWORD, typed: 10 } });
  });

  it('is typed into beside a control that never answers, or is never handed over, where another one in it surely has the keyboard (Octave, KCalc and LibreCAD have such)', () => {
    for (const how of ['plain.mute = 9999', 'inner.mute = 9999', "inner.kids.append(None)"]) {
      expect(intoPanel(10, 'pass', how), how).toMatchObject({ got: { term: 40 }, said: { ok: true } });
      expect(intoPanel(10, 'now[0] = secret', how), how).toMatchObject({ got: { term: 10 }, said: { error: PASSWORD } });
    }
    // What draws an editor's text, in it, says so with it: the editor has it.
    expect(intoPanel(10, 'now[0] = view', "view = E('', 'filler'); plain.kids.append(view)")).toMatchObject({ got: { term: 10, '': 30 }, said: { ok: true } });
    // A tab that says so beside it settles nothing.
    expect(intoPanel(10, "now[0] = secret; secret.mute = 9999; inner.kids.append(T('t', 'page tab'))")).toMatchObject({ got: { term: 10 }, said: { error: UNTOLD } });
  });

  it('is not gone through for every character where that is slow, and the typing still ends with the character that a password field took the keyboard at', () => {
    // Going through the window takes 20 ms: the control that has the keyboard is asked instead, and it says at once that it has it no more.
    const slow = 'through, asked = [0], h.password_in\nh.password_in = lambda f: (through.__setitem__(0, through[0] + 1), time.sleep(0.02), asked(f))[2]\nh.GO_THROUGH_S = 60\nh.SHORT_TEXT = 4';
    for (const to of ['secret', 'beside']) expect(intoPanel(10, `now[0] = ${to}`, slow), to).toMatchObject({ got: { term: 10 }, said: { error: PASSWORD, typed: 10 } });
    expect(intoPanel(10, 'now[0] = plain', slow)).toMatchObject({ got: { term: 10, plain: 30 }, said: { ok: true } });
    expect(intoPanel(0, 'pass', `${slow}\nold = h.finish\nh.finish = lambda o: old({**o, 'typed': through[0]})`)).toMatchObject({ got: { term: 40 }, said: { ok: true, typed: 1 } });
  });

  it('is looked at once more where something in it did not answer: that alone does not end the typing', () => {
    for (const how of ['term.mute = 1', 'inner.mute = 1', 'inner.lost = 1']) expect(intoPanel(10, how), how).toMatchObject({ got: { term: 40 }, said: { ok: true } });
    expect(intoPanel(10, 'now[0] = secret; secret.mute = 1')).toMatchObject({ got: { term: 10 }, said: { error: PASSWORD } });
  });

  it('is typed into where nothing in it, or an ordinary field in it, has the keyboard', () => {
    expect(intoPanel(10, 'pass')).toMatchObject({ got: { term: 40 }, said: { ok: true } });
    expect(intoPanel(10, 'now[0] = plain')).toMatchObject({ got: { term: 10, plain: 30 }, said: { ok: true } });
  });

  it('gets nothing where the password field had the keyboard from the start', () => {
    expect(intoPanel(0, 'pass', 'now[0] = secret')).toEqual({ got: {}, said: { trusted: true, error: 'secure' } });
  });

  it('that cannot be read, or is too large to go through, cannot be told, so the typing ends; it is never "no password"', () => {
    expect(intoPanel(10, 'inner.broken = True')).toMatchObject({ got: { term: 10 }, said: { error: UNTOLD, typed: 10 } });
    expect(intoPanel(10, "inner.kids[:0] = [E('row', 'label')] * 5000; now[0] = secret")).toMatchObject({ got: { term: 10 }, said: { error: UNTOLD, typed: 10 } });
    // A control that answers with no state at all, or that is not handed over, may be the password field.
    for (const how of ['secret.mute = 99', 'inner.lost = 99']) expect(intoPanel(10, `now[0] = secret; ${how}`), how).toMatchObject({ got: { term: 10 }, said: { error: UNTOLD, typed: 10 } });
    for (const setup of ['inner.broken = True', 'term.mute = 99', 'inner.lost = 99', "inner.kids[:0] = [E('row', 'label')] * 5000"]) expect(intoPanel(0, 'pass', setup), setup).toEqual({ got: {}, said: { trusted: true, error: 'what has the keyboard could not be told' } });
  });
});

/** `at_once` on a field described by `f`: what it answered, and what it put in and where. */
const atOnce = (value: string, f: Record<string, unknown> = {}, spot: number | null = 3) =>
  py(`
f = {'toolkit': 'gtk', 'role': 'text', 'states': ['FOCUSED', 'EDITABLE', 'MULTI_LINE'], 'secure': False, 'selected': 0, 'text': 'abc', 'caret': 3, 'takes': True, **json.loads(${JSON.stringify(JSON.stringify(f))})}
put = []
class Editable:
    def insert_text(self, at, text, size):
        if f['takes'] is None: raise RuntimeError('no answer')
        if f['takes']: put.append([at, text, size])
        return f['takes']
class E:
    def clear_cache_single(self): pass
    def get_toolkit_name(self): return f['toolkit']
    def get_editable_text_iface(self): return Editable()
class Text:
    get_n_selections = staticmethod(lambda e: f['selected'])
    get_caret_offset = staticmethod(lambda e: f['caret'])
class A: pass
h.Atspi = A; h.Atspi.Text = Text
h.is_secure = lambda e: f['secure']
h.has = lambda e, s, st=None: s in f['states']
h.role_name = lambda e: f['role']
h.text_of = lambda e: f['text']
print(json.dumps({'put': h.at_once(E(), json.loads(${JSON.stringify(JSON.stringify(value))}), 'abc', ${spot ?? 'None'}), 'in': put}))
`) as { put: boolean; in: unknown[] };

describe.skipIf(!python)('a longer text goes into a GTK field in one step', () => {
  const long = 'नमस्ते, a paragraph that is long enough\nand its second line';
  it('at the caret, with its size in bytes', () => {
    expect(atOnce(long)).toEqual({ put: true, in: [[3, long, new TextEncoder().encode(long).length]] });
  });

  it('is typed instead, and nothing is put in, where that is not surely the same', () => {
    const typed = { put: false, in: [] };
    expect(atOnce('short')).toEqual(typed);
    expect(atOnce(`${long}\tand a tab`)).toEqual(typed);
    expect(atOnce(long, {}, null)).toEqual(typed);
    const states = (...s: string[]) => ({ states: s });
    for (const f of [{ secure: true }, { selected: 1 }, { toolkit: 'Chromium' }, { toolkit: 'Qt' }, { role: 'terminal' }, { text: 'changed' }, { caret: 1 }, { takes: false }, states('EDITABLE', 'MULTI_LINE'), states('FOCUSED', 'MULTI_LINE'), states('FOCUSED', 'EDITABLE')])
      expect(atOnce(long, f), JSON.stringify(f)).toEqual(typed);
  });

  it('is not typed after it when the app did not answer and the field reads otherwise: it could be there twice', () => {
    expect(atOnce(long, { takes: null }).put).toBe(false);
  });
});
