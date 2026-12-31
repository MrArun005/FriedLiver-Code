// The latest steps agents did in apps, as they ended: what a spoken "stop" tells the person was already done
// (shared/stopped.ts). In memory only, the last few minutes' worth; names and targets, never what was typed.
import type { EndedStep } from '../shared/stopped';
import { CUT_OFF_WORDS, type SystemRecord } from './bridgeRequests';

/** Looking changes nothing: not told. */
export const LOOKS = /^system_(?:apps|ui_read|screenshot\w*|notify)$/;
const KEPT = 200;

/** How a step ended, or undefined when nothing was done by it (refused, or it only looked). */
export function endedStep(e: Pick<SystemRecord, 'at' | 'chatId' | 'call' | 'summary' | 'ok' | 'error' | 'result' | 'final'>): EndedStep | undefined {
  if (LOOKS.test(e.call.tool)) return undefined;
  const base = { at: e.at, chatId: e.chatId, what: e.summary.replace(/\s+/g, ' ').replace(/[.\s]+$/, ''), final: !!e.final };
  if (e.ok) {
    const said = (e.result ?? '').replace(/^Resumed by itself[^:]*: this step was checked again against the window as it is now\. /, '');
    if (/^Not done\b/.test(said)) return undefined;
    // A plan that stopped part way did the steps before that one: never told as the whole ("…, ending with Send").
    const stopped = e.call.tool === 'system_ui_plan' ? /^Stopped at step (\d+) of (\d+)[^:]*: (after “)?/.exec(said) : null;
    if (stopped) {
      // "after “Click Send”, …": that step was sent and did not come out as it should; else it had not begun.
      const done = Number(stopped[1]) - 1;
      if (!done && !stopped[3]) return undefined;
      const app = 'app' in e.call && e.call.app ? ` in ${e.call.app}` : '';
      if (stopped[3]) return { ...base, what: `step ${done + 1} of ${stopped[2]}${app}`, ended: 'unsure' };
      return { ...base, what: `the first ${done === 1 ? 'step' : `${done} steps`} of ${stopped[2]}${app}, not the rest`, final: false, ended: 'done' };
    }
    return { ...base, ended: /^Not confirmed\b/.test(said) ? 'unsure' : 'done' };
  }
  const why = e.error ?? '';
  // Stopped before it began, or refused: said so by the step itself.
  if (/Nothing was done/.test(why) && !/cut off part way/.test(why)) return undefined;
  return /cut off part way|may have been done or not/.test(why) || why.includes(CUT_OFF_WORDS) ? { ...base, ended: 'cut' } : undefined;
}

export class StepLog {
  private steps: EndedStep[] = [];

  constructor(private readonly onStep: (s: EndedStep) => void = () => {}) {}

  add(e: Parameters<typeof endedStep>[0]): void {
    const s = endedStep(e);
    if (!s) return;
    this.steps = [...this.steps, s].slice(-KEPT);
    this.onStep(s);
  }

  /** The steps of these chats that ended since `since`, oldest first. */
  since(chatIds: ReadonlySet<string>, since: number): EndedStep[] {
    return this.steps.filter((s) => chatIds.has(s.chatId) && s.at >= since);
  }
}
