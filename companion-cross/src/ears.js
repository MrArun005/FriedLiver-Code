// "Stop" without her name: while Maya speaks or a task runs, a few words said on their own are heard with no wake word:
// stop and cancel, wait and hold on, and go on after a wait. Nothing else: these ears can only stop, hold, or let go of
// what the person held. They never start a request, answer a card or allow anything, whatever is said (main.js earsHeard).
//
// The microphone is a second one through Chromium (voice-linux.js chromiumMic) with its echo cancelling on, on Windows
// too, so that Maya's own voice (played by this app) is taken out of the sound. It is open only while she speaks or a
// task runs, and the orb shows it (island.js). What is left of her voice is told apart by what she is saying: only when
// her own words hold the very word that was heard is it asked whose it was, by how closely the sound follows hers
// (HerVoice). When that cannot be told, it was the person: stopping wrongly is better than not stopping.
//
// She stops talking as soon as somebody speaks over her: after BARGE_MS of a voice that is not hers her sound pauses
// (onHush). Then whisper says what it was: words, and she stays silent and listens (onWords: what was said goes the way
// of an open conversation, main.js bargeIn); a cough, a door or her own echo, and she goes on where she was (onGoOn).
//
// Each stretch of speech goes to whisper after a short quiet, or in pieces while it goes on (a television). In memory
// only: nothing is written, and what is not one of the words is dropped at once. No Electron here: test/ears.js.
const vad = require('./vad');
const { ownCommand } = require('./own-commands');
const { notesCommand } = require('./notes');
const { endsTalk } = require('./voice');

const BYTES_PER_MS = 32; // 16 kHz mono 16-bit
/**
 * After this much quiet the words so far are looked at: short, since she must be silent within a second of the word.
 * When the speech goes on, the whole is looked at again at the next quiet; a "stop" or "wait" found in the first part
 * counts all the same while her sound goes on (what goes on may be what is left of it). Else only the whole counts:
 * "Stop" may have been the start of "Stop the music".
 */
const PAUSE_MS = 100;
/** After this much quiet the stretch is over: what comes next is not part of it. */
const END_MS = 350;
/** Shorter than this cannot be "stop" (a click). */
const MIN_MS = 120;
/** Speech shorter than this may be the start of a word (the "s" of "stop"): looked at only when it is over. */
const WORD_MS = 220;
/** At most this much is transcribed at once: the last of the stretch. */
const MAX_MS = 2500;
/** Speech with no pause is looked at again after this much more of it: less than MAX_MS, so no word falls between two. */
const AGAIN_MS = 1500;
/** A voice over hers for this long pauses her. Short enough to feel at once, longer than a click or a key. */
const BARGE_MS = 160;
/** Paused this long and still nothing that is a word: she goes on. */
const BARGE_WAIT_MS = 4000;
/** Called by name over her own voice: this long for what comes next, then she listens as after "Hey Maya". */
const NAMED_MS = 1500;
/** Paused for nothing this often in one answer (a loud room, an echo that is not taken out): then only words stop her. */
const MISFIRES = 2;
/** What a look holds before and after the voice itself (vad.js preroll, audio(100)). */
const EDGES_MS = 400;
/** A voice over hers this long, of which whisper makes only one of its stock phrases ("Thank you."), still stops her. */
const UNHEARD_MS = 250;
/** The sound kept while she speaks, so that what was said over her is heard from its first word. */
const RECENT_MS = 8000;
/** A phrase the small recognizer (keywords.js) heard counts at once when it began this soon after the voice did, or after a pause in it… */
const LEAD_MS = 600;
/** …and nothing longer than "it" or "that" came after it. Else whisper hears the whole first, and the work waits for that. */
const TAIL_MS = 300;
/** …and this much quiet: less may be the "p" of "the stop button". The work waits from the word on, all the same. */
const SURE_MS = 200;
/** The quiet given to the small recognizer at a pause, so that it decides now. */
const SETTLE_MS = 500;
/** The work waits at most this long for whisper to say what it was; then it stays waiting, and she asks. */
const DOUBT_MS = 5000;
/** Stretches that wait for whisper are heard together, up to this much sound: none is dropped for a newer one. */
const JOIN_MS = 8000;
/** After a word was taken, the same one is not taken again this soon (its echo, or "stop, stop"). */
const SAME_MS = 1200;

