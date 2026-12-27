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
