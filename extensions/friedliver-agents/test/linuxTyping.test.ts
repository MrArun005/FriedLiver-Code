// Typing on Linux, the part that needs no desktop: how native/linux/friedliver-linux.py splits text into lines and
// Return keys, and that it waits for a typed line to show in the field before pressing Return (a URL typed with a
// newline into an address bar went to "…/fil" when Return came straight after the typing). The helper is loaded as a
// module by python3 (no X display, no AT-SPI) with the field's text stood in for; skipped where there is no python3.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const HELPER = path.resolve(import.meta.dirname, '../native/linux/friedliver-linux.py');
// The clock and sleeps are only as fine as the system's timer (about 16 ms on Windows).
const SLACK = 0.04;
const python = spawnSync('python3', ['--version'], { encoding: 'utf8', windowsHide: true }).status === 0;

/** Runs `body` (Python, with the helper loaded as `h`) and returns what it printed as JSON. */
function py(body: string): unknown {
  const script = [
    'import importlib.util, json, sys, time',
    'spec = importlib.util.spec_from_file_location("helper", sys.argv[1])',
    'h = importlib.util.module_from_spec(spec)',
    'spec.loader.exec_module(h)',
    body,
  ].join('\n');
  // FL_LINUX_REEXEC: never look for another Python that has AT-SPI; it is not needed here.
  // -B: no __pycache__ left beside the helper.
  const r = spawnSync('python3', ['-I', '-B', '-c', script, HELPER], { encoding: 'utf8', windowsHide: true, env: { ...process.env, FL_LINUX_REEXEC: '1' }, timeout: 20_000 });
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
  return JSON.parse(r.stdout);
}

describe.skipIf(!python)('typing on Linux: lines and Return', () => {
  it('types each line and presses Return between, after the line just typed', () => {
    const steps = (v: string) => py(`print(json.dumps(h.typing_steps(${JSON.stringify(v)})))`);
    expect(steps('https://example.com/file\n')).toEqual([['type', 'https://example.com/file'], ['return', 'https://example.com/file']]);
    expect(steps('one\r\ntwo\rthree')).toEqual([['type', 'one'], ['return', 'one'], ['type', 'two'], ['return', 'two'], ['type', 'three']]);
    expect(steps('a\n\nb')).toEqual([['type', 'a'], ['return', 'a'], ['return', ''], ['type', 'b']]);
    expect(steps('\n')).toEqual([['return', '']]);
    expect(steps('plain')).toEqual([['type', 'plain']]);
  });

  it('presses Return as soon as the line shows in the field, and not when it never does', () => {
    const out = py(
      [
        'h.RETURN_WAIT_S = 0.3',
        // The field fills a moment after the typing returns, as an address bar does.
        'start = time.monotonic()',
        'h.text_of = lambda f: f["text"] if time.monotonic() - start > f["after"] else f["text"][:-2]',
        'fills = {"text": "https://example.com/file", "after": 0.1}',
        'arrived = h.line_arrived(fills, "https://example.com/file")',
        'took = time.monotonic() - start',
        'start = time.monotonic()',
        'never = h.line_arrived({"text": "/fil", "after": 99}, "https://example.com/file")',
        'waited = time.monotonic() - start',
        'print(json.dumps({"arrived": arrived, "took": took, "never": never, "waited": waited}))',
      ].join('\n'),
    ) as { arrived: boolean; took: number; never: boolean; waited: number };
    expect(out.arrived).toBe(true);
    expect(out.took).toBeGreaterThanOrEqual(0.1 - SLACK);
    expect(out.took).toBeLessThan(0.3);
    expect(out.never).toBe(false);
    expect(out.waited).toBeGreaterThanOrEqual(0.3 - SLACK);
  });

  it('pauses briefly where the field cannot be read, and not at all after an empty line', () => {
    const out = py(
      [
        'h.text_of = lambda f: None',
        'start = time.monotonic()',
        'unread = h.line_arrived(object(), "x")',
        'none = h.line_arrived(None, "x")',
        'paused = time.monotonic() - start',
        'start = time.monotonic()',
        'empty = h.line_arrived(None, "")',
        'print(json.dumps({"unread": unread, "none": none, "paused": paused, "empty": empty, "emptyTook": time.monotonic() - start, "pause": h.RETURN_PAUSE_S}))',
      ].join('\n'),
    ) as { unread: boolean; none: boolean; paused: number; empty: boolean; emptyTook: number; pause: number };
    expect([out.unread, out.none, out.empty]).toEqual([true, true, true]);
    expect(out.paused).toBeGreaterThanOrEqual(2 * out.pause - SLACK);
    expect(out.paused).toBeLessThan(2 * out.pause + 0.5);
    expect(out.emptyTook).toBeLessThan(out.pause);
  });
});
