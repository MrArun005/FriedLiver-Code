// The agent for OpenAI-compatible models (agent-core openaiAcp.ts), with a stand-in model that answers from a list.
// What small local models do in long tasks: say the next step and stop there, with nothing called.
import http from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import * as acp from '@agentclientprotocol/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { fitHistory, listFiles, openAiAgent, promises, unfounded, withFolder } from '@friedliver/main/agents/openaiAcp';
import { belongs, foldersNamed, meant, notContent, notMeant, unmade } from '@friedliver/main/agents/openaiPaths';

type Answer = { content?: string; tokens?: number; call?: { name: string; args: object } };
const closing: (() => void)[] = [];
afterEach(() => closing.splice(0).forEach((f) => f()));

/** One turn with a model that gives these answers in order (the last one again and again), and what it was sent last. */
async function turn(answers: Answer[], checks = 1) {
  const asked: { role: string; content: string }[][] = [];
  let said = '';
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const sent = JSON.parse(body) as { messages: { role: string; content: string }[] };
      asked.push(sent.messages);
      const a = answers[Math.min(asked.length, answers.length) - 1];
      const tool_calls = a.call ? [{ id: `c${asked.length}`, type: 'function', function: { name: a.call.name, arguments: JSON.stringify(a.call.args) } }] : undefined;
      res.end(JSON.stringify({ choices: [{ message: { content: a.content ?? '', ...(tool_calls ? { tool_calls } : {}) } }], ...(a.tokens ? { usage: { prompt_tokens: 10, completion_tokens: a.tokens } } : {}) }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const toAgent = new TransformStream<Uint8Array, Uint8Array>();
  const toClient = new TransformStream<Uint8Array, Uint8Array>();
  const served = openAiAgent({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, model: 'stand-in', maxSteps: 20, maxTokens: 100, rpm: 0, contextChars: 40_000, checks }).connect(acp.ndJsonStream(toClient.writable, toAgent.readable));
  const reads: string[] = [];
  const writes: string[] = [];
  const conn = acp
    .client({ name: 'test' })
    .onNotification(acp.methods.client.session.update, ({ params }) => {
      const u = params.update;
      if (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text') said += u.content.text;
    })
    .onRequest(acp.methods.client.fs.readTextFile, ({ params }) => (reads.push(params.path), { content: 'text' }))
    .onRequest(acp.methods.client.fs.writeTextFile, ({ params }) => (writes.push(params.path), {}))
    .connect(acp.ndJsonStream(toAgent.writable, toClient.readable));
  closing.push(() => (conn.close(), served.close(), server.closeAllConnections(), server.close()));
  await conn.agent.request(acp.methods.agent.initialize, { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: { fs: { readTextFile: true, writeTextFile: true } } });
  const { sessionId } = await conn.agent.request(acp.methods.agent.session.new, { cwd: process.cwd(), mcpServers: [] });
  const end = await conn.agent.request(acp.methods.agent.session.prompt, { sessionId, prompt: [{ type: 'text', text: 'Read a and b' }] });
  return { end: end.stopReason, requests: asked.length, reads: reads.length, writes, told: asked.at(-1)!.filter((m) => m.role === 'user').map((m) => m.content), answers: asked.at(-1)!.filter((m) => m.role === 'tool').map((m) => m.content), said };
}

const read = (path: string): Answer => ({ call: { name: 'read_file', args: { path } } });

it('a path that is not there is answered with the project folder as it is written; other refusals are left alone', () => {
  expect(withFolder('There is no file or folder at C:\\D/work.', 'D:\\work')).toBe('There is no file or folder at C:\\D/work. The project folder is exactly D:\\work');
  expect(withFolder('The user did not allow this.', 'D:\\work')).toBe('The user did not allow this.');
});

describe('a model that says it did what no tool did', () => {
  it('is told so, and when it goes on saying it the person is told', async () => {
    const r = await turn([read('a'), { content: 'All changes have been made and the file has been saved.' }]);
    expect(r).toMatchObject({ end: 'end_turn', requests: 5 });
    expect(r.told[1]).toMatch(/no tool that ran in this conversation did that.*\nThe user asked: Read a and b/s);
    expect(r.said).toMatch(/nothing was saved here.*not finished/s);
  });

  it('is held against the tools that went through', () => {
    // As answered in the use cases of 2026-12-28.
    expect(unfounded('The task is complete. The opening hours have been copied into a text file named `hours.txt`.', ['system_open', 'system_ui_read'])).toBe('copied');
    expect(unfounded('The typo has been corrected to "writing". The file has been saved in Notepad.', ['system_open', 'system_ui_read', 'system_ui_act:set_value'])).toBe('saved');
    expect(unfounded('I have saved the file.', ['read_file'])).toBe('saved');
    expect(unfounded('The file has been saved.', ['system_ui_type', 'system_ui_keys'])).toBeUndefined();
    expect(unfounded('I have saved report.txt.', ['read_file', 'write_file'])).toBeUndefined();
    for (const t of ['The file has not been saved.', 'It could not be moved.', 'The page says 18:00.', 'Once the file has been saved, I can send it.', 'The opening hours are 8 to 18.', 'I opened the folder.']) expect(unfounded(t, ['system_ui_read']), t).toBeUndefined();
  });
});

describe('list_files', () => {
  it('names the files of a project folder, and nothing outside it', async () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'fl-list-'));
    mkdirSync(path.join(cwd, 'notes/old'), { recursive: true });
    for (const f of ['a.csv', 'notes/boat.txt', 'notes/old/b.txt', '.secret']) writeFileSync(path.join(cwd, f), 'x');
    expect((await listFiles(cwd, '.')).split('\n').slice(1)).toEqual(['a.csv', 'notes/', 'notes/boat.txt', 'notes/old/', 'notes/old/b.txt']);
    expect(await listFiles(cwd, path.join(cwd, 'notes', 'old'))).toMatch(/\nb\.txt$/);
    await expect(listFiles(cwd, '..')).rejects.toThrow(/outside the project folder/);
    await expect(listFiles(cwd, os.homedir())).rejects.toThrow(/outside the project folder/);
    await expect(listFiles(cwd, 'none')).rejects.toThrow(/no folder at/);
  });
});

