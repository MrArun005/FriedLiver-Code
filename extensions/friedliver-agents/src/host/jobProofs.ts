// Which steps of a saved job may be done again without asking what they do. A repeat has no agent to say it, so a control
// FriedLiver finds nothing wrong with still gets the card "Nothing says what this step does". The person's own click on that
// very card is remembered for that one step of that one job, together with a fingerprint of the program and of all its window
// showed. Next time the same step in the same window goes without the card.
// It is kept to steps whose whole effect can be seen: something chosen or switched (a tool, a style, a grid), by a name made
// of words known to mean no more, after which nothing else in the window had changed; and a calculator's other keys. After
// every use the window is looked at again, and anything else that changed ends the yes.
// What a program does not tell of its window is not seen, and so ends no yes (docs/SYSTEM-CONTROL.md, "A yes that is kept").
// What this can never do: it lifts no other card (system.ts applies it only where `unsaid` is all there is), so paying,
// sending, deleting, access, secrets, commands and what an agent called final ask as before, whatever was allowed.
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import type { SavedJob } from '../shared/savedJobs';
import { controlRisk } from '../shared/appControlMode';
import { isCalculatorFile } from '../shared/consequence';
import { OTHER_LANGUAGES } from '../shared/riskWords';
import type { UiNode } from '../shared/system';

const digest = (x: unknown): string => createHash('sha256').update(JSON.stringify(x)).digest('hex');

/**
 * A window as one step met it. `print`: all of it, for the next time. `shape`: all but what the step itself sets, to know what
 * else it changed. `window`: the helper's own number for all of it, compared once more in the very request that presses.
 */
export interface StepMark {
  print: string;
  shape: string;
  window: string;
  /** All of it but what has the keyboard, and what has: a click on FriedLiver's own card takes the keyboard from the app. */
  still: string;
  focus: string;
  /** Where the step is one of a choice: which of the other radio buttons beside it are on. They may be of more than one choice. */
  beside?: string[];
}
/** Whether, of what the step may set, only its own choice moved: no other radio button came on, and one at most went off. */
export const onlyItsOwn = (was: StepMark, now: StepMark | undefined): boolean => {
  if (!now || now.shape !== was.shape) return false;
  const [before, after] = [was.beside ?? [], now.beside ?? []];
  return after.every((id) => before.includes(id)) && before.length - after.length <= 1;
};
/** Whether a window looked at once more is the one from before, but for the keyboard having gone to the card. */
export const sameWindow = (was: StepMark, now: StepMark | undefined): boolean => !!now && now.still === was.still && (now.focus === was.focus || !now.focus);

/** Programs that run whatever they are given: their own file says nothing of what is running. */
const RUNS_OTHERS =
  /^(python|pythonw|pypy|perl|ruby|node|deno|bun|nw|java|javaw|mono|dotnet|dart|electron|gjs|gjs-console|seed|wine|wineserver|qemu|virtualbox|vmware|vmplayer|bash|dash|ash|sh|zsh|fish|ksh|csh|tcsh|busybox|toybox|tclsh|wish|expect|lua|luajit|php|pwsh|julia|r|rstudio|octave|octave-gui|octave-cli|matlab|scilab|maxima|sage|guile|racket|gracket|sbcl|clisp|emacs|scheme|ghci|erl|beam|elixir|iex|jupyter|ipython|osascript|flatpak|bwrap|snap|apprun|ld|ld-linux|ld-musl|qml|qmlscene|zenity|yad|kdialog|xmessage|dialog|gtkdialog|godot|love|steam|retroarch|scummvm|dosbox|soffice|chrome|chromium|firefox|code|codium|xterm|konsole)([\d.-].*|\.(bin|exe|smp|real|so).*|vm.*|headless)?$/i;
/** The program's file as it is: another version of it is another program. */
export function programNow(file: string | undefined, stat: (f: string) => { size: number; mtimeMs: number; ino: number; isFile(): boolean } = statSync): string | undefined {
  if (!file || RUNS_OTHERS.test(file.split('/').pop() ?? '')) return undefined;
  try {
    const s = stat(file);
    return s.isFile() ? `${file} ${s.size} ${s.mtimeMs} ${s.ino}` : undefined;
  } catch {
    return undefined;
  }
}

