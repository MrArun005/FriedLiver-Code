import { describe, expect, it } from 'vitest';
import { parseCall, type SystemCall } from '../src/bridge/protocol';
import { matchQuick, quickRun } from '../src/host/quickTask';
import { matchSearch, NO_SEARCH_BOX } from '../src/shared/siteSearch';

const never = new AbortController().signal;
const wiki = matchSearch('go to Wikipedia and search Taj Mahal')!;

describe('a search on a named site', () => {
  it('reads the site and keeps the words as they were said', () => {
    for (const t of ['Go to Wikipedia and search Taj Mahal.', 'go to wiki search Taj Mahal and show me', 'Hey Maya, open Wikipedia and search for Taj Mahal please', 'search for Taj Mahal on Wikipedia', 'Search Wikipedia for “Taj Mahal”'])
      expect(matchSearch(t), t).toMatchObject({ query: 'Taj Mahal', on: { name: 'Wikipedia' } });
    expect(matchSearch('open you tube and look up lo-fi beats')).toMatchObject({ query: 'lo-fi beats', on: { name: 'YouTube' } });
    expect(matchSearch('search Google for salt and pepper')).toMatchObject({ query: 'salt and pepper', on: { name: 'Google' } });
  });

  it('leaves anything vague, longer or elsewhere to the agent, and films to the film lane', () => {
    for (const t of ['go to wiki search something and show me', 'search Taj Mahal on Google and open the first result', 'search it on Google', 'open Wikipedia', 'search Taj Mahal', 'search my videos on YouTube', 'search shoes on Amazon'])
      expect(matchSearch(t), t).toBeNull();
    expect(matchQuick('play Dangal on JioHotstar')).toHaveProperty('title', 'dangal');
  });

  const run = async (answer: (call: SystemCall) => string) => {
    const calls: SystemCall[] = [];
    const end = await quickRun(wiki, async (c) => (calls.push(c), answer(c)), never);
    return { calls, end };
  };

  it('is one step, and claims the results only when a window showed them', async () => {
    const seen = await run(() => 'Searched en.wikipedia.org for “Taj Mahal”: its window now shows “Taj Mahal - Wikipedia” (…).');
    expect(seen.calls).toEqual([{ tool: 'system_open', url: 'https://en.wikipedia.org/wiki/Main_Page', search: 'Taj Mahal' }]);
    expect(seen.end).toEqual({ say: "Here's Taj Mahal on Wikipedia." });
    // Another tab's title is never taken for the results.
    expect((await run(() => 'Searched …: its window now shows “New session - Google Chrome” (…).')).end).toEqual({ say: 'I searched Wikipedia for Taj Mahal. The browser shows “New session”.' });
    expect((await run(() => 'Typed “Taj Mahal” …; no results have been seen yet.')).end).toEqual({ say: "I searched Wikipedia for Taj Mahal, but I haven't seen the results come up yet." });
  });

  it('opens the results address where there is no box to type in, and nothing after a take-over or a refusal', async () => {
    const other = await run((c) => {
      if ('search' in c) throw new Error(`${NO_SEARCH_BOX} here.`);
      return 'Opened … in the system browser: its window shows “Taj Mahal - Wikipedia” (…).';
    });
    expect(other.calls[1]).toEqual({ tool: 'system_open', url: 'https://en.wikipedia.org/w/index.php?search=Taj%20Mahal' });
    expect(other.end).toEqual({ say: "Here's Taj Mahal on Wikipedia." });
    const halted = await run(() => { throw new Error('Paused: the person took over.'); });
    expect(halted.calls).toHaveLength(1);
    expect(halted.end).toEqual({ say: 'I stopped, because you used the mouse or keyboard. Ask me again when you want me to go on.' });
    await expect(run(() => { throw new Error('The user did not allow this.'); })).rejects.toThrow('did not allow');
  });

  it('is never an agent’s to ask for this way', () => {
    expect(parseCall('system_open', { url: 'https://example.com/', search: 'x' })).toEqual({ tool: 'system_open', url: 'https://example.com/' });
  });
});
