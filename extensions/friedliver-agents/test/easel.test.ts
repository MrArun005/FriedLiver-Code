// Painting and 3D on FriedLiver's own easel (browser_draw, browser_blender): what may come in, and what may not.
// The real canvas and the real Blender: easelReal.test.ts.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handle, instructionsFor, offScreenTools, toolAnswer, TOOLS } from '../src/bridge/mcp';
import { parseCall } from '../src/bridge/protocol';
import { keepPicture } from '../src/host/blender';
import { BLENDER_PY } from '../src/host/blenderHelper';
import { browserNeedsApproval } from '../src/host/browserRules';
import { isPictureName, marksProblem } from '../src/shared/easel';
import { sceneProblem } from '../src/shared/scene';

const line = { points: [[0, 0], [10, 10]], line: '#f00' };
const cube = { shape: 'cube' };

describe('a painting', () => {
  it('takes lines, shapes and gradients, and says what is wrong with anything else', () => {
    expect(marksProblem([line, { box: [0, 0, 9, 9], shape: 'ellipse', fill: '#ffeedd', to: '#001122', radial: true, soft: 4, inside: true }])).toBeUndefined();
    expect(marksProblem([])).toMatch(/1 to 400/);
    expect(marksProblem([line, { ...line, points: [[0, 0], [1, NaN]] }])).toMatch(/^mark 2: points/);
    expect(marksProblem([{ ...line, box: [0, 0, 1, 1] }])).toMatch(/one of the two/);
    expect(marksProblem([{ points: line.points }])).toMatch(/nothing would show/);
    // A colour goes into the page only as a colour.
    expect(marksProblem([{ ...line, line: 'url(https://evil.test)' }])).toMatch(/line is not right/);
    expect(marksProblem([{ ...line, toString: 'x' }])).toMatch(/there is no toString/);
  });
  it('needs no approval, and Maya has it by voice; clicking on a page she still has not', () => {
    for (const t of ['browser_draw', 'browser_blender']) {
      expect(browserNeedsApproval(t, 'ask')).toBe(false);
      expect(offScreenTools()).not.toContain(t);
    }
    expect(offScreenTools()).toContain('browser_click');
    expect(instructionsFor(TOOLS)).toMatch(/browser_draw[\s\S]*browser_blender/);
    expect(instructionsFor(TOOLS.filter((t) => !t.name.startsWith('browser_')))).not.toContain('browser_draw');
  });
  it('comes back to the agent as a picture, only from the file FriedLiver saved', () => {
    const png = Buffer.from('\x89PNG....', 'latin1');
    const said = (f: string) => `Painted 1 mark.\nSaved to ${f}. Read that file to see it now: 1280×800.`;
    expect(toolAnswer('browser_draw', said('/x/shots-aB1/screenshot-3.png'), () => png).content[1]).toMatchObject({ type: 'image' });
    expect(toolAnswer('browser_draw', said('/x/private/passport.png'), () => png).content).toHaveLength(1);
    expect(toolAnswer('browser_snapshot', said('/x/shots-aB1/screenshot-3.png'), () => png).content).toHaveLength(1);
  });
  it('tells the agent what to put right', () => {
    const r = handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'browser_draw', arguments: { marks: [{ fill: '#fff' }] } } });
    expect(JSON.stringify(r)).toMatch(/mark 1: give points or box/);
  });
});

describe('a 3D scene', () => {
  it('is checked before Blender sees it', () => {
    expect(sceneProblem({ things: [cube, { shape: 'lathe', profile: [[0, 0], [1, 1]] }], light: 'sunset', floor: '#333' })).toBeUndefined();
    expect(sceneProblem({ things: [{ shape: 'lathe' }] })).toMatch(/needs profile/);
    expect(sceneProblem({ things: [{ shape: 'mesh', verts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 3]] }] })).toMatch(/not in verts/);
    expect(sceneProblem({ things: [{ ...cube, cut: ['hole'] }] })).toMatch(/no other thing/);
    expect(sceneProblem({ things: Array(11).fill({ ...cube, copies: { count: 200, step: [1, 0, 0] } }) })).toMatch(/2000/);
    const hole = { shape: 'sphere', name: 'hole' };
    expect(sceneProblem({ things: [{ ...cube, cut: ['hole'] }, { ...hole, copies: { count: 5, step: [1, 0, 0] } }] })).toBeUndefined();
    expect(sceneProblem({ things: [{ ...cube, cut: ['hole'] }, hole, hole] })).toMatch(/more than one/);
    expect(sceneProblem({ things: [{ ...cube, name: 'a', cut: ['b'] }, { ...cube, name: 'b', cut: ['a'] }] })).toMatch(/cannot have a cut/);
    // Small to write, and more than the computer's memory to make.
    expect(sceneProblem({ things: Array(10).fill({ shape: 'torus', smooth: 3, copies: { count: 200, step: [1, 0, 0] } }) })).toMatch(/too fine/);
    // No way in for a program: there is no field for one, and the script is the same whatever the scene says.
    expect(sceneProblem({ things: [cube], script: 'import os' })).toMatch(/there is no script/);
    expect(BLENDER_PY).not.toMatch(/\b(?:eval|exec|__import__)\b/);
    expect(parseCall('browser_blender', { scene: { things: [cube] }, save_as: '../x' })).toBeNull();
  });
});

describe('keeping a picture', () => {
  it('goes by a plain name only', () => {
    expect(['Red fox', 'Füchse 2', 'Fu\u0308chse', 'लोमड़ी', 'நரி'].every(isPictureName)).toBe(true);
    expect(['../x', '.x', 'a/b', 'a\\b', 'a.png', 'CON', 'COM¹', 'x ', ''].some(isPictureName)).toBe(false);
  });
  it('never over another, and its two files keep one name', async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), 'fl-easel-'));
    const from = path.join(home, 'made.blend');
    writeFileSync(from, 'B');
    const both = (s: string) => [{ from: Buffer.from(s), ext: 'png' }, { from, ext: 'blend' }];
    const first = await keepPicture(home, 'fox', both('1'));
    writeFileSync(path.join(path.dirname(first[0]), 'fox 2.blend'), 'theirs');
    expect((await keepPicture(home, 'fox', both('2'))).map((f) => path.basename(f))).toEqual(['fox 3.png', 'fox 3.blend']);
    expect(readdirSync(path.dirname(first[0])).sort()).toEqual(['fox 2.blend', 'fox 3.blend', 'fox 3.png', 'fox.blend', 'fox.png']);
    expect(readFileSync(first[0], 'utf8')).toBe('1');
  });
});
