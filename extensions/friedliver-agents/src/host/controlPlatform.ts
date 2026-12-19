// Where app control works in this FriedLiver, for the parts that only need to know that (the tools offered to a
// session, the settings page): macOS and Windows always, Linux once SystemControl found its helper and an X display.
// Kept apart from system.ts so those parts need not load it.

let linuxOn = false;

/** Set by FriedLiver's own SystemControl (system.ts), never by tests' instances. */
export function setLinuxControl(on: boolean): void {
  linuxOn = on;
}

export function controlPlatform(p: NodeJS.Platform = process.platform): 'mac' | 'win' | 'linux' | null {
  return p === 'darwin' ? 'mac' : p === 'win32' ? 'win' : p === 'linux' && linuxOn ? 'linux' : null;
}
