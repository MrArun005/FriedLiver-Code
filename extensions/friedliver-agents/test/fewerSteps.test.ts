// Fewer turns for the same work: a plan's ids hold when the page is drawn again, an outline says nothing twice, a file is
// made in one call, a draft is not a send, and a search's later results do not void a Return.
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planFiles, type FilesDeps } from '../src/host/files';
import { toFirstHit } from '../src/host/system';
import { filesProblem, parseFiles } from '../src/shared/filesCall';
import { FULL_AUTO_INSTRUCTIONS } from '../src/shared/fullAuto';
import { sameAgain } from '../src/shared/namedSteps';
import { uiOutline, type PlanStep, type UiNode } from '../src/shared/system';
import { appWith } from './helpers/appWindow';

/** An inbox: each mail with its Archive and Flag; a notice at the top moves everything one on. */
const inbox = (mails: string[], notice = ''): UiNode[] => {
  let n = 0;
  const at = () => `0.0.${n++}`;
  return [
    { id: '0', role: 'window', name: 'Inbox' },
    { id: '0.0', role: 'web page', name: 'Inbox' },
    ...(notice ? [{ id: at(), role: 'text', name: notice }] : []),
    { id: at(), role: 'heading', name: 'Today' },
    ...mails.flatMap((m) => [{ id: at(), role: 'text', name: m }, { id: at(), role: 'button', name: 'Archive' }, { id: at(), role: 'button', name: 'Flag' }]),
  ];
};
const id = (nodes: UiNode[], mail: string, button = 'Archive') => nodes[nodes.findIndex((n) => n.name === mail) + (button === 'Archive' ? 1 : 2)].id;

describe('the same control on a page that was drawn again', () => {
  const was = inbox(['Ana', 'Bo', 'Cy']);
  it('is known by the words before it', () => {
    const now = inbox(['Bo', 'Cy'], 'Archived.');
    expect(sameAgain(was, id(was, 'Cy'), now)).toMatchObject({ id: id(now, 'Cy') });
    expect(sameAgain(was, id(was, 'Bo', 'Flag'), now)).toMatchObject({ id: id(now, 'Bo', 'Flag') });
  });
  it('is never another row that took its place', () => expect(sameAgain(was, id(was, 'Bo'), inbox(['Ana', 'Cy']))).toBe('other'));
  it('is not guessed between two that read alike', () => {
    const two = inbox(['Ana', 'Ana']);
    expect(sameAgain(two, id(two, 'Ana'), inbox(['Ana', 'Ana'], 'Saved.'))).toBeUndefined();
  });
});

describe('a plan on such a page', () => {
  const press = (i: string): PlanStep => ({ do: 'press', id: i, effect: 'reversible' });
  const desk = (after: (did: number) => string[]) => {
    const was = inbox(['Ana', 'Bo', 'Cy']);
    let did = 0;
    const a = appWith({ title: 'Inbox', nodes: was }, (_, s) => { s.win = { title: 'Inbox', nodes: inbox(after(++did), 'Archived.') }; });
    return { a, was };
  };
  it('presses each row that was meant, in one go', async () => {
    const { a, was } = desk((n) => ['Ana', 'Bo', 'Cy'].slice(n));
    await a.read();
    expect(await (await a.plan([press(id(was, 'Ana')), press(id(was, 'Bo')), press(id(was, 'Cy'))])).said()).toMatch(/^Done: all 3 steps/);
    expect(a.state.did).toHaveLength(3);
    expect(a.state.win.nodes.some((n) => n.name === 'Archive')).toBe(false);
  });
  it('finds every field of a form that a longer list pushed down, not only the first', async () => {
    const form = (items: number): UiNode[] => [
      { id: '0', role: 'window', name: 'List' }, { id: '0.0', role: 'web page', name: 'List' },
      ...Array.from({ length: items }, (_, n) => ({ id: `0.0.${n}`, role: 'text', name: `Item ${n}` })),
      { id: `0.0.${items}.0`, role: 'text field', name: 'What', value: '' }, { id: `0.0.${items}.1`, role: 'text field', name: 'Due', value: '' }, { id: `0.0.${items}.2`, role: 'button', name: 'Add' },
    ];
    let items = 1;
    const a = appWith({ title: 'List', nodes: form(1) }, (d, s) => {
      if (d.includes('press')) s.win = { title: 'List', nodes: form(++items) };
    });
    await a.read();
    const set = (n: number, value: string): PlanStep => ({ do: 'set_value', id: `0.0.1.${n}`, value, effect: 'reversible' });
    expect(await (await a.plan([set(0, 'Tea'), set(1, 'Mon'), press('0.0.1.2'), set(0, 'Milk'), set(1, 'Tue'), press('0.0.1.2')])).said()).toMatch(/^Done: all 6 steps/);
    expect(items).toBe(3);
  });
  it('stops where the row went by itself, and presses no other', async () => {
    const { a, was } = desk(() => ['Cy']);
    await a.read();
    expect(await (await a.plan([press(id(was, 'Ana')), press(id(was, 'Bo'))])).said()).toMatch(/^Stopped at step 2 of 2/);
    expect(a.state.did).toHaveLength(1);
  });
});

