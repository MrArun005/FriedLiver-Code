// The system's own Open dialog over a browser: accepting it hands the chosen file to the website, and some sites send it at
// once. That is asked for, bound to the file, whatever an agent says of the step and whatever its button is called.
// The dialog is told by what it is and what it holds, not by its words: a dialog or a sheet of the browser with no page in it,
// which no page can put up, that lists files. A Save dialog hands nothing over and is left alone where it is known to be one;
// one that cannot be told is asked for. Pure, for system.ts and the tests.
import { backsOut, saysNo } from '../shared/appControlMode';
import { siteWrites } from '../shared/browserDialogs';
import { hasLineBreak } from '../shared/readText';
import type { Inspected, Seen } from './transaction';

type System = 'mac' | 'win' | 'linux';
/** What Linux' helper says of the window itself: there the dialog may be drawn by another process, or by none that can be read. */
export interface DialogWindow {
  /** 'file': the window says that it is a file chooser. */
  kind: 'file' | 'dialog';
  /** Its controls are the ones that are read. */
  seen: boolean;
  /** The app whose window it stands over, and its process. */
  over?: string;
  overPid?: number;
  /** The program that process runs. */
  overPath?: string;
}
export interface Panel {
  nodes: readonly Seen[];
  /** The dialog's own part of them. */
  root: string;
  /** It is a file dialog; else it may be one. */
  sure: boolean;
  /** Nothing of what it holds can be read. */
  unread?: true;
  /** The site may go on changing what is chosen: a page's showSaveFilePicker, or its folder picker that writes. */
  writes?: true;
  /** One click on a file opens it (Explorer's setting), or may. */
  oneClick?: boolean;
  os: System;
}
/** A step in the dialog, as far as it may accept it. */
export type PanelStep =
  | { how: 'press' | 'select'; id: string }
  | { how: 'click' | 'double_click'; id?: string; role: string; name: string }
  | { how: 'keys'; key: string; mods: readonly string[] }
  | { how: 'type'; text: string }
  | { how: 'set_value'; id: string; value: string }
  | { how: 'drop' };

/** Processes that draw such dialogs for other apps: Linux' portals, Windows' and the Mac's own. */
export const drawsFor = (app: string): boolean => /^(pickerhost|xdg-desktop-portal\b.*|.*\bopen ?and ?save ?panel ?service\b.*)$/i.test(app.trim());

const within = (id: string, top: string) => id === top || id.startsWith(`${top}.`);
const oneLine = (t: string) => t.replace(/\s+/g, ' ').trim();
const cut = (t: string, most: number) => (t.length > most ? `${t.slice(0, most)}… (${t.length} characters in all)` : t);

const LISTS = /^(list|table|outline|tree|grid|browser|data grid)$/;
const FIELD = /^(text field|text area|combo box|entry|editor)$/;
const BUTTON = /(^|\s)button$|^link$/;
/** Only a dialog with settings in it (Print, a certificate's) has these. */
const NO_FILES = /^(tab|tabs|stepper|slider)$/;
/** Exactly a Save dialog's button, in the languages most systems run in. A page names no button of the system's. */
const SAVES = /^(save|save as|speichern|sichern|enregistrer|guardar|salvar|salva|salvare|gravar|opslaan|bewaar|spara|gem|lagre|tallenna|zapisz|uložit|uložiť|mentés|salvează|сохранить|зберегти|запази|αποθήκευση|kaydet|שמירה|שמור|حفظ|सहेजें|บันทึก|lưu|simpan|保存|存储|儲存|저장)(\s*\(\S\))?$/i;
/** Cancel in more of them than other steps know (appControlMode.ts): what leaves the dialog hands nothing over. */
const CANCELS = /^(cancel|close|close window|annulla|annuleren|avbryt|annuller|peruuta|anuluj|zrušit|zrušiť|mégse|anulează|renunță|отмена|скасувати|отказ|ακύρωση|iptal|vazgeç|ביטול|ยกเลิก|hủy|huỷ|batal|取消|취소)(\s*\(\S\))?$/i;
const cancels = (name: string) => backsOut(name) || saysNo(name) || CANCELS.test(plainly(name));
/** What only goes through folders or changes how they are shown, where it stands outside every toolbar. */
const GOES = /^(back|forward|up|up path|down path|up one level.*|up to .*|refresh.*|recent locations|previous locations|new folder|create folder|organi[sz]e|help|search|view( options| slider)?|change your view|(show|hide)\b.*|options|(icon|list|column|gallery) view|icons|list|columns|gallery|group( items)?( by .*)?|sort( by .*)?|minimi[sz]e( window)?|maximi[sz]e|zoom( window)?|restore)$/i;
/** The same in a menu: a menu's "Open" or "Select" hands the file over. */
const MENU_GOES = /^((extra large|large|medium|small) icons|list|details|tiles|content|view|sort by|group by|name|date.*|type|size|kind|tags?|ascending|descending|refresh|new|folder|new folder|cut|copy|copy (as path|location|file.s location)|paste|undo|redo|rename|properties|select all|add to bookmarks|show .*|hide .*|layout|.* pane)$/i;
/** Menus' and buttons' names as they are read: without an access key's mark, "…" and stray direction marks. */
const plainly = (name: string) => oneLine(name.replace(/[&_\u200e\u200f\u202a-\u202e]/g, '')).replace(/[.…:]+$/, '');

