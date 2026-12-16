// The usage meter and budget pause for an app-control or voice session (docs/SYSTEM-CONTROL.md, "Usage and budget";
// Skydive parity). What a chat's app control has used since its session began: the agent's own reported tokens and
// cost where it reports them, else (and always) the steps it took and the minutes it ran. Against the person's limit
// (friedliver.system.budget): brief notices at the lower thresholds, and at a pause threshold the next step waits on
// "Continue?" — always between steps, never in the middle of one; the task and the person's draft are kept either way.
// Pure, so the bridge, the status bar and the tests agree.

/** friedliver.system.budget: limits (0 = none) and the percentages of the nearest limit that pause or only tell. */
export interface Budget {
  /** Tokens the agent reports (input and output) in a session. */
  tokens: number;
  /** Cost the agent reports, in its currency (US dollars for the agents FriedLiver knows). */
  cost: number;
  /** App-control steps (system_ui_* calls). */
  steps: number;
  /** Minutes from the session's first step. */
  minutes: number;
  /** Percentages at which the next step waits on "Continue?", ascending. */
  pauseAt: number[];
  /** Percentages at which a brief notice says how much is used, ascending. */
  noticeAt: number[];
}

export const DEFAULT_PAUSE_AT = [50, 100];
export const DEFAULT_NOTICE_AT = [25, 75, 90];
export const NO_BUDGET: Budget = { tokens: 0, cost: 0, steps: 0, minutes: 0, pauseAt: DEFAULT_PAUSE_AT, noticeAt: DEFAULT_NOTICE_AT };
/** A session ends after this long without an app-control step; the next step starts a new one (and a new meter). */
export const SESSION_GAP_MS = 10 * 60_000;

const limit = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(v, max) : 0);
const percents = (v: unknown, fallback: number[]): number[] => {
  if (!Array.isArray(v)) return fallback;
  const out = [...new Set(v.filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 1000).map((n) => Math.round(n)))].sort((a, b) => a - b);
  return out.length ? out.slice(0, 10) : fallback;
};

/** The setting as the person wrote it; anything malformed is no limit (or the default thresholds). */
export function parseBudget(v: unknown): Budget {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return NO_BUDGET;
  const o = v as Record<string, unknown>;
  return {
    tokens: limit(o.tokens, 1e12),
    cost: limit(o.cost, 1e6),
    steps: limit(o.steps, 1e6),
    minutes: limit(o.minutes, 1e5),
    pauseAt: percents(o.pauseAt, DEFAULT_PAUSE_AT),
    noticeAt: percents(o.noticeAt, DEFAULT_NOTICE_AT),
  };
}

export const hasBudget = (b: Budget): boolean => b.tokens > 0 || b.cost > 0 || b.steps > 0 || b.minutes > 0;

/** What the agent reported for the chat, from its usage reports: tokens (input and output) and cost, when it gives them. */
export interface Reported {
  tokens?: number;
  cost?: number;
  currency?: string;
}

/** What a session used. `tokens` and `cost` only where the agent reported them. */
export interface Used extends Reported {
  steps: number;
  ms: number;
}

/** The share of the nearest limit used (0 to …), and which limit it is; undefined without a limit. */
export function share(used: Used, b: Budget): { percent: number; by: 'tokens' | 'cost' | 'steps' | 'minutes' } | undefined {
  const parts: { percent: number; by: 'tokens' | 'cost' | 'steps' | 'minutes' }[] = [];
  if (b.tokens > 0 && used.tokens !== undefined) parts.push({ percent: (100 * used.tokens) / b.tokens, by: 'tokens' });
  if (b.cost > 0 && used.cost !== undefined) parts.push({ percent: (100 * used.cost) / b.cost, by: 'cost' });
  if (b.steps > 0) parts.push({ percent: (100 * used.steps) / b.steps, by: 'steps' });
  if (b.minutes > 0) parts.push({ percent: (100 * used.ms) / (b.minutes * 60_000), by: 'minutes' });
  if (!parts.length) return undefined;
  return parts.reduce((a, c) => (c.percent > a.percent ? c : a));
}

const compact = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));
const money = (n: number, currency = 'USD'): string => (currency === 'USD' ? `$${n.toFixed(2)}` : `${n.toFixed(2)} ${currency}`);

/** "12k tokens · $0.42 · 14 steps · 3 min (45% of your limit)": what is known, then the share when there is a limit. */
export function meterLine(used: Used, b: Budget): string {
  const parts: string[] = [];
  if (used.tokens !== undefined) parts.push(`${compact(used.tokens)} tokens`);
  if (used.cost !== undefined) parts.push(money(used.cost, used.currency));
  parts.push(`${used.steps} step${used.steps === 1 ? '' : 's'}`);
  parts.push(`${Math.max(0, Math.floor(used.ms / 60_000))} min`);
  const s = share(used, b);
  return s ? `${parts.join(' · ')} (${Math.floor(s.percent)}% of your limit)` : parts.join(' · ');
}

