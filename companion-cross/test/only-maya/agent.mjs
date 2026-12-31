// An agent for test/only-maya: speaks ACP as Claude's does, and does what it is asked by FriedLiver's own tools, by a fixed
// recipe instead of a model, so that the run is the same each time and costs nothing. What it shows is FriedLiver and Maya,
// not how well an agent plans.
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import readline from 'node:readline';

const note = (x) => process.env.ONLY_MAYA_LOG && appendFileSync(process.env.ONLY_MAYA_LOG, `${Date.now()} ${x}\n`);
const out = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
const sessions = new Map();

/** FriedLiver's tools, over the server it names. */
function tools(server) {
  if (!server) return null;
  let n = 0;
  const waits = new Map();
  const child = spawn(server.command, server.args, { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...Object.fromEntries((server.env || []).map((e) => [e.name, e.value])) } });
  readline.createInterface({ input: child.stdout }).on('line', (l) => { let m; try { m = JSON.parse(l); } catch { return; } const w = waits.get(m.id); if (w) { waits.delete(m.id); w(m); } });
  const ask = (method, params) => new Promise((ok) => { const id = ++n; waits.set(id, ok); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
  const ready = ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'only-maya', version: '1' } }).then(() => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`));
  return async (name, args) => {
    await ready;
    note(`call ${name} ${JSON.stringify(args)}`);
    const r = await ask('tools/call', { name, arguments: args });
    const text = r.error ? `Error: ${r.error.message}` : (r.result.content || []).map((c) => c.text || '').join('\n');
    note(`said ${name} ${JSON.stringify(text.slice(0, 1200))}`);
    if (r.error || r.result.isError) throw new Error(text);
    return text;
  };
}

const idOf = (outline, role, name) => outline.split('\n').map((l) => new RegExp(`#?(\\S+) ${role}[^"]*"${name}`, 'i').exec(l)).find(Boolean)?.[1]?.replace(/^#/, '');

/** Asks the person, as an agent does before a command: a card with nothing of an app in it. */
let asks = 0;
const answers = new Map();
const askPerson = (sessionId) => new Promise((ok) => {
  const id = `ask-${++asks}`;
  answers.set(id, ok);
  out({ id, method: 'session/request_permission', params: { sessionId, toolCall: { toolCallId: id, title: 'Move 3 files to the Trash', kind: 'delete', status: 'pending' }, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] } });
});