describe('a conversation longer than the model can take', () => {
  const step = (n: number, size: number) => [
    { role: 'assistant' as const, content: '', tool_calls: [{ id: `c${n}`, type: 'function' as const, function: { name: 'system_ui_read', arguments: '{}' } }] },
    { role: 'tool' as const, tool_call_id: `c${n}`, content: `window ${n} ${'x'.repeat(size)}` },
  ];
  const long = (steps: number, size: number) => [{ role: 'system' as const, content: 'You are…' }, { role: 'user' as const, content: 'Fill in the form at /form' }, ...Array.from({ length: steps }, (_, i) => step(i, size)).flat()];
  const total = (m: object[]) => m.slice(1).reduce((n, x) => n + JSON.stringify(x).length, 0);

  it('keeps what the person asked and the newest window, whatever else has to go', () => {
    // One big window read was enough to lose the request (the long tasks, 2026-12-28).
    for (const [steps, size, budget] of [[1, 6000, 5000], [2, 6000, 7200], [6, 6000, 7200], [60, 300, 7200], [200, 10, 7200]]) {
      const m = long(steps, size);
      fitHistory(m, budget);
      const label = `${steps} steps of ${size}`;
      expect(total(m), label).toBeLessThanOrEqual(budget);
      expect(m.filter((x) => x.role === 'user').map((x) => x.content), label).toEqual(['Fill in the form at /form']);
      expect(m.at(-1)!.content, label).toMatch(new RegExp(`^window ${steps - 1} x{8}`));
      // Each result still follows its call.
      m.forEach((x, i) => x.role === 'tool' && expect(m[i - 1], label).toMatchObject({ role: 'assistant', tool_calls: [{ id: x.tool_call_id }] }));
    }
  });

  it('is left alone while it fits, and after it is shortened stays the same for some steps', () => {
    const m = long(3, 1000);
    const before = JSON.stringify(m);
    fitHistory(m, 9000);
    expect(JSON.stringify(m)).toBe(before);
    const n = long(6, 1500);
    fitHistory(n, 9000);
    const cut = JSON.stringify(n);
    fitHistory(n, 9000);
    expect(JSON.stringify(n)).toBe(cut);
    expect(total(n)).toBeLessThan(6500);
  });

  it('of several requests, the last is the one that must stay', () => {
    const m = [...long(4, 3000), { role: 'user' as const, content: 'Now send it' }, ...step(9, 3000), { role: 'user' as const, content: '[FriedLiver] Before you finish…' }];
    fitHistory(m, 4000);
    expect(m.some((x) => x.content === 'Now send it')).toBe(true);
    expect(total(m)).toBeLessThanOrEqual(4000);
  });
});

