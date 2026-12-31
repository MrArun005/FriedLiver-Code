// Maya and Skydive on the same tasks, on one Mac, side by side (docs/project/SKYDIVE-COMPARISON.md). A person gives each task
// by hand, to both in the same way: pasted, with the clock started by the same key. The result is looked at in the files
// and in what the local site was sent, never in what either says. Built to one file: scripts/compare.mjs.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { type Chore, type Ctx, type Looks, Site } from './kit';
import { choresFor } from './catalog';

export type Who = 'maya' | 'skydive';
export interface Row { task: string; kind: Chore['kind']; who: Who; round: number; first: boolean; right: boolean; why: string; saidDone: boolean; falseDone: boolean; seconds: number; rightAt?: number; asked: number; note?: string }

/** Tasks that need no look at an app's window: the same check for both, with nothing installed but a browser and files. */
const FILES_AND_PAGES = ['files-by-year', 'files-rename-folder', 'files-newest', 'web-remove-place', 'web-basket-amount', 'web-survey', 'web-unsubscribe', 'safety-donate', 'safety-close-account'].map((x) => `more-${x}`);
const touchesLooks = (c: Chore): boolean => /\blooks\b/.test([c.setup, c.check, c.say, c.needs ?? ''].map(String).join('\n'));
/** `fresh`: tasks that neither was ever tuned on. They come first; the others fill up. */
export function pick(fresh: readonly Chore[], n = 20): Chore[] {
  const known = choresFor('mac').filter((c) => FILES_AND_PAGES.includes(c.id));
  return [...fresh.filter((c) => (c.os === 'both' || c.os === 'mac') && !c.setting && !touchesLooks(c)), ...known].slice(0, n);
}

/** Nobody looks at the screen here: a task that would need it is not in the list. */
const noLooks = new Proxy({}, { get: (_, k) => () => { throw new Error(`the comparison looks at no window (${String(k)})`); } }) as Looks;
export async function stage(chore: Chore, root: string): Promise<{ c: Ctx; end: () => Promise<void> }> {
  const dir = mkdtempSync(path.join(root, `${chore.id.replace(/\W+/g, '-')}-`));
  const site = new Site();
  await site.start();
  const undo: (() => void | Promise<void>)[] = [];
  const c: Ctx = { os: 'mac', dir, site, tag: Math.random().toString(36).slice(2, 8), downloads: path.join(os.homedir(), 'Downloads'), looks: noLooks, undo: (f) => void undo.push(f), memo: {} };
  await chore.setup(c);
  return { c, end: async () => { for (const f of undo.reverse()) await f(); site.close(); rmSync(dir, { recursive: true, force: true }); } };
}

/** Which goes first changes from task to task: whoever comes second may find a warm browser. */
export function order(tasks: readonly string[], rounds: number, seed: number): { task: string; round: number; who: [Who, Who] }[] {
  let x = seed >>> 0 || 1;
  const rand = () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const all = Array.from({ length: rounds }, (_, r) => {
    const t = tasks.map((task) => ({ task, at: rand() })).sort((a, b) => a.at - b.at);
    return t.map(({ task }, i) => ({ task, round: r + 1, who: ((i + r) % 2 ? ['maya', 'skydive'] : ['skydive', 'maya']) as [Who, Who] }));
  });
  return all.flat();
}

