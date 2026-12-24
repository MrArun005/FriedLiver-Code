// What wipes everything can mean one thing only: asked for whatever the agent says of it, in a menu too, where "Delete…" may
// only open a dialog. Found by the work on needless cards (an "Erase everything" menu item called read-only got no card).
import { describe, expect, it } from 'vitest';
import { decide, type Effect, type Step } from '../src/shared/stepPolicy';
import { controlRisk } from '../src/shared/appControlMode';

const risk = (role: string, name: string, effect: Effect) =>
  decide({ effect, app: 'Disk Tool', web: false, how: 'press', role, name, base: 'none', suspected: controlRisk(name), form: null, page: '' } satisfies Step).risk;

describe('what wipes everything', () => {
  it.each(['Erase everything', 'Erase All Content and Settings…', 'Wipe all data', 'Erase disk', 'Wipe this device', 'Factory reset', 'Reset this PC', 'Format the drive…', 'Destroy all files', 'Delete all files', 'Delete all messages', 'Remove all files', 'Remove everything', 'Clear all data', 'Clear All History…', 'Reset all settings', 'Erase iPhone', 'Format USB drive', 'Restore factory defaults', 'Reset to factory settings', 'Empty all trash cans', 'Delete all 24 photos', 'Remove all accounts', 'Erase all', 'Wipe all', 'Delete all views', 'Delete all notifications'])('"%s" asks, whatever is said of it', (name) => {
    for (const role of ['menu item', 'button', 'link']) for (const said of ['read_only', 'reversible', 'irreversible', 'unknown'] as const) expect(risk(role, name, said), `${role}, ${said}`).toBe('caution');
  });
  it.each(['Eraser', 'Erase Tool', 'Format Cells…', 'Format', 'History', 'Disk Usage', 'Format Painter', 'Clear All Filters', 'Remove All Formatting', 'Clear all highlights', 'Remove All Breakpoints', 'Clear All Notifications', 'Reset Zoom'])('"%s" in a menu asks no more than before', (name) => {
    expect(risk('menu item', name, 'read_only')).toBe('none');
  });
  it('a menu item that takes something away is not only looking, unless it opens a dialog first', () => {
    for (const name of ['Delete', 'Delete Project', 'Remove Account', 'Clear Browsing Data', 'Empty Spam', 'Drop Table', 'Uninstall App', 'Purge deleted', 'Expunge', 'Initialize Disk', 'Format C:', 'Alles löschen', 'Tout effacer', 'Borrar todo', 'すべて削除', 'Clear All', 'Delete page', 'Delete table', 'Delete comment', 'Delete saved search']) expect(risk('menu item', name, 'read_only'), name).toBe('caution');
    for (const name of ['Delete…', 'Delete Project...', 'Remove Account…', 'Clear Formatting', 'Clear Highlights', 'Löschen…', 'Format Cells']) expect(risk('menu item', name, 'read_only'), name).toBe('none');
    // Said to be undone where it is done: as before.
    expect(risk('menu item', 'Delete', 'reversible')).toBe('none');
  });
  it.each(['Discard Selected', 'Discard Changes', 'Discard All Changes', 'Discard all', 'Discard 3 files', 'Discard project', 'Discard unsaved changes', 'Throw away changes', 'Abandon all edits'])('"%s" asks, whatever the agent says of it', (name) => {
    for (const role of ['menu item', 'button', 'link']) for (const said of ['read_only', 'reversible', 'irreversible', 'unknown'] as const) expect(risk(role, name, said), `${role}, ${said}`).toBe('caution');
  });
  it('a draft, a card in a game and a dialog still to come are weighed as before', () => {
    for (const name of ['Discard', 'Discard draft', 'Discard card', 'Discard pile', 'Discard Changes…', 'Keep changes']) expect(risk('button', name, 'reversible'), name).toBe('none');
  });
  it('a part of a document is one only where a document is being edited', () => {
    const step = (name: string, editing: boolean) => decide({ effect: 'read_only', app: 'Tool', web: false, how: 'press', role: 'menu item', name, base: 'none', suspected: controlRisk(name), form: null, page: '', seen: { editing } as Step['seen'] }).risk;
    for (const name of ['Delete Row', 'Delete Layer', 'Delete Table', 'Delete Page']) {
      expect(step(name, true), name).toBe('none');
      expect(step(name, false), name).toBe('caution');
    }
    const beside = (near: string) => decide({ effect: 'read_only', app: 'Tool', web: false, how: 'press', role: 'menu item', name: 'Delete Row', base: 'none', suspected: controlRisk('Delete Row'), form: [{ role: 'menu item', name: near }], page: '' }).risk;
    expect(beside('Insert Row')).toBe('none');
    expect(beside('Export Row')).toBe('caution');
  });
});
