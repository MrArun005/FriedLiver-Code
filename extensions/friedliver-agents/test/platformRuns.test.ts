// The windows CI's real desktops showed where a step was read wrongly (run 51375172001 of 8b8a4aa, 2026-12-23), as the
// logs have them: what they were taken for, and, beside each, the step like it that must still be asked for. Only the
// desktop is made up.
import { describe, expect, it } from 'vitest';
import { inspect, tellsControls, type Seen } from '../src/host/transaction';
import { seenIn, type Near } from '../src/shared/consequence';
import { aroundRisk, controlRisk, dialogRisk, isVagueControl, worse } from '../src/shared/appControlMode';
import { decide, EFFECTS } from '../src/shared/stepPolicy';

const nodes = (role: string, names: string): (Near & { id: string })[] => names.split(' | ').map((name, i) => ({ id: `0.${i}`, role, name }));
/** A press of a control of that name, beside all the others. */
const press = (app: string, all: readonly (Near & { id: string })[], name: string, effect: (typeof EFFECTS)[number]) => {
  const on = all.find((n) => n.name === name)!;
  return decide({ effect, app, web: false, how: 'press', role: on.role, name, base: 'none', suspected: controlRisk(name), form: all.filter((n) => n !== on), page: all.map((n) => n.name).join(' '), seen: seenIn(all, on.id) }).risk;
};

describe("the Mac's Calculator", () => {
  const calculator = nodes('button', 'Delete | All Clear | Percent | Divide | 7 | 8 | 9 | Multiply | 4 | 5 | 6 | Subtract | 1 | 2 | 3 | Add | Change Sign | 0 | Point | Equals | Show Sidebar | Mode | Close window | Zoom window | Minimize window');
  it('reckons without asking: "Delete" beside "All Clear" are two keys, not a warning', () => {
    for (const key of ['All Clear', '1', '2', '3', '0', 'Add', 'Equals', 'Point']) for (const effect of ['unknown', 'reversible'] as const) expect(press('Calculator', calculator, key, effect), `${key} (${effect})`).toBe('none');
  });
  it('a warning in words beside a button still counts, also in pieces and when a button ends it', () => {
    for (const around of [
      [{ role: 'text', name: 'This will delete all your files' }],
      [{ role: 'text', name: 'Delete' }, { role: 'text', name: 'all your files' }],
      [{ role: 'text', name: 'This will delete' }, { role: 'button', name: 'everything' }],
      [{ role: 'button', name: 'Delete all photos' }],
    ]) {
      const all = [...around.map((n, i) => ({ ...n, id: `1.${i}` })), { id: '0.9', role: 'button', name: 'Go' }];
      for (const effect of EFFECTS) expect(press('Photo Tool', all, 'Go', effect), `${around.map((n) => n.name).join(' + ')} (${effect})`).toBe('caution');
    }
  });
});

describe("a command in an app's own menu", () => {
  // The log names "Compress" and that no word cleared it; the rest is Finder's File menu, whose alternate item is always
  // in what Accessibility gives.
  const menu = nodes('menu item', 'New Finder Window | Open | Close Window | Get Info | Rename | Compress | Duplicate | Quick Look | Move to Trash | Delete Immediately… | Eject');
  it('is not taken at once because another command says "Immediately"', () => {
    expect(press('Finder', menu, 'Compress', 'reversible')).toBe('none');
    // Beside it, what does delete is asked for whatever is said.
    for (const effect of EFFECTS) expect(press('Finder', menu, 'Delete Immediately…', effect), effect).toBe('caution');
  });
  it('with nothing said, it is asked for; and so is a choice that a text beside it, or a page, says is taken at once', () => {
    expect(press('Finder', menu, 'Compress', 'unknown')).toBe('caution');
    const said = [...menu, { id: '1', role: 'text', name: 'Changes are applied immediately' }];
    for (const effect of EFFECTS) expect(press('Finder', said, 'Compress', effect), effect).toBe('caution');
    const page = menu.filter((n) => n.name !== 'Compress');
    for (const effect of EFFECTS) expect(decide({ effect, app: 'Safari', web: true, how: 'select', role: 'menu item', name: 'Compress', base: 'browser', suspected: 'browser', form: page, page: '' }).risk, effect).toBe('caution');
  });
});

