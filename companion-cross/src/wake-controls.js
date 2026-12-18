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

/** Whether a wake the helper heard counts: its confidence reaches the threshold (unknown counts only on high). */
function wakePasses(stored, confidence) {
  const t = THRESHOLDS[sensitivity(stored)];
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return t === 0;
  return confidence >= t;
}

/**
 * The name alone ("Jarvis", no "hey") is easier to hear by mistake (a TV, a call), so it must be heard more surely:
 * a higher confidence at each sensitivity, and an unknown confidence never counts.
 */
const BARE_THRESHOLDS = { low: 0.8, normal: 0.6, high: 0.5 };
function barePasses(stored, confidence) {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return false;
  return confidence >= BARE_THRESHOLDS[sensitivity(stored)];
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

module.exports = { THRESHOLDS, BARE_THRESHOLDS, SENSITIVITIES, TITLES, MUTE_SHORTCUT, sensitivity, wakePasses, barePasses, indicator, trayWords };
