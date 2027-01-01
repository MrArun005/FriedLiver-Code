// system_ui_annotate (shared/annotate.ts): where a note goes, worked out from the app's own controls or a pixel of its
// window's screenshot, then drawn by the FriedLiver pointer (pointerOverlay.ts). It never clicks or types, so it is
// not asked for (bridgeRequests.ts), but it refuses what the acting tools refuse: FriedLiver's own windows (uiApp) and
// password fields, and a point outside the window.
import type { AnnotateCall, AnnotateEnd } from '../shared/annotate';
import { ANNOTATE_LIMITS } from '../shared/annotate';
import type { CardStyle, StyleChange } from '../shared/cardStyle';
import { asRect, clean, type NoteAnchor, type PointerOverlay, type PointerShow } from './pointerOverlay';
import type { Prepared, RunningApp } from './system';

export interface AnnotateContext {
  pointer?: PointerOverlay;
  uiApp(name: string): Promise<RunningApp>;
  /** The helper's describe: a control's role, name and frame on screen (`secure` for a password field). */
  describe(pid: number, id: string): Promise<{ role?: string; name?: string; secure?: boolean; frame?: unknown }>;
  /** The helper's point: what is under a pixel of the window's screenshot (it refuses a point outside the window). */
  point(pid: number, x: number, y: number): Promise<{ role?: string; name?: string; secure?: boolean; area?: boolean }>;
  /** Teaching (`wait`): the app's window now as a fingerprint (title, ids, roles, names, values, states); it changes when the person acts. */
  snapshot?(pid: number, signal: AbortSignal): Promise<string>;
  /** Teaching: what changed in the window, for the result once the person did the step. */
  windowNow?(app: RunningApp, signal: AbortSignal): Promise<string>;
  /** Teaching: aborted when the person stops app control (the Stop pill, Esc twice, the Stop command). */
  stopSignal?(): AbortSignal;
  /** How often the window is looked at while waiting (ms). */
  pollMs?: number;
  /** A new look the person asked for (cardStyle.ts): applied, remembered, and said in the answer. */
  restyle?(change: StyleChange): { card: CardStyle; words: string };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });

