// What is done with no model, in either voice mode: a film by its name (watchRun.ts), a search on a site. One place, so
// the two modes (voiceRun.ts, mayaSession.ts) do the same.
import type { SystemCall } from '../bridge/protocol';
import { refused } from '../shared/instant';
import { matchSearch, NO_SEARCH_BOX, type SiteSearch } from '../shared/siteSearch';
import { matchWatch, type Watch } from '../shared/watch';
import { watchRun, type WatchEnd } from './watchRun';

export type QuickTask = Watch | SiteSearch;

export const matchQuick = (text: string): QuickTask | null => matchWatch(text) ?? matchSearch(text);

/** Every step goes through `invoke`, so through the same permissions and checks as an agent's. */
export async function quickRun(task: QuickTask, invoke: (call: SystemCall) => Promise<string>, signal: AbortSignal, tell?: (text: string) => void): Promise<WatchEnd> {
  if ('title' in task) return watchRun(task, invoke, signal, tell);
  const { query, on } = task;
  const step = async (call: SystemCall) => {
    signal.throwIfAborted();
    const said = await invoke(call);
    signal.throwIfAborted();
    return said;
  };
  try {
    let said: string;
    try {
      said = await step({ tool: 'system_open', url: on.home, search: query });
    } catch (err) {
      if (signal.aborted || !String(err).includes(NO_SEARCH_BOX)) throw err;
      said = await step({ tool: 'system_open', url: on.results(query) });
    }
    // Only what a window was seen to show is called done: its title has the words, or is said as it is.
    const title = /\bits window (?:now )?shows “(.+?)”/.exec(said)?.[1];
    if (!title) return { say: `I searched ${on.name} for ${query}, but I haven't seen the results come up yet.` };
    if (title.toLowerCase().includes(query.toLowerCase())) return { say: `Here's ${query} on ${on.name}.` };
    return { say: `I searched ${on.name} for ${query}. The browser shows “${title.replace(/ - (?:Google Chrome|Microsoft Edge)$/, '')}”.` };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (signal.aborted || refused(message)) throw err;
    if (/took over/.test(message)) return { say: 'I stopped, because you used the mouse or keyboard. Ask me again when you want me to go on.' };
    return { say: `I couldn't finish the search on ${on.name}: ${message.slice(0, 200)}` };
  }
}
