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

module.exports = { Shelf, SHELF_MAX, label, TIMER_PRESETS, remaining, minutesLabel, greeting, batteryLine, mprisPlayers, mprisTrack, trackLine, cropRect, inAny };
