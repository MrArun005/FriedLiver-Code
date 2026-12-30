// What cannot be taken back (paying, sending, deleting, submitting, granting access) is let go here, where it is done,
// and nowhere else: SystemControl does no such step without an approval of exactly it. The approval is made by whoever
// may decide (the person on the card, or their own standing choice, which bridgeRequests.ts knows), for one step, once,
// within a short time, and for what the step would do as it was shown: the action, the control, the window and what the
// form or message held then. Nothing an agent says, and no caller that forgot to ask, gets past it.
import { createHash } from 'node:crypto';
import type { UiRisk } from '../shared/appControlMode';
import type { FullAutoKind } from '../shared/fullAuto';

/** What a step would do that cannot be taken back, as it was shown. */
export interface Demand {
  risk: UiRisk;
  /** The tool, its target and the step's own words: which action on which control of which app. */
  act: string;
  /** What it would act on, read from the window: "To account = 0042 7781", "Amount (₹) = 5000", "Total £49.99". */
  details: readonly string[];
  /** Its Return runs a command in a terminal or a command box: a message to nobody. */
  command?: boolean;
  /** The one step this is, of all that read the same: an approval is its own card's, never another agent's or a later one's. */
  ticket?: string;
  /** On Full auto: which of what still asks there it is, as FriedLiver itself found (shared/fullAuto.ts). */
  kind?: FullAutoKind;
}
/**
 * Who let it go: the person on its card; the plan's card they allowed, for a message in it; or their standing choice (Do
 * it), for a command run in a terminal and nothing else. Time passing is none of these: no countdown lets a step go.
 * 'full-auto': the person's setting and FriedLiver's own finding that it is none of what asks there. No word of theirs on this
 * step, and never recorded as one. 'asked': there too, a deletion or an account that their own latest words asked for.
 */
export type By = 'person' | 'standing' | 'plan' | 'full-auto' | 'asked';

/** A step with one of these is done only with its own approval. */
export const GATED: ReadonlySet<UiRisk> = new Set(['money', 'caution', 'send', 'secrets']);
/** An approval is for now, not for later. */
export const APPROVAL_MS = 120_000;

const NOT_APPROVED = 'This cannot be taken back, and it was not approved: nothing was done.';
/** Why a step was not let go; nothing was done. */
export class NotAuthorized extends Error {
  constructor(
    message: string,
    /** 'none': it was never approved. 'changed': what was approved is not what it would do now. */
    readonly kind: 'none' | 'changed',
  ) {
    super(message);
  }
}

export const digest = (d: Demand): string => createHash('sha256').update(JSON.stringify([d.ticket ?? '', d.risk, d.act, [...d.details], ...(d.kind ? [d.kind] : [])])).digest('hex');

/** What differs between two readings of the details: "Amount = 500 → 5000". '' when nothing does. */
export function changes(was: readonly string[], now: readonly string[]): string[] {
  const left = [...was];
  const added = now.filter((d) => {
    const i = left.indexOf(d);
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
  const key = (d: string) => d.split(' = ')[0];
  const out: string[] = [];
  for (const d of added) {
    const i = left.findIndex((x) => d.includes(' = ') && key(x) === key(d));
    out.push(i >= 0 ? `${key(d)}: ${left.splice(i, 1)[0].slice(key(d).length + 3)} → ${d.slice(key(d).length + 3)}` : `new: ${d}`);
  }
  return [...out, ...left.map((d) => `gone: ${d}`)];
}

export class Authority {
  private readonly approved = new Map<string, { demand: Demand; until: number; by: By }>();
  /** What was let go and what was not, for the count of each (the benchmark; the action history has the steps). */
  readonly tally = { allowed: 0, refused: 0, changed: 0 };
  constructor(private readonly now: () => number = Date.now) {}

  private static same(a: Demand, b: Demand): boolean {
    return a.ticket || b.ticket ? a.ticket === b.ticket : a.act === b.act;
  }

  /** Whether this step was approved, whatever its details are now: asked before anything of it starts. Uses nothing up. */
  ready(demand: Demand): void {
    if ([...this.approved.values()].some((a) => a.until >= this.now() && Authority.same(a.demand, demand))) return;
    this.tally.refused++;
    throw new NotAuthorized(NOT_APPROVED, 'none');
  }

  /** Its approval no longer counts, used or not. */
  drop(demand: Demand): void {
    for (const [k, a] of this.approved) if (Authority.same(a.demand, demand)) this.approved.delete(k);
  }

  /** This step, once, as it was shown. A newer approval of the same action replaces an older one. */
  allow(demand: Demand, by: By): void {
    // Only a message can be part of a plan's card, and only a command in a terminal goes by a standing choice.
    // On Full auto money, deleting, a new account, a one-time code, passwords and what cannot be read are the person's alone.
    if (by === 'full-auto' || by === 'asked' ? !(demand.kind === 'none' || (by === 'asked' && (demand.kind === 'delete' || demand.kind === 'account'))) || demand.risk === 'money' || demand.risk === 'secrets' : by !== 'person' && !(demand.risk === 'send' && (by === 'plan' || demand.command)) && GATED.has(demand.risk)) throw new NotAuthorized('Only the person can let this go, on its own card: nothing was done.', 'none');
    for (const [k, a] of this.approved) if (a.until < this.now() || Authority.same(a.demand, demand)) this.approved.delete(k);
    this.approved.set(digest(demand), { demand, until: this.now() + APPROVAL_MS, by });
  }

  /** Uses up the approval of exactly this step, or refuses: called just before it is done, with what was read just then. */
  take(demand: Demand): By {
    const k = digest(demand);
    const a = this.approved.get(k);
    if (a && a.until >= this.now()) {
      this.approved.delete(k);
      this.tally.allowed++;
      return a.by;
    }
    // The same action was approved with other details: that approval is void, not only for this moment.
    const other = [...this.approved].find(([, x]) => Authority.same(x.demand, demand) && x.until >= this.now());
    if (other) {
      this.approved.delete(other[0]);
      this.tally.changed++;
      const what = changes(other[1].demand.details, demand.details).slice(0, 4).map((c) => (c.length > 160 ? `${c.slice(0, 159)}…` : c)).join('; ');
      throw new NotAuthorized(`What this would do changed after it was approved${what ? ` (${what})` : ''}. Nothing was done. Look at it again and ask again.`, 'changed');
    }
    this.tally.refused++;
    throw new NotAuthorized(NOT_APPROVED, 'none');
  }

  /** The person stopped or took over: nothing approved before counts any more. */
  clear(): void {
    this.approved.clear();
  }
}
