// A painting in one call (browser_draw): many marks at once, painted one after another on a canvas of FriedLiver's own
// in its browser, so the person watches it appear. Nothing here touches a page of the web, the mouse or the screen.
// Pure: what a mark may be, and the function the page runs (paintMarks, sent as text: it uses nothing from outside itself).

/** The canvas, and the size Blender's pictures are made in (host/blender.ts): one surface for both. */
export const EASEL = { width: 1280, height: 800, marks: 400, batch: 20, points: 200, far: 4000 };

type XY = [number, number];
export interface Mark {
  /** A line or an outline through these points… */
  points?: XY[];
  /** …or a shape in this box: x, y, width, height. */
  box?: [number, number, number, number];
  shape?: 'rect' | 'ellipse';
  round?: number;
  turn?: number;
  closed?: boolean;
  sharp?: boolean;
  fill?: string;
  to?: string;
  angle?: number;
  radial?: boolean;
  line?: string;
  width?: number;
  alpha?: number;
  soft?: number;
  inside?: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A finite number within bounds. */
export const within = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
/** #rgb or #rrggbb: a canvas silently ignores a colour it does not know. */
export const isColour = (v: unknown): v is string => typeof v === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);
const numbers = (v: unknown, n: number, max: number): boolean => Array.isArray(v) && v.length === n && v.every((x) => within(x, -max, max));

const MARK_KEYS: Record<keyof Mark, (v: unknown) => boolean> = {
  points: (v) => Array.isArray(v) && v.length >= 2 && v.length <= EASEL.points && v.every((p) => numbers(p, 2, EASEL.far)),
  box: (v) => numbers(v, 4, EASEL.far) && (v as number[])[2] > 0 && (v as number[])[3] > 0,
  shape: (v) => v === 'rect' || v === 'ellipse',
  round: (v) => within(v, 0, EASEL.far),
  turn: (v) => within(v, -360, 360),
  closed: (v) => typeof v === 'boolean',
  sharp: (v) => typeof v === 'boolean',
  fill: isColour,
  to: isColour,
  angle: (v) => within(v, -360, 360),
  radial: (v) => typeof v === 'boolean',
  line: isColour,
  width: (v) => within(v, 0.1, 400),
  alpha: (v) => within(v, 0, 1),
  soft: (v) => within(v, 0, 200),
  inside: (v) => typeof v === 'boolean',
};

/** What is wrong with the marks, for the agent to put right; undefined when they can be painted. */
export function marksProblem(marks: unknown): string | undefined {
  if (!Array.isArray(marks) || !marks.length || marks.length > EASEL.marks) return `marks must be a list of 1 to ${EASEL.marks}`;
  for (const [i, m] of marks.entries()) {
    const at = `mark ${i + 1}`;
    if (!isObj(m)) return `${at} must be an object`;
    for (const [k, v] of Object.entries(m)) {
      const ok = Object.hasOwn(MARK_KEYS, k) ? MARK_KEYS[k as keyof Mark] : undefined;
      if (!ok) return `${at}: there is no ${k} (it takes ${Object.keys(MARK_KEYS).join(', ')})`;
      if (!ok(v)) return `${at}: ${k} is not right: ${(JSON.stringify(v) ?? '').slice(0, 60)}`;
    }
    if ((m.points === undefined) === (m.box === undefined)) return `${at}: give points or box, one of the two`;
    if (m.fill === undefined && m.line === undefined) return `${at}: give fill, line or both, or nothing would show`;
    if (m.to !== undefined && m.fill === undefined) return `${at}: to goes with fill`;
  }
  return undefined;
}

/** A plain file name: no folder, no dot first, nothing Windows refuses. */
export const isPictureName = (v: unknown): v is string => typeof v === 'string' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{0,59}$/u.test(v) && !/\s$/.test(v) && !/^(con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])$/i.test(v);

/**
 * Run in the page, once for each batch of a picture (a slow computer could not answer in time for all of it; `of`: how many
 * marks there are in all): paints `marks`, or `picture` (a data: address), on the easel, a new one unless `add`. Gives the
 * canvas back as a PNG data: address, or '' with nothing done where the tab shows a page of the web by now: that one is
 * never painted over. Self-contained: it is sent as its own source.
 */
