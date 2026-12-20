// Maya at the top: a small orange orb at the top centre of the main screen, always there while the Companion runs.
// It shows what Maya is doing (waiting for her name, listening, talking, working, a task that needs you or is paused,
// muted) and has three buttons: Listen (talk now, no name needed; again to send), Stop (she stops talking, stops
// listening, and every task voice started stops, as saying "stop" does) and End session (Stop, and she no longer
// listens for her name until you click her). Resting, it is only the orb; it opens to a pill under the pointer or
// while she is busy. Its see-through edges let clicks through to the app below (setIgnoreMouseEvents in main.js).

/** The window: wide enough for the type box beside the orb, tall enough for the status chip under it. */
const WIDTH = 300;
const HEIGHT = 84;
/** From the top of the work area: clear of the screen's edge, over the title bars rather than inside them. */
const TOP = 4;

/** Where the window goes: centred at the top of the work area (the screen less the taskbar). */
function place(area) {
  return { x: Math.round(area.x + (area.width - WIDTH) / 2), y: Math.round(area.y + TOP), width: WIDTH, height: HEIGHT };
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
 * In: { voiceOk, wakeOn, muted, hearing, level, speaking, working, name, bare, tasks }.
 */
function view(s) {
  const name = String(s.name || 'Maya');
  const said = s.bare ? `“${name}”` : `“Hey ${name}”`;
  const level = Math.max(0, Math.min(1, Number(s.level) || 0));
  const t = tasksNow(s.tasks);
  const running = t.working + t.queued;
  const busy = !!(s.hearing || s.speaking || s.working || t.waiting || t.paused || running);
  // A session runs while she is busy or listens for her name; End session ends it (main.js islandEnd).
  const end = busy || !!(s.wakeOn && !s.muted);
  const base = { level: 0, mic: 'listen', micLabel: 'Talk now', busy, stop: busy, end, open: false };
  if (!s.voiceOk) return { ...base, mode: 'off', label: 'Voice is not on this PC', mic: 'none', micLabel: '', busy: false, stop: !!(s.working || running), end: false };
  if (s.hearing) return { ...base, mode: 'hearing', label: 'Listening…', level, mic: 'send', micLabel: 'Send what I said', stop: true };
  if (s.speaking) return { ...base, mode: 'speaking', label: `${name} is talking`, stop: true };
  if (t.waiting) return { ...base, mode: 'waiting', label: `${t.waiting.agent} needs you: ${t.waiting.ask || t.waiting.title}`, open: true };
  if (t.paused) return { ...base, mode: 'paused', label: 'Paused · you took over', stop: true };
  if (s.working || running) {
    const what = running > 1 ? `${running} tasks working` : t.doing || 'Working on it';
    return { ...base, mode: 'working', label: t.queued ? `${what} · ${t.queued} queued` : what, stop: true };
  }
  if (s.wakeOn && s.muted) return { ...base, mode: 'muted', label: 'Muted', micLabel: 'Listen again and talk now' };
  if (s.wakeOn) return { ...base, mode: 'ready', label: `Say ${said}` };
  return { ...base, mode: 'ready', label: 'Click to talk' };
}

module.exports = { WIDTH, HEIGHT, TOP, WORK_MS, place, workingAfter, stillWorking, tasksNow, view };