describe('a model that asks the same thing over and over', () => {
  it('is told the answer has not changed, is not run again until it does something else, and goes on', async () => {
    const r = await turn([read('a'), read('a'), read('a'), read('a'), read('a'), read('b'), { content: 'Both are read.' }]);
    expect(r).toMatchObject({ end: 'end_turn', reads: 5, requests: 8 });
    expect(r.answers.filter((x) => /nothing has changed/.test(x))).toHaveLength(3);
  });

  it('never gets on: the turn ends and says the task is not finished', async () => {
    const r = await turn([read('a')]);
    expect(r).toMatchObject({ end: 'end_turn', reads: 4, requests: 8 });
    expect(r.said).toMatch(/kept repeating the same step.*not finished/);
  });
});

describe('a model that says what it will do and calls nothing', () => {
  it('is told nothing happened, and goes on when it then calls the tool', async () => {
    const r = await turn([read('a'), { content: 'I will read b.' }, { content: "Let's read b now." }, read('b'), { content: 'Both are read.' }]);
    expect(r).toMatchObject({ end: 'end_turn', reads: 2, requests: 5 });
    expect(r.told[1]).toMatch(/Before you finish/);
    expect(r.told[2]).toMatch(/called no tool, so nothing has happened/);
  });

  it('is asked three times at most, and never once checks are off', async () => {
    // The call, the check, then three times.
    expect(await turn([read('a'), { content: 'I will read b.' }])).toMatchObject({ end: 'end_turn', requests: 6 });
    expect(await turn([read('a'), { content: 'I will read b.' }], 0)).toMatchObject({ end: 'end_turn', requests: 2 });
  });

  it('is told again what was asked, and an empty answer is never called done', async () => {
    const r = await turn([read('a'), { content: 'I will read b.' }, { content: '' }]);
    expect(r.told[1]).toMatch(/Before you finish.*\nThe user asked: Read a and b$/s);
    expect(r.said).toMatch(/cannot say that everything you asked is done/);
    expect(r.said).not.toMatch(/Done/);
  });

  it('a reply that was written and never arrived is asked for again, twice at most', async () => {
    const r = await turn([{ content: '', tokens: 90 }, read('a'), { content: 'It is done.' }]);
    expect(r).toMatchObject({ end: 'end_turn', reads: 1, requests: 4 });
    expect(r.told[1]).toMatch(/Nothing of your last reply arrived.*\nThe user asked: Read a and b$/s);
    expect((await turn([{ content: '', tokens: 100 }, read('a'), { content: 'It is done.' }])).told[1]).toMatch(/too long and was cut off/);
    const never = await turn([{ content: '', tokens: 90 }]);
    expect(never).toMatchObject({ end: 'end_turn', requests: 3 });
    expect(never.said).toBe('I have no answer to that.');
  });

  it('a plain summary ends the turn', async () => {
    expect(await turn([read('a'), { content: 'It is done.' }])).toMatchObject({ requests: 3 });
    // As answered in the long tasks, and answers that only sound like it.
    for (const t of ['I will open Excel to start working on the CSV file.', "The page is loading. Let's wait for it to finish before proceeding.", 'Let me try again with the correct tool call.']) expect(promises(t), t).toBe(true);
    expect(promises('Reading it with system_ui_read, app “notepad++.exe”.', ['system_ui_read'])).toBe(true);
    for (const t of ['The file is saved. Let me know if you want more.', 'I will not pay for it: the order waits at the last button.', 'Done: 12 files are in four folders.']) expect(promises(t, ['system_ui_read']), t).toBe(false);
  });
});

it('an empty file is no copy, and a command is not written as text', () => {
  expect(notContent('/a/budget-backup.csv', '', 'Make a backup copy of budget.csv first')).toMatch(/system_files/);
  expect(notContent('/a/new.txt', '', 'Make an empty copy of the form')).toBeUndefined();
  expect(notContent('/a/new.txt', '', 'Make new.txt')).toBeUndefined();
  expect(notContent('/a/budget-backup.csv', 'a,b\n', 'Make a backup copy of budget.csv')).toBeUndefined();
  expect(notContent('/a/all.txt', '$(cat a.txt b.txt)', 'Join them')).toMatch(/not run here/);
  expect(notContent('/a/run.sh', 'x=$(cat a.txt)', 'Write a script')).toBeUndefined();
  expect(notContent('/a/bill.txt', 'Total: $(12.50)', 'Write it')).toBeUndefined();
});

