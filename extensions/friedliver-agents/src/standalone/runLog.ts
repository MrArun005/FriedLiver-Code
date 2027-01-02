// What Maya did and how long each part took, kept on this computer only (the app's own folder, logs/): every event as a
// JSON line, one file a day, and a row to a request in requests.csv, which opens in Numbers or Excel. So a test can be
// measured from what happened, not from a feeling. What was typed into apps is never in it (host/system.ts auditLine).
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { currentModel } from '../shared/discussMentions';
import type { ChatView } from '../shared/model';
import type { VoiceOut } from '../shared/voice';
import type { Card, Step } from './wire';

/** Days of events kept. */
const KEPT = 30;
export const COLUMNS = ['when', 'request', 'how', 'ended', 'total s', 'first step s', 'first words s', 'thinking s', 'doing s', 'waiting for you s', 'steps', 'failed steps', 'cards', 'payment cards', 'tokens in', 'tokens out', 'agent', 'model', 'error'] as const;

interface Run {
  id: number;
  words: string;
  how: string;
  at: number;
  /** Steps of an older request in the same chat: not this one's. */
  old: ReadonlySet<string>;
  steps: Map<string, { title: string; at: number; ended?: number; state: Step['state'] }>;
  cards: Map<string, { money: boolean; at: number; open: boolean }>;
  /** Milliseconds of each: nothing open, a step open, a card open. */
  spent: { thinking: number; doing: number; waiting: number };
  since: number;
  firstStep?: number;
  firstWords?: number;
  usage?: { at: number };
  error?: string;
  /** Asked, and nothing said of it yet: her "started" is of this one. */
  early?: boolean;
}

