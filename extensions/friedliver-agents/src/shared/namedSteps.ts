// A plan's step on a control that is not there yet, named by what it is: "Save" in the dialog that opens. Which control that
// is, once the plan gets there (system.ts): the only one that fits, or none. Pure, for system.ts and the tests.
import { isPressed } from './appControlMode';
import type { ControlName, UiNode } from './system';

const LABELS = /^(text|static text|label|heading|window|dialog|sheet|alert|group|panel|scroll area|toolbar|menu bar|status bar|separator|image|web page|web area)$/;
const WRITES = /^(text field|text area|search field|combo box|document|entry|edit|editor|stepper|slider)$/;
/** One word for the kinds an agent may take for each other. */
const KIND: Record<string, string> = { 'push button': 'button', 'toggle button': 'button', textbox: 'text field', input: 'text field', entry: 'text field', edit: 'text field', field: 'text field', dropdown: 'combo box', combobox: 'combo box', 'check box': 'checkbox', radio: 'radio button', menuitem: 'menu item', menu: 'menu item', option: 'menu item' };
const kind = (role: string): string => KIND[role.trim().toLowerCase()] ?? role.trim().toLowerCase();
/** The name as a person reads it: no dots after it, no other case. Never more than that: "Save" is not "Save As". */
const named = (n: string): string => n.normalize('NFKC').trim().replace(/\s+/g, ' ').replace(/\s*(…|\.{3})$/, '').toLowerCase();

/** The dialogs a window holds, or is, by id. */
export const dialogs = (nodes: readonly UiNode[]): string[] => nodes.filter((n) => /^(dialog|sheet|alert)$/.test(n.role)).map((n) => n.id);
/** Whether a control stands in a dialog: the window is one, or it is in one that the window holds. */
export const inDialog = (nodes: readonly UiNode[], id: string): boolean => dialogs(nodes).some((d) => id === d || id.startsWith(`${d}.`));

/** Every control of the window that is what the step names, for what the step does with it. */
export function fits(nodes: readonly UiNode[], on: ControlName, does: string): UiNode[] {
  const want = named(on.name);
  return nodes.filter((n) =>
    named(n.name) === want &&
    (on.role ? kind(n.role) === kind(on.role) : does === 'press' ? isPressed(n.role) : does === 'set_value' ? WRITES.test(n.role) : !LABELS.test(n.role)) &&
    (!on.dialog || inDialog(nodes, n.id)),
  );
}

/** “button “Save” in the dialog that opens”, for the card and for what stops the plan. */
export const nameWords = (on: ControlName): string => `${on.role?.trim() || 'the control'} “${on.name.replace(/[“”]/g, "'")}”${on.dialog ? ' in a dialog' : ''}`;

const SAYS = /^(text|heading|row|cell|label|list item|link)$/;
/** The words right before a control, all in a row: of an inbox's ten "Archive" buttons, which mail this one belongs to. */
function wordsBefore(nodes: readonly UiNode[], at: number): string {
  const words: string[] = [];
  for (let i = at - 1; i >= 0 && words.length < 6; i--) {
    // What stands over the first row (a heading, a notice) is not that row's.
    if (words.length && nodes[i].role === 'heading') break;
    if (SAYS.test(nodes[i].role) && nodes[i].name) words.unshift(nodes[i].name);
    else if (words.length) break;
  }
  return words.join('\n');
}

/**
 * The control `id` meant in `before`, in the window as it is `now`: a page that was drawn again counts its controls anew.
 * By its role and name, and where more are called so, by the words before it. 'other': the id is now another row's, and the
 * one meant is gone. undefined: nothing to be sure of.
 */
export function sameAgain(before: readonly UiNode[], id: string, now: readonly UiNode[]): UiNode | 'other' | undefined {
  const was = before.find((n) => n.id === id);
  if (!was?.name) return undefined;
  const alike = (nodes: readonly UiNode[]) => nodes.flatMap((n, i) => (n.role === was.role && n.name === was.name ? [{ n, says: wordsBefore(nodes, i) }] : []));
  const [then, there] = [alike(before), alike(now)];
  if (then.length === 1) return there.length === 1 ? there[0].n : undefined;
  const says = then.find((x) => x.n === was)!.says;
  if (!says || then.filter((x) => x.says === says).length !== 1) return undefined;
  const fit = there.filter((x) => x.says === says);
  if (fit.length === 1) return fit[0].n;
  const here = there.find((x) => x.n.id === id);
  return !fit.length && here && then.some((x) => x.n !== was && x.says === here.says) ? 'other' : undefined;
}
