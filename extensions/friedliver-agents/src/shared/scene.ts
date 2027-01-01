// A 3D scene for Blender (browser_blender), described and not programmed: FriedLiver's own fixed script (host/blender.ts)
// builds it, so nothing an agent or a page writes ever runs as code. Pure: what a scene may hold, checked before it goes.
import { isColour, within } from './easel';

export const SCENE = { things: 200, verts: 20_000, faces: 20_000, points: 500, copies: 200, far: 1000, made: 2_000_000, drawn: 20_000_000 };
export const SHAPES = ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'lathe', 'tube', 'mesh', 'text'] as const;
export const LIGHTS = ['studio', 'day', 'sunset', 'night'] as const;

type Check = (v: unknown) => boolean;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (min: number, max: number): Check => (v) => within(v, min, max);
const list = (n: number, each: Check): Check => (v) => Array.isArray(v) && v.length === n && v.every(each);
const some = (min: number, max: number, each: Check): Check => (v) => Array.isArray(v) && v.length >= min && v.length <= max && v.every(each);
const far = num(-SCENE.far, SCENE.far);
const xyz = list(3, far);
const name: Check = (v) => typeof v === 'string' && /^[\w -]{1,40}$/.test(v);

const THING: Record<string, Check> = {
  shape: (v) => (SHAPES as readonly unknown[]).includes(v),
  name,
  at: xyz,
  size: (v) => num(0.0001, SCENE.far)(v) || list(3, num(0.0001, SCENE.far))(v),
  turn: list(3, num(-3600, 3600)),
  profile: some(2, SCENE.points, list(2, far)),
  path: some(2, SCENE.points, xyz),
  thick: num(0.0001, 100),
  closed: (v) => typeof v === 'boolean',
  verts: some(3, SCENE.verts, xyz),
  faces: some(1, SCENE.faces, some(3, 64, (v) => Number.isInteger(v) && within(v, 0, SCENE.verts - 1))),
  // eslint-disable-next-line no-control-regex
  text: (v) => typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\u0000-\u0009\u000b-\u001f]/.test(v),
  colour: isColour,
  metal: num(0, 1),
  rough: num(0, 1),
  glass: num(0, 1),
  glow: num(0, 1000),
  bevel: num(0, 100),
  smooth: (v) => Number.isInteger(v) && within(v, 0, 3),
  cut: some(1, 20, name),
  copies: (v) => isObj(v) && Object.keys(v).every((k) => ['count', 'step', 'ring'].includes(k)) && Number.isInteger(v.count) && within(v.count, 2, SCENE.copies) && (v.step === undefined || xyz(v.step)) && (v.ring === undefined || xyz(v.ring)) && (v.step === undefined) !== (v.ring === undefined),
};
const TOP: Record<string, Check> = {
  things: some(1, SCENE.things, isObj),
  light: (v) => (LIGHTS as readonly unknown[]).includes(v),
  background: isColour,
  floor: isColour,
  camera: (v) => isObj(v) && Object.keys(v).every((k) => ['at', 'look', 'lens'].includes(k)) && xyz(v.at) && (v.look === undefined || xyz(v.look)) && (v.lens === undefined || within(v.lens, 8, 300)),
};
/** What a shape cannot be made without. */
const NEEDS: Partial<Record<(typeof SHAPES)[number], string[]>> = { lathe: ['profile'], tube: ['path'], mesh: ['verts', 'faces'], text: ['text'] };

export type Scene = { things: Record<string, unknown>[]; light?: string; background?: string; floor?: string; camera?: object };

function wrong(o: Record<string, unknown>, by: Record<string, Check>, at: string): string | undefined {
  for (const [k, v] of Object.entries(o)) {
    if (!Object.hasOwn(by, k)) return `${at}there is no ${k} (it takes ${Object.keys(by).join(', ')})`;
    if (!by[k](v)) return `${at}${k} is not right: ${(JSON.stringify(v) ?? '').slice(0, 60)}`;
  }
  return undefined;
}

/** About how many faces a thing comes to, before its copies: what Blender's memory and time go by. */
function facesOf(t: Record<string, unknown>): number {
  const n = (k: string) => (t[k] as unknown[] | undefined)?.length ?? 0;
  const plain = {
    cube: 6, plane: 1, sphere: 2048, cylinder: 290, cone: 190, torus: 3072,
    lathe: 96 * n('profile'), tube: 600 * n('path'), text: 400 * String(t.text ?? '').length,
    mesh: ((t.faces as number[][] | undefined) ?? []).reduce((sum, f) => sum + f.length / 4, 0),
  }[t.shape as (typeof SHAPES)[number]];
  return plain * (t.bevel ? 20 : 1) * 4 ** ((t.smooth as number | undefined) ?? 0);
}

/** What is wrong with a scene, for the agent to put right; undefined when it can be made. */
export function sceneProblem(scene: unknown): string | undefined {
  if (!isObj(scene)) return 'scene must be an object';
  if (scene.things === undefined) return 'things is required';
  const top = wrong(scene, TOP, '');
  if (top) return top;
  const things = scene.things as Record<string, unknown>[];
  const cutters = new Set(things.flatMap((t) => (Array.isArray(t.cut) ? (t.cut as unknown[]) : [])));
  let [count, made, drawn] = [0, 0, 0];
  for (const [i, t] of things.entries()) {
    const at = `thing ${i + 1}: `;
    if (t.shape === undefined) return `${at}shape is required`;
    const bad = wrong(t, THING, at);
    if (bad) return bad;
    const lacks = NEEDS[t.shape as keyof typeof NEEDS]?.find((k) => t[k] === undefined);
    if (lacks) return `${at}a ${String(t.shape)} needs ${lacks}`;
    if (t.faces && (t.faces as number[][]).some((f) => f.some((n) => n >= (t.verts as unknown[] | undefined ?? []).length))) return `${at}a face names a corner that is not in verts`;
    for (const n of (t.cut as string[] | undefined) ?? []) {
      const named = things.filter((o) => o.name === n && o !== t).length;
      if (named !== 1) return `${at}cut names "${n}", and ${named ? 'more than one thing has' : 'no other thing has'} that name`;
    }
    if (t.cut && cutters.has(t.name)) return `${at}it is cut out of another thing, so it cannot have a cut of its own`;
    const copies = (t.copies as { count: number } | undefined)?.count ?? 1;
    const faces = facesOf(t);
    count += copies;
    // Copies share one shape, but for those that are cut out: each of them is cut.
    made += faces * (cutters.has(t.name) ? copies : 1);
    drawn += faces * copies;
  }
  if (count > 2000) return 'that is more than 2000 things with the copies; use fewer';
  if (things.every((t) => cutters.has(t.name))) return 'everything in it is cut out of something else, so nothing would show';
  return made > SCENE.made || drawn > SCENE.drawn ? 'that is too fine for this computer; use less smooth, fewer copies or a simpler mesh' : undefined;
}
