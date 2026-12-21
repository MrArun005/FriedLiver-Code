// The vitest stand-in that runs the real-desktop suites inside the installed app (test/release/vitest.ts, bundled by
// test/release/run.mjs): it must have every matcher those suites call, and .rejects/.resolves/toThrow must judge as
// vitest does. Without .rejects, `await expect(p).rejects.toThrow(...)` threw a TypeError in release-check.yml and
// left p's rejection unhandled.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { expect as shim } from './release/vitest';

const SUITES = ['appControlTasks.test.ts', 'appControlCoverage.test.ts', 'scenario.test.ts', 'scenarioKit.ts'];

describe('the release harness\'s expect', () => {
  it('has every matcher, .not, .rejects and .resolves the real-desktop suites use', () => {
    const real = expect(0) as unknown as Record<string, unknown>;
    const used = new Set<string>();
    for (const f of SUITES) {
      const text = readFileSync(path.join(__dirname, f), 'utf8');
      // A name after a dot that vitest's own expect has is a matcher (toFixed, toLowerCase are not).
      for (const m of text.matchAll(/\.(to[A-Z]\w*)\(/g)) if (m[1] in real) used.add(m[1]);
      for (const m of text.matchAll(/\)\.(rejects|resolves|not)\./g)) used.add(m[1]);
    }
    expect(used).toContain('toThrow');
    expect(used).toContain('rejects');
    const got = shim(Promise.resolve()) as unknown as Record<string, unknown>;
    for (const name of used) expect(got[name], name).toBeDefined();
  });

  it('.rejects.toThrow passes on a matching rejection and fails on another, a resolve or a non-promise', async () => {
    await shim(Promise.reject(new Error('Paused: the person took over'))).rejects.toThrow(/took over/);
    await shim(Promise.reject(new Error('Nothing was done'))).rejects.toThrow('Nothing was done');
    await shim(Promise.reject(new TypeError('x'))).rejects.toThrow(TypeError);
    await shim(Promise.reject(new Error('x'))).rejects.toThrow();
    await shim(Promise.reject(new Error('other'))).rejects.not.toThrow(/took over/);
    await expect(shim(Promise.reject(new Error('other'))).rejects.toThrow(/took over/)).rejects.toThrow(/to throw an error matching \/took over\/ \(it threw 'other'\)/);
    await expect(shim(Promise.resolve(7)).rejects.toThrow(/took over/)).rejects.toThrow('promise resolved 7 instead of rejecting');
    await expect(shim(42).rejects.toThrow()).rejects.toThrow('expected a promise for .rejects');
  });

  it('leaves no rejection unhandled once .rejects is asked for', async () => {
    const unhandled: unknown[] = [];
    const on = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', on);
    try {
      const p = new Promise((_, reject) => setTimeout(() => reject(new Error('took over')), 10));
      const check = shim(p).rejects.toThrow(/took over/);
      await new Promise((r) => setTimeout(r, 50));
      await check;
      // A .rejects that is never awaited (a test that failed before it) still handles the rejection.
      void shim(Promise.reject(new Error('late'))).rejects;
      await new Promise((r) => setTimeout(r, 50));
    } finally {
      process.off('unhandledRejection', on);
    }
    expect(unhandled).toEqual([]);
  });

  it('.rejects and .resolves run the other matchers on the settled value', async () => {
    await shim(Promise.resolve(3)).resolves.toBe(3);
    await shim(Promise.resolve('a b')).resolves.not.toMatch(/c/);
    await shim(Promise.reject('no')).rejects.toBe('no');
    await expect(shim(Promise.reject(new Error('x'))).resolves.toBe(1)).rejects.toThrow('instead of resolving');
    await expect(shim(Promise.resolve(2)).resolves.toBe(3)).rejects.toThrow('expected 2 to be 3');
  });

  it('toThrow on a function calls it, as vitest does', () => {
    shim(() => {
      throw new Error('boom');
    }).toThrow(/boom/);
    shim(() => 1).not.toThrow();
    expect(() => shim(() => 1).toThrow()).toThrow('to throw');
    expect(() =>
      shim(() => {
        throw new Error('boom');
      }).not.toThrow(),
    ).toThrow('not to throw');
    expect(() => shim(5).toThrow()).toThrow('expected a function for toThrow');
  });
});
