// What wipes everything can mean one thing only: asked for whatever the agent says of it, in a menu too, where "Delete…" may
// only open a dialog. Found by the work on needless cards (an "Erase everything" menu item called read-only got no card).
import { describe, expect, it } from 'vitest';
import { decide, type Effect, type Step } from '../src/shared/stepPolicy';
import { controlRisk } from '../src/shared/appControlMode';

const risk = (role: string, name: string, effect: Effect) =>
  decide({ effect, app: 'Disk Tool', web: false, how: 'press', role, name, base: 'none', suspected: controlRisk(name), form: null, page: '' } satisfies Step).risk;

describe('what wipes everything', () => {
  it.each(['Erase everything', 'Erase All Content and Settings…', 'Wipe all data', 'Erase disk', 'Wipe this device', 'Factory reset', 'Reset this PC', 'Format the drive…', 'Destroy all files', 'Delete all files'])('"%s" asks, whatever is said of it', (name) => {
    for (const role of ['menu item', 'button', 'link']) for (const said of ['read_only', 'reversible', 'irreversible', 'unknown'] as const) expect(risk(role, name, said), `${role}, ${said}`).toBe('caution');
  });
  it.each(['Eraser', 'Erase Tool', 'Format Cells…', 'Format', 'Reset Zoom', 'History', 'Disk Usage', 'Format Painter'])('"%s" in a menu asks no more than before', (name) => {
    expect(risk('menu item', name, 'read_only')).toBe('none');
  });
});
