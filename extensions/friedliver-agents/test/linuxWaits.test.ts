// How the Linux helper waits for a window (native/linux/friedliver-linux.py): until it is ready, never past the limit.
import { describe, expect, it } from 'vitest';
import { py, python } from './linuxPy';

/** `ready` with a window whose looks go through `shapes` (None: not there yet), 1 more each look, then the last. */
const ready = (shapes: string, most = 0.3) =>
  py(`
looks = {'n': 0}
shapes = ${shapes}
class E:
    def __init__(self, tree): self.tree = tree
    def get_role_name(self): return self.tree[0]
def now():
    return shapes[min(looks['n'] - 1, len(shapes) - 1)]
def stacking():
    looks['n'] += 1
    return [5] if now() is not None else []
h.stacking = stacking
h.window_pid = lambda w: 701
h.geometry = lambda w: {'x': 0, 'y': 0, 'width': 9, 'height': 9}
h.window_title = lambda w: ''
h.other_app_in_front = lambda w: False
h.atspi_app = lambda pid: E(('app', []))
h.roots = lambda app, title, by: [E(now()) if now() != 'no controls' else None, None]
h.kids = lambda e, most: [E(k) for k in e.tree[1]]
h.has = lambda e, s: True
h.WORKER = True
t = time.monotonic()
import io, contextlib
said = io.StringIO()
try:
    with contextlib.redirect_stdout(said):
        h.ready(701, ${most})
except h.Finished:
    pass
print(json.dumps({'ready': json.loads(said.getvalue())['ready'], 'looks': looks['n'], 's': time.monotonic() - t}))
`) as { ready: boolean; looks: number; s: number };

describe.skipIf(!python)('an app that was opened', () => {
  it('is ready once its window reads the same three times, well before the limit', () => {
    // Three looks and no more, a third of the limit at most. The limit is longer here than it was (0.3 s): an Intel Mac on CI
    // needed 0.33 s for the same three looks (run 51720064925).
    const r = ready("[('frame', [('button', [])])]", 3);
    expect(r).toMatchObject({ ready: true, looks: 3 });
    expect(r.s).toBeLessThan(1);
  });

  it('is waited for while its window is not there, or still filling', () => {
    expect(ready("[None, None, ('frame', []), ('frame', [('button', [])]), ('frame', [('button', []), ('button', [])])]", 2)).toMatchObject({ ready: true, looks: 7 });
  });

  it('gets the whole time, and no more, when it shows no controls or never stops changing', () => {
    for (const shapes of ["['no controls']", "[('frame', [])]", "[('frame', [('b%d' % i, [])]) for i in range(500)]"]) {
      const r = ready(shapes);
      expect(r.ready).toBe(false);
      expect(r.s).toBeGreaterThanOrEqual(0.29);
      expect(r.s).toBeLessThan(0.8);
    }
  });
});

/** `held_still` with a window that reads `reads` (a list by seconds since the start). */
const still = (value: string, most = 1.5) =>
  py(`
t = time.time()
def read():
    now = time.time() - t
    return (${value}), False
nodes, cut = h.held_still(read, ${most}, time.time() + 12)
print(json.dumps({'nodes': nodes, 's': time.time() - t}))
`) as { nodes: number; s: number };

describe.skipIf(!python)('a window after a step', () => {
  it('has held still only after 0.12 s without a change', () => {
    const r = still('1');
    expect(r.nodes).toBe(1);
    expect(r.s).toBeGreaterThanOrEqual(0.12);
  });

  it('is read as it is after a late change, and waited for again from that change', () => {
    const r = still('1 if now < 0.1 else 2');
    expect(r.nodes).toBe(2);
    expect(r.s).toBeGreaterThanOrEqual(0.22);
  });

  it('is not waited for past the limit, nor at all when nothing is asked', () => {
    const r = still('now', 0.5);
    expect(r.s).toBeGreaterThanOrEqual(0.5);
    expect(r.s).toBeLessThan(1);
    expect(still('now', 0).s).toBeLessThan(0.05);
  });
});

