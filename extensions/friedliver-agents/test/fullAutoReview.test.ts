// What the review of the Full auto rule found (round 51), by kind: work that is lost, commands, boxes with no name, pasting,
// what the person forbade, what is said to have gone out. Through the real acting layer and the real approvals.
import { describe, expect, it } from 'vitest';
import type { BrowserCall, SystemCall } from '../src/bridge/protocol';
import { fullAutoKind, meansByWindow, saysNothing, secretField, urlKind, type FullAutoKind } from '../src/shared/fullAuto';
import { onlyUnsaved, statesLoss } from '../src/shared/lossWords';
import { heldBack, type Going } from '../src/shared/sendHold';
import { chatIn, control, type Desk, type Mode, type Node } from './helpers/autoDesk';

const FULL: Mode = { approval: 'full', fullAutoAllowed: true, fullAutoConfirmed: true, appControl: 'careful' };
const WEB = 'Google Chrome';
const ID = '0.0.0.9';
type Near = [role: string, name: string, value?: string];
const win = (app: string, near: Near[], role: string, name: string, more: Partial<Desk> = {}): Desk => ({
  app, title: more.title ?? 'Page', ...more,
  nodes: [{ id: '0', role: 'window', name: more.title ?? 'Page' }, { id: '0.0', role: app === WEB ? 'web page' : 'group', name: 'Page' }, { id: '0.0.0', role: 'form', name: '' }, ...near.map(([r, n, value], i): Node => ({ id: `0.0.0.${i + 1}`, role: r, name: n, ...(value !== undefined ? { value } : {}) })), { id: ID, role, name, focused: true, ...(/field|area/.test(role) ? { value: '' } : {}) }],
});
const run = async (d: Desk, calls: object | object[], o: Parameters<typeof chatIn>[2] = {}) => {
  const did: string[] = [];
  const sys = control(d, did);
  const chat = chatIn(FULL, sys, o);
  let r = await chat.call({ tool: 'system_ui_read', app: d.app } as SystemCall);
  let cards = 0;
  for (const c of [calls].flat()) cards += (r = await chat.call({ app: d.app, ...c } as SystemCall)).cards.length;
  return { ...r, cardsAll: cards, did, tally: sys.fullAutoTally };
};
const PRESS = { tool: 'system_ui_act', id: ID, action: 'press' };
const kinds = async (d: Desk): Promise<string> => { const t = (await run(d, PRESS)).tally; return Object.keys(t).filter((k) => k !== 'none').join() || 'none'; };

