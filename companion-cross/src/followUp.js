// Keep Listening (voice.talkWindowMs): after an answer the microphone stays open without the name, so anything said in
// the room is heard too. On Windows, background talk was sent to the agent as new requests ("That no one", "atlanta
// and"). This decides, for words heard in that window without the wake word, whether they go to the agent or are
// dropped. No Electron here: tested by test/run.js.
//
// What it looks at, and why only these (they are what the recognizers really give, voice-win.js):
// - the words. Both recognizers give them: Windows' own (System.Speech dictation) and whisper-cli.
// - confidence (0–1), only from Windows' own recognizer: the least sure phrase heard (voice-win.js Said). whisper-cli
//   is run with -otxt and gives no confidence and no no-speech probability, so for it there is none.
// - a closing "?": whisper writes punctuation (voice-win.js `finished` relies on it), so a question shows as one.
// - the name: "Hey Maya, …" (wake.matchWakeAny), or whisper's listener saying it took the name off the front (`named`).
// - whether Maya's last words were a question (the editor's askLine ends them with "?"): then the next words are the
//   answer ("the blue one", "yes"), not a request.
// Not used: when the speech started. Windows' recognizer gives no start time, and whisper's words come only after a
// pause and a transcription, so the time of the first words is not when the person began. How long it waits for
// speech to start is the window itself (main.js voiceWatch ends a follow-up that hears nothing for that long).

const wake = require('./wake');
const unfinished = require('./unfinished');

/** Below this confidence (Windows' recognizer only) the words are dropped. A first value: unverified against recordings. */
const MIN_CONFIDENCE = 0.3;
/** A request needs this many words unless it is a known short command ("stop", "undo", "again"). */
const MIN_WORDS = 2;

/** Said before or around a request without changing it: "and make it blue", "okay, now open Chrome". */
const LEADING = new Set(['um', 'umm', 'uh', 'uhh', 'erm', 'er', 'hmm', 'hm', 'mm', 'mmm', 'ah', 'eh', 'oh', 'okay', 'ok', 'and', 'also', 'now', 'then', 'so', 'but', 'well', 'alright', 'right', 'actually', 'wait', 'no', 'nope', 'yes', 'yeah', 'yep', 'just', 'hey', 'please', 'maybe', 'oops', 'thanks', 'cheers', 'great', 'perfect', 'cool', 'nice', 'good']);
/** Only sound, not words. */
const NOISE = new Set(['um', 'umm', 'uh', 'uhh', 'erm', 'er', 'hmm', 'hm', 'mm', 'mmm', 'ah', 'eh', 'oh']);
/** A stop said on its own, as the editor reads it (its isStopPhrase): these must still stop a running request. */
const STOPS = new Set(['stop', 'cancel', 'abort', 'halt', 'stop it', 'stop that', 'stop this', 'stop everything', 'stop working', 'cancel it', 'cancel that', 'cancel this', 'cancel everything', 'never mind', 'nevermind', 'enough', "that's enough", 'that is enough', 'quit', 'quit it', 'quit that']);
/** One word that is a whole request (the editor's instant "again" and "more", and the usual short ones). */
const SHORT = new Set(['stop', 'cancel', 'abort', 'halt', 'nevermind', 'undo', 'redo', 'again', 'more', 'continue', 'help']);
/** The verbs a request starts with ("make it blue", "open Chrome", "scroll down"). */
const VERBS = new Set(('open close quit exit launch start restart run stop cancel make change set turn switch show hide find search look go scroll '
  + 'click press tap type write add remove delete create build fix try use move put copy paste cut save send reply read tell give check test '
  + 'update rename undo redo play pause resume skip explain help do keep continue repeat install uninstall deploy commit push pull merge revert '
  + 'format zoom select call email message schedule remind book take get bring increase decrease raise lower mute unmute maximize minimize '
  + 'reload refresh summarize summarise translate describe list sort count compare calculate convert draw plan generate publish upload download '
  + 'print share apply accept approve allow deny reject finish wait edit insert replace clear empty reset enable disable connect disconnect '
  + 'sign log sync review align center centre resize enlarge shrink highlight navigate visit browse fill submit choose pick drag drop '
  + 'mark star pin unpin rewrite refactor debug lint compile clean tidy shorten lengthen bump slow speed').split(/\s+/));