/** The same title but for the mark of unsaved work and the number of a document that has no name yet. Any other word of it is another window. */
const titled = (t: string): string => t.trim().replace(/^[*●•]+\s*/, '').replace(/\s*[*●•]+$/, '').replace(/^(untitled|unnamed document|unnamed)( ?\d+)?(?=\s|$)/i, '$1').trim();

/**
 * Words that say no more than how something looks or which tool is taken up. A name is learned only when all of it is made of
 * these: any other word, in any language or script, may mean more than FriedLiver can weigh ("Public", "Betalen", "Charge").
 */
const LOOKS_ONLY = new Set(
  (
    'a and as by from in of or the to with fine coarse draft normal medium small large big tiny huge thin thick narrow wide smooth sharp soft hard rough low high quality ' +
    'bold italic underline underlined strikethrough superscript subscript regular serif sans monospace font style size left right center centre centered centred middle top bottom justify justified align alignment indent spacing ' +
    'red green blue yellow orange purple pink brown black white grey gray cyan magenta colour color colours colors palette hue shade tint fill outline stroke opacity transparent opaque pattern gradient solid dashed dotted ' +
    'pen pencil brush eraser highlighter crayon marker airbrush bucket pipette eyedropper lasso ruler compass tool tools line lines arc curve curves bezier bezierline beziergon polyline zigzagline zigzag polygon star box rectangle square ellipse circle oval triangle diamond rhombus arrow arrows spiral shape shapes freehand text node nodes point points path paths ' +
    'grid snap snapping guide guides rulers margin margins zoom fit width height page pages paired dual single column columns row rows landscape portrait rotation horizontal vertical diagonal view preview thumbnails sidebar toolbar statusbar full screen light dark ' +
    'linear logarithmic scientific standard simple advanced basic decimal hexadecimal hex octal binary degrees radians gradians degree radian hyperbolic inverse shift metric imperial celsius fahrenheit centimetres centimeters millimetres millimeters inches pixels'
  ).split(' '),
);
export function saysOnlyLook(name: string): boolean {
  // "Box (R)": the key beside it is no part of the name.
  const words = name.trim().replace(/\s*\([A-Za-z0-9]\)$/, '').split(/[\s/&,-]+/).filter(Boolean);
  return words.length > 0 && words.length <= 6 && words.some((w) => w.length > 2) && words.every((w) => LOOKS_ONLY.has(w.toLowerCase())) && controlRisk(name) === 'none';
}

/** What a choice may be called for one of its values to be learned: how something looks, in these words alone. Any other is not known to be harmless. */
const ABOUT_LOOKS = new Set('quality mode options option type kind units unit number numbers base display format formatting appearance theme zoom brush paper preview default'.split(' '));
/** What makes a harmless word one that is not ("Low" under "Firewall security level", "Full" under "Allow access for others"). */
const ABOUT_MORE =
  /\b(access|allow|permi(t|ssion)s?|authori[sz]\w*|admin\w*|owners?|roles?|secur\w*|protect\w*|firewall|block\w*|trust\w*|encrypt\w*|privacy|private|public|visib\w*|password|passcode|login|sign[- ]?in|lock\w*|share[ds]?|sharing|others|everyone|anyone|guests?|friends|contacts?|send\w*|sent|mails?|e-?mails?|messages?|posts?|publish\w*|notif\w*|upload\w*|sync\w*|cloud|remote\w*|network\w*|internet|wi-?fi|bluetooth|server|proxy|vpn|port|location|camera|microphone|record\w*|track\w*|telemetry|money|pay\w*|paid|price\w*|cost\w*|fees?|bill\w*|invoices?|bank\w*|card|credit|debit|transfers?|trad(e|es|ing)|orders?|buy\w*|purchas\w*|cart|checkout|deliver\w*|shipping|subscri\w*|plan|plans|tier|membership|licen[cs]e|account\w*|profile|users?|identity|insur\w*|tax\w*|donat\w*|bet\w*|stake|risk|limits?|delet\w*|eras\w*|wipe|remov\w*|retention|backups?|updates?|install\w*|run|execut\w*|scripts?|machine|device|motor|engine|pump|valve|heat\w*|cool\w*|temperature|pressure|volt\w*|current|amp\w*|power|fan|laser|speed|flow|dos(e|age)|reactor|alarm|thermostat|door|gate|relay|robot|drone|printer|system|kernel|registry|partition|disk|boot)\b/i;
