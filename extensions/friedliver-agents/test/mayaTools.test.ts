// What Maya's own chats may do that others may not, and the other way about: FriedLiver itself, what she learned, a page
// to read in FriedLiver's browser, and the tools with nothing to see only while she works in the background.
import { describe, expect, it, vi } from 'vitest';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { EMPTY_STATE, reduce, type AppState } from '../src/shared/model';
import { SYSTEM_TOOLS } from '../src/shared/system';

function maya(o: { mode?: 'pause' | 'background'; appControl?: 'doit' | 'careful'; likeAPerson?: boolean } = {}) {
  let state: AppState = reduce(EMPTY_STATE, { t: 'created', chat: { id: 'c', title: 'c', agent: 'claude', status: 'idle', approval: 'ask', items: [], createdAt: 0, updatedAt: 0, ...(o.likeAPerson === false ? {} : { likeAPerson: true }) } as never });
  let n = 0;
  const prepare = vi.fn(async () => ({ target: 'x', summary: 'list', text: 'List', once: false, risk: 'none', run: async () => 'a.txt' }));
  const learned = vi.fn(() => 'Kept.');
  const host = {
    get state() { return state; },
    policy: () => 'ask', id: (x: string) => `${x}-${++n}`, notify: () => {}, consultation: () => undefined, consult: async () => '', message: () => {}, cancel: async () => {},
    dispatch: (a: never) => { state = reduce(state, a); },
    browser: async () => 'opened', lookup: async () => ['93.184.216.34'],
    mayaDoes: async (command: string) => `did ${command}`, learned,
    system: { settings: () => ({ enabled: true, tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])), secondCheck: 'rules', appControl: o.appControl ?? 'doit', fullAutoAllowed: true }), prepare, audit: () => {}, personMode: () => o.mode ?? 'pause', hide: (t: string) => t.replace('4321', '••••') },
  };
  const signal = new AbortController().signal;
  const requests = new BridgeRequests(host as unknown as ToolHost);
  return { call: (c: object) => requests.call('c', c as never, signal), prepare, learned, items: () => state.chats[0].items.filter((i) => i.kind === 'bridge') };
}
const files = { tool: 'system_files', action: 'list', paths: ['/tmp'] };

describe("the tools of Maya's own chats", () => {
  it('in front, what has nothing to see is done in the app instead; in the background it is there', async () => {
    const front = maya();
    await expect(front.call(files)).rejects.toThrow(/in front of the person.*Finder/s);
    expect(front.prepare).not.toHaveBeenCalled();
    const back = maya({ mode: 'background' });
    await back.call(files).catch(() => {});
    expect(back.prepare).toHaveBeenCalled();
    const typed = maya({ likeAPerson: false });
    await typed.call(files).catch(() => {});
    expect(typed.prepare).toHaveBeenCalled();
  });

  it('FriedLiver itself and what she learned are hers alone; codes are kept out of the notes', async () => {
    const m = maya();
    await expect(m.call({ tool: 'maya_friedliver', command: 'dark mode' })).resolves.toBe('did dark mode');
    await m.call({ tool: 'maya_learned', task: 'Open the vault', steps: 'type 4321' });
    expect(m.learned).toHaveBeenCalledWith('Open the vault', 'type ••••');
    const other = maya({ likeAPerson: false });
    for (const c of [{ tool: 'maya_friedliver', command: 'dark mode' }, { tool: 'maya_learned', task: 'a', steps: 'b' }]) await expect(other.call(c)).rejects.toThrow(/only for Maya/);
  });

  it('a page opened to be read asks nothing; pressing and typing there are not hers', async () => {
    const m = maya();
    await expect(m.call({ tool: 'browser_open', url: 'https://support.apple.com/guide/mac-help' })).resolves.toBe('opened');
    expect(m.items()).toEqual([expect.objectContaining({ state: 'allowed' })]);
    await expect(m.call({ tool: 'browser_click', text: 'Buy' })).rejects.toThrow(/refused browser_click/);
    // As every step of hers, whatever other chats ask for; one that would send or change something by its address still asks.
    const careful = maya({ appControl: 'careful' });
    await expect(careful.call({ tool: 'browser_open', url: 'https://support.apple.com/' })).resolves.toBe('opened');
    void careful.call({ tool: 'browser_open', url: 'https://shop.example/account/delete?confirm=1' }).catch(() => {});
    await vi.waitFor(() => expect(careful.items()[1]).toMatchObject({ state: 'awaiting' }));
  });
});
