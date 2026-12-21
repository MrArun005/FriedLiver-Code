// Maya, the separate Companion app, from the editor: what the status bar, its menu and the setup page say in each
// state. Pure, and safe in a webview: host/maya.ts finds her on disk and starts her, host/mayaButton.ts draws the
// status-bar item.

/**
 * running: a Companion is linked to this window (it said hello on the voice link, host/voiceLink.ts). The Companion
 * links when it first passes words on, so one that was started and has not been talked to yet shows as installed.
 * installed: found where its installer puts it. missing: not found there.
 */
export type MayaState = 'running' | 'installed' | 'missing';
export const isMayaState = (v: unknown): v is MayaState => v === 'running' || v === 'installed' || v === 'missing';

/** The Mac Companion's bundle id (companion-app/Info.plist CFBundleIdentifier; scripts/bundle.sh signs with it). */
export const COMPANION_BUNDLE_ID = 'dev.friedliver.companion';

/** The hold-to-talk shortcut the Companion starts with: ⌥Space on the Mac (Voice.swift), Ctrl+Alt+Space elsewhere (voice.js). */
export const talkShortcut = (platform: NodeJS.Platform): string => (platform === 'darwin' ? '⌥Space' : 'Ctrl+Alt+Space');

/** Where to find her once she runs: the orb on Windows and Linux (on unless turned off), the menu bar icon on the Mac. */
export const whereShe = (platform: NodeJS.Platform): string => (platform === 'darwin' ? 'her icon in the menu bar' : 'her orb at the top of the screen');

/** The Companion is made for these; elsewhere there is nothing to install, and no status-bar item. */
export const mayaSupported = (platform: NodeJS.Platform): boolean => platform === 'win32' || platform === 'darwin' || platform === 'linux';

/** The status-bar item: its text and tooltip. */
export function mayaStatus(state: MayaState, handsFree: boolean, platform: NodeJS.Platform): { text: string; tooltip: string } {
  const talk = `Hold ${talkShortcut(platform)} to talk, or, with her wake word on, say “Maya, …”.`;
  const hands = handsFree ? ' · hands-free' : '';
  const handsLine = handsFree ? 'Hands-free is on: she does it; money, deleting and secrets still ask on screen.' : 'Hands-free is off.';
  const lines: Record<MayaState, [string, string]> = {
    running: [`$(mic-filled) Maya${hands}`, `Maya is running and linked to this window. Find ${whereShe(platform)}.`],
    installed: [`$(mic) Maya${hands}`, 'Maya is installed. Open her from the menu (if she is already running, she links to this window when you first talk to her).'],
    missing: [`$(mic) Get Maya${hands}`, `Maya isn't installed${platform === 'darwin' ? ' in Applications' : ''}. She is the Companion app: you talk, she passes it to your agents.`],
  };
  const [text, first] = lines[state];
  return { text, tooltip: [first, talk, handsLine, 'Click for Maya’s menu.'].join('\n') };
}

/** One entry of the status-bar item's menu: a command the editor already has (turning hands-free on asks on its modal). */
export interface MayaPick {
  label: string;
  description?: string;
  command: string;
}

/** The menu: open or get her, hands-free on or off (by the existing commands, so turning it on still asks), the spending limit, the setup. */
/** `control`: app control works here (always on the Mac and Windows; on Linux once its helper and a desktop are found). */
export function mayaPicks(state: MayaState, handsFree: boolean, platform: NodeJS.Platform, control = platform !== 'linux'): MayaPick[] {
  return [
    state === 'missing'
      ? { label: '$(cloud-download) Get Maya', description: 'the Companion’s download page', command: 'friedliver.maya.open' }
      : { label: '$(mic) Open Maya', description: state === 'running' ? 'running' : 'installed: start her', command: 'friedliver.maya.open' },
    handsFree
      ? { label: '$(debug-pause) Turn Off Hands-Free', description: 'app control asks as your settings say', command: 'friedliver.system.handsFreeOff' }
      : { label: '$(rocket) Turn On Hands-Free', description: control ? '“Maya, do it”: asks you to confirm first' : 'needs app control: on Linux, FriedLiver’s Linux helper', command: 'friedliver.system.handsFreeOn' },
    { label: '$(credit-card) Set Hands-Free Spending Limit…', command: 'friedliver.system.handsFreeSpendLimit' },
    { label: '$(gear) Set Up App Control', command: 'friedliver.system.setup' },
  ];
}

/** The setup page's Maya button in the try-it step's voice block: nothing to press while she runs. */
export function mayaSetupButton(state: MayaState | undefined): { label: string; action: boolean } {
  if (state === 'running') return { label: 'Maya is running ✓', action: false };
  if (state === 'installed') return { label: 'Open Maya', action: true };
  return { label: 'Get Maya', action: true };
}
