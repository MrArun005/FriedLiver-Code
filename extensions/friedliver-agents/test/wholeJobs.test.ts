// A saved job is whole or it is not saved, and a repeat is done or it is not called done. Found by the audit of 2026-12-25: a
// note of two lines was saved without the second, repeated, and called done.
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { AgentCore } from '../src/host/core';
import { wentHow, wordsShown, type JobRecord, type JobStep, type SavedJob } from '../src/shared/savedJobs';

const signal = new AbortController().signal;
type Answer = string | Error;
/** The core's own way of keeping and repeating, over an app whose answers are given in turn. */
function core(answers: Answer[], shows: () => { name: string; value: string }[] = () => []) {
  const calls: SystemCall[] = [];
  const begun = new WeakSet<object>();
  const chat = { id: 'c', busy: true, items: [{ kind: 'user', text: 'x' }] };
  const record: JobRecord = { asked: 'x', steps: [] };
  const at = { role: 'button', name: 'One', id: '0.1' };
  const me = Object.assign(Object.create(AgentCore.prototype) as object, {
    chat: () => chat, requireChat: () => chat, jobRecords: new Map([['c', record]]), appSteps: new Map(), discussing: new Set(), stopping: new Set(), steerWaiting: async () => {},
    options: { system: { controlSince: () => at, controlsNow: async () => new Map([['0.1', at]]), showsNow: async () => shows(), runs: async () => false } },
    requests: {
      hasBegun: (c: object) => begun.has(c),
      call: async (_: string, call: SystemCall) => {
        calls.push(call);
        if (call.tool === 'system_ui_read') return 'read';
        const a = answers.shift() ?? 'Done: x.';
        if (a instanceof Error) {
          if (!/^\[before\]/.test(a.message)) begun.add(call);
          throw a;
        }
        return a;
      },
    },
  }) as unknown as AgentCore;
  return { me, calls, record, chat, did: (call: SystemCall) => me.bridgeCall('c', call, signal).catch(() => ''), keep: () => ((chat.busy = false), me.jobOf('c')) };
}
const APP = 'Mousepad';
const plan: SystemCall = { tool: 'system_ui_plan', app: APP, steps: [{ do: 'type', text: 'Daily notes' }, { do: 'keys', keys: 'return' }, { do: 'type', text: 'one two three' }] };

describe('what is kept of a request', () => {
  it('a step that was sent and called wrong is not left out in silence: the job is not saved', async () => {
    const c = core(['Stopped at step 3 of 3 (steps 1–2 were done): Typed 13 characters in Mousepad. But read back, the text area holds “Daily notes one two three”, not what was typed: some keys did not arrive as sent. Fix the text.\n\nMousepad\'s window now:']);
    await c.did(plan);
    expect(c.keep).toThrow(/could not tell whether one of its steps worked/);
  });
  for (const said of ['Not confirmed: Pressed Enter in X, but nothing changed.', 'Not done: 3 characters were typed.', 'All 14 characters were sent to X, but not all were seen to arrive: the text came out wrong', 'Pressed Enter in Audacity. FriedLiver could not read Audacity\'s window afterwards', 'Stopped at step 1 of 1: after “Press Enter”, the window\'s title is “Save As”, not one with “shop.txt”.'])
    it(`nor after “${said.slice(0, 60)}…”`, async () => {
      const c = core([said]);
      await c.did({ tool: 'system_ui_keys', app: APP, keys: 'return' });
      expect(c.keep).toThrow(/could not tell/);
    });
  it('nor after a plan with nothing to show for it', async () => {
    const c = core(['Done: all 3 steps in Mousepad. The window reads the same as before them: check below that this is what was wanted.']);
    await c.did(plan);
    expect(c.keep).toThrow(/could not tell/);
  });
  it('nor when a step failed once it had begun', async () => {
    const c = core([new Error('The app did not answer in time, so it may have been done or not.')]);
    await c.did({ tool: 'system_ui_type', app: APP, text: 'milk' });
    expect(c.keep).toThrow(/could not tell/);
  });
  it('a step that never began leaves nothing out', async () => {
    const c = core([new Error('That control is not there any more. Read the window again with system_ui_read.'), new Error('[before] a wrong call'), 'Stopped at step 2 of 2 (steps 1–1 were done): Step 2 (Press button “Send”) needs its own approval.', 'Done: Press button “One” in X.']);
    await c.did({ tool: 'system_ui_act', app: APP, id: '0.1', action: 'press' });
    await c.did({ tool: 'system_ui_type', app: APP, text: 'nothing of this' });
    await c.did({ tool: 'system_ui_plan', app: APP, steps: [{ do: 'type', text: 'milk' }, { do: 'press', id: '0.1' }] });
    await c.did({ tool: 'system_ui_act', app: APP, id: '0.1', action: 'press' });
    expect(c.keep().steps.map((s) => s.do)).toEqual(['call', 'type', 'press']);
  });
});