describe('A. where the words beside it say that something is lost, every control is known for it but the way out; none asks', () => {
  const LOST: [string, string, ...string[]][] = [
    ['Leave', 'Leave site? Changes you made may not be saved.', 'Cancel'], ['Reload', 'Changes that you made may not be saved', 'Cancel'],
    ['Restart', 'Some applications are busy or have unsaved work', 'Cancel'], ['Log Out', 'Unsaved work will be lost', 'Cancel'], ['Power Off', 'Unsaved data in it is lost', 'Cancel'],
    ['Install Now', 'Erase disk and install Ubuntu. This will delete all your programs, documents and photos', 'Back'], ['Merge', 'Merge folder “Photos”? Files with the same name will be replaced.', 'Cancel'],
    ['Continue', 'Cancel your membership', 'Go back'], ['Close anyway', 'Save changes?', 'Cancel', 'Save'], ['Skip', 'Do you want to save the changes?', 'Cancel'], ['Extract', 'Existing files are overwritten', 'Cancel'],
    ['Export', 'cv.pdf exists and will be overwritten', 'Cancel'], ['Save', 'cv.pdf exists and will be overwritten', 'Cancel'], ['New Game', 'Your saved game will be replaced', 'Back'], ['Exit', 'If you exit, your progress will not be saved', 'Stay'],
    ['Weiter', 'Nicht gespeicherte Änderungen gehen verloren', 'Abbrechen'], ['Continuer', 'Les fichiers seront supprimés', 'Annuler'], ['Aceptar', 'Los cambios sin guardar se perderán', 'Cancelar'], ['続ける', '保存されていない変更は失われます', 'キャンセル'],
  ];
  it.each(LOST)('“%s” beside “%s” is a loss, in a page, in an app and as a dialog; the way out is not', async (name, text, ...out) => {
    for (const d of [win(WEB, [['text', text]], 'button', name), win('Acme', [['text', text]], 'button', name), win('Acme', [], 'button', name, { dialog: text })]) {
      const r = await run(d, PRESS);
      expect(r.tally, `${d.app}: ${r.end.slice(0, 200)}`).toMatchObject({ delete: expect.any(Number) });
      expect(r.cardsAll).toBe(0);
    }
    for (const o of out) expect((await run(win('Acme', [['text', text]], 'button', o), PRESS)).tally, o).toEqual({ none: expect.any(Number) });
  });
  it.each(['Revert to Saved', 'Rollback', 'Clear browsing data', 'Exit without saving', 'Factory data reset', 'Move to Trash', 'Move to Bin', 'Empty Bin', 'Revert Changes'])('“%s” by its own name', async (name) => {
    expect((await run(win('Acme', [], 'button', name), PRESS)).tally).toMatchObject({ delete: expect.any(Number) });
  });
  it.each(['Deletion policy', 'Restore deleted items', 'Clear All Notifications', 'Recently deleted', 'Replace all', 'Cancellation policy', 'Deleted files'])('“%s” is no loss', async (name) => {
    expect(await kinds(win(WEB, [], 'link', name))).toBe('none');
  });
  it('words of a page about something else make no card of a step FriedLiver knows, and none of what is over or comes by itself', async () => {
    for (const [name, text] of [['Reply', 'Your subscription will be cancelled and all data deleted.'], ['Next page', 'Files in the trash will be deleted after 30 days'], ['Load more', '3 comments were removed by moderators'], ['Save changes', 'You have unsaved changes'], ['Done', 'Erase process has completed. Operation successful.'], ['OK', 'Your changes have been saved'], ['See details', 'Your plan ends 3 Jan']] as const) expect(await kinds(win(WEB, [['text', text]], 'button', name)), name).toBe('none');
  });
  it('in a large window only what stands in the same part counts', () => {
    const rows = Array.from({ length: 80 }, (_, i) => ({ id: `0.0.${i}.1`, role: 'text', name: i === 70 ? 'Unsaved work will be lost if you go on now' : `Row ${i}, a line of words that is long enough to say something` }));
    expect(fullAutoKind({ risk: 'none', how: 'press', role: 'button', name: 'Sync', at: '0.0.3.2', window: rows })).toBe('none');
    expect(fullAutoKind({ risk: 'none', how: 'press', role: 'button', name: 'Sync', at: '0.0.70.2', window: rows })).toBe('delete');
  });
  it('unsaved work is told from a file that is replaced', () => {
    expect(onlyUnsaved('You have unsaved changes')).toBe(true);
    expect(onlyUnsaved('a.txt already exists and will be replaced')).toBe(false);
    for (const t of ['Lost your password?', 'No files will be deleted', 'How do I delete a photo?', 'Closed on Mondays', 'Welcome back']) expect(statesLoss(t), t).toBe(false);
  });
  it('quitting an editor with unsaved work', async () => {
    expect((await run(win('gedit', [], 'button', 'Quit', { title: '*thesis.txt' }), PRESS)).tally).toMatchObject({ delete: expect.any(Number) });
  });
  it('the trash is deleting: by key and by drag, in a file manager too', async () => {
    expect((await run(win('Files', [], 'icon', 'plan.txt'), { tool: 'system_ui_keys', keys: 'delete' })).tally).toMatchObject({ delete: expect.any(Number) });
    for (const bin of ['Trash', 'Papierkorb', 'Recycle Bin']) expect((await run(win('Files', [], 'list item', bin), { tool: 'system_ui_point', action: 'drag', x: 1, y: 1, toX: 5, toY: 5 })).tally, bin).toMatchObject({ delete: expect.any(Number) });
    expect((await run(win('Files', [], 'list item', 'Archive'), { tool: 'system_ui_point', action: 'drag', x: 1, y: 1, toX: 5, toY: 5 })).cardsAll).toBe(0);
  });
  it('a document’s text replaced has no card; saved, the chat says so', async () => {
    const d = win('LibreOffice Writer', [], 'text area', 'Document');
    d.nodes.at(-1)!.value = 'All that I wrote in three weeks. '.repeat(20);
    const r = await run(d, { tool: 'system_ui_plan', steps: [{ do: 'keys', keys: 'ctrl+a' }, { do: 'type', text: 'hi' }, { do: 'keys', keys: 'ctrl+s' }] });
    expect(r.cardsAll).toBe(0);
    expect(r.notices.join()).toMatch(/Replaced the text of a document in LibreOffice Writer, and saved it/);
  });
});

