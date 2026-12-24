// Whether typing drew anything in a window that does not say what it holds (native/linux/friedliver-linux.py drew).
import { describe, expect, it } from 'vitest';
import { py, python } from './linuxPy';

/** `drew` for a 40 × 20 white window, and the same with the rectangles [x, y, w, h] made black. */
const drew = (...rects: number[][]) =>
  py(`
W, H = 40, 20
def shot(rects):
    b = bytearray(b'\\xff' * (W * H * 4))
    for x, y, w, hh in rects:
        for j in range(y, y + hh):
            b[(j * W + x) * 4:(j * W + x + w) * 4] = bytes(w * 4)
    return W, H, bytes(b)
print(json.dumps(h.drew(shot([]), shot(${JSON.stringify(rects)}))))
`);

describe.skipIf(!python)('what typing drew', () => {
  it('is nothing for the same picture, or a text cursor that blinks', () => {
    expect(drew()).toBe(false);
    expect(drew([10, 2, 1, 16])).toBe(false);
    expect(drew([10, 2, 3, 16])).toBe(false);
  });

  it('is something for letters, even beside the cursor', () => {
    expect(drew([10, 5, 6, 8])).toBe(true);
    expect(drew([4, 2, 1, 16], [20, 5, 2, 8])).toBe(true);
  });

  it('is not told without a picture, and is something when the window changed size', () => {
    expect(py('print(json.dumps([h.drew(None, (1, 1, b"abcd")), h.drew((1, 1, b"abcd"), None), h.drew((1, 1, b"abcd"), (2, 1, b"abcdabcd"))]))')).toEqual([null, null, true]);
  });
});

/**
 * `changed` after a step: `pictures` seen one after the other (the first is before it), the windows open before and after.
 * The helper's own waits are what passes the time here, not the machine: CI's Intel Mac stood still for longer than all
 * the time there is to look (run 51534175797).
 */
const changed = (pictures: string, before = '{1}', after = '{1}') =>
  py(`
class Clock:
    now = 100.0
    def monotonic(self): return self.now
    def sleep(self, s): self.now += s
    def __getattr__(self, name): return getattr(time, name)
clock = h.time = Clock()
seen = ${pictures}
took = {'n': 0}
def picture(w):
    p = seen[min(took['n'], len(seen) - 1)]
    took['n'] += 1
    return p and (1, 1, p)
h.picture, h.drew = picture, lambda a, b: None if not a or not b else a != b
h.stacking = lambda: ${before}
was = h.look(1)
h.stacking = lambda: ${after}
t = clock.monotonic()
got = h.changed(1, was)
print(json.dumps({**got, 's': clock.monotonic() - t}))
`) as { drew?: boolean; s: number };

describe.skipIf(!python)('what a key or a press changed', () => {
  it('is told at once when the picture changes or a window opens', () => {
    for (const r of [changed("['a', 'b']"), changed("['a', 'a']", '{1}', '{1, 2}')]) {
      expect(r.drew).toBe(true);
      expect(r.s).toBeLessThan(0.05);
    }
    expect(changed("['a', 'a', 'a', 'b']").drew).toBe(true);
    // Only within the time there is: what changes after it is not told.
    expect(changed(`[${"'a', ".repeat(12)}'b']`).drew).toBe(false);
  });

  it('is nothing only after a moment; not told at all without a picture', () => {
    const r = changed("['a']");
    expect(r.drew).toBe(false);
    expect(r.s).toBeGreaterThanOrEqual(0.14);
    expect(r.s).toBeLessThan(0.5);
    expect(changed('[None]').drew).toBeUndefined();
    expect(changed("['a', None]").drew).toBeUndefined();
  });
});

describe.skipIf(!python)('a question for the X server', () => {
  it('is asked of the usual tool when there is no direct answer, or it was turned off', () => {
    expect(
      py(`
import subprocess
ran = []
h.subprocess = type('S', (), {'run': staticmethod(lambda a, **k: (ran.append(a[0]), subprocess.CompletedProcess(a, 0, 'tool', ''))[1]), 'CompletedProcess': subprocess.CompletedProcess, 'TimeoutExpired': subprocess.TimeoutExpired})
class L:
    def answer(self, args): return 'direct' if args[-1] == 'known' else None
h.WAYLAND, h._XLIB = False, L()
h.ENV['DISPLAY'] = ':0'
said = [h.x('xprop', '-root', 'known').stdout, h.x('xprop', '-root', 'other').stdout, h.x('xdotool', 'key', 'a').stdout, h.x('xprop', '-root', 'known', data='in').stdout]
h.ENV['FL_UI_XTOOLS'] = '1'
said.append(h.x('xprop', '-root', 'known').stdout)
print(json.dumps({'said': said, 'ran': ran}))
`),
    ).toEqual({ said: ['direct', 'tool', 'tool', 'tool', 'tool'], ran: ['xprop', 'xdotool', 'xprop', 'xprop'] });
  });
});
