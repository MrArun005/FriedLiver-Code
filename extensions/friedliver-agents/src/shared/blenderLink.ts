// The person's own Blender link (an MCP server they set up, named blender) in a chat voice began (core.ts serversFor).
// Its execute_blender_code runs any Python as the person, which such a chat may not do by any other way (likeAPerson.ts
// OFF_SCREEN_KINDS). So no level, rule or hands-free answers for it: the first code of each request asks with the code on
// the card, and that yes covers the rest of the request only while the code keeps to modelling. Pure; core.ts enforces it.

/** Steps that only look; they go by the chat's level like any other tool. */
const LOOKS: ReadonlySet<string> = new Set(['get_addon_status', 'get_scene_info', 'get_object_info', 'get_viewport_screenshot', 'look', 'search_assets']);
const MODELLING: ReadonlySet<string> = new Set(['bpy', 'bmesh', 'math', 'mathutils', 'random', 'numpy', 'colorsys', 'time', 'itertools', 'functools', 'collections']);
/** Ways out of the scene: other code run from text or by name, files, add-ons, and code left behind to run later. */
const WAYS_OUT =
  /__|\b(?:open|exec|eval|compile|getattr|vars|globals|locals|breakpoint|input)\b|\bimport_|\bexport_|\b(?:load|loads|save|savez|savetxt|loadtxt|genfromtxt|fromfile|tofile|memmap|ctypeslib|lib|f2py|testing|save_render|save_as|write|write_still|as_module|as_string|from_string|driver_add|drivers|driver_namespace|handlers|timers|register|register_class|binary_path|python_exit_code|expression|filepath|filepath_raw|directory|libraries|texts|fonts|sounds|movieclips|cache_files|sys|os)\b|\bbpy\s*\.\s*(?:utils|path)\b|(?<!\bbmesh\.)\bops\b(?!\s*\.\s*(?:mesh|object|curve|transform|material|uv|surface|geometry)\b)/;

/** Whether the code keeps to modelling: known imports only, and none of the ways out. What cannot be told is not. */
export function onlyModels(written: string): boolean {
  // As Python reads names: a lookalike letter is the plain one.
  const code = written.normalize('NFKC');
  if (!code.trim() || /\\\r?\n/.test(code) || WAYS_OUT.test(code)) return false;
  for (const [, from, names] of code.matchAll(/(?:^|[\n;:])[ \t]*(?:from[ \t]+(\S+)[ \t]+)?import[ \t]+([^\n;#]+)/g)) {
    for (const m of from ? [from] : names.split(',').map((n) => n.trim().split(/\s+/)[0])) if (!MODELLING.has(m)) return false;
  }
  // An import written some way the line above does not read.
  const seen = [...code.matchAll(/(?:^|[\n;:])[ \t]*(?:from[ \t]+\S+[ \t]+)?import[ \t]/g)].length;
  return [...code.matchAll(/\bimport\b/g)].length === seen;
}

/** A step of the Blender link that is more than a look: its code, and whether an earlier yes of this request can cover it. */
export function blenderStep(tool: string | undefined, input: unknown): { code: string; covered: boolean } | undefined {
  const name = /^mcp__blender__(.+)$/.exec(tool ?? '')?.[1];
  if (!name || LOOKS.has(name)) return undefined;
  const given = (input as { code?: unknown } | undefined)?.code;
  const code = typeof given === 'string' ? given : '';
  return { code: code || JSON.stringify(input ?? {}), covered: name === 'execute_blender_code' && onlyModels(code) };
}

export const BLENDER_ASKS = 'This runs code in your Blender. Your yes covers the rest of this request, for code that only models.';
export const BLENDER_ASKS_AGAIN = 'This Blender step can reach files, the internet or other programs, or may cost money, so it asks each time.';
export const BLENDER_ALLOWED = 'You allowed Blender code for this request';
