// "Undo last action" for app control (docs/SYSTEM-CONTROL.md, "Undo"). Pure rules: what can be taken back and how.
//
// - A field the agent filled (system_ui_act set_value): its value is read just before acting and put back through
//   the same path, but only for single-line fields read whole (a text field, search field or combo box whose value
//   was not cut short), and only while the field still holds what the agent put there.
// - Typing (system_ui_type), and a rename, move or duplicate the agent did from Finder's or Explorer's menus: the
//   app's own Edit ▸ Undo menu item, pressed only when its title names that action ("Undo Typing", "Undo Rename").
//   Windows' Undo items do not say what they undo, so there it is not offered.
// - system_window: full screen and minimize (and maximize on Windows, where restore un-maximizes) are taken back by the
//   window's own restore, when the window was in none of those states before and is still as the agent left it.
//   Tiling to a half and the Mac's maximize move the window to a new frame; putting an old frame back would need a
//   new helper call, so those are not offered.

/** Roles whose value is one line, so what was read is all there was. */
const ONE_LINE = new Set(['text field', 'textfield', 'search field', 'searchfield', 'combo box', 'combobox']);
/** The longest value read whole (the helpers cut at 300 with "…"). */
const WHOLE_MAX = 299;

/** The value to put back, when the control read before acting can be restored exactly; undefined when it cannot. */
export function restorableValue(node: { role?: string; name?: string; value?: string } | undefined): string | undefined {
  if (!node || !ONE_LINE.has(String(node.role ?? '').toLowerCase())) return undefined;
  const v = node.value;
  // No value: an empty field, unless it has a name (the helpers leave out a value equal to the name).
  if (v === undefined) return node.name ? undefined : '';
  if (v.length > WHOLE_MAX || v.endsWith('…')) return undefined;
  return v;
}

/** What the app's Undo item must say for each kind of menu undo. */
export const MENU_UNDO: Record<'typing' | 'rename' | 'move' | 'duplicate', RegExp> = {
  typing: /^undo\s+typing\b/i,
  rename: /^undo\s+rename\b/i,
  move: /^undo\s+move\b/i,
  duplicate: /^undo\s+(duplicate|copy)\b/i,
};
export type MenuUndoKind = keyof typeof MENU_UNDO;

/** A menu item the agent pressed in Finder or Explorer, as a kind of menu undo; anything else none. */
export function fileMenuUndo(app: string, control: string): MenuUndoKind | undefined {
  if (!/^(finder|explorer)$/i.test(app.trim())) return undefined;
  const c = control.trim();
  if (/^rename\b/i.test(c)) return 'rename';
  if (/^move\b|^move to\b/i.test(c) && !/trash|bin/i.test(c)) return 'move';
  if (/^duplicate\b/i.test(c)) return 'duplicate';
  return undefined;
}

/** The Undo item in an outline read with its menus, when its title names `kind`; else why not. */
export function findUndoItem(nodes: { id: string; role: string; name: string; disabled?: boolean }[], kind: MenuUndoKind): { id: string; name: string } | { why: string } {
  const items = nodes.filter((n) => /menu ?item/i.test(n.role) && /^undo\b/i.test(n.name.trim()));
  if (!items.length) return { why: 'The app shows no Undo item in its Edit menu.' };
  const hit = items.find((n) => MENU_UNDO[kind].test(n.name.trim()));
  if (!hit) return { why: `The app's Undo item says “${items[0].name}”, which does not name what the agent did, so it was not pressed.` };
  if (hit.disabled) return { why: `“${hit.name}” is not available in the app right now.` };
  return { id: hit.id, name: hit.name };
}

/** What a system_window action left that the window's own "restore" takes back; undefined when it cannot be undone. */
export function windowUndoable(platform: 'mac' | 'win' | 'linux' | null, action: string, before: { fullScreen?: boolean; minimized?: boolean; maximized?: boolean } | undefined): 'fullScreen' | 'minimized' | 'maximized' | undefined {
  if (!before || before.fullScreen || before.minimized || before.maximized) return undefined;
  if (action === 'full_screen') return 'fullScreen';
  if (action === 'minimize') return 'minimized';
  if (action === 'maximize' && platform === 'win') return 'maximized';
  return undefined;
}
