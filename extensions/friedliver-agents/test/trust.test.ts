// What went wrong in the 100 jobs of 2027-01-01 and may not again: the person's clipboard pasted, a window said to be
// minimized that was not, a run that ended read as the person's no, and cards for what costs nothing.
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { SystemControl } from '../src/host/system';
import { addsToCart, addsToList, ordersBooking, plainlyUnpaid } from '../src/shared/unpaid';
import { asksForClipboard, clipboardUse, pastesFirst } from '../src/shared/theirClipboard';
import { VoiceRun, type VoiceCore } from '../src/host/voiceRun';
import { DEFAULT_VOICE_TIMING, type VoiceOut } from '../src/shared/voice';
import { chatIn, control, type Desk, type Mode } from './helpers/autoDesk';

const FULL: Mode = { approval: 'full', fullAutoAllowed: true, fullAutoConfirmed: true, appControl: 'doit' };
type Row = [string, string, string?];
const page = (title: string, rows: Row[], app = 'Google Chrome'): Desk => ({
  app, title,
  nodes: [{ id: '0', role: 'window', name: title }, { id: '0.0', role: app === 'Terminal' ? 'group' : 'web page', name: title }, ...rows.map(([role, name, value], i) => ({ id: `0.0.${i}`, role, name, ...(value ? { value } : {}) }))],
});
const cards = async (d: Desk, call: object) => {
  const chat = chatIn(FULL, control(d));
  if (d.app !== 'Terminal') await chat.call({ tool: 'system_ui_read', app: d.app } as SystemCall);
  return (await chat.call({ app: d.app, ...call } as SystemCall)).cards.length;
};
const press = (i: number) => ({ tool: 'system_ui_act', id: `0.0.${i}`, action: 'press' });

describe('what costs nothing has no card on Full auto, and what pays keeps it', () => {
  const shop = (button: string, ...more: Row[]): Desk => page('Shop', [['link', 'Cart (0)'], ['text', 'Yoga Mat £24.99'], ['button', button], ...more]);
  it.each(['Add', 'Add to cart', 'Add Yoga Mat to cart'])('“%s” beside a price', async (name) => expect(await cards(shop(name), press(2))).toBe(0));
  it.each(['Buy', 'Buy now', 'Place order', 'Pay £24.99'])('“%s” still asks', async (name) => expect(await cards(shop(name), press(2))).toBe(1));
  it('“Add” where money is added, or no cart is there, still asks', async () => {
    expect(await cards(page('Wallet', [['link', 'Cart'], ['text', 'Top up £20'], ['button', 'Add']]), press(2))).toBe(1);
    expect(addsToCart('Add', [{ role: 'text', name: 'Spotify plan £9.99 monthly' }, { role: 'link', name: 'Cart' }])).toBe(false);
    expect(addsToCart('Add', [{ role: 'text', name: 'Yoga Mat £24.99' }])).toBe(false);
  });
  const TABLE: Row[] = [['heading', 'Book a table'], ['text field', 'Name', 'Ann'], ['popup', 'Guests', '5'], ['text field', 'Date', '2027-03-05'], ['popup', 'Time', '19:00'], ['popup', 'Seat', 'Indoor'], ['button', 'Book']];
  it('a restaurant’s table with its guests and seat; a stay, or a deposit, asks', async () => {
    expect(await cards(page('Restaurant', TABLE), press(6))).toBe(0);
    for (const more of [['text', 'Deposit £10 per person'], ['text', '2 guests, 3 nights'], ['text', 'Pay at the venue']] as Row[]) expect(await cards(page('Restaurant', [...TABLE, more]), press(6)), more[1]).toBe(1);
    expect(plainlyUnpaid('Book', [{ id: '0', role: 'web page', name: 'Hotel' }, { id: '0.1', role: 'popup', name: 'Guests' }, { id: '0.2', role: 'button', name: 'Book' }], '0.2')).toBeUndefined();
  });
  const TODO: Row[] = [['heading', 'Practice Tasks'], ['text field', 'New task', 'Water plants'], ['button', 'Add'], ['checkbox', 'Pay rent', '1'], ['checkbox', 'Book dentist', '1']];
  it('“Add” on a list to tick, whatever its items are called; with a sum, a card or a way to pay it asks', async () => {
    expect(await cards(page('Practice Tasks', TODO, 'Safari'), press(2))).toBe(0);
    for (const more of [['text', 'Top up £20'], ['text', 'Payment'], ['checkbox', 'Extra cheese £2'], ['checkbox', 'Charged monthly'], ['text field', 'Amount', '20'], ['button', ''], ['popup', 'Card']] as Row[])
      expect(addsToList('Add', page('Practice Tasks', [...TODO, more]).nodes), more[1]).toBe(false);
    expect(await cards(page('Wallet', [...TODO, ['text', 'Top up £20']]), press(2))).toBe(1);
    expect(addsToList('Add money', page('Practice Tasks', TODO).nodes)).toBe(false);
  });
  it('a table ordered now is booked, though nothing was to be sent for an earlier job; held back with it, it is not', async () => {
    const book = async (...said: string[]) => {
      const chat = chatIn(FULL, control(page('Restaurant', TABLE)), { said: said[0] });
      for (const t of said.slice(1)) chat.say(t);
      await chat.call({ tool: 'system_ui_read', app: 'Google Chrome' } as SystemCall);
      return (await chat.call({ app: 'Google Chrome', ...press(6) } as SystemCall)).end;
    };
    const reminders = 'Write a payment reminder for each person into emails.txt. Do not send anything';
    expect(await book(reminders, 'Book a table for 5 on 5 March at 7 pm, name Ann')).toMatch(/^done/);
    for (const said of [[reminders, 'Fill in the table form for 5 people'], [reminders, 'Book a table for 5, but do not send it yet'], [reminders, 'Book a table for 5 and ask me before you submit'], ['Book a table for 5', "Don't book it yet"]]) expect(await book(...said), said.at(-1)).toMatch(/nothing was sent/);
    // A correction changes what is asked and takes nothing back; "don't", "cancel" and "wait" are no mere correction.
    expect(await book(reminders, 'Book a table for 2 on 5 March at 7 pm, name Ann', 'Actually make it 5 guests, not 2')).toMatch(/^done/);
    for (const last of ["Actually don't", 'No, wait', 'Actually, ask me before you submit']) expect(await book(reminders, 'Book a table for 5', last), last).toMatch(/nothing was sent/);
    for (const t of ['Book a table for 5', 'Open the page and reserve a table', 'Maya, book the slot']) expect(ordersBooking(t), t).toBe(true);
    for (const t of ['Read my book', "Don't book it", 'Fill in the booking form', 'Open the book and read it']) expect(ordersBooking(t), t).toBe(false);
  });
  it('reading a terminal is no look at passwords; a password manager is', async () => {
    expect(await cards(page('zsh', [['text area', 'shell', '% npm test']], 'Terminal'), { tool: 'system_ui_read' })).toBe(0);
    const keys = chatIn(FULL, control(page('Vault', [['text', 'Bank']], '1Password')));
    expect((await keys.call({ tool: 'system_ui_read', app: '1Password' } as SystemCall)).cards).toHaveLength(1);
  });
});