export async function paintMarks(marks: Mark[], o: { add: boolean; width: number; height: number; of: number; picture?: string }): Promise<string> {
  if (location.href !== 'about:blank') return '';
  let canvas = document.querySelector<HTMLCanvasElement & { last?: Path2D }>('canvas#easel');
  if (!canvas || !o.add) {
    canvas = document.createElement('canvas');
    canvas.id = 'easel';
    canvas.width = o.width;
    canvas.height = o.height;
    canvas.style.cssText = 'max-width:100%;max-height:100%;background:#fff;box-shadow:0 2px 24px #0008';
    document.title = 'Easel';
    document.documentElement.style.height = '100%';
    document.body.style.cssText = 'margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:#26272b';
    document.body.replaceChildren(canvas);
    const blank = canvas.getContext('2d')!;
    blank.fillStyle = '#fff';
    blank.fillRect(0, 0, o.width, o.height);
  }
  const c = canvas.getContext('2d')!;
  if (o.picture) {
    const img = new Image();
    // Not decode(): in a tab behind another one that may wait until it is looked at.
    await new Promise((done, failed) => {
      img.onload = done;
      img.onerror = () => failed(new Error('The picture could not be shown.'));
      img.src = o.picture!;
    });
    c.drawImage(img, 0, 0, o.width, o.height);
  }
  // Slow enough to watch, never long; a hidden tab's timers are held back to a second each, so there it is painted at once.
  const pause = Math.min(60, 3000 / o.of);
  // Kept with the canvas: the next batch may go on inside it.
  let last = canvas.last;
  for (const m of marks) {
    const path = new Path2D();
    let [x, y, w, h] = m.box ?? [0, 0, 0, 0];
    if (m.points) {
      const p = m.points;
      const n = p.length;
      const closed = !!m.closed || !!m.fill;
      const xs = p.map((q) => q[0]);
      const ys = p.map((q) => q[1]);
      [x, y] = [Math.min(...xs), Math.min(...ys)];
      [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
      const at = (i: number) => (closed ? p[(i + n) % n] : p[Math.max(0, Math.min(n - 1, i))]);
      path.moveTo(p[0][0], p[0][1]);
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const [a, b, d, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        // A smooth curve through the points (Catmull-Rom, as Bézier curves).
        if (m.sharp || n < 3) path.lineTo(d[0], d[1]);
        else path.bezierCurveTo(b[0] + (d[0] - a[0]) / 6, b[1] + (d[1] - a[1]) / 6, d[0] - (e[0] - b[0]) / 6, d[1] - (e[1] - b[1]) / 6, d[0], d[1]);
      }
      if (closed) path.closePath();
    } else if (m.shape === 'ellipse') path.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else path.roundRect(x, y, w, h, m.round ?? 0);
    const [cx, cy] = [x + w / 2, y + h / 2];
    // Turned here, not on the canvas, so that `inside` and the gradient go by the shape as it stands.
    const shape = new Path2D();
    shape.addPath(path, new DOMMatrix().translate(cx, cy).rotate(m.turn ?? 0).translate(-cx, -cy));
    c.save();
    if (m.inside && last) c.clip(last);
    c.globalAlpha = m.alpha ?? 1;
    if (m.soft) c.filter = `blur(${m.soft}px)`;
    if (m.fill) {
      let paint: string | CanvasGradient = m.fill;
      if (m.to) {
        const turn = ((m.angle ?? 90) * Math.PI) / 180;
        const r = (Math.abs(w * Math.cos(turn)) + Math.abs(h * Math.sin(turn))) / 2;
        paint = m.radial
          ? c.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) / 2)
          : c.createLinearGradient(cx - r * Math.cos(turn), cy - r * Math.sin(turn), cx + r * Math.cos(turn), cy + r * Math.sin(turn));
        paint.addColorStop(0, m.fill);
        paint.addColorStop(1, m.to);
      }
      c.fillStyle = paint;
      c.fill(shape);
    }
    if (m.line) {
      c.strokeStyle = m.line;
      c.lineWidth = m.width ?? 3;
      c.lineCap = c.lineJoin = 'round';
      c.stroke(shape);
    }
    c.restore();
    if (!m.inside) last = shape;
    if (!document.hidden) await new Promise((r) => setTimeout(r, pause));
  }
  canvas.last = last;
  return canvas.toDataURL('image/png');
}
