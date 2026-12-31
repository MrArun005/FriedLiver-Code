// The first-run setup screen for app control (docs/SYSTEM-CONTROL.md, "First-run setup"): which of the OS's
// permissions FriedLiver has, each with a button to the exact System Settings pane. Pure: the host, the page and the
// tests agree on the rows, the panes and the messages.

export type SetupPlatform = 'mac' | 'win' | 'other';

/** What this computer is called in FriedLiver's own words: "Mac", "PC", else "computer". Takes either spelling of the platform. */
export const computerWord = (platform: string | undefined): string => (platform === 'mac' ? 'Mac' : platform === 'win' || platform === 'windows' ? 'PC' : 'computer');

export type PermissionKey = 'accessibility' | 'screen' | 'microphone' | 'speech' | 'uia';
/** granted / missing as the OS says; unknown when it could not be asked; none when nothing has to be granted. */
export type PermissionState = 'granted' | 'missing' | 'unknown' | 'none';

export interface PermissionRow {
  key: PermissionKey;
  name: string;
  /** What it is for, in a line. */
  why: string;
  state: PermissionState;
  /** Whether "Open Settings" is offered (the URL itself stays with the host: SETTINGS_PANES). */
  pane: boolean;
}

export interface SetupView {
  platform: SetupPlatform;
  rows: PermissionRow[];
  /** When the rows were last asked of the OS (ms). */
  at: number;
  /** Linux with its X11 helper: app control works, with nothing to grant; voice and the guided try do not. */
  linuxControl?: boolean;
}

/**
 * The panes the buttons open. Fixed here: the page names a row, never a URL. macOS 13+ System Settings still takes the
 * com.apple.preference.security anchors; Windows' microphone page is ms-settings:privacy-microphone.
 */
export const SETTINGS_PANES: Partial<Record<SetupPlatform, Partial<Record<PermissionKey, string>>>> = {
  mac: {
    accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
    speech: 'x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition',
  },
  win: { microphone: 'ms-settings:privacy-microphone' },
};

const WORDS: Record<PermissionKey, { name: string; why: string }> = {
  accessibility: { name: 'Accessibility', why: 'To click and type in your apps' },
  screen: { name: 'Screen Recording', why: 'To see the window it works in' },
  microphone: { name: 'Microphone', why: 'To hear you. Typing works without it' },
  speech: { name: 'Speech Recognition', why: 'To turn what you say into text, on this Mac. Typing works without it' },
  uia: { name: 'Your apps', why: 'To click and type in them. Windows asks for nothing' },
};

/** Which rows each system shows, in order. */
export const SETUP_KEYS: Record<SetupPlatform, PermissionKey[]> = {
  mac: ['accessibility', 'screen', 'microphone', 'speech'],
  win: ['uia', 'microphone'],
  other: [],
};

const isState = (v: unknown): v is PermissionState => v === 'granted' || v === 'missing' || v === 'unknown' || v === 'none';

/** The rows for a platform from what the OS said (`states`, as the checker printed it); anything unsaid is unknown. */
export function setupRows(platform: SetupPlatform, states: Partial<Record<string, unknown>>): PermissionRow[] {
  return SETUP_KEYS[platform].map((key) => {
    const state: PermissionState = isState(states[key]) ? states[key] : 'unknown';
    return { key, ...WORDS[key], state, pane: !!SETTINGS_PANES[platform]?.[key] };
  });
}

/**
 * Whether app control has all it needs to act: Accessibility on the Mac, UI Automation answering on Windows (its
 * self-test). Microphone and speech are for voice only (typing works without them); Screen Recording only adds titles
 * and window pictures.
 */
export const readyToAct = (rows: PermissionRow[]): boolean => rows.length > 0 && rows.every((r) => r.state !== 'missing' || r.key === 'microphone' || r.key === 'speech' || r.key === 'screen');

export type SetupMessage = { type: 'ready' } | { type: 'recheck' } | { type: 'open'; key: PermissionKey } | { type: 'close' };

const KEYS = new Set<string>(['accessibility', 'screen', 'microphone', 'speech', 'uia']);

/** A message from the page, checked: a row's key, never a URL. */
export function parseSetupMessage(raw: unknown): SetupMessage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  if (m.type === 'ready' || m.type === 'recheck' || m.type === 'close') return { type: m.type };
  if (m.type === 'open' && typeof m.key === 'string' && KEYS.has(m.key)) return { type: 'open', key: m.key as PermissionKey };
  return null;
}

/** What the checker printed, as states; nothing usable gives {}. */
export function parseChecker(stdout: string): Record<string, PermissionState> {
  try {
    const v = JSON.parse(stdout.trim()) as unknown;
    if (typeof v !== 'object' || v === null) return {};
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, PermissionState] => KEYS.has(e[0]) && isState(e[1])));
  } catch {
    return {};
  }
}
