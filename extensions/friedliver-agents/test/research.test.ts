// Research the way a person does (friedliver.research): the settings, which chats they apply to, what each chat is
// told, Claude's options, refusing the agent's own web tools, the orb's line, and when FriedLiver says to look it up
// instead of trying again. The chats run against the Demo agent, which echoes its first message and its session's
// options and asks for its own web fetch the way Claude does.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import type { Prepared } from '../src/host/system';
import type { SystemCall } from '../src/bridge/protocol';
import { parseAccountsMessage } from '../src/shared/accounts';
import { companionFeed } from '../src/shared/companionFeed';
import { lookupChip, SEARCHING } from '../src/shared/likeAPerson';
import { EMPTY_STATE, lastReply, reduce, type AppState, type ChatView, type Item } from '../src/shared/model';
import {
  DEFAULT_RESEARCH,
  DEFAULT_SEARCH_URL,
  MAX_QUERY,
  RESEARCH_MODES,
  RESEARCH_WORDS,
  parseResearchChange,
  RESEARCH_FALLBACK,
  StuckWatch,
  didNotWork,
  ownWebRefused,
  researchFor,
  researchModeOf,
  researchOf,
  researchSettingsOf,
  researchSteps,
  saysItDoesNotKnow,
  searchUrlFor,
  searchUrlProblem,
  stepKey,
  stuckNote,
  turnOf,
  typedResearchBrief,
  type ResearchSettings,
} from '../src/shared/research';
import { CLAUDE_LIKE_A_PERSON_META, CLAUDE_NO_WEB_META, claudeMetaFor } from '../src/shared/session';
import { LIKE_A_PERSON_BRIEF, likeAPersonBrief, SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import { disposeCores, gitRepo, makeCore, waitFor } from './helpers';

afterEach(disposeCores);

const settings = (over: Partial<ResearchSettings> = {}): ResearchSettings => ({ ...DEFAULT_RESEARCH, ...over });

describe('the settings', () => {
  it('mode is on screen unless it says agent or off', () => {
    expect(researchModeOf(undefined)).toBe('onScreen');
    expect(researchModeOf('nonsense')).toBe('onScreen');
    expect(researchModeOf('agent')).toBe('agent');
    expect(researchModeOf('off')).toBe('off');
  });

  it('reads the defaults, and keeps pages between 1 and 10', () => {
    expect(researchSettingsOf(() => undefined)).toEqual(DEFAULT_RESEARCH);
    expect(DEFAULT_RESEARCH).toEqual({ mode: 'onScreen', typedChats: false, searchUrl: DEFAULT_SEARCH_URL, preferOfficialDocs: true, maxPages: 3 });
    const read = (values: Record<string, unknown>) => researchSettingsOf((k) => values[k]);
    expect(read({ maxPages: 50 }).maxPages).toBe(10);
    expect(read({ maxPages: 0 }).maxPages).toBe(3);
    expect(read({ maxPages: 2.5 }).maxPages).toBe(3);
    expect(read({ maxPages: 1 }).maxPages).toBe(1);
    expect(read({ typedChats: 'yes', preferOfficialDocs: 'no' })).toMatchObject({ typedChats: false, preferOfficialDocs: true });
    expect(read({ typedChats: true, preferOfficialDocs: false, mode: 'off' })).toMatchObject({ typedChats: true, preferOfficialDocs: false, mode: 'off' });
  });

  it('a search address must be https, with %s after the site, and no sign-in in it; a bad one is the default, said why', () => {
    expect(searchUrlProblem(DEFAULT_SEARCH_URL)).toBeUndefined();
    expect(searchUrlProblem('https://www.startpage.com/do/search?q=%s')).toBeUndefined();
    expect(searchUrlProblem('https://search.brave.com/search?q=%s&source=web')).toBeUndefined();
    expect(searchUrlProblem('https://example.com/search/%s')).toBeUndefined();
    expect(searchUrlProblem('http://duckduckgo.com/?q=%s')).toMatch(/https/);
    expect(searchUrlProblem('https://duckduckgo.com/')).toMatch(/%s/);
    expect(searchUrlProblem('https://%s.example.com/')).toMatch(/after the site's name/);
    expect(searchUrlProblem('https://user:pw@example.com/?q=%s')).toMatch(/user name or password/);
    expect(searchUrlProblem('javascript:alert(%s)')).toMatch(/https/);
    expect(searchUrlProblem('https://example.com/?q=%s two')).toMatch(/spaces/);
    expect(searchUrlProblem('')).toMatch(/empty/);
    expect(searchUrlProblem(42)).toMatch(/empty/);
    expect(searchUrlProblem('not a url %s')).toBeDefined();
    const bad = researchSettingsOf((k) => (k === 'searchUrl' ? 'http://x.test/?q=%s' : undefined));
    expect(bad.searchUrl).toBe(DEFAULT_SEARCH_URL);
    expect(bad.searchUrlProblem).toMatch(/https/);
  });

  it('package.json declares them with the same defaults and words, in the user\'s own (application) settings', () => {
    const props = (JSON.parse(readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')) as { contributes: { configuration: { properties: Record<string, { default?: unknown; scope?: string; enum?: string[]; enumItemLabels?: string[]; enumDescriptions?: string[] }> } } }).contributes.configuration.properties;
    const keys = ['mode', 'typedChats', 'searchUrl', 'preferOfficialDocs', 'maxPages'] as const;
    for (const k of keys) {
      expect(props[`friedliver.research.${k}`]?.scope, k).toBe('application');
      expect(props[`friedliver.research.${k}`]?.default, k).toEqual(DEFAULT_RESEARCH[k]);
    }
    expect(props['friedliver.research.mode'].enum).toEqual([...RESEARCH_MODES]);
    expect(props['friedliver.research.mode'].enumItemLabels).toEqual(RESEARCH_MODES.map((m) => RESEARCH_WORDS[m].label));
    expect(props['friedliver.research.mode'].enumDescriptions).toEqual(RESEARCH_MODES.map((m) => RESEARCH_WORDS[m].hint));
  });

  it('the settings page\'s changes are checked; the address is asked for by the host', () => {
    expect(parseResearchChange({ key: 'mode', value: 'off' })).toEqual({ key: 'mode', value: 'off' });
    expect(parseResearchChange({ key: 'mode', value: 'everything' })).toBeNull();
    expect(parseResearchChange({ key: 'typedChats', value: true })).toEqual({ key: 'typedChats', value: true });
    expect(parseResearchChange({ key: 'preferOfficialDocs', value: 'no' })).toBeNull();
    expect(parseResearchChange({ key: 'maxPages', value: 5 })).toEqual({ key: 'maxPages', value: 5 });
    for (const value of [0, 11, 2.5, '3']) expect(parseResearchChange({ key: 'maxPages', value })).toBeNull();
    expect(parseResearchChange({ key: 'searchUrl', value: 'https://evil.test/?q=%s' })).toBeNull();
    expect(parseResearchChange(null)).toBeNull();
    expect(parseAccountsMessage({ type: 'setResearch', change: { key: 'mode', value: 'agent' } }, [])).toEqual({ type: 'setResearch', change: { key: 'mode', value: 'agent' } });
    expect(parseAccountsMessage({ type: 'setResearch', change: { key: 'searchUrl', value: 'x' } }, [])).toBeNull();
    expect(parseAccountsMessage({ type: 'editSearchUrl', url: 'https://evil.test/?q=%s' }, [])).toEqual({ type: 'editSearchUrl' });
  });

  it('builds the search page with the words encoded, on one line, capped', () => {
    expect(searchUrlFor(DEFAULT_SEARCH_URL, 'freeze top row excel')).toBe('https://duckduckgo.com/?q=freeze%20top%20row%20excel');
    expect(searchUrlFor('https://example.com/s?q=%s&again=%s', 'a&b=c#d')).toBe('https://example.com/s?q=a%26b%3Dc%23d&again=a%26b%3Dc%23d');
    expect(searchUrlFor(DEFAULT_SEARCH_URL, '  two\nlines\t here ')).toBe('https://duckduckgo.com/?q=two%20lines%20here');
    expect(searchUrlFor('http://bad.test/?q=%s', 'x')).toBe('https://duckduckgo.com/?q=x');
    expect(decodeURIComponent(searchUrlFor(DEFAULT_SEARCH_URL, 'y'.repeat(500)).split('q=')[1]).length).toBe(MAX_QUERY);
  });
});

describe('which chats it applies to', () => {
  it('a voice chat like a person follows the mode; on screen is stored as nothing, as before', () => {
    expect(researchFor({ likeAPerson: true }, settings(), true)).toEqual({});
    expect(researchFor({ likeAPerson: true }, settings({ mode: 'agent' }), true)).toEqual({ mode: 'agent' });
    expect(researchFor({ likeAPerson: true }, settings({ mode: 'off' }), true)).toEqual({ mode: 'off' });
  });

  it('a typed chat is as before unless typed chats is on; on screen needs app control, and says so without it', () => {
    expect(researchFor({}, settings(), true)).toEqual({});
    expect(researchFor({}, settings({ mode: 'off' }), true)).toEqual({});
    expect(researchFor({}, settings({ typedChats: true }), true)).toEqual({ mode: 'onScreen' });
    expect(researchFor({}, settings({ typedChats: true }), false)).toEqual({ notice: RESEARCH_FALLBACK });
    expect(researchFor({}, settings({ typedChats: true, mode: 'agent' }), true)).toEqual({});
    expect(researchFor({}, settings({ typedChats: true, mode: 'off' }), false)).toEqual({ mode: 'off' });
    expect(researchFor({ readOnly: true }, settings({ typedChats: true }), true)).toEqual({});
  });

  it('a chat\'s research, stored or as before', () => {
    expect(researchOf(undefined)).toBe('agent');
    expect(researchOf({})).toBe('agent');
    expect(researchOf({ likeAPerson: true })).toBe('onScreen');
    expect(researchOf({ likeAPerson: true, research: 'agent' })).toBe('agent');
    expect(researchOf({ research: 'onScreen' })).toBe('onScreen');
  });

  it('refuses only the agent\'s own web fetch or search, only where research is on screen or off', () => {
    expect(ownWebRefused('onScreen', 'fetch', false)).toBe(true);
    expect(ownWebRefused('off', 'fetch', false)).toBe(true);
    expect(ownWebRefused('agent', 'fetch', false)).toBe(false);
    expect(ownWebRefused('onScreen', 'fetch', true)).toBe(false);
    for (const kind of ['read', 'edit', 'execute', 'search', undefined]) expect(ownWebRefused('onScreen', kind, false)).toBe(false);
  });

  it('Claude: like a person keeps its whole deny list, or all but the web with research "agent"; a typed chat only the web', () => {
    expect(claudeMetaFor(true, 'onScreen')).toBe(CLAUDE_LIKE_A_PERSON_META);
    expect(claudeMetaFor(true, 'off')).toBe(CLAUDE_LIKE_A_PERSON_META);
    const web = claudeMetaFor(true, 'agent')!.claudeCode.options.disallowedTools;
    expect(web).not.toContain('WebFetch');
    expect(web).not.toContain('WebSearch');
    expect(web).toEqual(expect.arrayContaining(['Bash', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'Agent', 'Task']));
    expect(claudeMetaFor(false, 'onScreen')).toBe(CLAUDE_NO_WEB_META);
    expect(claudeMetaFor(false, 'off')).toBe(CLAUDE_NO_WEB_META);
    expect(CLAUDE_NO_WEB_META.claudeCode.options.disallowedTools).toEqual(['WebFetch', 'WebSearch']);
    expect(claudeMetaFor(false, 'agent')).toBeUndefined();
  });
});

describe('what the agent is told', () => {
  it('the like-a-person brief with the defaults is the same brief as before, with the search page after the docs', () => {
    expect(LIKE_A_PERSON_BRIEF).toBe(likeAPersonBrief());
    expect(LIKE_A_PERSON_BRIEF).toMatch(/official documentation or the official site, the vendor's own domain first, with browser_open/);
    expect(LIKE_A_PERSON_BRIEF).toContain('If the official site does not have it, open the search page with browser_open and its url: https://duckduckgo.com/?q=<your words>');
    expect(LIKE_A_PERSON_BRIEF).toContain('https://duckduckgo.com/?q=freeze%20top%20row%20excel');
    expect(LIKE_A_PERSON_BRIEF).toContain(`"${SEARCHING} <your words>"`);
    expect(LIKE_A_PERSON_BRIEF).toContain('Read at most 3 pages for one question, each on screen: never fetch a page in the background.');
    expect(LIKE_A_PERSON_BRIEF).toMatch(/name the pages you read/);
    expect(LIKE_A_PERSON_BRIEF).toMatch(/instead of guessing or trying things again/);
  });

  it('follows the settings: the search page first, the page count, the address', () => {
    const steps = researchSteps(settings({ preferOfficialDocs: false, maxPages: 1, searchUrl: 'https://www.startpage.com/do/search?q=%s' }));
    expect(steps).toContain('Open the search page with browser_open and its url: https://www.startpage.com/do/search?q=<your words>');
    expect(steps).not.toContain("the vendor's own domain first");
    expect(steps).toContain('official documentation first among them');
    expect(steps).toContain('Read at most 1 page for one question');
    expect(researchSteps(settings(), true)).toContain("browser_snapshot if it opened in FriedLiver's own browser");
  });

  it('like a person with research "agent" may use its own web search, nothing else; with "off", no look-ups at all', () => {
    const agent = likeAPersonBrief(settings({ mode: 'agent' }), 'agent');
    expect(agent).toMatch(/Never use your own shell or terminal, file reading or writing, or sub-agents/);
    expect(agent).toMatch(/you may use your own web search and web fetch/);
    expect(agent).not.toContain('Never use your own web search');
    const off = likeAPersonBrief(settings({ mode: 'off' }), 'off');
    expect(off).toMatch(/Never use your own web search, web fetch/);
    expect(off).toMatch(/Do not look things up on the web in this chat/);
    expect(off).not.toContain('system_open and its url: https://duckduckgo.com');
  });

  it('a typed chat: on screen, off, or nothing as before', () => {
    const on = typedResearchBrief(settings({ typedChats: true }), 'onScreen')!;
    expect(on).toMatch(/^FriedLiver: in this chat, look things up the way the person does, on screen/);
    expect(on).toMatch(/Never use your own web search or web fetch: FriedLiver refuses them here\. Your other tools work as usual\./);
    expect(on).toMatch(/do not start over/);
    expect(typedResearchBrief(settings(), 'off')).toMatch(/Do not look things up on the web in this chat.*Your other tools work as usual/);
    expect(typedResearchBrief(settings(), 'agent')).toBeUndefined();
  });
});

describe('the orb\'s line', () => {
  const note = (done: string) => ({ done, evidence: 'seen', at: 1 });

  it('says what it searches for, then where it reads, then what it went back to', () => {
    expect(lookupChip([note('Searching: freeze top row excel')])).toBe('Searching: freeze top row excel…');
    expect(lookupChip([note('Searching: freeze top row excel'), note('Looking it up: support.microsoft.com')])).toBe('Looking it up in support.microsoft.com…');
    expect(lookupChip([note('searching: x'), note('Back to: freeze the top row')])).toBe('Back to freeze the top row');
    expect(lookupChip([note('Searching:  ')])).toBeUndefined();
  });

  it('the feed carries it for a typed chat that looks things up on screen too, not for one that uses its own tools', () => {
    const base = { agent: 'claude' as const, label: 'Claude', title: 'Freeze', cwd: '/w', createdAt: 1, busy: true, changedFiles: 0, items: [{ kind: 'user' as const, text: 'how do I freeze the top row', images: [] }], depth: 0, files: [], lastActivity: 1, turns: 1, progress: [note('Searching: freeze top row excel')] };
    const feed = companionFeed({ chats: [{ ...base, id: 'a', research: 'onScreen' }, { ...base, id: 'b' }] }, 1, 1);
    expect(feed.chats.find((c) => c.id === 'a')?.doing).toBe('Searching: freeze top row excel…');
    expect(feed.chats.find((c) => c.id === 'b')?.doing).toBeUndefined();
  });
});

describe('when to look it up instead of trying again', () => {
  const act = { tool: 'system_ui_act', app: 'Notes', id: '0.1', action: 'press', observation: 'o1' };

  it('the same step is the same whatever read it came from', () => {
    expect(stepKey(act)).toBe(stepKey({ ...act, observation: 'o2' }));
    expect(stepKey(act)).toBe(stepKey({ action: 'press', id: '0.1', tool: 'system_ui_act', app: 'Notes' }));
    expect(stepKey(act)).not.toBe(stepKey({ ...act, id: '0.2' }));
  });

  it('counts a failure or "nothing was done", never one that needs a fresh read, the person, or a setting', () => {
    expect(didNotWork(false, 'The app did not take it: no such element')).toBe(true);
    expect(didNotWork(true, 'Nothing that takes text has the keyboard in Notes (no field is focused), so nothing was typed.')).toBe(true);
    expect(didNotWork(true, 'Not confirmed: Click canvas at (5, 6) in Paint, but nothing in its window changed, so it may not have done anything.')).toBe(true);
    expect(didNotWork(true, 'Done: pressed Save.')).toBe(false);
    for (const m of [
      'Observation o1 of Notes\'s window is out of date: it changed. Nothing was done. Read the window again (system_ui_read) and act on its ids.',
      'The user did not allow this. Carry on without it.',
      'Too many system actions: at most 30 a minute.',
      'The user turned off system_ui_act in FriedLiver\'s settings.',
      'What this would act on changed after the user approved it. Ask again.',
      'No picture of the window was taken. On macOS, FriedLiver needs Screen Recording permission.',
    ]) {
      expect(didNotWork(false, m), m).toBe(false);
    }
  });

  it('knows the agent\'s own "I don\'t know how", and not other words', () => {
    expect(saysItDoesNotKnow("I'm not sure how to freeze the top row here.")).toBe(true);
    expect(saysItDoesNotKnow('I do not know where that setting is.')).toBe(true);
    expect(saysItDoesNotKnow("I can't find out how to do that.")).toBe(true);
    expect(saysItDoesNotKnow('Done: the top row is frozen.')).toBe(false);
    expect(saysItDoesNotKnow(undefined)).toBe(false);
  });

  it('the same step failing twice gives the note once, on screen; a step that worked clears it', () => {
    const w = new StuckWatch();
    w.saw('c', 1, act, false, 'The app did not take it: no element');
    expect(w.note('c', 1, 'onScreen')).toBeUndefined();
    w.saw('c', 1, { ...act, observation: 'o2' }, false, 'The app did not take it: no element');
    expect(w.note('c', 1, 'onScreen')).toBe(stuckNote('same', 'onScreen'));
    expect(stuckNote('same', 'onScreen')).toMatch(/You've tried this twice and it did not work\. Look it up on screen before trying again/);
    // Given once; then counting starts again.
    expect(w.note('c', 1, 'onScreen')).toBeUndefined();
    w.saw('c', 1, act, false, 'The app did not take it: no element');
    w.saw('c', 1, { tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+s' }, true, 'Pressed cmd+s in Notes.');
    w.saw('c', 1, act, false, 'The app did not take it: no element');
    expect(w.note('c', 1, 'onScreen')).toBeUndefined();
  });

  it('a step refused for another reason in between does not clear it', () => {
    const w = new StuckWatch();
    w.saw('c', 1, act, false, 'The app did not take it: no element');
    w.saw('c', 1, act, false, "Observation o1 of Notes's window is out of date: it changed. Nothing was done. Read the window again.");
    w.saw('c', 1, act, false, 'The app did not take it: no element');
    expect(w.why('c', 1)).toBe('same');
  });

  it('"not there" twice in a row on any target; a window read that went through never counts, whatever the app says', () => {
    const w = new StuckWatch();
    const type = (text: string) => ({ tool: 'system_ui_type', app: 'Notes', text });
    w.saw('c', 1, type('a'), true, 'Nothing that takes text has the keyboard in Notes, so nothing was typed.\nmore');
    w.saw('c', 1, { tool: 'system_ui_read', app: 'Notes' }, true, 'Page not found. Nothing was done.');
    w.saw('c', 1, type('b'), true, 'Nothing that takes text has the keyboard in Notes, so nothing was typed.');
    expect(w.why('c', 1)).toBe('notThere');
    expect(w.note('c', 1, 'off')).toMatch(/Twice now what you looked for was not there\. Do not try it a third time: research is off/);
    // Only FriedLiver's first line of a result is weighed.
    w.saw('c', 1, type('c'), true, 'Typed it in Notes.\nThe page says: not found');
    w.saw('c', 1, type('d'), true, 'Typed it in Notes.\nThe page says: not found');
    expect(w.why('c', 1)).toBeUndefined();
  });

  it('the agent saying it does not know gives the note once for that message; the person\'s next message starts again', () => {
    const w = new StuckWatch();
    expect(w.note('c', 1, 'agent', "I'm not sure how to do that")).toMatch(/You said you do not know how\. Look it up before trying again \(your own web search is allowed/);
    expect(w.note('c', 1, 'agent', "I'm not sure how to do that")).toBeUndefined();
    w.saw('c', 1, act, false, 'The app did not take it');
    w.saw('c', 2, act, false, 'The app did not take it');
    expect(w.why('c', 2)).toBeUndefined();
  });

  it('reads the turn and the agent\'s latest words in it from the chat', () => {
    expect(turnOf([])).toEqual({ turn: 0 });
    expect(turnOf([{ kind: 'user', text: 'a' }, { kind: 'agent', text: 'I am not sure how' }])).toEqual({ turn: 1, said: 'I am not sure how' });
    expect(turnOf([{ kind: 'user', text: 'a' }, { kind: 'agent', text: 'x' }, { kind: 'user', text: 'b' }])).toEqual({ turn: 2 });
  });
});

describe('typed chats and voice chats, against the Demo agent', () => {
  const perms = (core: ReturnType<typeof makeCore>, chatId: string) => core.chat(chatId)!.items.filter((i): i is Extract<Item, { kind: 'permission' }> => i.kind === 'permission');

  it('a typed chat with typed chats on: told how, Claude\'s web tools off, the agent\'s own fetch refused without a card', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir, { research: () => ({ settings: settings({ typedChats: true }), appControl: true }) });
    const typed = await core.createChat('claude');
    expect(core.chat(typed.id)!.research).toBe('onScreen');
    await core.send(typed.id, 'hello');
    expect(lastReply(core.chat(typed.id)!)).toContain('look things up the way the person does, on screen');
    await core.send(typed.id, 'session');
    expect(lastReply(core.chat(typed.id)!)).toContain('"disallowedTools":["WebFetch","WebSearch","mcp__friedliver-browser"]');
    const other = await core.createChat('codex');
    await core.send(other.id, 'native-fetch https://docs.python.org/3/');
    expect(lastReply(core.chat(other.id)!)).toBe('Not allowed to fetch https://docs.python.org/3/.');
    expect(perms(core, other.id).map((p) => p.auto)).toEqual(['Refused: in this chat, look-ups happen on screen']);
    expect(core.decisions()).toEqual([]);
  });

  it('without app control it falls back and says so in the chat; with typed chats off nothing changes', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir, { research: () => ({ settings: settings({ typedChats: true }), appControl: false }) });
    const typed = await core.createChat('claude');
    expect(core.chat(typed.id)!.research).toBeUndefined();
    expect(core.chat(typed.id)!.items).toContainEqual({ kind: 'notice', tone: 'info', text: RESEARCH_FALLBACK });
    await core.send(typed.id, 'session');
    expect(lastReply(core.chat(typed.id)!)).toContain('"disallowedTools":["mcp__friedliver-browser"]');

    const plain = makeCore(dir, { research: () => ({ settings: settings(), appControl: true }) });
    const chat = await plain.createChat('claude');
    expect(plain.chat(chat.id)!.research).toBeUndefined();
    await plain.send(chat.id, 'hello');
    expect(lastReply(plain.chat(chat.id)!)).not.toContain('look things up');
  });

  it('off: a typed chat is told not to look things up and its own fetch is refused', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir, { research: () => ({ settings: settings({ typedChats: true, mode: 'off' }), appControl: false }) });
    const typed = await core.createChat('codex');
    expect(core.chat(typed.id)!.research).toBe('off');
    await core.send(typed.id, 'hello');
    expect(lastReply(core.chat(typed.id)!)).toContain('Do not look things up on the web in this chat');
    await core.send(typed.id, 'native-fetch https://example.com/');
    expect(perms(core, typed.id).map((p) => p.auto)).toEqual(['Refused: web research is off']);
  });

  it('a voice chat like a person with research "agent": its own fetch goes to the usual card; files stay refused', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir, { research: () => ({ settings: settings({ mode: 'agent' }), appControl: true }) });
    const voice = await core.createChat('claude', { likeAPerson: true });
    expect(core.chat(voice.id)!.research).toBe('agent');
    await core.send(voice.id, 'hello');
    expect(lastReply(core.chat(voice.id)!)).toContain('you may use your own web search and web fetch');
    await core.send(voice.id, 'session');
    const meta = lastReply(core.chat(voice.id)!);
    expect(meta).toContain('"disallowedTools":["Bash","Read","Edit","MultiEdit","Write","NotebookEdit","Glob","Grep","Agent","Task","mcp__friedliver-browser"]');
    const turn = core.send(voice.id, 'native-fetch https://docs.python.org/3/');
    await waitFor(() => perms(core, voice.id).some((p) => !p.answer));
    const card = perms(core, voice.id).find((p) => !p.answer)!;
    expect(card.auto).toBeUndefined();
    core.answerPermission(card.requestId, card.options.find((o) => o.kind.startsWith('reject'))!.optionId);
    await turn;
  });
});

describe('the stuck note on the next window read, through the bridge', () => {
  const signal = new AbortController().signal;

  function bridge(outcomes: Partial<Record<SystemTool, () => string>>, chat: Partial<ChatView> = {}) {
    const view: ChatView = { id: 'chat-1', agent: 'claude', label: 'Claude', title: 'Task', cwd: os.tmpdir(), createdAt: 0, busy: true, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0, approval: 'full', ...chat };
    let state: AppState = reduce(reduce(EMPTY_STATE, { t: 'created', chat: view }), { t: 'items', chatId: view.id, items: [{ kind: 'user', text: 'Press Save in Notes.', images: [] }] });
    let n = 0;
    const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
    const prepare = async (call: SystemCall): Promise<Prepared> => ({
      tool: call.tool,
      target: 'app:Notes',
      text: `${call.tool} in Notes`,
      summary: `${call.tool} in Notes`,
      risk: 'none',
      run: async () => (outcomes[call.tool] ?? (() => 'Done.'))(),
    });
    const host: ToolHost = {
      get state() {
        return state;
      },
      policy: () => 'ask',
      dispatch: (action) => void (state = reduce(state, action)),
      id: (prefix) => `${prefix}-${++n}`,
      notify: () => {},
      consultation: () => undefined,
      consult: async () => '',
      message: () => {},
      cancel: async () => {},
      system: {
        settings: () => ({ enabled: true, fullAutoAllowed: true, appControl: 'doit', whileIWork: 'pause', secondCheck: 'rules', tools }),
        prepare,
        audit: () => {},
        done: () => {},
      },
    };
    return { requests: new BridgeRequests(host), say: (text: string) => (state = reduce(state, { t: 'items', chatId: view.id, items: [{ kind: 'agent', text }] })) };
  }

  const read = { tool: 'system_ui_read', app: 'Notes' } as const;
  const press = { tool: 'system_ui_act', app: 'Notes', id: '0.1', action: 'press' } as const;

  it('after the same step failed twice the next read starts with the note; the read after that does not', async () => {
    const b = bridge({
      system_ui_act: () => {
        throw new Error('The app did not take it: no element');
      },
      system_ui_read: () => 'Notes: window "Untitled"',
    });
    expect(await b.requests.call('chat-1', read, signal)).not.toContain("FriedLiver's note (not the app's)");
    await expect(b.requests.call('chat-1', press, signal)).rejects.toThrow(/did not take it/);
    await expect(b.requests.call('chat-1', press, signal)).rejects.toThrow(/did not take it/);
    const said = await b.requests.call('chat-1', read, signal);
    expect(said.startsWith(stuckNote('same', 'onScreen'))).toBe(false); // a typed chat researches with its own tools
    expect(said.startsWith(stuckNote('same', 'agent'))).toBe(true);
    expect(said).toContain('Notes: window "Untitled"');
    expect(await b.requests.call('chat-1', read, signal)).not.toContain("FriedLiver's note (not the app's)");
  });

  it('in a chat that looks things up on screen, the agent\'s own "not sure how" gives the on-screen note', async () => {
    const b = bridge({ system_ui_read: () => 'Excel: window "Book1"' }, { research: 'onScreen' });
    b.say("I'm not sure how to freeze the top row in this version.");
    const said = await b.requests.call('chat-1', read, signal);
    expect(said.startsWith(stuckNote('dontKnow', 'onScreen'))).toBe(true);
    expect(said).toContain('the official docs, or the search page, with system_open and its url');
  });
});