/** What a question starts with. */
const QUESTIONS = new Set(['what', "what's", 'whats', 'why', 'how', "how's", 'where', "where's", 'when', 'who', "who's", 'which', 'whose', 'is', "isn't", 'are', "aren't", 'can', "can't", 'could', 'would', 'will', "won't", 'do', 'does', "doesn't", 'did', "didn't", 'should', 'shall']);
/** "I want…", "let's…": a request in other words. */
const ASKING = /^(?:i (?:want|need|wanna|would like)|i'd like|we (?:need|want)|let's|lets|let me|let us)\b/;
/** About what was just done: "it's still red", "that didn't work", "this is wrong". */
const FEEDBACK = /^(?:it|that|this)(?:'s| is| was)? (?:not|still|wrong|broken|too|missing|better|worse|fine|good|great|perfect|almost|close|empty|blank)\b|^(?:it|that|this) (?:isn't|wasn't|doesn't|didn't|won't|can't|failed|broke|works|worked|looks)\b/;
/** The editor's instant tab and repeat commands that do not start with a verb ("next tab", "a bit more", "same again"). */
const INSTANT = /^(?:the )?(?:next|previous|prev|last) (?:tab|song|track|page|one)$|^(?:a (?:little|bit|little bit|lot) |much |some )?more$|^(?:same again|one more time)$/;

/**
 * What a lead-in before a request starts with: where or when the request is about ("In the South region, last quarter,
 * which product…", "For this file, add tests"). Only these: other words before a comma stay background talk.
 */
const LEAD_IN = new Set(['in', 'on', 'at', 'for', 'from', 'by', 'during', 'after', 'before', 'within', 'over', 'under', 'across', 'around',
  'since', 'until', 'between', 'last', 'next', 'this', 'today', 'tomorrow', 'yesterday', 'tonight', 'first', 'here', 'there']);
/** A lead-in is short: a clause of more words is a sentence of its own. */
const LEAD_IN_WORDS = 5;

/** Lower case words, the apostrophe kept ("that's"), any recognizer's curly one made straight. */
function words(text) {
  return String(text == null ? '' : text).replace(/[‘’]/g, "'").toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '')
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ').split(/\s+/).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
}

/**
 * The words after the lead-ins at the start ("In the South region, last quarter, which product…" → "which product…"),
 * or null when it does not start with one, or nothing comes after them. A lead-in is a clause up to a comma, of at most
 * LEAD_IN_WORDS words, whose first word is in LEAD_IN.
 */
function afterLeadIns(text) {
  const clauses = String(text == null ? '' : text).split(',');
  let n = 0;
  while (n < clauses.length - 1) {
    const w = words(clauses[n]);
    if (!w.length || w.length > LEAD_IN_WORDS || !LEAD_IN.has(w[0])) break;
    n++;
  }
  const rest = clauses.slice(n).join(',').trim();
  return n && words(rest).length ? rest : null;
}

/** A word or two and then a sentence of its own ("Amire. Make a table with 3 columns"): { first, rest }, or null. */
function opening(text) {
  const m = /^\s*([^.!?,]+)[.!?,]+\s+(\S.*)$/s.exec(String(text == null ? '' : text));
  return m && words(m[1]).length <= 2 && words(m[2]).length ? { first: m[1], rest: m[2] } : null;
}
/** Her name as whisper base.en wrote it in noise or a hurry ("Amire", "Meyer", "Myr", "A Maya"). */
const NEAR_NAME = /^(?:(?:hey|hi|a|ey) ?)?a?m[aeiy][aeiyr]{1,3}$/;
/** A request with her misheard name taken off its front. It never makes the words count as said to her by name. */
function withoutMisheardName(text) {
  const o = opening(text);
  return o && NEAR_NAME.test(words(o.first).join(' ')) ? o.rest : text;
}

