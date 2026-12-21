// Named transforms the scripted agent can run on text it read: each takes (text, vars) and returns
// { value, say? }. Everything comes from the data; nothing about the report is fixed here.

/** A minimal CSV reader: quoted fields, commas and doubled quotes inside quotes. */
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

const countBy = (rows, key) => rows.reduce((m, r) => m.set(r[key], (m.get(r[key]) ?? 0) + 1), new Map());
const sortedKeys = (m) => [...m.keys()].sort();

export const transforms = {
  /** Pick one row from what was read. vars.rowRegex has three groups (the control's id, a name, a number);
   *  vars.rowPick is "min" or "max". Gives the name, plus pickId, pickValue and pickFirst (the name's first word). */
  pickRow(text, vars) {
    const re = new RegExp(vars.rowRegex, 'g');
    const rows = [...text.matchAll(re)].map((m) => ({ id: m[1], name: m[2], value: Number(m[3]) }));
    if (!rows.length) throw new Error('No rows matching rowRegex in what was read.');
    const better = vars.rowPick === 'min' ? (a, b) => b.value < a.value : (a, b) => b.value > a.value;
    const pick = rows.reduce((a, b) => (better(a, b) ? b : a));
    return { value: pick.name, vars: { pickId: pick.id, pickValue: String(pick.value), pickFirst: pick.name.split(/\s+/)[0] } };
  },

  /** Read rows of a table whose buttons are labelled "<verb> <name>, <field> <number>%" and pick the smallest number.
   *  vars.rowButton is the verb (e.g. "Flag") and vars.rowField the field (e.g. "margin"). */
  lowestInRows(text, vars) {
    const verb = vars.rowButton ?? 'Flag';
    const field = vars.rowField ?? 'margin';
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`#(\\S+) button "${esc(verb)} (.+?), ${esc(field)} (-?[\\d.]+)%"`, 'g');
    const rows = [...text.matchAll(re)].map((m) => ({ id: m[1], name: m[2], value: Number(m[3]) }));
    if (!rows.length) throw new Error(`No "${verb} …, ${field} …%" buttons in what was read.`);
    const low = rows.reduce((a, b) => (b.value < a.value ? b : a));
    return { value: low.name, vars: { lowId: low.id, lowValue: String(low.value), rowCount: String(rows.length) } };
  },

  /** An incident log (CSV) into a weekly status report in Markdown. */
  incidentReport(text, vars) {
    const rows = parseCsv(text);
    if (!rows.length) throw new Error('The log has no incident rows.');
    const doneWord = vars.resolvedStatus ?? 'Resolved';
    const resolved = rows.filter((r) => r.status === doneWord);
    const open = rows.filter((r) => r.status !== doneWord);
    const mins = resolved.map((r) => Number(r.minutes_to_resolve)).filter(Number.isFinite);
    const mttr = mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) : null;
    const byPriority = countBy(rows, 'priority');
    const byService = countBy(rows, 'service');
    // The services with the most open incidents, ties named together.
    const openBy = countBy(open, 'service');
    const most = Math.max(0, ...openBy.values());
    const hottest = sortedKeys(openBy).filter((k) => openBy.get(k) === most);
    const dates = rows.map((r) => r.opened.slice(0, 10)).sort();
    const urgent = (vars.urgentPriorities ?? 'P1,P2').split(',');
    const openUrgent = open.filter((r) => urgent.includes(r.priority)).sort((a, b) => a.priority.localeCompare(b.priority));
    const lines = [
      `# ${vars.reportTitle ?? 'Weekly ops status'}: ${dates[0]} to ${dates.at(-1)}`,
      '',
      `Prepared by ${vars.author ?? 'Fox'} from ${vars.source ?? 'the incident log'}.`,
      '',
      '## Summary',
      `- Incidents: ${rows.length} (${resolved.length} resolved, ${open.length} still open)`,
      `- By priority: ${sortedKeys(byPriority).map((k) => `${k} ${byPriority.get(k)}`).join(', ')}`,
      mttr !== null ? `- Mean time to resolve: ${mttr} minutes` : '- Mean time to resolve: none resolved yet',
      most ? `- Most open work: ${hottest.join(' and ')} (${most} open${hottest.length > 1 ? ' each' : ''})` : '- Most open work: nothing is open',
      '',
      `## Needs attention (open ${urgent.join('/')})`,
      ...(openUrgent.length ? openUrgent.map((r) => `- ${r.priority} ${r.id} ${r.service}: ${r.summary} (${r.status}, owner ${r.owner})`) : ['- Nothing urgent is open.']),
      '',
      '## By service',
      ...sortedKeys(byService).map((s) => {
        const of = rows.filter((r) => r.service === s);
        const left = of.filter((r) => r.status !== doneWord).length;
        return `- ${s}: ${of.length} incidents, ${left} open`;
      }),
      '',
    ];
    return {
      value: lines.join('\n'),
      say: `I read ${rows.length} incidents. ${open.length} are still open, ${openUrgent.length} of them ${urgent.join(' or ')}. Mean time to resolve is ${mttr ?? 'n/a'} minutes${most ? `, and ${hottest.join(' and ')} carry the most open work` : ''}.`,
    };
  },
};
