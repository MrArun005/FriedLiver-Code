import { appendFile } from 'node:fs';

/**
 * Timing marks for the speed bench (scripts/perf-bench.mjs). Off unless FRIEDLIVER_PERF_LOG names a file: then each
 * mark is appended to it as one JSON line `{ "name", "t" (ms since the epoch), ...detail }`, in order. Nothing else is
 * written and nothing is read; with the variable unset a mark costs one branch.
 */
const file = process.env.FRIEDLIVER_PERF_LOG;
/** Whether marks are written: for detail that costs something to work out. */
export const perfOn = !!file;
let queue: string[] | undefined;

export function perfMark(name: string, detail?: Record<string, unknown>): void {
  if (!file) return;
  const line = `${JSON.stringify({ name, t: Math.round((performance.timeOrigin + performance.now()) * 10) / 10, ...detail })}\n`;
  if (queue) {
    queue.push(line);
    return;
  }
  queue = [line];
  const flush = (): void => {
    const lines = queue!.join('');
    queue = [];
    appendFile(file, lines, () => {
      if (queue!.length) flush();
      else queue = undefined;
    });
  };
  // Marks in the same tick go out in one write.
  queueMicrotask(flush);
}

/** Times `fn` between `<name>:start` and `<name>:end` marks (the end mark also on a throw). */
export async function perfSpan<T>(name: string, fn: () => Promise<T> | T): Promise<T> {
  if (!file) return fn();
  perfMark(`${name}:start`);
  try {
    return await fn();
  } finally {
    perfMark(`${name}:end`);
  }
}
