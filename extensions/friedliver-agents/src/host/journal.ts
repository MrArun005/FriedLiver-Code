// What voice's work did, written down as it goes, so that a FriedLiver that ended without being closed can say afterwards
// what was done and what may have been (docs/VOICE.md, "Only Maya"). A step that cannot be taken back is on the disk
// before it is begun; when that cannot be written, it is not begun. After a crash nothing here is done again: the person
// is told, and the same step is asked about on a card, whatever the mode, until they answered it.
// One file for each FriedLiver process, in ~/.friedliver/journal, for this user only: the request's words and FriedLiver's
// own words for each step, never what was typed. Emptied when a request ends.
import { existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import type { EndedStep } from '../shared/stopped';

type Line =
  | { t: 'asked'; at: number; text: string; chatId: string }
  | { t: 'over'; at: number }
  | { t: 'begin'; n: number; at: number; chatId: string; what: string; target: string; final: boolean }
  | { t: 'end'; n: number; ended: EndedStep['ended'] | 'not' };

/** A step that cannot be taken back and may have been done when FriedLiver ended. */
export interface MayHave {
  at: number;
  what: string;
  target: string;
}

/** What a FriedLiver that crashed left behind. */
export interface Left {
  at: number;
  asked: string;
  done: string[];
  /** Begun and not ended: `may` cannot be taken back, `half` can. */
  may: MayHave[];
  half?: string;
}

const MAYBE = 'may-have.json';
/** Kept until the person answered its card; after this long it is history. */
const MAYBE_MS = 7 * 24 * 3_600_000;
const MAX = 512 * 1024;
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** What one journal says, or undefined when nothing was under way. Lines that are cut off or not ours are left out. */
export function leftBehind(text: string): Left | undefined {
  let asked: Extract<Line, { t: 'asked' }> | undefined;
  const words: string[] = [];
  let begun: Extract<Line, { t: 'begin' }>[] = [];
  let ended = new Map<number, string>();
  let last = 0;
  for (const raw of text.split('\n')) {
    let l: Line;
    try {
      l = JSON.parse(raw) as Line;
    } catch {
      continue;
    }
    if (l.t === 'asked') {
      asked ??= l;
      words.push(String(l.text));
      last = l.at;
    } else if (l.t === 'begin') {
      begun.push(l);
      last = l.at;
    } else if (l.t === 'end') ended.set(l.n, l.ended);
    else if (l.t === 'over') {
      asked = undefined;
      words.length = 0;
      // Those that never ended stay: their request may be over while a step of it was not.
      begun = begun.filter((b) => !ended.has(b.n));
      ended = new Map();
    }
  }
  const open = begun.filter((b) => !ended.has(b.n));
  const may = [...open, ...begun.filter((b) => b.final && (ended.get(b.n) === 'cut' || ended.get(b.n) === 'unsure'))].filter((b) => b.final).map(({ at, what, target }) => ({ at, what, target }));
  if (!asked && !may.length) return undefined;
  const half = open.filter((b) => !b.final).at(-1)?.what;
  return { at: last, asked: words[0] ?? '', done: begun.filter((b) => ended.get(b.n) === 'done').map((b) => b.what), may, ...(half ? { half } : {}) };
}

/** Told once by Maya when she is there again: at most 300 characters, what cannot be taken back first. */
export function crashedLine(l: Left): string {
  const out = [`FriedLiver stopped unexpectedly${l.asked ? ` while it worked on “${short(l.asked, 50)}”` : ''}.`];
  const may = l.may.at(-1);
  if (may) out.push(`This may have gone through: ${short(may.what, 80)}. Please check; I won't do it again by myself.`);
  else if (l.half) out.push(`This step may be half done: ${short(l.half, 80)}.`);
  if (l.done.length) out.push(`${l.done.length === 1 ? 'One step was done:' : `${l.done.length} steps were done, the last:`} ${short(l.done.at(-1)!, 70)}.`);
  else if (!may && !l.half) out.push('No step in an app was done.');
  return short(out.join(' '), 300);
}

export class Journal {
  private fd: number | undefined;
  private n = 0;
  private readonly open = new Set<number>();
  private under = false;
  private readonly file: string;

  constructor(
    private readonly dir: string,
    private readonly deps: { pid?: number; now?(): number; alive?(pid: number): boolean; error?(err: unknown): void } = {},
  ) {
    this.file = path.join(dir, `work-${deps.pid ?? process.pid}.jsonl`);
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private write(l: Line, sure = false): void {
    if (this.fd === undefined) {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      this.fd = openSync(this.file, 'a', 0o600);
    }
    writeSync(this.fd, `${JSON.stringify(l)}\n`);
    if (sure) fsyncSync(this.fd);
  }

  private try(what: () => void): void {
    try {
      what();
    } catch (err) {
      this.deps.error?.(err);
    }
  }

  /** A request of voice's, or words added to one, was taken. */
  asked(text: string, chatId: string): void {
    this.under = true;
    this.try(() => this.write({ t: 'asked', at: this.now(), text: short(text, 300), chatId }));
  }

  /** Nothing voice asked for is under way any more. */
  over(): void {
    if (!this.under) return;
    this.under = false;
    this.try(() => {
      // By its name: Windows does not let what was opened for adding be cut.
      if (this.fd !== undefined && !this.open.size) truncateSync(this.file);
      else this.write({ t: 'over', at: this.now() });
    });
  }

  /**
   * Before a step begins. One that cannot be taken back is on the disk when this returns; when it cannot be, this throws
   * and the step is not begun. Returns what says how it ended.
   */
  begin(s: { chatId: string; what: string; target: string; final: boolean }): (ended: EndedStep['ended'] | undefined) => void {
    if (!s.final && !this.under) return () => {};
    const n = ++this.n;
    try {
      this.write({ t: 'begin', n, at: this.now(), chatId: s.chatId, what: short(s.what.replace(/\s+/g, ' '), 200), target: short(s.target, 200), final: s.final }, s.final);
    } catch (err) {
      this.deps.error?.(err);
      if (s.final) throw new Error('This cannot be taken back, and it could not be written down first (is the disk full?). Nothing was done.', { cause: err });
      return () => {};
    }
    this.open.add(n);
    return (ended) => {
      if (!this.open.delete(n)) return;
      this.try(() => {
        this.write({ t: 'end', n, ended: ended ?? 'not' }, s.final);
        if (!this.under && !this.open.size && this.fd !== undefined) truncateSync(this.file);
      });
    };
  }

  // ---- after a crash ----

  /**
   * What FriedLivers that are gone left behind, newest last; their files are taken, so that no other window tells it too.
   * What may have been done is kept until the person answered for it (mayHave).
   */
  recover(): Left[] {
    const out: Left[] = [];
    this.try(() => {
      if (!existsSync(this.dir)) return;
      for (const f of readdirSync(this.dir)) {
        const pid = Number(/^work-(\d+)\.jsonl$/.exec(f)?.[1]);
        const file = path.join(this.dir, f);
        if (!pid || file === this.file || (this.deps.alive ?? runs)(pid)) continue;
        const taken = `${file}.${this.deps.pid ?? process.pid}`;
        this.try(() => {
          renameSync(file, taken);
          const left = statSync(taken).size > MAX ? undefined : leftBehind(readFileSync(taken, 'utf8'));
          if (left) {
            if (left.may.length) this.keep([...this.maybe(), ...left.may]);
            out.push(left);
          }
          rmSync(taken, { force: true });
        });
      }
    });
    return out.sort((a, b) => a.at - b.at);
  }

  private maybe(): MayHave[] {
    try {
      const list = JSON.parse(readFileSync(path.join(this.dir, MAYBE), 'utf8')) as MayHave[];
      return Array.isArray(list) ? list.filter((m) => typeof m?.what === 'string' && typeof m.target === 'string' && this.now() - m.at < MAYBE_MS) : [];
    } catch {
      return [];
    }
  }

  private keep(list: MayHave[]): void {
    const file = path.join(this.dir, MAYBE);
    if (!list.length) return void rmSync(file, { force: true });
    writeFileSync(`${file}.part`, JSON.stringify(list.slice(-50)), { mode: 0o600 });
    renameSync(`${file}.part`, file);
  }

  /** Whether a step like this one may have been done just before a crash: the same place, and it cannot be taken back. */
  mayHave(target: string): MayHave | undefined {
    return this.maybe().findLast((m) => m.target === target);
  }

  /** The person answered the card that said so. */
  settled(target: string): void {
    this.try(() => this.keep(this.maybe().filter((m) => m.target !== target)));
  }
}

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}
