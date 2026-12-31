// Saved jobs (shared/savedJobs.ts): kept from what an agent did, repeated with no agent, handed back when they stop.
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { findControl, jobSteps, matchJob, nextTogether, reusesWindow, takeOver, withOpen, type JobStep, type SavedJob } from '../src/shared/savedJobs';
import { openedBySound } from '../src/shared/appMatch';

const save = { id: '0.2', role: 'button', name: 'Save' };
const control = (_app: string, id: string) => (id === '0.2' ? save : undefined);

describe('saved jobs', () => {
  it('keeps what a step did, by what the control is', () => {
    expect(jobSteps({ tool: 'system_ui_act', app: 'Notes', id: '0.2', action: 'press' }, control)).toEqual([{ do: 'press', app: 'Notes', at: save }]);
    const plan: SystemCall = { tool: 'system_ui_plan', app: 'Notes', steps: [{ do: 'type', text: 'milk' }, { do: 'press', id: '0.2', expect: { id: '0.4' } }, { do: 'keys', keys: 'ctrl+s', expect: { title: 'List' } }] };
    expect(jobSteps(plan, control)).toEqual([
      { do: 'type', app: 'Notes', text: 'milk' },
      { do: 'press', app: 'Notes', at: save },
      { do: 'keys', app: 'Notes', keys: 'ctrl+s', expect: { title: 'List' } },
    ]);
    expect(jobSteps({ tool: 'system_ui_read', app: 'Notes' }, control)).toEqual([]);
  });

  it('does not keep what cannot be repeated blindly', () => {
    expect(jobSteps({ tool: 'system_ui_point', app: 'Paint', action: 'click', x: 4, y: 5 }, control)).toMatch(/picture/);
    expect(jobSteps({ tool: 'system_focus', window: 7 }, control)).toMatch(/window/);
    expect(jobSteps({ tool: 'system_ui_act', app: 'Notes', id: '0.9', action: 'press' }, control)).toMatch(/told apart/);
  });

  it('opens the app first, unless the job opens something itself', () => {
    const type: JobStep = { do: 'type', app: 'Notes', text: 'a' };
    const open: JobStep = { do: 'call', call: { tool: 'system_open', app: 'Notes' } };
    expect(withOpen([type])).toEqual([open, type]);
    expect(withOpen([open, type])).toEqual([open, type]);
  });

  it('uses the open window again only for a job that writes nothing', () => {
    const open: JobStep = { do: 'call', call: { tool: 'system_open', app: 'Calc' } };
    const press: JobStep = { do: 'press', app: 'Calc', at: save };
    expect(reusesWindow([open, press, press])).toBe(true);
    for (const s of [{ do: 'type', app: 'Calc', text: 'x' }, { do: 'keys', app: 'Calc', keys: 'ctrl+a' }, { do: 'set_value', app: 'Calc', at: save, value: 'x' }, { do: 'press', app: 'Other', at: save }] as JobStep[])
      expect(reusesWindow([open, press, s]), s.do).toBe(false);
    expect(reusesWindow([open])).toBe(false);
    expect(reusesWindow([press, press])).toBe(false);
  });

  it('finds a control that moved, never guesses between two', () => {
    expect(findControl(save, new Map([['0.7', { role: 'button', name: 'Save' }]]))).toBe('0.7');
    expect(findControl(save, new Map([['0.7', { role: 'button', name: 'Save' }], ['0.8', { role: 'button', name: 'Save' }]]))).toBeUndefined();
    expect(findControl(save, new Map([['0.2', { role: 'button', name: 'Delete' }]]))).toBeUndefined();
    expect(findControl({ id: '0.1', role: 'button', name: '' }, new Map([['0.3', { role: 'button', name: '' }]]))).toBeUndefined();
  });

  it('where a second one of its name has come since, its old place does not say which was meant', () => {
    const two = new Map([['0.2', { role: 'button', name: 'Save' }], ['0.3', { role: 'button', name: 'Save' }]]);
    expect(findControl({ ...save, one: true }, two)).toBeUndefined();
    expect(findControl({ ...save, one: true }, new Map([['0.2', { role: 'button', name: 'Save' }]]))).toBe('0.2');
    // There were two when it was taught: the place is what told them apart.
    expect(findControl(save, two)).toBe('0.2');
  });

  it('finds the only place to write in again, though it has no name and stands in another tab', () => {
    const area = { id: '0.0.4.0.0.0', role: 'text area', name: '', only: true as const };
    const there = (id: string, more: object = {}) => [id, { role: 'text area', name: '', ...more }] as [string, { role: string; name: string; only?: true }];
    expect(findControl(area, new Map([there('0.0.4.1.0.0', { only: true })]))).toBe('0.0.4.1.0.0');
    // Two of them, one that was not the only one when it was taught, one of another kind, and a button without a name: not found.
    expect(findControl(area, new Map([there('0.0.4.1.0.0'), there('0.0.4.2.0.0')]))).toBeUndefined();
    expect(findControl({ ...area, only: undefined }, new Map([there('0.0.4.1.0.0', { only: true })]))).toBeUndefined();
    expect(findControl(area, new Map([['0.9', { role: 'document', name: '', only: true as const }]]))).toBeUndefined();
    expect(findControl(area, new Map([there('0.9', { only: true, name: 'Search' })]))).toBeUndefined();
    expect(findControl({ id: '0.1', role: 'button', name: '' }, new Map([['0.3', { role: 'button', name: '', only: true as const }]]))).toBeUndefined();
  });

  it('groups the steps that can be done in the window as it is', () => {
    const steps: JobStep[] = [{ do: 'keys', app: 'Notes', keys: 'ctrl+n' }, { do: 'press', app: 'Notes', at: save }, { do: 'press', app: 'Notes', at: { id: '0.5', role: 'button', name: 'Later' } }, { do: 'type', app: 'Notes', text: 'x' }];
    const now = new Map([['0.2', { role: 'button', name: 'Save' }]]);
    expect(nextTogether(steps, 0, now)).toEqual([{ do: 'keys', keys: 'ctrl+n' }, { do: 'press', id: '0.2' }]);
    expect(nextTogether(steps, 2, now)).toEqual([]);
  });

  it('hears saving, doing, forgetting and listing, and leaves the rest', () => {
    const saved = ['morning setup', 'open the report'];
    expect(matchJob('Save that as morning setup.', [])).toEqual({ kind: 'save', name: 'morning setup' });
    expect(matchJob('Remember how to do that as my report', [])).toEqual({ kind: 'save', name: 'report' });
    for (const said of ['Morning setup.', 'Do my morning setup', 'please run the morning setup again']) expect(matchJob(said, saved)).toEqual({ kind: 'run', name: 'morning setup' });
    expect(matchJob('open the report', saved)).toEqual({ kind: 'run', name: 'open the report' });
    expect(matchJob('forget morning setup', saved)).toEqual({ kind: 'forget', name: 'morning setup' });
    expect(matchJob('what jobs do you know?', saved)).toEqual({ kind: 'list' });
    for (const said of ['save that as a PDF on my desktop please and send it to Dana', 'delete the old file', 'open notes', 'save it']) expect(matchJob(said, saved)).toBeNull();
  });

  it('tells the agent what is done and what is left', () => {
    const job: SavedJob = { name: 'list', asked: 'write a list', savedAt: 0, steps: [{ do: 'type', app: 'Notes', text: 'milk' }, { do: 'press', app: 'Notes', at: save }] };
    const text = takeOver(job, 1, 'Save is not there');
    expect(text).toContain('first 1 of 2 steps are done already');
    expect(text).toContain('2. press button “Save” in Notes');
    expect(text).not.toContain('milk');
    expect(text).not.toContain('earlier time');
  });

  it('says that words of an earlier run, in another window or tab, are not this run’s', () => {
    const job: SavedJob = { name: 'list', asked: 'write a list', savedAt: 0, steps: [{ do: 'call', call: { tool: 'system_open', app: 'Notes' } }, { do: 'type', app: 'Notes', text: 'milk' }] };
    expect(takeOver(job, 1, 'gone')).toMatch(/opened its app or page anew.*another window or tab: they are not from this run/);
    expect(takeOver(job, 0, 'gone')).not.toMatch(/anew/);
  });
});

describe('an app opened by its sound', () => {
  const apps = ['Mousepad', 'LibreCAD', 'Inkscape', 'Kate', 'Calendar', 'Notes'];
  it('takes the one it sounds like, and nothing else', () => {
    expect(openedBySound('Open mouse bed.', apps)).toBe('Mousepad');
    expect(openedBySound('Openly Bracead.', apps)).toBe('LibreCAD');
    for (const said of ['Open my notes', 'Open the door', 'Open a new tab', 'Open lead']) expect(openedBySound(said, apps)).toBeUndefined();
  });
});
