// What makes the character feel alive, as plain logic — no Electron here, so it is tested on its own:
// the shelf of things dropped on it, its timers, what it says, and reading what is playing.
const path = require('path');

// ---------- the shelf: things dropped on the character, a few now and a few later, carried out together ----------
const SHELF_MAX = 40;
const SHELF_TEXT_BYTES = 100_000;

class Shelf {
  constructor(items = []) {
    this.items = [];
    this.next = 1;
    for (const item of items) {
      if (item && item.kind === 'file' && typeof item.path === 'string') this.addFiles([item.path]);
    }
  }

  /** Adds files by path. One already there is not added twice. Returns how many were new. */
  addFiles(paths) {
    let added = 0;
    for (const p of paths) {
      if (typeof p !== 'string' || !path.isAbsolute(p)) continue;
      if (this.items.some((i) => i.kind === 'file' && i.path === p)) continue;
      if (this.items.length >= SHELF_MAX) break;
      this.items.push({ id: this.next++, kind: 'file', path: p, name: path.basename(p) || p });
      added++;
    }
    return added;
  }

  /** Adds a piece of text. Returns whether it was new. */
  addText(text) {
    if (typeof text !== 'string' || !text.trim() || Buffer.byteLength(text, 'utf8') > SHELF_TEXT_BYTES) return false;
    if (this.items.some((i) => i.kind === 'text' && i.text === text) || this.items.length >= SHELF_MAX) return false;
    this.items.push({ id: this.next++, kind: 'text', text, name: label(text, 28) });
    return true;
  }

  get(id) { return this.items.find((i) => i.id === id) || null; }
  remove(id) { this.items = this.items.filter((i) => i.id !== id); }
  clear() { this.items = []; }
  files() { return this.items.filter((i) => i.kind === 'file').map((i) => i.path); }
  /** Forgets files that are gone from the disk; `exists` is fs.existsSync. */
  prune(exists) { this.items = this.items.filter((i) => i.kind !== 'file' || exists(i.path)); }
  /** What is written to disk: the files only. Text you parked stays in memory, like the clipboard. */
  toJSON() { return this.items.filter((i) => i.kind === 'file').map((i) => ({ kind: 'file', path: i.path })); }
}

function label(text, max = 60) {
  const flat = String(text).split(/\s+/).filter(Boolean).join(' ');
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
}

// ---------- timers ----------
const TIMER_PRESETS = [1, 5, 15, 25, 45, 60]; // minutes

/** "24:59", or "1:02:03" past the hour; never negative. */
function remaining(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const two = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}
function minutesLabel(min) { return min === 1 ? '1 minute' : min === 60 ? '1 hour' : `${min} minutes`; }

// ---------- what it says ----------
function greeting(hour) {
  if (hour < 5) return 'Still up?';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 22) return 'Good evening';
  return 'Up late';
}

/** Battery: speak once when it drops to 20% and once at 10%, on battery only. Returns a line or null. */
function batteryLine(before, now) {
  if (!now || now.charging || typeof now.level !== 'number') return null;
  const was = before && !before.charging ? before.level : 1;
  for (const mark of [0.1, 0.2]) {
    if (now.level <= mark && was > mark) return `Battery at ${Math.round(now.level * 100)}% — plug me in`;
  }
  return null;
}

// ---------- what is playing (Linux: MPRIS over D-Bus, read as gdbus prints it) ----------
/** The media players on the session bus, from `gdbus call … ListNames`. */
function mprisPlayers(listNamesOutput) {
  return [...String(listNamesOutput).matchAll(/'(org\.mpris\.MediaPlayer2\.[^']+)'/g)].map((m) => m[1]);
}

/** Title, artist and state from `gdbus call … Properties.GetAll org.mpris.MediaPlayer2.Player`. */
function mprisTrack(getAllOutput) {
  const out = String(getAllOutput);
  const text = (key) => {
    const m = out.match(new RegExp(`'${key}': <(?:\\[)?(['"])((?:\\\\.|(?!\\1).)*)\\1`));
    return m ? m[2].replace(/\\(.)/g, '$1') : '';
  };
  const status = text('PlaybackStatus');
  const title = text('xesam:title');
  if (!status && !title) return null;
  return { title, artist: text('xesam:artist'), playing: status === 'Playing' };
}