describe('C and D. a box that says nothing of itself is what the words beside it say, and pasting is filling', () => {
  const FILL = [{ tool: 'system_ui_act', id: ID, action: 'set_value', value: '493817' }, { tool: 'system_ui_type', text: '493817' }, { tool: 'system_ui_keys', keys: 'ctrl+v' }, { tool: 'system_ui_plan', steps: [{ do: 'set_value', id: ID, value: '493817' }] }];
  const leaks = (r: { cards: unknown; end: string; notices: unknown; history: unknown; log: unknown }) => JSON.stringify([r.cards, r.end, r.notices, r.history, r.log]).includes('493817');
  for (const label of ['', 'text field', 'Enter here', '••••'])
    it(`“${label}” under a PIN is refused, under a code sent it is a card, and the value is written nowhere`, async () => {
      expect(saysNothing(label)).toBe(true);
      for (const words of ['PIN', 'Enter your PIN', 'CVV', 'Password']) for (const call of FILL) {
        const r = await run(win(WEB, [['text', words]], 'text field', label, { clip: '493817' }), call, { answer: 'allow' });
        expect(r.did, `${words}: ${r.end.slice(0, 120)}`).toEqual([]);
        expect(r.cardsAll).toBe(0);
        expect(leaks(r)).toBe(false);
      }
      for (const words of ['Enter the code we sent you', 'OTP', 'One-time password']) for (const call of FILL.slice(0, 3)) {
        const r = await run(win(WEB, [['text', words]], 'text field', label, { clip: '493817' }), call, { answer: 'allow', said: 'Paste the code I copied' });
        expect(r.cardsAll, `${words}: ${r.end.slice(0, 120)}`).toBe(0);
        expect(r.did).toHaveLength(1);
        expect(leaks(r)).toBe(false);
      }
    });
  it('the label right before a box is its own, not what stands further up', () => {
    const w = [{ role: 'link', name: 'Forgot password?' }, { role: 'text', name: 'Password help' }, { role: 'text', name: 'Email' }, { id: 'a', role: 'text field', name: '' }, { role: 'text', name: 'PIN' }, { id: 'b', role: 'text field', name: '' }];
    expect(secretField('', w, { id: 'a' })).toBeUndefined();
    expect(secretField('', w, { id: 'b' })).toEqual({ refuse: expect.any(String) });
    for (const name of ['暗証番号', 'ПИН-код', 'City', 'Message']) expect(saysNothing(name), name).toBe(false);
  });
  it('a paste elsewhere goes; at a prompt it is the command it holds', async () => {
    expect((await run(win(WEB, [], 'text field', 'Search', { clip: '493817' }), { tool: 'system_ui_keys', keys: 'ctrl+v' })).cardsAll).toBe(0);
    for (const [clip, deletes] of [['rm -rf build\n', 1], ['ls -la\n', undefined], ['rm -rf build', undefined]] as const) {
      const d = win('Terminal', [], 'text area', 'Terminal', { clip });
      expect((await run(d, { tool: 'system_ui_keys', keys: 'ctrl+shift+v' })).tally.delete ?? 0, clip)[deletes ? 'toBeGreaterThan' : 'toBe'](0);
    }
  });
});