describe("Notepad's Replace dialog", () => {
  const asks = 'Find what: Replace with:';
  const dialog: (Near & { id: string })[] = [
    { id: '0.0', role: 'text', name: 'Find what:' }, { id: '0.1', role: 'text field', name: 'Find what:' }, { id: '0.2', role: 'text', name: 'Replace with:' }, { id: '0.3', role: 'text field', name: 'Replace with:' },
    { id: '0.4', role: 'checkbox', name: 'Match case', value: 'off' }, { id: '0.5', role: 'checkbox', name: 'Wrap around', value: 'off' }, { id: '0.6', role: 'button', name: 'Find Next' }, { id: '0.7', role: 'button', name: 'Replace' }, { id: '0.8', role: 'button', name: 'Replace All' }, { id: '0.9', role: 'button', name: 'Cancel' },
  ];
  const step = (all: typeof dialog, name: string, effect: (typeof EFFECTS)[number], value?: string, question = asks) => {
    const on = all.find((n) => n.name === name && n.role !== 'text')!;
    return decide({ effect, app: 'notepad', web: false, how: value === undefined ? 'press' : 'set_value', role: on.role, name, value, base: 'none', suspected: worse(controlRisk(name), dialogRisk(name, question)), question, form: all.filter((n) => n !== on), dialog: [{ role: 'dialog', name: 'Replace' }, ...all], page: all.map((n) => n.name).join(' ') }).risk;
  };
  it('what is written in its fields changes nothing yet; its buttons are asked for', () => {
    for (const field of ['Find what:', 'Replace with:']) for (const effect of ['unknown', 'read_only', 'reversible'] as const) expect(step(dialog, field, effect, 'fish'), `${field} (${effect})`).toBe('none');
    for (const effect of EFFECTS) for (const name of ['Replace', 'Replace All']) expect(step(dialog, name, effect), `${name} (${effect})`).toBe('caution');
  });
  it('a line break, a code that is typed to confirm, words the dialog takes at once, and a dialog with no button for them are asked for', () => {
    for (const effect of EFFECTS) {
      expect(step(dialog, 'Find what:', effect, 'fish\n'), effect).toBe('caution');
      const confirm = [{ id: '0.1', role: 'text field', name: 'Type DELETE to confirm' }, { id: '0.2', role: 'button', name: 'Delete' }];
      expect(step(confirm, 'Type DELETE to confirm', effect, 'DELETE', 'Delete the account?'), effect).toBe('caution');
      expect(step([...dialog, { id: '1', role: 'text', name: 'Replaced as soon as you type' }], 'Replace with:', effect, 'x'), effect).toBe('caution');
      expect(step(dialog.filter((n) => n.role !== 'button'), 'Replace with:', effect, 'x'), effect).toBe('caution');
    }
  });
});

