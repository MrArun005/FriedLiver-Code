// The coverage suite's rows (appControlCoverage.test.ts), the pure part: what a task is reported as. A task that only
// looked at an approval card (what would be asked) did nothing on the desktop, so it is never reported as "works".

/**
 * works: done on the desktop and its effect checked; card only: the card's words and risk checked, nothing done;
 * skipped: not tried on this desktop, and the row says why (Linux CI has no file manager, say);
 * blocked: the machine cannot show what the task needs, seen by the harness itself and not by FriedLiver (CI's Mac image
 * runs no Notification Center). It says nothing of FriedLiver: never passed, and still to be tested on a machine that can.
 */
export type CoverageResult = 'works' | 'card only' | 'fails' | 'skipped' | 'blocked';

/** Thrown by a task that this machine cannot do, with what the harness itself saw. */
export class Blocked extends Error {}

/** The tools that only look: a task whose only steps are these and cards did nothing on the desktop. */
const LOOKS = new Set(['system_ui_read', 'system_screen', 'system_apps', 'system_screenshot_window']);
export const looksOnly = (tool: string): boolean => LOOKS.has(tool);

/** A call as a key that does not depend on the order its fields were written in. */
export function callKey(call: object): string {
  const v = call as Record<string, unknown>;
  return JSON.stringify(Object.keys(v).sort().map((k) => [k, v[k]]));
}

/** The cards a task showed whose call it never did (what was asked only), each once, in the order shown. */
export function askedOnly(cards: readonly { key: string; text: string }[], done: ReadonlySet<string>): string[] {
  return [...new Set(cards.filter((c) => !done.has(c.key)).map((c) => c.text))];
}

/**
 * What a task is reported as: skipped when it was not tried (it says why); fails when it threw; card only when it says
 * so (what it checks must not be done on a runner: locking it, shutting it down) or when it showed a card and did
 * nothing but look; else works.
 */
export function rowResult(o: { failed: boolean; blocked?: boolean; skipped?: string; cardOnly?: string; cards: number; acts: number }): CoverageResult {
  if (o.skipped) return 'skipped';
  if (o.blocked) return 'blocked';
  if (o.failed) return 'fails';
  if (o.cardOnly || (o.cards > 0 && o.acts === 0)) return 'card only';
  return 'works';
}

/** The log's headline: "12 of 40 work, 3 card only (asked, not done), 25 fail", and ", 4 skipped" when any were. */
export function coverageSummary(rows: readonly { result: CoverageResult }[]): string {
  const n = (r: CoverageResult) => rows.filter((x) => x.result === r).length;
  return `${n('works')} of ${rows.length} work, ${n('card only')} card only (asked, not done), ${n('fails')} fail${n('blocked') ? `, ${n('blocked')} blocked by this machine (not passed)` : ''}${n('skipped') ? `, ${n('skipped')} skipped` : ''}`;
}

/**
 * What ci.yml's coverage_only asks for: "" or "1" every task, else a regex of "group task"; ending in " x5" (at most
 * x20), each of them that many times, one after the other, for what goes wrong only now and then.
 */
export function pickOf(only: string): { pick?: RegExp; times: number } {
  const m = /^(.*?)(?:\s+x(\d+))?$/.exec(only.trim());
  const what = m?.[1] ?? '';
  return { ...(what && what !== '1' ? { pick: new RegExp(what, 'i') } : {}), times: Math.min(20, Math.max(1, Number(m?.[2] ?? 1))) };
}

/** A point inside a box, give or take `slack` (rounding between pixels and points). */
export function pointIn(p: { x: number; y: number }, b: { x: number; y: number; w: number; h: number }, slack = 0): boolean {
  return p.x >= b.x - slack && p.x <= b.x + b.w + slack && p.y >= b.y - slack && p.y <= b.y + b.h + slack;
}
