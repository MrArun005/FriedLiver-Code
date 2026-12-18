import { describe, expect, it } from 'vitest';
import { LIVE_MAX_MS, liveWritingOf, livePace, showsLive } from '../src/shared/liveWrite';

describe('watch it write', () => {
  it('shows new pages and drawings by default; every one with "always"; none with "off"', () => {
    expect(showsLive('/w/nature.svg', true, 'new')).toBe(true);
    expect(showsLive('/w/Index.HTML', true, 'new')).toBe(true);
    expect(showsLive('/w/index.html', false, 'new')).toBe(false);
    expect(showsLive('/w/index.html', false, 'always')).toBe(true);
    expect(showsLive('/w/app.ts', true, 'always')).toBe(false);
    expect(showsLive('/w/index.html', true, 'off')).toBe(false);
  });

  it('reads the setting, "new" unless it says otherwise', () => {
    expect(liveWritingOf(undefined)).toBe('new');
    expect(liveWritingOf('always')).toBe('always');
    expect(liveWritingOf('off')).toBe('off');
    expect(liveWritingOf('sometimes')).toBe('new');
  });

  it('plays about 40 lines a second, and any file within the longest playback', () => {
    expect(livePace(10)).toEqual({ perStep: 1, stepMs: 25 });
    for (const lines of [1, 200, 5000, 100_000]) {
      const { perStep, stepMs } = livePace(lines);
      expect(Math.ceil(lines / perStep) * stepMs, String(lines)).toBeLessThanOrEqual(LIVE_MAX_MS);
    }
  });
});