/** Whether something said ends with a question ("Which file?", "…the red one or the blue one?”"). */
function asks(text) {
  return /\?["”’)\]]*$/.test(String(text == null ? '' : text).trimEnd());
}

/** Words that go on from an unfinished request are taken for this long after it was heard (CONTINUE_MS). */
const CONTINUE_MS = 5000;

/**
 * Whether new words may go on from the last thing sent: it stopped mid-thought ("Hi, please open", unfinished.js) and
 * was heard less than CONTINUE_MS ago. `last`: { text, at } of the last utterance sent to the editor, or null.
 */
function continuesLast(last, now = Date.now()) {
  return !!last && typeof last.text === 'string' && Number.isFinite(last.at) && now - last.at >= 0 && now - last.at < CONTINUE_MS && unfinished.isUnfinished(last.text);
}

/**
 * Words heard in the window after an answer, without the wake word: go to the agent, or drop them.
 * { text, confidence (Windows' recognizer only), named (whisper took the name off the front), names, bare (the name
 * alone wakes it), asked (Maya's last words were a question), continues (the last utterance sent stopped mid-thought
 * moments ago: continuesLast) } → { send, why }.
 * The Companion's own phrases ("that's all", "pause the music", "take notes") are acted on before this (main.js).
 */
function judge({ text, confidence, named = false, names = [], bare = false, asked = false, continues = false } = {}) {
  const all = words(text);
  if (!all.length || all.every((w) => NOISE.has(w))) return { send: false, why: 'empty' };
  // Said to her by name: as when the wake word starts it, never filtered.
  if (named || wake.matchWakeAny(String(text), names, bare)) return { send: true, why: 'named' };
  if (typeof confidence === 'number' && Number.isFinite(confidence) && confidence < MIN_CONFIDENCE) return { send: false, why: 'unsure' };
  // She asked something: the next words are the answer, whatever their shape.
  if (asked) return { send: true, why: 'answer' };
  // The rest of a request a pause cut ("Hi, please open" … "YouTube"): the editor joins it to the start.
  if (continues) return { send: true, why: 'continues' };
  const rest = [...all];
  // "Thank you, now open Notes": the thanks goes, the request stays.
  while (rest.length && (LEADING.has(rest[0]) || (rest[0] === 'thank' && rest[1] === 'you'))) rest.splice(0, rest[0] === 'thank' ? 2 : 1);
  if (!rest.length) return { send: false, why: 'filler' };
  const said = rest.join(' ');
  const trimmed = [...rest];
  while (trimmed.length > 1 && LEADING.has(trimmed[trimmed.length - 1])) trimmed.pop();
  if (STOPS.has(trimmed.join(' '))) return { send: true, why: 'stop' };
  if (rest.length === 1) return SHORT.has(rest[0]) || INSTANT.test(said) ? { send: true, why: 'command' } : { send: false, why: 'fragment' };
  if (rest.length < MIN_WORDS) return { send: false, why: 'fragment' };
  if (INSTANT.test(said)) return { send: true, why: 'command' };
  if (VERBS.has(rest[0]) || ASKING.test(said)) return { send: true, why: 'request' };
  if (QUESTIONS.has(rest[0]) || asks(text)) return { send: true, why: 'question' };
  if (FEEDBACK.test(said)) return { send: true, why: 'feedback' };
  // A request after where or when it is about: judged by what follows the lead-ins ("In the South region, last quarter,
  // which product had the lowest margin" was dropped: it starts with "in"). Background talk with a lead-in ("In the
  // morning, we went out") still reads as no request.
  const after = afterLeadIns(text);
  if (after !== null) {
    const r = judge({ text: after, confidence });
    if (r.send) return { send: true, why: `${r.why} after a lead-in` };
  }
  // Her name misheard before it: what follows counts as it would alone. Only then: after any word or two ("Anna. Open
  // the door"), 13 of 50 lines of a family's talk and television went on instead of 5.
  const o = opening(text);
  if (o && NEAR_NAME.test(words(o.first).join(' '))) {
    const r = judge({ text: o.rest, confidence });
    if (r.send) return { send: true, why: `${r.why} after “${o.first.trim()}”` };
  }
  return { send: false, why: 'not a request' };
}

/** Whether these words begin as something asked of her does: with a verb of a request ("open Notes", "please scroll down"). */
function opensRequest(text) {
  const w = String(text == null ? '' : text).toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
  while (w.length > 1 && LEADING.has(w[0])) w.shift();
  return VERBS.has(w[0]);
}

module.exports = { opensRequest, withoutMisheardName, judge, asks, continuesLast, afterLeadIns, MIN_CONFIDENCE, MIN_WORDS, CONTINUE_MS };