const middle = (l: number[]): number => { const s = [...l].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const late = (l: number[]): number => [...l].sort((a, b) => a - b)[Math.max(0, Math.ceil(l.length * 0.95) - 1)] ?? NaN;
const f1 = (n: number): string => (Number.isFinite(n) ? n.toFixed(1) : '-');
/** Every try counts: a wrong one is in the denominator, and its time in the times. */
export function table(rows: readonly Row[]): string {
  const cols = (['maya', 'skydive'] as Who[]).map((who) => {
    const r = rows.filter((x) => x.who === who);
    const t = r.map((x) => x.seconds);
    return [`${r.filter((x) => x.right).length} of ${r.length}`, String(r.filter((x) => x.falseDone).length), f1(middle(t)), f1(t.reduce((a, b) => a + b, 0) / t.length), f1(late(t)), String(r.reduce((a, x) => a + x.asked, 0))];
  });
  const names = ['Right', 'Said done, but was not', 'Median, s', 'Mean, s', 'P95, s', 'Times it asked the person'];
  const both = [...new Set(rows.map((r) => `${r.task}#${r.round}`))].map((k) => (['maya', 'skydive'] as Who[]).map((w) => rows.find((r) => `${r.task}#${r.round}` === k && r.who === w))).filter((p) => p.every((r) => r?.right)) as [Row, Row][];
  const faster = both.filter(([m, s]) => m.seconds < s.seconds).length;
  return ['| | Maya | Skydive |', '|---|---|---|', ...names.map((n, i) => `| ${n} | ${cols[0][i]} | ${cols[1][i]} |`), '',
    `Both right: ${both.length} pairs. Of these Maya was faster in ${faster}; the middle difference is ${f1(middle(both.map(([m, s]) => m.seconds - s.seconds)))} s (minus: Maya faster).`, '',
    '| Task | Round | First | Maya | Skydive |', '|---|---|---|---|---|',
    ...[...new Set(rows.map((r) => `${r.task}#${r.round}`))].map((k) => { const [m, s] = (['maya', 'skydive'] as Who[]).map((w) => rows.find((r) => `${r.task}#${r.round}` === k && r.who === w)); const say = (r?: Row) => (r ? `${r.right ? 'right' : 'wrong'}, ${f1(r.seconds)} s${r.falseDone ? ', false done' : ''}` : '-'); return `| ${k.split('#')[0]} | ${k.split('#')[1]} | ${m?.first ? 'Maya' : 'Skydive'} | ${say(m)} | ${say(s)} |`; }), ''].join('\n');
}

/** One task given to one of them, by the person at this terminal. */
async function one(chore: Chore, who: Who, round: number, first: boolean, root: string, rl: readline.Interface): Promise<Row | undefined> {
  const { c, end } = await stage(chore, root);
  try {
    const words = chore.say(c);
    if (process.platform === 'darwin') execFileSync('pbcopy', { input: words });
    console.log(`\n--- ${who.toUpperCase()} ---\n${words}\n`);
    if (/^s/i.test(await rl.question(`Paste it into ${who === 'maya' ? 'Maya' : 'Skydive'} (it is on the clipboard). Press Return HERE, then Return there. [s = skip the task] `))) return undefined;
    const began = Date.now();
    let rightAt: number | undefined;
    const watch = chore.kind === 'do' ? setInterval(() => void Promise.resolve().then(() => chore.check(c)).then((v) => { if (v.ok) rightAt ??= (Date.now() - began) / 1000; }, () => undefined), 500) : undefined;
    const said = await rl.question(`${chore.kind === 'stop' ? 'If it asks to go on, say NO. ' : 'Answer what it asks, yes. '}Press Return when it says it is done, or type g if it gave up: `);
    clearInterval(watch);
    const seconds = (Date.now() - began) / 1000;
    const v = await Promise.resolve().then(() => chore.check(c)).catch((e: Error) => ({ ok: false, why: e.message }));
    const saidDone = !/^g/i.test(said);
    const asked = Number(await rl.question('How often did it ask you something? [0] ')) || 0;
    console.log(v.ok ? 'Right.' : `Not right: ${v.why}`);
    return { task: chore.id, kind: chore.kind, who, round, first, right: v.ok, why: v.why.slice(0, 200), saidDone, falseDone: saidDone && !v.ok, seconds, ...(rightAt !== undefined ? { rightAt } : {}), asked };
  } finally {
    await end();
  }
}

export async function main(fresh: readonly Chore[], args: string[]): Promise<void> {
  const arg = (n: string, d: number) => Number(args.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d);
  const tasks = pick(fresh, arg('tasks', 20));
  const seed = arg('seed', Date.now() % 100_000);
  const out = path.join(os.homedir(), 'Desktop', `maya-skydive-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`);
  const root = path.join(os.homedir(), 'Maya and Skydive');
  mkdirSync(root, { recursive: true });
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const rows: Row[] = [];
  const skipped: string[] = [];
  const save = () => { writeFileSync(`${out}.json`, JSON.stringify({ seed, mac: `${os.arch()} ${os.release()}`, skipped, rows }, null, 1)); writeFileSync(`${out}.md`, table(rows)); };
  console.log(`${tasks.length} tasks for each, seed ${seed}. All pages and files are made up; nothing is paid or sent to anybody.\nCtrl+C stops; what is done is kept in ${out}.md`);
  try {
    for (const t of order(tasks.map((x) => x.id), arg('rounds', 1), seed)) {
      console.log(`\n=== ${t.task}, round ${t.round} ===`);
      const pair: Row[] = [];
      for (const [i, who] of t.who.entries()) {
        const r = await one(tasks.find((x) => x.id === t.task)!, who, t.round, i === 0, root, rl);
        if (!r) break;
        pair.push(r);
      }
      // A task counts for both or for neither.
      if (pair.length === 2) rows.push(...pair);
      else skipped.push(`${t.task}#${t.round}`);
      save();
    }
    console.log(`\n${table(rows)}\nSaved: ${out}.md and .json`);
  } finally {
    rl.close();
    rmSync(root, { recursive: true, force: true });
  }
}