/** What to do before the next step: tell the person briefly, wait on "Continue?", or nothing. */
export interface Decision {
  line: string;
  percent?: number;
  notice?: string;
  /** The highest pause threshold reached and not yet continued past; with the card's words. */
  pause?: { at: number; text: string };
}

interface Session {
  start: number;
  last: number;
  steps: number;
  /** What the agent had reported when the session began (its counts are for the whole chat). */
  base: Reported;
  noticed: number;
  continued: number;
}

/** One meter per chat (or external session). */
export class UsageMeter {
  private readonly sessions = new Map<string, Session>();

  /** What the chat's session used so far, given what the agent reports for the whole chat now. */
  used(chatId: string, reported: Reported, now: number): Used | undefined {
    const s = this.sessions.get(chatId);
    if (!s) return undefined;
    return {
      steps: s.steps,
      ms: Math.max(0, now - s.start),
      ...(reported.tokens !== undefined ? { tokens: Math.max(0, reported.tokens - (s.base.tokens ?? 0)) } : {}),
      ...(reported.cost !== undefined ? { cost: Math.max(0, reported.cost - (s.base.cost ?? 0)), ...(reported.currency ? { currency: reported.currency } : {}) } : {}),
    };
  }

  /**
   * Before a step: starts the session at its first step (or after SESSION_GAP_MS without one), and decides whether to
   * tell the person or wait on them. The step is not counted yet: `step` counts it once it goes ahead.
   */
  before(chatId: string, reported: Reported, b: Budget, now: number): Decision {
    let s = this.sessions.get(chatId);
    if (!s || now - s.last > SESSION_GAP_MS) {
      s = { start: now, last: now, steps: 0, base: { ...reported }, noticed: 0, continued: 0 };
      this.sessions.set(chatId, s);
    }
    const used = this.used(chatId, reported, now)!;
    const line = meterLine(used, b);
    const sh = share(used, b);
    if (!sh) return { line };
    const percent = sh.percent;
    const pauseAt = [...b.pauseAt].reverse().find((t) => percent >= t && t > s.continued);
    if (pauseAt !== undefined) {
      const what = sh.by === 'tokens' ? `${compact(used.tokens ?? 0)} of ${compact(b.tokens)} tokens` : sh.by === 'cost' ? `${money(used.cost ?? 0, used.currency)} of ${money(b.cost, used.currency)}` : sh.by === 'steps' ? `${used.steps} of ${b.steps} steps` : `${Math.floor(used.ms / 60_000)} of ${b.minutes} minutes`;
      return { line, percent, pause: { at: pauseAt, text: `This app-control session has used ${Math.floor(percent)}% of your limit (${what}). Continue? The task and your draft are kept either way.` } };
    }
    const noticeAt = [...b.noticeAt].reverse().find((t) => percent >= t && t > s.noticed && t > s.continued);
    if (noticeAt !== undefined) {
      s.noticed = noticeAt;
      return { line, percent, notice: `App control has used ${Math.floor(percent)}% of your limit: ${line.replace(/ \(\d+% of your limit\)$/, '')}.` };
    }
    return { line, percent };
  }

  /** The person chose Continue at `at`: no pause again until a higher threshold. Notices below it are done too. */
  continued(chatId: string, at: number): void {
    const s = this.sessions.get(chatId);
    if (!s) return;
    s.continued = Math.max(s.continued, at);
    s.noticed = Math.max(s.noticed, at);
  }

  /** A step went ahead. */
  step(chatId: string, now: number): void {
    const s = this.sessions.get(chatId);
    if (!s) return;
    s.steps++;
    s.last = now;
  }

  forget(chatId: string): void {
    this.sessions.delete(chatId);
  }
}

/** The tokens (input and output) and cost an agent reported for a chat: its finished turns' log and its live cost. */
export function reportedFor(chat: { usageLog?: { input: number; output: number }[]; session?: { usage?: { used: number; cost?: { amount: number; currency: string } } } } | undefined): Reported {
  if (!chat) return {};
  const log = chat.usageLog ?? [];
  const cost = chat.session?.usage?.cost;
  return {
    ...(log.length ? { tokens: log.reduce((n, t) => n + (t.input || 0) + (t.output || 0), 0) } : {}),
    ...(cost && Number.isFinite(cost.amount) ? { cost: cost.amount, currency: cost.currency } : {}),
  };
}