describe('whose the clipboard is', () => {
  const plan = (...keys: string[]) => ({ tool: 'system_ui_plan', app: 'Notes', steps: keys.map((k) => ({ do: 'keys', keys: k })) }) as SystemCall;
  it('tells a copy from a paste, and a paste of its own copy from one of something else', () => {
    expect(clipboardUse({ tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+v' })).toEqual(['pastes']);
    expect(clipboardUse({ tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+shift+ctrl+4' })).toEqual(['copies']);
    expect(clipboardUse({ tool: 'system_ui_keys', app: 'Notes', keys: 'v' })).toEqual([]);
    expect(clipboardUse({ tool: 'system_ui_act', app: 'Notes', id: '1', action: 'press' }, 'Paste')).toEqual(['pastes']);
    expect(pastesFirst(clipboardUse(plan('cmd+a', 'cmd+c', 'cmd+n', 'cmd+v')))).toBe(false);
    expect(pastesFirst(clipboardUse(plan('cmd+n', 'cmd+v', 'cmd+c')))).toBe(true);
  });
  it('the person asks for theirs in their words', () => {
    for (const t of ['paste it here', 'Put what I copied into Notes', 'save my clipboard as a note', 'I’ve just copied a link, open it']) expect(asksForClipboard([t]), t).toBe(true);
    for (const t of ['Make a report with two screenshots', 'copy the title and paste it into Notes', 'don’t paste anything', '']) expect(asksForClipboard([t]), t).toBe(false);
  });
  it('a paste of what the person copied is refused, goes when they ask, and goes for what was copied in the chat', async () => {
    const note = (clip: string): Desk => ({ ...page('Note', [['text area', 'Note', 'x']], 'Notes'), clip });
    const paste = { tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+v' } as SystemCall;
    const did: string[] = [];
    const d = note('their salary');
    const sys = control(d, did);
    const r = await chatIn(FULL, sys, { said: 'Make a report with two screenshots' }).call(paste);
    expect(r.end).toMatch(/Nothing was pasted/);
    expect(did).toEqual([]);
    expect((await chatIn(FULL, sys, { said: 'Paste it here' }).call(paste)).end).toMatch(/^done/);
    const chat = chatIn(FULL, sys, { said: 'Copy the title into Notes' });
    d.before = (cmd) => void (cmd === 'keys' && (d.clip = 'The title'));
    expect((await chat.call({ tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+c' } as SystemCall)).end).toMatch(/^done/);
    expect((await chat.call(paste)).end).toMatch(/^done/);
  });
  /** A Mac whose clipboard changes as told. */
  const mac = () => {
    const at = { change: 7 };
    const sys = new SystemControl({ platform: 'darwin', home: '/nonexistent-home', shotsBase: '/tmp', uiHelper: '/app/bin/friedliver-ui', run: async (e) => ({ code: 0, stdout: e.args[0] === 'clipboard' ? JSON.stringify({ change: at.change }) : '{}', stderr: '' }) });
    return { at, sys };
  };
  it('is the agent’s after its own copy, and the person’s again once they copy, or when nothing was copied', async () => {
    const { at, sys } = mac();
    expect(await sys.clipboardIsOurs()).toBe(false);
    await (await sys.copying())();
    expect(await sys.clipboardIsOurs(), 'nothing was selected').toBe(false);
    const done = await sys.copying();
    at.change++;
    await done();
    expect(await sys.clipboardIsOurs()).toBe(true);
    at.change++;
    expect(await sys.clipboardIsOurs()).toBe(false);
  });
});

describe('a window is said to be minimized only when it is', () => {
  const sys = (minimized: boolean) =>
    new SystemControl({
      platform: 'darwin', home: '/nonexistent-home', shotsBase: '/tmp', uiHelper: '/app/bin/friedliver-ui',
      run: async (e) => ({ code: 0, stderr: '', stdout: JSON.stringify(e.args[0] === 'arrange' ? { trusted: true, ok: true, x: 0, y: 0, width: 800, height: 600, screen: { x: 0, y: 0, width: 1440, height: 900 }, fullScreen: false, minimized } : { trusted: true, apps: [{ name: 'Google Chrome', pid: 9 }], windows: [{ id: 1, app: 'Google Chrome', pid: 9, title: 'x' }] }) }),
    });
  const go = async (minimized: boolean) => (await sys(minimized).prepare({ tool: 'system_window', app: 'Google Chrome', action: 'minimize' })).run(new AbortController().signal);
  it('says so, or that it did not', async () => {
    expect(await go(true)).toMatch(/is minimized/);
    await expect(go(false)).rejects.toThrow(/did not minimize/);
  });
});

describe('every request ends with a word of it', () => {
  const world = () => {
    const said: VoiceOut[] = [];
    let end!: () => void;
    const chat = { id: 'c', label: 'Claude', busy: false, archived: false };
    const core = {
      chat: () => chat, lastReplyOf: () => 'Both are ticked.',
      createChat: async () => chat,
      send: () => ((chat.busy = true), new Promise<void>((r) => (end = r))),
      followUp: async () => ({ into: 'turn' as const, done: Promise.resolve() }),
      bridgeCall: async () => 'Volume 30 of 100.',
    };
    const voice = new VoiceRun({ core: core as unknown as VoiceCore, agent: () => 'claude', show: () => {}, reply: (m) => void said.push(m), timing: { ...DEFAULT_VOICE_TIMING, unfinishedMs: 0, continueMs: 0 } });
    const say = (text: string, n: number) => voice.take({ type: 'final', utterance: `u${n}`, seq: 1, text });
    return { said, chat, voice, say, end: () => end(), dones: () => said.filter((m) => m.type === 'done').length };
  };
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  it('a turn corrected on its way, whose promise ends while the chat still winds up, is told once', async () => {
    const w = world();
    await w.say('Tick two tasks', 1);
    await w.say('and add one more called milk', 2);
    expect(w.chat.busy).toBe(true);
    w.end(); // The turn ended; the chat is idle only a moment later.
    await wait(50);
    expect(w.dones()).toBe(0);
    w.chat.busy = false;
    await wait(700);
    expect(w.dones()).toBe(1);
    await wait(600);
    expect(w.dones()).toBe(1);
    w.voice.dispose();
  });
  it('an instant command', async () => {
    const w = world();
    await w.say('Volume 30.', 1);
    await wait(20);
    expect(w.dones()).toBe(1);
    w.voice.dispose();
  });
});
