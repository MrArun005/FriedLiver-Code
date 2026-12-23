// The windows CI's real desktops showed where a step was read wrongly (run 51375172001 of 8b8a4aa, 2026-12-23), as the
// logs have them: what they were taken for, and, beside each, the step like it that must still be asked for. Only the
// desktop is made up.
import { describe, expect, it } from 'vitest';
import { seenIn, type Near } from '../src/shared/consequence';
import { controlRisk } from '../src/shared/appControlMode';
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
