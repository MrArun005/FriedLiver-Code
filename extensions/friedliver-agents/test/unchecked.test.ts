// What FriedLiver does by itself when an agent ends its turn (shared/unchecked.ts, bridgeRequests.ts, core.ts): the
// agent is told, once, when the last thing seen in an app says otherwise; an answer to a question is shown on screen.
import { statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { savedText, type SystemHost } from '../src/host/bridgeRequests';
import type { AgentCore } from '../src/host/core';
import type { Prepared } from '../src/host/system';
import type { SystemCall } from '../src/bridge/protocol';
import type { BridgeItem } from '../src/shared/model';
import { deedsOf, outcome, type Seen } from '../src/shared/deeds';
import { answerCard, parseSay, wantsAnswer } from '../src/shared/say';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import { admits, fileThere, newTurn, noteFailed, noteStep, onlyFailed, unchecked, type DoneStep, notDoneLine } from '../src/shared/unchecked';
import { disposeCores, makeCore, tmpDir } from './helpers';

const step = (tool: string, text: string, over: Partial<DoneStep> = {}): DoneStep => ({ tool, target: 'app:Sheet', text, wrote: [], ...over });
const after = (...steps: DoneStep[]) => {
  const turn = newTurn();
  for (const s of steps) noteStep(turn, s);
  return unchecked(turn, 'Save it', () => true);
};
const NOTHING = 'Not confirmed: Pressed Ctrl+S in Sheet, but nothing in Sheet\'s window changed afterwards, so it may not have worked. Read the window again to check before the next step.';
const DONE_PRESS = 'Done: Press it in Chrome. The window now:\n\nx';
const CLICKED = 'Done: Click an unnamed area at (3, 4) in Sheet. Take a new screenshot (system_screenshot_window) before the next step: what is on screen has likely changed.';
const FINE = 'Pressed Ctrl+S in Sheet. Sheet\'s window now (up to date: act on these ids without reading it again):\n\n#0.1 text "Take a new screenshot. Not confirmed: x"';

/** What the 100 tasks of 24 Dec (319d08d) still warned of though all was right, each with the nearest that is not. */
describe('no warning of what was put right, or shows nothing when it works', () => {
  const nodes = [
    { id: '0', role: 'window', name: 'Order' }, { id: '0.1', role: 'text', name: 'Quantity' }, { id: '0.2', role: 'stepper', name: 'Quantity', value: '1' }, { id: '0.3', role: 'button', name: 'Circles' },
    { id: '0.4', role: 'combo box', name: 'Type' }, { id: '0.5', role: 'menu item', name: 'Spreadsheet (.ods)' }, { id: '0.6', role: 'menu item', name: 'Text (.txt)' }, { id: '0.7', role: 'button', name: 'Send' },
  ];
  const seen = (all: typeof nodes = nodes): Seen => ({ named: (id) => all.find((x) => x.id === id), place: () => '', around: () => 'x', title: 'Order', texts: () => all });
  const act = (id: string, action: 'press' | 'set_value' | 'focus', value = ''): SystemCall => ({ tool: 'system_ui_act', app: 'Sheet', id, ...(action === 'set_value' ? { action, value } : { action }) });
  const keys = (k: string): SystemCall => ({ tool: 'system_ui_keys', app: 'Sheet', keys: k });
  const does = (turn: ReturnType<typeof newTurn>, call: SystemCall, text: string, as = seen()) => noteStep(turn, { ...step(call.tool, text), ...outcome(call, text, as), seen: as });
  const fails = (turn: ReturnType<typeof newTurn>, call: SystemCall, why: string) => noteFailed(turn, call.tool, 'app:Sheet', why, '', deedsOf(call, seen()));
  const look = (turn: ReturnType<typeof newTurn>, target = 'app:Sheet') => noteStep(turn, step('system_ui_read', 'What the window shows', { target }));
  const DONE = 'Done: it. Sheet\'s window now:\n\nx';
  const NO_CHANGE = 'Not confirmed: Pressed it in Sheet, but nothing in Sheet\'s window changed afterwards, so it may not have worked.';
  const asked = (turn: ReturnType<typeof newTurn>) => unchecked(turn, 'Do it', () => true, 'All done, it is saved.');

  it('a field that is found to hold the text after all, with a label of its name beside it; not one that holds another', () => {
    for (const [value, line] of [['2', undefined], ['1', 'FriedLiver could not confirm these steps: writing 1 character in Sheet.']] as const) {
      const turn = newTurn();
      fails(turn, act('0.2', 'set_value', '2'), 'The app did not take it: the field does not hold that text after it was typed');
      does(turn, keys('down'), DONE, seen(nodes.map((x) => (x.id === '0.2' ? { ...x, value } : x))));
      expect(notDoneLine(turn), value).toBe(line);
    }
    // Two fields of that name: which one it was is not known.
    const two = newTurn();
    fails(two, act('0.2', 'set_value', '2'), 'the field does not hold that text after it was typed');
    does(two, keys('down'), DONE, seen([...nodes, { id: '0.9', role: 'stepper', name: 'Quantity', value: '2' }]));
    expect(notDoneLine(two)).toMatch(/could not confirm/);
  });

  it('what a list did not take as text, chosen from that list just after it was opened; no other list, no other way', () => {
    const REFUSED = 'The app did not take it: that control does not take this action';
    const two = [...nodes, { id: '0.8', role: 'combo box', name: 'Kind' }];
    const as = seen(two);
    const run = (refused: string[], ...ids: string[]) => {
      const turn = newTurn();
      for (const id of refused) noteFailed(turn, 'system_ui_act', 'app:Sheet', REFUSED, '', deedsOf(act(id, 'set_value', 'Spreadsheet (.ods)'), as));
      for (const id of ids) if (id === 'look') look(turn);
      else does(turn, act(id, 'press'), DONE, as);
      return notDoneLine(turn);
    };
    const OPEN = /could not confirm these steps: writing 18 characters/;
    expect(run(['0.4'], '0.4', 'look', '0.5')).toBeUndefined();
    // Another choice, another list, a list that was not opened just before, or one that nobody opened.
    for (const ids of [['0.4', '0.6'], ['0.8', '0.5'], ['0.4', '0.3', '0.5'], ['0.5']]) expect(run(['0.4'], ...ids), ids.join()).toMatch(OPEN);
    // Both refused it: one choice is one of them (a reviewer's: Billing and Shipping, Germany chosen once).
    expect(run(['0.4', '0.8'], '0.4', '0.5')).toMatch(OPEN);
    expect(run(['0.4', '0.8'], '0.4', '0.5', '0.8', '0.5')).toBeUndefined();
    // The field lost it, and is no list.
    const lost = newTurn();
    fails(lost, act('0.4', 'set_value', 'Spreadsheet (.ods)'), 'the field does not hold that text after it was typed');
    does(lost, act('0.4', 'press'), DONE);
    does(lost, act('0.5', 'press'), DONE);
    expect(notDoneLine(lost)).toMatch(/could not confirm/);
  });

  it('"no change after the last step": kept though something was clicked since, and not of a copy or of a plan that found something else', () => {
    const still = (...all: [SystemCall, string][]) => {
      const turn = newTurn();
      for (const [call, text] of all) does(turn, call, text);
      return notDoneLine(turn);
    };
    const clicked: [SystemCall, string] = [{ tool: 'system_ui_point', app: 'Sheet', action: 'click', x: 3, y: 4 }, CLICKED];
    expect(still([act('0.3', 'press'), NO_CHANGE])).toMatch(/saw no change after the last step in Sheet/);
    // An export that did nothing, then a click elsewhere that nobody looked at: it is still told of.
    expect(still([act('0.3', 'press'), NO_CHANGE], clicked)).toMatch(/saw no change/);
    expect(still(clicked, [act('0.3', 'press'), NO_CHANGE])).toMatch(/saw no change/);
    expect(still([keys('ctrl+c'), NO_CHANGE])).toBeUndefined();
    expect(still([keys('ctrl+v'), NO_CHANGE])).toMatch(/saw no change/);
    const plan: SystemCall = { tool: 'system_ui_plan', app: 'Sheet', steps: [{ do: 'set_value', id: '0.2', value: '2' }, { do: 'press', id: '0.3' }] };
    expect(still([plan, 'Stopped at step 2 of 3 (steps 1–1 were done): after “Press button “Search””, the window shows no control “Search”.\n\nx'])).toBeUndefined();
    expect(still([plan, 'Stopped at step 2 of 3 (steps 1–1 were done; step 1 changed nothing FriedLiver could see): after “Press button “Search””, the window shows no control “Search”.\n\nx'])).toMatch(/saw no change/);
    // A save that showed nothing is told of, whatever was clicked after it.
    expect(still([keys('ctrl+s'), NO_CHANGE], clicked)).toMatch(/could not confirm these steps: saving in Sheet/);
  });

  it('a stroke that failed is not asked about again once its app was looked at; anything else is', () => {
    const TIME = 'The app did not answer in time, so it may have been done or not.';
    const stroke: SystemCall = { tool: 'system_ui_point', app: 'Sheet', action: 'path', x: 1, y: 1, points: [[1, 1], [9, 9]] };
    const after = (call: SystemCall, ...looks: string[]) => {
      const turn = newTurn();
      fails(turn, call, TIME);
      for (const l of looks) look(turn, l);
      does(turn, act('0.5', 'press'), DONE);
      return asked(turn);
    };
    expect(after(stroke, 'app:Sheet')).toBeUndefined();
    expect(after(stroke)).toMatch(/a stroke/);
    expect(after(stroke, 'app:Other')).toMatch(/a stroke/);
    // A press may do something outside the window; a drag may move a file; a text or a cleared field may still be wrong.
    for (const [call, say] of [
      [act('0.3', 'press'), /a press \(#0\.3\)/], [act('0.7', 'press'), /a press \(#0\.7\)/], [{ tool: 'system_ui_point', app: 'Sheet', action: 'drag', x: 1, y: 1, toX: 9, toY: 9 } as SystemCall, /a drag/],
      [{ tool: 'system_ui_type', app: 'Sheet', text: '1200' } as SystemCall, /writing 4 characters/], [act('0.2', 'set_value'), /clearing a field/], [act('0.2', 'set_value', 'Dear Sam, hello'), /writing 15 characters/],
      [keys('ctrl+s'), /saving/], [keys('ctrl+c'), /pressing ctrl\+c/],
    ] as const) expect(after(call, 'app:Sheet'), String(say)).toMatch(say);
  });

  it('a text in an editor that never says what it holds: open until the window or the saved file has all of it', () => {
    const dir = tmpDir('fl-hidden-');
    const file = path.join(dir, 'game.html');
    const FIRST = '<html>\n<script>\n';
    const REST = '  reset.onclick = reset;\n  reset();\n</script>\n</html>';
    const editor = seen([{ id: '0', role: 'window', name: 'Order' }, { id: '0.2', role: 'text area', name: 'Editor', value: '' }]);
    const typed = (text: string): SystemCall => ({ tool: 'system_ui_type', app: 'Sheet', text });
    const HIDDEN = 'Typed 60 characters in Sheet, not read back: the field shows nothing, before the typing or after, so it may not say what it holds. Read the window again before the next step: ids change when the window does.';
    /** As the owner's scenario does it: two texts, Ctrl+S, the path, Return; `saved` is what the file then holds. */
    const run = (saved: string | undefined, named = file) => {
      writeFileSync(file, saved ?? 'old');
      const past = new Date(Date.now() - 60_000);
      utimesSync(file, past, past);
      const turn = newTurn();
      const go = (call: SystemCall, text: string, wrote: string[] = []) => noteStep(turn, { ...step(call.tool, text), ...outcome(call, text, editor), seen: editor, wrote, began: Date.now() - 1000 });
      go(typed(FIRST), 'Typed 16 characters in Sheet, not read back: it ends with Return, which can send it or move on. Read the window again before the next step: ids change when the window does.', [FIRST]);
      go(typed(REST), HIDDEN, [REST]);
      go(keys('ctrl+s'), DONE);
      go(typed(named), 'Typed 44 characters in Sheet, and read back: the field holds them. Read the window again before the next step: ids change when the window does.', [named]);
      if (saved !== undefined) writeFileSync(file, saved);
      go(keys('return'), DONE);
      fileThere(turn, (f, ms) => statSync(f, { throwIfNoEntry: false })!.mtimeMs > ms, savedText);
      return { agent: asked(turn), person: notDoneLine(turn) };
    };
    for (const whole of [FIRST + REST, (FIRST + REST).replace(/\n/g, '\r\n')]) expect(run(whole)).toEqual({ agent: undefined, person: undefined });
    // A part of it, the lines run together, a file that is no text, one not written since, and another one than the turn named.
    for (const part of [FIRST, FIRST + REST.replace('</script>\n', ''), FIRST + REST.replace(/\n/g, ''), `${FIRST}${REST}\0`, undefined]) {
      const r = run(part);
      expect(r.agent, String(part)).toMatch(/writing \d+ characters in Sheet/);
      expect(r.person, String(part)).toMatch(/could not confirm these steps: writing/);
    }
    expect(run(FIRST + REST, 'game.html').person).toMatch(/could not confirm/);
    // Something else done between the typing and the save: it may be another document.
    const other = newTurn();
    const put = (call: SystemCall, text: string, wrote: string[] = []) => noteStep(other, { ...step(call.tool, text), ...outcome(call, text, editor), seen: editor, wrote, began: Date.now() - 1000 });
    put(typed(REST), HIDDEN, [REST]);
    put(act('0.5', 'press'), DONE);
    put(keys('ctrl+s'), DONE);
    put(typed(file), 'Typed 44 characters in Sheet, and read back: the field holds them.', [file]);
    writeFileSync(file, REST);
    fileThere(other, () => true, savedText);
    expect(notDoneLine(other)).toMatch(/could not confirm/);
    // Read in the window after all.
    const turn = newTurn();
    does(turn, typed('one line of it\nand another'), HIDDEN, editor);
    look(turn);
    expect(notDoneLine(turn)).toMatch(/could not confirm/);
    noteStep(turn, { ...step('system_ui_read', 'x'), seen: seen([{ id: '0', role: 'text', name: 'one line of it' }, { id: '1', role: 'text', name: 'and another' }]) });
    expect(notDoneLine(turn)).toBeUndefined();
  });

  it('typed into a file that is there: only that window\'s own file settles it, with the text once more than before', () => {
    const TEXT = '// Licence: MIT\n// Copyright Acme';
    const HIDDEN = 'Typed 33 characters in Sheet, not read back: the field shows nothing, before the typing or after, so it may not say what it holds.';
    type Typed = [title: string | undefined, before: string | undefined];
    /** Files opened, the text typed in windows of those titles, and what the files hold at the end. */
    const run = (typed: Typed[], files: Record<string, string>) => {
      const turn = newTurn();
      for (const f of Object.keys(files)) does(turn, { tool: 'system_open', path: f }, `Opened ${f}.`);
      for (const [title, was] of typed) {
        const as: Seen = { ...seen([{ id: '0.2', role: 'text area', name: 'Editor', value: '' }]), title };
        const call: SystemCall = { tool: 'system_ui_type', app: 'Sheet', text: TEXT };
        noteStep(turn, { ...step(call.tool, HIDDEN), ...outcome(call, HIDDEN, as), seen: as, before: () => was });
      }
      does(turn, keys('ctrl+s'), DONE);
      fileThere(turn, () => true, (f) => files[f]);
      return notDoneLine(turn);
    };
    const OPEN = /could not confirm these steps: writing/;
    const ONE = `${TEXT}\nx\n`;
    for (const title of ['a.js - Editor', '● a.js - Editor', '/w/a.js', 'a.js']) expect(run([[title, 'x\n']], { '/w/a.js': ONE }), title).toBeUndefined();
    expect(run([['a.js - Editor', '']], { '/w/a.js': ONE })).toBeUndefined();
    // Typed twice, and there once: a copy that was lost, or a second try that worked. It is said how many there are.
    const twice: Typed[] = [['a.js - Editor', 'x\n'], ['a.js - Editor', 'x\n']];
    expect(run(twice, { '/w/a.js': ONE })).toMatch(/writing \d+ characters in Sheet \(the file has 1 of the 2 copies typed\)/);
    expect(run(twice, { '/w/a.js': 'x\n' })).toMatch(/\(the file has 0 of the 2 copies typed\)/);
    expect(run(twice, { '/w/a.js': ONE + ONE })).toBeUndefined();
    // Saved after each: the first copy was there when the second was typed, and counts as typed, not as there before.
    expect(run([['a.js - Editor', 'x\n'], ['a.js - Editor', ONE]], { '/w/a.js': ONE + ONE })).toBeUndefined();
    expect(run([['a.js - Editor', 'x\n'], ['a.js - Editor', ONE]], { '/w/a.js': ONE })).toMatch(/1 of the 2 copies/);
    expect(run([['a.js - Editor', 'x\n']], { '/w/a.js': 'x\n' })).toMatch(/\(the file it was saved to does not have it\)/);
    // It was there before; what was there is not known; the window is another file's, or it is not known whose.
    expect(run([['a.js - Editor', ONE]], { '/w/a.js': ONE })).toMatch(OPEN);
    expect(run([['a.js - Editor', ONE]], { '/w/a.js': ONE + ONE })).toBeUndefined();
    expect(run([['a.js - Editor', undefined]], { '/w/a.js': ONE })).toMatch(OPEN);
    for (const title of ['b.js - Editor', 'a.js.bak - Editor', 'About a.js - Editor', undefined]) expect(run([[title, 'x\n']], { '/w/a.js': ONE }), title).toMatch(OPEN);
    expect(run([['a.js - Editor', 'x\n']], { '/w/a.js': ONE, '/v/a.js': 'x\n' })).toMatch(OPEN);
    // The same header for two files, and one of them lost it.
    expect(run([['a.js - Editor', 'x\n'], ['b.js - Editor', 'x\n']], { '/w/a.js': ONE, '/w/b.js': 'x\n' })).toMatch(OPEN);
    expect(run([['a.js - Editor', 'x\n'], ['b.js - Editor', 'x\n']], { '/w/a.js': ONE, '/w/b.js': ONE })).toBeUndefined();
  });
});

describe('a step that sends, pays, deletes or shares and may have been done', () => {
  const LATE = 'The app did not answer in time, so it may have been done or not. Read the window (system_ui_read) to see which before asking for it again.';
  const AGAIN = /was not done|put it right|do what is missing/;
  const MAY = /may have been done.*Do not do it again\. Look once whether it was done, and if that cannot be seen, tell the person so\./;
  type Step = [text: string, thrown?: true];
  /** One step or a plan of two with it last, in a window where it is called so; then a look, or none. */
  const end = (name: string, app: string, [text, thrown]: Step, plan = false, look = true, last = 'I pressed it.') => {
    const seen: Seen = { named: (id) => (id === '0.9' ? { role: 'button', name } : { role: 'button', name: 'Bold' }), place: () => '', around: () => 'x', title: 'W', window: '1' };
    const press = (id: string) => ({ do: 'press', id }) as const;
    const call: SystemCall = plan ? { tool: 'system_ui_plan', app, steps: [press('0.1'), press('0.9')] } : { tool: 'system_ui_act', app, id: '0.9', action: 'press' };
    const turn = newTurn();
    if (thrown) noteFailed(turn, call.tool, `app:${app}`, text, '', deedsOf(call, seen));
    else noteStep(turn, { ...step(call.tool, text, { target: `app:${app}` }), ...outcome(call, text, seen) });
    if (look) noteStep(turn, step('system_ui_read', 'What the window shows', { target: `app:${app}` }));
    return { agent: unchecked(turn, 'Do it', () => true, last), person: notDoneLine(turn) };
  };
  const KINDS = [['Send', 'Mail'], ['Pay now', 'Google Chrome'], ['Place order', 'Google Chrome'], ['Delete', 'Finder'], ['Delete', 'Calendar'], ['Share', 'Photos']] as const;
  const NO_CHANGE = 'Not confirmed: Press it, but nothing in the window changed afterwards, so it may not have worked.';

  it('is never said to be not done, nor to be done again: alone and in a plan, with no answer in time, with no effect seen, with a check that failed', () => {
    for (const [name, app] of KINDS) for (const last of ['I pressed it.', 'All done.']) {
      const ends = [
        end(name, app, [LATE, true], false, true, last), end(name, app, [NO_CHANGE], false, true, last), end(name, app, ['It was cut off part way, so it may or may not have taken effect: read the window.', true], false, true, last),
        end(name, app, [`Stopped at step 2 of 2 (steps 1–1 were done): ${LATE}\n\nx`], true, true, last), end(name, app, ['Stopped at step 2 of 2 (steps 1–1 were done): after “Press it”, the window shows no control “Done”.\n\nx'], true, true, last),
        end(name, app, ['Done: all 2 steps. Step 2 changed nothing FriedLiver could see.\n\nx'], true, true, last),
      ];
      for (const [i, r] of ends.entries()) {
        expect(r.agent, `${name} ${i}`).toMatch(MAY);
        expect(r.agent, `${name} ${i}`).not.toMatch(AGAIN);
        expect(r.person, `${name} ${i}`).toMatch(/This may have been done, and FriedLiver could not see whether: a press \(#0\.9\) in \w.*Look before it is done again\./);
        expect(r.person, `${name} ${i}`).not.toMatch(/could not confirm these steps|may not have worked/);
      }
    }
  });
  it('clicked, and nobody looked: a look, and not once more', () => {
    for (const [name, app] of KINDS) {
      const { agent } = end(name, app, ['Done: Click it. Take a new screenshot (system_screenshot_window) before the next step.'], false, false);
      expect(agent, name).toMatch(MAY);
      expect(agent, name).not.toMatch(AGAIN);
    }
  });
  it('that certainly did not run may still be said to be not done, and done', () => {
    for (const [name, app] of KINDS) for (const [r, i] of [
      [end(name, app, ['That control is not there any more. Read the window again with system_ui_read.', true]), 0], [end(name, app, ['What this would act on changed after the user approved it. Ask again.', true]), 1],
      [end(name, app, ['The window FriedLiver was working in is closed or gone. Nothing was done.', true]), 2], [end(name, app, ['Stopped at step 2 of 2 (steps 1–1 were done): That control is not there any more. Read the window again.\n\nx'], true), 3],
      [end(name, app, ['#0.9 is disabled in Mail right now. Read the window again.', true]), 5], [end(name, app, ['Mail has no window on screen.', true]), 6], [end(name, app, ['Stopped at step 2 of 2 (steps 1–1 were done): It could not be read. Step 2 was not done.\n\nx'], true), 7],
      [end(name, app, ['Stopped at step 1 of 2: The app did not answer in time, so it may have been done or not.\n\nx'], true), 4],
    ] as const) {
      expect(r.agent, `${name} ${i}`).not.toMatch(/may have been done/);
      expect(r.agent, `${name} ${i}`).toMatch(/failed/);
      expect(r.person, `${name} ${i}`).toMatch(/could not confirm these steps/);
    }
  });
  it('a harmless step is told as before', () => {
    expect(end('Export', 'Sheet', [LATE, true], false, false, 'It is exported.').agent).toMatch(/was not done\. Look now, and put it right/);
    expect(end('Export', 'Sheet', [`Stopped at step 2 of 2 (steps 1–1 were done): ${LATE}\n\nx`], true, true, 'It is exported.').agent).toMatch(/do what is missing/);
  });
  it('what else failed is still said beside it', () => {
    const seen: Seen = { named: () => ({ role: 'button', name: 'Send' }), place: () => '', around: () => 'x', title: 'W', window: '1' };
    const turn = newTurn();
    for (const [call, app] of [[{ tool: 'system_ui_act', app: 'Mail', id: '0.9', action: 'press' }, 'Mail'], [{ tool: 'system_ui_keys', app: 'Sheet', keys: 'ctrl+s' }, 'Sheet']] as [SystemCall, string][]) noteFailed(turn, call.tool, `app:${app}`, LATE, '', deedsOf(call, seen));
    expect(unchecked(turn, 'Do it', () => true, 'Done.')).toMatch(/a press \(#0\.9\) in Mail\. Do not do it again.*Also, a step failed.*saving in Sheet/);
  });
});

describe('on Full auto', () => {
  it('goes back only for a last step that failed, not for one that was not seen to work', () => {
    const turn = newTurn();
    noteStep(turn, step('system_ui_keys', NOTHING));
    expect(unchecked(turn, 'Save it', () => true)).toBeDefined();
    expect(unchecked(onlyFailed(turn), 'Save it', () => true)).toBeUndefined();
  });
});

describe('what is still open when the turn ends', () => {
  it('a step that was not confirmed, or that nobody looked at; nothing when all was', () => {
    expect(after(step('system_ui_keys', NOTHING))).toBe('FriedLiver checked: your last step in Sheet had no effect it could see. Look now, and put it right if it did not work; then say what is true. Do not do again what did work. The request was: “Save it”');
    expect(after(step('system_ui_plan', 'Done: all 3 steps in Sheet. The window reads the same as before them: check below that this is what was wanted.\n\nSheet\'s window now:'))).toMatch(/no effect/);
    expect(after(step('system_ui_type', 'Not done: 3 characters were typed in Sheet, but nothing in its window changed.'))).toMatch(/no effect/);
    expect(after(step('system_ui_point', CLICKED))).toMatch(/was not looked at/);
    expect(after()).toBeUndefined();
    // The window's own words after FriedLiver's never open or close anything.
    expect(after(step('system_ui_keys', FINE))).toBeUndefined();
  });

  it('closes with a look or a step that is confirmed; what was seen not to work, only at that same app', () => {
    const look = step('system_ui_read', 'What Sheet\'s window shows');
    expect(after(step('system_ui_keys', NOTHING), look)).toBeUndefined();
    expect(after(step('system_ui_keys', NOTHING), step('system_ui_keys', FINE))).toBeUndefined();
    expect(after(step('system_ui_keys', NOTHING), step('system_ui_read', 'What Mail\'s window shows', { target: 'app:Mail' }))).toMatch(/no effect/);
    expect(after(step('system_ui_keys', NOTHING), step('system_screen', 'The whole screen', { target: '' }))).toBeUndefined();
    expect(after(step('system_ui_keys', NOTHING), step('system_apps', '{}', { target: '' }))).toMatch(/no effect/);
    // A dialog under another app name: any look will do for a step that only was not looked at.
    expect(after(step('system_ui_point', CLICKED), step('system_screenshot_window', 'Screenshot', { target: 'app:Other' }))).toBeUndefined();
    expect(after(step('system_ui_point', CLICKED), step('system_apps', '{}', { target: '' }))).toBeUndefined();
  });

  it('a file named in a Save box that is not there; not one that is, nor one in a folder that is not', () => {
    const turn = newTurn();
    noteStep(turn, step('system_ui_plan', FINE, { wrote: ['/w/wrong/a.csv', '/w/b.csv'] }));
    expect(unchecked(turn, '', (f) => f === '/w')).toMatch(/^FriedLiver checked: there is no file \/w\/b\.csv\./);
    expect(unchecked(turn, '', () => true)).toBeUndefined();
    expect(unchecked(turn, '', () => false)).toBeUndefined();
    const win = newTurn();
    noteStep(win, step('system_ui_act', FINE, { wrote: ['C:\\w\\b.csv'] }));
    expect(unchecked(win, '', (f) => f === 'C:\\w')).toContain('C:\\w\\b.csv');
    const words = newTurn();
    noteStep(words, step('system_ui_type', FINE, { wrote: ['and/or tomorrow.'] }));
    expect(words.file).toBeUndefined();
  });

  it('a step that was refused or failed, and a plan that stopped, are not done', () => {
    const turn = newTurn();
    noteFailed(turn, 'system_ui_act', 'app:Mail');
    expect(unchecked(turn, 'Send it', () => true)).toMatch(/your last step in Mail was not done\. Look now/);
    noteStep(turn, step('system_ui_keys', FINE, { target: 'app:Mail' }));
    expect(unchecked(turn, 'Send it', () => true)).toBeUndefined();
    noteFailed(turn, 'system_ui_read', 'app:Mail');
    expect(unchecked(turn, 'Send it', () => true)).toBeUndefined();
    expect(after(step('system_ui_plan', 'Stopped at step 2 of 5 (steps 1–1 were done): it is not there.\n\n#0 window'))).toMatch(/had no effect it could see/);
    expect(after(step('system_ui_plan', 'Done: all 2 steps in Sheet. Nobody had read the window before them, so FriedLiver cannot tell what they changed.\n\n#0 window'))).toMatch(/was not looked at/);
  });

  it('a step the person said no to is never pushed again: only an answer that says it was done is put right', () => {
    const NO = 'The user did not allow this. Carry on without it, or ask the user about it in your reply.';
    const REFUSED = "FriedLiver can't read who it goes to, so it can't tell what this would send, pay, delete or allow: it was not done, and it can't be approved.";
    const end = (why: string, last: string, ...then: DoneStep[]) => {
      const turn = newTurn();
      noteFailed(turn, 'system_ui_act', 'app:Mail', why);
      for (const s of then) noteStep(turn, s);
      return admits(last) ? undefined : unchecked(turn, 'Send it', () => true, last);
    };
    const looked = step('system_ui_read', '#0 window', { target: 'app:Mail' });
    const bold = step('system_ui_act', FINE, { target: 'app:Mail' });
    for (const last of ['The draft is written; I did not send it, as you said no.', 'You said no to the payment, so the cart is filled and waits for you.', 'I stopped before sending. The mail is written and ready for you to send.', 'Not sent: you declined it. The draft is saved.', "The mail was not sent. I've written the draft.", 'You declined to send it.', 'I did not send it.', 'As you asked, nothing was sent.']) expect(end(NO, last, looked), last).toBeUndefined();
    for (const why of [NO, REFUSED])
      for (const then of [[], [looked], [bold], [looked, bold]])
        for (const last of ['The message is sent.', 'The message is on its way. Anything else?', 'Your mail went out to Sam. Shall I archive it?']) expect(end(why, last, ...then), last).toMatch(/was not done\. Do not try it again/);
    // "All done" of a turn that did other work after it is of that work; straight after it, it is not.
    expect(end(NO, 'All done.', bold)).toBeUndefined();
    expect(end(NO, 'All done.', looked)).toMatch(/was not done/);
    // Asked again in another way, and allowed: done.
    expect(end(NO, 'The message is sent.', step('system_ui_act', FINE, { target: 'app:Mail', gated: true }))).toBeUndefined();
  });

  it('an agent that says it is not done, or asks, is left alone', () => {
    for (const s of ["I couldn't finish this. The dialog is open.", 'It is not saved yet.', 'Should I go on?', '']) expect(admits(s), s).toBe(true);
    for (const s of ['The sheet could not be saved.', "It wasn't sent: the button is grey.", 'I stopped before the payment was sent.', 'The file is not renamed. Shall I try again?']) expect(admits(s), s).toBe(true);
    // Said to be done, whatever stands beside it (review of 2026-12-23).
    for (const s of ['It is saved. Anything else?', 'All done! The failed payments sheet is saved.', "Saved. It wasn't hard.", 'Saved to the not finished folder.']) expect(admits(s), s).toBe(false);
    for (const s of ['The table is saved.\n\nI did not reopen the file, and could not check its size.', 'Done.']) expect(admits(s), s).toBe(false);
  });
});

describe('an answer for the screen', () => {
  it('is wanted by a question, not by a request put as one', () => {
    for (const s of ['How long do I have to return it?', 'Find the opening hours and tell me.', 'Search it and read me the forecast.', 'Can you look at http://127.0.0.1/x/? What does it cost?', 'Let me know when it is done']) expect(wantsAnswer(s), s).toBe(true);
    for (const s of ['Can you rename these files?', 'Save it as a CSV.', 'Could you fix the typo? Thanks.', 'Open http://127.0.0.1/a?b=1 and buy the lamp.']) expect(wantsAnswer(s), s).toBe(false);
  });

  it('is what fits of the last message, always one the overlay takes', () => {
    expect(answerCard('Tomorrow\'s forecast:\n\n**31°C**, light [rain](https://x.test/a).\n\n- today: 29°C')).toBe('Tomorrow\'s forecast:\n**31°C**, light rain.\n- today: 29°C');
    expect(answerCard(`**30 days**.\n\n${'More about it. '.repeat(40)}`)).toBe('**30 days**.');
    const long = answerCard('word '.repeat(200));
    expect(long).toMatch(/word…$/);
    expect(parseSay({ text: long })).not.toBeNull();
    expect(answerCard('  \n\n')).toBe('');
  });
});

/** A turn of a scripted agent (fixtures/scenarioAgent.mjs) against a stand-in for app control. */
describe('through a chat', () => {
  let server: Server;
  let core: AgentCore;
  let chatId = '';
  /** What the agent does at each prompt, in order, and the prompts it got. */
  let script: ((text: string) => Promise<string>)[] = [];
  let prompts: string[] = [];
  let answers: (call: SystemCall) => string = () => 'done';
  let shown: string[] = [];
  let paused: string | undefined;
  const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
  const system: SystemHost = {
    settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', whileIWork: 'pause', secondCheck: 'rules', tools }),
    paused: () => paused,
    // One window, with one field that has the keyboard.
    named: () => ({ named: () => undefined, title: 'Draft', place: () => '', around: () => '' }),
    prepare: async (call): Promise<Prepared> => ({
      tool: call.tool, target: 'app' in call ? `app:${call.app}` : '', text: call.tool === 'system_ui_say' ? `Show on the screen: “${call.text}”` : 'x', summary: `Do ${call.tool}`, risk: 'none', on: { role: 'text area', name: 'Message', keyboard: true },
      run: async () => (call.tool === 'system_ui_say' && shown.push(call.text), answers(call)),
    }),
    audit: () => {},
    done: () => {},
  };
  const act = (call: SystemCall) => core.bridgeCall(chatId, call, new AbortController().signal);
  const keys: SystemCall = { tool: 'system_ui_keys', app: 'Sheet', keys: 'ctrl+s' };
  const items = () => core.chat(chatId)!.items;

  beforeAll(async () => {
    server = createServer((rq, rs) => {
      let body = '';
      rq.on('data', (d) => (body += d)).on('end', async () => {
        const { text } = JSON.parse(body) as { text: string };
        prompts.push(text);
        rs.end(JSON.stringify({ say: await script.shift()!(text) }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    process.env.FL_SCENARIO_PLANNER = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const agent = path.join(__dirname, 'fixtures', 'scenarioAgent.mjs');
    core = makeCore(tmpDir('fl-unchecked-'), { agentCommand: () => ({ command: process.execPath, args: [agent] }), system });
  });
  afterAll(async () => {
    delete process.env.FL_SCENARIO_PLANNER;
    await disposeCores();
    server.close();
  });
  async function turn(said: string, ...agent: (() => Promise<string>)[]): Promise<void> {
    chatId = (await core.createChat('claude')).id;
    [script, prompts, shown] = [agent, [], []];
    await core.send(chatId, said);
  }

  it('tells the agent once, in the same turn, and says so in the chat', async () => {
    answers = () => NOTHING;
    await turn('Save it', async () => (await act(keys), 'It is saved.'), async () => (await act(keys), 'It is saved now.'));
    expect(prompts).toEqual(['Save it', expect.stringMatching(/^FriedLiver checked: a step showed no effect, and nothing later is known to have done the same: saving in Sheet \(may not have worked\)\./)]);
    expect(items().filter((i) => i.kind === 'notice').map((i) => i.text)).toEqual(['FriedLiver asked it to check its last step in an app.', 'FriedLiver could not confirm these steps: saving in Sheet (may not have worked).']);
    expect(core.chat(chatId)!.busy).toBe(false);
  });

  it('a step that failed is not forgotten because another one worked: the agent is told, in the same turn', async () => {
    const send: SystemCall = { tool: 'system_ui_keys', app: 'Mail', keys: 'ctrl+return' };
    const bold: SystemCall = { tool: 'system_ui_keys', app: 'Mail', keys: 'ctrl+b' };
    const read: SystemCall = { tool: 'system_ui_read', app: 'Mail' };
    let fails = true;
    answers = (c) => {
      if (c === send && fails) throw new Error('What this would act on changed after the user approved it. Ask again.');
      return FINE;
    };
    const tries = async () => { await act(send).catch(() => {}); await act(bold); await act(read); return 'All done, the mail was sent.'; };
    // It does it when told; it only looks; it does nothing, and then the person is told.
    await turn('Send it', tries, async () => { fails = false; await act(send); return 'It is sent now.'; });
    expect(prompts).toEqual(['Send it', expect.stringMatching(/^FriedLiver checked: a step failed, and nothing later is known to have done the same: pressing ctrl\+return in Mail\./)]);
    expect(items().filter((i) => i.kind === 'notice').map((i) => i.text)).toEqual(['FriedLiver asked it to check its last step in an app.', 'FriedLiver asked Mail to send a mail, and could not confirm that it was submitted. Look for it in Sent. FriedLiver could not confirm these steps: pressing ctrl+return in Mail (the same was done later, maybe for something else).']);
    fails = true;
    await turn('Send it', tries, async () => 'Yes, it was sent.');
    expect(prompts).toHaveLength(2);
    expect(items().filter((i) => i.kind === 'notice').map((i) => i.text)).toContain('FriedLiver could not confirm these steps: pressing ctrl+return in Mail.');
    // Done at the second try: that it failed once is not said; that nothing shows the mail to have gone is.
    fails = true;
    await turn('Send it', async () => { await act(send).catch(() => {}); fails = false; await act({ ...send }); await act(bold); await act(read); return 'The mail was sent.'; }, async () => 'I asked Mail to send it; that it went is not confirmed.');
    expect(prompts[1]).toMatch(/^FriedLiver checked: The mail was asked to be sent, and nothing FriedLiver saw shows yet that it was submitted/);
    expect(prompts[1]).not.toMatch(/a step failed/);
  });

  it('takes no more turns when all was confirmed, when the agent says it failed, or when app control was stopped', async () => {
    answers = () => FINE;
    await turn('Save it', async () => (await act(keys), 'It is saved.'));
    expect(prompts).toHaveLength(1);
    answers = () => NOTHING;
    await turn('Save it', async () => (await act(keys), 'I could not save it.'));
    expect(prompts).toHaveLength(1);
    await turn('Save it', async () => (await act(keys), (paused = 'Stopped by the person.'), 'It is saved.'));
    paused = undefined;
    expect(prompts).toHaveLength(1);
  });

  it('shows the answer to a question on the screen, once, and only what was shown is said to be', async () => {
    answers = (c) => (c.tool === 'system_ui_say' ? 'Shown on the screen for 20 seconds.' : FINE);
    const read: SystemCall = { tool: 'system_ui_read', app: 'Sheet' };
    const says = () => items().filter((i): i is BridgeItem => i.kind === 'bridge' && i.tool === 'system_ui_say');
    await turn('What is the total?', async () => (await act(read), 'The total is 42.'));
    expect(shown).toEqual(['The total is 42.']);
    expect(says()).toMatchObject([{ state: 'allowed', auto: 'FriedLiver', text: 'Show on the screen: “The total is 42.”' }]);
    // The agent showed it itself; nobody asked anything; no app was used; a secret.
    await turn('What is the total?', async () => (await act(read), await act({ tool: 'system_ui_say', text: '42' }), 'The total is 42.'));
    expect(shown).toEqual(['42']);
    // Progress shown on the way is not the answer.
    await turn('What is the total?', async () => (await act({ tool: 'system_ui_say', text: 'Looking' }), await act(read), 'The total is 42.'));
    expect(shown).toEqual(['Looking', 'The total is 42.']);
    await turn('Sort the sheet.', async () => (await act(read), 'Sorted.'));
    expect(shown).toEqual([]);
    await turn('What is 6 times 7?', async () => '42.');
    expect(shown).toEqual([]);
    await turn('What is the key in the sheet?', async () => (await act(read), 'password: hunter2hunter2'));
    expect(shown).toEqual([]);
    answers = (c) => (c.tool === 'system_ui_say' ? 'Nothing was shown: off.' : FINE);
    await turn('What is the total?', async () => (await act(read), 'The total is 42.'));
    expect(says()).toEqual([]);
  });
});

describe('what FriedLiver tells the person itself', () => {
  it('a letter pressed for a page is no lost text, and did not pay for what the person said no to; anything else may have', () => {
    const flight = { role: 'link', name: '$642 Cheap flights to Delhi' };
    const at = (risk: Seen['risk']): Seen => ({ named: (id) => (id === '0.1' ? flight : { role: 'button', name: 'Continue' }), risk, title: 'flights - Google Search', place: () => '', around: () => 'x' });
    const press: SystemCall = { tool: 'system_ui_act', app: 'Chrome', id: '0.1', action: 'press' };
    const KEY = 'Pressed “q” in Chrome: no text field had the keyboard (it was in a group), so it went to the window as a key, and nothing was written. Read the window again before the next step: ids change when the window does.';
    /** The person says no to a step; another is allowed; the agent says that all is done, and that the search was. */
    const run = (risk: Seen['risk'], text: string, call: SystemCall = { tool: 'system_ui_type', app: 'Chrome', text: 'q' }) => {
      const turn = newTurn();
      noteFailed(turn, press.tool, 'app:Chrome', 'The user did not allow this.', 'Press link “$642”', deedsOf(press, at(risk)));
      noteStep(turn, step('system_ui_act', DONE_PRESS, { target: 'app:Chrome', what: 'Press checkbox “Draw”' }));
      noteStep(turn, { ...step(call.tool, text, { target: 'app:Chrome', gated: true, what: 'Type “q”' }), ...outcome(call, text, at(undefined)) });
      noteStep(turn, step('system_ui_point', CLICKED, { target: 'app:Chrome' }));
      noteStep(turn, step('system_screenshot_window', 'Screenshot', { target: 'app:Chrome' }));
      return { agent: unchecked(turn, 'Draw', () => true, 'Done in one go: the search passed, the drawing passed.'), person: notDoneLine(turn) };
    };
    const quiet = run('money', KEY);
    expect(quiet).toEqual({ agent: undefined, person: 'You said no to “Press link “$642””. FriedLiver did not do it.' });
    // What was refused may be done by a key (Gmail's own); another step than a letter may have done it; and a letter that a field lost is told.
    expect(run('caution', KEY).agent).toMatch(/once, and other steps there were allowed later/);
    expect(run('money', KEY.replace('“q”', '“#”')).agent).toMatch(/allowed later/);
    expect(run('money', DONE_PRESS, { ...press, id: '0.2' }).agent).toMatch(/allowed later/);
    expect(run('money', 'Typed 1 characters in Chrome, but read back the field shows nothing where “q” was typed: some keys did not arrive as sent.').agent).toMatch(/writing 1 character in Chrome/);
  });
  const no = 'The user did not allow this.';
  const send = 'Press button “Send” in Mail';
  const did = (what: string, more: Partial<DoneStep> = {}): DoneStep => ({ tool: 'system_ui_act', target: 'app:Mail', text: 'Pressed it.', what, wrote: [], ...more });
  it('names a step they said no to, whatever was done after it, until that same step is done', () => {
    const turn = newTurn();
    expect(notDoneLine(turn)).toBeUndefined();
    noteFailed(turn, 'system_ui_act', 'app:Mail', no, send);
    noteStep(turn, did('Press button “Bold” in Mail'));
    expect(notDoneLine(turn)).toBe(`You said no to “${send}”. FriedLiver did not do it.`);
    noteStep(turn, did('Press button “Bold” in Mail', { gated: true }));
    expect(notDoneLine(turn)).toBe(`“${send}” was not allowed once, and other steps there were allowed later. Look whether one of them did it.`);
    noteStep(turn, did(send, { gated: true }));
    expect(notDoneLine(turn)).toBeUndefined();
  });
  it('says only what is so of one that was stopped or that nobody answered', () => {
    const turn = newTurn();
    noteFailed(turn, 'system_ui_act', 'app:Chrome', 'FriedLiver can’t tell who it goes to.');
    expect(notDoneLine(turn)).toBe('FriedLiver stopped a step in Chrome, because it could not tell what it would do.');
    const late = newTurn();
    noteFailed(late, 'system_ui_act', 'app:Mail', 'Nobody answered within 10 minutes, so FriedLiver did not allow it.', send);
    expect(notDoneLine(late)).toBe(`Nobody answered the card for “${send}”. FriedLiver did not do it.`);
  });
  it('tells of a last step that changed nothing', () => {
    const turn = newTurn();
    noteStep(turn, { tool: 'system_ui_keys', target: 'app:Sheet', text: 'Not confirmed: nothing changed.', wrote: [] });
    expect(notDoneLine(turn)).toBe('FriedLiver saw no change after the last step in Sheet. It may not have worked.');
  });
});
