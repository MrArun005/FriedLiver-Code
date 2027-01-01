// What Maya knows of a Mac by heart (the owner, 2026-12-31: "mac os options should be fed to her mind"): its settings
// pages, its folders and its keys. Some are done at once with no model (shared/instant.ts), the rest is told to the
// model with the brief (shared/system.ts likeAPersonBrief), so it never has to look for them.

/** System Settings' pages: how they are said, and the address macOS 13 and later open them by. */
const PANES: readonly [name: string, said: RegExp, id: string][] = [
  ['Wi-Fi', /^wi ?fi$/, 'com.apple.wifi-settings-extension'],
  ['Bluetooth', /^bluetooth$/, 'com.apple.BluetoothSettings'],
  ['Network', /^(?:network|internet)$/, 'com.apple.Network-Settings.extension'],
  ['Battery', /^(?:battery|power)$/, 'com.apple.Battery-Settings.extension'],
  ['Displays', /^(?:displays?|screen|monitor|resolution|night ?shift|brightness)$/, 'com.apple.Displays-Settings.extension'],
  ['Sound', /^(?:sound|audio|speaker|microphone)$/, 'com.apple.Sound-Settings.extension'],
  ['Notifications', /^notifications?$/, 'com.apple.Notifications-Settings.extension'],
  ['Focus', /^(?:focus|do not disturb)$/, 'com.apple.Focus-Settings.extension'],
  ['Appearance', /^(?:appearance|theme|dark mode)$/, 'com.apple.Appearance-Settings.extension'],
  ['Wallpaper', /^(?:wallpaper|desktop background)$/, 'com.apple.Wallpaper-Settings.extension'],
  ['Desktop & Dock', /^(?:dock|desktop(?: and)? dock|hot corners)$/, 'com.apple.Desktop-Settings.extension'],
  ['Accessibility', /^accessibility$/, 'com.apple.Accessibility-Settings.extension'],
  ['Privacy & Security', /^(?:privacy|security|privacy(?: and)? security)$/, 'com.apple.settings.PrivacySecurity.extension'],
  ['Lock Screen', /^lock ?screen$/, 'com.apple.Lock-Screen-Settings.extension'],
  ['Keyboard', /^keyboard$/, 'com.apple.Keyboard-Settings.extension'],
  ['Mouse', /^mouse$/, 'com.apple.Mouse-Settings.extension'],
  ['Trackpad', /^track ?pad$/, 'com.apple.Trackpad-Settings.extension'],
  ['Printers & Scanners', /^(?:printers?|scanners?|printers?(?: and)? scanners?)$/, 'com.apple.Print-Scan-Settings.extension'],
  ['Users & Groups', /^(?:users?|users?(?: and)? groups?)$/, 'com.apple.Users-Groups-Settings.extension'],
  ['Screen Time', /^screen ?time$/, 'com.apple.Screen-Time-Settings.extension'],
  ['Date & Time', /^(?:date|time|date(?: and)? time|time ?zone)$/, 'com.apple.Date-Time-Settings.extension'],
  ['Software Update', /^(?:software|system|mac ?os|os) updates?$/, 'com.apple.Software-Update-Settings.extension'],
  ['Storage', /^storage$/, 'com.apple.settings.Storage'],
];

export interface MacPane {
  name: string;
  url: string;
}

/** "Wi-Fi settings", "the bluetooth page of System Settings", "software update": that page, or undefined. */
export function macPane(asked: string): MacPane | undefined {
  const plain = asked.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const update = /^(?:software|system|mac ?os) updates?$/.test(plain);
  const name = /^(?:the )?(.+?) (?:system )?(?:settings?|preferences?|settings page|pane)(?: page)?$/.exec(plain)?.[1] ?? /^(?:system )?(?:settings?|preferences?) (.+)$/.exec(plain)?.[1] ?? (update ? plain : undefined);
  const found = name && PANES.find(([, said]) => said.test(name));
  return found ? { name: found[0], url: `x-apple.systempreferences:${found[2]}` } : undefined;
}

/** Folders by their name, in the person's home ("~/", system_open's own way of writing it). */
const FOLDERS: Readonly<Record<string, string>> = {
  downloads: '~/Downloads', download: '~/Downloads', documents: '~/Documents', desktop: '~/Desktop', pictures: '~/Pictures', movies: '~/Movies', videos: '~/Movies', music: '~/Music',
};
/** "Open downloads", "show my documents folder", "go to the desktop folder". "Documents" alone says a folder only with "my" or "folder". */
export function macFolder(said: string): string | undefined {
  const m = /^(?:open|show(?: me)?|go to)(?: (my|the))? ([a-z]+)( folder)?$/.exec(said);
  if (!m || !Object.hasOwn(FOLDERS, m[2])) return undefined;
  if (m[3] || m[2] === 'downloads') return FOLDERS[m[2]];
  // "Open music" is the app; "show the desktop" is the desktop itself.
  return m[1] === 'my' && !['music', 'desktop'].includes(m[2]) ? FOLDERS[m[2]] : undefined;
}

/** Keys that mean the same in nearly every Mac app, or anywhere on the Mac. */
const KEYS: readonly [RegExp, string][] = [
  [/^(?:open )?(?:a )?new window$/, 'cmd+n'],
  [/^(?:open |show )?(?:the )?emoji(?:s| picker| keyboard)?$/, 'ctrl+cmd+space'],
  [/^(?:take |grab )?(?:a )?screen ?shot(?: of (?:the |my )?(?:whole |full )?screen)?$/, 'cmd+shift+3'],
  [/^(?:(?:take |grab )?(?:a )?screen ?shot of (?:a )?(?:part|area|selection)(?: of (?:the |my )?screen)?|snip)$/, 'cmd+shift+4'],
  [/^(?:record (?:the |my )?screen|(?:start )?(?:a )?screen ?recording)$/, 'cmd+shift+5'],
  [/^(?:open |show )?(?:the )?(?:app|application)(?:'s)? (?:settings|preferences)$/, 'cmd+,'],
];
export const macKeys = (said: string): string | undefined => KEYS.find(([re]) => re.test(said))?.[1];

/** Told to the model once, with the brief, on a Mac. */
export const MAC_KNOWS = [
  'This is a Mac, and you know it by heart, so do not look around or ask how.',
  `Settings pages open by name with system_open app, for example "Wi-Fi settings", "Bluetooth settings", "Displays settings", "Sound settings", "Battery settings", "Software Update": ${PANES.map(([n]) => n).join(', ')}.`,
  'Folders open with system_open path: ~/Downloads, ~/Documents, ~/Desktop, ~/Pictures, /Applications.',
  'Keys: new window cmd+n, new tab cmd+t, save cmd+s, print cmd+p, find cmd+f, undo cmd+z, copy cmd+c, paste cmd+v, select all cmd+a, the address bar cmd+l, reload cmd+r, an app\'s own settings cmd+comma, new folder in Finder cmd+shift+n, get info cmd+i, go to a folder in Finder cmd+shift+g, screenshot cmd+shift+3, of a part cmd+shift+4, screen recording cmd+shift+5, emoji ctrl+cmd+space. Keys of the Mac itself, sent by system_ui_keys with app "Finder" whatever is in front: play_pause, next_track, previous_track, brightness_up, brightness_down, several times as brightness_down*3.',
  'The menu bar at the top has every command of the app in front (File, Edit, View…); Wi-Fi, Bluetooth, sound and Focus are also in Control Centre at its right end. In a save or open dialog cmd+shift+g takes a full path. An app is quit from its own menu, or its window closed with the red button.',
].join(' ');
