// Typing on Linux, the part that needs no desktop: how native/linux/friedliver-linux.py splits text into lines and
// Return keys, and that it waits for a typed line to show in the field before pressing Return (a URL typed with a
// newline into an address bar went to "…/fil" when Return came straight after the typing). The helper is loaded as a
// module by python3 (no X display, no AT-SPI) with the field's text stood in for; skipped where there is no python3.
import { describe, expect, it } from 'vitest';
import { py, python } from './linuxPy';

// The clock and sleeps are only as fine as the system's timer (about 16 ms on Windows).
const SLACK = 0.04;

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
