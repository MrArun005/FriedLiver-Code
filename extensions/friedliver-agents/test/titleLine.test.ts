import { describe, expect, it } from 'vitest';
import { titleLine } from './scenarioKit';

// The scenario's title watcher stamps each look itself, so a busy test process no longer moves the moment a page
// came on screen (CI 49995554815: 1.6 s recorded for a title shown by about 0.8 s).
describe("the title watcher's lines", () => {
  const now = 1_766_000_000_000;

  it("uses the watcher's own stamp, not when the line was read", () => {
    expect(titleLine(`${now - 900}\tflights to delhi - Google Search`, now)).toEqual([now - 900, 'flights to delhi - Google Search']);
  });

  it('keeps an empty title as empty, with its stamp', () => {
    expect(titleLine(`${now - 10}\t`, now)).toEqual([now - 10, '']);
  });

  it('reads Windows line ends', () => {
    expect(titleLine(`${now - 10}\tNew Tab\r`, now)).toEqual([now - 10, 'New Tab']);
  });

  it('keeps a tab inside the title', () => {
    expect(titleLine(`${now - 10}\ta\tb`, now)).toEqual([now - 10, 'a\tb']);
  });

  it('falls back to now for a bare title, a stamp from the future or one over a minute old', () => {
    expect(titleLine('Untitled', now)).toEqual([now, 'Untitled']);
    expect(titleLine(`${now + 5}\tUntitled`, now)).toEqual([now, 'Untitled']);
    expect(titleLine(`${now - 61_000}\tUntitled`, now)).toEqual([now, 'Untitled']);
  });
});