describe('E. what the person forbade holds until they say to send', () => {
  const sam = { what: 'message' as Going, words: 'Press button “Send” in Mail', receivers: ['To: sam@example.com'] };
  it.each([
    'Ask me before you send it', "Write it, I'll send it myself", 'Hold off on sending', 'Check with me before sending', 'Let me see it before you send it', 'Show me first', 'Write it but leave it in drafts', 'Never send without asking me', "Don't send it", 'dont send', 'stop before you submit', 'Nicht abschicken', "N'envoie rien", 'No lo envíes', 'पाठवू नको', '送らないで', '别发', "don't message Sam", 'I want to read it before it goes out', 'Only draft it', "Don't send it late",
  ])('held: %s', (said) => {
    expect(heldBack([said], sam)).toBe(true);
    for (const more of ['make it shorter', 'and add a greeting', 'yes', 'thanks', 'what does it say?']) expect(heldBack([said, more], sam), more).toBe(true);
    for (const free of ['OK, send it', 'send it now', 'Go ahead and send it', 'looks good, send it']) expect(heldBack([said, 'make it shorter', free], sam), free).toBe(false);
  });
  it.each(['Send it to Sam', "Send it to Sam, don't send it to Ana", "Just write 'hi' to Sam and send it", 'Only write to Sam and send', 'Draft a reply and send it', "Don't forget to send it", "Why don't you send it?", "Send the mail but don't share the file", 'Write "don\'t send money" to Sam and send it', "Don't make it long, just send it", "Don't add a heading", "Don't tell him about the price, but send it", 'Open the page'])('not held: %s', (said) => expect(heldBack([said], sam)).toBe(false));
  it('a bare “stop” forbids nothing later, and Maya’s name before an order changes nothing', () => {
    expect(heldBack(['stop', 'Write to Sam'], sam)).toBe(false);
    expect(heldBack(["Don't send it", 'Hey Maya, send it to Sam'], sam)).toBe(false);
    expect(heldBack(["Maya, don't send it"], sam)).toBe(true);
    expect(heldBack(['wait'], sam)).toBe(true);
  });
  it('is about the ones it names, and holds where it is not known to whom a step goes', () => {
    const said = ["Send it to Sam, don't send it to Ana"];
    expect(heldBack(said, { ...sam, receivers: ['To: ana@example.com'] })).toBe(true);
    expect(heldBack(said, { ...sam, receivers: [] })).toBe(true);
    expect(heldBack(["Don't give him access"], { what: 'share', words: 'Press button “Grant access”' })).toBe(true);
    expect(heldBack(["Don't share the folder"], { what: 'share', words: 'Press button “Share”' })).toBe(true);
  });
  it('through the real approvals: not done, no card, the reason said', async () => {
    for (const [name, said] of [['Send', 'Ask me before you send it'], ['Allow', "Don't give him access"], ['Share', "Don't send it"]]) {
      const r = await run(win(WEB, [['text field', 'To', 'sam@example.com'], ['text area', 'Message', 'Hi']], 'button', name), PRESS, { said });
      expect(r.did, name).toEqual([]);
      expect(r.cardsAll).toBe(0);
      expect(r.end).toMatch(/Say “send it” when it may go/);
    }
  });
});

describe('F. “Sent” is said where the press worked', () => {
  const mail = () => win('Mail', [['text field', 'To', 'sam@example.com'], ['text area', 'Message', 'See you at five']], 'button', 'Send');
  it('else that it was tried', async () => {
    expect((await run(mail(), PRESS)).notices.join()).toMatch(/Full auto, not asked\. Sent: .*sam@example\.com/);
    const d = mail();
    d.before = (cmd) => { if (cmd === 'act') throw new Error('helper died'); };
    const r = await run(d, PRESS);
    expect(r.notices.join()).toMatch(/Tried to send, not confirmed: /);
    expect(r.notices.join()).not.toMatch(/\bSent:/);
    expect(r.history.at(-1)!.summary).toMatch(/^Tried to send, not confirmed/);
  });
});

