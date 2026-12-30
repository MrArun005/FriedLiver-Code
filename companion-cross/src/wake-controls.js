// The wake word's controls on Windows (the Mac's are companion-app/Sources/CompanionCore/WakeControls.swift, with the
// same names and thresholds): Sensitivity (low / normal / high → the recognizer's confidence the wake phrase must
// reach), Mute (one click in the tray menu, or Ctrl+Alt+M: the wake word stays on but does not listen) and what
// the tray says, so whether it listens is always visible.

/** The confidence (0–1) Windows' recognizer must give "Hey <name>" for it to count, by sensitivity. */
const THRESHOLDS = { low: 0.75, normal: 0.45, high: 0 };
const SENSITIVITIES = ['low', 'normal', 'high'];
const MUTE_SHORTCUT = 'Control+Alt+M';

/** The kept setting, or normal for anything else. */
function sensitivity(stored) {
  return SENSITIVITIES.includes(stored) ? stored : 'normal';
}

/**
 * Linux hears the wake phrase with whisper (wake-linux.js wakeConfidence: the mean of its words' least sure token
 * probabilities), not System.Speech, so its numbers are not Windows' and it has thresholds of its own, from CI's
 * voice bench (voice-bench.yml, job linux, Piper's ljspeech voice, whisper base.en-q8_0, prompt "Hey Maya.", runs
 * 50662978821, 50707896109, 50709149890, 50775728823): "Hey Maya. Open Notes." 0.73, 0.66, 0.68, 0.65; "Maya, open
 * the terminal." 0.93, 0.94, 0.91, 0.96; "Maya, Maya, scroll down." 0.61, 0.77, 0.57, 0.69 (Windows' bare Normal, 0.6,
 * turned the 0.57 away). Normal sits below every one of those; Low keeps the surest. The clips that should not wake her
 * never matched the name. A steady hum was heard as "Hey Maya." at 0.45 and 0.47 (2026-12-22), the least sure real one
 * at 0.53: Normal sits between them.
 */
const WHISPER_THRESHOLDS = { low: 0.6, normal: 0.5, high: 0 };
const WHISPER_BARE_THRESHOLDS = { low: 0.75, normal: 0.55, high: 0.35 };
/**
 * With a request after the name in the same breath ("Hey Maya, open Notes."), less will do: whisper wrote her name at 0.19 to
 * 0.69 for one voice saying just that. A hum or a cough is never heard with a request.
 */
const WHISPER_CALLED_THRESHOLDS = { low: 0.4, normal: 0.15, high: 0 };
function calledPasses(stored, confidence) {
  return typeof confidence === 'number' && Number.isFinite(confidence) && confidence >= WHISPER_CALLED_THRESHOLDS[sensitivity(stored)];
}
/** Which recognizer's numbers: 'whisper' (Linux) or anything else (Windows' System.Speech). */
const table = (engine, system, whisperOwn) => (engine === 'whisper' ? whisperOwn : system);

/** Whether a wake the helper heard counts: its confidence reaches the threshold (unknown counts only on high). */
function wakePasses(stored, confidence, engine) {
  const t = table(engine, THRESHOLDS, WHISPER_THRESHOLDS)[sensitivity(stored)];
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return t === 0;
  return confidence >= t;
}

/**
 * The name alone ("Jarvis", no "hey") is easier to hear by mistake (a TV, a call), so it must be heard more surely:
 * a higher confidence at each sensitivity, and an unknown confidence never counts.
 */
const BARE_THRESHOLDS = { low: 0.8, normal: 0.6, high: 0.5 };
function barePasses(stored, confidence, engine) {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return false;
  return confidence >= table(engine, BARE_THRESHOLDS, WHISPER_BARE_THRESHOLDS)[sensitivity(stored)];
}

/** off / listening / muted / paused (the microphone busy), as the Mac's WakeIndicator. */
function indicator({ on, muted, listening }) {
  if (!on) return 'off';
  if (muted) return 'muted';
  return listening ? 'listening' : 'paused';
}

/** The tray's tooltip for that state. */
function trayWords(state, phrase) {
  switch (state) {
    case 'listening': return `Companion · Listening for “${phrase}” (Ctrl+Alt+M mutes)`;
    case 'muted': return 'Companion · Wake word muted: not listening (Ctrl+Alt+M listens again)';
    case 'paused': return 'Companion · Wake word on, waiting while the microphone is busy';
    default: return 'Companion';
  }
}

const TITLES = { low: 'Low (fewer false wakes)', normal: 'Normal', high: 'High (wakes most readily)' };

module.exports = { THRESHOLDS, BARE_THRESHOLDS, WHISPER_THRESHOLDS, WHISPER_BARE_THRESHOLDS, SENSITIVITIES, TITLES, MUTE_SHORTCUT, sensitivity, wakePasses, barePasses, calledPasses, indicator, trayWords };
