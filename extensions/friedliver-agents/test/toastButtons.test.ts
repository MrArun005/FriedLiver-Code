import { describe, expect, it } from 'vitest';
import { TOAST_MAX_BUTTONS, toastButtons } from '../src/shared/toastButtons';

const b = (...titles: string[]) => titles.map((title) => ({ title }));
const titles = (xs: { title: string }[]) => xs.map((x) => x.title);

describe('toastButtons', () => {
  it('keeps the deciding answers and Show from a full approval', () => {
    const all = b('Allow', 'Allow for this chat', 'Always allow', 'Deny', 'Show', 'Manage');
    expect(titles(toastButtons(all))).toEqual(['Allow', 'Deny', 'Show']);
  });

  it('keeps Run for a command', () => {
    expect(titles(toastButtons(b('Run', 'Deny', 'Show', 'Manage')))).toEqual(['Run', 'Deny', 'Show']);
  });

  it('keeps the given order and never more than the limit', () => {
    const many = b('Manage', 'Show', 'Deny', 'Allow', 'Extra');
    const kept = toastButtons(many);
    expect(kept.length).toBe(TOAST_MAX_BUTTONS);
    expect(titles(kept)).toEqual(['Show', 'Deny', 'Allow']);
  });

  it('fills spare room with the first other buttons', () => {
    expect(titles(toastButtons(b('Allow', 'Allow for this session', 'Deny', 'Manage')))).toEqual(['Allow', 'Allow for this session', 'Deny']);
  });

  it('leaves short lists alone and honours a custom limit', () => {
    expect(titles(toastButtons(b('Deny', 'Show')))).toEqual(['Deny', 'Show']);
    expect(titles(toastButtons(b('Allow', 'Deny', 'Show'), 1))).toEqual(['Allow']);
    expect(toastButtons(b('Allow'), 0)).toEqual([]);
  });

  it('returns the same objects so ids and handlers survive', () => {
    const all = [{ title: 'Allow', id: 1 }, { title: 'Manage', id: 2 }];
    expect(toastButtons(all)[0]).toBe(all[0]);
  });
});
