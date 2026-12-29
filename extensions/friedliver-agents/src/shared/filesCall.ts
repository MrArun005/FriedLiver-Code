// system_files: files and folders changed directly, not by clicking through a file manager. Pure: the tool's shape.
export const FILE_ACTIONS = ['list', 'create_folder', 'move', 'copy', 'rename', 'zip', 'unzip', 'trash'] as const;
export type FileAction = (typeof FILE_ACTIONS)[number];
/** How many files or folders one call may name. */
export const FILES_MAX = 100;

export type FilesCall = {
  tool: 'system_files';
  action: FileAction;
  paths: string[];
  /** move, copy, unzip: the folder. rename: the new name. zip: the zip file to make. */
  to?: string;
};

/** The arguments, or null: `path` for one, `paths` for several (small models mix them up, so either may hold one). */
export function parseFiles(a: Record<string, unknown>, isName: (v: unknown) => v is string): FilesCall | null {
  if (Object.keys(a).some((k) => a[k] !== undefined && a[k] !== null && !['action', 'path', 'paths', 'to'].includes(k))) return null;
  const action = FILE_ACTIONS.find((x) => x === a.action);
  if (!action) return null;
  const one = a.path === undefined || a.path === null ? [] : [a.path];
  const many = a.paths === undefined || a.paths === null ? [] : Array.isArray(a.paths) ? a.paths : [a.paths];
  const paths = [...new Set([...one, ...many])];
  if (!paths.length || paths.length > FILES_MAX || !paths.every(isName)) return null;
  const to = a.to === null || a.to === '' ? undefined : a.to;
  if (to !== undefined && !isName(to)) return null;
  const needs = action === 'move' || action === 'copy' || action === 'rename';
  if (needs !== (to !== undefined) && action !== 'zip' && action !== 'unzip') return null;
  if ((action === 'rename' || action === 'list' || action === 'unzip') && paths.length !== 1) return null;
  return { tool: 'system_files', action, paths: paths as string[], ...(to !== undefined ? { to } : {}) };
}
