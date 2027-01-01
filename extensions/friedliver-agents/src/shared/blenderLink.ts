// The person's own Blender link (an MCP server they set up, named blender) in a chat voice began (core.ts serversFor).
// Its execute_blender_code runs any Python as the person, which such a chat may not do by any other way (likeAPerson.ts
// OFF_SCREEN_KINDS). So no level, rule or hands-free answers for it: the first code of each request asks with the code on
// the card, which says plainly that it can do anything they can, and that yes covers the rest of the request. WAYS_OUT is a
// second net under that yes, not a sandbox: no list of words holds Python in. Pure; core.ts enforces it.

/** Steps that only look; they go by the chat's level like any other tool. */
const LOOKS: ReadonlySet<string> = new Set(['get_addon_status', 'get_scene_info', 'get_object_info', 'get_viewport_screenshot', 'look', 'search_assets']);
/** Blender's own modules and plain maths, written in C: none hands on `os` or `sys`, as `random`, `collections` and numpy do. */
const MODELLING: ReadonlySet<string> = new Set(['bpy', 'bmesh', 'math', 'mathutils', 'mathutils.bvhtree', 'mathutils.geometry', 'mathutils.kdtree', 'mathutils.noise']);
/** Ways out of the scene, each enough to ask again. A word too many here costs a card; one too few would cost more. */
const WAYS_OUT = [
  // Names Python keeps inside, and the ways from a function or generator to its builtins.
  /\b_\w/, /__/, /\b(?:f|gi|cr|ag|tb|co|func)_\w+/, /\b\w*(?:frame|globals|builtins|traceback)\b(?<!\bframe)/,
  // Code run from text, by a name made up as it goes, or later.
  /\b(?:open|exec|execfile|eval|compile|getattr|setattr|delattr|reload|vars|locals|breakpoint|input|help|system|popen|spawn\w*|modules|os|sys|lib)\b/,
  /\b(?:app|msgbus|handlers|timers|drivers?|driver_\w+|expression|register\w*|script\w*|texts?_new|texts|as_module|as_string|from_string)\b/i, /Node(?:Script|Import|OutputFile)/,
  // A pattern reads an attribute with no dot.
  /\b(?:match|case)\b/,
  // Files, settings, the clipboard, and what reads or writes them.
  /\.\s*(?:load|save|write|read|import|export|bake|cache|pack|unpack)\w*/, /\w*(?:filepath|directory|base_path|clipboard|preferences|sequence_editor)\w*/,
  /\b(?:libraries|fonts|sounds|movieclips|cache_files)\b/, /\.\s*(?:utils|path)\b/, /\bfrom\s+bpy\b/, /\bimport\b[^\n;#]*\bas\b/,
  // Blender under another name: bpy is only ever followed by a dot, but in the line that imports it.
  /(?<!\bimport\b[^\n;#]*)\bbpy\b(?!\s*\.)/,
  // Blender's operators, but for the ones that model.
  /(?<!\bbmesh\.)\bops\b(?!\s*\.\s*(?:mesh|object|curve|transform|material|uv|surface|geometry)\b)/,
];

/** Whether the code keeps to modelling: known imports only, and none of the ways out. What cannot be told is not. */
export function onlyModels(written: string): boolean {
  // As Python reads names: a lookalike letter is the plain one.
  const code = written.normalize('NFKC');
  // Looked at as written and without comments, which Python allows between a dot and the name after it.
  const bare = code.replace(/#[^\n]*/g, '');
  if (!code.trim() || /\\\r?\n/.test(code) || WAYS_OUT.some((w) => w.test(code) || w.test(bare))) return false;
  for (const [, from, names] of code.matchAll(/(?:^|[\n;:])[ \t]*(?:from[ \t]+(\S+)[ \t]+)?import[ \t]+([^\n;#]+)/g)) {
    for (const m of from ? [from] : names.split(',').map((n) => n.trim().split(/\s+/)[0])) if (!MODELLING.has(m)) return false;
  }
  // An import written some way the line above does not read.
  const seen = [...code.matchAll(/(?:^|[\n;:])[ \t]*(?:from[ \t]+\S+[ \t]+)?import[ \t]/g)].length;
  return [...code.matchAll(/\bimport\b/g)].length === seen;
}

/** More code than a card can show whole is not asked about at all: nobody can say yes to what they cannot see. */
export const BLENDER_CODE_MAX = 40_000;

/** A step of the Blender link that is more than a look: its code, and whether an earlier yes of this request can cover it. */
export function blenderStep(tool: string | undefined, input: unknown): { code: string; covered: boolean } | undefined {
  const name = /^mcp__blender__(.+)$/.exec(tool ?? '')?.[1];
  if (!name || LOOKS.has(name)) return undefined;
  const given = (input as { code?: unknown } | undefined)?.code;
  const code = typeof given === 'string' ? given : '';
  return { code: code || JSON.stringify(input ?? {}), covered: name === 'execute_blender_code' && onlyModels(code) };
}

export const BLENDER_ASKS = 'This runs code in your Blender, which can do anything you can do on this computer. Your yes covers the rest of this request; a step that looks like it reaches further asks again.';
export const BLENDER_ASKS_AGAIN = 'This Blender step can reach files, the internet or other programs, or may cost money, so it asks each time.';
export const BLENDER_TOO_LONG = 'Refused: more Blender code than a card can show. It has to come in smaller steps';
export const BLENDER_ALLOWED = 'You allowed Blender code for this request';
