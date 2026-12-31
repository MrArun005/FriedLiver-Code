// The card under Maya (host/cardBeside.ts): opened for what waits, told once, closed when answered; only while FriedLiver
// works behind her. Nothing on her link answers a card.
import { describe, expect, it, vi } from 'vitest';
import { CardBeside } from '../src/host/cardBeside';
import type { Decision } from '../src/shared/model';
import { parseVoiceMessage } from '../src/shared/voice';

const card = (id: string, chatId = 'a') => ({ id, chatId, kind: 'bridge', title: `Card ${id}` }) as Decision;

describe('a card under Maya', () => {
  it('opens for what waits, says so once, stays through a second one and closes when all are answered', () => {
    vi.useFakeTimers();
    try {
      const log: string[] = [];
      let behind = true;
      const b = new CardBeside({ behind: () => behind, open: async (c, id) => void log.push(`open ${c} ${id}`), close: (c) => void log.push(`close ${c}`), say: (t) => void log.push(`say ${t}`) }, 100);
      b.update([]);
      b.update([card('1')]);
      b.update([card('1'), card('2')]);
      expect(log).toEqual(['open a 1', 'say Card 1']);
      expect(b.isOpen).toBe(true);
      b.update([card('2')]);
      b.update([card('3', 'b')]);
      expect(log.slice(2)).toEqual(['open a 2', 'say Card 2', 'close a', 'open b 3', 'say Card 3']);
      behind = false; // the click into its window
      b.update([]);
      vi.advanceTimersByTime(99);
      expect(log).toHaveLength(7);
      vi.advanceTimersByTime(1);
      expect(log.at(-1)).toBe('close b');
      expect(b.isOpen).toBe(false);
      b.update([card('4')]);
      expect(log.at(-1)).toBe('close b'); // FriedLiver's own window is there
    } finally {
      vi.useRealTimers();
    }
  });

  it('closed by the person decides nothing; one that could not open is tried again', async () => {
    const log: string[] = [];
    let fails = true;
    const b = new CardBeside({ behind: () => true, open: async (_c, id) => { log.push(id); if (fails) throw new Error('no'); }, close: () => {}, say: () => {} });
    b.update([card('1')]);
    await Promise.resolve();
    await Promise.resolve();
    fails = false;
    b.update([card('1')]);
    b.closed('a');
    expect(b.isOpen).toBe(false);
    b.update([card('1')]);
    expect(log).toEqual(['1', '1', '1']);
  });

  it('has no answer on the link: nothing the Companion can send allows, denies or names a card', () => {
    for (const type of ['allow', 'approve', 'answer', 'card', 'click', 'yes']) expect(parseVoiceMessage(JSON.stringify({ v: 1, type, id: 'bridge-1', requestId: 'bridge-1', how: 'allow' }))).toBeNull();
  });
});