/** `read` of a window whose title cannot be asked for the first `dead` times: the app closed it while it was read. */
const closing = (dead: number, error = 'atspi_error: no such object (1)') =>
  py(`
import io, contextlib
class GError(Exception): pass
asked = {'n': 0}
def ui():
    asked['n'] += 1
    if asked['n'] <= ${dead}: raise GError(${JSON.stringify(error)})
    h.finish({'trusted': True, 'title': 'Notes'})
h.ui_main, h.WORKER, h.MODE, h.ARGS = ui, True, 'ui', ['read', '701']
h.ENV['DISPLAY'] = ':0'
said, other = io.StringIO(), ''
try:
    with contextlib.redirect_stdout(said):
        h.main()
except h.Finished:
    pass
except Exception as e:
    other = type(e).__name__
print(json.dumps({'asked': asked['n'], 'said': json.loads(said.getvalue() or 'null'), 'other': other}))
`) as { asked: number; said: { title?: string; error?: string } | null; other: string };

describe.skipIf(!python)('a window that closes while it is read', () => {
  it('is looked for again: the window that is there then is the one read', () => {
    expect(closing(1)).toEqual({ asked: 2, said: { trusted: true, title: 'Notes' }, other: '' });
  });

  it('is given up after four looks, with a reason', () => {
    const r = closing(100);
    expect(r.asked).toBe(4);
    expect(r.said).toMatchObject({ error: 'busy' });
  });

  it('any other error is not hidden', () => {
    expect(closing(1, 'something else')).toEqual({ asked: 1, said: null, other: 'GError' });
  });

  it('a step that acts is never made again for it', () => {
    expect(
      py(`
class GError(Exception): pass
n = {'n': 0}
def ui():
    n['n'] += 1
    raise GError('atspi_error: gone')
h.ui_main, h.WORKER, h.MODE = ui, True, 'ui'
h.ENV['DISPLAY'] = ':0'
for op in ['act', 'keys', 'type', 'pointer', 'focus', 'arrange']:
    h.ARGS = [op, '701']
    try: h.main()
    except GError: pass
print(json.dumps(n['n']))
`),
    ).toBe(6);
  });
});

/**
 * `held_still` where a read takes `slow` seconds and the window's picture is `drawn` (Python, of the seconds since the start).
 * On a clock of its own, which only sleeping and looking move on: a busy machine drew at another moment of the read (CI 52598369961).
 */
function pictured(drawn: string, slow = 0.3, most = 1.5): { reads: number; got: number; s: number } {
  return py(`
class Clock:
    now = 0.0
    def time(s): return s.now
    monotonic = perf_counter = time
    def sleep(s, d): s.now += d
T = h.time = Clock()
n = [0]
def read():
    n[0] += 1
    was = T.time()
    T.sleep(${slow})
    return [round(was, 2)], False
def look():
    T.sleep(0.005)
    t = T.time()
    return ${drawn}
h.drew = lambda a, b: None if not a or not b else a != b
nodes, cut = h.held_still(read, ${most}, T.time() + 12, look)
print(json.dumps({"reads": n[0], "got": nodes[0], "s": T.time()}))`) as never;
}

describe.runIf(python)('a big window is read once when its picture shows that nothing moved', () => {
  it('still before, through and after the read: that read counts', () => {
    const r = pictured('(1,)');
    expect(r.reads).toBe(1);
    expect(r.got).toBeLessThan(0.05);
  });
  it('drawn during the read: it is read again, once it holds still', () => {
    const r = pictured('(1,) if t < 0.1 else (2,)');
    expect(r.reads).toBe(2);
    expect(r.got).toBeGreaterThan(0.3 + 0.1);
  });
  it('drawn again and again: never taken for still, and never longer than it may take', () => {
    const r = pictured('(int(t * 20),)');
    expect(r.s).toBeGreaterThanOrEqual(1.5);
    expect(r.s).toBeLessThan(2.6);
  });
  it('drawn after a quiet moment, during the second read: read a third time', () => {
    const r = pictured('(1,) if t < 0.1 else (2,) if t < 0.6 else (3,)');
    expect(r.reads).toBe(3);
    expect(r.got).toBeGreaterThan(0.6);
  });
  it('no picture, or one that is lost on the way, or a quick read: two reads that agree, as before', () => {
    const same = (look: string, slow: number) => (py(`
n = [0]
def read():
    n[0] += 1
    time.sleep(${slow})
    return ["same"], False
def look():
    return ${look}
h.drew = lambda a, b: None if not a or not b else a != b
h.held_still(read, 1.5, time.time() + 12, look)
print(json.dumps(n[0]))`) as number);
    expect(same('None', 0.3)).toBeGreaterThanOrEqual(2);
    expect(same('(1,) if n[0] == 0 else None', 0.3)).toBeGreaterThanOrEqual(2);
    expect(same('(1,)', 0.01)).toBeGreaterThanOrEqual(2);
  });
});