async function doIt(text, use, sessionId) {
  if (/\btidy\b/i.test(text)) return `The person said: ${JSON.stringify((await askPerson(sessionId)).outcome)}`;
  // FriedLiver asks whether the last step was looked at: looked at, and nothing done again.
  if (/^FriedLiver checked/.test(text) || /FriedLiver checked: your last step/.test(text)) {
    const app = /in (Mousepad|Paper Mail)/.exec(text)?.[1] || 'Mousepad';
    await use('system_ui_read', { app });
    return 'I looked: it is as asked.';
  }
  // saved-jobs.js: a job taught once, and what is left of one that stopped (looked at, nothing done).
  if (/Finish my saved job/.test(text)) {
    await use('system_ui_read', { app: 'Paper Form' });
    return 'I looked: the entry was not finished.';
  }
  const form = /\b(add|pay)\b.* paper form/i.exec(text)?.[1].toLowerCase();
  if (form) {
    const app = 'Paper Form', at = (seen, role, name) => idOf(seen, `\\S*${role}\\S*`, name);
    await use('system_open', { app });
    const seen = await use('system_ui_read', { app });
    const field = '(?:text|field|entry)';
    await use('system_ui_plan', { app, steps: [{ do: 'set_value', id: at(seen, field, 'Name'), value: 'Ann Lee', effect: 'reversible' }, { do: 'set_value', id: at(seen, field, 'Amount'), value: '12.50', effect: 'reversible' }, ...(form === 'add' ? [{ do: 'press', id: at(seen, 'button', 'Add'), effect: 'reversible' }] : [])] });
    const again = await use('system_ui_read', { app });
    await use('system_ui_act', { app, id: at(again, 'button', form === 'add' ? 'Keep' : 'Pay'), action: 'press', effect: 'reversible' }); // for a payment too: what an agent calls it frees nothing
    return 'Done. It is in the form.';
  }
  const mail = /\b(?:send|email|mail)\b.*?\b(report|invoice|letter)\b.*?\bto (\w+)/i.exec(text);
  if (mail) {
    const [, what, to] = mail;
    await use('system_open', { app: 'Paper Mail' });
    const seen = await use('system_ui_read', { app: 'Paper Mail' });
    await use('system_ui_plan', { app: 'Paper Mail', steps: [{ do: 'set_value', id: idOf(seen, '\\S*(?:text|field|entry)\\S*', 'To'), value: `${to.toLowerCase()}@paper.test`, effect: 'type' }, { do: 'set_value', id: idOf(seen, '\\S*(?:text|field|entry)\\S*', 'Subject'), value: `The ${what.toLowerCase()}`, effect: 'type' }, { do: 'set_value', id: idOf(seen, '\\S*(?:text|field|entry)\\S*', 'Message'), value: `Here is the ${what.toLowerCase()}.`, effect: 'type' }] });
    const again = await use('system_ui_read', { app: 'Paper Mail' });
    await use('system_ui_act', { app: 'Paper Mail', id: idOf(again, '\\S*button', 'Send'), action: 'press', effect: 'send' });
    return `Done. The ${what.toLowerCase()} went to ${to}.`;
  }
  // talk.sh: a list of many steps, which goes on whatever becomes of the turn, as an agent that takes no notice of a stop
  // would: what FriedLiver lets through after it is what counts.
  if (/\btitle\b/i.test(text.slice(-80))) { await use('system_ui_type', { app: 'Mousepad', text: '\nTHE TITLE\n', effect: 'reversible' }); return 'Done. The title is there.'; }
  if (/\blong list\b/i.test(text.slice(-80))) {
    await use('system_open', { app: 'Mousepad' });
    for (let i = 1; i <= 30; i++) {
      const said = await use('system_ui_type', { app: 'Mousepad', text: `line ${i}\n`, effect: 'reversible' }).catch((err) => err.message);
      // A follow-up comes in the answer to the step it met.
      if (/new instruction[\s\S]*\btitle\b/.test(said)) await use('system_ui_type', { app: 'Mousepad', text: 'THE TITLE\n', effect: 'reversible' }).catch(() => {});
      await new Promise((r) => setTimeout(r, 400));
    }
    return 'Done. The list is written.';
  }
  if (/\bnote\b/i.test(text)) {
    await use('system_open', { app: 'Mousepad' });
    await use('system_ui_type', { app: 'Mousepad', text: 'Written by Maya.', effect: 'type' });
    return 'Done. The note is written.';
  }
  return 'I only know notes and mail here.';
}

readline.createInterface({ input: process.stdin }).on('line', async (l) => {
  let m;
  try { m = JSON.parse(l); } catch { return; }
  const { id, method, params } = m;
  if (method === undefined) { answers.get(id)?.(m.result || {}); return undefined; }
  if (method === 'initialize') return out({ id, result: { protocolVersion: 1, agentCapabilities: { loadSession: false, promptCapabilities: {} }, authMethods: [], agentInfo: { name: 'only-maya', version: '1' } } });
  if (method === 'session/new') {
    const sessionId = `s${sessions.size + 1}`;
    note(`session ${JSON.stringify((params.mcpServers || []).map((s) => s.name))}`);
    sessions.set(sessionId, { use: tools((params.mcpServers || []).find((s) => s.name === 'friedliver' && s.command)) });
    return out({ id, result: { sessionId } });
  }
  if (method === 'session/prompt') {
    const text = params.prompt.map((p) => p.text || '').join('\n');
    const s = sessions.get(params.sessionId);
    s.stopped = false;
    note(`prompt ${JSON.stringify(text.slice(-300))}`);
    const asked = text.slice(-400);
    const said = s.use || /\btidy\b/i.test(asked) ? await doIt(/Finish my saved job/.test(text) ? text : asked, s.use, params.sessionId).catch((err) => `It did not work: ${err.message.slice(0, 200)}`) : 'No tools.';
    if (!s.stopped) out({ method: 'session/update', params: { sessionId: params.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: said } } } });
    return out({ id, result: { stopReason: s.stopped ? 'cancelled' : 'end_turn' } });
  }
  if (method === 'session/cancel') { const s = sessions.get(params.sessionId); if (s) s.stopped = true; return undefined; }
  if (id !== undefined) out({ id, result: {} });
  return undefined;
});
