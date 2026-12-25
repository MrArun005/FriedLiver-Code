// Which steps of a saved job may be done again without asking what they do. A repeat has no agent to say it, so a button
// FriedLiver finds nothing wrong with still gets the card "Nothing says what this step does". The person's own click on that
// very card, with nothing but numbers changed by the step, is remembered for that one step of that one job, together with a
// fingerprint of the program and of all its window showed. Next time the same step in the same window goes without the card.
// What this can never do: it lifts no other card (system.ts applies it only where `unsaid` is all there is), so paying,
// sending, deleting, access, secrets, commands and what an agent called final ask as before, whatever was allowed.
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import type { SavedJob } from '../shared/savedJobs';
import type { UiNode } from '../shared/system';

const digest = (x: unknown): string => createHash('sha256').update(JSON.stringify(x)).digest('hex');

/** A window as one step met it. `print`: all of it. `shape`: all but its numbers, and whether the control itself (or one of a choice) is on, to know what the step changed. */
export interface StepMark {
  print: string;
  shape: string;
}

/** Programs that run whatever they are given: their own file says nothing of what is running. */
const RUNS_OTHERS = /^(python|perl|ruby|node|deno|bun|java|javaw|mono|dotnet|electron|gjs|gjs-console|wine|wine64|qemu|bash|dash|sh|zsh|fish|tclsh|wish|lua|php|pwsh|osascript|flatpak|bwrap|snap|qml|qmlscene)[\d.-]*(-(preloader|bin|dbg))?$/i;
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

/** Names are cut at 160 characters, with this at the end; a shorter one that ends so is whole ("Print…", "… with Details…"). */
const cutName = (n: string): boolean => n.length >= 150 && n.endsWith('…');
/** A document's name in a title says nothing of the step: "*report.odt — Editor", "Untitled 2 — Editor". */
const titled = (t: string): string => t.replace(/^\*+\s*/, '').replace(/[^\s/\\—–|]+\.[A-Za-z0-9]{1,5}(?=\s|$)/g, '#').replace(/\buntitled( \d+)?\b/gi, '#').trim();
const numbers = (t: string): string => t.replace(/[\d.,:+\-−–×÷*/=%()\s]+/g, '');

/**
 * What the window is with this control in it, or undefined where it cannot be told for sure: a window that was not read
 * whole, a value cut short, a page, or two controls that could be meant.
 */
export function markOf(o: { app: string; program: string | undefined; action: string; id: string; role: string; name: string; question: string; title: string; truncated: boolean; nodes: readonly UiNode[] }): StepMark | undefined {
  const { nodes } = o;
  if (!o.program || o.truncated || !o.name.trim() || nodes.length < 2) return undefined;
  if (nodes.some((n) => n.more || /…$/.test(n.value ?? '') || cutName(n.name) || /^(web page|web area)$/.test(n.role))) return undefined;
  const same = nodes.filter((n) => n.role === o.role && n.name === o.name);
  if (same.length !== 1 || same[0].id !== o.id || same[0].disabled) return undefined;
  const chosen = (n: UiNode) => (n.id === o.id || n.role === 'radio button') && /^(on|off)$/.test(n.value ?? '');
  const all = (t: (s: string) => string, shape = false) => nodes.map((n) => [n.id, n.role, t(n.name), shape && chosen(n) ? 'on or off' : t(n.value ?? ''), !!n.disabled]);
  const what = [o.app, o.program, o.action, o.id, o.role, o.name, o.question, titled(o.title)];
  return { print: digest([what, all((s) => s)]), shape: digest([what, all(numbers, true)]) };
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