function trackLine(track) {
  if (!track || !track.title) return '';
  return track.artist ? `${track.title} — ${track.artist}` : track.title;
}

// ---------- a region dragged on the screen, as pixels of the picture taken ----------
/** The rectangle in picture pixels for one dragged in CSS pixels, kept inside the picture; null when too small. */
function cropRect(rect, scale, size) {
  if (!rect) return null;
  const x = Math.max(0, Math.round(Math.min(rect.x, rect.x + rect.width) * scale));
  const y = Math.max(0, Math.round(Math.min(rect.y, rect.y + rect.height) * scale));
  const w = Math.min(size.width - x, Math.round(Math.abs(rect.width) * scale));
  const h = Math.min(size.height - y, Math.round(Math.abs(rect.height) * scale));
  return w >= 4 && h >= 4 ? { x, y, width: w, height: h } : null;
}

/** Whether a point is in any of the rectangles (the patches of the see-through window that take the pointer). */
function inAny(point, rects) {
  return rects.some((r) => point.x >= r.x && point.x <= r.x + r.width && point.y >= r.y && point.y <= r.y + r.height);
}

// ---------- powers: which flourish a character has, by its name ----------
const POWER_NAMES = [
  ['lightning', /thor|thunder|storm|zeus|shazam|flash/],
  ['web', /spider|spidey|venom|web|miles|gwen/],
  ['smash', /hulk|smash|thing|groot|kong|juggernaut/],
  ['beam', /iron|bolt|robot|vision|ultron|war.?machine|cyclops|laser|super/],
  ['shield', /captain|cap\b|shield|skip|panther|wonder/],
];
/** The power of a character, from its file name without the ending ("iron-man_2" → beam). */
function powerFor(id) {
  const name = String(id || '').toLowerCase();
  for (const [power, pattern] of POWER_NAMES) if (pattern.test(name)) return power;
  return 'sparkle';
}

// ---------- being thrown: one step of falling, bouncing off the floor and the walls ----------
const GRAVITY = 2600;   // px/s²
const BOUNCE = 0.38;    // how much speed a bounce keeps
/**
 * Moves a thrown character on by `dt` seconds. `x` is its left edge, `y` its height above the floor; `max` is
 * the furthest right its left edge may go and `top` the highest its feet may rise. `resting` is true once it
 * lies still on the floor.
 */
function fall(s, dt, max, top = Infinity) {
  let { x, y, vx, vy } = s;
  vy -= GRAVITY * dt;
  x += vx * dt;
  y += vy * dt;
  if (x < 0) { x = 0; vx = -vx * BOUNCE; }
  if (x > max) { x = max; vx = -vx * BOUNCE; }
  if (y > top) { y = top; vy = -Math.abs(vy) * BOUNCE; } // it comes off the ceiling too
  if (y <= 0) {
    y = 0;
    vy = -vy * BOUNCE;
    vx *= 0.7; // the floor takes some of the slide
    if (vy < 140) vy = 0;
  }
  const resting = y === 0 && vy === 0 && Math.abs(vx) < 25;
  return { x, y, vx: resting ? 0 : vx, vy, resting };
}

/** Where a stroll goes next: somewhere else along the floor, not a shuffle on the spot. `rand` is Math.random. */
function strollTarget(x, max, rand) {
  if (max <= 0) return 0;
  for (let i = 0; i < 6; i++) {
    const to = Math.round(rand() * max);
    if (Math.abs(to - x) >= Math.min(120, max / 3)) return to;
  }
  return x > max / 2 ? 0 : max;
}

/**
 * Where an editor's notification shows: the bottom right of its window. VS Code's is 450 px wide, plus its margin;
 * the editor need not fill the screen, so the zone is at least `share` of the width, measured from the right edge.
 */
const TOAST_ZONE = { width: 480, share: 0.4, gap: 16 };
function toastZone(width, zone = TOAST_ZONE) {
  const w = Math.min(width, Math.max(zone.width, width * zone.share));
  return { left: Math.round(width - w), right: width, gap: zone.gap };
}
/** Where the pet (left edge `x`, `size` wide) stands clear of `zone`: where it is, or the nearer side, kept on 0..max. */
function clearOf(x, size, zone, max) {
  if (!zone || x + size <= zone.left || x >= zone.right) return x;
  const left = zone.left - size - zone.gap;
  const right = zone.right + zone.gap;
  const sides = [left, right].filter((to) => to >= 0 && to <= max);
  if (!sides.length) return 0;
  return sides.reduce((best, to) => (Math.abs(to - x) < Math.abs(best - x) ? to : best));
}