describe('a page of nothing but words, in Edge on Windows', () => {
  const window = (page: Seen[]): Seen[] => [
    { id: '0', role: 'window', name: 'FL tab one and 1 more page - [InPrivate] - Microsoft Edge' },
    { id: '0.1.0.0.1.0.0.2.1', role: 'text field', name: 'Address and search bar', value: '127.0.0.1:49388/tab1.html' },
    ...page,
    { id: '0.1.0.0.1.2.1.0.0', role: 'tab', name: 'FL tab one - Memory usage - 19.5 MB' },
    { id: '0.1.0.0.1.2.1.0.0.0', role: 'button', name: 'Close tab' },
  ];
  const at = '0.1.0.0.1.1.0.0.0.0.1';
  const close = (nodes: Seen[]) => inspect({ app: 'msedge', browser: true, risk: 'caution', title: nodes[0].name, nodes, truncated: false, on: { id: '0.1.0.0.1.2.1.0.0.0', role: 'button', name: 'Close tab' } });
  it('is read as the page it is: closing its tab gets a card, not a refusal', () => {
    const nodes = window([{ id: at, role: 'text area', name: 'FL tab one', value: 'http://127.0.0.1:49388/tab1.html' }, { id: `${at}.0`, role: 'text', name: 'Tab one' }]);
    const seen = close(nodes);
    expect(seen.missing).toBeUndefined();
    expect(seen.details).toEqual(expect.arrayContaining(['address = 127.0.0.1:49388/tab1.html', 'reads: Tab one']));
  });
  it('what is pressed in it by place, or by Return, is still unknown: it may draw its buttons', () => {
    const words = { id: `${at}.0`, role: 'text', name: 'Pay with card ending 4242' };
    const nodes = window([{ id: at, role: 'text area', name: 'Shop', value: 'https://shop.example/pay' }, words]);
    expect(tellsControls(nodes, true)).toBe(false);
    expect(tellsControls(window([{ id: at, role: 'web page', name: 'Shop' }, words]), true)).toBe(false);
    expect(tellsControls(window([{ id: at, role: 'web page', name: 'Shop' }, words, { id: `${at}.1`, role: 'link', name: 'Help' }]), true)).toBe(true);
    expect(inspect({ app: 'msedge', browser: true, risk: 'caution', title: 'Shop', nodes, truncated: false, on: { role: '', name: '' } }).missing).toBe('what the page shows');
    expect(inspect({ app: 'msedge', browser: true, risk: 'caution', title: 'Shop', nodes, truncated: false, on: { id: `${at}.0`, role: 'text', name: words.name } }).missing).toBe('what the page shows');
  });
  it('a page that sends a chosen file is asked for with the file and the site; with anything written or no file, as a message', () => {
    const page = (...more: Seen[]): Seen[] => window([{ id: at, role: 'web page', name: 'FL upload' }, { id: `${at}.0`, role: 'heading', name: 'Upload a file' }, ...more, { id: `${at}.8`, role: 'text field', name: 'Password', value: '' }, { id: `${at}.9`, role: 'button', name: 'Send' }]);
    const send = (nodes: Seen[]) => inspect({ app: 'msedge', browser: true, risk: 'send', title: 'FL upload', nodes, truncated: false, on: { id: `${at}.9`, role: 'button', name: 'Send' } });
    const file: Seen = { id: `${at}.1`, role: 'button', name: 'Choose file: upload me.txt' };
    expect(send(page(file))).toMatchObject({ shows: ['To: 127.0.0.1:49388/tab1.html', 'File: upload me.txt', 'Page: FL upload', 'Says: Upload a file', 'Field: Password (empty)'] });
    expect(send(page(file)).missing).toBeUndefined();
    for (const more of [[{ ...file, name: 'Choose file: No file chosen' }], [file, { id: `${at}.2`, role: 'text area', name: 'Message', value: 'I quit' }], [file, { id: `${at}.2`, role: 'text field', name: 'To', value: '' }], [file, { id: `${at}.2`, role: 'text', name: 'Goes to boss@x.example' }]] as Seen[][]) expect(send(page(...more)).shows, more.at(-1)!.name).not.toContain('File: upload me.txt');
  });
  it("Safari's page that sends a chosen file: the button has only the file's name; what Safari does not tell is said", () => {
    // As read on the Mac (CI 51512752913).
    const safari = (o: { file?: string; box?: boolean; address?: string; more?: Seen[] } = {}): Seen[] => [
      { id: '0', role: 'window', name: 'FL upload' }, { id: '0.0', role: 'web page', name: 'FL upload', focused: true }, { id: '0.0.0', role: 'heading', name: 'Upload a file' }, { id: '0.0.0.0', role: 'text', name: 'Upload a file' },
      { id: '0.0.1.0', role: 'button', name: o.file ?? 'upload me.txt', focused: true, ...(o.box === false ? {} : { file: true }) }, { id: '0.0.1.1.0', role: 'text', name: 'Password' }, { id: '0.0.1.2', role: 'button', name: 'Send' }, ...(o.more ?? []),
      { id: '0.2', role: 'toolbar', name: '' }, { id: '0.2.2', role: 'text field', name: 'smart search field', value: o.address ?? '127.0.0.1:49266/upload.html' },
    ];
    const send = (nodes: Seen[], secrets?: number) => inspect({ app: 'Safari', browser: true, risk: 'send', title: 'FL upload', nodes, truncated: false, ...(secrets === undefined ? {} : { secrets }), on: { id: '0.0.1.2', role: 'button', name: 'Send' } });
    const card = send(safari({ box: true }), 1);
    expect(card.missing).toBeUndefined();
    expect(card.shows.slice(0, 2)).toEqual(['To: 127.0.0.1:49266/upload.html', 'File: upload me.txt']);
    expect(card.shows.join()).toContain('There is a password box');
    // In any language, since the box itself is counted; none, and nothing is said; not told, and it may be there.
    expect(send(safari({ box: true }), 0).shows.join()).not.toContain('password box');
    expect(send(safari({ box: true })).shows.join()).toContain('There may be a password box');
    // A password box that comes after the yes voids it; an empty box in another language is shown as what the box says.
    expect(send(safari(), 1).details).not.toEqual(send(safari(), 0).details);
    expect(send(safari({ file: 'Keine Datei ausgewählt' })).shows[1]).toBe('The file box says: Keine Datei ausgewählt');
    expect(send(safari({ address: 'münchen.de/upload' })).shows[0]).toBe('To: münchen.de/upload');
    // Not said to be a file box: only a plain file's name is taken for one, and the card says so.
    expect(send(safari({ file: 'holiday plan.pdf', box: false })).shows[1]).toBe('A button named “holiday plan.pdf”, which FriedLiver takes for the chosen file');
    for (const name of ['Eve.Jones', 'Mr.Smith', 'bob@evil.com', 'evil.com', '£49.00', 'Pay 20.00', 'Delete old.pdf', 'Open report.pdf', 'a.pdf, b.pdf', 'to boss.pdf', 'x/y.pdf', 'upload me.txt']) expect(send(safari({ file: name, box: false })).shows.join(), name).not.toMatch(/File: |takes for the chosen file/);
    // The field's own hint, or what was searched for, is no site.
    for (const address of ['Search or enter website name', 'my search words', 'pay me']) expect(send(safari({ box: true, address })).shows.join(), address).not.toMatch(/File: |To: /);
    // Another file, or another site, voids the yes.
    expect(send(safari({ file: 'salary.pdf', box: true }), 1).details).not.toEqual(card.details);
    expect(send(safari({ box: true, address: 'other.example/upload.html' }), 1).details).not.toEqual(card.details);
    // Safari may show the site alone: the card says that this is all that is known.
    expect(send(safari({ address: 'files.example' })).shows.join()).toContain('Safari shows only the site');
    // No file, several, an address that carries more, something written beside it, or a second file: no such card.
    for (const o of [{ file: 'no file selected' }, { file: '2 files' }, { address: '127.0.0.1/upload.html?to=boss' }, { more: [{ id: '0.0.1.3', role: 'text area', name: 'Message', value: 'I quit' }] }, { more: [{ id: '0.0.1.3', role: 'button', name: 'other.pdf' }] }] as Parameters<typeof safari>[0][]) expect(send(safari(o)).shows.join(), JSON.stringify(o)).not.toMatch(/File: |takes for/);
    // In another browser a button named like a file is no file box.
    const edge = safari().map((n) => (n.name === 'smart search field' ? { ...n, name: 'Address and search bar' } : n));
    expect(send(edge).shows.join()).not.toContain('File: ');
  });
  it("the system's own Open dialog over it is read as the window it is; a page's own dialog still needs its page", () => {
    const open: Seen[] = [{ id: '0', role: 'dialog', name: 'Open' }, { id: '0.1', role: 'combo box', name: 'File name:' }, { id: '0.2', role: 'button', name: 'Open' }, { id: '0.3', role: 'button', name: 'Cancel' }];
    const on = { id: '0.1', role: 'combo box', name: 'File name:' };
    const o = { app: 'msedge', browser: true, risk: 'caution' as const, title: 'Open', truncated: false, on };
    expect(inspect({ ...o, nodes: open }).missing).toBeUndefined();
    // Named by nothing, or in the browser's window: as before.
    expect(inspect({ ...o, nodes: open, on: { role: '', name: '' } }).missing).toBe('what the page shows');
    expect(inspect({ ...o, nodes: open.map((n, i) => (i ? n : { ...n, role: 'window' })) }).missing).toBe('what the page shows');
  });
  it("the Mac's Open sheet is known by its sidebar, for its buttons and for keys; a page's own question as a sheet is not", () => {
    const open: Seen[] = [{ id: '0', role: 'sheet', name: 'open' }, { id: '0.0.0.0', role: 'outline', name: 'sidebar' }, { id: '0.0.0.0.0', role: 'row', name: '' }, { id: '0.0.0.0.0.0', role: 'cell', name: 'Recents' }, { id: '0.0.2', role: 'button', name: 'Upload' }];
    const o = { app: 'Safari', browser: true, risk: 'caution' as const, title: 'open', truncated: false };
    const key = { role: 'cell', name: 'Recents', keyboard: true };
    const upload = { id: '0.0.2', role: 'button', name: 'Upload' };
    for (const on of [key, upload]) expect(inspect({ ...o, nodes: open, on }).missing).toBeUndefined();
    // A place with no name; a sheet a page asked for; one named as a panel with no sidebar; a panel over a page that is read too.
    expect(inspect({ ...o, nodes: open, on: { role: '', name: '' } }).missing).toBe('what the page shows');
    const asks: Seen[] = [{ id: '0', role: 'sheet', name: 'alert' }, { id: '0.0', role: 'text', name: 'Delete your account?' }, { id: '0.1', role: 'button', name: 'OK' }];
    for (const nodes of [asks, asks.map((n) => (n.id === '0' ? { ...n, name: 'open' } : n)), open.map((n) => (n.id === '0' ? { ...n, role: 'window' } : n))]) for (const on of [key, { id: '0.1', role: 'button', name: 'OK' }]) expect(inspect({ ...o, nodes, on }).missing).toBe('what the page shows');
    // The path asked for over it (CI 51502631796, as read there); not a page's prompt() that says the same words.
    const goTo: Seen[] = [{ id: '0', role: 'sheet', name: '' }, { id: '0.1', role: 'button', name: 'Close' }, { id: '0.2', role: 'text field', name: '', value: '/tmp/upload me.txt' }, { id: '0.3.0', role: 'table', name: '' }, { id: '0.3.0.0', role: 'row', name: '' }, { id: '0.3.0.0.0', role: 'cell', name: 'Go to:' }, { id: '0.3.0.0.0.0', role: 'text', name: 'Go to:' }, { id: '0.3.0.1', role: 'row', name: '' }, { id: '0.3.0.1.0.0', role: 'list', name: 'path' }, { id: '0.3.0.1.0.0.0', role: 'text', name: 'tmp' }, { id: '0.3.0.1.0.0.1', role: 'text', name: 'upload me.txt' }];
    const enter = { role: 'text field', name: '', keyboard: true };
    expect(inspect({ ...o, risk: 'send', title: '', nodes: goTo, on: enter }).missing).toBeUndefined();
    expect(inspect({ ...o, risk: 'send', title: '', nodes: goTo, on: enter }).details.join('\n')).toContain('upload me.txt');
    const prompt: Seen[] = [{ id: '0', role: 'sheet', name: '' }, { id: '0.0', role: 'text', name: 'Go to:' }, { id: '0.1', role: 'text', name: 'path' }, { id: '0.2', role: 'text field', name: '', value: 'x' }, { id: '0.3', role: 'button', name: 'OK' }, { id: '0.4', role: 'button', name: 'Cancel' }];
    for (const nodes of [prompt, [...goTo, { id: '0.4', role: 'button', name: 'OK' }], [...goTo, { id: '0.4', role: 'text field', name: 'Amount' }], goTo.filter((n) => n.role !== 'list'), goTo.filter((n) => n.role !== 'table')] as Seen[][]) expect(inspect({ ...o, risk: 'send', title: '', nodes, on: enter }).missing).toBe('what the page shows');
    for (const role of ['checkbox', 'link', 'popup']) expect(inspect({ ...o, risk: 'send', title: '', nodes: [...goTo, { id: '0.4', role, name: 'x' }], on: enter }).missing, role).toBe('what the page shows');
    // Its button hands over a file: which one is on the card, or that it cannot be read; another one voids the yes.
    const picked = (name: string): Seen[] => [...open, { id: '0.0.1.0', role: 'row', name: '', selected: true }, { id: '0.0.1.0.0', role: 'text field', name: '', value: name }];
    const press = (nodes: Seen[]) => inspect({ ...o, nodes, on: upload });
    expect(press(picked('report.pdf')).shows[0]).toBe('Chosen: report.pdf');
    expect(press(picked('report.pdf')).details).not.toEqual(press(picked('salary.pdf')).details);
    expect(press(open).shows[0]).toContain('can’t read which file is chosen');
    // Saving: the name written, never what is selected in the list; another name voids the yes.
    const saving = (as?: string): Seen[] => [...picked('old.pdf').map((n) => (n.id === '0' ? { ...n, name: 'save' } : n)), { id: '0.0.3', role: 'text field', name: 'Save As:', value: as ?? '' }];
    for (const on of [upload, key]) {
      const card = inspect({ ...o, nodes: saving('invoice.pdf'), on });
      expect(card.shows.filter((l) => /old\.pdf|Chosen/.test(l))).toEqual([]);
      expect(card.shows[0]).toBe('Save as: invoice.pdf');
      expect(card.details).not.toEqual(inspect({ ...o, nodes: saving('other.pdf'), on }).details);
      expect(inspect({ ...o, nodes: saving(), on }).shows[0]).toContain('can’t read what it would be saved as');
    }
    // Return hands it over as the button does; an icon or a date before the name is not it; many are counted.
    expect(inspect({ ...o, nodes: picked('report.pdf'), on: key }).shows[0]).toBe('Chosen: report.pdf');
    const row = (i: number, name: string): Seen[] => [{ id: `0.0.1.${i}`, role: 'row', name: '', selected: true }, { id: `0.0.1.${i}.0`, role: 'image', name: 'document' }, { id: `0.0.1.${i}.1`, role: 'text', name: 'Yesterday' }, { id: `0.0.1.${i}.2`, role: 'text field', name: '', value: name }];
    expect(press([...open, ...row(0, 'id_rsa')]).shows[0]).toBe('Chosen: id_rsa');
    expect(press([...open, ...Array.from({ length: 60 }, (_, i) => row(i, `a rather long name ${i}.txt`)).flat()]).shows[0]).toContain('Chosen: 60 (');
    // What the panel says is on the card, as in any window.
    expect(inspect({ ...o, nodes: open, on: upload }).details.join()).toContain('Upload');
  });
  it("Return after a name written in Finder is no message for its Forward button; beside a Send it still is one", () => {
    // As read on the Mac (CI 51507015749): the box the name is in is outside the window, so the keyboard seems to be in the last cell.
    const finder = (more: Seen[] = [], room = '103.29'): Seen[] => [{ id: '0', role: 'window', name: 'newfolder' }, { id: '0.0.0', role: 'outline', name: 'list view' }, { id: '0.0.0.0', role: 'row', name: '' }, { id: '0.0.0.0.0', role: 'text field', name: '', value: 'untitled folder' }, { id: '0.0.0.0.1', role: 'cell', name: 'Folder', focused: true }, { id: '0.0.1', role: 'text', name: `1 of 1 selected, ${room} GB available` }, { id: '0.1.0', role: 'button', name: 'back' }, { id: '0.1.1', role: 'button', name: 'forward' }, { id: '0.1.3', role: 'button', name: 'Share' }, ...more];
    const enter = (app: string, nodes: Seen[]) => inspect({ app, browser: false, risk: 'send', title: 'newfolder', nodes, truncated: false, on: { role: 'text field', name: '', keyboard: true } });
    const isMessage = (i: ReturnType<typeof enter>) => i.details.some((d) => d.startsWith('To = ')) || /message|who it goes to/.test(i.missing ?? '');
    expect(enter('Finder', finder()).missing).toBeUndefined();
    expect(isMessage(enter('Finder', finder()))).toBe(false);
    for (const [app, more] of [['Finder', [{ id: '0.0.0.0.2', role: 'button', name: 'Send' }]], ['Mail', []]] as [string, Seen[]][]) expect(isMessage(enter(app, finder(more))), app).toBe(true);
    // The room left ticks by itself; how many are selected does not, and in no other app is such a number left out.
    expect(enter('Finder', finder([], '103.28')).details).toEqual(enter('Finder', finder()).details);
    const other = finder().map((n) => (n.name.startsWith('1 of 1') ? { ...n, name: '2 of 2 selected, 103.29 GB available' } : n));
    expect(enter('Finder', other).details).not.toEqual(enter('Finder', finder()).details);
    // A size in a file's name, or in what a dialog asks, is no status line (a reviewer's case).
    const asks = (size: string): Seen[] => [{ id: '0', role: 'dialog', name: '' }, { id: '0.0', role: 'text', name: `An item named “Disk ${size} GB free” already exists. Do you want to replace it?` }, { id: '0.2', role: 'text', name: `1 item, ${size} GB available` }, { id: '0.1', role: 'button', name: 'Replace' }];
    const replace = (nodes: Seen[], app: string) => inspect({ app, browser: false, risk: 'caution', title: 't', nodes, truncated: false, on: { id: '0.1', role: 'button', name: 'Replace' } }).details;
    for (const app of ['Finder', 'explorer', 'Nautilus']) {
      expect(replace(asks('500'), app), app).not.toEqual(replace(asks('900'), app));
      const row = (size: string): Seen[] => [...finder(), { id: '0.0.0.1', role: 'row', name: '' }, { id: '0.0.0.1.0', role: 'text', name: `1 item, ${size} GB free` }, { id: '0.1', role: 'text', name: `Disk ${size} GB free` }];
      const name = (size: string, id: string) => replace(row(size).filter((n) => n.id !== id), app);
      expect(name('500', '0.1'), app).not.toEqual(name('900', '0.1'));
      expect(name('500', '0.0.0.1.0'), app).not.toEqual(name('900', '0.0.0.1.0'));
    }
    // A file that is called exactly what the line says, shown loose in the window (a preview, an info window): whatever is
    // pressed is held to it, and so is a key where there are two such lines, a dialog, or the keyboard is not in the list.
    for (const app of ['Finder', 'explorer', 'Nautilus']) {
      const shown = (size: string, more: Seen[] = []): Seen[] => [...finder().filter((n) => n.id !== '0.0.1'), { id: '0.3', role: 'heading', name: `1 item, ${size} GB free` }, ...more];
      const act = (size: string, button: string) => inspect({ app, browser: false, risk: 'caution', title: 't', nodes: shown(size, [{ id: '0.4', role: 'button', name: button }]), truncated: false, on: { id: '0.4', role: 'button', name: button } }).details;
      for (const button of ['Replace', 'Delete', 'Move to Trash', 'OK']) expect(act('500', button), `${app} ${button}`).not.toEqual(act('900', button));
      const key = (nodes: Seen[]) => inspect({ app, browser: false, risk: 'send', title: 't', nodes, truncated: false, on: { role: 'cell', name: 'Folder', keyboard: true } }).details;
      expect(key([...finder(), ...shown('500').slice(-1)])).not.toEqual(key([...finder(), ...shown('900').slice(-1)]));
      expect(key(shown('500', [{ id: '0.5', role: 'sheet', name: '' }]))).not.toEqual(key(shown('900', [{ id: '0.5', role: 'sheet', name: '' }])));
      const loose = (size: string) => shown(size).map((n) => ({ ...n, focused: n.id === '0.1.3' }));
      expect(key(loose('500'))).not.toEqual(key(loose('900')));
    }
    const near = (app: string, room: string) => inspect({ app, browser: false, risk: 'caution', title: 't', nodes: finder([], room), truncated: false, on: { id: '0.1.3', role: 'button', name: 'Share' } }).details;
    expect(near('Notes', '1.00')).not.toEqual(near('Notes', '2.00'));
  });
  it('one that shows nothing to read (a canvas), or a lone field that holds an address, is still refused', () => {
    for (const page of [[{ id: at, role: 'text area', name: 'FL canvas', value: 'http://127.0.0.1:49388/canvas.html' }], [{ id: at, role: 'text area', name: 'Link', value: 'https://example.com' }], [{ id: at, role: 'text area', name: 'Notes', value: 'some words' }, { id: `${at}.0`, role: 'text', name: 'some words' }], []]) expect(close(window(page)).missing).toBe('what the page shows');
  });
});

