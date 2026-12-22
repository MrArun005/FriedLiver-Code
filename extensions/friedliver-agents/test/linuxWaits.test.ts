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
