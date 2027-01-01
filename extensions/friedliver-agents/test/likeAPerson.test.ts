// "Maya uses the computer like you" (friedliver.voice.mode "likeAPerson"): a chat voice starts is told to work only on
// the screen and to look things up in the official docs there, Claude's own off-screen tools are disallowed, and every
// agent's off-screen requests (files, commands, the web) are refused before any card. Typed chats are as before. Run
// against the Demo agent, which echoes what it is sent and asks for its own tools the way real agents do.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { lastReply, type Item } from '../src/shared/model';
import { CLAUDE_LIKE_A_PERSON_META, claudeOptionsFor } from '../src/shared/session';
import { LIKE_A_PERSON_BRIEF } from '../src/shared/system';
import { BACK_TO, LOOKING_UP, OFF_SCREEN_AUTO, friedLiverScreenToolName, lookupChip, ownAppTool, ownLookUp, screenTool, voiceModeOf } from '../src/shared/likeAPerson';
import { offScreenTools } from '../src/bridge/mcp';
import { disposeCores, gitRepo, makeCore } from './helpers';

afterEach(disposeCores);

const perms = (core: ReturnType<typeof makeCore>, chatId: string) => core.chat(chatId)!.items.filter((i): i is Extract<Item, { kind: 'permission' }> => i.kind === 'permission');

