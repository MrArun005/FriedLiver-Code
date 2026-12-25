// The Companion's note that it started FriedLiver hidden (host/startHidden.ts): taken once, fresh only, never a link.
import { existsSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { LeftBehind, START_HIDDEN_FILE, takeStartHidden } from '../src/host/startHidden';

const now = 1_766_000_000_000;
const dir = () => mkdtempSync(path.join(os.tmpdir(), 'fl-hidden-'));
const note = (d: string, body: string) => writeFileSync(path.join(d, START_HIDDEN_FILE), body);

describe('started hidden by the Companion', () => {
  it('takes a fresh note once: the next window starts as usual', async () => {
    const d = dir();
    note(d, JSON.stringify({ at: now - 2_000 }));
    expect(await takeStartHidden(d, now)).toBe(true);
    expect(existsSync(path.join(d, START_HIDDEN_FILE))).toBe(false);
    expect(await takeStartHidden(d, now)).toBe(false);
  });

  it('knows a start with no window at all, and ends by itself only when Maya is gone, nothing runs and nobody saw it', async () => {
    const d = dir();
    note(d, JSON.stringify({ at: now, behind: true }));
    expect(await takeStartHidden(d, now)).toBe('behind');
    note(d, JSON.stringify({ at: now - 61_000, behind: true }));
    expect(await takeStartHidden(d, now)).toBe(false);
    vi.useFakeTimers();
    try {
      const is = { working: false, seen: false, ended: 0 };
      const left = new LeftBehind({ working: () => is.working, seen: () => is.seen, end: () => void is.ended++ }, 1000);
      left.linked(false);
      vi.advanceTimersByTime(900);
      left.linked(true);
      vi.advanceTimersByTime(5000);
      expect(is.ended).toBe(0); // she is there
      is.working = true;
      left.linked(false);
      vi.advanceTimersByTime(3500);
      expect(is.ended).toBe(0); // it works
      is.working = false;
      vi.advanceTimersByTime(1000);
      expect(is.ended).toBe(1);
      is.seen = true;
      left.linked(false);
      vi.advanceTimersByTime(5000);
      expect(is.ended).toBe(1); // the person's own by now
      left.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores, and removes, a note over a minute old, from the future, or not a time', async () => {
    for (const body of [JSON.stringify({ at: now - 61_000 }), JSON.stringify({ at: now + 60_000 }), JSON.stringify({ at: 'soon' }), 'not json', '']) {
      const d = dir();
      note(d, body);
      expect(await takeStartHidden(d, now), body).toBe(false);
      expect(existsSync(path.join(d, START_HIDDEN_FILE))).toBe(false);
    }
  });

  it('is false with no note, and never follows a link', async () => {
    const d = dir();
    expect(await takeStartHidden(d, now)).toBe(false);
    const target = path.join(d, 'elsewhere.json');
    writeFileSync(target, JSON.stringify({ at: now }));
    try {
      symlinkSync(target, path.join(d, START_HIDDEN_FILE));
    } catch {
      return; // Windows without the right to make links: nothing to check here.
    }
    expect(await takeStartHidden(d, now)).toBe(false);
    expect(existsSync(target)).toBe(true);
  });
});
