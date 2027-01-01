// What the person copied is theirs: an agent pastes what it copied itself, and the person's clipboard only when they ask for
// it. (A report got what happened to be on the person's clipboard instead of a screenshot, 2027-01-01.)
import type { SystemCall } from '../bridge/protocol';
import { parseKeys } from './system';

const PASTE = /^(paste|einfügen|coller|pegar|incolla|colar|貼り付け|粘贴|चिपकाएं)(?!\p{L})/iu;
const COPY = /^(copy|cut|copied|kopieren|ausschneiden|copier|couper|copiar|cortar|copia|taglia|コピー|复制|剪切)(?!\p{L})/iu;
const keysAre = (keys: string, ...want: string[]): boolean => {
  const k = parseKeys(keys);
  return !!k && k.mods.some((m) => m === 'cmd' || m === 'ctrl') && want.includes(k.key);
};
/** A screenshot taken to the clipboard: the Mac's shortcut with ctrl. */
const shoots = (keys: string): boolean => {
  const k = parseKeys(keys);
  return !!k && ['3', '4', '5'].includes(k.key) && ['cmd', 'shift', 'ctrl'].every((m) => (k.mods as string[]).includes(m));
};

/** What a step does with the clipboard, in order, as its keys or the name of what it presses say. */
export function clipboardUse(call: SystemCall, name = ''): ('copies' | 'pastes')[] {
  const of = (keys: string | undefined, pressed: string): ('copies' | 'pastes')[] => {
    if (keys) return keysAre(keys, 'v') ? ['pastes'] : keysAre(keys, 'c', 'x') || shoots(keys) ? ['copies'] : [];
    return PASTE.test(pressed.trim()) ? ['pastes'] : COPY.test(pressed.trim()) ? ['copies'] : [];
  };
  if (call.tool === 'system_ui_keys') return of(call.keys, '');
  if (call.tool === 'system_clipboard_write') return ['copies'];
  if (call.tool === 'system_ui_act' || call.tool === 'system_ui_point') return of(undefined, name);
  if (call.tool === 'system_ui_plan') return call.steps.flatMap((s) => of('keys' in s && typeof s.keys === 'string' ? s.keys : undefined, 'on' in s ? (s.on?.name ?? '') : ''));
  return [];
}

/** Whether a step pastes what it did not copy itself just before. */
export const pastesFirst = (uses: readonly ('copies' | 'pastes')[]): boolean => uses[0] === 'pastes';

/** The person asked for what is on their clipboard: "paste it here", "what I copied". "Copy the title and paste it" means what is copied then. */
export const asksForClipboard = (said: readonly string[]): boolean =>
  said.some((t) => /\b(clipboard|i(?:[’']ve| have)?(?: just| already)? (?:copied|cut)|my copied)\b/i.test(t) || (/\bpaste\b/i.test(t) && !/\b(copy|cut)\b/i.test(t) && !/\b(don[’']?t|do not|never|without)\b[^.]{0,20}\bpast/i.test(t)));

export const THEIR_CLIPBOARD = 'Nothing was pasted: what is on the clipboard is the person’s own, not something you copied, and they did not ask for it. Put in what you need yourself: copy it first, or write it with system_clipboard_write, and then paste.';
