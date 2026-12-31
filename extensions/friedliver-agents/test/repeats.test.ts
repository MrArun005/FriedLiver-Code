import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { again, did, extras, newRepeats } from '../src/shared/repeats';

const APP = 'Chromium';
const at = (url: string, was?: string) => `~ #0.1 text field "Address and search bar" = "${url}"${was ? ` (was text field "Address and search bar" = "${was}")` : ''}`;
const press = (id: string, effect = 'irreversible') => ({ tool: 'system_ui_act', app: APP, id, action: 'press', effect }) as unknown as SystemCall;
const fill = (id: string, value: string) => ({ tool: 'system_ui_act', app: APP, id, action: 'set_value', value, effect: 'reversible' }) as unknown as SystemCall;
const read = { tool: 'system_ui_read', app: APP } as unknown as SystemCall;
const type = (text: string, app = 'LibreCAD') => ({ tool: 'system_ui_type', app, text }) as unknown as SystemCall;

describe('the same thing handed in twice', () => {
  const removed = () => {
    const r = newRepeats();
    did(r, read, at('shop/places'));
    expect(again(r, press('7'))).toBe(false);
    did(r, press('7'), `Done: Press button “Remove Old gym”.\n${at('shop/remove', 'shop/places')}`);
    did(r, press('1', 'read_only'), `Done: Press button “Back”.\n${at('shop/places', 'shop/remove')}`);
    return r;
  };
  it('after going back, the button that already went through is held once; pressed again after that it goes', () => {
    const r = removed();
    expect(again(r, press('7'))).toBe(true);
    expect(again(r, press('7'))).toBe(false);
  });
  it('another button of that page goes, and so does one that only looks', () => {
    const r = removed();
    expect(again(r, press('8'))).toBe(false);
    expect(again(r, press('7', 'read_only'))).toBe(false);
  });
  it('a form filled the same way is held, with other words in it goes, alone or as a plan', () => {
    const plan = (v: string) => ({ tool: 'system_ui_plan', app: APP, steps: [{ do: 'set_value', id: '3', value: v }, { do: 'press', id: '4', effect: 'irreversible' }] }) as unknown as SystemCall;
    const r = newRepeats();
    did(r, read, at('shop/basket'));
    did(r, plan('3'), `Done: all 2 steps.\n${at('shop/update', 'shop/basket')}`);
    did(r, read, at('shop/basket'));
    expect(again(r, plan('4'))).toBe(false);
    did(r, fill('3', '3'), 'Done: Fill Coffee.');
    expect(again(r, press('4'))).toBe(true);
  });
  it('a button that stays on its page, one that failed, and "Next" from page to page are never held', () => {
    const r = newRepeats();
    did(r, read, at('shop/a'));
    did(r, press('5'), 'Done: Press button “+”.');
    expect(again(r, press('5'))).toBe(false);
    did(r, press('6'), `Not confirmed: Press.\n${at('shop/b', 'shop/a')}`);
    did(r, read, at('shop/a'));
    expect(again(r, press('6'))).toBe(false);
    did(r, press('9'), `Done: Press button “Next”.\n${at('shop/p2', 'shop/a')}`);
    expect(again(r, press('9'))).toBe(false);
  });
  it('where no address can be read nothing is held', () => {
    const r = newRepeats();
    did(r, press('7'), 'Done: Press button “Send”.');
    expect(again(r, press('7'))).toBe(false);
  });
});

describe('the same words entered several times, told when it is saved', () => {
  const save = { tool: 'system_ui_plan', app: 'LibreCAD', steps: [] } as unknown as SystemCall;
  const saved = 'Done: all 2 steps in LibreCAD. Saved as “/x/hole.dxf”: the file is there now, 16445 bytes.';
  it('says how often, once', () => {
    const r = newRepeats();
    for (let i = 0; i < 3; i++) did(r, type('0,0\n'), 'Typed 4 characters');
    expect(extras(r, save, saved)).toContain('“0,0” was entered 3 times');
    expect(extras(r, save, saved)).toBe('');
  });
  it('not for what went in once, nor in a sheet or a letter, nor where nothing was saved', () => {
    const r = newRepeats();
    did(r, type('0,0\n'), 'Typed');
    did(r, type('25\n'), 'Typed');
    expect(extras(r, save, saved)).toBe('');
    for (let i = 0; i < 3; i++) did(r, type('0\n', 'LibreOffice Calc'), 'Typed');
    expect(extras(r, { ...save, app: 'LibreOffice Calc' } as SystemCall, saved)).toBe('');
    did(r, type('0,0\n'), 'Typed');
    expect(extras(r, save, 'Not done.')).toBe('');
  });
});