describe('a plan whose OK closes its dialog', () => {
  const doc = { title: 'Letter', nodes: [{ id: '0', role: 'window', name: 'Letter' }, { id: '0.0', role: 'button', name: 'Bold' }] };
  const desk = () => appWith({ title: 'Paragraph', window: '51', nodes: [{ id: '0', role: 'dialog', name: 'Paragraph' }, { id: '0.0', role: 'button', name: 'OK' }] }, (d, s) => { if (d === 'press OK') s.win = doc; });
  const ok: PlanStep = { do: 'press', id: '0.0', effect: 'reversible' };
  it('goes on with a shortcut, once, in the window under it', async () => {
    const a = desk();
    await a.read();
    expect(await (await a.plan([ok, { do: 'keys', keys: 'ctrl+s', effect: 'reversible' }])).said()).toMatch(/^Done: all 2 steps/);
    expect(a.state.did.filter((d) => d.startsWith('keys'))).toHaveLength(1);
  });
  it('presses nothing there by an id of the dialog', async () => {
    const a = desk();
    await a.read();
    expect(await (await a.plan([ok, ok])).said()).toMatch(/^Stopped at step 2 of 2/);
    expect(a.state.did).toEqual(['press OK']);
  });
});

describe('the outline', () => {
  it('says nothing twice, and where a link goes', () => {
    const text = uiOutline('Chrome', 'T', [
      { id: '0', role: 'web page', name: 'T' }, { id: '0.0', role: 'text', name: 'T' },
      { id: '0.1', role: 'link', name: 'Fern', url: 'http://x.test/fern' }, { id: '0.1.0', role: 'text', name: 'Fern' },
      { id: '0.2', role: 'date editor', name: 'Date' }, { id: '0.2.0.0', role: 'stepper', name: 'Month' }, { id: '0.3', role: 'text', name: '•' }, { id: '0.4', role: 'text', name: 'Fern', focused: true },
    ], false);
    expect(text.split('\n').slice(1).map((l) => l.trim().split(' ')[0])).toEqual(['#0', '#0.0', '#0.1', '#0.2', '#0.4']);
    expect(text).toContain('link "Fern" → http://x.test/fern');
  });
});

describe('create_file', () => {
  const dir = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'fl-new-')));
  const deps = { platform: process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux', home: dir, documents: [], trash: async () => {}, sensitive: (f: string) => f.includes('.ssh') } as unknown as FilesDeps;
  const make = async (name: string, text = 'a\n') => (await planFiles({ tool: 'system_files', action: 'create_file', paths: [path.join(dir, name)], text }, deps)).run(new AbortController().signal);
  it('writes the text as given, in a folder made for it', async () => {
    await make('new/a.csv', 'A,$1\n');
    expect(readFileSync(path.join(dir, 'new/a.csv'), 'utf8')).toBe('A,$1\n');
  });
  it('replaces nothing, makes nothing that runs, and stays out of private folders', async () => {
    writeFileSync(path.join(dir, 'b.txt'), 'mine');
    await expect(make('b.txt')).rejects.toThrow(/is there already/);
    expect(readFileSync(path.join(dir, 'b.txt'), 'utf8')).toBe('mine');
    for (const n of ['x.sh', 'x.desktop', 'x.html', '.bashrc', 'x']) await expect(make(n), n).rejects.toThrow(/plain text files/);
    await expect(make('.ssh/a.txt')).rejects.toThrow();
  });
  it('takes a path and its text', () => {
    const ok = (a: object) => parseFiles(a as Record<string, unknown>, (v): v is string => typeof v === 'string' && !!v);
    expect(ok({ action: 'create_file', path: '/a.txt', text: '' })).toMatchObject({ text: '' });
    for (const bad of [{ action: 'create_file', path: '/a.txt' }, { action: 'create_file', path: '/a.txt', text: 'x', to: '/b' }, { action: 'list', path: '/a', text: 'x' }]) expect(ok(bad)).toBeNull();
    expect(filesProblem({ action: 'create_file', path: '/a.txt' })).toMatch(/needs `text`/);
  });
});

describe('a search that goes on adding results', () => {
  const list = (...more: UiNode[]): UiNode[] => [{ id: '0', role: 'search field', name: 'Spotlight Search', value: 'Calculator' }, { id: '1', role: 'text', name: 'Calculator' }, ...more];
  it('is held to its first, which Return opens', () => {
    expect(toFirstHit(list({ id: '2', role: 'text', name: 'Tips' }))).toEqual(list());
  });
  it('is held to all of it where another row is selected', () => {
    const all = list({ id: '2', role: 'text', name: 'Tips', selected: true } as UiNode);
    expect(toFirstHit(all)).toBe(all);
  });
});

it('Full auto is told one set of rules, short, with no stop before deleting', () => {
  expect(FULL_AUTO_INSTRUCTIONS.length).toBeLessThan(1000);
  expect(FULL_AUTO_INSTRUCTIONS).toMatch(/money is spent.*exactly.*not to send.*Never type a password/s);
});

it('a mail of more than a line is read whole, a button\'s name is not longer than before', async () => {
  const mail = 'From you I need the pricing page by Friday. '.repeat(12).trim();
  const a = appWith({ title: 'Mail', nodes: [{ id: '0', role: 'window', name: 'Mail' }, { id: '0.0', role: 'text', name: mail }, { id: '0.1', role: 'button', name: mail }] }, () => {});
  const said = await a.read();
  expect(said).toContain(`text "${mail}"`);
  expect(said).not.toContain(`button "${mail}"`);
});
