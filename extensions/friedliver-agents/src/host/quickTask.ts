// What is done with no model, in either voice mode: a film by its name (watchRun.ts), a search on a site, exact words
// typed into a new text document. One place, so
// the two modes (voiceRun.ts, mayaSession.ts) do the same.
import type { SystemCall } from '../bridge/protocol';
import { refused } from '../shared/instant';
import { documentText, matchType, type TypeTask } from '../shared/openAndType';
import { matchSearch, NO_SEARCH_BOX, type SiteSearch } from '../shared/siteSearch';
import { matchWatch, type Watch } from '../shared/watch';
import { watchRun, type WatchEnd } from './watchRun';

export type QuickTask = Watch | SiteSearch | TypeTask;

export const matchQuick = (text: string): QuickTask | null => matchWatch(text) ?? matchSearch(text) ?? matchType(text);

/** How long an editor just opened may take to show its document. */
const DOCUMENT_MS = 5000;

/** Every step goes through `invoke`, so through the same permissions and checks as an agent's. */
export async function quickRun(task: QuickTask, invoke: (call: SystemCall) => Promise<string>, signal: AbortSignal, tell?: (text: string) => void): Promise<WatchEnd> {
  if ('title' in task) return watchRun(task, invoke, signal, tell);
  const step = async (call: SystemCall) => {
    signal.throwIfAborted();
    const said = await invoke(call);
    signal.throwIfAborted();
    return said;
  };
  if ('write' in task) return typeRun(task, step, signal);
  const { query, on } = task;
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

/** Opens the editor and types the words into its empty document; one that holds text is never typed into. */
async function typeRun({ app, write }: TypeTask, step: (call: SystemCall) => Promise<string>, signal: AbortSignal): Promise<WatchEnd> {
  let done = '';
  try {
    await step({ tool: 'system_open', app });
    done = `${app} is already open`;
    let held: string | undefined;
    for (const end = Date.now() + DOCUMENT_MS; held === undefined; ) {
      held = documentText(await step({ tool: 'system_ui_read', app }));
      if (held !== undefined) break;
      if (Date.now() >= end) return { agent: `${done}, but no document shows in it yet.` };
      await new Promise((r) => setTimeout(r, 200));
    }
    if (held) return { agent: `${done}, and the document in front already has text in it: start a new one and leave that as it is.` };
    await step({ tool: 'system_ui_type', app, text: write });
    done = `${app} is open and the words were typed; check what it shows before typing anything`;
    // An outline cuts long text, so its start is what is compared.
    const now = documentText(await step({ tool: 'system_ui_read', app })) ?? '';
    const start = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 60).toLowerCase();
    return { say: start(now) === start(write) ? `Typed in ${app}.` : `I typed it in ${app}, but I couldn't read it back to check.` };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (signal.aborted || refused(message)) throw err;
    if (/took over/.test(message)) return { say: 'I stopped, because you used the mouse or keyboard. Ask me again when you want me to go on.' };
    return { agent: done ? `${done}. The next step failed: ${message.slice(0, 200)}` : '' };
  }
}