const isPage = (n: Seen, nodes: readonly Seen[]) => /^(web page|web area|document)$/.test(n.role) || (n.role === 'text area' && nodes.some((k) => k.id.startsWith(`${n.id}.`) && /button$|^(link|checkbox|text field|combo box)$/.test(k.role)));

/** The parts of the dialog, by what holds what. */
class Parts {
  readonly own: readonly Seen[];
  private readonly by: ReadonlyMap<string, Seen>;
  /** Its lists of files and of places, the outermost of each. */
  readonly lists: readonly Seen[];
  private readonly places: readonly Seen[];
  constructor(readonly p: Panel) {
    this.own = p.nodes.filter((n) => within(n.id, p.root));
    this.by = new Map(p.nodes.map((n) => [n.id, n]));
    const lists = this.own.filter((n) => LISTS.test(n.role) && !this.up(n).some((k) => /^(combo box|popup|menu|toolbar|menu button)$/.test(k.role)));
    this.lists = lists.filter((n) => !lists.some((k) => k !== n && within(n.id, k.id)));
    const named = this.lists.filter((n) => /^(sidebar|places|navigation pane|tree view|namespace tree control)$/i.test(n.name.trim()));
    // Without words: Windows' tree, the list beside GTK's table, and on the Mac the first of two.
    this.places = named.length ? named : p.os === 'win' ? this.lists.filter((n) => /^(outline|tree)$/.test(n.role)) : this.lists.some((n) => n.role === 'table') && p.os === 'linux' ? this.lists.filter((n) => n.role !== 'table') : this.lists.length > 1 ? this.lists.slice(0, 1) : [];
  }
  /** What holds a control, the nearest first. */
  up(n: Seen): Seen[] {
    const parts = n.id.split('.');
    const out: Seen[] = [];
    for (let k = parts.length - 1; k > 0; k--) {
      const at = this.by.get(parts.slice(0, k).join('.'));
      if (at && within(at.id, this.p.root)) out.push(at);
    }
    return out;
  }
  inPlaces(n: Seen): boolean {
    return this.places.some((l) => within(n.id, l.id));
  }
  /** The list of files a control stands in. */
  files(n: Seen): Seen | undefined {
    return this.lists.find((l) => n !== l && within(n.id, l.id) && !this.places.includes(l));
  }
  /** GTK's table: every row's cells one after another, as many as there are columns. Undefined where it is no such table. */
  private column(n: Seen): { table: Seen; of: number; at: number } | undefined {
    const table = this.up(n).find((k) => k.role === 'table');
    if (!table || this.up(n).some((k) => k.role === 'row')) return undefined;
    const of = this.own.filter((k) => k.role === 'table column header' && within(k.id, table.id)).length;
    const at = Number(n.id.slice(table.id.length + 1).split('.')[0]);
    return of && Number.isInteger(at) ? { table, of, at } : undefined;
  }
  /** Whether it stands for a file or a folder of the list: its row, or a part of it. */
  item(n: Seen): boolean {
    if (!this.files(n) || LISTS.test(n.role)) return false;
    if (n.role === 'row' || this.up(n).some((k) => k.role === 'row')) return !/^(disclosure|checkbox)$/.test(n.role);
    return n.role === 'cell' ? this.up(n).some((k) => k.role === 'table') && this.p.os !== 'win' : /^(image|group|text|text field|icon)$/.test(n.role);
  }
  private row(n: Seen): Seen {
    return n.role === 'row' ? n : (this.up(n).find((k) => k.role === 'row') ?? n);
  }
  /** The name of the file or the folder a control of the list stands for. */
  nameOf(n: Seen): string {
    const col = this.column(n);
    if (col) {
      const first = col.at - (col.at % col.of);
      const cell = this.own.find((k) => k.role === 'cell' && (k.name || k.value) && within(k.id, `${col.table.id}.${first}`));
      return oneLine(cell ? cell.name || cell.value! : '');
    }
    const row = this.row(n);
    if (row.name || (row.value && row.role !== 'group')) return oneLine(row.name || row.value!);
    const parts = this.own.filter((k) => k.id.startsWith(`${row.id}.`) && (k.name || k.value) && !/^(image|picture|icon|disclosure)$/.test(k.role));
    const part = parts.find((k) => FIELD.test(k.role) && k.value) ?? parts.find((k) => FIELD.test(k.role)) ?? parts[0];
    return oneLine(part ? part.value || part.name : '');
  }
  /** Whether it is known to be a folder: by the list itself, or by the disk. Never by a word. */
  folder(n: Seen, onDisk: (name: string) => boolean): boolean {
    const col = this.column(n);
    // GTK's four columns are name, size, type and time: only a folder has no size.
    if (col) return col.of === 4 && !this.own.some((k) => k.role === 'cell' && k.name && within(k.id, `${col.table.id}.${col.at - (col.at % 4) + 1}`));
    const row = this.row(n);
    if (this.p.os === 'mac') return row.role === 'row' && this.own.some((k) => k.role === 'disclosure' && k.id.startsWith(`${row.id}.`));
    const name = this.nameOf(n);
    return !!name && onDisk(name);
  }
  selected(): Seen[] {
    const picked = this.own.filter((n) => n.selected && !this.inPlaces(n) && !LISTS.test(n.role));
    const items = picked.filter((n) => this.item(n));
    const all = items.length ? items : picked;
    // The Mac's columns, a list each: every one shows the folder that was gone into as selected; what is chosen is in the last.
    if (this.p.os !== 'mac') return all;
    const list = (n: Seen) => this.up(n).find((k) => /^(list|table|outline)$/.test(k.role))?.id;
    const last = all.length ? list(all.at(-1)!) : undefined;
    return all.filter((n) => list(n) === last);
  }
  chosen(): string[] {
    const names = [...new Set(this.selected().map((n) => this.nameOf(n)).filter(Boolean))];
    return names.length || this.p.os !== 'mac' ? names : this.previewed();
  }
  /** The Mac's columns end in a preview of the one file that is chosen: its name, where a column has a file by it. */
  private previewed(): string[] {
    const files = this.lists.filter((l) => !this.places.includes(l));
    const after = files.length ? this.own.findLastIndex((n) => files.some((l) => within(n.id, l.id))) : -1;
    if (after < 0) return [];
    const said = new Set(this.own.slice(after + 1).filter((n) => /^(text|heading|static text)$/.test(n.role)).map((n) => oneLine(n.name || n.value || '')).filter(Boolean));
    const held = [...new Set(this.own.filter((n) => this.item(n)).map((n) => this.nameOf(n)))].filter((name) => said.has(name));
    return held.length === 1 ? held : [];
  }
  /** What is written where a file's name or path goes: it counts before what is selected. */
  fields(): Seen[] {
    // GTK's list of kinds of files is a combo box too; where one is written in, it has a field of its own inside.
    const all = this.own.filter((n) => FIELD.test(n.role) && !(this.p.os === 'linux' && n.role === 'combo box') && !this.lists.some((l) => within(n.id, l.id)) && !this.up(n).some((k) => k.role === 'toolbar') && !/^(address|search)\b/i.test(n.name.trim()));
    return all.filter((n) => !all.some((k) => k !== n && within(n.id, k.id)));
  }
  written(): string[] {
    return this.fields().map((n) => oneLine(n.value ?? '')).filter(Boolean);
  }
  /** Buttons that may be the dialog's own: in no bar, no list, and not one that only goes somewhere. */
  buttons(): Seen[] {
    return this.own.filter((n) => BUTTON.test(n.role) && !this.goes(n));
  }
  goes(n: Seen): boolean {
    const above = this.up(n);
    if (above.some((k) => LISTS.test(k.role) || /^(toolbar|tabs|menu bar|title bar)$/.test(k.role))) return true;
    // GTK's chooser is a dialog in the dialog: its own buttons go through folders; the ones that answer stand outside it.
    if (this.p.os === 'linux' && above.some((k) => k.role === 'dialog' && k.id !== this.p.root)) return true;
    return GOES.test(plainly(n.name));
  }
  /** Where the files are, as far as the dialog says it. */
  where(): string {
    if (this.p.os === 'win') return folderOf(this.p) ?? '';
    const on = this.own.find((n) => n.role === 'switch' && n.value === 'on' && !this.lists.some((l) => within(n.id, l.id)));
    if (!on) return '';
    // GTK's bar of folders, the innermost first.
    const bar = on.id.split('.').slice(0, -1).join('.');
    const all = this.own.filter((n) => n.role === 'switch' && n.id.split('.').slice(0, -1).join('.') === bar);
    return all.slice(all.indexOf(on)).map((n) => oneLine(n.name)).filter(Boolean).reverse().join('/');
  }
}