const fold = (s) => String(s == null ? '' : s).replace(/[‘’]/g, "'").toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '');
const words = (s) => fold(s).replace(/[^\p{L}\p{N}' ]+/gu, ' ').split(/\s+/).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);

/** Words around one of these that do not change it: "okay stop", "no, cancel that please", "Maya, stop". */
const AROUND = new Set(['um', 'umm', 'uh', 'uhh', 'erm', 'er', 'hmm', 'hm', 'mm', 'mmm', 'ah', 'eh', 'oh', 'okay', 'ok', 'no', 'nope', 'please', 'now', 'hey', 'actually', 'just', 'right', 'oops', 'maya',
  'mya', 'maia', // her name as whisper base.en wrote it on spoken clips
  'but', 'so', 'well', 'yeah', 'yes', 'alright', 'look',
  'and']); // her own last word before it, left in the sound: "And stop."
/** As the editor's isStopPhrase (shared/voice.ts STOPS): both must agree what a stop is (test/ears.js compares). */
const STOPS = new Set(['stop', 'cancel', 'abort', 'halt', 'stop it', 'stop that', 'stop this', 'stop everything', 'stop working', 'cancel it', 'cancel that', 'cancel this', 'cancel everything', 'never mind', 'nevermind',
  // Said to a voice that talks: they only ever end something.
  'stop talking', 'be quiet', 'quiet', 'shut up', 'stop now', 'stop there', 'enough', "that's enough", 'thats enough', 'that is enough', 'quit', 'quit it', 'quit that']);
const WAITS = new Set(['wait', 'hold on', 'wait a moment', 'wait a minute', 'wait a second', 'hang on', 'one moment', 'one second', 'pause', 'freeze']);
const GOES = new Set(['go on', 'carry on', 'continue', 'keep going', 'resume']); // not "go ahead": that is a yes to a card
/**
 * A clause that begins like this stops or holds whatever follows ("stop the payment", "wait, not that one", "cancel the
 * order"): a needless pause is better than a "stop" that did nothing (docs/project/A-PLUS-REQUIREMENTS.md, 7).
 */
const BEGINS_STOP = /^(?:stop|cancel|abort|halt|never ?mind)(?: |$)/;
const BEGINS_WAIT = /^(?:wait|pause|hold (?:on|it|up|that|off|everything)|hang on|(?:just )?(?:a|one) (?:second|sec|moment|minute)|give me a (?:second|sec|moment|minute)|not yet)(?: |$)/;
/** "Don't send it!": held, since what it is about may be the next step. Not "don't stop", nor what is only talk. */
const BEGINS_DONT = /^(?:do not|don't|dont)(?! (?:stop|wait|pause|cancel|worry|forget|mind|know|think|you|we|i|they)\b)(?: |$)/;

/** The same asked for in more words: "Can you stop?", "I said wait", "I want you to stop". What follows is the word, or no word at all. */
const ASKED = /^(?:(?:can|could|will|would) you(?: please| just| maybe)*|(?:i|we) (?:said|say|told you to|want you to|need you to|would like you to)|(?:i'd|we'd) like you to|i'm (?:telling|asking) you to|let's|lets|let us) /;
/** "You can stop now": said of many things ("You can cancel any time", a television), so only with nothing more after it. */
const TOLD = /^(?:i think )?you (?:can|could|should|must|may|have to|need to|ought to|better)(?: please| just)* /;
const ALONE = /^(?:(?:stop|cancel|wait|pause|hold on|hang on|hold it|quit)(?: (?:it|that|this|please|here|there|now|right now|(?:for )?(?:a|one) (?:second|sec|moment|minute)|with that|doing (?:it|that|this)))*|never ?mind)$/;

const hersToDo = (said) => !!(ownCommand(said) || notesCommand(said) || endsTalk(said));
const CLAUSES = /[.!?;,…\n]+|\s[-–—]\s/;

/** One clause as one of the words: 'stop', 'wait', 'go' or null. `only`: controlWord. */
function clauseMeans(clause, only = false) {
  const w = words(clause).filter((x, i, all) => i === 0 || x !== all[i - 1]);
  while (w.length && AROUND.has(w[0])) w.shift();
  while (w.length > 1 && AROUND.has(w[w.length - 1]) && !STOPS.has(w.join(' '))) w.pop();
  if (w.length > 1 && w[0] === 'wait' && STOPS.has(w.slice(1).join(' '))) return 'stop'; // "wait, cancel"
  if (!w.length) return null;
  const said = w.join(' ');
  if (STOPS.has(said)) return 'stop';
  if (WAITS.has(said)) return 'wait';
  if (GOES.has(said)) return 'go';
  const asked = ASKED.exec(said) || TOLD.exec(said);
  if (asked) {
    const rest = said.slice(asked[0].length);
    const means = (only || TOLD.test(said)) && !ALONE.test(rest) ? null : clauseMeans(rest);
    return means === 'go' ? null : means;
  }
  // The Companion's own, about something else: "stop the timer", "pause the music", "stop taking notes", "stop listening".
  if (hersToDo(said)) return null;
  return BEGINS_STOP.test(said) ? 'stop' : BEGINS_WAIT.test(said) || BEGINS_DONT.test(said) ? 'wait' : null;
}

/**
 * What the words heard ask for: 'stop' when any clause of them is one ("Stop. Open Notes instead": it only stops), else
 * 'wait' when any is ("Wait, not that one"), 'go' only when nothing else was said with it; else null ("don't stop", "a
 * bus stop"). `only`: said to her, so a stop with a request after it is that request's too (the editor takes both).
 */
function controlWord(text, only = false) {
  // "My a stop": "Maya, stop", as whisper base.en wrote it on 3 of 12 spoken clips.
  const all = String(text == null ? '' : text).replace(/^\s*my a(?=\s)/i, 'Maya');
  if (/^\W*no\W+no\W+no\W*$/i.test(all)) return 'wait';
  const clauses = all.split(CLAUSES).filter((c) => words(c).some((w) => !AROUND.has(w)));
  const means = clauses.map((c) => clauseMeans(c, only));
  if (means.includes('stop')) return only && (means.includes(null) || clauses.some((c) => / (?:and|then) /.test(` ${words(c).join(' ')} `))) ? null : 'stop';
  if (means.includes('wait')) return 'wait';
  if (!means.length || means.some((m) => m !== 'go')) return null;
  return 'go';
}

/**
 * What whisper's words ask for where the small recognizer heard "stop" or "wait" in the same sound: as controlWord, also
 * for what whisper makes of those words ("Top.", "Weight."); 'ask' when one of them is there and it is not plain what
 * was meant ("he told me to stop"); null when it is plainly nothing of the kind ("don't stop", "a bus stop").
 */
function spottedWord(text) {
  const as = String(text == null ? '' : text).replace(/\b(?:top|stopp|stopped it)\b/gi, 'stop').replace(/\b(?:weight|waite|wade)\b/gi, 'wait');
  const means = controlWord(as);
  if (means === 'stop' || means === 'wait') return means;
  // "Stop the music" is plain too: hers to do, and none of the work's.
  const w = as.split(CLAUSES).filter((c) => !hersToDo(words(c).filter((x) => !AROUND.has(x)).join(' '))).flatMap(words);
  return w.some((x, i) => ['stop', 'cancel', 'wait', 'hold'].includes(x) && !noOrder(x, w[i - 1] || '', w[i - 2] || '')) ? 'ask' : means;
}
/** "Don't stop", "can't wait", "the stop button", "the next stop", "on hold". */
function noOrder(word, before, first) {
  const a = ['a', 'an', 'the', 'my', 'our', 'your', 'his', 'her', 'their', 'no'];
  if (a.includes(before) || (a.includes(first) && ['bus', 'next', 'last', 'first', 'full', 'pit', 'train', 'tram', 'short', 'long', 'quick'].includes(before)) || before === 'bus') return true;
  if (["don't", 'dont', 'never', 'not', "doesn't", "didn't", "won't"].includes(before)) return true;
  return word === 'wait' ? ["can't", 'cant', 'cannot', "couldn't"].includes(before) : word === 'hold' && before === 'on';
}

/** What whisper writes for a noise with no words in it, or for a hum: not somebody talking to her. */
const NOTHING = new Set(['you', 'thank you', 'thanks for watching', 'bye', 'the', 'so', 'i', 'a']);
/** The words in what was heard, none when it is only a sound. */
function realWords(text) {
  const w = words(text).filter((x) => !['um', 'umm', 'uh', 'uhh', 'erm', 'er', 'hmm', 'hm', 'mm', 'mmm', 'ah', 'eh', 'oh'].includes(x));
  return NOTHING.has(w.join(' ')) ? [] : w;
}

/** How loud each 20 ms of 16-bit samples is. */
function envelope(pcm) {
  const out = new Float32Array(Math.floor(pcm.length / 2 / vad.FRAME));
  for (let i = 0; i < out.length; i++) out[i] = vad.rms(pcm, i * vad.FRAME, (i + 1) * vad.FRAME);
  return out;
}

/** How closely two loudness curves move together (-1 to 1); 0 when one of them does not move. */
function alike(a, b, at) {
  let ma = 0, mb = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[at + i]; }
  ma /= n; mb /= n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[at + i] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

/** Her sound reaches the microphone this much later at most (the player's and the microphone's own delays). */
const LAG_MS = 700;
/** From here on the sound follows hers so closely that it is hers. Measured: docs/VOICE.md, "Stop without her name". */
const HERS = 0.8;
/** This much louder than her voice comes back, and it is somebody else (6 dB). */
const LOUDER = 2;
/** Words of hers that the small recognizer may take for one of its own. */
const NEAR = { stop: /stop|top\b|cancel|abort|mind/, wait: /w(?:ai|eigh)t|hold|hang|on\b|pau|second|moment|minute|don't/ };
/** Her words are kept this long after they were said. */
const KEEP_MS = 5000;

/**
 * What Maya is saying and when, piece by piece, to tell whether a word heard was hers: said(piece) as each piece goes to
 * the player ({ text, samples, rate }; without samples for the system's own voice), cut() when she is silenced.
 */
class HerVoice {
  /** listen(samples, rate, (words) => …): the small recognizer over her own sound (keywords.js hear), or null. */
  constructor({ now = Date.now, listen = null } = {}) { this.now = now; this.listen = listen; this.pieces = []; this.until = 0; this.heldAt = null; this.answer = 0; this.ratios = []; this.window = null; }

  /** A new answer begins: cut() ends the one before, and the pauses for nothing are counted again. */
  next() { this.cut(); this.answer++; }

  said({ text = '', samples = null, rate = 24000 }) {
    const at = Math.max(this.now(), this.until);
    let env = null;
    let ms = 400 * Math.max(1, words(text).length);
    if (samples && samples.length) {
      const hop = Math.round(rate / 50);
      env = new Float32Array(Math.floor(samples.length / hop));
      for (let i = 0; i < env.length; i++) { let sum = 0; for (let k = i * hop; k < (i + 1) * hop; k++) sum += samples[k] * samples[k]; env[i] = Math.sqrt(sum / hop); }
      ms = (samples.length / rate) * 1000;
    }
    const piece = { text, env, at, end: at + ms, words: null };
    this.pieces.push(piece);
    // When she says one of the words, from her sound itself: what the microphone hears of it comes just after.
    if (env && this.listen && Object.values(NEAR).some((re) => re.test(fold(text)))) this.listen(samples, rate, (w) => { piece.words = w.map((x) => ({ means: x.means, at: x.firstMs + (piece.skipped || 0) })); });
    this.until = at + ms;
    this.pieces = this.pieces.filter((p) => p.end > this.now() - KEEP_MS);
  }

  /** Whether her sound may be in the microphone now. */
  talking() { return this.heldAt != null || this.now() < this.until + LAG_MS; }
  /** Whether what she says now is her own sound, which the echo cancelling takes out (the system's voice is not). */
  known() { const now = this.now(); return this.pieces.some((p) => p.env && p.at <= now && p.end + LAG_MS > now) && !this.pieces.some((p) => !p.env && p.end + LAG_MS > now); }

  /** Paused, and going on: what was not said yet comes that much later. */
  hold() { if (this.heldAt == null) this.heldAt = this.now(); }
  goOn() {
    if (this.heldAt == null) return;
    const late = this.now() - this.heldAt;
    // The piece it paused in is taken as said from here on: its first part is over.
    for (const p of this.pieces) if (p.end > this.heldAt) { if (p.at < this.heldAt && p.env) { const gone = this.heldAt - p.at; p.env = p.env.subarray(Math.floor(gone / 20)); p.skipped = (p.skipped || 0) - gone; for (const w of p.words || []) w.at -= gone; p.at = this.heldAt; } p.at += late; p.end += late; }
    if (this.until > this.heldAt) this.until += late;
    this.heldAt = null;
  }

  cut() { this.until = 0; const now = this.heldAt ?? this.now(); this.heldAt = null; for (const p of this.pieces) p.end = Math.min(p.end, now); }

  /**
   * Whether the stretch heard from `from` to `to` (ms, this clock), taken as `means`, was her own voice. Only where what
   * she was saying then holds a word of that kind; then by how closely the sound follows hers, and, where that is not
   * clear, by whether she said that very word just before (`wordAt`, its start in the microphone: the end may be cut off where she was paused) and it is no louder than
   * her voice comes back here. No sound of hers to compare with (the system's voice): hers.
   */
  spoke(means, pcm, from, to, loose = false, wordAt = null) {
    const then = this.around(from, to);
    const kinds = { stop: /\b(?:stop|cancel|abort|halt|never ?mind|quiet|shut up)\b/, wait: /\b(?:wait|hold on|hang on|one (?:moment|second)|pause)\b/, go: /\b(?:go on|carry on|continue|keep going|resume)\b/ };
    // Loosely: any word of hers that the small recognizer may have taken it from ("stopped", "top", "weight").
    const holds = then.filter((p) => (loose ? NEAR : kinds)[means].test(fold(p.text)));
    if (!holds.length) {
      // Her "Stopped." comes back as "Stop." to whisper: hers when the sound is; she would stop, say so, and hear it again.
      if (!loose && then.some((p) => p.env && NEAR[means]?.test(fold(p.text)))) { const alike = this.follows(pcm, to, then); return { hers: alike >= HERS, alike: Math.round(alike * 100) / 100 }; }
      // The small recognizer makes a "stop" of other words too ("red button", heard from the middle on): hers when the
      // sound is hers, and no louder than hers comes back here.
      const alike = loose && then.some((p) => p.env) ? this.follows(pcm, to, then) : 0;
      return { hers: alike >= HERS && this.louder(pcm, from, to) !== true, alike: Math.round(alike * 100) / 100 };
    }
    if (holds.some((p) => !p.env)) return { hers: true, alike: 1 };
    const best = this.follows(pcm, to, then);
    const said = holds.some((p) => (p.words || []).some((w) => w.means === means && (wordAt == null ? p.at + w.at >= from - LAG_MS && p.at + w.at <= to : wordAt - (p.at + w.at) >= -200 && wordAt - (p.at + w.at) <= LAG_MS)));
    const louder = this.louder(pcm, from, to);
    return { hers: best >= HERS || (said && (louder == null ? best >= 0.5 : !louder)), alike: Math.round(best * 100) / 100 };
  }

  /** How loud she was from `from` to `to`, at most, with the delay her sound may have. */
  loudest(from, to) {
    const over = this.heldAt ?? Infinity;
    let max = 0;
    for (const p of this.pieces) for (let i = Math.max(0, Math.floor((from - LAG_MS - p.at) / 20)); p.env && i < p.env.length && p.at + i * 20 < Math.min(to, p.end, over); i++) max = Math.max(max, p.env[i]);
    return max;
  }

  /** The microphone while nobody is known to speak over her: how much of her comes back, learnt half a second at a time. */
  heard(pcm) {
    const now = this.now();
    if (this.heldAt != null || !this.known()) { this.window = null; return; }
    this.window ??= { from: now, sum: 0, n: 0 };
    for (let i = 0; i + 1 < pcm.length; i += 2) { const s = pcm.readInt16LE(i) / 32768; this.window.sum += s * s; }
    this.window.n += pcm.length / 2;
    if (now - this.window.from < 500) return;
    const { from, sum, n } = this.window;
    this.window = null;
    let hers = 0, frames = 0;
    for (const p of this.pieces) for (let i = 0; p.env && i < p.env.length; i++) { const t = p.at + i * 20 + 150; if (t >= from && t < now) { hers += p.env[i] * p.env[i]; frames++; } }
    if (frames < 20 || hers / frames < 1e-4) return;
    this.ratios = [...this.ratios, Math.sqrt(sum / n / (hers / frames))].slice(-40);
  }

  /** Whether this sound is louder than her own voice comes back here; null while that is not known yet. */
  louder(pcm, from, to) {
    // The lower ones: in the others somebody may have spoken too.
    if (this.ratios.length < 4) return null;
    const back = [...this.ratios].sort((a, b) => a - b)[Math.floor(this.ratios.length * 0.4)];
    const loud = [...envelope(pcm)].sort((a, b) => b - a);
    return loud[Math.floor(loud.length / 5)] / 32768 > LOUDER * back * this.loudest(from, to);
  }

  /** What she was saying then: what she had paused before is not. */
  around(from, to) { const over = this.heldAt ?? Infinity; return this.pieces.filter((p) => p.at < Math.min(to, over) && Math.min(p.end, over) + LAG_MS > from); }

  /** Whether these words, heard then, are her own coming back: most of them are what she was saying, and the sound follows hers. */
  echoes(text, pcm, from, to) {
    const then = this.around(from, to);
    const said = new Set(then.flatMap((p) => words(p.text)));
    const heard = words(text);
    const same = heard.filter((w) => said.has(w)).length / Math.max(1, heard.length);
    if (heard.length >= 4 && same >= 0.8) return true;
    // A few words made of a little of her are often wrong ones ("I can't." of "I could stop…"): then the sound decides.
    const alike = this.follows(pcm, to, then);
    if (alike >= (same >= 0.6 ? 0.6 : HERS)) return true;
    // A word or two that whisper made of the start of her own "Stop" ("Up."), where she was paused in it.
    return heard.length <= 2 && alike >= 0.5 && then.some((p) => (p.words || []).some((w) => p.at + w.at >= from - LAG_MS && p.at + w.at <= to));
  }

  /**
   * How closely the sound that ended at `to` follows her loudness then (0 to 1), whatever the delay up to LAG_MS. Paused
   * since, her sound stopped there, but for what was already on its way: the better of the two counts.
   */
  follows(pcm, to, then) {
    // Her loudness from LAG_MS before the stretch to its end, and the best fit of the stretch in it.
    const mic = envelope(pcm);
    const start = to - mic.length * 20 - LAG_MS;
    let best = 0;
    for (const over of this.heldAt == null ? [Infinity] : [this.heldAt, Infinity]) {
      const hers = new Float32Array(mic.length + Math.ceil(LAG_MS / 20) + 5);
      for (const p of then) {
        if (!p.env) continue;
        const first = Math.round((p.at - start) / 20);
        for (let i = 0; i < p.env.length; i++) if (first + i >= 0 && first + i < hers.length && p.at + i * 20 < Math.min(p.end, over)) hers[first + i] = p.env[i];
      }
      for (let at = 0; at + mic.length <= hers.length; at++) best = Math.max(best, alike(mic, hers, at));
    }
    return best;
  }
}

/**
 * The ears. push(pcm) with the microphone's sound as it comes; start() / stop(). transcribe(pcm, { plain }) resolves { text };
 * plain: without telling the recognizer the words.
 * allowed(): false while something else hears the person already. her: a HerVoice. onControl({ means, heard, wordEndAt,
 * at }) for a word taken: `wordEndAt` is when the sound of it ended, by this clock. While she speaks: onHush() when
 * somebody speaks over her, then onGoOn() when it was nothing, or onWords({ text, sound }) with the sound since it began. onDropped(why, text) tells the bench.
 * spot: the small recognizer (keywords.js), or null. A phrase of it that may be the person's: onPause() (the work waits),
 * then onControl, or onResume() when whisper heard that it was none, or onUnsure() when nobody can tell.
 */
class ControlEars {
  constructor({ transcribe, onControl, allowed = () => true, her = null, onFailure = () => {}, onDropped = () => {}, onHush = () => {}, onGoOn = () => {}, onWords = () => {}, spot = null, onPause = () => {}, onResume = () => {}, onUnsure = () => {}, now = Date.now, pauseMs = PAUSE_MS, endMs = END_MS, minMs = MIN_MS, maxMs = MAX_MS, againMs = AGAIN_MS, minRms = 300 }) {
    Object.assign(this, { transcribe, onControl, allowed, her, onFailure, onDropped, onHush, onGoOn, onWords, spot, onPause, onResume, onUnsure, now, pauseMs, endMs, minMs, maxMs, againMs, minRms });
    this.part = 0; // goes up when the speech goes on: a look at less of it no longer counts
    this.on = false;
    this.gen = 0;
    this.busy = false;
    this.waiting = []; // what came while whisper worked, oldest first
    this.st = null; // the stretch of speech now: { startMs, spotMs, taken, doubt }
    this.floor = null;
    this.took = { means: null, at: -Infinity };
    this.barge = null; // { at }: she is paused, and it is not known yet for what
    this.misfires = { answer: -1, n: 0 };
    this.recent = [];
    this.recentBytes = 0;
    this.fresh();
  }

  start() { if (this.on) return; this.on = true; this.gen++; this.floor = null; this.fresh(); }
  stop() { this.on = false; this.gen++; for (const j of this.waiting) j.pcm.fill(0); this.waiting = []; this.barge = null; this.forget(); this.fresh(); this.spot?.close(); this.st = null; }
  forget() { for (const p of this.recent) p.fill(0); this.recent = []; this.recentBytes = 0; }
  fresh() { if (this.ep) { this.floor = this.ep.floor; this.ep.clear(); } this.ep = null; this.lookedMs = 0; this.part++; }

  push(pcm) {
    if (!this.on || !pcm || !pcm.length) return;
    if (!this.ep) {
      this.ep = new vad.Endpointer({ pauseMs: this.pauseMs, endMs: this.endMs, minRms: this.minRms });
      if (this.floor != null) this.ep.floor = this.floor;
    }
    const ep = this.ep;
    this.keep(pcm);
    if (!this.barge) this.her?.heard?.(pcm);
    const events = ep.push(pcm);
    if (events.some((ev) => ev.type === 'start')) this.spotFrom(ep, events.find((ev) => ev.type === 'start').atMs - 60);
    else if (this.st && !this.st.over) this.feed(this.st, pcm);
    if (this.st?.doubt && this.now() - this.st.doubt.at > DOUBT_MS) this.unsure(this.st);
    for (const ev of events) {
      if (ev.type === 'start') { this.startMs = ev.atMs - 60; this.lookedMs = this.startMs; }
      else if (ev.type === 'resume') { this.part++; this.st?.froms.push(ev.atMs - 20); }
      else if (ev.type === 'pause') { if (this.st) { this.st.pads.push(this.st.fed); this.st.fed += SETTLE_MS; } this.spot?.settle(SETTLE_MS); if (ep.speechEndMs - this.startMs >= WORD_MS) this.look(ep.audio(100), ep.nowMs - ep.speechEndMs, this.part); }
      else if (ev.type === 'end') {
        const long = ep.speechEndMs - this.startMs;
        if (long >= this.minMs && long < WORD_MS) this.look(ep.audio(100), ep.nowMs - ep.speechEndMs, this.part);
        // The look at it may still be on its way: it counts.
        const { part } = this;
        if (this.st) { this.st.over = true; this.sure(this.st, ep); }
        this.fresh();
        this.part = part;
        // Over, and nobody looks at it (too short), or nothing came of it.
        if (this.barge && !this.barge.named && !this.busy) this.goOn();
        return;
      }
    }
    if (this.st && !this.st.over) this.sure(this.st, ep);
    if (ep.heardSpeech && !ep.paused && !this.barge && ep.speechEndMs - this.startMs >= BARGE_MS && this.mayHush() && this.overHer(ep)) {
      this.barge = { at: this.now() };
      this.her.hold();
      this.onHush();
    }
    if (this.barge && !this.busy) {
      const { at, named } = this.barge;
      if (named && !ep.heardSpeech && this.now() - named.at > NAMED_MS) this.words('', named.from);
      else if (!named && this.now() - at > BARGE_WAIT_MS) this.goOn();
    }
    if (ep.heardSpeech && ep.nowMs - this.lookedMs >= this.maxMs) {
      // Still going: its last maxMs, and again after againMs more. A sound that never pauses raises the room's quiet.
      this.look(Buffer.concat(ep.kept), 0, null);
      this.lookedMs = ep.nowMs - (this.maxMs - this.againMs);
      while (ep.keptBytes > this.maxMs * BYTES_PER_MS) { const f = ep.kept.shift(); ep.keptBytes -= f.length; f.fill(0); }
      if (ep.nowMs - this.startMs > 10_000) { const e = [...envelope(Buffer.concat(ep.kept))].sort((a, b) => a - b); ep.floor = Math.max(ep.floor, e[Math.floor(e.length / 10)] || 0); }
    }
  }

  /** The small recognizer hears each stretch from a little before its first sound. */
  spotFrom(ep, startMs) {
    const sound = Buffer.concat([...ep.kept, ep.pending]);
    const st = (this.st = { startMs, spotMs: ep.nowMs - ep.keptBytes / BYTES_PER_MS, taken: null, doubt: null, over: false, fed: 0, pads: [], froms: [startMs] });
    if (!this.spot?.open((w) => { if (this.on) this.spotted(st, ep, w); })) return;
    this.feed(st, sound);
  }

  feed(st, pcm) { st.fed += pcm.length / BYTES_PER_MS; this.spot?.push(pcm); }

  /** Whether a word there is the first of what was said, or the first after a pause ("Maya … stop"). */
  opens(st, at) { return st.froms.some((from) => at > from - 150 && at - from <= LEAD_MS); }

  /** A moment in what the small recognizer heard, by the sound's own clock: without the quiet it was given to decide. */
  when(st, ms) { return st.spotMs + ms - st.pads.reduce((n, at) => n + Math.max(0, Math.min(SETTLE_MS, ms - at)), 0); }

  /** The small recognizer heard one of its phrases in this stretch. */
  spotted(st, ep, w) {
    // Only with whisper is "go on" one: it lets something begin.
    if (w.means === 'go') { st.go = this.opens(st, this.when(st, w.firstMs)); return; }
    if (st.taken === 'stop' || st.taken === w.means || !this.allowed()) return;
    const first = this.when(st, w.firstMs);
    const last = this.when(st, w.lastMs);
    // "Don't stop": the "stop" in it, which one of its two looks may hear alone, is whisper's to judge.
    if (w.means === 'none') { st.none = last; if (st.doubt && Math.abs(st.doubt.last - last) < 400) st.doubt.starts = false; return; }
    const sound = Buffer.concat(ep.kept);
    const to = this.now();
    if (sound.length && this.her) {
      const whose = this.her.spoke(w.means, sound, to - sound.length / BYTES_PER_MS, to, true, to - (ep.nowMs - first));
      if (whose.hers) { this.onDropped(`her own voice (${whose.alike})`, w.phrase); return; }
    }
    const was = st.doubt;
    st.doubt = { means: w.means, phrase: w.phrase, at: was?.at ?? to, starts: this.opens(st, first) && !(Math.abs((st.none ?? -Infinity) - last) < 400), last };
    if (!was) this.onPause();
    this.sure(st, ep);
  }

  /** Said on its own, but for an "it" or "that": it counts, before whisper has looked. */
  sure(st, ep) {
    if (!st?.doubt?.starts || ep.speechEndMs - st.doubt.last > TAIL_MS || !(st.over || (ep.paused && ep.nowMs - ep.speechEndMs >= SURE_MS))) return;
    this.taken(st, st.doubt, this.now() - (ep.nowMs - ep.speechEndMs));
  }

  taken(st, w, wordEndAt) {
    st.taken = w.means;
    st.doubt = null;
    this.take(w.means, w.phrase, wordEndAt, 'small');
  }

  take(means, heard, wordEndAt, by) {
    if (this.took.means === means && this.now() - this.took.at < SAME_MS) return;
    this.took = { means, at: this.now() };
    this.barge = null;
    this.onControl({ means, heard, wordEndAt, at: this.now(), by });
  }

  /** Whisper could not tell either: the work stays held, and she asks. */
  unsure(st) {
    const { phrase } = st.doubt;
    st.doubt = null;
    this.onUnsure(phrase);
  }

  /** The last RECENT_MS while she speaks; dropped once she does not. */
  keep(pcm) {
    if (!this.her?.talking()) { if (this.recent.length) this.forget(); return; }
    this.recent.push(Buffer.from(pcm));
    this.recentBytes += pcm.length;
    while (this.recentBytes > RECENT_MS * BYTES_PER_MS) { const p = this.recent.shift(); this.recentBytes -= p.length; p.fill(0); }
  }

  /** The voice now is no quieter than somebody's over her would be: what is left of her own does not silence her. */
  overHer(ep) {
    const sound = Buffer.concat(ep.kept.slice(-Math.ceil(BARGE_MS / 20)));
    const now = this.now();
    return this.her.louder?.(sound, now - BARGE_MS, now) !== false;
  }

  mayHush() {
    const { her } = this;
    if (!her || !her.known() || !this.allowed()) return false;
    if (this.misfires.answer !== her.answer) this.misfires = { answer: her.answer, n: 0 };
    return this.misfires.n < MISFIRES;
  }

  /** It was nothing: she goes on. */
  goOn() {
    this.barge = null;
    this.misfires.n++;
    this.her.goOn();
    this.onGoOn();
  }

  /** Somebody said other words over her, from `from` on (ms): she stays silent, and what was said is handed on. */
  words(text, from) {
    const since = Math.min(this.recentBytes, Math.ceil(((this.now() - from + 300) * BYTES_PER_MS) / 2) * 2);
    const all = Buffer.concat(this.recent);
    const sound = Buffer.from(all.subarray(all.length - since));
    all.fill(0);
    this.forget();
    this.barge = null;
    this.onWords({ text, sound });
  }

  /** part: the speech as far as it went (`null`: a piece of speech that goes on, which counts whatever comes). */
  look(sound, quietMs, part) {
    const pcm = Buffer.from(sound.subarray(Math.max(0, sound.length - this.maxMs * BYTES_PER_MS)));
    const at = this.now();
    const job = { pcm, part, st: this.st, wordEndAt: at - quietMs, from: at - pcm.length / BYTES_PER_MS, to: at };
    if (!this.busy) { this.run(job); return; }
    // More of the same words replaces the shorter look at them; anything else waits its turn.
    const last = this.waiting[this.waiting.length - 1];
    if (last && last.st === job.st && part !== null && last.part !== null && last.from >= job.from - 40) { last.pcm.fill(0); this.waiting.pop(); }
    this.waiting.push(job);
  }

  /** The oldest that wait, joined with a little quiet between them: each was speech of its own. */
  joined() {
    const parts = [this.waiting.shift()];
    let bytes = parts[0].pcm.length;
    while (this.waiting.length && bytes + this.waiting[0].pcm.length <= JOIN_MS * BYTES_PER_MS) { bytes += this.waiting[0].pcm.length; parts.push(this.waiting.shift()); }
    if (parts.length === 1) return parts[0];
    const last = parts[parts.length - 1];
    return { ...last, parts, pcm: Buffer.concat(parts.flatMap((p) => [p.pcm, Buffer.alloc(300 * BYTES_PER_MS)])), from: parts[0].from, wordEndAt: parts[0].wordEndAt };
  }

  async run(job) {
    const gen = this.gen;
    this.busy = true;
    try {
      if (!this.allowed()) { this.onDropped('not now', ''); return; }
      const r = await this.transcribe(job.pcm);
      const text = String((r && r.text) || '').trim();
      if (gen !== this.gen || !this.on || !this.allowed()) return;
      const sts = [...new Set((job.parts || [job]).map((p) => p.st).filter(Boolean))];
      const doubted = sts.some((x) => x.doubt && job.to >= x.doubt.at);
      const spotted = doubted ? spottedWord(text) : null;
      const means = spotted === 'stop' || spotted === 'wait' ? spotted : controlWord(text);
      // Taken already, sooner, by the small recognizer; whisper may still make a stop of a wait.
      if (sts.some((x) => x.taken) && !(means === 'stop' && sts.some((x) => x.taken === 'wait'))) return;
      if (means !== 'stop' && means !== 'wait') {
        for (const x of sts) {
          if (!x.doubt) continue;
          // Nothing whisper could write down, but the small one heard it: at the start of the words it counts, else she asks.
          if (!realWords(text).length) { if (x.doubt.starts) { this.taken(x, x.doubt, job.wordEndAt); return; } this.unsure(x); }
          else if (job.to >= x.doubt.at) {
            // The word is there, and it is not plain what was meant: it stays held, and she asks. Not for her own words.
            // (Over her, what was said is handed on below, and the work stays held all the same: main.js bargeIn.)
            if (spotted === 'ask' && !this.barge && !(this.her?.talking() && this.her.echoes(text, job.pcm, job.from, job.to))) { this.unsure(x); continue; }
            x.doubt = null;
            if (!this.barge) this.onResume();
          }
        }
      }
      if (!means) {
        if (!this.her?.talking() || !this.her.known() && !this.barge) { this.onDropped('other words', text); return; }
        // A noise, or a voice too short to tell: she goes on. A longer voice that was not understood is somebody all the same.
        const voiceMs = job.pcm.length / BYTES_PER_MS - EDGES_MS;
        if (!realWords(text).length && !(this.barge && words(text).length > 1 && voiceMs >= UNHEARD_MS)) { this.onDropped('no words', text); return; }
        // Only "Maya" or "okay" so far: she stays silent, and what she is told comes next ("Maya … stop"; push).
        if (this.barge && words(text).every((w) => AROUND.has(w))) { this.barge.named ??= { at: this.now(), from: job.from }; this.onDropped('goes on', text); return; }
        if (this.her.echoes(text, job.pcm, job.from, job.to) || (!this.barge && this.her.louder?.(job.pcm, job.from, job.to) === false)) { this.onDropped('her own words', text); return; }
        this.words(text, job.from);
        return;
      }
      if (job.part !== null && job.part !== this.part && means === 'go') { this.onDropped('they went on', text); return; }
      // The words whisper is told to expect are what it makes of a loud fan ("Go on.", every time): a "go on" counts only
      // when it hears it without being told, or the small recognizer heard it too.
      if (means === 'go' && !sts.some((x) => x.go) && controlWord((await this.transcribe(job.pcm, { plain: true }))?.text) !== 'go') { this.onDropped('not sure', text); return; }
      if (gen !== this.gen || !this.on || !this.allowed()) return;
      const whose = { hers: !!this.her, alike: 0 };
      for (const p of this.her ? job.parts || [job] : []) { const w = this.her.spoke(means, p.pcm, p.from, p.to); if (!w.hers) whose.hers = false; whose.alike = w.alike; }
      if (whose.hers) { this.onDropped(`her own voice (${whose.alike})`, text); return; }
      for (const x of sts) { x.taken = means; x.doubt = null; }
      this.take(means, text, job.wordEndAt, 'whisper');
    } catch (err) {
      if (gen === this.gen) {
        this.onFailure(err);
        // Not known what it was: she stays silent, and the open conversation's listener hears it again.
        if (this.barge) this.words('', job.from);
      }
    } finally {
      for (const p of job.parts || []) p.pcm.fill(0);
      job.pcm.fill(0);
      this.busy = false;
      if (this.waiting.length && this.on) this.run(this.joined());
      else {
        // Nothing came of it and the voice is over.
        if (this.on && this.barge && !this.barge.named && (!this.ep || !this.ep.heardSpeech)) this.goOn();
      }
    }
  }
}

/** The microphone without echo cancelling, no louder than this (of 32768) while she speaks: none of her sound comes back. */
const NO_ECHO = 200;
/** So much of her own sound must have been compared, in ms, and it must have been this loud. */
const GUARD_MS = 3000; // much longer than her sound may take to come back: 1.8 s was seen on a busy computer
/** Of a loud sound this much is compared with hers. */
const GUARD_HEAR_MS = 600;
const GUARD_LOUD = 0.01;

/**
 * Which of the microphone's two sounds is listened to: the one the browser took her voice out of, or the one as it is.
 * With headphones, or her sound turned low, there is nothing to take out, and what the browser then takes are parts of
 * the person's words: in the real app 4 of 10 short words said while she spoke were gone (docs/VOICE.md). So once it is seen
 * that nothing of her comes back, the sound as it is counts, until her voice is in it again (the headphones came off).
 */
class EchoGuard {
  /** `none`: as it was when the app ran last (a wrong one is put right within a second of her voice); `onChange(none)`. */
  constructor(her, { none = false, onChange = () => {} } = {}) { Object.assign(this, { her, none, onChange, quiet: 0, kept: [] }); }

  set(none) { if (this.none === none) return; this.none = none; this.quiet = 0; this.onChange(none); }

  /** Both 16 kHz, 16-bit, of the same moment; the one to listen to. */
  pick(clean, raw) {
    if (!raw || raw.length !== clean.length) return clean;
    const now = this.her.now();
    const ms = raw.length / BYTES_PER_MS;
    if (this.her.heldAt != null || !this.her.known() || this.her.loudest(now - ms - 200, now) < GUARD_LOUD) { this.kept = []; return this.none ? raw : clean; }
    if (vad.rms(raw, 0, raw.length / 2) < NO_ECHO) { this.quiet += ms; if (this.quiet >= GUARD_MS) this.set(true); }
    else {
      this.quiet = 0;
      // Loud: hers, or somebody's. Hers when it follows her.
      this.kept.push(raw);
      this.kept = this.kept.slice(-Math.ceil(GUARD_HEAR_MS / ms));
      if (this.kept.length * ms >= GUARD_HEAR_MS && this.her.follows(Buffer.concat(this.kept), now, this.her.around(now - GUARD_HEAR_MS, now)) >= 0.75) this.set(false);
    }
    return this.none ? raw : clean;
  }
}

/** What whisper is told came before: the words it listens for, as said, so a short "Stop." is not taken for "Up." */
const PROMPT = 'Stop. Cancel that. Wait. Hold on. Go on. Maya, stop.';

module.exports = { BARGE_MS, realWords, controlWord, spottedWord, clauseMeans, envelope, HerVoice, EchoGuard, ControlEars, PROMPT, STOPS, WAITS, GOES, PAUSE_MS, END_MS, MAX_MS, AGAIN_MS, LAG_MS, HERS, SAME_MS };
