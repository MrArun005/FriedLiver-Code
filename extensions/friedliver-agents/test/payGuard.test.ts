import { describe, expect, it } from 'vitest';
import { asksOnFullAuto, fullAutoKind, type FullAutoStep, type Seen } from '../src/shared/fullAuto';
import { aroundRisk, controlRisk, dialogRisk, isVagueControl, returnRisk, questionRisk, worse, type UiRisk } from '../src/shared/appControlMode';
import { decide } from '../src/shared/stepPolicy';
import { CASES, type Case } from './payGuardCases';

function build(c: Case, effect: 'reversible' | 'irreversible'): FullAutoStep {
  const [app, how, ...rest] = c.head.split('|');
  // A title may hold a "|" itself; a question ends with "?".
  const question = rest.length > 1 && rest.at(-1)!.endsWith('?') ? rest.pop()! : '';
  const title = rest.join('|');
  const window: Seen[] = [{ id: '0', role: 'window', name: title }];
  // A page and a form stand between the window and what it holds, as in real reads.
  const root = '0.0.0';
  window.push({ id: '0.0', role: app === 'Google Chrome' ? 'web page' : 'group', name: title }, { id: '0.0.0', role: 'form', name: '' });
  const count: number[] = [0];
  let on: Seen | undefined;
  for (const raw of c.ui.split('\n')) {
    const deep = raw.match(/^ */)![0].length / 2;
    let line = raw.trim();
    const target = line.startsWith('* ');
    if (target) line = line.slice(2);
    const role = line.slice(0, line.indexOf(': '));
    const [name, value] = line.slice(role.length + 2).split(' = ');
    count.length = deep + 1;
    count[deep] = (count[deep] ?? 0) + 1;
    const n: Seen = { id: `${root}.${count.join('.')}`, role, name, ...(value ? { value } : {}) };
    window.push(n);
    if (target) on = n;
  }
  const web = app === 'Google Chrome';
  const base: UiRisk = web ? 'browser' : 'none';
  const page = window.slice(1).map((n) => [n.name, n.value].filter(Boolean).join(' ')).join('\n');
  // As system.ts freshAround reads it: the texts of the nearest container that has any (no field, no page title).
  const near = ((): string => {
    const parts = on!.id!.split('.');
    for (let up = 1; up <= 3 && parts.length - up >= 2; up++) {
      const prefix = parts.slice(0, -up).join('.');
      const said = window.filter((n) => n.id !== on!.id && (n.id === prefix ? n.name && /^(group|form|dialog)$/.test(n.role) : n.id!.startsWith(`${prefix}.`) && /^(text|heading)$/.test(n.role))).map((n) => n.name);
      if (said.length) return said.slice(0, 12).join(' ');
    }
    return '';
  })();
  const key = how === 'return';
  // As system.ts weighs it: the name, the dialog, and for a vague name in a page the words around it.
  let suspected = worse(base, worse(controlRisk(on!.name), dialogRisk(on!.name, question)));
  if (key && !question) {
    const pressed = window.filter((n) => n.role === 'button').map((n) => controlRisk(n.name)).reduce<UiRisk>(worse, 'none');
    suspected = worse(base, worse(returnRisk(app, on!.role, on!.name), web ? pressed : 'none'));
  } else if (web && isVagueControl(on!.name)) suspected = worse(suspected, aroundRisk(near, on!.name));
  if (key) suspected = worse(suspected, questionRisk(question));
  const risk = decide({ effect, app, web, how: key ? 'key' : 'press', role: on!.role, name: on!.name, base, suspected, question, form: window, page, plain: key } as Parameters<typeof decide>[0]).risk;
  return { risk, app, how: key ? 'key' : 'press', role: on!.role, name: on!.name, ...(question ? { question } : {}), ...(key ? { key: 'return', written: on!.value ?? '' } : {}), window, title, web, at: on!.id, ...(effect === 'irreversible' ? { said: true } : {}) };
}
describe('what Full auto asks for in whole windows', () => {
  it.each(CASES.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const asks = asksOnFullAuto(fullAutoKind(build(c, 'reversible'))) !== 'none';
    // A link by such a name opens the page that pays; the press there is weighed anew.
    expect(asks).toBe(c.id === 'link-paynow' ? false : c.pays);
  });
});
