// system_ui_annotate (docs/SYSTEM-CONTROL.md, "Seeing what it does"): an agent draws on the FriedLiver pointer's
// overlay to explain or teach, without acting: a circle around a control or a point, an arrow, a highlighted area,
// a short note. It never clicks or types. Pure, so the bridge (parseCall), the host and the tests agree.
import { POINTER_LIMITS } from './system';
import { parseStyleArgs, type StyleChange } from './cardStyle';

export const NOTE_SHAPES = ['circle', 'arrow', 'highlight', 'text', 'clear'] as const;
export type AnnotateShape = (typeof NOTE_SHAPES)[number];

export const ANNOTATE_LIMITS = {
  /** Characters of a note. */
  text: 140,
  /** How long a note stays, in seconds, unless cleared or the next action takes it away. */
  seconds: 120,
  defaultSeconds: 20,
  /** Teaching ("show me how"): the step's number in the note ("1. Click Layers"). */
  steps: 50,
  /** Teaching: how long it waits for the person to do the step (their change to the window), in seconds. */
  wait: 120,
};

/** A control id from system_ui_read (`id`), or a pixel of the window's screenshot (`x`, `y`). */
export type AnnotateEnd = { id: string } | { x: number; y: number };

export type AnnotateCall =
  | { tool: 'system_ui_annotate'; shape: 'clear'; app?: string }
  | {
      tool: 'system_ui_annotate';
      shape: Exclude<AnnotateShape, 'clear'>;
      app: string;
      at?: AnnotateEnd;
      /** highlight at a point: the area's size in screenshot pixels. */
      size?: { width: number; height: number };
      /** arrow: where it points. */
      to?: AnnotateEnd;
      text?: string;
      seconds?: number;
      /** Teaching: the step's number, shown before the note ("1. Click Layers"); the cursor glides there first. */
      step?: number;
      /** Teaching: seconds to wait for the person to do it (the window changes), then say what they did. */
      wait?: number;
      /** A new look for the notes' text (and the answer cards), asked for by the person; remembered (cardStyle.ts). */
      style?: StyleChange;
    };

type Obj = Record<string, unknown>;
const UI_ID = /^\d{1,3}(\.\d{1,3}){0,23}$/;
const coord = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= POINTER_LIMITS.coord;
const extent = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= POINTER_LIMITS.coord;
const given = (a: Obj, k: string) => a[k] !== undefined;

/** One paragraph of text to show: no control, line-break or direction characters. */
// eslint-disable-next-line no-control-regex
const NOTE_TEXT = /^[^\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+$/;

/** One end: exactly a control id, or exactly a point; undefined when neither is given, null when it is malformed. */
function end(a: Obj, id: string, x: string, y: string): AnnotateEnd | undefined | null {
  const hasId = given(a, id);
  const hasPoint = given(a, x) || given(a, y);
  if (hasId && hasPoint) return null;
  if (hasId) return typeof a[id] === 'string' && UI_ID.test(a[id] as string) ? { id: a[id] as string } : null;
  if (hasPoint) return coord(a[x]) && coord(a[y]) ? { x: a[x] as number, y: a[y] as number } : null;
  return undefined;
}

/** The tool's arguments (`app`, `shape`, `id` or `x`/`y`, `width`/`height`, `to_id` or `to_x`/`to_y`, `text`, `seconds`, `step`, `wait`), or null. */
export function parseAnnotate(a: Obj, isName: (v: unknown) => v is string): AnnotateCall | null {
  const tool = 'system_ui_annotate' as const;
  const allowed = ['app', 'shape', 'id', 'x', 'y', 'width', 'height', 'to_id', 'to_x', 'to_y', 'text', 'seconds', 'step', 'wait', 'background', 'text_color', 'text_size'];
  if (Object.keys(a).some((k) => given(a, k) && !allowed.includes(k))) return null;
  const shape = a.shape;
  if (!(NOTE_SHAPES as readonly unknown[]).includes(shape)) return null;
  if (shape === 'clear') {
    if (Object.keys(a).some((k) => given(a, k) && k !== 'shape' && k !== 'app')) return null;
    if (given(a, 'app') && !isName(a.app)) return null;
    return given(a, 'app') ? { tool, shape, app: a.app as string } : { tool, shape };
  }
  if (!isName(a.app)) return null;
  const style = parseStyleArgs(a);
  if (style === null) return null;
  const at = end(a, 'id', 'x', 'y');
  const to = end(a, 'to_id', 'to_x', 'to_y');
  if (at === null || to === null) return null;
  const sized = given(a, 'width') || given(a, 'height');
  if (sized && !(extent(a.width) && extent(a.height) && at && 'x' in at)) return null;
  let text: string | undefined;
  if (given(a, 'text')) {
    if (typeof a.text !== 'string' || !a.text.trim() || a.text.length > ANNOTATE_LIMITS.text || !NOTE_TEXT.test(a.text)) return null;
    text = a.text.trim();
  }
  if (given(a, 'seconds') && !(Number.isInteger(a.seconds) && (a.seconds as number) >= 1 && (a.seconds as number) <= ANNOTATE_LIMITS.seconds)) return null;
  if (given(a, 'step') && !(Number.isInteger(a.step) && (a.step as number) >= 1 && (a.step as number) <= ANNOTATE_LIMITS.steps)) return null;
  // Waiting for the person is for a step at a place: a control or a point to watch them use.
  if (given(a, 'wait') && !(Number.isInteger(a.wait) && (a.wait as number) >= 1 && (a.wait as number) <= ANNOTATE_LIMITS.wait && at)) return null;
  switch (shape) {
    case 'circle':
      if (!at || to || sized) return null;
      break;
    case 'highlight':
      // A control's frame, or an area: a point and a size.
      if (!at || to || ('x' in at && !sized)) return null;
      break;
    case 'arrow':
      if (!at || !to || sized) return null;
      break;
    case 'text':
      if (!text || to || sized) return null;
      break;
  }
  return {
    tool,
    shape: shape as Exclude<AnnotateShape, 'clear'>,
    app: a.app as string,
    ...(at ? { at } : {}),
    ...(sized ? { size: { width: a.width as number, height: a.height as number } } : {}),
    ...(to ? { to } : {}),
    ...(text ? { text } : {}),
    ...(given(a, 'seconds') ? { seconds: a.seconds as number } : {}),
    ...(given(a, 'step') ? { step: a.step as number } : {}),
    ...(given(a, 'wait') ? { wait: a.wait as number } : {}),
    ...(style ? { style } : {}),
  };
}
