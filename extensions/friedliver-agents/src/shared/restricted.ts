// Restricted Mode (VS Code's workspace trust): what FriedLiver shows in a folder you haven't trusted. Agents read,
// edit and run commands in the folder, so nothing of FriedLiver's starts there; its views say so and offer to trust it.
// Pure: the host (src/restricted.ts), the page (src/webview/restricted.tsx) and the tests agree on the words.

export const RESTRICTED = {
  title: 'Do you trust this folder?',
  why: 'Agents can’t run code in it until you say so.',
  careful: 'Say yes only if you know where it came from: a folder can hold instructions written for an agent.',
  trust: 'Trust it',
  other: 'Open another folder',
} as const;

/** What the page may ask: the editor's own trust dialog, or another folder. Nothing else is accepted. */
export type RestrictedMessage = { type: 'trust' } | { type: 'openFolder' } | { type: 'ready' };

export function parseRestrictedMessage(raw: unknown): RestrictedMessage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const t = (raw as { type?: unknown }).type;
  return t === 'trust' || t === 'openFolder' || t === 'ready' ? { type: t } : null;
}

/** The editor commands they map to: VS Code's own Workspace Trust editor and Open Folder. */
export const RESTRICTED_COMMANDS = { trust: 'workbench.trust.manage', openFolder: 'workbench.action.files.openFolder' } as const;

/** `why` with the folder's name (the host answers `ready` with it). */
export const whyIn = (folder?: string): string => (folder ? RESTRICTED.why.replace('in it', `in ${folder}`) : RESTRICTED.why);