describe('the setting and what a like-a-person chat keeps', () => {
  it('is like a person unless it says agent', () => {
    expect(voiceModeOf(undefined)).toBe('likeAPerson');
    expect(voiceModeOf('likeAPerson')).toBe('likeAPerson');
    expect(voiceModeOf('nonsense')).toBe('likeAPerson');
    expect(voiceModeOf('agent')).toBe('agent');
  });

  it('keeps the screen tools and its progress notes, and is offered nothing else of FriedLiver\'s', () => {
    expect(screenTool('system_ui_read')).toBe(true);
    expect(screenTool('system_open')).toBe(true);
    expect(screenTool('task_checkpoint')).toBe(true);
    for (const t of ['index_search', 'browser_click', 'browser_type', 'ask_agent', 'send_to_chat', 'read_chat', 'remember', 'list_chats']) expect(screenTool(t), t).toBe(false);
    const off = offScreenTools();
    expect(off).toEqual(expect.arrayContaining(['index_search', 'browser_click', 'ask_agent', 'remember']));
    // Every system_* tool is kept.
    expect(off.filter((t) => t.startsWith('system_'))).toEqual([]);
    expect(off).not.toContain('task_checkpoint');
    // However an agent prefixes FriedLiver's tools, they are FriedLiver's; a tool of the same name elsewhere is not.
    // Without the agent's own card only those App control asks about itself, by the exact name.
    expect(ownAppTool('mcp__friedliver__system_ui_plan')).toBe(true);
    for (const t of ['browser_open', 'task_checkpoint']) expect(ownLookUp(`mcp__friedliver__${t}`), t).toBe(true);
    for (const t of ['mcp__friedliver__browser_click', 'mcp__other__browser_open', undefined]) expect(ownLookUp(t), t).toBe(false);
    for (const n of ['mcp__friedliver-browser__system_open', 'mcp__friedliver2__system_open', 'mcp__friedliver__ask_agent', 'mcp__friedliver__browser_open', 'Bash', undefined]) expect(ownAppTool(n), n).toBe(false);
    expect(friedLiverScreenToolName('mcp__friedliver__system_open')).toBe(true);
    expect(friedLiverScreenToolName('friedliver.system_ui_read')).toBe(true);
    expect(friedLiverScreenToolName('mcp__other__system_open')).toBe(false);
    expect(friedLiverScreenToolName('Bash')).toBe(false);
    expect(friedLiverScreenToolName(undefined)).toBe(false);
    // Where only the title is known, a title that names the tool and FriedLiver.
    expect(friedLiverScreenToolName(undefined, 'system_ui_read (friedliver MCP Server)')).toBe(true);
    expect(friedLiverScreenToolName(undefined, 'Read README.md')).toBe(false);
    expect(friedLiverScreenToolName(undefined, 'friedliver index_search')).toBe(false);
  });

  it('starts Claude without the plugins, hooks and connectors set up for code; a typed chat keeps them', () => {
    expect(claudeOptionsFor(true, 'onScreen').claudeCode.options).toMatchObject({ skills: [], strictMcpConfig: true, settings: { disableAllHooks: true }, effort: 'low' });
    expect(Object.keys(claudeOptionsFor(false, 'onScreen').claudeCode.options)).toEqual(['disallowedTools']);
  });

  it('turns off Claude\'s own tools that act off the screen by name, keeping its MCP tools', () => {
    const { disallowedTools } = CLAUDE_LIKE_A_PERSON_META.claudeCode.options;
    expect(disallowedTools).toEqual(expect.arrayContaining(['WebSearch', 'WebFetch', 'Bash', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep', 'Agent', 'Task']));
    // No `tools: []`: that is all of the built-in tools, and nothing here may take FriedLiver's away.
    expect('tools' in CLAUDE_LIKE_A_PERSON_META.claudeCode.options).toBe(false);
  });

  it('the brief says to stay on screen, how to look things up in the official docs, and the notes the orb shows', () => {
    expect(LIKE_A_PERSON_BRIEF).toMatch(/only through what is on the screen/);
    expect(LIKE_A_PERSON_BRIEF).toMatch(/Never use your own web search, web fetch, shell or terminal, file reading or writing, or sub-agents/);
    expect(LIKE_A_PERSON_BRIEF).toMatch(/official documentation or the official site, the vendor's own domain first, with browser_open/);
    expect(LIKE_A_PERSON_BRIEF).toContain('system_ui_read');
    expect(LIKE_A_PERSON_BRIEF).toContain(`"${LOOKING_UP} <site>"`);
    expect(LIKE_A_PERSON_BRIEF).toContain(`"${BACK_TO} <that step>"`);
    expect(LIKE_A_PERSON_BRIEF).toMatch(/continue from that step/);
    expect(LIKE_A_PERSON_BRIEF).toMatch(/Voice: Mode to "agent"/);
  });
});

describe('the orb\'s chip from the look-up notes', () => {
  const note = (done: string, at = 1) => ({ done, evidence: 'seen', at });

  it('says where it looks something up, then what it went back to, from the latest such note', () => {
    expect(lookupChip(undefined)).toBeUndefined();
    expect(lookupChip([note('Entered 42.10 in Total')])).toBeUndefined();
    expect(lookupChip([note('Looking it up: support.microsoft.com')])).toBe('Looking it up in support.microsoft.com…');
    expect(lookupChip([note('Looking it up: support.microsoft.com'), note('Opened Format Cells')])).toBe('Looking it up in support.microsoft.com…');
    expect(lookupChip([note('Looking it up: support.microsoft.com'), note('Back to: set the column width')])).toBe('Back to set the column width');
    expect(lookupChip([note('back to: x'), note('looking it up: docs.python.org')])).toBe('Looking it up in docs.python.org…');
    // A note that names nothing says nothing; a long one is cut to a chip's length.
    expect(lookupChip([note('Looking it up:   ')])).toBeUndefined();
    expect(lookupChip([note(`Back to: ${'x'.repeat(200)}`)])!.length).toBe('Back to '.length + 80);
  });
});

describe('a chat voice started like a person, against the Demo agent', () => {
  it('is told before its first request, with Claude\'s off-screen tools disallowed; a typed chat is as before', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir);
    const voice = await core.createChat('claude', { likeAPerson: true });
    expect(core.chat(voice.id)!.likeAPerson).toBe(true);
    await core.send(voice.id, 'hello');
    expect(lastReply(core.chat(voice.id)!)).toContain('Maya, who uses this computer the way the person does');
    await core.send(voice.id, 'session');
    const meta = lastReply(core.chat(voice.id)!);
    expect(meta).toContain('"disallowedTools":["Bash","Read","Edit","MultiEdit","Write","NotebookEdit","Glob","Grep","WebFetch","WebSearch","Agent","Task","mcp__friedliver-browser"]');
    expect(meta).not.toContain('"tools":[]');

    const typed = await core.createChat('claude');
    expect(core.chat(typed.id)!.likeAPerson).toBeUndefined();
    await core.send(typed.id, 'hello');
    expect(lastReply(core.chat(typed.id)!)).not.toContain('Maya');
    await core.send(typed.id, 'session');
    expect(lastReply(core.chat(typed.id)!)).toContain('"disallowedTools":["mcp__friedliver-browser"]');
  });

  it('another agent gets the brief and no Claude options', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir);
    const voice = await core.createChat('codex', { likeAPerson: true });
    await core.send(voice.id, 'hello');
    expect(lastReply(core.chat(voice.id)!)).toContain('only through what is on the screen');
    await core.send(voice.id, 'session');
    expect(lastReply(core.chat(voice.id)!)).not.toContain('disallowedTools');
  });

  it('refuses the agent\'s own web fetch, reading, commands and edits without a card, and says why in the chat', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir);
    const voice = await core.createChat('codex', { likeAPerson: true });
    await core.send(voice.id, 'native-fetch https://docs.python.org/3/');
    expect(lastReply(core.chat(voice.id)!)).toBe('Not allowed to fetch https://docs.python.org/3/.');
    await core.send(voice.id, `native-read ${path.join(dir, 'README.md')}`);
    expect(lastReply(core.chat(voice.id)!)).toMatch(/^Not allowed to read /);
    await core.send(voice.id, `native-perm execute ${JSON.stringify({ command: 'ls' })}`);
    expect(lastReply(core.chat(voice.id)!)).toBe('Not allowed.');
    await core.send(voice.id, 'edit notes.txt');
    expect(lastReply(core.chat(voice.id)!)).toBe('Skipped the edit.');
    expect(existsSync(path.join(dir, 'notes.txt'))).toBe(false);
    expect(core.decisions()).toEqual([]);
    const refused = perms(core, voice.id);
    expect(refused).toHaveLength(4);
    expect(refused.map((p) => p.auto)).toEqual([OFF_SCREEN_AUTO, OFF_SCREEN_AUTO, OFF_SCREEN_AUTO, OFF_SCREEN_AUTO]);
    expect(refused.every((p) => p.options.find((o) => o.name === p.answer)?.kind.startsWith('reject'))).toBe(true);
  });

  it('on Full auto, where the agent asks nothing, a write through FriedLiver is still refused', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir);
    const voice = await core.createChat('codex', { likeAPerson: true, approval: 'full' });
    await core.send(voice.id, 'edit notes.txt').catch(() => {});
    expect(existsSync(path.join(dir, 'notes.txt'))).toBe(false);
    // A typed chat on Full auto writes it, as before.
    const typed = await core.createChat('codex', { approval: 'full' });
    await core.send(typed.id, 'edit notes.txt');
    expect(existsSync(path.join(dir, 'notes.txt'))).toBe(true);
  });

  it('with hands-free on too, it is told both, like a person first', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir);
    const voice = await core.createChat('claude', { likeAPerson: true });
    await core.startHandsFree(voice.id);
    await core.send(voice.id, 'hello');
    const said = lastReply(core.chat(voice.id)!);
    expect(said).toContain('only through what is on the screen');
    expect(said).toContain('the person is hands-free');
    expect(said.indexOf('only through what is on the screen')).toBeLessThan(said.indexOf('the person is hands-free'));
  });

  it('hands-free: the window in front goes along with the first words; not in another chat, nor when it cannot be read', async () => {
    const core = makeCore(await gitRepo());
    const calls: string[] = [];
    let screen = 'Mousepad — Untitled\n#0 window "Untitled"\n  #0.1 text area (focused)';
    core.bridgeCall = async (_id, call) => {
      calls.push(call.tool === 'system_ui_read' ? `read ${call.app}` : call.tool);
      if (call.tool === 'system_apps') return `{"running":[],"windows":[{"id":1,"app":"FriedLiver"},{"id":2,"app":"Mousepad"},{"id":3,"app":"Files"}]}`;
      if (!screen) throw new Error('The user did not allow this.');
      return screen;
    };
    const asked = async (handsFree: boolean, front?: string) => {
      const chat = await core.createChat('claude', { likeAPerson: true });
      if (handsFree) await core.startHandsFree(chat.id);
      calls.length = 0;
      await core.lookFirst(chat.id, front);
      await core.send(chat.id, 'write a list');
      return lastReply(core.chat(chat.id)!);
    };
    expect(await asked(true)).toContain('#0.1 text area (focused)');
    expect(calls).toEqual(['system_apps', 'read Mousepad']);
    expect(await asked(true, 'notepad')).toContain('already read for you');
    expect(calls).toEqual(['read notepad']);
    expect(await asked(false)).not.toContain('already read for you');
    expect(calls).toEqual([]);
    screen = '';
    expect(await asked(true)).not.toContain('already read for you');
  });

  it('a read-only chat stays read-only, never like a person', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir);
    const ro = await core.createChat('claude', { readOnly: true, likeAPerson: true });
    expect(core.chat(ro.id)!.likeAPerson).toBeUndefined();
  });
});