describe.runIf(python)('the control that had the keyboard is asked again before it is used', () => {
  const at = (body: string) =>
    py(`
class E:
    def __init__(s, name, parent=None, states=(), role='entry'):
        s.name, s.parent, s.st, s.role, s.asked, s.live = name, parent, set(states), role, 0, None
    def clear_cache_single(s):
        s.asked += 1
        if s.live is not None: s.st = set(s.live)
    def get_parent(s): return s.parent
    def get_role_name(s): return s.role
h.states = lambda e: e.st
h.has = lambda e, name, st=None: name in (st if st is not None else e.st)
front = E('front'); box = E('box', front); a = E('a', box, ('FOCUSED', 'SHOWING')); b = E('b', box, ('SHOWING',))
h._HAD_FOCUS[:] = [a]
${body}
r = h.still_focused(front)
print(json.dumps([r.name if r else None, a.asked, len(h._HAD_FOCUS)]))`);
  it('has it still: it is the one, asked anew', () => expect(at('')).toEqual(['a', 1, 1]));
  it('has lost it, though the library still remembers that it had it: looked for again', () => expect(at("a.live = ('SHOWING',)")).toEqual([null, 1, 0]));
  it('is hidden, takes no text, is in another window or in none: looked for again', () => {
    expect((at("a.live = ('FOCUSED',)") as unknown[])[0]).toBeNull();
    expect((at("a.role = 'page tab'") as unknown[])[0]).toBeNull();
    expect((at("box.parent = E('other window')") as unknown[])[0]).toBeNull();
    expect((at('a.parent = None') as unknown[])[0]).toBeNull();
    expect((at('h._HAD_FOCUS.clear()') as unknown[])[0]).toBeNull();
  });
  it('a password field that has it is found as one, and so refused', () => expect(at("a.role = 'password text'")).toEqual(['a', 1, 1]));
  it('an app that no longer answers for it: looked for again', () => expect((at("a.clear_cache_single = lambda: 1 / 0") as unknown[])[0]).toBeNull());
});

describe.runIf(python)('the menu bar is looked for only where it is needed', () => {
  const at = (body: string) =>
    py(`
class E:
    def __init__(s, role, *below): s.role, s.below = role, below
bar = E('menu bar'); front = E('frame', E('panel', E('panel')), E('panel', bar)); asked = []
h.role_name = lambda e: (asked.append(e.role), e.role)[1]
h.kids = lambda e, *a: list(e.below)
r = h.Roots(front)
${body}`);
  it('not for the window itself', () => expect(at('w = r[0]; print(json.dumps([w is front, len(asked)]))')).toEqual([true, 0]));
  it('found once for its own controls, and kept', () => expect(at('one = r[1]; n = len(asked); two = r[1]; print(json.dumps([one is bar, two is bar, len(asked) == n]))')).toEqual([true, true, true]));
  it('none where there is no window', () => expect(at('print(json.dumps(h.Roots(None)[1]))')).toBeNull());
});

