import type { BridgeCall } from '../bridge/protocol';
import type { Invoke } from './mayaSession';

type Stage = 'accepted' | 'dequeued' | 'creating' | 'ready' | 'prompt' | 'finished' | 'shortcut' | 'stopped'
  | 'tool' | 'prepared' | 'approval' | 'answered' | 'recheck' | 'execute' | 'returned';
export type MayaTiming = (event: { request: number; stage: Stage; elapsedMs: number; step?: number; tool?: BridgeCall['tool'] }) => void;
type Mark = (stage: Stage) => void;
let sequence = 0;
const marks = new WeakMap<BridgeCall, Mark>();
export const markTool = (call: BridgeCall, stage: Stage): void => marks.get(call)?.(stage);

// Emit only stage names, protocol tool names and relative times. No arguments, app names or content.
export function traceRequest(emit: MayaTiming) {
  const request = ++sequence;
  const start = performance.now();
  let next = 0;
  function mark(stage: Stage, step?: number, tool?: BridgeCall['tool']) {
    emit({ request, stage, elapsedMs: performance.now() - start, step, tool });
  }
  mark('accepted');
  function wrap(invoke: Invoke): Invoke {
    return async (call, signal) => {
      const step = ++next;
      const tick: Mark = stage => mark(stage, step, call.tool);
      marks.set(call, tick);
      tick('tool');
      try { return await invoke(call, signal); }
      finally { marks.delete(call); tick('returned'); }
    };
  }
  return { mark, wrap };
}

/**
 * One line for the log when a request ends: how long it took and where that went. "until ready": taken in, its chat made and
 * its agent up. "thinking": the rest, the model's own time between steps. Names of tools and times only.
 */
export function timingLine(log: (line: string) => void): MayaTiming {
  interface Open { shortcut?: true; ready?: number; waits: number; asked?: number; steps: Map<number, number>; tools: Map<string, { n: number; ms: number }> }
  const open = new Map<number, Open>();
  return ({ request, stage, elapsedMs, step, tool }) => {
    let r = open.get(request);
    if (!r) open.set(request, (r = { waits: 0, steps: new Map(), tools: new Map() }));
    if (stage === 'shortcut') r.shortcut = true;
    else if (stage === 'prompt') r.ready ??= elapsedMs;
    else if (stage === 'tool') r.steps.set(step!, elapsedMs);
    else if (stage === 'approval') r.asked = elapsedMs;
    else if (stage === 'answered' && r.asked !== undefined) {
      r.waits += elapsedMs - r.asked;
      r.asked = undefined;
    } else if (stage === 'returned') {
      const t = r.tools.get(tool!) ?? { n: 0, ms: 0 };
      r.tools.set(tool!, { n: t.n + 1, ms: t.ms + elapsedMs - (r.steps.get(step!) ?? elapsedMs) });
    } else if (stage === 'finished' || stage === 'stopped') {
      open.delete(request);
      const ms = (n: number) => `${Math.round(n)} ms`;
      const tools = [...r.tools].sort((a, b) => b[1].ms - a[1].ms);
      const inTools = tools.reduce((all, [, t]) => all + t.ms, 0);
      const ready = r.ready ?? 0;
      const byHand = r.shortcut && r.ready === undefined;
      log([
        `Maya request ${request} ${stage === 'stopped' ? 'stopped' : byHand ? 'done without a model' : 'ended'} after ${ms(elapsedMs)}`,
        `until ready ${ms(ready)}`,
        ...(byHand ? [] : [`thinking ${ms(Math.max(0, elapsedMs - ready - inTools))}`]),
        `tools ${ms(inTools - r.waits)}${tools.length ? ` (${tools.slice(0, 8).map(([name, t]) => `${name} ×${t.n} ${ms(t.ms)}`).join(', ')})` : ''}`,
        ...(r.waits ? [`waiting for your answer ${ms(r.waits)}`] : []),
      ].join(' · '));
    }
  };
}
