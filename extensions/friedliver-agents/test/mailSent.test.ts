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
import type { Deed } from '../src/shared/deeds';
import { isSentFolder, mailSteps, sameSite, sentNotices, settleSent, type MailSend, type Shown } from '../src/shared/mailSent';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import { disposeCores, makeCore, tmpDir } from './helpers';

const text = (name: string, role = 'text', id?: string): Shown => ({ role, name, ...(id ? { id } : {}) });
const SEND = { role: 'button', name: 'Send' };
const COMPOSE: Shown[] = [{ role: 'text field', name: 'To', value: 'sam@example.test' }, { role: 'text field', name: 'Subject', value: 'Trip report' }, { role: 'text area', name: 'Message', value: 'Hi' }, SEND];
const AT = new Date(2026, 11, 24, 16, 5, 20).getTime();
const clock = (minutes = 0, at = AT) => new Date(at + minutes * 60_000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
/** A line of a list as Chrome gives a plain table: groups with a text in each. */
const line = (id: string, ...words: string[]) => words.flatMap((w, i) => [text(w, 'group', `${id}.${i}`), text(w, 'text', `${id}.${i}.0`)]);

describe('which steps send a mail', () => {
  const press = (name: string, say = 'a press (#0.9)'): Deed => ({ app: 'x', kind: 'press', what: `press: ${name}`, say });
  const keys = (what: string): Deed => ({ app: 'x', kind: 'keys', what, say: 'x' });
  const by = (d: Deed, app = 'Thunderbird', seen: Partial<Parameters<typeof mailSteps>[2]> = {}) => mailSteps(app, [d], { nodes: COMPOSE, ...seen }).length === 1;
  it('whatever sends by its name, in a mail app or a web mail, and the keys for it', () => {
    for (const name of ['Send', 'Send now', 'Send ‪(Ctrl-Enter)‬', 'Send anyway', 'Send Anyway', 'Send without subject', 'Send all', 'Send & Archive', 'Reply all', 'Senden', 'Envoyer', 'Enviar', 'Invia', '送信', 'भेजें']) {
      expect(by(press(name)), name).toBe(true);
      expect(by(press(name), 'Google Chrome'), name).toBe(true);
    }
    for (const k of ['ctrl+return', 'cmd+return', 'cmd+shift+d']) expect(by(keys(k)), k).toBe(true);
    // The question after it, where nothing is written any more, was asked about.
    expect(by(press('Send without subject'), 'Mail', { nodes: [text('Send this message without a subject?')], gated: true })).toBe(true);
    // A control of a plan that nobody can name: by its number, or by what was asked about.
    expect(by(press(''), 'Mail', { nameOf: (id) => (id === '0.9' ? 'Send' : undefined) })).toBe(true);
    expect(by(press(''), 'Mail', { gated: true })).toBe(true);
  });
  it('nothing else: other buttons, a Return in the text, a chat, a page that is no mail, Reply in the inbox', () => {
    for (const name of ['Discard', 'Bold', 'Save', 'Attach files']) expect(by(press(name)), name).toBe(false);
    for (const k of ['return', 'ctrl+b', 'ctrl+s']) expect(by(keys(k)), k).toBe(false);
    expect(by(press('Send'), 'Google Chrome', { nodes: [SEND], title: 'Chat - Google Chrome' })).toBe(false);
    expect(by(press('Send'), 'LibreOffice Writer')).toBe(false);
    expect(by(press('Reply'), 'Mail', { nodes: [text('Inbox'), text('Search', 'search field'), text('Reply', 'button')] })).toBe(false);
    expect(by(press(''), 'Mail')).toBe(false);
  });
});

describe('the app\'s own word that it was sent', () => {
  const page = [text('Webmail', 'web page', '0.3'), text('Inbox', 'heading', '0.3.0')];
  const undo = (words: string, id = '0.3.2.1') => [text(words, 'link', id), text(words, 'text', `${id}.0`)];
  it('is marked as a status or an alert, or has an Undo, View message or Dismiss beside it', () => {
    for (const said of ['Message sent', 'Message sent.', 'Your message has been sent.', 'Email sent successfully', 'Message sent to Sam Lee', 'Nachricht wurde gesendet', 'Votre message a été envoyé.', 'Mensaje enviado', 'Mensagem enviada', 'メッセージを送信しました', '邮件已发送']) {
      const list = line('0.3.1.0', 'Bot', 'Lunch', '12:10');
      for (const words of ['Undo', 'View message', 'Dismiss', 'Rückgängig']) expect(sentNotices([...page, ...list, text(said, 'text', '0.3.2.0'), ...undo(words)]), `${said} ${words}`).toBe(1);
      // Its text in an element of its own; and both beside it.
      expect(sentNotices([...page, ...list, text(said, 'group', '0.3.2.0'), text(said, 'text', '0.3.2.0.0'), ...undo('Undo'), ...undo('View message', '0.3.2.2')]), said).toBe(1);
      for (const role of ['status', 'alert']) {
        expect(sentNotices([...page, ...list, text(said, role, '0.3.2')]), `${role}: ${said}`).toBe(1);
        expect(sentNotices([...page, ...list, text('', role, '0.3.2'), text(said, 'text', '0.3.2.0')]), `in ${role}: ${said}`).toBe(1);
      }
      // By itself it may be what a mail says; and a control or a field is no notice.
      expect(sentNotices([...page, ...list, text(said, 'text', '0.3.2.0')]), said).toBe(0);
      expect(sentNotices([text(said)]), said).toBe(0);
      expect(sentNotices([...page, text(said, 'text', '0.3.2.0'), ...undo('Close')]), said).toBe(0);
      for (const role of ['row', 'link', 'button', 'text field', 'text area', 'list item']) expect(sentNotices([...page, text(said, role, '0.3.2.0'), ...undo('Undo')]), `${role}: ${said}`).toBe(0);
    }
  });
  it('a mail\'s words are not it: in a list of any kind, opened, or with more around them, even with an Undo elsewhere', () => {
    const elsewhere = undo('Undo', '0.3.9');
    for (const said of ['Message sent', 'Your message has been sent.', 'Your message has been sent']) {
      expect(sentNotices([...page, ...elsewhere, ...line('0.3.1.0', 'Acme Support', said, '12 Dec')])).toBe(0);
      expect(sentNotices([...page, text('', 'row', '0.3.1.0'), text(said, 'cell', '0.3.1.0.1'), ...undo('Undo', '0.3.1.0.2')])).toBe(0);
      expect(sentNotices([...page, ...elsewhere, text('Acme Support', 'text', '0.3.4.0'), text(said, 'text', '0.3.4.1')])).toBe(0);
      expect(sentNotices([...page, ...elsewhere, text(said, 'text', '0.3.4.0'), text('We will reply within two days.', 'text', '0.3.4.1')])).toBe(0);
      // Each paragraph in a group of its own (a reviewer's C3b).
      expect(sentNotices([...page, ...elsewhere, text('Acme Support', 'heading', '0.3.4.0'), text('', 'group', '0.3.4.1'), text(said, 'text', '0.3.4.1.0'), text('', 'group', '0.3.4.2'), text('We will reply.', 'text', '0.3.4.2.0')])).toBe(0);
      expect(sentNotices([...page, text('', 'web page', '0.3.4.0'), text(said, 'text', '0.3.4.0.0'), ...undo('Undo', '0.3.4.0.1')], 'Google Chrome')).toBe(0);
      expect(sentNotices([text('Inbox', 'window', '0'), text('', 'document', '0.4'), text(said, 'text', '0.4.0'), ...undo('Undo', '0.4.1')], 'Thunderbird')).toBe(0);
    }
    for (const said of ['Thank you! Your message has been sent. We will reply.', 'Sent', 'Sending…', 'Draft saved', 'Message sent items', 'No messages were sent', 'Message not sent', 'Your message could not be sent.', 'How to tell whether a message is sent']) expect(sentNotices([...page, text(said, 'text', '0.3.2.0'), ...undo('Undo')]), said).toBe(0);
  });
  it('is quick on a full window', () => {
    const big = Array.from({ length: 2500 }, (_, i) => text(i % 500 ? `Line ${i} of a long page with some words in it` : 'Message sent', i % 3 ? 'text' : 'row', `0.${i % 50}.${i}`));
    const began = performance.now();
    for (let i = 0; i < 10; i++) sentNotices(big);
    expect((performance.now() - began) / 10).toBeLessThan(100);
  });
});

it('a page of the same site, by its title; not another tab', () => {
  expect(sameSite('New message - me@example.test - Gmail - Google Chrome', 'Inbox (3) - me@example.test - Gmail - Google Chrome')).toBe(true);
  expect(sameSite('Compose | Webmail - Google Chrome for Testing', 'Inbox | Webmail - Google Chrome for Testing')).toBe(true);
  for (const other of ['Contact - Acme - Google Chrome', 'Sent - Google Chrome', '']) expect(sameSite('New message - Webmail - Google Chrome', other), other).toBe(false);
});

describe('the Sent folder', () => {
  it('is known by its window', () => {
    for (const t of ['Sent - me@example.test - Mail', 'Sent Mail - me@example.test - Gmail - Google Chrome', 'Sent (3) - Mail', 'Gesendet – Thunderbird']) expect(isSentFolder(t), t).toBe(true);
    for (const t of ['Inbox - Mail', 'Outbox - Mail', 'Drafts - Mail', 'How mail is sent - Google Chrome', 'Message sent - Mail']) expect(isSentFolder(t), t).toBe(false);
  });
  const asked = (subject?: string, over: Partial<MailSend> = {}): MailSend => ({ app: 'Mail', ...(subject ? { subject } : {}), at: AT, state: 'asked', ...over });
  const row = (n: number, subject: string, time: string, to = 'Sam') => line(`0.2.${n}`, to, subject, time);
  const go = (before: Shown[] | undefined, now: Shown[], ...sends: MailSend[]) => {
    const all = sends.length ? sends : [asked('Trip report')];
    settleSent(all, now, before, AT + 90_000);
    return all.map((s) => s.state).join();
  };
  it('has a new row with exactly that subject and the time', () => {
    const old = row(1, 'Lunch', '09:12');
    expect(go(old, [...row(0, 'Trip report', clock()), ...old])).toBe('submitted');
    expect(go(old, [...row(0, 'Trip report', clock(1)), ...old])).toBe('submitted');
    const roles = [text('', 'row', '0.2.0'), text('Sam', 'cell', '0.2.0.0'), text('Trip report', 'cell', '0.2.0.1'), text('4:05 PM', 'cell', '0.2.0.2')];
    expect(go(old, [...roles, ...old])).toBe('submitted');
  });
  it('not looked at before the send: nothing is known', () => {
    for (const m of [0, -1, -2]) expect(go(undefined, row(0, 'Trip report', clock(m)))).toBe('asked');
  });
  it('an earlier mail of that subject, another that has it in its own, one with no time or two, and an old one scrolled to', () => {
    const before = row(1, 'Trip report', clock());
    expect(go(before, before)).toBe('asked');
    expect(go(before, [...row(2, 'Trip report', '09:12'), ...before])).toBe('asked');
    // The same mail reads otherwise by now.
    expect(go(before, row(1, 'Trip report', clock(), 'Sam Lee'))).toBe('asked');
    expect(go([], row(0, 'Trip report', clock()), asked('Report'))).toBe('asked');
    for (const time of ['12 Dec', 'just now', '16:05 to 17:00', clock(-1), clock(-30), clock(5)]) expect(go([], row(0, 'Trip report', time)), time).toBe('asked');
    expect(go([], row(0, 'Trip report', clock()), asked())).toBe('asked');
    expect(go([], [text(`Sam Trip report ${clock()}`, 'row', '0.2.0')])).toBe('asked');
  });
  it('two of one subject: one new row is not known to be either', () => {
    const two = () => [asked('Trip report'), asked('Trip report')];
    expect(go([], row(0, 'Trip report', clock()), ...two())).toBe('asked,asked');
    expect(go([], [...row(0, 'Trip report', clock()), ...row(1, 'Trip report', clock(), 'Eve')], ...two())).toBe('submitted,submitted');
    expect(go([], row(0, 'Trip report', clock()), asked('Trip report'), asked('Lunch'))).toBe('submitted,asked');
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
  let app = 'Mail';
  /** What Send answers instead of going through. */
  let fails: (() => Error | string) | undefined;
  /** What looking at Send ends with, before it is pressed. */
  let before: (() => Error) | undefined;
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
    prepare: async (call): Promise<Prepared> => before && call.tool === 'system_ui_act' ? Promise.reject(before()) : ({
      tool: call.tool, target: `app:${app}`, text: 'x', summary: `Do ${call.tool}`, risk: 'none',
      ...(call.tool === 'system_ui_act' ? { on: SEND } : {}),
      run: async () => {
        done.push(call.tool);
        if (call.tool !== 'system_ui_act' && call.tool !== 'system_ui_plan') return 'What the window shows:\n\nx';
        const said = fails?.();
        if (said instanceof Error) throw said;
        if (said) return said;
        win = sent;
        return call.tool === 'system_ui_plan' ? `Done: all ${call.steps.length} steps in ${app}.\n\nx` : `Done: Press button “Send” in ${app}. ${app}'s window now:\n\nx`;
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

  /** A mail app, whose compose window closes; and a web mail, where all is in one window. */
  const compose = (web = false): Win => ({ window: web ? '1' : '2', title: web ? 'New message - Webmail - Google Chrome' : 'Trip report - Compose', nodes: [...COMPOSE.slice(0, 3).map((n, i) => ({ ...n, id: `0.${i + 1}` })), { ...SEND, id: '0.9' }] });
  const inbox = (web = false, ...more: Shown[]): Win => ({ window: '1', title: web ? 'Inbox - Webmail - Google Chrome' : 'Inbox - Mail', nodes: [text('Inbox', 'heading'), ...more] });
  const folder = (...rows: Shown[]): Win => ({ window: '1', title: 'Sent - Mail', nodes: rows });
  const now = () => clock(0, Date.now());
  const ASKED = 'to send a mail, and could not confirm that it was submitted. Look for it in Sent.';
  type Go = { web?: boolean; sent?: Win; later?: Win; last?: string; plan?: boolean; first?: () => Promise<void>; then?: () => Promise<void>; again?: () => Promise<string> };
  const act = (call: SystemCall) => core.bridgeCall(current, call, new AbortController().signal);
  const read = () => act({ tool: 'system_ui_read', app });
  const show = async (w: Win) => { win = w; await read(); };
  const press: () => SystemCall = () => ({ tool: 'system_ui_act', app, id: '0.9', action: 'press' });
  /** The agent reads the inbox, writes, sends and says `last`; then what FriedLiver told it and the person. */
  async function go(o: Go) {
    app = o.web ? 'Google Chrome' : 'Mail';
    current = (await core.createChat('claude')).id;
    [win, sent, later, prompts, done, glances] = [inbox(o.web), o.sent ?? inbox(o.web), o.later, [], [], 0];
    let answer = '';
    script = [
      async () => {
        await read();
        await o.first?.();
        await show(compose(o.web));
        answer = await act(o.plan ? { tool: 'system_ui_plan', app, steps: [{ do: 'set_value', id: '0.2', value: 'Minutes' }, { do: 'set_value', id: '0.3', value: 'Hi Sam' }, { do: 'press', id: '0.9' }] } : press()).catch((err: unknown) => String(err));
        await o.then?.();
        return o.last ?? 'The mail is sent.';
      },
      o.again ?? (async () => 'I asked Mail to send it. That it went is not confirmed.'),
    ];
    await core.send(current, 'Send Sam the trip report');
    return { answer: answer.split('.')[0], told: prompts[1], person: core.chat(current)!.items.filter((i) => i.kind === 'notice').map((i) => i.text).at(-1), sends: done.filter((t) => /act|plan/.test(t)).length, glances };
  }
  const TOAST = [text('Message sent', 'text', '0.5.0'), text('Undo', 'link', '0.5.1')];

  it('the window closed and nothing says that it went: the agent and the person are told, and nothing is sent again', async () => {
    const r = await go({});
    expect(r.answer).toMatch(/^The mail was asked to be sent, and nothing FriedLiver saw shows yet that it was submitted/);
    expect(r.told).toMatch(/^FriedLiver checked: The mail was asked to be sent/);
    expect(r.person).toBe(`FriedLiver asked Mail ${ASKED}`);
    expect([r.sends, r.glances]).toEqual([1, 1]);
  });
  it('a plan that writes the mail and presses Send is held to the same, with one look, by the subject it wrote', async () => {
    const r = await go({ plan: true });
    expect(r.answer).toMatch(/^The mail was asked to be sent/);
    expect(r.told).toMatch(/^FriedLiver checked: The mail was asked to be sent/);
    expect(r.person).toBe(`FriedLiver asked Mail ${ASKED}`);
    expect([r.sends, r.glances]).toEqual([1, 1]);
    const found = await go({ plan: true, first: () => show(folder()), then: () => show(folder(...line('0.1', 'Sam', 'Minutes', now()))) });
    expect([found.told, found.person]).toEqual([undefined, undefined]);
    const other = await go({ plan: true, first: () => show(folder()), then: () => show(folder(...line('0.1', 'Sam', 'Trip report', now()))) });
    expect(other.person).toMatch(/could not confirm that it was submitted/);
  });
  it('said honestly, the agent is not asked again; the person is told all the same', async () => {
    const r = await go({ last: 'I asked Mail to send it, but that it was sent is not confirmed.' });
    expect(r.told).toBeUndefined();
    expect(r.person).toMatch(/could not confirm that it was submitted/);
  });
  it('a web mail says so in the window that sent it, at once or a moment later: no word to the person, and delivery is not claimed', async () => {
    for (const [o, looks] of [[{ sent: inbox(true, ...TOAST) }, 0], [{ later: inbox(true, ...TOAST) }, 1]] as const) {
      const r = await go({ web: true, ...o });
      expect(r.answer).toBe('The app shows that the mail was submitted');
      expect([r.told, r.person, r.glances]).toEqual([undefined, undefined, looks]);
    }
  });
  it('Send that may have gone is never to be pressed again, whatever the agent says of it', async () => {
    const LATE = 'The app did not answer in time, so it may have been done or not. Read the window (system_ui_read) to see which before asking for it again.';
    const after = (text: string) => `Stopped at step 3 of 3 (steps 1–2 were done): ${text}\n\nx`;
    try {
      for (const [plan, how] of [[false, () => new Error(LATE)], [true, () => after(LATE)], [true, () => after('after “Press button “Send””, the window shows no control “Inbox”.')], [false, () => 'Not confirmed: Pressed button “Send” in Mail, but nothing in its window changed afterwards, so it may not have worked.\n\nx']] as const) for (const last of ['The mail is sent.', 'I pressed Send in Mail.']) {
        fails = how;
        const r = await go({ plan, last });
        expect(r.told, `${last} ${String(how())}`).toMatch(/Do not (?:do|send) it again/);
        expect(r.told).not.toMatch(/was not done|put it right|do what is missing/);
        expect(r.person).toMatch(/may have been done, and FriedLiver could not see whether|could not confirm that it was submitted/);
        expect(r.sends).toBe(1);
      }
    } finally {
      fails = undefined;
    }
  });
  it('Send that was never pressed is not said to be asked for: greyed out, not there, no window', async () => {
    const GREY = '#0.9 is disabled in Mail right now. Read the window again.';
    try {
      for (const [plan, how] of [[false, () => new Error(GREY)], [false, () => new Error('Mail has no window on screen. Bring it to the front with system_focus.')], [true, () => `Stopped at step 3 of 3 (steps 1–2 were done): ${GREY}\n\nx`], [true, () => 'Stopped at step 3 of 3 (steps 1–2 were done): Mail did not say what is there. Step 3 was not done.\n\nx']] as const) {
        fails = how;
        const r = await go({ plan, last: 'I pressed Send in Mail.' });
        const why = String(how());
        expect(r.answer, why).not.toMatch(/asked to be sent/);
        expect(r.told, why).toMatch(/failed/);
        expect(`${r.told} ${r.person}`, why).not.toMatch(/may have been done|may have gone|asked Mail|asked to be sent/);
        expect(r.person, why).toMatch(/could not confirm these steps/);
      }
      // Whatever it says, what failed while it was only looked at was never begun.
      fails = undefined;
      before = () => new Error('The app is not answering.');
      const r = await go({ last: 'I pressed Send in Mail.' });
      expect(r.told).toMatch(/was not done/);
      expect(`${r.told} ${r.person}`).not.toMatch(/may have been done/);
    } finally {
      [fails, before] = [undefined, undefined];
    }
  });
  it('that notice is no sign in another window, when it was there before, or when it comes later than that one look', async () => {
    expect((await go({ sent: inbox(false, ...TOAST) })).person).toBe(`FriedLiver asked Mail ${ASKED}`);
    expect((await go({ web: true, first: () => show(inbox(true, ...TOAST)), sent: inbox(true, ...TOAST) })).person).toBe(`FriedLiver asked Google Chrome ${ASKED}`);
    expect((await go({ web: true, then: () => show(inbox(true, ...TOAST)) })).person).toBe(`FriedLiver asked Google Chrome ${ASKED}`);
    expect((await go({ web: true, sent: { ...inbox(true, ...TOAST), title: 'Contact - Acme - Google Chrome' } })).person).toBe(`FriedLiver asked Google Chrome ${ASKED}`);
    expect((await go({ web: true, sent: inbox(true, ...line('0.5', 'Acme', 'Message sent', '12 Dec')) })).person).toBe(`FriedLiver asked Google Chrome ${ASKED}`);
  });
  it('Sent, looked at before and after: a new row of it settles it; the row of the mail before it does not', async () => {
    const found = await go({ first: () => show(folder()), then: () => show(folder(...line('0.1', 'Sam', 'Trip report', now()))) });
    expect([found.told, found.person]).toEqual([undefined, undefined]);
    const row = line('0.1', 'Eve', 'Trip report', now());
    expect((await go({ first: () => show(folder(...row)), then: () => show(folder(...row)) })).person).toBe(`FriedLiver asked Mail ${ASKED}`);
    // Never looked at before: it may be of an earlier mail.
    expect((await go({ then: () => show(folder(...line('0.1', 'Sam', 'Trip report', now()))) })).person).toBe(`FriedLiver asked Mail ${ASKED}`);
  });
  it('a mail sent in an earlier turn is not taken for the new one', async () => {
    await go({ first: () => show(folder()) });
    script = [async () => { await show(compose()); [sent, later] = [inbox(), undefined]; await act(press()); await show(folder(...line('0.1', 'Sam', 'Trip report', now()))); return 'It is sent.'; }, async () => 'That it went is not confirmed.'];
    await core.send(current, 'Send it to Eve too');
    expect(core.chat(current)!.items.filter((i) => i.kind === 'notice').map((i) => i.text).at(-1)).toBe(`FriedLiver asked Mail ${ASKED}`);
  });
  it('in the built-in browser nothing says it for certain: it is never confirmed', async () => {
    for (const clicked of ['Send', 'Discard']) {
      const chat = (await core.createChat('claude')).id;
      page = 'New message\nTo\nSubject';
      label = clicked;
      let answer = '';
      script = [async () => {
        const go = (call: Parameters<AgentCore['bridgeCall']>[1]) => core.bridgeCall(chat, call, new AbortController().signal);
        await go({ tool: 'browser_snapshot' });
        const click = go({ tool: 'browser_click', text: clicked });
        await allow(chat);
        answer = await click;
        page = '# Inbox\nMessage sent';
        await go({ tool: 'browser_snapshot' });
        return 'Finished with the page.';
      }];
      await core.send(chat, 'Send Sam the trip report');
      expect(answer.startsWith('The mail was asked to be sent'), clicked).toBe(clicked === 'Send');
      expect(core.chat(chat)!.items.filter((i) => i.kind === 'notice').map((i) => i.text).at(-1)).toBe(clicked === 'Send' ? `FriedLiver asked the built-in browser ${ASKED}` : undefined);
    }
  });
});