describe.runIf(python)('an item of an open GTK menu is clicked, not pressed through AT-SPI', () => {
  /** A menu of three; the app chooses the item the pointer comes to, unless `deaf`. */
  const at = (body: string) =>
    py(`
class C:
    def contains(s, *a): return True
class E:
    kit, role = 'gtk', 'menu item'
    def __init__(s, y): s.y, s.st = y, {'SHOWING', 'ENABLED'}
    def get_toolkit_name(s): return s.kit
    def get_role_name(s): return s.role
    def get_name(s): return 'Tone...'
    def get_component_iface(s): return C()
    def get_parent(s): return menu
    def clear_cache_single(s): pass
class A:
    class CoordType: SCREEN = 0
h.Atspi = A; h.WAYLAND = False; clicks = []; owner = [7]; deaf = []; codes = {}
h.has = lambda e, name, st=None: name in e.st
h.states = lambda e: e.st
h.extents = lambda e: (100, e.y, 40, 20)
h.owner_at = lambda x, y, skip=(): (owner[0], 5)
h.window_pid = lambda w: owner[0]
class R: returncode = 0
def choose(k):
    for o in items: o.st.discard('SELECTED')
    if k: k.st.add('SELECTED')
def run(*a, **k):
    r = R(); r.returncode = codes.get(a[1], 0)
    if a[1] == 'click': clicks.append([o.y for o in items if o.y < spot[0] < o.y + 20])
    elif not r.returncode:
        spot[:] = [int(a[3])]
        if not deaf: choose(next((o for o in items if o.y < spot[0] < o.y + 20), None))
    return r
spot = [0]; h.x = run
items = first, e, last = E(0), E(50), E(100); menu = E(0); answers = list(items); h.child_count = lambda m: 3
h.kids = lambda m, *a, **k: list(answers)
${body}
print(json.dumps([h.click_menu_item(e, 7), clicks]))`);
  it('once the app says the pointer has chosen it', () => expect(at('')).toEqual([true, [[50]]]));
  it('chosen by a key before: only once it was let go and chosen again', () => {
    expect(at('choose(e)')).toEqual([true, [[50]]]);
    expect(at('choose(e); deaf.append(1)')).toEqual([false, []]);
  });
  it('not on half an answer, nor for another item', () => {
    for (const other of ['answers[:] = []', 'answers.remove(e)', 'answers.remove(last)', 'deaf.append(1)', 'choose(first); deaf.append(1)', 'e.get_parent = lambda: None']) expect(at(other), other).toEqual([false, []]);
  });
  it('never another toolkit’s, a hidden or greyed one, another control, or where another app’s window lies', () => {
    for (const other of ["e.kit = 'Qt'", "e.st.remove('SHOWING')", "e.st.remove('ENABLED')", "e.role = 'push button'", 'owner[0] = 9', 'h.extents = lambda e: None', "codes['mousemove'] = 1"]) expect(at(other), other).toEqual([false, []]);
  });
  it('a click that failed was not done; one that was cut off may have been, and is never made again', () => {
    expect((at("codes['click'] = 1") as unknown[])[0]).toBe(false);
    expect((at("codes['click'] = 127") as unknown[])[0]).toBeNull();
  });
  it('a helper that pressed a menu item, or opened a window, is not asked again; one that did neither is', () => {
    const spent = (body: string) => py(`
class E:
    def __init__(s, name, role): s.name, s.role = name, role
    def get_name(s): return s.name
    def get_role_name(s): return s.role
h.WORKER = True; wins = [1]; h.stacking = lambda: list(wins)
${body}
print(json.dumps(h.spent()))`);
    expect(spent("h.spent_by(E('Tone', 'menu item'), 1)")).toBe(true);
    expect(spent("h.spent_by(E('Browse...', 'push button'), 1)")).toBe(true);
    expect(spent("h.spent_by(E('Bold', 'push button'), 1); wins.append(2)")).toBe(true);
    expect(spent("h.spent_by(E('Bold', 'push button'), 1)")).toBe(false);
    expect(spent('')).toBe(false);
  });
});

/**
 * A plain wait of `most` seconds: how it ended, and when. `window`, `picture` and `words` are Python, of the seconds since its
 * start (`t`); a picture is a list of what is drawn.
 */
const waited = (o: { most?: number; window?: string; picture?: string; words?: string; busy?: string; only?: boolean }) =>
  py(`
began = time.monotonic()
def of(f): return lambda: f(time.monotonic() - began)
h.STAYS_S, h.WAIT_LOOK_S = 0.2, 0.02
h.drew = lambda a, b: a != b
ended = h.changed_and_still(${o.most ?? 1.5}, of(lambda t: ${o.window ?? "(5, 'Page')"}), of(lambda t: ${o.picture ?? "['page']"}), of(lambda t: ${o.words ?? "'page'"}), of(lambda t: ${o.busy ?? 'False'}), ${o.only ? 'True' : 'False'})
print(json.dumps({'ended': ended, 's': time.monotonic() - began}))`) as { ended: boolean; s: number };

