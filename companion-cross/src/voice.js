// Voice: what the Companion says to FriedLiver when you talk to it, which editor window it says it to, and how
// the Windows speech helper's lines are read. No Electron here: the logic is tested by test/run.js.
//
// The words are turned into text on this computer (Windows: its own desktop speech recognizer, through
// voice-win.js); the audio is never kept or sent anywhere. Only the text goes to the editor, over a local pipe
// only you can open, one JSON object per line — the protocol of extensions/friedliver-agents/src/shared/voice.ts
// (docs/VOICE.md).

const MAX_TEXT = 4000;
const letters = (s) => String(s).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '');
const MAX_LINE = 16 * 1024;

/** No control characters, one line, cut to MAX_TEXT. */
function clean(text) {
  // eslint-disable-next-line no-control-regex
  return String(text == null ? '' : text).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
}

/** A process name ("chrome", "Code"): letters, digits, dot, dash, underscore, space; else ''. */
const frontApp = (s) => (typeof s === 'string' && /^[\p{L}\p{N}._ -]{1,60}$/u.test(s) ? s : '');

const line = (o) => `${JSON.stringify({ v: 1, ...o })}\n`;
/** An id the editor takes on a line (shared/voice.ts ID): letters, digits, _ and -, at most 40. */
const ackId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(id);
const wire = {
  hello: (token, client = process.platform === 'win32' ? 'companion-win' : 'companion-linux') => line({ type: 'hello', token, client }),
  // `to`: the named agent the wake word heard ("Hey Pilot"), when it was not the Companion's own name.
  partial: (utterance, seq, text, to) => line({ type: 'partial', utterance, seq, text: clean(text), ...(to ? { to: clean(to).slice(0, 30) } : {}) }),
  // `front`: the app that was in front when the person spoke (its process name), for the editor's instant commands.
  // `ago`: how long since the last word ended, in ms: the editor need not wait that long again for more words.
  final: (utterance, seq, text, to, front, ago) => line({ type: 'final', utterance, seq, text: clean(text), ...(to ? { to: clean(to).slice(0, 30) } : {}), ...(frontApp(front) ? { front } : {}), ...(Number.isFinite(ago) && ago >= 0 ? { ago: Math.round(Math.min(ago, 60_000)) } : {}) }),
  /** The person began to speak in this utterance, its words are not known yet: a request waiting for its rest waits. */
  speaking: (utterance) => line({ type: 'speaking', utterance }),
  cancel: (utterance) => line({ type: 'cancel', utterance }),
  /** `id` (optional): the editor answers `got` with it once it took the words (VoiceLink waits for that, ackId). */
  assistant: (text, id, front) => line({ type: 'assistant', text: clean(text), ...(ackId(id) ? { id } : {}), ...(frontApp(front) ? { front } : {}) }),
  project: ({ action, target }, id) => line({ type: 'project', action, target, id }),
  typed: (text, id) => line({ type: 'typed', text: clean(text), ...(ackId(id) ? { id } : {}) }),
  /** The session shortcut pressed again while the request runs: stop it, as a spoken "stop" does. */
  stop: () => line({ type: 'stop' }),
  /** "Wait" and "go on" (ears.js): no new step begins until the second. Only to an editor whose `ready` says `holds`. */
  // `quiet`: a voice came and it is not known yet what it said; such a hold and its end are told to nobody.
  hold: (quiet = false) => line({ type: 'hold', ...(quiet ? { quiet: true } : {}) }),
  go: (quiet = false) => line({ type: 'go', ...(quiet ? { quiet: true } : {}) }),
  /** A call's transcript (text only), for the editor's agent to make notes of. */
  notes: (id, partial, started, ended, segments) => line({ type: 'notes', id, partial: !!partial, started, ended, segments: segments.map((g) => ({ who: g.who, at: g.at, text: clean(g.text) })) }),
};
/** Notes may be long Markdown; everything else is short. */
const MAX_NOTES = 1024 * 1024;