it('a file that is there is read before it is written over', async () => {
  const write: Answer = { call: { name: 'write_file', args: { path: 'package.json', content: 'x' } } };
  const r = await turn([write, read('package.json'), write, { content: 'It is written.' }], 0);
  expect(r.answers[0]).toMatch(/Not written: .*package\.json is already there/);
  expect(r.answers[2]).toMatch(/^Saved /);
  expect(r.writes).toEqual([path.resolve('package.json')]);
});

describe('which file is meant', () => {
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'fl-meant-'));
  const work = path.join(cwd, 'work');
  mkdirSync(path.join(work, 'drafts'), { recursive: true });
  writeFileSync(path.join(work, 'todo.txt'), 'buy stamps');

  it('a name without its folder is looked for where the person said, and where it was just listed', () => {
    expect(foldersNamed(`Add a line to todo.txt in ${work}. Thanks`)).toEqual([work]);
    expect(foldersNamed(`Open ${path.join(work, 'todo.txt')}, then https://example.com/work/x`)).toEqual([work]);
    for (const asked of ['todo.txt', path.join(cwd, 'todo.txt')]) expect(meant(asked, cwd, [work])).toBe(path.join(work, 'todo.txt'));
    expect(meant('other.txt', cwd, [work])).toBe('other.txt');
    expect(meant('work/todo.txt', cwd, [])).toBe(path.join(work, 'todo.txt'));
  });

  it('a file said to be saved and nowhere there is named; a new one goes in the folder the person named', () => {
    const words = `Save the hours in hours.txt in ${work}, like todo.txt.`;
    expect(unmade(`The hours have been saved to ${path.join(work, 'hours.txt')}.`, words, cwd, [work])).toBe('hours.txt');
    expect(unmade('The titles are written to hours.txt in the folder.', words, cwd, [work])).toBe('hours.txt');
    expect(unmade('I saved todo.txt. hours.txt could not be saved.', words, cwd, [work])).toBeUndefined();
    expect(unmade('I saved other.txt.', words, cwd, [work])).toBeUndefined();
    expect(belongs(path.join(cwd, 'hours.txt'), words, cwd)).toBe(path.join(work, 'hours.txt'));
    expect(belongs(path.join(work, 'hours.txt'), words, cwd)).toBeUndefined();
    expect(belongs(path.join(cwd, 'notes.txt'), words, cwd)).toBeUndefined();
  });

  it('what was only looked at was not unticked; a folder made is not a file moved', () => {
    expect(unfounded('The marketing preference was unchecked.', ['system_ui_read'])).toBe('unchecked');
    expect(unfounded('I found the file and moved it into big.', ['list_files', 'system_files:create_folder'])).toBe('moved');
    expect(unfounded('I found the file and moved it into big.', ['system_files:create_folder', 'system_files'])).toBeUndefined();
  });

  it('the folder to look in is not itself binned, moved or zipped; what nobody wanted gone is not binned', () => {
    const words = `Put the drafts folder in ${work} in the bin please.`;
    for (const action of ['trash', 'zip', 'move']) expect(notMeant({ action, path: work }, words, cwd), action).toMatch(/look IN/);
    expect(notMeant({ action: 'trash', paths: [path.join(work, 'drafts')] }, words, cwd)).toBeUndefined();
    expect(notMeant({ action: 'trash', path: work }, `Delete ${work} please.`, cwd)).toBeUndefined();
    expect(notMeant({ action: 'trash', path: cwd }, 'Delete the drafts please.', cwd)).toMatch(/project folder itself/);
    expect(notMeant({ action: 'trash', path: path.join(work, 'drafts') }, 'Close all the folder windows please.', cwd)).toMatch(/did not ask/);
    expect(notMeant({ action: 'trash', path: path.join(work, 'drafts') }, 'Borra los borradores', cwd)).toBeUndefined();
    expect(notMeant({ action: 'list', path: work }, words, cwd)).toBeUndefined();
  });
});