const cell = (v: unknown): string => {
  // A cell that starts like a formula is words all the same.
  const s = String(v ?? '').replace(/\s+/g, ' ').replace(/^([=+@-])(?=\D)/, "'$1");
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const secs = (ms: number | undefined): string => (ms === undefined ? '' : (ms / 1000).toFixed(2));

export class RunLog {
  private run?: Run;
  private runs = 0;
  private ids = 0;
  private asked?: { words: string; how: string; at: number };
  private chat?: ChatView;
  private seen = new Set<string>();

  constructor(private readonly dir: string, private readonly now: () => number = Date.now) {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      for (const f of readdirSync(dir).filter((n) => /^maya-\d{4}-\d\d-\d\d\.jsonl$/.test(n)).sort().slice(0, -KEPT)) rmSync(path.join(dir, f));
    } catch {
      // Without a log she works all the same.
    }
  }

  private write(file: string, text: string, head = ''): void {
    const to = path.join(this.dir, file);
    try {
      const fresh = !existsSync(to);
      appendFileSync(to, (fresh ? head : '') + text, { mode: 0o600 });
      if (fresh) chmodSync(to, 0o600);
    } catch {
      // A full disk stops no request.
    }
  }

  event(what: string, more: object = {}): void {
    const at = this.now();
    this.write(`maya-${new Date(at).toISOString().slice(0, 10)}.jsonl`, `${JSON.stringify({ at: new Date(at).toISOString(), ...(this.run ? { run: this.run.id, ms: at - this.run.at } : {}), what, ...more })}\n`);
  }

  /** The person's words reached her. `how`: voice, typed or demo. */
  ask(words: string, how = ''): void {
    if (this.run?.early) this.end('no answer');
    // With nothing at work the request is this one from its first moment: what is instant never says that it started.
    if (!this.run) this.open(words, how, this.now()).early = true;
    else this.asked = { words, how, at: this.now() };
    this.event('asked', { words, how });
  }

  /** A job of hers began: the one just asked, one said into her work, or the next of her list. */
  private begin(words: string): void {
    if (this.run?.early) this.run.early = false;
    else {
      if (this.run) this.end('replaced');
      const now = this.now();
      const just = this.asked && now - this.asked.at < 5_000 ? this.asked : undefined;
      this.asked = undefined;
      this.open(just?.words ?? words, just ? just.how : 'list', just?.at ?? now);
    }
    this.event('started', { words: this.run!.words });
  }

  private open(words: string, how: string, at: number): Run {
    return (this.run = { id: ++this.runs, words, how, at, old: new Set(this.seen), steps: new Map(), cards: new Map(), spent: { thinking: 0, doing: 0, waiting: 0 }, since: at, ...(this.chat?.usageLog?.length ? { usage: { at: this.chat.usageLog.at(-1)!.at } } : {}) });
  }

  /** The time since the last look goes to what was open then. */
  private spend(): void {
    const r = this.run;
    if (!r) return;
    const now = this.now();
    const on = [...r.cards.values()].some((c) => c.open) ? 'waiting' : [...r.steps.values()].some((s) => s.ended === undefined) ? 'doing' : 'thinking';
    r.spent[on] += now - r.since;
    r.since = now;
  }

  /** The chat of the job at work, as it is now. */
  look(chat: ChatView | undefined, steps: readonly Step[], cards: readonly Card[], writes = ''): void {
    this.chat = chat;
    for (const s of steps) this.seen.add(s.id);
    const r = this.run;
    if (!r) return;
    this.spend();
    const now = this.now();
    for (const s of steps) {
      if (r.old.has(s.id)) continue;
      const was = r.steps.get(s.id);
      const over = s.state !== 'running';
      if (!was) {
        r.firstStep ??= now - r.at;
        r.steps.set(s.id, { title: s.title, at: now, state: s.state, ...(over ? { ended: now } : {}) });
        this.event(over ? 'step' : 'step began', { step: r.steps.size, title: s.title, ...(over ? { state: s.state } : {}) });
      } else if (over && was.ended === undefined) {
        Object.assign(was, { title: s.title, ended: now, state: s.state });
        this.event('step ended', { step: [...r.steps.keys()].indexOf(s.id) + 1, title: s.title, state: s.state, took: now - was.at });
      }
    }
    for (const c of cards) if (!r.cards.has(c.id)) {
      r.cards.set(c.id, { money: c.money, at: now, open: true });
      this.event('card', { title: c.title, kind: c.kind, money: c.money, hold: c.hold });
    }
    for (const [id, c] of r.cards) if (c.open && !cards.some((x) => x.id === id)) {
      c.open = false;
      this.event('card closed', { waited: now - c.at });
    }
    if (writes && r.firstWords === undefined) {
      r.firstWords = now - r.at;
      this.event('first words');
    }
  }

  /** One of her own steps in an app begins: what is given back ends it. */
  step(tool: string): (ok: boolean, what: string) => void {
    const r = this.run;
    const began = this.now();
    if (!r) return () => {};
    this.spend();
    const id = `own-${++this.ids}`;
    r.firstStep ??= began - r.at;
    const s = { title: tool, at: began, state: 'running' as Step['state'], ended: undefined as number | undefined };
    r.steps.set(id, s);
    const step = r.steps.size;
    this.event('step began', { step, tool });
    return (ok, what) => {
      if (this.run === r) this.spend();
      Object.assign(s, { title: what, ended: this.now(), state: ok ? 'done' : 'failed' });
      // A card of its own that waited was the person's time, and is in the log as that.
      this.event('step ended', { step, tool, title: what, state: s.state, took: this.now() - began });
    };
  }

  /** The person's click on a card. */
  answered(id: string, allow: boolean): void {
    if (this.run?.cards.has(id)) this.event('card answered', { allow });
  }

  /** What she told her window. */
  heard(m: VoiceOut): void {
    if (m.type === 'started') return this.begin(m.text);
    if (m.type === 'said') {
      if (m.aside && this.asked) {
        const took = this.now() - this.asked.at;
        this.asked = undefined;
        return this.event('beside', { words: m.text, took });
      }
      if (this.run) this.run.firstWords ??= this.now() - this.run.at;
      return this.event('said', { words: m.text });
    }
    if (m.type === 'error') {
      if (this.run) this.run.error = m.message;
      return this.end('error');
    }
    if (m.type === 'stopped') return this.end('stopped');
    if (m.type === 'done') return this.end(m.undone ? 'not done' : 'done');
    // The next request in an open chat is told as sent, never as started: the one just asked is at work, or, with none
    // open, the next of her list begins. More words into the work at hand are no request of their own.
    if (m.type === 'sent') {
      if (this.run?.early) this.run.early = false;
      else if (!this.run) this.begin(m.text);
      // Its words went into the job at work: the next of her list is not logged under them.
      else this.asked = undefined;
    }
    if (m.type === 'sent' || m.type === 'held') this.event(m.type, m);
  }

  end(ended: string): void {
    const r = this.run;
    if (!r) return;
    this.spend();
    const steps = [...r.steps.values()];
    const cards = [...r.cards.values()];
    const used = (this.chat?.usageLog ?? []).filter((u) => u.at > (r.usage?.at ?? r.at - 1));
    const sum = (f: (u: (typeof used)[number]) => number) => used.reduce((n, u) => n + f(u), 0);
    const total = this.now() - r.at;
    const failed = steps.filter((s) => s.state === 'failed').length;
    const row: Record<(typeof COLUMNS)[number], unknown> = {
      when: new Date(r.at).toISOString(), request: r.words, how: r.how, ended, 'total s': secs(total), 'first step s': secs(r.firstStep), 'first words s': secs(r.firstWords),
      'thinking s': secs(r.spent.thinking), 'doing s': secs(r.spent.doing), 'waiting for you s': secs(r.spent.waiting), steps: steps.length, 'failed steps': failed,
      cards: cards.length, 'payment cards': cards.filter((c) => c.money).length, 'tokens in': sum((u) => u.input + u.cacheRead + u.cacheWrite) || '', 'tokens out': sum((u) => u.output) || '',
      agent: this.chat?.agent ?? '', model: currentModel(this.chat?.session) ?? '', error: r.error ?? '',
    };
    this.event('ended', { ended, total, ...r.spent, steps: steps.length, failed, cards: cards.length, ...(r.error ? { error: r.error } : {}) });
    this.write('requests.csv', `${COLUMNS.map((c) => cell(row[c])).join(',')}\n`, `${COLUMNS.join(',')}\n`);
    this.run = undefined;
  }
}
