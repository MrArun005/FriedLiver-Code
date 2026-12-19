// The part of vitest the real-desktop suites use, for running them inside the installed FriedLiver (run.mjs bundles a
// suite with `vitest` pointing here). Same order and defaults as vitest with this folder's config: suites and tests in
// order, beforeAll/afterAll around them, 30 s a test and 10 s a hook unless given, ctx.skip(), runIf/skipIf, and the
// matchers the suites call. A test that times out is failed and left behind, as vitest does; a hook that times out
// is failed but waited for a while longer, so the results it writes are not lost when the app exits.
import { isDeepStrictEqual, inspect } from 'node:util';

type Ctx = { skip(note?: string): never };
type Fn = (ctx: Ctx) => unknown;
interface Test {
  kind: 'test';
  name: string;
  fn: Fn;
  timeout: number;
  skip: boolean;
}
interface Hook {
  fn: () => unknown;
  timeout: number;
}
interface Suite {
  kind: 'suite';
  name: string;
  skip: boolean;
  items: (Test | Suite)[];
  before: Hook[];
  after: Hook[];
}

const TEST_MS = 30_000;
const HOOK_MS = 10_000;
/** How much longer a hook that timed out is waited for. */
const HOOK_GRACE_MS = 120_000;

const root: Suite = { kind: 'suite', name: '', skip: false, items: [], before: [], after: [] };
let current = root;

class Skipped extends Error {}

function suite(name: string, fn: () => void, skip: boolean): void {
  const s: Suite = { kind: 'suite', name, skip: skip || current.skip, items: [], before: [], after: [] };
  current.items.push(s);
  const parent = current;
  current = s;
  try {
    fn();
  } finally {
    current = parent;
  }
}
function test(name: string, fn: Fn, timeout: number | undefined, skip: boolean): void {
  current.items.push({ kind: 'test', name, fn, timeout: timeout ?? TEST_MS, skip });
}

type DescribeFn = (name: string, fn: () => void) => void;
type ItFn = (name: string, fn: Fn, timeout?: number) => void;

export const describe = Object.assign((name: string, fn: () => void) => suite(name, fn, false), {
  skip: ((name, fn) => suite(name, fn, true)) as DescribeFn,
  runIf: (on: unknown): DescribeFn => (name, fn) => suite(name, fn, !on),
  skipIf: (on: unknown): DescribeFn => (name, fn) => suite(name, fn, !!on),
});
export const it = Object.assign((name: string, fn: Fn, timeout?: number) => test(name, fn, timeout, false), {
  skip: ((name, fn, timeout) => test(name, fn, timeout, true)) as ItFn,
  runIf: (on: unknown): ItFn => (name, fn, timeout) => test(name, fn, timeout, !on),
  skipIf: (on: unknown): ItFn => (name, fn, timeout) => test(name, fn, timeout, !!on),
});
export const test_ = it;
export { test_ as test };
export const beforeAll = (fn: () => unknown, timeout?: number) => void current.before.push({ fn, timeout: timeout ?? HOOK_MS });
export const afterAll = (fn: () => unknown, timeout?: number) => void current.after.push({ fn, timeout: timeout ?? HOOK_MS });

// ---- expect ----

const show = (v: unknown) => inspect(v, { depth: 6, breakLength: 160, maxStringLength: 2000 });

/** vitest's toEqual: deep, with object keys whose value is undefined left out. */
function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => equal(x, b[i]));
  if (a instanceof Date || b instanceof Date || a instanceof RegExp || b instanceof RegExp) return isDeepStrictEqual(a, b);
  const keys = (o: object) => Object.keys(o).filter((k) => (o as Record<string, unknown>)[k] !== undefined);
  const ka = keys(a);
  const kb = keys(b);
  return ka.length === kb.length && ka.every((k) => kb.includes(k) && equal((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

type Check = [ok: boolean, says: string];
const checks = {
  toBe: (v: unknown, e: unknown): Check => [Object.is(v, e), `to be ${show(e)}`],
  toEqual: (v: unknown, e: unknown): Check => [equal(v, e), `to equal ${show(e)}`],
  toStrictEqual: (v: unknown, e: unknown): Check => [isDeepStrictEqual(v, e), `to strictly equal ${show(e)}`],
  toBeDefined: (v: unknown): Check => [v !== undefined, 'to be defined'],
  toBeUndefined: (v: unknown): Check => [v === undefined, 'to be undefined'],
  toBeNull: (v: unknown): Check => [v === null, 'to be null'],
  toBeTruthy: (v: unknown): Check => [!!v, 'to be truthy'],
  toBeFalsy: (v: unknown): Check => [!v, 'to be falsy'],
  toMatch: (v: unknown, e: RegExp | string): Check => [typeof v === 'string' && (typeof e === 'string' ? v.includes(e) : e.test(v)), `to match ${String(e)}`],
  toContain: (v: unknown, e: unknown): Check => [typeof v === 'string' ? v.includes(String(e)) : Array.isArray(v) ? v.includes(e) : false, `to contain ${show(e)}`],
  toHaveLength: (v: unknown, n: number): Check => [(v as { length?: unknown })?.length === n, `to have length ${n} (it has ${show((v as { length?: unknown })?.length)})`],
  toBeGreaterThan: (v: unknown, n: number): Check => [typeof v === 'number' && v > n, `to be greater than ${n}`],
  toBeGreaterThanOrEqual: (v: unknown, n: number): Check => [typeof v === 'number' && v >= n, `to be greater than or equal to ${n}`],
  toBeLessThan: (v: unknown, n: number): Check => [typeof v === 'number' && v < n, `to be less than ${n}`],
  toBeLessThanOrEqual: (v: unknown, n: number): Check => [typeof v === 'number' && v <= n, `to be less than or equal to ${n}`],
};
type Name = keyof typeof checks;
type Matchers<R> = { [K in Name]: (...args: Parameters<(typeof checks)[K]> extends [unknown, ...infer P] ? P : never) => R };

function fail(message: string | undefined, actual: unknown, not: boolean, says: string): never {
  throw new Error(`${message ? `${message}: ` : ''}expected ${show(actual)} ${not ? 'not ' : ''}${says}`);
}

function matchers(actual: unknown, message: string | undefined, not: boolean): Matchers<void> {
  const out = {} as Record<Name, (...args: unknown[]) => void>;
  for (const name of Object.keys(checks) as Name[]) {
    out[name] = (...args: unknown[]) => {
      const [ok, says] = (checks[name] as (v: unknown, ...a: unknown[]) => Check)(actual, ...args);
      if (ok === not) fail(message, actual, not, says);
    };
  }
  return out as unknown as Matchers<void>;
}

/** expect.poll: the value is read again until the matcher passes or the time is up (vitest: 1 s, every 50 ms). */
function poll(get: () => unknown, opts: { timeout?: number; interval?: number; message?: string } = {}): Matchers<Promise<void>> {
  const out = {} as Record<Name, (...args: unknown[]) => Promise<void>>;
  for (const name of Object.keys(checks) as Name[]) {
    out[name] = async (...args: unknown[]) => {
      const end = Date.now() + (opts.timeout ?? 1000);
      for (;;) {
        const v = await get();
        const [ok, says] = (checks[name] as (v: unknown, ...a: unknown[]) => Check)(v, ...args);
        if (ok) return;
        if (Date.now() > end) fail(opts.message, v, false, says);
        await new Promise((r) => setTimeout(r, opts.interval ?? 50));
      }
    };
  }
  return out as unknown as Matchers<Promise<void>>;
}

export const expect = Object.assign((actual: unknown, message?: string) => Object.assign(matchers(actual, message, false), { not: matchers(actual, message, true) }), { poll });

// ---- Running ----

export interface Outcome {
  name: string;
  state: 'passed' | 'failed' | 'skipped';
  seconds: number;
  error?: string;
}

function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`${what} timed out in ${ms} ms`)), ms)));
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