describe.runIf(python)('a wait with nothing said of what it is for', () => {
  it('ends once the window has changed and held still', () => {
    for (const o of [{ picture: "['page'] if t < 0.4 else ['41 boxes']" }, { window: "(5, 'Page') if t < 0.4 else (6, 'Save As')" }, { picture: "['page'] if t < 0.2 else [int(t * 50)] if t < 0.5 else ['41 boxes']" }]) {
      const r = waited(o);
      expect(r.ended, JSON.stringify(o)).toBe(true);
      expect(r.s, JSON.stringify(o)).toBeGreaterThanOrEqual(0.6);
      expect(r.s, JSON.stringify(o)).toBeLessThan(1.2);
    }
  });

  it('takes its whole time where nothing changes, or only for a moment (a menu lights up for a key)', () => {
    for (const o of [{}, { picture: "['File lit'] if 0.1 < t < 0.3 else ['page']" }, { picture: 'None', words: 'None' }]) {
      const r = waited({ ...o, most: 0.9 });
      expect(r, JSON.stringify(o)).toMatchObject({ ended: false });
      expect(r.s).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('goes by the words where the picture never rests: a spinner turns while the page counts', () => {
    expect(waited({ picture: '[int(t * 50)]', most: 0.9 }).ended).toBe(false);
    const r = waited({ picture: '[int(t * 50)]', words: "'counting' if t < 0.5 else '41 boxes'", most: 3 });
    expect(r.ended).toBe(true);
    expect(r.s).toBeGreaterThanOrEqual(0.7);
  });

  it('goes on while a page says that it is still loading', () => {
    const r = waited({ picture: "['page'] if t < 0.2 else ['half a page']", busy: 't < 1' });
    expect(r.ended).toBe(true);
    expect(r.s).toBeGreaterThanOrEqual(1);
  });

  it('ends only for another window before a step that goes to whatever has the keyboard', () => {
    expect(waited({ only: true, picture: "['page'] if t < 0.2 else ['saved']", words: "'page' if t < 0.2 else 'saved'", most: 0.9 }).ended).toBe(false);
    expect(waited({ only: true, window: "(5, 'Page') if t < 0.2 else (6, 'Save As')", picture: "['page'] if t < 0.2 else ['save as']" }).ended).toBe(true);
  });
});

/** `pointer_act` with xdotool stood in for: the pointer is told to be there from the `there`th look on. */
const clicked = (action: string, there: number, watched: boolean) =>
  py(`
import types
ran, looks, paused = [], {'n': 0}, []
def x(*a, **k):
    out = ''
    if a[1] == 'getmouselocation':
        looks['n'] += 1
        out = 'x:7 y:9 screen:0 window:1' if looks['n'] >= ${there} else 'x:1 y:1 screen:0 window:1'
    else:
        ran.append(a[1])
    return types.SimpleNamespace(returncode=0, stdout=out)
h.x = x
real = time.sleep
h.time = types.SimpleNamespace(sleep=lambda s: (paused.append(s), real(s)), monotonic=time.monotonic, time=time.time)
ok = h.pointer_act('${action}', (7, 9), (7, 9), 0, 1, [], watched=${watched ? 'True' : 'False'})
print(json.dumps({'ok': bool(ok), 'ran': ran, 'fixed': [p for p in paused if p >= 0.05]}))
`) as { ok: boolean; ran: string[]; fixed: number[] };

describe.skipIf(!python)('a click by the pointer', () => {
  it('goes as soon as the pointer is there, with no fixed pause where the caller looks for what it did', () => {
    expect(clicked('click', 1, true)).toEqual({ ok: true, ran: ['mousemove', 'click'], fixed: [] });
    expect(clicked('click', 3, true)).toEqual({ ok: true, ran: ['mousemove', 'click'], fixed: [] });
  });

  it('is not made when the pointer never gets there (the person moved it)', () => {
    expect(clicked('click', 9999, true)).toMatchObject({ ok: false, ran: ['mousemove'] });
  });

  it('keeps its pauses where nobody looks afterwards, and for a scroll', () => {
    expect(clicked('click', 1, false).fixed).toEqual([0.06]);
    expect(clicked('scroll', 1, true).fixed).toEqual([0.06, 0.06]);
  });
});
