// A plan's step on a control that is not there yet, named by what it is: "Save" in the dialog that opens. Which control that
// is, once the plan gets there (system.ts): the only one that fits, or none. Pure, for system.ts and the tests.
import { isPressed } from './appControlMode';
import type { ControlName, UiNode } from './system';

const LABELS = /^(text|static text|label|heading|window|dialog|sheet|alert|group|panel|scroll area|toolbar|menu bar|status bar|separator|image|web page|web area)$/;
const WRITES = /^(text field|text area|search field|combo box|document|entry|edit|editor|stepper|slider)$/;
/** One word for the kinds an agent may take for each other. */
const KIND: Record<string, string> = { 'push button': 'button', 'toggle button': 'button', textbox: 'text field', input: 'text field', entry: 'text field', edit: 'text field', field: 'text field', dropdown: 'combo box', combobox: 'combo box', 'check box': 'checkbox', radio: 'radio button', menuitem: 'menu item', option: 'menu item' };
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