const PASSWORD = 'That is a password field. FriedLiver does not draw on those.';
/** A chart, a picture or a canvas is one control, whatever it shows: marked by its id, all of it is. */
const PICTURE = /^(?:image|picture|figure|canvas|graphic|graphics object|chart|group|pane|scroll area|layout area|web area|document|unknown)$/i;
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
  const resolve = async (end: AnnotateEnd, size?: { width: number; height: number }): Promise<{ anchor: NoteAnchor; words: string; whole?: true }> => {
    if ('id' in end) {
      const c = await ctx.describe(app.pid, end.id);
      if (c.secure) throw new Error(PASSWORD);
      const rect = asRect(c.frame);
      if (!rect) throw new Error(`#${end.id} has no place on screen to draw at in ${app.name}. Read the window again.`);
      const role = clean(c.role ?? '', 40) || 'control';
      const name = clean(c.name ?? '', 60);
      return { anchor: { rect }, words: name ? `${role} “${name}”` : `#${end.id}`, ...(PICTURE.test(role) && rect[2] >= 240 && rect[3] >= 160 ? { whole: true as const } : {}) };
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
  const wait = call.wait ?? 0;
  const stepName = call.step ? `step ${call.step}` : 'the step';
  // While it waits for the person, the note stays at least as long.
  const seconds = Math.max(call.seconds ?? ANNOTATE_LIMITS.defaultSeconds, wait ? wait + 5 : 0);
  const words = call.text ? clean(call.text, ANNOTATE_LIMITS.text) : '';
  // A step of a lesson: "1. Click Layers".
  const text = call.step ? `${call.step}. ${words || SHAPE_WORDS[call.shape]}` : words;
  const what = call.shape === 'arrow' ? `from ${from!.words} to ${to!.words}` : from ? (call.shape === 'text' ? `at ${from.words}` : from.words) : 'at the top of the window';
  const said = `${call.step ? `Step ${call.step}: ` : ''}${SHAPE_WORDS[call.shape]} ${what}${text ? ` with “${text}”` : ''}${wait ? `, then wait up to ${wait} s for the person to do it` : ''}`;
  // A step: FriedLiver's cursor glides to the place first (no label: the note says it), and stays while it waits.
  const glide: PointerShow | undefined = call.step && from ? ('rect' in from.anchor ? { kind: 'frame', rect: from.anchor.rect, pid: app.pid, app: app.name, label: '' } : { kind: 'point', at: from.anchor.at, pid: app.pid, app: app.name, label: '' }) : undefined;
  return {
    tool,
    target: `app:${app.name}`,
    text: said,
    summary: `${said} in ${app.name}`,
    risk: 'none',
    run: async (signal) => {
      const pointer = ctx.pointer;
      if (!pointer) return `Nothing was drawn: this FriedLiver has no pointer overlay here.`;
      // The person asked for another look: remembered for the notes and the answer cards from now on.
      const look = call.style && ctx.restyle ? ctx.restyle(call.style) : undefined;
      const draw = () => pointer.note({ shape: call.shape, pid: app.pid, app: app.name, ...(from ? { from: from.anchor } : {}), ...(to ? { to: to.anchor } : {}), ...(text ? { text } : {}), seconds }, look?.card);
      let r: Awaited<ReturnType<typeof draw>> = { drawn: false };
      let taught = '';
      if (glide) {
        await pointer.around(glide, async () => {
          r = await draw();
          if (r.drawn && wait) taught = await waitForPerson();
        });
      } else r = await draw();
      if (r.drawn && taught) return taught;
      if (r.drawn) return `Drawn: ${said} in ${app.name}. It stays for ${seconds} seconds, until the next action in an app, until you clear it (shape "clear"), or until the person clears it with the × on it.${look ? look.words : ''}${from?.whole && call.shape !== 'text' ? ` This marks all of that ${Math.round((from.anchor as { rect: number[] }).rect[2])} × ${Math.round((from.anchor as { rect: number[] }).rect[3])} area. If one thing inside it was meant (a bar in a chart, a face in a picture), take system_screenshot_window and draw again with x, y, width and height around just that.` : ''}`;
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

      /** Teaching: waits until the person changes the window (does the step), they stop app control, or `wait` runs out. */
      async function waitForPerson(): Promise<string> {
        if (!ctx.snapshot) return `Drawn: ${said} in ${app.name}, but FriedLiver can't watch the window here; ask the person to say when they have done it.`;
        const stop = ctx.stopSignal?.();
        const watch = stop ? AbortSignal.any([signal, stop]) : signal;
        let before: string;
        try {
          before = await ctx.snapshot(app.pid, watch);
        } catch {
          return `Drawn: ${said} in ${app.name}, but its window could not be read to watch for the person; ask them to say when they have done it.`;
        }
        const until = Date.now() + wait * 1000;
        while (Date.now() < until) {
          await sleep(ctx.pollMs ?? 600, watch);
          if (watch.aborted) {
            pointer!.clear();
            return `Stopped: ${stop?.aborted ? 'the person stopped app control' : 'the agent stopped waiting'} before ${stepName} was done. Ask the person before you go on.`;
          }
          let now: string;
          try {
            now = await ctx.snapshot(app.pid, watch);
          } catch {
            // The window went away (a dialog closed, the next window took its place): that is the step done.
            now = '\u0000gone';
          }
          if (now === before) continue;
          pointer!.clear();
          let shows = '';
          try {
            shows = ctx.windowNow ? `\n\n${await ctx.windowNow(app, watch)}` : '';
          } catch {
            // Said without it.
          }
          return `${cap(stepName)} done: the person did it (${app.name}'s window changed). Show the next step, or say you are finished.${shows}`;
        }
        return `${cap(stepName)} is not done yet: nothing changed in ${app.name}'s window for ${wait} seconds. The note stays a few seconds more; ask the person if they need help, or show it again.`;
      }
    },
  };
}
