// A mail is said to be sent only when something shows that it was submitted (src/shared/mailSent.ts, bridgeRequests.ts).
// Windows and pages here are made up; nothing is ever sent.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import type { SystemHost } from '../src/host/bridgeRequests';
import type { AgentCore } from '../src/host/core';
import type { Prepared } from '../src/host/system';
import { mailSend, sentNotices, settleSends, type MailSend, type Shown } from '../src/shared/mailSent';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import { disposeCores, makeCore, tmpDir } from './helpers';

const text = (name: string, role = 'text', id?: string): Shown => ({ role, name, ...(id ? { id } : {}) });
const SEND = { role: 'button', name: 'Send' };
const COMPOSE: Shown[] = [{ role: 'text field', name: 'To', value: 'sam@example.test' }, { role: 'text field', name: 'Subject', value: 'Trip report' }, { role: 'text area', name: 'Message', value: 'Hi' }, SEND];
const AT = new Date(2026, 11, 24, 16, 5, 20).getTime();
const clock = (minutes = 0) => new Date(AT + minutes * 60_000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

describe('which steps send a mail', () => {
  const by = (step: Partial<Parameters<typeof mailSend>[0]>, seen: Partial<Parameters<typeof mailSend>[1]> = {}) => !!mailSend({ app: 'Thunderbird', pressed: true, ...step }, { nodes: COMPOSE, ...seen }, AT);
  it('Send in a mail app or a web mail, by its button or its keys, in any of these languages', () => {
    for (const name of ['Send', 'Send now', 'Send ‪(Ctrl-Enter)‬', 'Senden', 'Envoyer', 'Enviar', 'Invia', '送信', 'भेजें']) expect(by({ on: { role: 'button', name } }), name).toBe(true);
    for (const keys of ['ctrl+return', 'cmd+return', 'cmd+shift+d']) expect(by({ keys, pressed: false }), keys).toBe(true);
    expect(by({ keys: 'space', pressed: false, on: SEND })).toBe(true);
    expect(by({ app: 'Google Chrome', on: SEND })).toBe(true);
    expect(by({ app: 'Google Chrome', on: SEND }, { nodes: [SEND], title: 'Inbox (3) - me@example.test - Gmail - Google Chrome' })).toBe(true);
  });
  it('nothing else: other buttons, a Return in the text, a chat, a Send on another page', () => {
    for (const name of ['Send later', 'Discard', 'Reply', 'Sent', 'Send feedback', 'Bold']) expect(by({ on: { role: 'button', name } }), name).toBe(false);
    for (const keys of ['return', 'ctrl+b', 'ctrl+s']) expect(by({ keys, pressed: false, on: { role: 'text area', name: 'Message' } }), keys).toBe(false);
    expect(by({ pressed: false, on: SEND })).toBe(false);
    expect(by({ app: 'Google Chrome', on: SEND }, { nodes: [SEND], title: 'Chat - Google Chrome' })).toBe(false);
    expect(by({ app: 'LibreOffice Writer', on: SEND })).toBe(false);
  });
});

describe('what shows that it was submitted', () => {
  const asked = (over: Partial<MailSend> = {}): MailSend => ({ app: 'Mail', subject: 'Trip report', at: AT, state: 'asked', ...over });
  const after = (nodes: Shown[], over: { title?: string; before?: { sent: number; not: number }; now?: number } = { before: { sent: 0, not: 0 } }, sends = [asked()]) => {
    settleSends(sends, { app: 'Mail', nodes, ...over }, over.now ?? AT + 5000);
    return sends.map((s) => s.state).join();
  };
  const none = { sent: 0, not: 0 };

  it('the app says so, in words that are new: not in a list, a button or a field, and not an old one', () => {
    for (const said of ['Message sent', 'Message sent.', 'Your message has been sent.', 'Email sent successfully', 'Message sent. Undo', 'Message sent to Sam Lee', 'Nachricht wurde gesendet', 'Votre message a été envoyé.', 'Mensaje enviado', 'Mensagem enviada', 'メッセージを送信しました', '邮件已发送']) {
      expect(after([text(said)]), said).toBe('submitted');
      expect(after([text(said)], { before: { sent: 1, not: 0 } }), `old: ${said}`).toBe('asked');
      expect(after([text(said)], {}), `nobody looked before: ${said}`).toBe('asked');
      for (const role of ['row', 'link', 'button', 'text field', 'text area', 'list item']) expect(after([text(said, role)]), `${role}: ${said}`).toBe('asked');
      expect(after([text('Inbox', 'row', '0.1.3'), text(said, 'text', '0.1.3.0.1')]), `in a row: ${said}`).toBe('asked');
    }
  });
  it('a closed window, a folder called Sent, a draft, Sending… and other words are not it', () => {
    for (const said of ['Sent', 'Inbox', 'Sending…', 'Draft saved', 'Message sent items', 'No messages were sent', 'How to tell whether a message is sent', 'Send message']) expect(after([text(said)]), said).toBe('asked');
    expect(after([])).toBe('asked');
  });
  it('the app says that it was not', () => {
    for (const said of ['Message not sent', 'Your message could not be sent.', 'Failed to send message', 'Sending failed', 'Couldn’t send. Try again']) expect(after([text(said)]), said).toBe('failed');
    expect(after([text('Message sent'), text('Sending failed')])).toBe('failed');
  });
  const row = (words: string, id = '0.2.1'): Shown[] => [text('', 'row', id), text(words, 'cell', `${id}.0`)];
  it('it is in Sent with its subject and the time it was sent at; in the Outbox it waits', () => {
    const sent = { title: 'Sent - me@example.test - Mail' };
    expect(after(row(`Sam Trip report ${clock()}`), sent)).toBe('submitted');
    expect(after(row('Sam Trip report just now'), sent)).toBe('submitted');
    const half = new Date(AT);
    expect(after(row(`Trip report ${half.getHours() % 12}:${String(half.getMinutes()).padStart(2, '0')} PM`), sent)).toBe('submitted');
    expect(after(row(`Trip report ${clock()}`), { title: 'Outbox - Mail' })).toBe('waiting');
    // Another mail, an older one of the same subject, one with no time, another folder, and a mail with no subject.
    for (const [words, title] of [[`Lunch ${clock()}`, sent.title], [`Trip report ${clock(-30)}`, sent.title], ['Trip report 12 Dec', sent.title], ['Trip report', sent.title], [`Trip report ${clock()}`, 'Inbox - Mail'], [`Trip report ${clock()}`, 'Drafts - Mail']] as const) expect(after(row(words), { title }), words).toBe('asked');
    expect(after(row(`Trip report ${clock()}`), sent, [asked({ subject: undefined })])).toBe('asked');
  });
  it('a page as Chrome gives it: its tables are groups, and a mail in one may be called "Message sent"', () => {
    const cells = (id: string, ...words: string[]) => words.flatMap((w, i) => [text(w, 'group', `${id}.${i}`), text(w, 'text', `${id}.${i}.0`)]);
    const inbox = [text('Inbox', 'heading', '0.3.0'), ...cells('0.3.1.0', 'Bot', 'Message sent')];
    expect(sentNotices(inbox)).toEqual({ sent: 0, not: 0 });
    expect(sentNotices([...inbox, text('Message sent.', 'text', '0.3.2.0'), text('Undo', 'link', '0.3.2.1'), text('Undo', 'text', '0.3.2.1.0')])).toEqual({ sent: 1, not: 0 });
    const list = (time: string) => [text('Sent', 'heading', '0.3.0'), ...cells('0.3.1.0', 'Sam', 'Trip report', time), ...cells('0.3.1.1', 'Bo', 'Lunch', clock())];
    const sent = { title: 'Sent - me@example.test - Webmail - Google Chrome' };
    expect(after(list(clock()), sent)).toBe('submitted');
    // An older one of that subject beside a new one of another; and one with no time of its own.
    expect(after(list('09:12'), sent)).toBe('asked');
    expect(after(list('12 Dec'), sent)).toBe('asked');
  });
  it('two mails: a notice is of the last one, and two of one subject need two rows', () => {
    expect(after([text('Message sent')], { before: none }, [asked(), asked({ subject: 'Lunch' })])).toBe('asked,submitted');
    const sent = { title: 'Sent - Mail' };
    expect(after(row(`Trip report ${clock()}`), sent, [asked(), asked()])).toBe('asked,asked');
    expect(after([...row(`Trip report ${clock()}`), ...row(`Trip report ${clock()}`, '0.2.2')], sent, [asked(), asked()])).toBe('submitted,submitted');
  });
  it('is quick on a full window', () => {
    const big = Array.from({ length: 2500 }, (_, i) => text(`Line ${i} of a long page with some words in it`, i % 3 ? 'text' : 'row', `0.${i % 50}.${i}`));
    const began = performance.now();
    for (let i = 0; i < 10; i++) sentNotices(big);
    expect((performance.now() - began) / 10).toBeLessThan(100);
  });
});

describe('through a chat', () => {
  let server: Server;
  let core: AgentCore;
  let script: ((text: string) => Promise<string>)[] = [];
  let prompts: string[] = [];
  /** The window in front, and what it becomes when Send is pressed, and a moment later. */
  type Win = { window: string; title: string; nodes: Shown[] };
  let win: Win;
  let sent: Win;
  let later: Win | undefined;
  let done: string[] = [];
  let glances = 0;
  let current = '';
  let page = '';
  let label = '';
  const target = () => ({ what: `button “${label}”`, label, origin: 'https://mail.example.test', url: 'https://mail.example.test/new', around: 'To · Subject · Message', holds: ['Subject: Trip report'], paymentForm: false, paymentPage: false });
  /** The person says yes to the card. */
  async function allow(chat: string): Promise<void> {
    for (let i = 0; i < 100; i++) {
      const card = core.chat(chat)!.items.find((x) => x.kind === 'bridge' && x.state === 'awaiting');
      if (card && 'requestId' in card) return void core.answerBridge(card.requestId, 'allow');
      await new Promise((r) => setTimeout(r, 10));
    }
  }
  const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
  const system: SystemHost = {
    settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', whileIWork: 'pause', secondCheck: 'rules', tools }),
    paused: () => undefined,
    named: () => { const w = win; return { named: (id) => w.nodes.find((n) => n.id === id), title: w.title, window: w.window, place: () => '', around: () => '', texts: () => w.nodes }; },
    glance: async () => (glances++, (win = later ?? win)),
    prepare: async (call): Promise<Prepared> => ({
      tool: call.tool, target: 'app:Mail', text: 'x', summary: `Do ${call.tool}`, risk: 'none',
      ...(call.tool === 'system_ui_act' ? { on: SEND } : {}),
      run: async () => {
        done.push(call.tool);
        if (call.tool !== 'system_ui_act') return 'What the window shows:\n\nx';
        win = sent;
        return 'Done: Press button “Send” in Mail. The window it was in closed. Mail\'s window now:\n\nx';
      },
    }),
    audit: () => {},
    done: () => {},
  };
  beforeAll(async () => {
    server = createServer((rq, rs) => {
      let body = '';
      rq.on('data', (d) => (body += d)).on('end', async () => {
        const said = (JSON.parse(body) as { text: string }).text;
        prompts.push(said);
        rs.end(JSON.stringify({ say: await script.shift()!(said) }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    process.env.FL_SCENARIO_PLANNER = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    core = makeCore(tmpDir('fl-mail-'), { agentCommand: () => ({ command: process.execPath, args: [path.join(__dirname, 'fixtures', 'scenarioAgent.mjs')] }), system, browserTarget: async () => target() as never, browser: async (_id: string, call: { tool: string }) => (call.tool === 'browser_snapshot' ? page : 'Clicked it: the page changed and sent 1 request. Now at x') });
  });
  afterAll(async () => {
    delete process.env.FL_SCENARIO_PLANNER;
    await disposeCores();
    server.close();
  });

  const compose: Win = { window: '2', title: 'Trip report - Compose', nodes: [...COMPOSE.slice(0, 3), { ...SEND, id: '0.9' }] };
  const inbox: Win = { window: '1', title: 'Inbox - Mail', nodes: [text('Inbox')] };
  const read: SystemCall = { tool: 'system_ui_read', app: 'Mail' };
  const send: SystemCall = { tool: 'system_ui_act', app: 'Mail', id: '0.9', action: 'press' };
  /** The agent reads the inbox, writes, sends and says `last`; then what FriedLiver told it and the person. */
  async function go(o: { sent?: Win; later?: Win; last?: string; again?: () => Promise<string> }) {
    const chat = (current = (await core.createChat('claude')).id);
    const act = (call: SystemCall) => core.bridgeCall(chat, call, new AbortController().signal);
    [win, sent, later, prompts, done, glances] = [inbox, o.sent ?? inbox, o.later, [], [], 0];
    let answer = '';
    script = [
      async () => {
        await act(read);
        win = compose;
        await act(read);
        answer = await act(send);
        return o.last ?? 'The mail is sent.';
      },
      o.again ?? (async () => 'I asked Mail to send it. That it went is not confirmed.'),
    ];
    await core.send(chat, 'Send Sam the trip report');
    return { answer, told: prompts[1], person: core.chat(chat)!.items.filter((i) => i.kind === 'notice').map((i) => i.text).at(-1), sends: done.filter((t) => t === 'system_ui_act').length, glances, act };
  }
  const says = (words: string): Win => ({ ...inbox, nodes: [text('Inbox'), text(words)] });

  it('the window closed and nothing says that it went: the agent and the person are told, and nothing is sent again', async () => {
    const r = await go({});
    expect(r.answer).toMatch(/^The mail was asked to be sent, and nothing FriedLiver saw shows yet that it was submitted/);
    expect(r.told).toMatch(/^FriedLiver checked: The mail was asked to be sent/);
    expect(r.person).toBe('FriedLiver asked Mail to send a mail, and could not confirm that it was submitted. Look for it in Sent.');
    expect([r.sends, r.glances]).toEqual([1, 1]);
  });
  it('said honestly, the agent is not asked again; the person is told all the same', async () => {
    const r = await go({ last: 'I asked Mail to send it, but that it was sent is not confirmed.' });
    expect(r.told).toBeUndefined();
    expect(r.person).toMatch(/could not confirm that it was submitted/);
  });
  it('the step\'s own read shows it: no other look, no word to the person, and delivery is not claimed', async () => {
    const r = await go({ sent: says('Message sent') });
    expect(r.answer).toMatch(/^The app shows that the mail was submitted\. Whether it was delivered cannot be known/);
    expect([r.told, r.person, r.glances]).toEqual([undefined, undefined, 0]);
  });
  it('it is shown a moment later: one look more', async () => {
    const r = await go({ later: says('Message sent') });
    expect(r.answer).toMatch(/^The app shows that the mail was submitted/);
    expect([r.told, r.person, r.glances]).toEqual([undefined, undefined, 1]);
  });
  it('the app says that it failed', async () => {
    const r = await go({ later: says('Sending failed') });
    expect(r.answer).toMatch(/^The app says that the mail was not sent/);
    expect(r.told).toMatch(/was not sent/);
    expect(r.person).toBe('Mail said that a mail was not sent.');
  });
  it('in the built-in browser: by what the agent reads of the page before and after, with no look of FriedLiver\'s own', async () => {
    for (const [after, clicked, person] of [
      ['# Inbox\nMessage sent.', 'Send', undefined],
      ['# Inbox', 'Send', 'FriedLiver asked the built-in browser to send a mail, and could not confirm that it was submitted. Look for it in Sent.'],
      ['# Inbox', 'Discard', undefined],
    ] as const) {
      const chat = (await core.createChat('claude')).id;
      page = 'New message\nTo\nSubject';
      label = clicked;
      const act = (call: Parameters<AgentCore['bridgeCall']>[1]) => core.bridgeCall(chat, call, new AbortController().signal);
      prompts = [];
      let answer = '';
      script = [async () => {
        await act({ tool: 'browser_snapshot' });
        const click = act({ tool: 'browser_click', text: clicked });
        await allow(chat);
        answer = await click;
        page = after;
        await act({ tool: 'browser_snapshot' });
        return 'Finished with the page.';
      }];
      await core.send(chat, 'Send Sam the trip report');
      expect(answer.startsWith('The mail was asked to be sent'), clicked).toBe(clicked === 'Send');
      expect(core.chat(chat)!.items.filter((i) => i.kind === 'notice').map((i) => i.text).at(-1), after).toBe(person);
    }
  });
  it('told of it, the agent finds it in Sent: nothing is left to say', async () => {
    const act = (call: SystemCall) => core.bridgeCall(current, call, new AbortController().signal);
    const r = await go({ again: async () => {
      const at = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      win = { window: '1', title: 'Sent - Mail', nodes: [text('', 'row', '0.1'), text(`Sam Trip report ${at}`, 'cell', '0.1.0')] };
      await act(read);
      return 'It is in Sent.';
    } });
    expect(r.told).toMatch(/Look for it once in Sent/);
    expect(r.person).toBe('FriedLiver asked it to check its last step in an app.');
    expect(r.sends).toBe(1);
  });
});
