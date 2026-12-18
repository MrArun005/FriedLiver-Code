// What the Companion does itself when it is said, never sent to an agent: a timer, the music, the shelf. Only when the
// whole utterance is the command ("set a timer for 5 minutes", "pause the music", "next song"), so a request that
// mentions one ("add a timer to the React app") still goes to the agent. No Electron here: tested by test/run.js.

/** Words said around a command that change nothing: "okay, pause the music please". */
const AROUND = new Set(['um', 'umm', 'uh', 'erm', 'er', 'hmm', 'ok', 'okay', 'please', 'now', 'hey', 'just', 'can', 'could', 'would', 'will', 'you', 'go', 'ahead', 'and', 'thanks', 'thank']);

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fortyfive: 45, sixty: 60, ninety: 90 };

/** The longest timer it sets by voice, in minutes. */
const MAX_MINUTES = 180;

function words(text) {
  const flat = String(text == null ? '' : text).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' -]+/g, ' ').trim();
  const all = flat.split(/\s+/).filter(Boolean);
  let from = 0;
  let to = all.length;
  while (from < to && AROUND.has(all[from])) from++;
  while (to > from && AROUND.has(all[to - 1])) to--;
  return all.slice(from, to);
}

function amount(word) {
  if (/^\d{1,3}$/.test(word)) return Number(word);
  return Object.prototype.hasOwnProperty.call(NUMBERS, word) ? NUMBERS[word] : NaN;
}

/** Minutes from "5 minutes", "an hour", "two hours", "half an hour", "90 min"; NaN when it is not a length of time. */
function minutesOf(list) {
  const s = list.join(' ');
  if (/^(half an? hour|thirty minutes?)$/.test(s)) return 30;
  if (/^(an? hour and a half|one and a half hours?|1\.5 hours?)$/.test(s)) return 90;
  const m = /^(\S+) (minutes?|mins?|hours?|hrs?)$/.exec(s);
  if (!m) return NaN;
  const n = amount(m[1]);
  return /^h/.test(m[2]) ? n * 60 : n;
}

/**
 * The command, or null: { kind: 'timer', minutes } | { kind: 'cancel-timer' } |
 * { kind: 'media', action: 'playpause' | 'play' | 'pause' | 'next' | 'previous' } | { kind: 'clear-shelf' }.
 */
function ownCommand(text) {
  const w = words(text);
  if (!w.length || w.length > 9) return null;
  const s = w.join(' ');

  // A timer: "set a timer for 5 minutes", "timer for ten minutes", "start a 25 minute timer", "5 minute timer".
  let m = /^(?:(?:set|start|make)(?: me)? (?:a |an )?)?timer (?:for |of )?(.+)$/.exec(s);
  let minutes = m ? minutesOf(m[1].split(' ')) : NaN;
  if (!m) {
    m = /^(?:(?:set|start|make)(?: me)? (?:a |an )?)?(\S+)[ -](minute|min|hour)s? timer$/.exec(s);
    if (m) minutes = minutesOf([m[1], m[2]]);
  }
  if (m) return Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_MINUTES ? { kind: 'timer', minutes } : null;
  if (/^(?:cancel|stop|clear|end|kill)(?: the| my)? timer$/.test(s)) return { kind: 'cancel-timer' };

  // The music, whatever plays it (media keys on Windows, MPRIS on Linux).
  if (/^(?:pause|stop)(?: the| my)? (?:music|song|track|playback|audio)$/.test(s) || s === 'pause') return { kind: 'media', action: 'pause' };
  if (/^(?:play|resume|unpause|continue)(?: the| my)? (?:music|song|track|playback)$/.test(s) || s === 'resume') return { kind: 'media', action: 'play' };
  if (/^(?:next|skip)(?: (?:the|this))?(?: (?:song|track))?$/.test(s) && s !== 'skip the') return { kind: 'media', action: 'next' };
  if (/^(?:previous|last|go back a|back a)(?: (?:song|track))$/.test(s) || s === 'previous') return { kind: 'media', action: 'previous' };

  if (/^(?:clear|empty)(?: the| my)? shelf$/.test(s)) return { kind: 'clear-shelf' };
  return null;
}

/** What it says when it did it. */
function doneLine(cmd, minutesLabel) {
  switch (cmd.kind) {
    case 'timer': return `${minutesLabel(cmd.minutes)}, starting now`;
    case 'cancel-timer': return 'Timer cancelled';
    case 'clear-shelf': return 'Shelf cleared';
    case 'media': return { pause: 'Paused', play: 'Playing', playpause: 'Okay', next: 'Next one', previous: 'Going back one' }[cmd.action] || 'Okay';
    default: return 'Okay';
  }
}

module.exports = { ownCommand, doneLine, MAX_MINUTES };
