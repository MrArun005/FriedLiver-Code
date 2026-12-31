// Maya at the top: a small bar at the top centre of the main screen, always there while the Companion runs.
// It shows what Maya is doing (waiting for her name, listening, talking, working, a task that needs you or is paused,
// muted) and has three buttons: Listen (talk now, no name needed; again to send), Stop (she stops talking, stops
// listening, and every task voice started stops, as saying "stop" does) and End session (Stop, and she no longer
// listens for her name until you click her). Resting, it is only the voice mark; a type box opens under it on hover
// or keyboard focus, and the bar says what she is doing when there is something to say (island.html). Its see-through
// edges let clicks through to the app below (setIgnoreMouseEvents in main.js; on Linux, setShape).

/**
 * The window: wide enough for the bar and its shadow, tall enough for a two-line request that needs you with the type
 * box and its shadow under it (6 + 164 + 6 + 44 + 28). See-through but for those, it lets clicks through (main.js).
 */
const WIDTH = 400;
const HEIGHT = 248;
/** The width of the bar and the type box (island.html #cap, #box): the window may go past a screen's side by its see-through margin. */
const BOX = 360;
/** From the top of the work area: clear of the screen's edge, over the title bars rather than inside them. */
const TOP = 4;

/** Where the window goes: centred at the top of the work area (the screen less the taskbar). */
function place(area) {
  return { x: Math.round(area.x + (area.width - WIDTH) / 2), y: Math.round(area.y + TOP), width: WIDTH, height: HEIGHT };
}

/**
 * Where a dragged window may be on a screen's work area: the orb, the type box and the chip all on it (the box and
 * the chip open under the orb, so near the bottom it stops a window's height short), its top never above the area's.
 */
function clampTo(at, area) {
  const slack = (WIDTH - BOX) / 2;
  const x = Math.min(Math.max(at.x, area.x - slack), area.x + area.width - WIDTH + slack);
  const y = Math.min(Math.max(at.y, area.y), area.y + area.height - HEIGHT);
  return { x: Math.round(x), y: Math.round(y) };
}

// A dock, taskbar or scale change can leave the orb visible but its input below the screen.
// Keep the saved preference intact so reconnecting the original display restores its position.
function restore(at, displays, primary) {
  if (!Number.isFinite(at?.x) || !Number.isFinite(at?.y)) return place(primary);
  const middle = at.x + WIDTH / 2;
  const display = displays.find(({ bounds: b }) => middle >= b.x && middle < b.x + b.width && at.y >= b.y && at.y < b.y + b.height);
  return display ? { ...clampTo(at, display.workArea), width: WIDTH, height: HEIGHT } : place(primary);
}

/** A task voice started counts as running for this long at most, when no word of its end ever came. */
const WORK_MS = 15 * 60_000;

/**
 * When the running work began, after a reply from the editor: a request started or was added to one, it runs; an
 * answer said, a stop or an error, it ended. Anything else changes nothing.
 */
function workingAfter(since, reply, now) {
  if (!reply || typeof reply.type !== 'string') return since;
  if (reply.type === 'started' || reply.type === 'sent') return now;
  if (reply.type === 'said' || reply.type === 'stopped' || reply.type === 'error') return 0;
  return since;
}
const stillWorking = (since, now) => !!since && now - since < WORK_MS;

/** How long "Done" shows once she is idle again, and how long it may wait for that (she says the answer first). */
const ACK_MS = 2500;
const ACK_WAIT_MS = 60_000;

/**
 * The acknowledgement after a reply from the editor, given `since` (workingAfter's value before this reply): a request
 * that ran and was answered, or whose turn is done, is acknowledged; a new request, words added to one, a stop or an
 * error drop it. { text, at, shown } or null.
 */
function ackAfter(ack, since, reply, now) {
  if (!reply || typeof reply.type !== 'string') return ack;
  if (['started', 'sent', 'stopped', 'error'].includes(reply.type)) return null;
  // The answer says that something was not done, or asks: no "Done" for it.
  if (reply.undone) return null;
  if ((reply.type === 'said' && since) || reply.type === 'done') return ack || { text: 'Done', at: now, shown: 0 };
  return ack;
}

/**
 * The acknowledgement to show now, and what to keep: shown for ACK_MS from the moment she is idle again (not while
 * she is still busy, saying the answer), dropped if busy again after it showed or never idle within ACK_WAIT_MS.
 */
function ackNow(ack, busy, now) {
  if (!ack) return { ack: null, text: '' };
  if (ack.shown) return !busy && now - ack.shown < ACK_MS ? { ack, text: ack.text } : { ack: null, text: '' };
  if (now - ack.at > ACK_WAIT_MS) return { ack: null, text: '' };
  if (busy) return { ack, text: '' };
  return { ack: { ...ack, shown: now }, text: ack.text };
}

/** The editor's tasks (alive.readFeeds) in a few numbers, and the first that needs you or is paused. */
function tasksNow(tasks) {
  const list = Array.isArray(tasks) ? tasks : [];
  const count = (state) => list.filter((t) => t && t.state === state).length;
  // A working task's own line (the editor's `doing`: "Looking it up in …", "Back to …"), shown while it is the only one.
  const doing = list.find((t) => t && t.state === 'working' && t.doing)?.doing || '';
  return { waiting: list.find((t) => t && t.state === 'waiting'), paused: count('paused'), working: count('working'), queued: count('queued'), doing };
}

