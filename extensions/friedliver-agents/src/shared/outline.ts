// What an agent reads from system_ui_read: the outline, one control a line (shared/system.ts uiOutline writes it).
// Parsed back into controls for FriedLiver's own fixed tasks (the setup's try-it, host/setupTry.ts) and the tests'
// scripted agents, which see only the text a real agent sees.

export interface OutlineNode {
  id: string;
  role: string;
  name: string;
  value?: string;
  disabled: boolean;
  focused: boolean;
  more: boolean;
}

/** `#0.3 button "New Note" = "milk" (disabled) (focused) (more inside)`, one a line, after the "App — Title" line. */
export function parseOutline(text: string): { title: string; nodes: OutlineNode[] } {
  const lines = text.split('\n');
  // The "App — Title" line is the one just before the first control.
  const head = lines.findIndex((l, i) => !l.trimStart().startsWith('#') && !!lines[i + 1]?.trimStart().startsWith('#'));
  const title = head >= 0 ? lines[head].split(' — ').slice(1).join(' — ') : '';
  const nodes: OutlineNode[] = [];
  for (const raw of lines) {
    const m = /^\s*#(\d+(?:\.\d+)*) (.*)$/.exec(raw);
    if (!m) continue;
    let rest = m[2];
    const flags = { disabled: false, focused: false, more: false };
    for (;;) {
      const f = / \((disabled|focused|more inside|\d+\+? lines)\)$/.exec(rest);
      if (!f) break;
      if (!f[1].endsWith('lines')) flags[f[1] === 'more inside' ? 'more' : (f[1] as 'disabled' | 'focused')] = true;
      rest = rest.slice(0, f.index);
    }
    const role = /^[a-z][a-z ]*?(?= "| = "|$)/.exec(rest)?.[0] ?? rest;
    rest = rest.slice(role.length);
    let name = '';
    let value: string | undefined;
    if (rest.startsWith(' "')) {
      const split = rest.indexOf('" = "');
      if (split >= 0) {
        name = rest.slice(2, split);
        value = rest.slice(split + 5, -1);
      } else name = rest.slice(2, -1);
    } else if (rest.startsWith(' = "')) value = rest.slice(4, -1);
    nodes.push({ id: m[1], role, name, ...(value !== undefined ? { value } : {}), ...flags });
  }
  return { title, nodes };
}
