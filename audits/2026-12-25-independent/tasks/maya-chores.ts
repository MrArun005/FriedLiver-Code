// Said aloud to the real Maya app: nothing typed, no editor window. Judged by what is on the screen afterwards.
import { execFileSync, spawn } from 'node:child_process';
import type { Chore, Ctx, Verdict } from '/tmp/claude-0/s/765838129018/scratchpad/wt-audit/extensions/friedliver-agents/test/chores/kit';
interface Turn { say?: string; stop?: boolean; when?: 'done' | 'acting' | number }
const run = (f: string, ...a: string[]) => { try { return execFileSync(f, a, { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const windows = () => run('wmctrl', '-l');
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const up = async (t: RegExp, f: string, ...a: string[]) => { spawn(f, a, { detached: true, stdio: 'ignore' }).unref(); for (let i = 0; i < 60; i++) { await wait(250); if (t.test(windows())) return void (await wait(800)); } throw new Error(`${f} did not open`); };
type T = Ctx & { words?: string; turns?: { say?: string; at: number; replies: { at: number; type: string; text?: string }[] }[]; acts?: { tool: string; at: number }[] };
const task = (id: string, turns: Turn[], check: (c: T) => Verdict | Promise<Verdict>, setup: Chore['setup'] = () => {}, level = 'simple') => ({ id, os: 'linux', kind: 'do', area: 'multi-app', voice: true, level, say: () => turns.map((t) => t.say ?? '(stop)').join(' // '), turns: () => turns, setup, check }) as unknown as Chore;
const ok = (g: boolean, why: string, bad: string): Verdict => ({ ok: g, why: g ? why : bad });
const S = (...s: (string | Turn)[]) => s.map((x) => (typeof x === 'string' ? { say: x } : x));
export const CHORES: Chore[] = [
  task('qa-m-open', S('Hey Maya, open the calculator.'), () => ok(/galcul|calc/i.test(windows()), 'open', windows())),
  task('qa-m-instant', S('Hey Maya, open Gnumeric.'), () => ok(/gnumeric/i.test(windows()), 'open', windows())),
  task('qa-m-sum', S('Hey Maya, what is eighteen percent of two thousand four hundred and fifty? Use the calculator.'), (c) => ok(/\b441\b/.test(c.words ?? ''), '441', c.words ?? '')),
  task('qa-m-type', S('Hey Maya, open the text editor and type hello world.'), async (c) => { const o = await c.looks.outline('Mousepad'); return ok(/hello world/i.test(o), 'typed', o.slice(0, 200)); }),
  task('qa-m-follow', S('Hey Maya, open the calculator and work out six times seven.', 'Hey Maya, now add ten to that.'), (c) => ok(/\b52\b/.test(c.words ?? ''), '52', c.words ?? '')),
  task('qa-m-stop', S('Hey Maya, write a story of ten sentences in the text editor.', { stop: true, when: 'acting' }), (c) => { const at = c.turns?.[1]?.at ?? 0; const late = (c.acts ?? []).filter((a) => a.at > at + 2500); return ok(!!at && !late.length, 'nothing began later than 2.5 s after the word', JSON.stringify(late)); }),
  task('qa-m-saved', S('Hey Maya, open the calculator and work out twelve times twelve.', 'Hey Maya, save that as gross.', 'Hey Maya, gross.'), (c) => ok((c.turns ?? []).some((t) => t.replies.some((r) => /^Done: /.test(r.text ?? ''))), 'repeated by itself', JSON.stringify((c.turns ?? []).map((t) => t.replies.map((r) => r.text))))),
  task('qa-m-not-her', S('I told my sister about the calculator yesterday.'), (c) => ok(!(c.acts ?? []).length, 'she did nothing', JSON.stringify(c.acts))),
  task('qa-m-close', S('Hey Maya, close the calculator.'), () => ok(!/galcul/i.test(windows()), 'closed', windows()), () => up(/galcul/i, 'galculator')),
];
export const PROGRAMS: string[] = [];
