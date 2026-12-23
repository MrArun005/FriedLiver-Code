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
