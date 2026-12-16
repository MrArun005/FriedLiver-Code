// Restricted Mode (VS Code's workspace trust): what FriedLiver shows in a folder you haven't trusted. Agents read,
// edit and run commands in the folder, so nothing of FriedLiver's starts there; its views say so and offer to trust it.
// Pure: the host (src/restricted.ts), the page (src/webview/restricted.tsx) and the tests agree on the words.

export const RESTRICTED = {
  title: 'Trust this folder to use agents',
  why: 'This folder is open in Restricted Mode. Agents read, edit and run commands in it, so FriedLiver doesn’t start them here until you trust it.',
  careful: 'Trust it only if you know where it came from: a repository can hold instructions written for an agent.',
  trust: 'Trust this folder…',
  other: 'Open another folder…',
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
