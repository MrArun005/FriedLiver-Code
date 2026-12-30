// system_files: files and folders changed directly, not by clicking through a file manager. Pure: the tool's shape.
export const FILE_ACTIONS = ['list', 'create_folder', 'create_file', 'move', 'copy', 'rename', 'zip', 'unzip', 'trash'] as const;
export type FileAction = (typeof FILE_ACTIONS)[number];
/** How many files or folders one call may name. */
export const FILES_MAX = 100;

export type FilesCall = {
  tool: 'system_files';
  action: FileAction;
  paths: string[];
  /** move, copy, unzip: the folder. rename: the new name. zip: the zip file to make. */
  to?: string;
  /** create_file: all that the new file holds. */
  text?: string;
};
/** The most a new file may hold, in characters; and the kinds it may be: plain text that opens in an editor, nothing that runs. */
export const NEW_FILE_MAX = 200_000;
export const NEW_FILE = /\.(txt|md|csv|tsv|json|xml|yaml|yml|ics|vcf|srt|log)$/i;

/** The arguments, or null: `path` for one, `paths` for several (small models mix them up, so either may hold one). */
export function parseFiles(a: Record<string, unknown>, isName: (v: unknown) => v is string): FilesCall | null {
  if (Object.keys(a).some((k) => a[k] !== undefined && a[k] !== null && !['action', 'path', 'paths', 'to', 'text'].includes(k))) return null;
  const action = FILE_ACTIONS.find((x) => x === a.action);
  if (!action) return null;
  const text = a.text === null ? undefined : a.text;
  if (action === 'create_file' ? typeof text !== 'string' || text.length > NEW_FILE_MAX : text !== undefined) return null;
  const one = a.path === undefined || a.path === null ? [] : [a.path];
  const many = a.paths === undefined || a.paths === null ? [] : Array.isArray(a.paths) ? a.paths : [a.paths];
  const paths = [...new Set([...one, ...many])];
  if (!paths.length || paths.length > FILES_MAX || !paths.every(isName)) return null;
  const to = a.to === null || a.to === '' ? undefined : a.to;
  if (to !== undefined && !isName(to)) return null;
  const needs = action === 'move' || action === 'copy' || action === 'rename';
  if (needs !== (to !== undefined) && action !== 'zip' && action !== 'unzip') return null;
  if ((action === 'rename' || action === 'list' || action === 'unzip' || action === 'create_file') && paths.length !== 1) return null;
  return { tool: 'system_files', action, paths: paths as string[], ...(to !== undefined ? { to } : {}), ...(typeof text === 'string' ? { text } : {}) };
}

/** Why parseFiles refused a call whose arguments are each fine: what that action takes instead. */
export function filesProblem(a: Record<string, unknown>): string | undefined {
  const action = FILE_ACTIONS.find((x) => x === a.action);
  if (!action) return undefined;
  const count = (a.path == null ? 0 : 1) + (Array.isArray(a.paths) ? a.paths.length : a.paths == null ? 0 : 1);
  if (!count) return `${action} needs \`path\` or \`paths\``;
  if ((action === 'move' || action === 'copy') && !a.to) return `${action} needs \`to\`, the folder they go in; \`paths\` holds only what is to be ${action === 'move' ? 'moved' : 'copied'}`;
  if (action === 'rename' && (!a.to || count !== 1)) return 'rename takes one `path` and the new name in `to`: one call for each file';
  if (action === 'create_file' && typeof a.text !== 'string') return 'create_file needs `text`, all that the file holds';
  if (action !== 'create_file' && a.text != null) return `${action} takes no \`text\`: that is for create_file`;
  if ((action === 'create_folder' || action === 'create_file' || action === 'list' || action === 'trash') && a.to) return `${action} takes no \`to\`: only the full \`path\``;
  if (count > 1 && (action === 'list' || action === 'unzip' || action === 'create_file')) return `${action} takes one \`path\``;
  return undefined;
}