// ---------- the editor's agents: what its feed files say, and what is news ----------
const FEED_STATUS = new Set(['working', 'needs-you', 'done', 'error']);
// Finer than status, from an editor that writes it (model.ts taskState); from an older one, said by its status.
const FEED_STATE = new Set(['queued', 'working', 'paused', 'waiting', 'done', 'failed', 'stopped']);
const STATE_OF = { working: 'working', 'needs-you': 'waiting', done: 'done', error: 'failed' };
// eslint-disable-next-line no-control-regex
const flat = (text, max) => label(String(text || '').replace(/[\u0000-\u001f\u007f]+/g, ' '), max);

/** The chats of every live editor window. `texts` are the feed files' contents; `alive` says whether a process still runs. */
function readFeeds(texts, alive) {
  const chats = [];
  for (const text of texts) {
    let feed;
    try { feed = JSON.parse(text); } catch { continue; }
    if (!feed || feed.version !== 1 || !Number.isInteger(feed.pid) || !Array.isArray(feed.chats) || !alive(feed.pid)) continue;
    for (const c of feed.chats.slice(0, 30)) {
      if (!c || typeof c.id !== 'string' || !FEED_STATUS.has(c.status)) continue;
      chats.push({ id: `${feed.pid}:${c.id}`, title: flat(c.title, 60) || 'A chat', agent: flat(c.agent, 30) || 'An agent', status: c.status, ...(c.undone === true ? { undone: true } : {}), state: FEED_STATE.has(c.state) ? c.state : STATE_OF[c.status], ask: c.ask ? flat(c.ask, 90) : '', ...(c.doing ? { doing: flat(c.doing, 90) } : {}) });
    }
  }
  return chats;
}

/** What to say when the chats changed: a chat that now waits for you, has finished, or hit a problem. */
function feedNews(before, after) {
  const was = new Map(before.map((c) => [c.id, c]));
  const news = [];
  for (const c of after) {
    const old = was.get(c.id);
    if (old && old.status === c.status && old.ask === c.ask) continue;
    // Stopped by the person: they know; finishing is not news.
    if (c.state === 'stopped') continue;
    if (c.status === 'needs-you') news.push({ kind: 'needs-you', text: `${c.agent} needs you: ${c.ask || c.title}` });
    else if (c.status === 'done' && old && old.status !== 'done') news.push(c.undone ? { kind: 'answered', text: `${c.agent} answered: ${c.title}` } : { kind: 'done', text: `${c.agent} finished: ${c.title}` });
    else if (c.status === 'error' && old) news.push({ kind: 'error', text: `${c.agent} hit a problem: ${c.title}` });
  }
  return news;
}

/** A mark for a menu line: by the task's state when the feed gives it, else by its status. */
function statusMark(status, state, undone) {
  if (undone && status === 'done' && state !== 'stopped') return '· Answered';
  return ({ queued: '… Queued', paused: 'Ⅱ Paused', stopped: '■ Stopped' })[state] || { 'needs-you': '● Needs you', working: '◌ Working', done: '✓ Done', error: '! Problem' }[status] || status;
}

/**
 * Where the character's window goes on a display: on Windows the work area, so the character stands above the taskbar
 * and every part of it can be clicked (a tester saw Fox sink behind the taskbar, clicks going through to the desktop);
 * elsewhere the whole screen, as before (the Mac's page keeps it above the Dock itself).
 */
function stageArea(platform, display) {
  const a = platform === 'win32' && display.workArea && display.workArea.width > 0 && display.workArea.height > 0 ? display.workArea : display.bounds;
  return { x: a.x, y: a.y, width: a.width, height: a.height };
}

module.exports = { stageArea, Shelf, SHELF_MAX, label, TIMER_PRESETS, remaining, minutesLabel, greeting, batteryLine, mprisPlayers, mprisTrack, trackLine, cropRect, inAny, powerFor, fall, GRAVITY, BOUNCE, strollTarget, TOAST_ZONE, toastZone, clearOf, readFeeds, feedNews, statusMark };
