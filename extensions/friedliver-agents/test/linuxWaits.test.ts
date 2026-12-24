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
    const r = ready("[('frame', [('button', [])])]");
    expect(r).toMatchObject({ ready: true, looks: 3 });
    expect(r.s).toBeLessThan(0.25);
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

/** `held_still` where a read takes `slow` seconds and the window's picture is `drawn` (Python, of the seconds since the start). */
function pictured(drawn: string, slow = 0.3, most = 1.5): { reads: number; got: number; s: number } {
  return py(`
import time as T
began = T.time()
n = [0]
def read():
    n[0] += 1
    was = T.time() - began
    T.sleep(${slow})
    return [round(was, 2)], False
def look():
    t = T.time() - began
    return ${drawn}
h.drew = lambda a, b: None if not a or not b else a != b
nodes, cut = h.held_still(read, ${most}, T.time() + 12, look)
print(json.dumps({"reads": n[0], "got": nodes[0], "s": T.time() - began}))`) as never;
}

describe.runIf(python)('a big window is read once when its picture shows that nothing moved', () => {
  it('still before, through and after the read: that read counts', () => {
    expect(pictured('(1,)')).toMatchObject({ reads: 1, got: 0 });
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

describe.runIf(python)('a window that reads as it did before the step', () => {
  /** `held_still` with a still picture; the step's effect shows in the controls after `late` seconds. */
  const after = (late: number, asBefore: string) =>
    py(`
began = time.time()
def read():
    time.sleep(0.02)
    return (['dialog'] if time.time() - began > ${late} else ['same']), False
h.drew = lambda a, b: a != b
nodes, cut = h.held_still(read, 1.5, time.time() + 12, lambda: (1,), ${asBefore})
print(json.dumps({'nodes': nodes, 's': time.time() - began}))`) as { nodes: string[]; s: number };

  it('is watched a little longer, as what the step does may still be on its way', () => {
    expect(after(0.25, "lambda now: now == ['same']").nodes).toEqual(['dialog']);
    const r = after(9, "lambda now: now == ['same']");
    expect(r.nodes).toEqual(['same']);
    expect(r.s).toBeGreaterThanOrEqual(0.35);
    expect(r.s).toBeLessThan(0.7);
  });

  it('is not waited for so once it reads differently: it held still, and two reads agree', () => {
    const r = after(-1, "lambda now: now == ['same']");
    expect(r.nodes).toEqual(['dialog']);
    expect(r.s).toBeGreaterThanOrEqual(0.12);
    expect(r.s).toBeLessThan(0.34);
  });

  it('is told by all its controls but for which of them has the keyboard', () => {
    expect(py(`
a = [{'id': '0', 'role': 'button', 'name': 'OK'}]
print(json.dumps([h.mark_of(a) == h.mark_of([{**a[0], 'focused': True}]), h.mark_of(a) == h.mark_of([{**a[0], 'disabled': True}]), h.mark_of(a) == h.mark_of([{**a[0], 'name': 'Ok'}])]))`)).toEqual([true, false, false]);
  });
});