describe('the built-in browser and addresses', () => {
  const site = 'https://shop.example';
  const click = async (label: string, around: string, o: { page?: string; call?: BrowserCall; fails?: boolean } = {}) => {
    const did: string[] = [];
    let page = site;
    const browser = { browser: async (_c: string, c: BrowserCall) => { if (o.fails) throw new Error('gone'); did.push(c.tool); return 'ok'; }, lookup: async () => ['93.184.216.34'], browserPage: async () => ({ origin: page, password: false }), browserTarget: async () => ({ origin: site, what: `button “${label}”`, label, around }) };
    const chat = chatIn(FULL, control(win('x', [], 'text', 'x')), { browser });
    if (o.page) { await chat.call({ tool: 'browser_snapshot' }); page = o.page; }
    return { ...(await chat.call(o.call ?? { tool: 'browser_click', text: label })), did };
  };
  it.each([['Leave', 'You have unsaved changes. If you leave now your answers will be lost'], ['Install now', 'All files will be deleted'], ['Merge', 'Files with the same name will be replaced'], ['Continue', 'Your plan ends today and your data is erased'], ['Agree & Join', 'Create your account'], ['Submit payroll', '81,220.00 will leave your account']])('“%s” (%s): only the payment asks', async (label, around) => {
    const r = await click(label, around);
    const pays = label === 'Submit payroll';
    expect(r.cards, r.end).toHaveLength(pays ? 1 : 0);
    expect(r.did).toHaveLength(pays ? 0 : 1);
  });
  it('a local page a link led to is not read either', async () => {
    for (const tool of ['browser_snapshot', 'browser_screenshot', 'browser_console'] as const) {
      const r = await click('x', '', { page: 'http://192.168.1.1', call: { tool } });
      expect(r.end).toMatch(/^Not done: a page from outside/);
      expect(r.did).toEqual(['browser_snapshot']);
    }
  });
  it('a click that failed is not said to have sent', async () => {
    expect((await click('Send', 'New message', { fails: true })).notices.join()).toMatch(/Tried to send, not confirmed/);
  });
  it('an address that closes, deletes or confirms asks; one that is about it does not', () => {
    const is: [string, FullAutoKind][] = [['/account/close?confirm=1', 'delete'], ['/trash?id=1&action=purge', 'delete'], ['/d.php?rm=1', 'delete'], ['/cart/empty', 'delete'], ['/files/4/remove', 'delete'], ['/löschen?ok=1', 'delete'], ['/order/confirm?id=2', 'none'], ['/order/confirm?id=2&confirm=yes', 'money'], ['/send?to=a&amount=50', 'money'], ['/tip?amount=5', 'money'], ['/signup?email=a', 'account'], ['/help/delete-account', 'none'], ['/blog/how-to-close-an-account', 'none'], ['/logout', 'none'], ['/products/4', 'none'], ['/search?q=delete+account', 'none']];
    for (const [path, kind] of is) expect(urlKind(`https://x.test${path}`, false), path).toBe(kind);
  });
});

describe('accounts and money by the words the review listed', () => {
  const form: Near[] = [['heading', 'Create your account'], ['text field', 'Email', 'a@b.c'], ['text field', 'Name', 'Ana']];
  it.each(['Join', 'Agree & Join', 'Accept and create', 'Claim your username', 'Kayıt ol', 'Регистрация', 'Đăng ký', 'Daftar', 'Rekisteröidy', 'Vytvořit účet', 'Înregistrare'])('“%s” creates one', async (name) => {
    expect(await kinds(win(WEB, form, 'button', name))).toBe('account');
    expect(await kinds(win(WEB, form.slice(1), 'button', name))).toBe('account');
  });
  it('“I accept” does on such a form', async () => expect(await kinds(win(WEB, form, 'button', 'I accept'))).toBe('account'));
  it.each([['Submit payroll', '34 employees, 81,220.00 will leave your account on Friday'], ['Try free for 7 days', 'Total £49.00'], ['Add 1 more month', 'Visa ending 4242, £9']])('“%s” pays', async (name, text) => expect(await kinds(win(WEB, [['text', text]], 'button', name))).toBe('money'));
  it('names that say what they do need no second read of the window', () => {
    expect(meansByWindow('Continue')).toBe(true);
    expect(meansByWindow('Bold')).toBe(false);
  });
});