/** A line from the editor: { type, … }, or null for anything else. */
function parseReply(text) {
  if (typeof text !== 'string' || text.length > MAX_NOTES) return null;
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return null;
  if (text.length > MAX_LINE && o.type !== 'notes') return null;
  const id = ackId(o.id) ? o.id : null;
  const s = (k) => clean(typeof o[k] === 'string' ? o[k] : '');
  switch (o.type) {
    // `acks`: this editor answers `got` for a typed line with an id; an older one leaves it out and never answers.
    case 'ready': return { type: 'ready', workspace: s('workspace'), acks: o.acks === true, ...(o.holds === true ? { holds: true } : {}), ...(o.held === true ? { held: true } : {}), ...(o.working === true ? { working: true } : {}), ...(o.recovered === true ? { recovered: true } : {}) };
    case 'got': return id ? { type: 'got', id } : null;
    case 'started': return { type: 'started', agent: s('agent'), text: s('text') };
    case 'sent': return ['turn', 'queue', 'next'].includes(o.into) ? { type: 'sent', text: s('text'), into: o.into } : null;
    // `telling`: what was already done comes next, as `said`.
    // `working`: other work voice started goes on.
    case 'stopped': return { type: 'stopped', ...(o.telling === true ? { telling: true } : {}), ...(o.working === true ? { working: true } : {}) };
    // `running`: a step had begun and still ends; `nothing`: nothing ran to be held; `over`: what was held has ended;
    // `quiet`: the answer to a quiet one. (`unsure` and `lost` are the link's own, voice-link.js.)
    case 'held': return { type: 'held', on: o.on === true, ...Object.fromEntries(['running', 'nothing', 'over', 'quiet'].filter((k) => o[k] === true).map((k) => [k, true])) };
    // The request's first step in an app was done (timing.js).
    case 'acted': return { type: 'acted' };
    case 'done': return { type: 'done', ...(o.undone === true ? { undone: true } : {}) };
    case 'said': return { type: 'said', agent: s('agent').slice(0, 30), text: s('text').slice(0, 300), ...(o.undone === true ? { undone: true } : {}) };
    case 'error': return { type: 'error', message: s('message').slice(0, 300), ...(o.working === true ? { working: true } : {}) };
    case 'notes-working': return id ? { type: 'notes-working', id, agent: s('agent') } : null;
    case 'notes-error': return id ? { type: 'notes-error', id, message: s('message').slice(0, 300) } : null;
    // The Markdown keeps its lines.
    case 'notes': return id && typeof o.markdown === 'string' ? { type: 'notes', id, partial: o.partial === true, markdown: o.markdown.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, MAX_NOTES) } : null; // eslint-disable-line no-control-regex
    default: return null;
  }
}

const cut = (t, max) => (t.length > max ? t.slice(0, max - 1) + '…' : t);

/** A window did not answer "wait" or "go on", or its connection broke while it held: nothing is claimed that is not known. */
function heldUnknown(r) {
  if (r.lost) return 'I lost the connection to FriedLiver while it waited. If it is still open, it asks you there.';
  return r.on ? 'I can’t tell whether it waits: FriedLiver doesn’t answer. Say “stop” to be sure.' : 'I can’t tell whether it goes on: FriedLiver doesn’t answer.';
}
/** The line the panel shows for a reply. */
function sayReply(r) {
  switch (r.type) {
    case 'ready': return r.workspace ? `Talking to FriedLiver · ${r.workspace}` : 'Talking to FriedLiver';
    case 'started': return `${r.agent || 'The agent'} is on it: ${cut(r.text, 60)}`;
    case 'sent': return r.into === 'turn' ? 'Added to the running request' : r.into === 'queue' ? 'Comes right after this step' : 'Sent';
    case 'stopped': return 'Stopped';
    case 'done': return r.undone ? '' : 'Done'; // the answer stays: it says what was not done
    case 'held': return r.says ? r.says : r.unsure || r.lost ? heldUnknown(r) : r.on ? (r.running ? 'Waiting after this step: say “go on”, or “stop”' : 'Waiting: say “go on”, or “stop”') : r.nothing ? 'Nothing is running' : r.over ? 'It ended while waiting' : 'Going on';
    case 'said': return r.text;
    case 'error': return r.message || 'FriedLiver could not take that';
    default: return '';
  }
}

/**
 * What the Companion says aloud for a reply (Speak Replies), or '' for nothing: short, never the request read back.
 * Where the words went and that it is ready stay on the panel only. The same as the Mac's VoiceWire.spoken.
 */
function spokenReply(r) {
  switch (r.type) {
    case 'started': return r.agent ? `${r.agent} is on it.` : 'On it.';
    case 'stopped': return r.telling ? '' : 'Stopped.';
    case 'held': return r.says ? r.says : r.unsure || r.lost ? heldUnknown(r) : r.on ? (r.running ? 'Waiting, once this step has ended.' : 'Waiting.') : r.nothing ? 'Nothing is running.' : r.over ? '' : 'Going on.';
    case 'said': return clean(r.text || '').slice(0, 300);
    case 'error': return sayReply(r);
    default: return '';
  }
}

