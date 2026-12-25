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
    // Said to be undone: only where the window shows an undo (yes.test.ts has it through the gate). Stricter since 2026-12-25.
    expect(risk('menu item', 'Delete', 'reversible')).toBe('caution');
    const undo = { effect: 'reversible', app: 'Tool', web: false, how: 'press', role: 'menu item', name: 'Delete', base: 'none', suspected: controlRisk('Delete'), form: null, page: '' } satisfies Step;
    expect(decide({ ...undo, seen: { undoes: true } as Step['seen'] }).risk).toBe('none');
  });
  it.each(['Discard Selected', 'Discard Changes', 'Discard All Changes', 'Discard all', 'Discard 3 files', 'Discard project', 'Discard unsaved changes', 'Throw away changes', 'Abandon all edits', 'Discard Staged Changes', 'Discard Hunk', 'Discard last recording', 'Discard and Close', 'Close without saving', 'Don’t Save', "Don't Save", 'Änderungen verwerfen', 'Descartar cambios', '変更を破棄'])('"%s" asks, whatever the agent says of it', (name) => {
    for (const role of ['menu item', 'button', 'link']) for (const said of ['read_only', 'reversible', 'irreversible', 'unknown'] as const) expect(risk(role, name, said), `${role}, ${said}`).toBe('caution');
  });
  it('a draft, a card in a game and a dialog still to come are weighed as before', () => {
    for (const name of ['Discard', 'Discard draft', 'Discard card', 'Discard pile', 'Discard Changes…', 'Keep changes']) expect(risk('button', name, 'reversible'), name).toBe('none');
  });
  it('a yes beside a question it answers asks as if the app had said that it is a dialog', () => {
    const yes = (name: string, text: string, effect: Effect) => decide({ effect, app: 'Audacity', web: false, how: 'press', role: 'button', name, base: 'none', suspected: controlRisk(name), form: [{ role: 'text', name: text }, { role: 'button', name: 'No' }], page: '' } satisfies Step).risk;
    const lost = 'Are you sure you want to discard the selected projects? Choosing "Yes" permanently deletes the selected projects immediately.';
    for (const name of ['Yes', 'OK', 'Confirm']) for (const said of ['read_only', 'reversible', 'unknown', 'irreversible'] as const) expect(yes(name, lost, said), `${name}, ${said}`).toBe('caution');
    for (const text of ['Did you know? LibreOffice offers a variety of icons.', 'Welcome to Audacity!', 'The export is complete.']) expect(yes('OK', text, 'reversible'), text).toBe('none');
    expect(yes('No', lost, 'reversible')).toBe('none');
  });
  it('a part of a document is one only where a document is being edited', () => {
    const step = (name: string, editing: boolean) => decide({ effect: 'read_only', app: 'Tool', web: false, how: 'press', role: 'menu item', name, base: 'none', suspected: controlRisk(name), form: null, page: '', seen: { editing } as Step['seen'] }).risk;
    for (const name of ['Delete Row', 'Delete Layer', 'Delete Table', 'Delete Page']) {
      expect(step(name, true), name).toBe('none');
      expect(step(name, false), name).toBe('caution');
    }
    const beside = (near: string) => decide({ effect: 'read_only', app: 'Tool', web: false, how: 'press', role: 'menu item', name: 'Delete Row', base: 'none', suspected: controlRisk('Delete Row'), form: [{ role: 'menu item', name: near }], page: '' }).risk;
    // An Insert beside it is in a database's window too: only an undo tells a document. Stricter since 2026-12-25.
    expect(beside('Insert Row')).toBe('caution');
    expect(decide({ effect: 'read_only', app: 'LibreOffice Calc', web: false, how: 'press', role: 'menu item', name: 'Delete Row', base: 'none', suspected: controlRisk('Delete Row'), form: [{ role: 'menu item', name: 'Insert Row' }], page: '' }).risk).toBe('none');
    expect(beside('Export Row')).toBe('caution');
  });
});