/**
 * What the orb shows, from what the Companion knows. The busiest state wins: listening to you, then talking, then a
 * task that needs you, then a paused one, then working, then muted, then waiting for her name.
 * Out, on every state, sound: 'muted', 'open' (some microphone of hers hears now) or 'closed', for the one button that mutes.
 * held: the person said "wait"; ears: the microphone is open for "stop" now.
 * In: { voiceOk, wakeOn, muted, hearing, level, speaking, working, name, bare, tasks, ack }; ack: the acknowledgement
 * to show while idle ("Done", ackNow). Out also: open, the chip brings the editor forward (a task is there to go to);
 * act, the word on the chip for what that click is for, when a task needs you or is paused.
 */
function view(s) {
  const name = String(s.name || 'Maya');
  const said = s.bare ? `“${name}”` : `“Hey ${name}”`;
  const level = Math.max(0, Math.min(1, Number(s.level) || 0));
  const t = tasksNow(s.tasks);
  const running = t.working + t.queued;
  const busy = !!(s.held || s.hearing || s.speaking || s.working || t.waiting || t.paused || running);
  // A session runs while she is busy or listens for her name; End session ends it (main.js islandEnd).
  const end = busy || !!(s.wakeOn && !s.muted);
  // A task in the editor (working, queued, paused, or one that needs you): the chip takes you to it.
  const there = !!(t.waiting || t.paused || running);
  // The microphone is open for "stop" and "wait" (ears.js): shown whatever else shows.
  const base = { level: 0, mic: 'listen', micLabel: 'Talk now', busy, stop: busy, end, open: false, act: '', ...(s.ears ? { ears: true } : {}), sound: !s.voiceOk ? 'none' : s.muted ? 'muted' : s.hearing || s.ears || s.wakes ? 'open' : 'closed' };
  if (!s.voiceOk) return { ...base, mode: 'off', label: 'Voice is not on this PC', mic: 'none', micLabel: '', busy: false, stop: !!(s.working || running), end: false };
  if (s.hearing) return { ...base, mode: 'hearing', label: 'Listening…', level, mic: 'send', micLabel: 'Send what I said', stop: true };
  if (s.speaking) return { ...base, mode: 'speaking', label: `${name} is talking`, stop: true };
  if (s.held) return { ...base, mode: 'paused', label: 'Waiting · say “go on” or “stop”', stop: true };
  if (t.waiting) return { ...base, mode: 'waiting', label: `${t.waiting.agent} needs you: ${t.waiting.ask || t.waiting.title}`, open: true, act: 'Answer' };
  // Paused work goes on when you allow its next step in the editor (or by itself once you leave mouse and keys alone).
  if (t.paused) return { ...base, mode: 'paused', label: 'Paused · you took over', stop: true, open: true, act: 'Resume' };
  if (s.working || running) {
    const what = running > 1 ? `${running} tasks working` : t.doing || 'Working on it';
    return { ...base, mode: 'working', label: t.queued ? `${what} · ${t.queued} queued` : what, stop: true, open: there };
  }
  if (s.ack) return { ...base, mode: 'done', label: String(s.ack) };
  if (s.wakeOn && s.muted) return { ...base, mode: 'muted', label: 'Muted', micLabel: 'Listen again and talk now' };
  if (s.wakeOn) return { ...base, mode: 'ready', label: `Say ${said}` };
  return { ...base, mode: 'ready', label: 'Click to talk' };
}

/** The editor's link that brings FriedLiver forward (and starts it when it is not running). */
const EDITOR_LINK = 'friedliver://open';

/**
 * The editor's link to one chat, with its waiting card in view (extension.ts handleUri /chat); FriedLiver alone for an
 * id it cannot be. A feed's chat id is "<pid>:<chat id>" (alive.readFeeds). The link only shows the chat: every answer
 * is still a click in the editor.
 */
function chatLink(feedId) {
  const id = typeof feedId === 'string' ? feedId.slice(feedId.indexOf(':') + 1) : '';
  const of = /^(\d{1,10}):/.exec(String(feedId)); // the window it is in: ids are numbered in each window
  return /^[\w.:-]{1,100}$/.test(id) ? `friedliver://friedliver.friedliver-agents/chat?id=${encodeURIComponent(id)}${of ? `&window=${of[1]}` : ''}` : EDITOR_LINK;
}

/** Where a click on the chip goes: the chat that needs you, or else a paused one (chatLink); else FriedLiver. */
function openLink(tasks) {
  const list = Array.isArray(tasks) ? tasks : [];
  const task = tasksNow(list).waiting || list.find((x) => x && x.state === 'paused');
  return task ? chatLink(task.id) : EDITOR_LINK;
}

module.exports = { WIDTH, HEIGHT, BOX, TOP, WORK_MS, ACK_MS, ACK_WAIT_MS, EDITOR_LINK, place, clampTo, restore, workingAfter, stillWorking, ackAfter, ackNow, tasksNow, view, chatLink, openLink };