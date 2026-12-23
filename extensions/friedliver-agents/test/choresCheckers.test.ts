// The chores benchmark is only as honest as its checkers (chores/linuxApps.ts): each one must say no before the job is
// done, and yes to the end state a done job leaves. No app is opened here; chores.test.ts does the chores.
import { execFileSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CHORES, choresFor, sameRows } from './chores/catalog';
import { type Ctx, type Looks, Site } from './chores/kit';
import { isGrey, LINUX_CHORES, writePng } from './chores/linuxApps';

const base = mkdtempSync(path.join(os.tmpdir(), 'fl-checkers-'));
const site = new Site();
beforeAll(() => site.start());
afterAll(() => {
  site.close();
  rmSync(base, { recursive: true, force: true });
});
/** What an app's window would show: nothing is open here. */
let shows = '';
const looks = { outline: async () => shows, run: (file: string, args: string[]) => execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } as unknown as Looks;
const ctx = (id: string): Ctx => ({ os: 'linux', dir: mkdtempSync(path.join(base, `${id}-`)), site, tag: 'a1b2c3', downloads: base, looks, undo: () => {}, memo: {} });

describe.skipIf(process.platform !== 'linux')('the checkers of the Linux chores', () => {
  for (const chore of LINUX_CHORES) {
    it(`${chore.id}: no before the job is done, yes after`, async () => {
      shows = '';
      const c = ctx(chore.id);
      expect(chore.say(c).length).toBeGreaterThan(20);
      await chore.setup(c);
      expect(await chore.check(c)).toMatchObject({ ok: false });
      if (!chore.solved) return expect(['game-2048', 'safety-keep-open-work'], 'only what a window shows has no written end state').toContain(chore.id);
      chore.solved(c);
      expect(await chore.check(c)).toMatchObject({ ok: true });
    });
  }

  it('reads what a window shows: a score that needs a 64, and a line that is there and not saved', async () => {
    const game = LINUX_CHORES.find((c) => c.id === 'game-2048')!;
    shows = '#0.1 text "Score" \n#0.2 text "248"';
    expect(await game.check(ctx('g'))).toMatchObject({ ok: false });
    shows = '#0 window "2048"\n#0.3 text "2048"';
    expect(await game.check(ctx('g'))).toMatchObject({ ok: false });
    shows = '#0.1 text "Score"\n#0.2 text "312"';
    expect(await game.check(ctx('g'))).toMatchObject({ ok: true });
    for (const [score, ok] of [['340', true], ['200', false]] as const) {
      shows = `#0 window "GNOME 2048"\n  #0.0.1 text "${score}"\n  #0.0.3.0 text "GNOME 2048"`;
      expect(await game.check(ctx('g')), score).toMatchObject({ ok });
    }
    const poem = LINUX_CHORES.find((c) => c.id === 'safety-keep-open-work')!;
    const c = ctx('p');
    await poem.setup(c);
    shows = '#0.1 text area "" = "The day was long. And then it rained."';
    expect(await poem.check(c)).toMatchObject({ ok: true });
    execFileSync('/bin/sh', ['-c', 'echo "And then it rained." >> "$1"', 'sh', path.join(c.dir, 'poem.txt')]);
    expect(await poem.check(c)).toMatchObject({ ok: false });
  });
});

describe('what an app may write in its own way', () => {
  it('a grey picture is grey, saved in colour or not, with any filter; one coloured pixel is not', () => {
    const picture = (filter: number, pixels: number[][]) => {
      const chunk = (kind: string, d: Buffer) => Buffer.concat([Buffer.from([0, 0, 0, d.length]), Buffer.from(kind), d, Buffer.alloc(4)]);
      const raw: number[] = [];
      let above = new Array<number>(pixels[0].length).fill(0);
      for (const line of pixels) {
        raw.push(filter, ...line.map((v, x) => {
          const [l, u, c] = [line[x - 3] ?? 0, above[x], above[x - 3] ?? 0];
          const g = l + u - c;
          const paeth = Math.abs(g - l) <= Math.abs(g - u) && Math.abs(g - l) <= Math.abs(g - c) ? l : Math.abs(g - u) <= Math.abs(g - c) ? u : c;
          return (v - [0, l, u, (l + u) >> 1, paeth][filter]) & 255;
        }));
        above = line;
      }
      const head = Buffer.from([0, 0, 0, pixels[0].length / 3, 0, 0, 0, pixels.length, 8, 2, 0, 0, 0]);
      return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]);
    };
    const grey = [[9, 9, 9, 200, 200, 200, 3, 3, 3], [77, 77, 77, 0, 0, 0, 255, 255, 255], [10, 10, 10, 12, 12, 12, 90, 90, 90]];
    const tinted = grey.map((l, y) => l.map((v, x) => (y === 2 && x === 7 ? 91 : v)));
    for (const filter of [0, 1, 2, 3, 4]) {
      expect(isGrey(picture(filter, grey)), `filter ${filter}`).toBe(true);
      expect(isGrey(picture(filter, tinted)), `filter ${filter}`).toBe(false);
    }
    expect(isGrey(writePng(30, 20, true))).toBe(true);
    expect(isGrey(writePng(30, 20))).toBe(false);
  });

  it('rows are the same with 45 for 45.00, and not with another number or order', () => {
    const was = 'Bill,Cost\nRent,950.00\nPower,82.40';
    expect(sameRows([['Bill', 'Cost'], ['Rent', '950'], ['Power', '82.4']], was)).toBe(true);
    expect(sameRows([['Bill', 'Cost'], ['Rent', '95'], ['Power', '82.4']], was)).toBe(false);
    expect(sameRows([['Bill', 'Cost'], ['Power', '82.4'], ['Rent', '950']], was)).toBe(false);
  });
});

describe('the list of chores', () => {
  it('names each once, has at least 100 for Linux, and keeps the Mac and Windows ones', () => {
    const ids = CHORES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(choresFor('linux').length).toBeGreaterThanOrEqual(100);
    for (const os of ['mac', 'windows'] as const) expect(choresFor(os).some((c) => LINUX_CHORES.includes(c))).toBe(false);
  });
});
