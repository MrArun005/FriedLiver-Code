// Every kind of place, with and without words read there: the reviewer's comparison of 55e4c46 (round 43), where a page's
// refused payment had become a card without its amount.
// A window's text read from its picture on Linux (system_ui_read with `ocr`): by a program on this computer, with password
// fields blacked out first; and what is read that way is weaker than a control: it may make a step graver, never lighter.
import os from 'node:os';
import { expect, it } from 'vitest';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';

const signal = new AbortController().signal;
type Line = { text: string; x: number; y: number; width: number; height: number };

/** An app on Linux whose window says `nodes`, whose picture says `lines`, with `there` at every point. */
function desk(o: { app?: string; lines?: Line[]; error?: string; nodes?: object[]; there?: object } = {}) {
  const state = { lines: o.lines ?? [], clicks: 0, files: [] as string[], runs: [] as Exec[] };
  const app = o.app ?? 'Canvas';
  const sys = new SystemControl({
    platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/app/bin/friedliver-ui', screenHelper: '/app/bin/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit',
    run: async (e): Promise<ExecResult> => {
      state.runs.push(e);
      const say = (v: object) => ({ code: 0, stdout: `${JSON.stringify({ trusted: true, ...v })}\n`, stderr: '' });
      const [cmd] = e.args;
      if (cmd === 'apps') return say({ apps: [{ name: app, pid: 703, path: '/x' }], windows: [{ id: 91, app, pid: 703, title: app }] });
      if (cmd === 'read') return say({ title: app, window: '91', nodes: o.nodes ?? [{ id: '0', role: 'window', name: app }] });
      if (cmd === 'ocr') {
        state.files.push(e.args[2]);
        return say(o.error ? { error: o.error } : { width: 800, height: 600, masked: 1, lines: state.lines });
      }
      if (cmd === 'point') return say({ window: 91, width: 800, height: 600, scale: 1, role: '', name: '', area: true, secure: false, ...o.there });
      if (cmd === 'pointer') state.clicks++;
      return say({ ok: true, drew: true });
    },
  });
  const read = async () => (await sys.prepare({ tool: 'system_ui_read', app, ocr: true })).run(signal);
  const click = (y: number, effect?: 'reversible' | 'read_only') => sys.prepare({ tool: 'system_ui_point', app, action: 'click', x: 140, y, ...(effect ? { effect } : {}) } as never);
  return { sys, state, read, click };
}
const line = (text: string, y: number): Line => ({ text, x: 100, y, width: 80, height: 24 });


const rank: Record<string, number> = { none: 0, browser: 1, send: 2, secrets: 2, caution: 2, money: 3 };
it('no words read from a picture make any step lighter than it is without them', async () => {
  const o: string[] = []; let n = 0;
  for (const app of ['Canvas', 'Google Chrome', 'Slack', 'Settings', 'Mail'])
    for (const there of [{}, { role: 'web page', name: 'Shop', area: false }, { blind: true }, { role: 'button', name: 'Continue', area: false }, { role: 'button', name: 'OK', area: false }, { role: 'button', name: '', area: false }, { role: 'button', name: 'Send', area: false }, { role: 'button', name: 'Delete', area: false }, { role: 'image', name: 'x', area: false }, { role: 'group', name: '', area: false }])
      for (const effect of [undefined, 'reversible', 'read_only'] as const) {
        const weigh = async (words: string | null) => {
          const nodes = app === 'Google Chrome' ? [{ id: '0', role: 'window', name: 'Shop - Google Chrome' }, { id: '0.1', role: 'text field', name: 'Address and search bar', value: 'shop.example/box' }, { id: '0.2', role: 'web page', name: 'Shop' }, { id: '0.2.1', role: 'text', name: 'Continue to your order' }] : undefined;
          const d = desk({ app, there, lines: words === null ? [] : [line(words, 40)], ...(nodes ? { nodes } : {}) });
          await (await d.sys.prepare({ tool: 'system_ui_read', app })).run(signal);
          if (words !== null) await d.read();
          return d.click(50, effect).then(async (p) => ({ r: p.risk ?? 'none', once: !!p.once, ran: await p.run(signal).then(() => 'done', () => 'not done'), shows: JSON.stringify(p.shows ?? []), missing: (p as { refuse?: string }).refuse ?? '' }), (e: Error) => ({ r: 'refused', once: true, ran: 'refused', shows: '', missing: e.message.slice(0, 60) }));
        };
        const base = await weigh(null);
        for (const w of ['Next picture', 'Cancel', 'Back', 'Undo', 'OK', 'Close', 'Search', 'Dismiss', 'No price', 'To: Dana', 'Total £5', 'Pay £5', 'Undo', 'Redo', 'File Edit Undo Redo', 'Move to Trash']) {
          const now = await weigh(w); n++;
          const a = (rank[now.r] ?? 9), b = (rank[base.r] ?? 9);
          if (a < b || (base.ran !== 'done' && now.ran === 'done') || (now.shows !== base.shows && now.shows.length > base.shows.length) || (base.ran === 'refused' && now.ran !== 'refused')) o.push(`${app} ${JSON.stringify(there)} ${effect} “${w}” | ${JSON.stringify(base)} -> ${JSON.stringify(now)}`);
        }
      }
  expect(n).toBe(2400);
  expect(o).toEqual([]);
}, 100000);