/**
 * The editor window to talk to, from the link files (~/.friedliver/companion/voice-<pid>.json): of the live
 * ones, the one most recently in front. `alive(pid)` says whether a process runs.
 */
function pickLink(texts, alive, target = '') {
  let best = null;
  for (const text of texts.slice(0, 20)) {
    let o;
    try { o = JSON.parse(text); } catch { continue; }
    if (!o || o.version !== 1 || !Number.isSafeInteger(o.pid) || o.pid <= 0 || !alive(o.pid)) continue;
    if (typeof o.address !== 'string' || !o.address || o.address.length > 260) continue;
    // A Windows pipe, or a socket path (Linux, macOS while developing).
    if (!/^\\\\\.\\pipe\\friedliver-voice-\d+-[0-9a-f]+$/.test(o.address) && !/[\\/]voice-\d+\.sock$/.test(o.address)) continue;
    if (typeof o.token !== 'string' || !/^[0-9a-f]{32,128}$/.test(o.token)) continue;
    // The window's named agents, whose names wake the Companion too ("Hey Pilot").
    const agents = Array.isArray(o.agents) ? o.agents.filter((n) => typeof n === 'string' && /^[\p{L}\p{N}' -]{2,30}$/u.test(n)).slice(0, 12) : [];
    const link = { pid: o.pid, address: o.address, token: o.token, focusedAt: Number(o.focusedAt) || 0, workspace: cut(clean(o.workspace), 40), agents };
    if (target && link.workspace.toLowerCase() !== target.toLowerCase()) continue;
    if (target && best) return null; // A name alone cannot distinguish two open copies.
    if (!best || link.focusedAt > best.focusedAt || (link.focusedAt === best.focusedAt && link.pid > best.pid)) best = link;
  }
  return best;
}

/** Short ids, one for each press of the mic. */
function utteranceIds(prefix = Math.floor(Math.random() * 2 ** 32).toString(36)) {
  let n = 0;
  const p = String(prefix).replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
  return () => `w${p}-${(++n).toString(36)}`;
}

/** Whether voice works here, and why not. */
function support(platform = process.platform) {
  if (platform === 'win32') return { ok: true };
  // Linux: heard by whisper through Chromium's microphone (voice-linux.js), her name too (wake-linux.js).
  if (platform === 'linux') return { ok: true };
  return { ok: false, why: 'On a Mac, use the Mac Companion: it has voice built in' };
}
/** Whether her name wakes her here: Windows (its System.Speech helper, voice-win.js) and Linux (whisper, wake-linux.js). */
function wakeSupport(platform = process.platform) { return platform === 'win32' || platform === 'linux'; }

const DEFAULT_SHORTCUT = 'Control+Alt+Space';
const SHORTCUTS = ['Control+Alt+Space', 'Control+Shift+Space', 'Alt+Shift+Space'];
/** The saved hold-to-talk shortcut: one of the offered ones, '' when off, the default otherwise. */
function voiceShortcut(saved) {
  if (saved === '' || saved === 'off') return '';
  return SHORTCUTS.includes(saved) ? saved : DEFAULT_SHORTCUT;
}

// ---- One session, by voice or by typing (Skydive parity) ----

/**
 * The session shortcut (Ctrl+Alt+F): opens the panel and starts listening; pressed again while it listens, that's all
 * (send it); pressed again while the request runs, stop it (as Skydive's same shortcut does). The switch shortcut
 * (Ctrl+Alt+T) goes between listening and typing in the same panel, keeping what was not sent yet.
 */
const SESSION_SHORTCUT = 'Control+Alt+F';
const SWITCH_SHORTCUT = 'Control+Alt+T';

/** What the session shortcut does now. */
function sessionAction({ listening, running }) {
  if (listening) return 'finish';
  if (running) return 'stop';
  return 'start';
}

/** Whether a request runs, after this reply from the editor: started or sent until stopped, done or an error. */
function runningAfter(running, reply) {
  if (!reply) return running;
  if (reply.type === 'started' || reply.type === 'sent' || reply.working) return true;
  if (reply.type === 'stopped' || reply.type === 'done' || reply.type === 'error') return false;
  return running;
}

/**
 * What of the words heard is not sent yet: the editor already took `sent` (its started/sent replies, in order) from
 * the start of the utterance. When they do not line up, nothing (never the same words twice).
 */
function draftAfter(heard, sent) {
  const text = clean(heard);
  const want = (sent || []).map(letters).join('');
  if (!want) return text;
  let got = '';
  for (let i = 0; i < text.length; i++) {
    got += letters(text[i]);
    if (got.length < want.length) continue;
    if (!got.startsWith(want)) return '';
    return text.slice(i + 1).replace(/^[\s,;:.!?]+/, '').trim();
  }
  return '';
}

/** The words to send for an utterance that began with a typed draft: the draft, then what was heard. */
function withDraft(draft, heard) {
  const d = clean(draft);
  const h = clean(heard);
  return d && h ? `${d} ${h}` : d || h;
}

// The one draft: the voice panel's field and the orb's type box show the same typed words, kept in main.js
// (voiceNow.draft). Only a send FriedLiver took, a spoken request that carried it, or Escape/× empty it.
/**
 * Switched from listening to typing: the draft the field and the box now hold. `prefix` is the draft the utterance
 * began with (it is in `words` then); else the draft waited aside (her name, hold to talk) and what was heard goes
 * after it. Never what the editor already took (`sent`, draftAfter).
 */
function switchDraft({ draft, prefix, words, sent }) {
  const rest = draftAfter(words, sent);
  return clean(prefix) ? rest : withDraft(draft, rest);
}

/**
 * A spoken request went to the editor: whether it took the draft with it, so the draft goes. Only when it began with
 * the draft (`prefix`) and the draft was not changed meanwhile.
 */
function sentWithDraft({ draft, prefix }) {
  const p = clean(prefix);
  return !!p && clean(draft) === p;
}

/** What the panel shows of a long transcript: its end, from a word boundary. */
function tail(text, max = 160) {
  const flat = clean(text);
  if (flat.length <= max) return flat;
  const end = flat.slice(flat.length - (max - 1));
  const space = end.indexOf(' ');
  return '…' + (space >= 0 && space < 20 ? end.slice(space + 1) : end);
}

/** One line from the speech helper (voice-win.js), checked: anything else is null. */
function parseHelperLine(text) {
  if (typeof text !== 'string' || text.length > 64 * 1024) return null;
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const sure = typeof o.confidence === 'number' && Number.isFinite(o.confidence) ? { confidence: Math.min(1, Math.max(0, o.confidence)) } : {};
  if (typeof o.partial === 'string') return { kind: 'partial', text: clean(o.partial), ...sure };
  if (typeof o.final === 'string') return { kind: 'final', text: clean(o.final), ...sure };
  if (typeof o.phrase === 'string') return { kind: 'phrase', text: clean(o.phrase), grammar: clean(o.grammar).slice(0, 40), ...sure };
  if (o.grammar === 'loaded' || o.grammar === 'off') return { kind: 'grammar', loaded: o.grammar === 'loaded', apps: Number.isSafeInteger(o.apps) ? o.apps : 0, why: clean(o.why).slice(0, 300) };
  if (typeof o.level === 'number' && Number.isFinite(o.level)) return { kind: 'level', level: Math.min(1, Math.max(0, o.level)) };
  if (o.ready === true) return { kind: 'ready', recognizer: clean(o.recognizer).slice(0, 120), culture: clean(o.culture).slice(0, 20) };
  if (o.listening === true) return { kind: 'listening' };
  if (o.released === true) return { kind: 'released' };
  if (o.cancelled === true) return { kind: 'cancelled' };
  // The wake word (wake.js): heard, where it ended in the audio; listening for it on or off; a file's end.
  // micMs: where it ended in the microphone's own samples (whisper); front: the app in front (instant commands).
  if (o.wake === true) return { kind: 'wake', heard: clean(o.heard).slice(0, 80), ...sure, endMs: Number.isSafeInteger(o.endMs) && o.endMs >= 0 ? o.endMs : 0, ...(Number.isSafeInteger(o.micMs) && o.micMs >= 0 ? { micMs: o.micMs } : {}), ...(frontApp(o.front) ? { front: frontApp(o.front) } : {}) };
  // The microphone's samples (16 kHz mono 16-bit), for whisper.js: in memory only.
  if (typeof o.pcm === 'string' && o.pcm.length <= 16 * 1024 && /^[A-Za-z0-9+/]*={0,2}$/.test(o.pcm)) return { kind: 'pcm', pcm: Buffer.from(o.pcm, 'base64') };
  if (o.capturing === true || o.capturing === false) return { kind: 'capturing', on: o.capturing, front: frontApp(o.front) };
  if (o.waking === true || o.waking === false) return { kind: 'waking', on: o.waking };
  if (o.wakeDone === true) return { kind: 'wake-done' };
  if (typeof o.error === 'string') return { kind: 'error', code: ['unavailable', 'audio', 'recognition'].includes(o.code) ? o.code : 'recognition', message: clean(o.error).slice(0, 300) };
  return null;
}

/** One line from the notes helper (notes-win.js), checked: anything else is null. */
function parseNotesLine(text) {
  if (typeof text !== 'string' || text.length > 64 * 1024) return null;
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const who = o.who === 'you' || o.who === 'others' ? o.who : '';
  if (typeof o.said === 'string' && who) return { kind: 'said', who, text: clean(o.said), at: Number.isFinite(o.at) && o.at >= 0 ? Math.round(o.at) : 0, confidence: typeof o.confidence === 'number' && Number.isFinite(o.confidence) ? Math.min(1, Math.max(0, o.confidence)) : undefined };
  if (typeof o.hearing === 'string' && who) return { kind: 'hearing', who, text: clean(o.hearing) };
  if (typeof o.level === 'number' && Number.isFinite(o.level) && who) return { kind: 'level', who, level: Math.min(1, Math.max(0, o.level)) };
  if (o.notes === 'listening') return { kind: 'listening', you: o.you === true, others: o.others === true, recognizer: clean(o.recognizer).slice(0, 120) };
  if (o.notes === 'stopped') return { kind: 'stopped' };
  if (typeof o.note === 'string') return { kind: 'note', text: clean(o.note).slice(0, 300) };
  if (typeof o.error === 'string') return { kind: 'error', who, code: ['unavailable', 'audio', 'nodevice'].includes(o.code) ? o.code : 'audio', message: clean(o.error).slice(0, 300) };
  return null;
}

/** CI's check of the recognizer: at least `share` of the expected words show in what it heard ("TextEdit" matches "text edit"). */
function heard(transcript, expecting, share = 0.75) {
  const got = letters(transcript);
  const words = String(expecting).split(/\s+/).map(letters).filter(Boolean);
  if (!got || !words.length) return false;
  return words.filter((w) => got.includes(w)).length / words.length >= share;
}

/**
 * What a microphone that did not start says, in plain words (a tester's Windows run, 2026-12-17: the Companion said
 * "Cannot find the requested data item, such as a data key or value"). A raw audio error becomes "No microphone found",
 * with where to look; the bubble's link opens Windows' microphone settings. Anything else is said as it came.
 */
/** The microphone is open and gives no sound at all. */
const SILENT_MIC = { text: 'The microphone is on but gives no sound: it is muted, or Windows is using another one. Click here to look, and pick yours under Input.', action: 'sound-settings' };
const NO_MIC = /microphone didn.t start|wavein error|cannot find the requested data item|no (audio|recording|capture) device|device (is )?not (found|present|available)|0x8889000a|0x80070490|e_notfound|audclnt_e|baddeviceid|nodriver|no microphone|no audio came/i;
function micMessage(raw, platform = process.platform) {
  const text = String(raw || '');
  // The browser's words for a microphone that is there and shut: the system's privacy switch, or another app holding it.
  if (platform === 'win32' && /NotAllowedError/.test(text)) return { text: "Windows is not letting me use the microphone. Click here, then turn on Microphone access and “Let desktop apps access your microphone”.", action: 'mic-settings' };
  if (platform === 'win32' && /NotReadableError/.test(text)) return { text: 'Another app is holding the microphone, or Windows could not start it. Close calls and recorders and try again, or click here to look at the microphone settings.', action: 'mic-settings' };
  if (!NO_MIC.test(text)) return { text };
  return platform === 'win32'
    ? { text: 'No microphone found — check Windows Settings → Privacy → Microphone, or plug one in. Click here to open those settings.', action: 'mic-settings' }
    : { text: platform === 'darwin' ? 'No microphone found — check System Settings → Privacy & Security → Microphone, or plug one in.' : 'No microphone found — check your sound settings, or plug one in.' };
}
/**
 * Why the speech model did not download, in plain words (a Linux run showed the raw error when the download was
 * blocked): no connection or blocked, a file that did not match its checksum, or the download failing otherwise.
 */
function modelError(raw) {
  const t = String(raw || '');
  if (/checksum|sha-?256|did not match/i.test(t)) return 'the download was damaged';
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|net::ERR_|fetch failed|network|proxy|certificate|\b(403|407|451)\b|blocked|offline|timed? ?out/i.test(t)) return 'no connection to huggingface.co, or it is blocked here';
  return 'the download failed';
}

/** Said when the microphone worked but nothing was recognized: never a silent "Listening…" that just closes. */
const NOT_CAUGHT = "Didn't catch that — try again, or type it below.";
/** How long the panel stays up after that, for typing (ms). */
const NOT_CAUGHT_MS = 30_000;

/** Said when listening started but no audio at all came (no microphone, or it gives nothing). */
const NO_AUDIO = 'No audio came from the microphone';

// ---------- a conversation: after the name, it keeps listening ----------
// Once woken ("Hey Captain"), it listens for the next request as soon as one is sent, and again after each answer is
// said, with no name and no click, until the person is quiet this long or says "that's all". As the editor's
// shared/voice.ts endsTalk, which keeps those words from ever being sent as a request.
const TALK_WINDOWS = [0, 10, 30, 60, 120];
// 30 s unless changed (was 120). A follow-up waits this long for the first words (main.js voiceWatch), so for two
// minutes after each answer anything said in the room could start a request; each answer said aloud opens it again
// anyway (main.js spokeReply, with Speak Replies on), so a shorter wait loses no follow-up to a spoken answer. Words
// heard there are checked too (followUp.js).
const DEFAULT_TALK_SECONDS = 30;
/** How long it keeps listening after the last words, in ms (0: off). Old "Keep Listening" off is off. */
function talkWindowMs(settings) {
  if (settings && settings.keepListening === false) return 0;
  const s = Number(settings && settings.talkSeconds);
  return (TALK_WINDOWS.includes(s) ? s : DEFAULT_TALK_SECONDS) * 1000;
}
const words = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}' ]+/gu, ' ').split(/\s+/).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
const AROUND_END = new Set(['um', 'umm', 'uh', 'uhh', 'erm', 'er', 'hmm', 'hm', 'mm', 'mmm', 'ah', 'eh', 'oh', 'okay', 'ok', 'no', 'nope', 'wait', 'please', 'now', 'hey', 'actually', 'just', 'right', 'oops', 'thanks', 'thank', 'you', 'cheers', 'great', 'perfect', 'cool', 'alright', 'good', 'so', 'for']);
const ENDS = /^(that'?s|that is|that'?ll be|that will be) (all|it)( for (now|today))?$|^(good ?)?bye( bye)?$|^(stop|quit) listening$|^go to sleep$|^(i'?m|i am|we'?re|we are|all) done$|^nothing (else|more)$/;
/** "That's all", "thanks, bye", "stop listening" said on its own: done talking. "Thanks" alone ends it too. */
function endsTalk(text) {
  // A recognizer may write the apostrophe curly (“That’s all”).
  const all = words(String(text || '').replace(/[‘’]/g, "'"));
  if (all.length && all.length <= 3 && all.every((x) => ['thanks', 'thank', 'you', 'okay', 'ok'].includes(x))) return all.includes('thanks') || all.includes('thank');
  const w = [...all];
  while (w.length && AROUND_END.has(w[0])) w.shift();
  while (w.length && AROUND_END.has(w[w.length - 1])) w.pop();
  return w.length > 0 && w.length <= 6 && ENDS.test(w.join(' '));
}
module.exports = { SILENT_MIC, modelError, TALK_WINDOWS, DEFAULT_TALK_SECONDS, talkWindowMs, endsTalk, NOT_CAUGHT, NOT_CAUGHT_MS, micMessage, NO_AUDIO, MAX_TEXT, clean, parseNotesLine, wire, parseReply, sayReply, spokenReply, pickLink, utteranceIds, support, wakeSupport, DEFAULT_SHORTCUT, SHORTCUTS, voiceShortcut, tail, parseHelperLine, heard, SESSION_SHORTCUT, SWITCH_SHORTCUT, sessionAction, runningAfter, draftAfter, withDraft, switchDraft, sentWithDraft };
