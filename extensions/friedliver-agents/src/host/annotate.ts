// system_ui_annotate (shared/annotate.ts): where a note goes, worked out from the app's own controls or a pixel of its
// window's screenshot, then drawn by the FriedLiver pointer (pointerOverlay.ts). It never clicks or types, so it is
// not asked for (bridgeRequests.ts), but it refuses what the acting tools refuse: FriedLiver's own windows (uiApp) and
// password fields, and a point outside the window.
import type { AnnotateCall, AnnotateEnd } from '../shared/annotate';
import { ANNOTATE_LIMITS } from '../shared/annotate';
import { asRect, clean, type NoteAnchor, type PointerOverlay } from './pointerOverlay';
import type { Prepared, RunningApp } from './system';

export interface AnnotateContext {
  pointer?: PointerOverlay;
  uiApp(name: string): Promise<RunningApp>;
  /** The helper's describe: a control's role, name and frame on screen (`secure` for a password field). */
  describe(pid: number, id: string): Promise<{ role?: string; name?: string; secure?: boolean; frame?: unknown }>;
  /** The helper's point: what is under a pixel of the window's screenshot (it refuses a point outside the window). */
  point(pid: number, x: number, y: number): Promise<{ role?: string; name?: string; secure?: boolean; area?: boolean }>;
}

const PASSWORD = 'That is a password field. FriedLiver does not draw on those.';
const SHAPE_WORDS = { circle: 'Circle', arrow: 'Arrow', highlight: 'Highlight', text: 'Note' } as const;

export async function prepareAnnotate(call: AnnotateCall, ctx: AnnotateContext): Promise<Prepared> {
  const tool = call.tool;
  if (call.shape === 'clear') {
    return {
      tool,
      target: '',
      text: 'Clear the notes on the screen',
      summary: 'Clear the notes on the screen',
      risk: 'none',
      run: async () => (ctx.pointer?.clear(), 'Cleared the notes on the screen.'),
    };
  }
  const app = await ctx.uiApp(call.app);

  /** One end on screen, and how the card names it. */
  const resolve = async (end: AnnotateEnd, size?: { width: number; height: number }): Promise<{ anchor: NoteAnchor; words: string }> => {
    if ('id' in end) {
      const c = await ctx.describe(app.pid, end.id);
      if (c.secure) throw new Error(PASSWORD);
      const rect = asRect(c.frame);
      if (!rect) throw new Error(`#${end.id} has no place on screen to draw at in ${app.name}. Read the window again.`);
      const role = clean(c.role ?? '', 40) || 'control';
      const name = clean(c.name ?? '', 60);
      return { anchor: { rect }, words: name ? `${role} “${name}”` : `#${end.id}` };
    }
    const under = await ctx.point(app.pid, end.x, end.y);
    if (under.secure) throw new Error(PASSWORD);
    if (size) {
      // The whole area is in the window, and its middle is not a password field.
      await ctx.point(app.pid, end.x + size.width - 1, end.y + size.height - 1);
      const mid = await ctx.point(app.pid, end.x + Math.floor(size.width / 2), end.y + Math.floor(size.height / 2));
      if (mid.secure) throw new Error(PASSWORD);
      return { anchor: { at: [end.x, end.y], size: [size.width, size.height] }, words: `(${end.x}, ${end.y}) ${size.width} × ${size.height}` };
    }
    return { anchor: { at: [end.x, end.y] }, words: `(${end.x}, ${end.y})` };
  };

  const from = call.at ? await resolve(call.at, call.size) : undefined;
  const to = call.to ? await resolve(call.to) : undefined;
  const seconds = call.seconds ?? ANNOTATE_LIMITS.defaultSeconds;
  const text = call.text ? clean(call.text, ANNOTATE_LIMITS.text) : '';
  const what = call.shape === 'arrow' ? `from ${from!.words} to ${to!.words}` : from ? (call.shape === 'text' ? `at ${from.words}` : from.words) : 'at the top of the window';
  const said = `${SHAPE_WORDS[call.shape]} ${what}${text ? ` with “${text}”` : ''}`;
  return {
    tool,
    target: `app:${app.name}`,
    text: said,
    summary: `${said} in ${app.name}`,
    risk: 'none',
    run: async () => {
      if (!ctx.pointer) return `Nothing was drawn: this FriedLiver has no pointer overlay here.`;
      const r = await ctx.pointer.note({ shape: call.shape, pid: app.pid, app: app.name, ...(from ? { from: from.anchor } : {}), ...(to ? { to: to.anchor } : {}), ...(text ? { text } : {}), seconds });
      if (r.drawn) return `Drawn: ${said} in ${app.name}. It stays for ${seconds} seconds, until the next action in an app, or until you clear it (shape "clear").`;
      switch (r.why) {
        case 'off':
          return 'Nothing was drawn: the person turned the FriedLiver pointer off (friedliver.system.showPointer). Say it in words instead.';
        case 'hidden':
          return `Nothing was drawn: another window covers ${app.name} there, and FriedLiver does not draw over the person's own work. Say it in words, or ask them to bring ${app.name} to the front.`;
        case 'nowindow':
          return `Nothing was drawn: ${app.name} has no window on screen.`;
        default:
          return 'Nothing was drawn: the FriedLiver pointer did not answer. Say it in words instead.';
      }
    },
  };
}