const wordsOf = (t: string): string[] => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** A text that may say what the control beside it decides: known to be about more, or in words of another language, which are not weighed here. */
const saysMore = (t: string): boolean => ABOUT_MORE.test(t) || controlRisk(t) !== 'none' || /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(t) || Object.values(OTHER_LANGUAGES).some((k) => k.test(t));

/** A node as the helper gives it whole: which row is chosen, which boxes in a list are ticked and what has the keyboard too. */
export type WholeNode = UiNode & { selected?: unknown; tick?: unknown };
const parent = (id: string): string => id.slice(0, Math.max(0, id.lastIndexOf('.')));
const SAYS = /^(text|static text|label|heading|paragraph)$/;
const HOLDS = /^(group|panel|frame|section|list|dialog|filler|scroll area)$/;
/**
 * Whether what stands around a control lets its harmless name mean no more than it says: the name of its group, and the text
 * right before it, are about looks, and no text beside it or beside its group, nor the window's title, is about access,
 * security, sharing, money, an account or a machine.
 */
function saysOnlyLookHere(nodes: readonly WholeNode[], id: string, title: string): boolean {
  const at = nodes.findIndex((n) => n.id === id);
  if (at < 0) return false;
  const around: string[] = [];
  const heads: string[] = [];
  for (let up = parent(id), depth = 0; up; up = parent(up), depth++) {
    const own = nodes.find((n) => n.id === up);
    if (own?.name && own.role !== 'window') (heads.length || !HOLDS.test(own.role) ? around : heads).push(own.name);
    // Beside the control, beside its group, and beside what holds that. (The name of another group is that one's.)
    if (depth < 3) around.push(...nodes.filter((n) => parent(n.id) === up && SAYS.test(n.role)).flatMap((n) => [n.name, n.value ?? '']));
  }
  // The words over a choice ("Security level:"), its other values left out.
  const before = nodes.slice(0, at).reverse().find((n) => !/^(radio button|checkbox|switch|image|group|panel)$/.test(n.role) || (!!n.name && /^(group|panel)$/.test(n.role)));
  if (before && /^(text|static text|label|heading)$/.test(before.role) && depthOf(before.id) >= depthOf(id) - 1) heads.push(before.name);
  return heads.every((t) => wordsOf(t).every((w) => LOOKS_ONLY.has(w) || ABOUT_LOOKS.has(w))) && ![...heads, ...around].some(saysMore) && !ABOUT_MORE.test(title);
}
const depthOf = (id: string): number => id.split('.').length;
const DISPLAY = /^[\s\d.,:+\-−–×÷*/=%()√eE]*$/;

/**
 * What the window is with this control in it, or undefined where the step is none that can be learned, or where it cannot be
 * told for sure: a window that was not read whole, a page, or two controls that could be meant.
 */