/** Windows' dialog names its folder in its address bar: "Address: C:\Users\me\Documents", in any language. */
export function folderOf(p: Panel): string | undefined {
  for (const n of p.nodes) {
    if (!within(n.id, p.root) || n.role !== 'toolbar') continue;
    const at = /(?:^|\s)([A-Za-z]:\\[^"<>|]*)$/.exec(n.name.trim());
    if (at) return at[1];
  }
  return undefined;
}

/** Whether it is a Save dialog, which hands nothing over: by its button, by the Mac's name for it, or by how GTK builds one. */
function isSave(parts: Parts, root: Seen, gtk: boolean): boolean {
  if (root.role === 'sheet' && SAVES.test(plainly(root.name))) return true;
  if (parts.buttons().some((n) => SAVES.test(plainly(n.name)))) return true;
  // GTK puts the name to save under above everything; an Open dialog's path stands beside its places, after them.
  if (!gtk || !parts.lists.length) return false;
  const at = (n: Seen) => parts.own.indexOf(n);
  return parts.fields().some((f) => at(f) < at(parts.lists[0]));
}

/** The Open dialog in a window as read, or one that may be it; undefined where there is none, or it is known to save. */
export function findPanel(nodes: readonly Seen[], os: System, says?: DialogWindow, certainly = false): Panel | undefined {
  if (says && !says.seen) return { nodes, root: '', sure: says.kind === 'file', unread: true, os };
  const pages = nodes.filter((n) => isPage(n, nodes));
  const root = nodes.find((n) => !n.id.includes('.'));
  if (!root) return undefined;
  // The Mac shows an Open panel as a sheet, a dialog or a plain window; a sheet may be read as a part of the window it is on.
  // A browser's own window has a field for the address among its tools, which no such panel has.
  const plain = os === 'mac' && root.role === 'window' && !nodes.some((n) => n.role === 'text field' && nodes.some((k) => k.role === 'toolbar' && n.id.startsWith(`${k.id}.`)));
  const tops = [
    ...(!pages.some((p) => within(p.id, root.id)) && (/^(dialog|sheet)$/.test(root.role) || plain) ? [root] : []),
    ...(os === 'mac' ? nodes.filter((n) => n !== root && n.role === 'sheet' && !pages.some((p) => within(n.id, p.id))) : []),
  ];
  for (const top of tops) {
    const p: Panel = { nodes, root: top.id, sure: false, os };
    const parts = new Parts(p);
    const told = says?.kind === 'file';
    // Its title, or words of its own (the Mac's message): never the name of a file or a folder in it.
    if ([top, ...parts.own.filter((n) => /^(text|heading|static text|label)$/.test(n.role) && !parts.lists.some((l) => within(n.id, l.id)))].some((n) => siteWrites(n.name) || siteWrites(n.value ?? ''))) return { ...p, sure: true, writes: true };
    if (isSave(parts, top, os === 'linux' && told)) return undefined;
    if (told) return { ...p, sure: true };
    const named = top.role === 'sheet' && /^open$/i.test(top.name.trim());
    if (!named && parts.own.some((n) => NO_FILES.test(n.role))) continue;
    const looks = parts.lists.length > 0 || parts.own.some((n) => n.role === 'search field');
    if (!looks || (!named && parts.buttons().length < 2)) continue;
    const sure = named || parts.lists.length > 1 || (parts.lists.length > 0 && parts.fields().length > 0);
    if (certainly && !(sure && parts.own.some((n) => BUTTON.test(n.role) && cancels(n.name)))) continue;
    return { ...p, sure };
  }
  return undefined;
}

/** Keys that move, edit or show something in a file dialog, with a modifier; any other may be the one that accepts it. */
function plainCombo(key: string, mods: readonly string[], os: System): boolean {
  const ctrl = mods.includes('cmd') || mods.includes('ctrl');
  const alt = mods.includes('alt');
  if (/^(left|right|up|home|end|pageup|pagedown|tab|delete|forwarddelete|f\d+)$/.test(key)) return true;
  if (key === 'down') return !(ctrl && os === 'mac');
  // On the Mac Option writes a character. Elsewhere Alt and a letter presses a button, whose letter differs by language.
  if (alt) return os === 'mac' && !ctrl;
  if (!ctrl) return true;
  return mods.includes('shift') ? /^[acdfghiknuz.]$/.test(key) || (os === 'mac' && key === 'o') : /^[acfhlvxz.1-4]$/.test(key) || key === '[' || key === ']' || (os === 'mac' && /^[dnr]$/.test(key));
}
/** Whether a step can accept a dialog at all, before any window is looked at. `writes`: a field has the keyboard. */
export function mayAccept(s: PanelStep, os: System, writes = false): boolean {
  if (s.how === 'keys') return s.key === 'return' || s.key === 'space' || !plainCombo(s.key, s.mods, os);
  if (s.how === 'type') return hasLineBreak(s.text) || /\t.*\s/s.test(s.text) || (!writes && s.text.includes(' '));
  return s.how !== 'set_value' || hasLineBreak(s.value);
}

export interface Accepts {
  /** The file a step names itself: the row that is opened, the path that is typed. */
  file?: string;
  /** Pressed on a row where what is selected is taken, not that row (GTK). */
  pressed?: string;
  /** It opens a file, and which one it is cannot be told: what is selected now is not it. */
  untold?: true;
}
/**
 * Whether a step accepts the dialog, or may: undefined where it is known to do something else (Cancel, going through folders,
 * choosing a row, writing a name). `onDisk`: whether a name in the dialog's folder is a folder and nothing else.
 */
export function accepts(p: Panel, s: PanelStep, onDisk: (name: string) => boolean = () => false): Accepts | undefined {
  if (s.how === 'type') {
    const line = s.text.split('').map((c) => (hasLineBreak(c) ? '\n' : c)).join('').trim().split('\n')[0].trim();
    if (hasLineBreak(s.text)) return line ? { file: line } : {};
  }
  if (s.how === 'set_value') return { file: s.value.trim().split(/[\r\n]/)[0] };
  if (s.how === 'drop') return {};
  if (p.unread) {
    // A press goes to a control by its id, and those are the page's behind it; what has no action is clicked, in the dialog.
    return s.how === 'type' && !/^\s|\t/.test(s.text) ? undefined : {};
  }
  const parts = new Parts(p);
  const ofRow = (n: Seen, opens: 'row' | 'selection'): Accepts | undefined => {
    const goesIn = parts.folder(n, onDisk);
    if (opens === 'row') return goesIn ? undefined : parts.nameOf(n) ? { file: parts.nameOf(n) } : { untold: true };
    const all = parts.selected();
    if (goesIn && all.every((k) => parts.folder(k, onDisk))) return undefined;
    return { pressed: parts.nameOf(n) };
  };
  /** Pressing a control, or clicking it once; the words on a button are the button. */
  const pressed = (at: Seen): Accepts | undefined => {
    const n = BUTTON.test(at.role) ? at : (parts.up(at).find((k) => BUTTON.test(k.role)) ?? at);
    if (BUTTON.test(n.role)) return cancels(n.name) || parts.goes(n) ? undefined : {};
    if (n.role === 'menu item') return cancels(n.name) || MENU_GOES.test(plainly(n.name)) ? undefined : {};
    return /^(switch|text field|text area|search field|combo box|popup|checkbox|radio button|tab|tabs|cell|row|table column header|text|heading|disclosure|stepper|menu|list|table|outline|tree|grid|browser|toolbar)$/.test(n.role) || parts.inPlaces(n) || parts.files(n) ? undefined : {};
  };
  const focus = [...parts.own].reverse().find((n) => n.focused && n.id !== p.root);
  if (s.how === 'type') {
    // A space presses the button that has the keyboard, and opens the row in GTK; a tab goes to the next of them.
    const writes = !!focus && /^(text field|text area|search field|combo box)$/.test(focus.role);
    if (/\t.*\s/s.test(s.text)) return {};
    if (writes) return undefined;
    if (focus && parts.item(focus)) return p.os === 'linux' && /^\s/.test(s.text) ? ofRow(focus, 'selection') : undefined;
    return focus && !BUTTON.test(focus.role) && !/^\s/.test(s.text) ? undefined : focus ? pressed(focus) : /^\s/.test(s.text) ? {} : undefined;
  }
  if (s.how === 'keys') {
    if (s.key !== 'return' && s.key !== 'space') return plainCombo(s.key, s.mods, p.os) ? undefined : {};
    const bare = !s.mods.length;
    if (s.key === 'space') {
      if (focus && bare && /^(text field|text area|search field|combo box|switch|checkbox|radio button|popup)$/.test(focus.role)) return undefined;
      if (focus && bare && parts.item(focus)) return p.os === 'linux' ? ofRow(focus, 'selection') : undefined;
      if (focus && bare && LISTS.test(focus.role) && !parts.inPlaces(focus)) return p.os === 'linux' ? {} : undefined;
      return focus && bare ? pressed(focus) : {};
    }
    // Return presses what has the keyboard, but on the Mac the dialog's own button, whatever has it.
    if (!focus || !bare || p.os === 'mac') return {};
    if (BUTTON.test(focus.role)) return pressed(focus);
    if (p.os === 'linux' && parts.inPlaces(focus)) return undefined;
    const all = parts.selected();
    if ((parts.item(focus) || (parts.lists.includes(focus) && !parts.inPlaces(focus))) && all.length && all.every((k) => parts.folder(k, onDisk))) return undefined;
    return {};
  }
  const nodes = p.nodes;
  const at =
    'id' in s && s.id && (!('role' in s) || nodes.some((n) => n.id === s.id && n.role === s.role))
      ? nodes.filter((n) => n.id === s.id)
      : 'role' in s && s.name
        ? nodes.filter((n) => n.role === s.role && oneLine(n.name).slice(0, 100) === oneLine(s.name).replace(/…$/, '').slice(0, 100))
        : [];
  // Nothing there by that name, or a place with none: it may be the button.
  /** A click that opens a file, where one is enough too. */
  const opens = s.how === 'double_click' || (s.how === 'click' && !!p.oneClick);
  if (!at.length) {
    if (s.how === 'double_click' || (opens && /^(row|cell)$/.test('role' in s ? s.role : ''))) return { untold: true };
    return s.how === 'click' && /^(row|cell|table column header|text field|search field|combo box|popup|checkbox|radio button|disclosure)$/.test(s.role) ? undefined : {};
  }
  for (const n of at) {
    const row = !parts.inPlaces(n) && parts.item(n);
    const found: Accepts | undefined = row && opens ? ofRow(n, 'row')
      : row && s.how === 'press' ? ofRow(n, 'row')
      : row && s.how === 'select' ? undefined
      : s.how === 'double_click' && parts.lists.includes(n) && !parts.inPlaces(n) ? { untold: true }
      : pressed(n);
    if (found) return at.length > 1 && found.file ? { untold: true } : found;
  }
  return undefined;
}

/** What accepting it hands over, for its card and what its approval is held to. */
export function handing(p: Panel, a: Accepts, o: { title: string; app: string; site?: string; on?: { role: string; name: string } }): Inspected {
  const parts = p.unread ? undefined : new Parts(p);
  const written = parts?.written() ?? [];
  const selected = parts?.chosen() ?? [];
  const files = a.untold ? [] : a.file ? [a.file] : written.length ? written : selected;
  const where = parts?.where() ?? '';
  // A path that is typed or a row that is opened goes itself, whatever is selected; what stands in the name's field may go with it.
  const others = [...new Set(a.untold ? [] : a.file ? written : [...written, ...selected])].filter((f) => !files.some((g) => g === f || g.endsWith(`/${f}`) || g.endsWith(`\\${f}`)));
  // The folders the Mac's panel shows are in its lists: held to, though not told apart.
  const lists = parts ? parts.own.filter((n) => n.role === 'popup' && n.value).map((n) => `${n.name || 'list'} = ${n.value}`) : [];
  return {
    details: [`dialog = ${o.title}`, `for = ${o.app}`, `chosen = ${files.join(', ') || 'not known'}`, ...(others.length ? [`also there = ${others.join(', ')}`] : []), ...(where ? [`folder = ${where}`] : []), ...lists, ...(o.on?.name ? [`does: ${o.on.role} ${oneLine(o.on.name)}`] : [])],
    shows: [
      !files.length ? `FriedLiver can’t read which file is chosen${where && !a.untold ? ': it may be the whole folder' : ''}, and would not notice if another were chosen after your yes. Look at the dialog before you allow this.` : files.length > 1 ? `Chosen: ${files.length} (${cut(files.join(', '), 400)})` : `Chosen: ${cut(files[0], 400)}`,
      ...(p.writes ? ['The site can read it, and go on changing it while it is open.'] : []),
      ...(a.pressed && !files.includes(a.pressed) ? [`Pressed: ${cut(a.pressed, 200)}. What is chosen goes, not what is pressed.`] : []),
      ...(others.length && !a.pressed ? [`Also there: ${cut(others.join(', '), 200)}`] : []),
      ...(where ? [`Folder: ${cut(where, 300)}`] : []),
      ...(o.app ? [`Goes to: a website in ${o.app}`] : ['FriedLiver can’t tell which app opened this dialog: it may be a website’s.']),
      ...(o.site ? [`Last site FriedLiver saw there: ${o.site}`] : []),
    ],
  };
}

/**
 * What a drag from an app's window takes along: the control it begins on, and all that is selected where that one is. Empty
 * where it has no name.
 */
export function dragged(nodes: readonly Seen[], on: { role: string; name: string }): string[] {
  const name = oneLine(on.name).replace(/…$/, '');
  if (!name) return [];
  const says = (n: Seen) => [n.name, n.value ?? ''].map(oneLine).filter(Boolean);
  const inside = (n: Seen) => nodes.filter((k) => within(k.id, n.id) && !/^(image|picture|icon|disclosure)$/.test(k.role));
  const picked = nodes.filter((n) => n.selected && !nodes.some((k) => k !== n && k.selected && within(n.id, k.id)) && !nodes.some((k) => LISTS.test(k.role) && /^(sidebar|navigation pane)$/i.test(k.name.trim()) && within(n.id, k.id)));
  const named = (n: Seen): string => {
    const field = inside(n).find((k) => FIELD.test(k.role) && k.value);
    return oneLine(n.name || n.value || field?.value || inside(n).find((k) => k.name)?.name || '');
  };
  const along = picked.some((n) => inside(n).some((k) => says(k).some((t) => t.slice(0, 100) === name.slice(0, 100)))) ? [...new Set(picked.map(named).filter(Boolean))] : [];
  return along.length ? along : [name];
}
/** The card and the approval of files dropped on a website. */
export const dropping = (files: readonly string[], o: { from: string; app: string; onto: string; site?: string }): Inspected => ({
  details: [`dragged = ${files.join(', ') || 'not known'}`, `from = ${o.from}`, `onto = ${o.app} ${o.onto}`],
  shows: [
    !files.length ? 'FriedLiver can’t read which file is dragged. Look at it before you allow this.' : files.length > 1 ? `Dragged: ${files.length} (${cut(files.join(', '), 400)})` : `Dragged: ${cut(files[0], 400)}`,
    `Goes to: a website in ${o.app}`,
    ...(o.site ? [`Last site FriedLiver saw there: ${o.site}`] : []),
  ],
});
