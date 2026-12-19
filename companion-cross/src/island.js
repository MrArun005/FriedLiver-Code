// Maya at the top: a small orange orb at the top centre of the main screen, always there while the Companion runs.
// It shows what Maya is doing (waiting for her name, listening, working, talking, muted) and has two buttons: Listen
// (talk now, no name needed; again to send) and Stop (she stops talking, stops listening, and every task voice
// started stops, as saying "stop" does). Resting, it is only the orb; it opens to a pill under the pointer or while
// she is busy. Its see-through edges let clicks through to the app below (setIgnoreMouseEvents in main.js).

/** The window: wide enough for the open pill; the page draws the orb or the pill in it. */
const WIDTH = 280;
const HEIGHT = 46;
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

/**
 * What the orb shows, from what the Companion knows. The busiest state wins: listening to you, then talking, then
 * working, then muted, then waiting for her name.
 * In: { voiceOk, wakeOn, muted, hearing, level, speaking, working, name, bare }.
 */
function view(s) {
  const name = String(s.name || 'Maya');
  const said = s.bare ? `“${name}”` : `“Hey ${name}”`;
  const level = Math.max(0, Math.min(1, Number(s.level) || 0));
  const busy = !!(s.hearing || s.speaking || s.working);
  if (!s.voiceOk) return { mode: 'off', label: 'Voice is not on this PC', level: 0, mic: 'none', micLabel: '', busy: false, stop: !!s.working };
  if (s.hearing) return { mode: 'hearing', label: 'Listening…', level, mic: 'send', micLabel: 'Send what I said', busy, stop: true };
  if (s.speaking) return { mode: 'speaking', label: `${name} is talking`, level: 0, mic: 'listen', micLabel: 'Talk now', busy, stop: true };
  if (s.working) return { mode: 'working', label: 'Working on it', level: 0, mic: 'listen', micLabel: 'Talk now', busy, stop: true };
  if (s.wakeOn && s.muted) return { mode: 'muted', label: 'Muted', level: 0, mic: 'listen', micLabel: 'Listen again and talk now', busy, stop: false };
  if (s.wakeOn) return { mode: 'ready', label: `Say ${said}`, level: 0, mic: 'listen', micLabel: 'Talk now', busy, stop: false };
  return { mode: 'ready', label: 'Click to talk', level: 0, mic: 'listen', micLabel: 'Talk now', busy, stop: false };
}

module.exports = { WIDTH, HEIGHT, TOP, WORK_MS, place, workingAfter, stillWorking, view };