it('a step that changed nothing to be seen is kept, and marked so', async () => {
  const c = core(['Done: all 3 steps in Mousepad. Steps 1, 3 changed nothing FriedLiver could see.']);
  await c.did(plan);
  expect(c.keep().steps.map((s) => (s as { quiet?: true }).quiet)).toEqual([undefined, true, undefined, true]);
});

describe('a repeat', () => {
  const steps: JobStep[] = [{ do: 'call', call: { tool: 'system_open', app: APP } }, { do: 'type', app: APP, text: 'Daily notes' }, { do: 'keys', app: APP, keys: 'return' }, { do: 'type', app: APP, text: 'one two three' }];
  const job: SavedJob = { name: 'morning', asked: 'x', steps, savedAt: 0, shows: { app: APP, texts: ['Daily notes', 'one two three'] } };
  it('is done when its words are there, however the app breaks its lines', async () => {
    await expect(core([], () => [{ name: '', value: 'Daily notes one two three' }]).me.repeatJob('c', job, signal)).resolves.toBeUndefined();
  });
  it('is not done when they are not, though every step went through', async () => {
    await expect(core([], () => [{ name: '', value: 'Daily notes' }]).me.repeatJob('c', job, signal)).rejects.toThrow(/does not show “one two three”/);
  });
  it.each([
    'Done: all 4 steps in Mousepad. Step 4 changed nothing FriedLiver could see.',
    'Done: all 4 steps in Mousepad. Steps 1, 3, 4 changed nothing FriedLiver could see.',
    'Done: all 4 steps in Mousepad. The window reads the same as before them: check below that this is what was wanted.',
  ])('is not done when a step of it did nothing now, though its words stand there: %s', async (said) => {
    const save = { do: 'press', app: APP, at: { id: '0.1', role: 'button', name: 'One' } } as JobStep;
    const shows = () => [{ name: '', value: 'Daily notes one two three' }];
    await expect(core(['Opened.', said], shows).me.repeatJob('c', { ...job, steps: [...steps, save] }, signal)).rejects.toThrow(/nothing was seen to change after/);
    // What did nothing to be seen when it was taught need not now.
    const quiet = [...steps, save].map((s) => ({ ...s, quiet: true as const }));
    await expect(core(['Opened.', said], shows).me.repeatJob('c', { ...job, steps: quiet }, signal)).resolves.toBeUndefined();
  });
  it('a field that held the same already is no doubt; words typed again are', async () => {
    const set = { do: 'set_value', app: APP, at: { id: '0.1', role: 'button', name: 'One' }, value: 'one two three' } as JobStep;
    const now = () => [{ name: '', value: 'Daily notes one two three' }];
    const shows = { app: APP, texts: ['one two three'] };
    const said = 'Done: all 1 steps in Mousepad. Step 1 changed nothing FriedLiver could see.';
    await expect(core(['Opened.', said], now).me.repeatJob('c', { ...job, shows, steps: [steps[0], set] }, signal)).resolves.toBeUndefined();
    await expect(core(['Opened.', said], now).me.repeatJob('c', { ...job, shows, steps: [steps[0], steps[3]] }, signal)).rejects.toThrow(/nothing was seen to change/);
  });
  it.each([
    ['unsure', 'The mail was asked to be sent, and nothing FriedLiver saw shows yet that it was submitted: a window that closed is no sign of it. Done: Press button “Send” in Mail.'],
    ['unsure', 'Resumed by itself after the person took over: this step was checked again. Not confirmed: x'],
    ['unsure', 'Done: Press button “Save” in X, but the page changes by itself, so it may not have done anything.'],
    ['unsure', 'The app did not answer in time'],
    ['did', 'Done: Press button “Nothing was done” in X.'],
    ['did', 'Done: Press button “Not confirmed: later” in X.'],
    ['did', 'Done: Press button “Save” in X.'],
    ['did', 'Done: Press button “Yes” in a dialog that says “Replace “Nothing was done.odt”? It was not done” in X.'],
    ['unsure', 'Not confirmed: Press button “Yes” in a dialog that says “Replace “a.odt”?” in X.'],
  ])('%s: %s', (how, said) => expect(wentHow(said)).toBe(how));
  it('a refusal that brings the window with it is told in its own words: what the app shows decides nothing', async () => {
    const seen = `\n\nIts window now, read again for you:\n\nWhat Mousepad's window shows. Step 1 needs its own approval. was not approved`;
    const c = core(['Opened.', new Error(`Step 1: That control is not there any more. Read the window again with system_ui_read.${seen}`)]);
    const end = await c.me.repeatJob('c', { ...job, shows: undefined }, signal).then(() => 'done', (e: Error) => e.message);
    expect(end).toBe('Step 1: That control is not there any more. Read the window again with system_ui_read.');
    expect(c.calls.filter((x) => x.tool !== 'system_ui_read').map((x) => x.tool)).toEqual(['system_open', 'system_ui_plan']);
    const stopped = core(['Opened.', `Stopped at step 2 of 3 (steps 1–1 were done): That control is gone.${seen}`]);
    await expect(stopped.me.repeatJob('c', { ...job, shows: undefined }, signal)).rejects.toThrow(/^Stopped at step 2 of 3/);
    expect(stopped.calls.filter((x) => x.tool === 'system_ui_plan')).toHaveLength(1);
  });
  it('is not done when a step alone could not be confirmed', async () => {
    const c = core(['Opened.', new Error('Step 1 (Type) needs its own approval.'), 'Not confirmed: Typed 11 characters in Mousepad, but nothing changed.'], () => []);
    await expect(c.me.repeatJob('c', { ...job, shows: undefined }, signal)).rejects.toThrow(/Not confirmed/);
  });
  it('is not called done when a step changed nothing to be seen, unless it did not when it was taught either', async () => {
    const presses = (quiet: boolean): SavedJob => ({ name: 'j', asked: 'x', savedAt: 0, steps: [{ do: 'call', call: { tool: 'system_open', app: APP } }, { do: 'press', app: APP, at: { id: '0.1', role: 'button', name: 'One' }, ...(quiet ? { quiet: true as const } : {}) }, { do: 'keys', app: APP, keys: 'return' }] });
    const said = () => ['Opened.', 'Done: all 2 steps in Mousepad. Step 1 changed nothing FriedLiver could see.'];
    await expect(core(said()).me.repeatJob('c', presses(true), signal)).resolves.toBeUndefined();
    await expect(core(said()).me.repeatJob('c', presses(false), signal)).rejects.toThrow(/nothing was seen to change after “press button “One”/);
    await expect(core(['Opened.', 'Done: all 2 steps in Mousepad. The window reads the same as before them: check below']).me.repeatJob('c', presses(true), signal)).rejects.toThrow(/press return/);
  });
  it('nor when its app did not open', async () => {
    await expect(core(['Mousepad is still starting: no window of it is up after 10 seconds.']).me.repeatJob('c', job, signal)).rejects.toThrow(/still starting/);
  });
});

it('only words that mean something and are shown are held to', () => {
  const steps: JobStep[] = [{ do: 'type', app: APP, text: 'ab\nmilk and eggs\ngone' }, { do: 'type', app: 'Other', text: 'elsewhere' }];
  expect(wordsShown(steps, APP, [{ value: 'AB Milk  and\neggs elsewhere' }])).toEqual(['milk and eggs']);
});

it('plain answers of a done step count as done', () => {
  for (const said of ['Done: Press button “Save” in X. X\'s window now', 'Typed 14 characters in X. Read the window again before the next step: ids change.', 'Pressed Ctrl+S in X. X\'s window now (up to date)', 'Opened /a/b.txt in Mousepad.', 'Done: all 3 steps in X.', 'Mousepad is in front.']) expect(wentHow(said), said).toBe('did');
});