export function markOf(o: { app: string; program: string | undefined; action: string; id: string; role: string; name: string; question: string; title: string; truncated: boolean; window: string | undefined; nodes: readonly WholeNode[]; others?: unknown }): StepMark | undefined {
  const { nodes } = o;
  if (!o.program || !o.window || o.truncated || nodes.length < 2 || o.question) return undefined;
  if (nodes.some((n) => n.more || (n.value ?? '').length > 19_000 || n.name.length > 1900 || /^(web page|web area)$/.test(n.role))) return undefined;
  const same = nodes.filter((n) => n.role === o.role && n.name === o.name);
  if (same.length !== 1 || same[0].id !== o.id || same[0].disabled) return undefined;
  const reckons = isCalculatorFile(o.program.split(' ')[0]);
  const own = /^(on|off)$/.test(same[0].value ?? '') && /^(radio button|checkbox|switch)$/.test(o.role);
  if (!(own || reckons) || !saysOnlyLook(o.name)) return undefined;
  if (!reckons && !saysOnlyLookHere(nodes, o.id, o.title)) return undefined;
  const beside = (n: WholeNode): boolean => o.role === 'radio button' && n.role === 'radio button' && n.id !== o.id && parent(n.id) === parent(o.id);
  /** What the step sets: its own on and off, those of the radio buttons beside it (onlyItsOwn), and a calculator's display. */
  const sets = (n: WholeNode): boolean =>
    (/^(on|off)$/.test(n.value ?? '') && (n.id === o.id || beside(n))) ||
    (reckons && /^(text|text field|text area)$/.test(n.role) && DISPLAY.test(n.name) && DISPLAY.test(n.value ?? ''));
  const what = [o.app, o.program, o.action, o.id, o.role, o.name, titled(o.title), o.others ?? null];
  const row = (n: WholeNode, ...more: unknown[]) => [n.id, n.role, !!n.disabled, !!n.selected, n.tick ?? '', ...(n.cells ? [n.cells] : []), ...(n.chosen ? [n.chosen] : []), ...more];
  return {
    print: digest([what, nodes.map((n) => row(n, n.name, n.value ?? '', !!n.focused))]),
    shape: digest([what, nodes.map((n) => (sets(n) ? row(n) : row(n, n.name, n.value ?? '')))]),
    window: o.window,
    still: digest([what, nodes.map((n) => row(n, n.name, n.value ?? ''))]),
    focus: nodes.filter((n) => n.focused).map((n) => n.id).join(' '),
    beside: nodes.filter((n) => beside(n) && n.value === 'on').map((n) => n.id),
  };
}

/** Where the proofs are kept: on this computer, where no agent, page, job file or synced setting writes (the editor's secret storage). */
export interface ProofStore {
  get(): PromiseLike<string | undefined>;
  store(text: string): PromiseLike<void>;
}
const MOST = 400;

export class JobProofs {
  private readonly all = new Map<string, string>();
  /** Nothing is proven before what was kept is read. */
  readonly ready: Promise<void>;

  constructor(private readonly kept?: ProofStore) {
    this.ready = Promise.resolve(kept?.get()).then(
      (text) => {
        const v: unknown = JSON.parse(text ?? '[]');
        if (Array.isArray(v)) for (const p of v) if (Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x))) this.all.set(p[0] as string, p[1] as string);
      },
      () => {},
    ).catch(() => {});
  }

  /** One step of one job as it was saved: a job that is changed, or saved again, has none of the old ones. */
  private key(job: SavedJob, step: number): string {
    return digest([job.name, job.savedAt, job.asked, job.steps, job.shows ?? null, step]);
  }
  of(job: SavedJob, step: number): string | undefined {
    return this.all.get(this.key(job, step));
  }
  async add(job: SavedJob, step: number, print: string): Promise<void> {
    const key = this.key(job, step);
    this.all.delete(key);
    this.all.set(key, print);
    for (const k of this.all.keys()) if (this.all.size > MOST) this.all.delete(k);
    await this.save();
  }
  async drop(job: SavedJob, step: number): Promise<void> {
    if (this.all.delete(this.key(job, step))) await this.save();
  }
  private async save(): Promise<void> {
    try {
      await this.kept?.store(JSON.stringify([...this.all]));
    } catch {
      // Not kept: it asks again after a restart.
    }
  }
}

/** One step of a job being repeated. `proof` is what was kept for it; system.ts fills `mark` where the step is only asked for because nothing says what it does. */
export interface ProvingStep {
  proof?: string;
  mark?: StepMark;
  /** The window was not the same each time it was looked at for this step. */
  moved?: boolean;
  /** It went without a card, on the proof. */
  used?: boolean;
}