describe('the expense form of the acceptance task, in Safari and Edge', () => {
  const form: (Near & { id: string })[] = [
    ...(['Merchant=CORNER CAFE', 'Date=2026-12-18', 'Total=42.50', 'Tip=4.50'].flatMap((f, i) => [{ id: `0.1.${i}.0`, role: 'text', name: f.split('=')[0] }, { id: `0.1.${i}.1`, role: 'text field', name: f.split('=')[0], value: f.split('=')[1] }])),
    { id: '0.1.4.0', role: 'button', name: 'Save draft' }, { id: '0.1.4.1', role: 'button', name: 'Submit expense' },
  ];
  const page = form.map((n) => [n.name, n.value].filter(Boolean).join(' ')).join(' ');
  const pressed = (name: string, effect: (typeof EFFECTS)[number]) => decide({ effect, app: 'Safari', web: true, how: 'press', role: 'button', name, base: 'browser', suspected: worse('browser', worse(controlRisk(name), isVagueControl(name) ? aroundRisk('Expense · Merchant · Date · Total · Tip', name) : 'none')), form: form.filter((n) => n.name !== name), page });
  it('"Save draft" beside a total is asked for by the rules when the agent says nothing, and goes on when it says what it does', () => {
    // Why the test's agent, which spoke only where silence alone was the reason, never got to say it.
    expect(pressed('Save draft', 'unknown')).toEqual({ risk: 'money' });
    expect(pressed('Save draft', 'reversible')).toEqual({ risk: 'browser' });
  });
  it('"Submit expense" stops as money, whatever is said', () => {
    for (const effect of EFFECTS) expect(pressed('Submit expense', effect).risk, effect).toBe('money');
  });
});

describe("the Save As dialog's file name, a list that is written in (Notepad)", () => {
  const form = [{ id: '0.1', role: 'button', name: 'Open' }];
  const fill = (effect: (typeof EFFECTS)[number]) => decide({ effect, app: 'notepad', web: false, how: 'select', chosen: true, role: 'combo box', name: 'File name:', value: 'test.py', base: 'none', suspected: 'none', question: 'File name: Save as type: Encoding:', form, page: '' });
  it('is asked for only because nothing was said of it', () => {
    expect(fill('unknown')).toEqual({ risk: 'caution', unsaid: true });
    expect(fill('read_only')).toEqual({ risk: 'none' });
    expect(fill('irreversible').risk).toBe('caution');
  });
});
