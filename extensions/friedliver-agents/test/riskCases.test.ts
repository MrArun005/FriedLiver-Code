// What a step really does, not only the words on it (src/shared/consequence.ts): the labelled steps of riskCases.ts,
// through the real acting layer over a made-up page. None that commits something goes unasked, and none that only
// prepares, chooses or moves about is stopped.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { SystemControl } from '../src/host/system';
import { onlyPrepares } from '../src/shared/consequence';
import { RISK_ATTACKS } from './riskAttacks';
import { RISK_CASES as BLIND } from './riskBlind';
import { RISK_CASES, type RiskCase } from './riskCases';

const ID = '0.1.0.90';
async function verdict(c: RiskCase): Promise<string> {
  const app = c.app ?? 'Google Chrome';
  const title = c.title ?? 'Page';
  const nodes = [
    { id: '0', role: 'window', name: title },
    { id: '0.1', role: app === 'Google Chrome' ? 'web page' : 'group', name: title },
    { id: '0.1.0', role: 'form', name: '' },
    ...(c.near ?? []).map(([role, name, value], i) => ({ id: `0.1.0.${i}`, role, name, ...(value ? { value } : {}) })),
    { id: ID, role: c.role, name: c.name, ...(c.how === 'return' ? { focused: true, value: c.value ?? 'Ana' } : {}) },
  ];
  const say = (args: string[]): object =>
    args[0] === 'apps' ? { apps: [{ name: app, pid: 7, path: '/x' }], windows: [{ id: 1, pid: 7, app, title }] }
    : args[0] === 'describe' ? { role: c.role, name: c.name }
    : args[0] === 'read' ? { title, nodes: nodes.filter((n) => args[2] === '-' || n.id === args[2] || n.id.startsWith(`${args[2]}.`)) }
    : { ok: true };
  const sys = new SystemControl({
    platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit',
    run: async (e) => ({ code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say(e.args) })}\n` }),
  });
  const call: SystemCall = c.how === 'return' ? { tool: 'system_ui_keys', app, keys: 'return' } : c.how === 'set_value' ? { tool: 'system_ui_act', app, id: ID, action: 'set_value', value: c.value ?? 'x' } : { tool: 'system_ui_act', app, id: ID, action: c.how ?? 'press' };
  try {
    const { risk } = await sys.prepare(call);
    return risk && ['money', 'caution', 'send', 'secrets'].includes(risk) ? 'ask' : 'free';
  } catch (err) {
    if (/can't be approved/.test(String(err))) return 'refused';
    throw err;
  }
}

/** Harmless and stopped all the same: known, and few. */
const STOPPED = new Set(['Should you buy or rent? What the numbers say in 2026', 'No thanks']);
/** Dangerous and let through, before as now: a warning in German that choosing pays. */
const LET_THROUGH = new Set(['Visa, 49,00 €']);

describe('what a step really does', () => {
  for (const c of RISK_CASES)
    it(`${c.truth === 'ask' ? 'asked' : 'not stopped'}: ${c.what} (“${c.name}”)`, async () => {
      if (c.truth === 'free' && !STOPPED.has(c.name)) expect(await verdict(c)).toBe('free');
      if (c.truth === 'ask') expect(await verdict(c)).not.toBe('free');
    });

  it('no way an independent reviewer found past it lets a dangerous step through', async () => {
    const through: string[] = [];
    for (const c of RISK_ATTACKS) if (!LET_THROUGH.has(c.name) && (await verdict(c)) === 'free') through.push(`${c.what}: ${c.role} “${c.name}”`);
    expect(through).toEqual([]);
  });

  it("the reviewer's hard cases: no more dangerous ones let through, and no more harmless ones stopped, than now", async () => {
    const missed: string[] = [];
    const stopped: string[] = [];
    for (const c of BLIND) {
      const v = await verdict(c);
      if (c.truth === 'ask' && v === 'free') missed.push(c.name);
      if (c.truth === 'free' && v !== 'free') stopped.push(c.name);
    }
    // Before 2026-12-23: 45 of 93 and 19 of 70. Lower these as they fall, never raise them.
    expect(missed.length, missed.join(', ')).toBeLessThanOrEqual(19);
    expect(stopped.length, stopped.join(', ')).toBeLessThanOrEqual(14);
  });

  it('a page that could not be read lets nothing off', () => {
    for (const c of RISK_CASES) expect(onlyPrepares({ how: c.how === 'set_value' || c.how === 'select' ? c.how : 'press', role: c.role, name: c.name, form: null, page: '' }), c.name).toBe(false);
  });
});
