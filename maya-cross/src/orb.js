// Maya's small button, without a window: companion-app/Sources/CompanionCore/Orb.swift in this app's words, the same
// states, words, colours and times (what her Mac app never shows, paused and muted, is not here). Loaded by main.js, by
// the button's page (orb.html) and by test/orb.test.js.
const Orb = (() => {
  /** Her sign, five voice bars standing as an M: where each starts and ends, from the top, of 1. */
  const MARK = [[0, 1], [0.09, 0.53], [0.34, 0.78], [0.09, 0.53], [0, 1]];
  /** The window: the button, the type box under it and the line under that. */
  const WIDTH = 300;
  const HEIGHT = 106;
  const BOX = 244;
  /** From the top of the screen's free part. */
  const TOP = 4;
  const REVEAL_MS = 180;
  const LEAVE_MS = 180;
  const ESCAPE_MS = 600;
  const ACK_MS = 2500;
  const ACK_WAIT_MS = 60_000;
  const SENDING = 'Sending…';
  const DOT = { hearing: '#3b82f6', speaking: '#60a5fa', working: '#f4f4f5', waiting: '#f59e0b', done: '#89efcf', off: '#e5484d', ready: '#8b8d93' };
  const BUSY = ['hearing', 'speaking', 'working', 'waiting'];
  const isBusy = (mode) => BUSY.includes(mode);

  /**
   * What she is doing, the busiest first. In: { voiceOk, hearing, level, speaking, waiting (what she needs), working,
   * doing (the step in words), ack }.
   */
  function view(s) {
    const level = Math.max(0, Math.min(1, Number.isFinite(s.level) ? s.level : 0));
    const make = (mode, label, more) => ({ mode, label, level: 0, mic: 'Talk now', open: false, act: '', ...more });
    if (s.voiceOk === false && !s.waiting && !s.working && !s.speaking) return make('off', 'Voice is off · Set Up Maya…', { mic: 'Set up Maya' });
    if (s.hearing) return make('hearing', 'Listening…', { level, mic: 'Send what I said' });
    if (s.speaking) return make('speaking', 'Maya is talking');
    if (s.waiting) return make('waiting', `Maya needs you: ${s.waiting}`, { open: true, act: 'Answer' });
    if (s.working) return make('working', s.doing || 'Working on it', { open: true });
    if ((s.ack || '').trim()) return make('done', s.ack.trim());
    return make('ready', 'Click to talk');
  }

  /** A new need, hearing, or work that begins closes the type box; what comes late does not. */
  function closesTypeBox(before, now) {
    if (now.mode === 'waiting') return before.mode !== 'waiting' || before.label !== now.label;
    if (now.mode === 'hearing') return before.mode !== 'hearing';
    if (now.mode === 'working') return !isBusy(before.mode);
    return false;
  }

  /** The line under the button: the words heard, what she does, a note of hers while she is idle, or nothing. */
  function chip(v, { words = '', note = '', sending = false } = {}) {
    const dot = DOT[v.mode];
    if (sending && v.mode !== 'hearing' && v.mode !== 'waiting') return { text: SENDING, dot, shown: true, act: '', opens: false };
    const busy = isBusy(v.mode);
    const heard = words.trim();
    const text = v.mode === 'hearing' ? (heard ? `“${heard}”` : v.label) : busy ? v.label : note.trim() || (v.mode === 'done' || v.mode === 'off' ? v.label : '');
    return { text, dot, shown: !!text, act: text ? v.act : '', opens: !!text && v.open };
  }

  /** What a screen reader is told: the state, never each word as it is heard. */
  const spoken = (v, c) => (v.mode === 'hearing' ? v.label : c.text);
  const placeholder = (mode) => (['working', 'waiting', 'speaking'].includes(mode) ? 'Add to it or correct it…' : 'Ask Maya…');

  /** The button's face: the bars, play under the pointer, the stop square while she is busy. */
  function button(v, { typing = false, onButton = false } = {}) {
    const listen = v.mode === 'hearing' || v.mode === 'speaking';
    const work = v.mode === 'working' || v.mode === 'waiting';
    const dim = v.mode === 'off';
    const face = typing ? (onButton || dim ? 'play' : 'bars') : listen ? (onButton ? 'stop' : 'bars') : work ? 'stop' : dim || onButton ? 'play' : 'bars';
    return { face, live: listen, progress: v.mode === 'working', amber: v.mode === 'waiting', dim, done: v.mode === 'done' };
  }

  const WEIGHTS = [0.7, 0.85, 1, 0.8, 0.7];
  const barScales = (v) => WEIGHTS.map((w) => (v.mode === 'hearing' ? 0.4 + 0.6 * v.level * w : 1));
  const buttonLabel = (v, typing) => (typing ? 'Talk instead' : isBusy(v.mode) ? 'Stop Maya' : v.mic);
  const typeBox = (v, typing, over) => v.mode !== 'hearing' && (typing || over);
  const closeShown = (v, typing, over) => over || typing || isBusy(v.mode);
  /** Shut by Escape, the × or a send, it stays shut under a pointer at rest. */
  const stillShut = (shut, { over, onButton, moved }) => shut && over && !(onButton && moved);
  const stillOver = (on, lastOn, now) => on || (lastOn !== null && now - lastOn >= 0 && now - lastOn < LEAVE_MS);
  const secondEscape = (firstAt, now) => firstAt !== null && now - firstAt >= 0 && now - firstAt <= ESCAPE_MS;
  /** The box's words after a send was answered; null where they changed since. */
  const afterSend = (draft, sent, ok) => (draft !== sent ? null : ok ? '' : draft);

  /** "Done", shown a moment from when she is idle: what to keep, and the words now. */
  function ackNow(ack, busy, now) {
    if (!ack) return { ack: null, text: '' };
    if (ack.shown) return !busy && now - ack.shown < ACK_MS ? { ack, text: ack.text } : { ack: null, text: '' };
    if (now - ack.at > ACK_WAIT_MS) return { ack: null, text: '' };
    if (busy) return { ack, text: '' };
    return { ack: { ...ack, shown: now }, text: ack.text };
  }

  /** The end of a long line, from the start of a word. */
  function tail(text, max = 90) {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    if (flat.length <= max) return flat;
    const end = flat.slice(1 - max);
    const space = end.indexOf(' ');
    return `…${space >= 0 && space < 20 ? end.slice(space + 1) : end}`;
  }

  // Where the window is. Areas are { x, y, width, height }, y down.
  const topCentre = (area) => ({ x: Math.round(area.x + (area.width - WIDTH) / 2), y: Math.round(area.y + TOP) });
  /** Whole on that screen; its see-through sides may go past the edges. */
  function clampTo(at, area) {
    const slack = (WIDTH - BOX) / 2;
    return {
      x: Math.round(Math.min(Math.max(at.x, area.x - slack), area.x + area.width - WIDTH + slack)),
      y: Math.round(Math.max(area.y, Math.min(at.y, area.y + area.height - HEIGHT))),
    };
  }
  /** Where the person dragged it, if that spot is still on a screen; else the top centre of the main one. */
  function origin(saved, displays, main) {
    if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return topCentre(main);
    const x = saved.x + WIDTH / 2, y = saved.y + HEIGHT / 2;
    const on = displays.find(({ bounds: b }) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height);
    return on ? clampTo(saved, on.workArea) : topCentre(main);
  }
  /** A press that moved this far is a drag, not a click. */
  const isDrag = (dx, dy) => Math.abs(dx) > 4 || Math.abs(dy) > 4;

  /**
   * A rounded rectangle as rows, for a window that is cut to what it shows (Linux without a compositor has no
   * see-through windows: everything left in would be black).
   */
  function rounded({ x, y, width, height }, r) {
    r = Math.min(r, width / 2, height / 2);
    const rows = [];
    for (let i = 0; i < Math.ceil(r); i++) {
      const cut = Math.max(0, Math.floor(r - Math.sqrt(Math.max(0, r * r - (r - i - 0.5) ** 2))));
      const w = Math.round(width - 2 * cut);
      rows.push({ x: Math.round(x + cut), y: Math.round(y + i), width: w, height: 1 }, { x: Math.round(x + cut), y: Math.round(y + height - 1 - i), width: w, height: 1 });
    }
    const middle = Math.round(height - 2 * Math.ceil(r));
    if (middle > 0) rows.push({ x: Math.round(x), y: Math.round(y + Math.ceil(r)), width: Math.round(width), height: middle });
    return rows;
  }

  return { MARK, WIDTH, HEIGHT, BOX, TOP, REVEAL_MS, LEAVE_MS, ESCAPE_MS, ACK_MS, ACK_WAIT_MS, DOT, isBusy, view, closesTypeBox, chip, spoken, placeholder, button, barScales, buttonLabel, typeBox, closeShown, stillShut, stillOver, secondEscape, afterSend, ackNow, tail, topCentre, clampTo, origin, isDrag, rounded };
})();

if (typeof module === 'object') module.exports = Orb;
