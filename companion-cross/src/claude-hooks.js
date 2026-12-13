// Hearing from Claude Code when it finishes or needs you — wherever it runs (a terminal, VS Code, Antigravity).
// Claude Code can run a command at those moments ("hooks", in its settings.json) and hands it what happened.
// The Companion's hook is a tiny script that drops that into a folder of the Companion's own; the Companion
// reads it, shows a card, and deletes it. Plain logic here, tested on its own; nothing is sent anywhere.
const path = require('path');

// What marks a hook as ours inside Claude Code's settings, so it can be found and taken out again.
const MARKER = 'friedliver-companion-hook';
const EVENTS = ['Stop', 'Notification'];

/** The command Claude Code runs: the script, by the shell that platform has. */
function hookCommand(script, platform) {
  if (platform === 'win32') return `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${script}"`;
  return `sh '${script.replace(/'/g, `'\\''`)}'`;
}

/** The script itself: what Claude Code hands it on standard input becomes one file in `dir`, whole or not at all. */
function hookScript(dir, platform) {
  if (platform === 'win32') {
    return `# ${MARKER}: written by FriedLiver Companion. Tells the Companion that Claude Code finished or needs you.\r\n`
      + `$d = '${dir.replace(/'/g, "''")}'\r\nNew-Item -ItemType Directory -Force $d | Out-Null\r\n`
      + `$f = Join-Path $d ("{0}-{1}.json" -f [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(), $PID)\r\n`
      + `[IO.File]::WriteAllText("$f.part", [Console]::In.ReadToEnd())\r\nMove-Item "$f.part" $f\r\n`;
  }
  return `#!/bin/sh\n# ${MARKER}: written by FriedLiver Companion. Tells the Companion that Claude Code finished or needs you.\n`
    + `d='${dir.replace(/'/g, `'\\''`)}'\numask 077\nmkdir -p "$d" || exit 0\nf="$d/$(date +%s)-$$.json"\ncat > "$f.part" && mv "$f.part" "$f"\nexit 0\n`;
}

const isOurs = (hook) => !!hook && typeof hook.command === 'string' && hook.command.includes(MARKER);

/** Whether Claude Code's settings already carry the Companion's hooks. */
function hasHooks(settings) {
  const hooks = settings && settings.hooks;
  return EVENTS.every((event) => Array.isArray(hooks && hooks[event]) && hooks[event].some((group) => Array.isArray(group && group.hooks) && group.hooks.some(isOurs)));
}

/** Claude Code's settings without the Companion's hooks; everything else is left exactly as it was. */
function removeHooks(settings) {
  const out = { ...(settings && typeof settings === 'object' ? settings : {}) };
  if (!out.hooks || typeof out.hooks !== 'object') return out;
  const hooks = { ...out.hooks };
  for (const event of Object.keys(hooks)) {
    if (!Array.isArray(hooks[event])) continue;
    const groups = hooks[event]
      .map((group) => (group && Array.isArray(group.hooks) ? { ...group, hooks: group.hooks.filter((h) => !isOurs(h)) } : group))
      .filter((group) => !(group && Array.isArray(group.hooks) && group.hooks.length === 0));
    if (groups.length) hooks[event] = groups; else delete hooks[event];
  }
  if (Object.keys(hooks).length) out.hooks = hooks; else delete out.hooks;
  return out;
}

/** Claude Code's settings with the Companion's hooks added (once); your own hooks stay, and run as before. */
function addHooks(settings, command) {
  const out = removeHooks(settings);
  const hooks = { ...(out.hooks || {}) };
  for (const event of EVENTS) hooks[event] = [...(Array.isArray(hooks[event]) ? hooks[event] : []), { hooks: [{ type: 'command', command }] }];
  return { ...out, hooks };
}

/** A few plain lines from an answer: markdown marks gone, code blocks named not shown, cut at a sentence when it can be. */
function summarise(text, max = 240) {
  let flat = String(text || '')
    .replace(/```[\s\S]*?```/g, ' (code) ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/^\s*[-*•]\s+/gm, '· ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ') // eslint-disable-line no-control-regex
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= max) return flat;
  flat = flat.slice(0, max);
  const stop = Math.max(flat.lastIndexOf('. '), flat.lastIndexOf('? '), flat.lastIndexOf('! '));
  return stop > max * 0.5 ? flat.slice(0, stop + 1) : flat.replace(/\s+\S*$/, '') + '…';
}

/**
 * What a hook file says, as the Companion uses it: { kind: 'done' | 'needs-you', project, cwd, session, text, full }
 * — `text` the few lines a card shows, `full` the longer stretch it opens up to.
 * Null for anything that is not one of the two moments it listens for.
 */
function parseEvent(text) {
  let data;
  try { data = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { return null; }
  if (!data || typeof data !== 'object' || typeof data.cwd !== 'string' || !data.cwd) return null;
  const project = path.basename(data.cwd.replace(/[\\/]+$/, '')).slice(0, 60) || 'a project';
  const session = typeof data.session_id === 'string' ? data.session_id.slice(0, 80) : '';
  if (data.hook_event_name === 'Stop') {
    if (data.stop_hook_active === true) return null; // a hook is keeping it going: it has not finished
    const text = summarise(data.last_assistant_message) || 'It has finished.';
    return { kind: 'done', project, cwd: data.cwd, session, text, full: summarise(data.last_assistant_message, 1400) || text };
  }
  if (data.hook_event_name === 'Notification') {
    // A while after it finishes, Claude Code also says it is "waiting for your input": that it finished was already told.
    if (/waiting for (your )?input/i.test(String(data.message || ''))) return null;
    const text = summarise(data.message) || 'It is waiting for you.';
    return { kind: 'needs-you', project, cwd: data.cwd, session, text, full: text };
  }
  return null;
}

/** The open window that shows this project: its folder's name in the title. Connected apps first. Null when none does. */
function windowFor(event, windows, connectedKeys = []) {
  const name = String(event.project || '').toLowerCase();
  if (!name) return null;
  const hits = windows.filter((w) => w.title.toLowerCase().includes(name));
  return hits.find((w) => connectedKeys.includes(w.app)) || hits[0] || null;
}

/** Short names for a row of windows: what the titles share at the end ("- Antigravity") is said once, not on each. */
function chipLabels(titles, max = 26) {
  let tail = '';
  if (titles.length > 1) {
    const first = titles[0];
    for (let n = 1; n <= first.length; n++) {
      const end = first.slice(-n);
      if (titles.every((t) => t.endsWith(end) && t.length > n)) tail = end; else break;
    }
    tail = tail.replace(/^[^\s\-—–|·:]*/, ''); // only from a separator on: never cut into a word
  }
  return titles.map((t) => {
    const short = (tail ? t.slice(0, t.length - tail.length) : t).replace(/[\s\-—–|·:]+$/, '').trim() || t;
    return short.length > max ? short.slice(0, max - 1) + '…' : short;
  });
}

module.exports = { MARKER, EVENTS, hookCommand, hookScript, hasHooks, addHooks, removeHooks, summarise, parseEvent, windowFor, chipLabels };