async function hook(h: Hook, what: string, errors: string[]): Promise<void> {
  const p = Promise.resolve().then(h.fn);
  try {
    await within(p, h.timeout, what);
  } catch (err) {
    errors.push(`${what}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    console.log(`× ${what}: ${err instanceof Error ? err.message : String(err)}`);
    // Left running by a timeout: given a while longer, so what it writes (results, the video) is there.
    await within(p, HOOK_GRACE_MS, `${what} (after its timeout)`).catch(() => undefined);
  }
}

const tests = (s: Suite): Test[] => s.items.flatMap((i) => (i.kind === 'test' ? [i] : tests(i)));

async function runSuite(s: Suite, path: string[], out: Outcome[], errors: string[]): Promise<void> {
  const where = [...path, s.name].filter(Boolean);
  if (s.skip || tests(s).every((t) => t.skip)) {
    for (const t of tests(s)) out.push({ name: [...where, t.name].join(' > '), state: 'skipped', seconds: 0 });
    return;
  }
  const before = errors.length;
  for (const h of s.before) await hook(h, `beforeAll in "${where.join(' > ') || 'the file'}"`, errors);
  const broken = errors.length > before;
  for (const item of s.items) {
    if (item.kind === 'suite') {
      if (broken) for (const t of tests(item)) out.push({ name: [...where, item.name, t.name].join(' > '), state: 'skipped', seconds: 0 });
      else await runSuite(item, where, out, errors);
      continue;
    }
    const name = [...where, item.name].join(' > ');
    if (item.skip || broken) {
      out.push({ name, state: 'skipped', seconds: 0, ...(broken ? { error: 'beforeAll failed' } : {}) });
      console.log(`↓ ${name}${broken ? ' (beforeAll failed)' : ''}`);
      continue;
    }
    const t = performance.now();
    const ctx: Ctx = {
      skip: (note?: string) => {
        throw new Skipped(note ?? 'skipped');
      },
    };
    try {
      await within(Promise.resolve().then(() => item.fn(ctx)), item.timeout, `"${item.name}"`);
      const seconds = (performance.now() - t) / 1000;
      out.push({ name, state: 'passed', seconds });
      console.log(`✓ ${name} (${seconds.toFixed(1)} s)`);
    } catch (err) {
      const seconds = (performance.now() - t) / 1000;
      if (err instanceof Skipped) {
        out.push({ name, state: 'skipped', seconds, error: err.message });
        console.log(`↓ ${name} (${err.message})`);
      } else {
        const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
        out.push({ name, state: 'failed', seconds, error: message.slice(0, 4000) });
        console.log(`× ${name} (${seconds.toFixed(1)} s)\n${message}`);
      }
    }
  }
  for (const h of s.after) await hook(h, `afterAll in "${where.join(' > ') || 'the file'}"`, errors);
}

/** Runs what the bundled suite registered; an error in a hook fails the file, as in vitest. */
export async function runAll(): Promise<{ tests: Outcome[]; errors: string[] }> {
  const out: Outcome[] = [];
  const errors: string[] = [];
  await runSuite(root, [], out, errors);
  const n = (s: Outcome['state']) => out.filter((o) => o.state === s).length;
  console.log(`\nTests: ${n('passed')} passed, ${n('failed')} failed, ${n('skipped')} skipped${errors.length ? `; ${errors.length} hook error(s)` : ''}`);
  return { tests: out, errors };
}

(globalThis as { __FRIEDLIVER_VITEST__?: { runAll: typeof runAll } }).__FRIEDLIVER_VITEST__ = { runAll };
