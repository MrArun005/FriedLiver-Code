// What the person asked for and FriedLiver can show is theirs to allow, not refused with no card; a payment or a message whose
// facts cannot be read is still refused (the audit of 2026-12-25).
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { SystemControl, type Exec } from '../src/host/system';
import type { UiNode } from '../src/shared/system';

const APP = 'Google Chrome';
const signal = new AbortController().signal;
function desk(nodes: UiNode[], title = 'Page') {
  const acts: string[] = [];
  const run = async (e: Exec) => {
    const [cmd, , id] = e.args;
    const say = (): object => {
      if (cmd === 'apps') return { apps: [{ name: APP, pid: 7, path: '/x' }], windows: [{ id: 1, pid: 7, app: APP, title }] };
      if (cmd === 'read') return { title, nodes: nodes.filter((n) => id === '-' || n.id === id || n.id.startsWith(`${id}.`)) };
      if (cmd === 'describe') return { role: nodes.find((n) => n.id === id)?.role, name: nodes.find((n) => n.id === id)?.name, dialog: '' };
      if (cmd === 'act') acts.push(e.args.slice(2).join(' '));
      return { ok: true };
    };
    return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say() })}\n` };
  };
  return { nodes, acts, sys: new SystemControl({ platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', run }) };
}
const page = (button: string, ...rest: [string, string, string?][]): UiNode[] => [
  { id: '0', role: 'window', name: 'Page - Google Chrome' },
  { id: '0.1', role: 'text field', name: 'Address and search bar', value: 'club.example/page' },
  { id: '0.2', role: 'web page', name: 'Page' },
  ...rest.map(([role, name, value], i) => ({ id: `0.2.${i}`, role, name, ...(value === undefined ? {} : { value }) })),
  { id: '0.2.90', role: 'button', name: button },
];
const press = (effect?: string): SystemCall => ({ tool: 'system_ui_act', app: APP, id: '0.2.90', action: 'press', ...(effect ? { effect } : {}) }) as SystemCall;

describe('a booking or an order with no sign of money', () => {
  it.each([
    ['Book the room', [['heading', 'Study rooms'], ['text field', 'Name', 'Lee']]],
    ['Reserve a seat', [['heading', 'Reading group'], ['text field', 'Name', 'Lee']]],
    ['Request a free copy', [['heading', 'Library'], ['text field', 'Post code', 'AB1']]],
    ['Save order', [['heading', 'Today'], ['list item', 'Call the bank'], ['list item', 'Water plants']]],
  ] as [string, [string, string, string?][]][])('“%s” is asked for with all the page says, for every effect', async (button, rest) => {
    for (const effect of [undefined, 'reversible', 'irreversible', 'read_only']) {
      const d = desk(page(button, ...rest));
      const p = await d.sys.prepare(press(effect));
      expect(['money', 'send']).toContain(p.risk);
      const shows = (p.shows ?? []).join('\n');
      for (const [, name, value] of rest.filter(([r]) => r !== 'heading')) expect(shows).toContain(value ?? name);
      if (p.risk === 'money') expect(shows).toContain('No price is shown');
      await expect(p.run(signal)).rejects.toThrow(/was not approved/);
      expect(d.acts).toEqual([]);
    }
  });
  it('a yes is void when the page changes after the card', async () => {
    const d = desk(page('Book the room', ['heading', 'Study rooms'], ['text field', 'Name', 'Lee']));
    const p = await d.sys.prepare(press('irreversible'));
    p.authorize!('person');
    d.nodes.push({ id: '0.2.5', role: 'text', name: 'Your card is charged £40' });
    await expect(p.run(signal)).rejects.toThrow(/changed after it was approved|can't read how much/);
    expect(d.acts).toEqual([]);
  });
  it.each([
    ['Book the room', ['text', '£40 a night']], ['Book the room', ['text', 'Your saved card is used']], ['Book the room', ['text', 'Pay at the desk']], ['Book the room', ['text', '40 per person']],
    ['Book the room', ['image', '']], ['Reserve a seat', ['image', 'price list']], ['Save order', ['link', 'Basket']], ['Save order', ['text', 'Total 3 items']], ['Save order', ['text', 'Customer: Acme']], ['Save order', ['text', 'Quantity 40']],
    ['Book now', ['text', 'Rooms']], ['Reserve', ['text', 'Rooms']], ['Place order', ['text', 'Kit']], ['Order now', ['text', 'Kit']], ['Buy the seat', ['text', 'Kit']], ['Pay for the room', ['text', 'Kit']], ['Book the flight', ['text', 'Delhi']], ['Book the room and pay', ['text', 'x']],
  ] as [string, [string, string]][])('“%s” beside %j is never let through unread', async (button, rest) => {
    const d = desk(page(button, rest, ['text field', 'Name', 'Lee']));
    // Refused, or, where an amount is on the page, asked for as the payment it is.
    const p = await d.sys.prepare(press('reversible')).catch((e: Error) => e);
    if (p instanceof Error) expect(p.message).toMatch(/can't read how much it would spend/);
    else {
      expect([p.risk, /£40|40 per/.test(JSON.stringify([p.shows, p.text, p.moneyLine]) + rest[1])]).toEqual(['money', true]);
      expect((p.shows ?? []).join()).not.toContain('No price is shown');
    }
  });
});

describe('a number that may be a price', () => {
  const card = async (...rest: [string, string, string?][]) => desk(page('Book the room', ...rest, ['text field', 'Name', 'Lee'])).sys.prepare(press('reversible')).catch((e: Error) => e);
  it.each([[['cell', 'Rate', '40']], [['button', 'Rate 40']], [['text', 'Rate 40']], [['text', 'Preis 40']], [['document', '']], [['object', '']]] as [[string, string, string?]][])('%j: refused', async (rest) => {
    expect(((await card(rest)) as Error).message).toMatch(/can't read how much it would spend/);
  });
  it.each([[['text', 'GBP40'], 'GBP40'], [['text', 'From 40'], 'From 40'], [['cell', 'Large', '40'], 'Large 40'], [['button', 'Large 40'], 'Large 40'], [['link', 'Week 120'], 'Week 120']] as [[string, string, string?], string][])('%j: never said to have no price, and shown', async (rest, words) => {
    const p = await card(rest);
    if (p instanceof Error) return expect(p.message).toMatch(/can't read how much it would spend/);
    expect(JSON.stringify([p.shows, p.moneyLine]).replace('GBP 40', 'GBP40')).toContain(words);
    expect((p.shows ?? []).join()).not.toContain('No price is shown');
  });
  it.each([[['text', 'Free from 9:00 to 10:30']], [['button', '14']], [['text', 'Quiet, second floor']]] as [[string, string]][])('%j is none', async (rest) => {
    const p = await card(rest);
    expect(p).not.toBeInstanceOf(Error);
    expect((p as { shows: string[] }).shows).toContain('No price is shown that FriedLiver can read.');
  });
  it('what is claimed where a card is asked for is no harmless press', async () => {
    for (const rest of [['text', 'Enter card number'], ['text field', 'Card number', '']] as [string, string, string?][]) {
      const d = desk(page('Claim your free sample', rest));
      const p = await d.sys.prepare(press('reversible')).catch((e: Error) => e);
      if (!(p instanceof Error)) await expect(p.run(signal)).rejects.toThrow(/was not approved/);
      expect(d.acts).toEqual([]);
    }
  });
});

describe('cards that pay, and cards that do not', () => {
  it.each(['Join', 'Claim', 'Redeem', 'Join now', 'Start free trial'])('“%s” beside a bank card is never let go unseen', async (button) => {
    const d = desk(page(button, ['text field', 'Card number', '4242']));
    const p = await d.sys.prepare(press('reversible')).catch((e: Error) => e);
    if (!(p instanceof Error)) await expect(p.run(signal)).rejects.toThrow(/was not approved/);
    expect(d.acts).toEqual([]);
  });
  it.each([['Request item', 'Library card number'], ['Join the library', 'Library card number'], ['Start quiz', 'Student card number']])('“%s” beside “%s” is no payment', async (button, field) => {
    const d = desk(page(button, ['text field', field, '123']));
    expect(await d.sys.prepare(press('reversible')).catch((e: Error) => e)).not.toBeInstanceOf(Error);
  });
  it('a rating, a year and numbered rooms are no price', async () => {
    const rooms = Array.from({ length: 15 }, (_, i) => ['button', `Room ${101 + i}`]) as [string, string][];
    for (const rest of [rooms, [['button', '2000']]] as [string, string][][])
      expect((await desk(page('Book the room', ...rest, ['text field', 'Name', 'Lee'])).sys.prepare(press('reversible'))).shows).toContain('There are numbers here, and FriedLiver cannot tell whether one is a price.');
    expect(await desk(page('Book the room', ['text field', 'Library card number', '123'])).sys.prepare(press('reversible')).catch((e: Error) => e)).not.toBeInstanceOf(Error);
    for (const rest of [[['text', 'Rate 4.5 out of 5']], [['text', '© 2025 Town Library']]] as [string, string][][]) {
      const p = await desk(page('Book the room', ...rest, ['text field', 'Name', 'Lee'])).sys.prepare(press('reversible'));
      expect(p.shows, JSON.stringify(rest[0])).toContain('No price is shown that FriedLiver can read.');
    }
  });
});

describe('the order of a list of things to do', () => {
  const rows = (...names: string[]): [string, string, string?][] => names.flatMap((n) => [['row', '', n], ['text', n]] as [string, string, string?][]);
  it('“Save order” under “Buy bread” and “Pay the rent” gets a card', async () => {
    const p = await desk(page('Save order', ['heading', 'Today'], ...rows('Water plants', 'Buy bread', 'Call the bank', 'Pay the rent'))).sys.prepare(press('reversible'));
    expect(JSON.stringify(p.shows)).toContain('Buy bread');
    await expect(p.run(signal)).rejects.toThrow(/was not approved/);
  });
  it.each([['button', 'Buy bread'], ['text', 'Buy now'], ['text', 'Buy 2 loaves'], ['text', 'Buy bread and pay on delivery'], ['link', 'Basket'], ['text', 'Pay with PayPal'], ['text', 'Total'], ['text', 'Buy tickets']])('beside a %s “%s” it stays refused', async (role, name) => {
    await expect(desk(page('Save order', ['heading', 'Today'], [role, name])).sys.prepare(press('reversible'))).rejects.toThrow(/can't read how much/);
  });
});

describe('a booking in another language', () => {
  const FREE: [string, string][] = [['予約する', '無料ガイドツアーの予約'], ['Verbindlich reservieren', 'Lesesaal reservieren (kostenlos)'], ['Reservar', 'Sala de estudio gratuita'], ['Réserver', 'Salle de lecture gratuite'], ['Prenota', 'Sala studio gratuita'], ['预约', '免费参观'], ['예약하기', '무료 투어'], ['Reserveren', 'Studiezaal'], ['Забронировать', 'Читальный зал'], ['बुक करें', 'निःशुल्क वाचनालय'], ['احجز', 'قاعة مجانية']];
  it.each(FREE)('“%s” where nothing costs gets a card with all the page says', async (button, heading) => {
    const p = await desk(page(button, ['heading', heading], ['text field', 'Name', 'Ken Mori'])).sys.prepare(press('irreversible'));
    expect(JSON.stringify(p.shows)).toContain(heading);
    expect(JSON.stringify(p.shows)).toContain('Ken Mori');
    await expect(p.run(signal)).rejects.toThrow(/was not approved/);
  });
  it.each([['予約する', '参加費 1,000円'], ['予約する', '料金はお問い合わせください'], ['予約する', 'お支払い方法'], ['Reservieren', 'Eintritt 8'], ['Jetzt buchen', 'Preis auf Anfrage'], ['Reservar', 'Precio: 12'], ['Réserver', 'Tarif réduit 6'], ['Prenota', 'Prezzo 15'], ['预订', '票价 80 元'], ['예약하기', '요금 5,000원'], ['बुक करें', 'शुल्क 200 रुपये'], ['احجز', 'السعر 50 ريال'], ['Reservar', 'Pagar en la recepción']])('“%s” beside “%s” stays refused, or shows the sum', async (button, text) => {
    const p = await desk(page(button, ['text', text], ['text field', 'Name', 'Lee'])).sys.prepare(press('reversible')).catch((e: Error) => e);
    if (p instanceof Error) expect(p.message).toMatch(/can't read how much it would spend/);
    else {
      expect([p.risk, !!p.moneyLine]).toEqual(['money', true]);
      expect(JSON.stringify(p.shows)).not.toContain('No price is shown');
    }
  });
});

describe('one chosen file, handed to its site', () => {
  it('“Upload file” sends it, once one is chosen, whatever the agent says of it', async () => {
    for (const effect of ['reversible', 'read_only', undefined]) {
      const d = desk(file('Upload file'));
      const p = await d.sys.prepare(press(effect));
      expect(p.shows, String(effect)).toEqual(expect.arrayContaining(['File: cv.pdf']));
      await expect(p.run(signal), String(effect)).rejects.toThrow(/was not approved/);
      expect(d.acts).toEqual([]);
    }
    // With none chosen it opens the list of files.
    const d = desk(page('Upload file', ['heading', 'Gardener wanted'], ['button', 'Choose File: No file chosen']));
    await (await d.sys.prepare(press('reversible'))).run(signal);
    expect(d.acts).toHaveLength(1);
  });
  it.each([
    [['button', 'Browse… cv.pdf']], [['button', 'Browse…'], ['text', 'cv.pdf']], [['button', 'Choose File', 'cv.pdf']], [['button', 'Choose File'], ['text', 'cv.pdf']], [['button', 'Choose Files: 3 files']],
    [['button', 'ファイルを選択: cv.pdf']], [['button', 'फ़ाइल चुनें: cv.pdf']], [['button', 'Durchsuchen… cv.pdf']], [['button', 'Datei auswählen: cv.pdf']], [['group', 'Drop files here'], ['text', 'cv.pdf']], [['text', 'cv.pdf 120 KB']],
    [['button', 'Choose File: passwords']], [['button', 'Choose File: passwords'], ['button', 'Choose File: No file chosen']], [['button', 'Choose File'], ['text', 'keys.7z']], [['button', 'Choose File: main.c']], [['text', 'Selected file: passwords']],
  ] as [string, string, string?][][])('a chosen file is asked about, however the page names it: %j', async (...box) => {
    for (const button of ['Upload file', 'Upload', 'Upload photo', 'Import', 'Attach'])
      for (const effect of ['reversible', undefined]) {
        const d = desk(page(button, ['heading', 'Gardener wanted'], ...box));
        const p = await d.sys.prepare(press(effect)).catch((e: Error) => e);
        if (!(p instanceof Error)) {
          await expect(p.run(signal), button).rejects.toThrow(/was not approved/);
          expect(JSON.stringify(p.shows), button).toMatch(/cv\.pdf|3 files|passwords|keys\.7z|main\.c/);
        }
        expect(d.acts, button).toEqual([]);
      }
  });
  it.each([[['button', 'Choose File: No file chosen']], [['button', 'Browse…'], ['text', 'No file selected.']], [['button', 'Datei auswählen: Keine ausgewählt']], [['text', 'Add your photo']], [['link', 'report.pdf'], ['row', 'photo.jpg 2 MB']], [['text', 'e.g. photo.jpg'], ['text', 'Up to 10 files']], [['text', 'dana@club.de'], ['button', 'Browse categories']]] as [string, string][][])('with none chosen it only opens the list: %j', async (...box) => {
    const d = desk(page('Upload file', ...box));
    await (await d.sys.prepare(press('reversible'))).run(signal);
    expect(d.acts).toHaveLength(1);
  });
  it('the file is on the card beside a box that is on', async () => {
    const p = await desk(file('Submit the document', ['checkbox', 'Share publicly', 'on'])).sys.prepare(press('irreversible'));
    expect(p.shows).toEqual(expect.arrayContaining(['File: cv.pdf', 'Share publicly: on']));
  });
  const file = (button: string, ...more: [string, string, string?][]) => page(button, ['heading', 'Gardener wanted'], ['button', 'Choose File: cv.pdf'], ...more);
  it.each(['Send CV', 'Submit the document', 'Send file'])('“%s” is asked for with the site and the file', async (button) => {
    const p = await desk(file(button)).sys.prepare(press('irreversible'));
    expect(p.shows).toEqual(expect.arrayContaining([expect.stringContaining('club.example'), 'File: cv.pdf']));
    await expect(p.run(signal)).rejects.toThrow(/was not approved/);
  });
  it('says who it goes to where the page has a field for that', async () => {
    const p = await desk(file('Send CV', ['text field', 'To', 'x@y.example'])).sys.prepare(press('irreversible'));
    expect(p.shows).toEqual(expect.arrayContaining(['To: x@y.example', expect.stringContaining('cv.pdf')]));
  });
  it.each([['Send CV to Dana', []], ['Send message', []], ['Send money', []]] as [string, [string, string, string?][]][])('“%s” with %j stays refused', async (button, more) => {
    await expect(desk(file(button, ...more)).sys.prepare(press('irreversible'))).rejects.toThrow(/can't be approved/);
  });
});
