// Instant voice commands (shared/instant.ts): matched before the agent, run as one system_* call through the same
// approvals, falling back to the agent when they cannot be done that way.
import { describe, expect, it } from 'vitest';
import { parseCall, pointerHere, type SystemCall } from '../src/bridge/protocol';
import { VoiceRun, type VoiceCore } from '../src/host/voiceRun';
import { windowWords } from '../src/host/system';
import { asksLess, instantCall, instantSaid, matchInstant, matchModeChange, modeWithin, refused, type ModeChange } from '../src/shared/instant';
import { parseKeys } from '../src/shared/system';
import { DEFAULT_VOICE_TIMING, parseVoiceMessage, type VoiceOut } from '../src/shared/voice';

/** No wait after a final (VoiceSession joins a request said with a pause): these tests are about what runs instantly and what goes to the agent. */
const AT_ONCE = { ...DEFAULT_VOICE_TIMING, unfinishedMs: 0, continueMs: 0 };

describe('the instant grammar', () => {
  it('knows the short commands, said plainly or politely', () => {
    expect(matchInstant('Scroll down.')).toEqual({ kind: 'scroll', dir: 'down', little: false });
    expect(matchInstant('scroll up a little please')).toEqual({ kind: 'scroll', dir: 'up', little: true });
    expect(matchInstant('Next tab.')).toEqual({ kind: 'tab', dir: 'next' });
    expect(matchInstant('go to the previous tab')).toEqual({ kind: 'tab', dir: 'previous' });
    expect(matchInstant('Again.')).toEqual({ kind: 'again' });
    expect(matchInstant('do that again')).toEqual({ kind: 'again' });
    expect(matchInstant('A little more.')).toEqual({ kind: 'more', little: true });
    expect(matchInstant('Open Notepad.')).toEqual({ kind: 'open', app: 'Notepad' });
    expect(matchInstant('Open File Explorer.')).toEqual({ kind: 'open', app: 'File Explorer' });
    expect(matchInstant('okay, open visual studio code')).toEqual({ kind: 'open', app: 'Visual Studio Code' });
  });

  it('leaves everything else to the agent', () => {
    for (const t of ['Make me a React counter app.', 'Open the settings in VS Code.', 'open it', 'open a new file', 'Open Notepad and type hello.', 'scroll down to the comments and summarize them', 'stop', 'next', '']) {
      expect(matchInstant(t), t).toBeNull();
    }
  });

  it('knows what is the same in nearly every app: undo, copy, find, the top; and an app to switch to', () => {
    const keys = (said: string, front: string, mac = false) => {
      const cmd = matchInstant(said);
      expect(cmd, said).not.toBeNull();
      const made = instantCall(cmd!, front, undefined, mac)?.call;
      return made && 'keys' in made ? made.keys : undefined;
    };
    const cases: [string, string, string][] = [
      ['Undo.', 'ctrl+z', 'cmd+z'], ['redo', 'ctrl+y', 'cmd+shift+z'], ['Copy that.', 'ctrl+c', 'cmd+c'], ['paste it here please', 'ctrl+v', 'cmd+v'],
      ['select all', 'ctrl+a', 'cmd+a'], ['open the find bar', 'ctrl+f', 'cmd+f'], ['scroll to the top', 'ctrl+home', 'cmd+up'], ['go to the bottom of the page', 'ctrl+end', 'cmd+down'],
    ];
    for (const [said, win, mac] of cases) {
      expect(keys(said, 'notepad'), said).toBe(win);
      expect(keys(said, 'TextEdit', true), said).toBe(mac);
      expect(parseKeys(win), win).toBeDefined();
      expect(parseKeys(mac), mac).toBeDefined();
      // Ctrl+C in a terminal stops what runs in it: the agent's.
      for (const t of ['WindowsTerminal', 'powershell', 'cmd', 'xterm', 'gnome-terminal-server', 'konsole', 'iTerm2', 'Warp']) expect(keys(said, t), `${said} in ${t}`).toBeUndefined();
    }
    expect(keys('copy', 'Code')).toBeUndefined();
    expect(keys('copy', 'Code', true)).toBe('cmd+c');
    expect(keys('undo', 'Code')).toBe('ctrl+z');
    // Finder's Cmd+Up goes to the folder above.
    expect(keys('scroll to the top', 'Finder', true)).toBeUndefined();
    expect(instantCall(matchInstant('Switch to Google Chrome.')!, undefined)?.call).toEqual({ tool: 'system_focus', app: 'Google Chrome' });
  });

  it('leaves to the agent what only sounds like one of those', () => {
    for (const t of ['undo that', 'undo everything you did', 'copy the title', 'copy this into Notepad', 'paste it in the email', 'select all the photos', 'find', 'find my report', 'go to the top story', 'switch to dark mode', 'switch to the other window', 'switch to my work account', 'switch to Gemini model', 'switch to Chrome and open Gmail']) expect(matchInstant(t), t).toBeNull();
  });

  it('two sentences are one request, never one command', () => {
    // A Linux run: "Open Notes. Type hello." opened an app named "Notes Type Hello".
    for (const t of ['Open Notes. Type hello.', 'Open Notes. Type', 'Scroll down. Then summarize it.', 'Next tab! Close it.']) expect(matchInstant(t), t).toBeNull();
    // A full stop at the end, or inside a web address, is still one command.
    expect(matchInstant('Open Notes.')).toEqual({ kind: 'open', app: 'Notes' });
    expect(matchInstant('open github.com')).toEqual({ kind: 'site', url: 'https://github.com/' });
  });

  it('becomes one call in the app in front; again and more repeat the last', () => {
    expect(instantCall({ kind: 'scroll', dir: 'down', little: false }, 'chrome')?.call).toEqual({ tool: 'system_ui_keys', app: 'chrome', keys: 'pagedown' });
    expect(instantCall({ kind: 'scroll', dir: 'up', little: true }, 'chrome')?.call).toEqual({ tool: 'system_ui_keys', app: 'chrome', keys: 'up' });
    expect(instantCall({ kind: 'tab', dir: 'previous' }, 'msedge')?.call).toEqual({ tool: 'system_ui_keys', app: 'msedge', keys: 'ctrl+shift+tab' });
    expect(instantCall({ kind: 'open', app: 'Notepad' }, undefined)?.call).toEqual({ tool: 'system_open', app: 'Notepad' });
    expect(instantCall({ kind: 'scroll', dir: 'down', little: false }, undefined), 'no app in front: the agent').toBeUndefined();
    const last = { kind: 'scroll', dir: 'down', little: false } as const;
    expect(instantCall({ kind: 'again' }, 'chrome', last)?.call).toEqual({ tool: 'system_ui_keys', app: 'chrome', keys: 'pagedown' });
    expect(instantCall({ kind: 'more', little: true }, 'chrome', last)?.call).toEqual({ tool: 'system_ui_keys', app: 'chrome', keys: 'down' });
    expect(instantCall({ kind: 'again' }, 'chrome')).toBeUndefined();
    expect(instantCall({ kind: 'more', little: false }, 'chrome', { kind: 'tab', dir: 'next' })).toBeUndefined();
    // Every key it sends is one system_ui_keys accepts.
    for (const k of ['pagedown', 'pageup', 'up', 'down', 'ctrl+tab', 'ctrl+shift+tab']) expect(parseKeys(k), k).toBeDefined();
    expect(refused('The user did not allow this. Carry on without it.')).toBe(true);
    expect(refused('"chrome" isn\'t running.')).toBe(false);
  });

  it('the volume, as a level or a step, whatever is in front', () => {
    const to = (t: string) => { const c = matchInstant(t); return c?.kind === 'volume' ? c.to : c; };
    for (const t of ['Volume 30.', 'volume 30%', 'set the volume to 30 percent', 'Turn the volume down to 30.', 'please set volume at thirty']) expect(to(t), t).toBe(30);
    for (const t of ['Volume up.', 'turn it up', 'turn up the volume', 'turn the volume up a bit', 'louder', 'increase the volume']) expect(to(t), t).toBe('up');
    for (const t of ['volume down', 'turn it down a little', 'make it quieter', 'lower the volume']) expect(to(t), t).toBe('down');
    expect(to('Mute.')).toBe('mute');
    expect(to('unmute the sound')).toBe('unmute');
    for (const t of ['mute me', 'mute the video', 'unmute my microphone', 'volume 300', 'volume of a sphere', 'sound good', 'volume 30 in Spotify']) expect(matchInstant(t), t).toBeNull();
    expect(instantCall({ kind: 'volume', to: 30 }, undefined)?.call).toEqual({ tool: 'system_volume', action: 'set', level: 30 });
    const up = { kind: 'volume', to: 'up' } as const;
    expect(instantCall({ kind: 'more', little: false }, undefined, up)?.call).toEqual({ tool: 'system_volume', action: 'up' });
    expect(instantCall({ kind: 'more', little: false }, undefined, { kind: 'volume', to: 'mute' })).toBeUndefined();
    expect(instantSaid(up, 'Volume 40 of 100.')).toBe('Volume 40.');
    expect(instantSaid(up, 'Volume 40 of 100, muted.')).toBe('Muted.');
  });

  it('the window in front: moved, and said to be there only when it is', () => {
    const act = (t: string) => { const c = matchInstant(t); return c?.kind === 'window' ? c.action : c; };
    for (const t of ['Minimise this window.', 'minimize it', 'minimize']) expect(act(t), t).toBe('minimize');
    expect(act('maximise the window')).toBe('maximize');
    expect(act('make this window full screen')).toBe('full_screen');
    for (const t of ['snap left', 'move this window to the left half', 'put this window on the left']) expect(act(t), t).toBe('tile_left');
    expect(act('tile it to the right side')).toBe('tile_right');
    // A film's own full screen, another app's window, and closing are the agent's.
    for (const t of ['full screen', 'minimize Spotify and open Notes', 'close this window', 'move it to the left', 'minimize the risk']) expect(matchInstant(t), t).toBeNull();
    const min = { kind: 'window', action: 'minimize' } as const;
    expect(instantCall(min, 'chrome')?.call).toEqual({ tool: 'system_window', app: 'chrome', action: 'minimize' });
    expect(instantCall(min, undefined)).toBeUndefined();
    const at = (x: number, width: number) => `Done: moved. ${windowWords('chrome', { x, y: 0, width, height: 1040, screen: { x: 0, y: 0, width: 1920, height: 1040 } } as never)}`;
    expect(instantSaid({ kind: 'window', action: 'maximize' }, at(0, 1920))).toBe('Maximized.');
    expect(instantSaid({ kind: 'window', action: 'tile_left' }, at(0, 960))).toBe('On the left.');
    expect(instantSaid({ kind: 'window', action: 'tile_left' }, at(300, 960))).toMatch(/isn't quite/);
    expect(instantSaid(min, "Done: x. chrome's window is minimized.")).toBe('Minimized.');
  });

  it('back, forward, refresh and tabs: in a browser only', () => {
    const keys = (t: string, front: string, mac = false) => { const c = instantCall(matchInstant(t)!, front, undefined, mac)?.call; return c?.tool === 'system_ui_keys' ? c.keys : undefined; };
    expect(keys('Go back.', 'chrome')).toBe('alt+left');
    expect(keys('go forward', 'msedge')).toBe('alt+right');
    expect(keys('refresh the page', 'firefox')).toBe('f5');
    expect(keys('open a new tab', 'chrome')).toBe('ctrl+t');
    expect(keys('reopen the closed tab', 'chrome')).toBe('ctrl+shift+t');
    expect(keys('go back', 'Safari', true)).toBe('cmd+[');
    expect(keys('reload', 'Google Chrome', true)).toBe('cmd+r');
    // F5 writes the time in Notepad and starts debugging in an editor.
    for (const app of ['notepad', 'Code']) expect(keys('refresh', app), app).toBeUndefined();
    for (const t of ['go back to the first page', 'close the tab', 'refresh my memory']) expect(matchInstant(t), t).toBeNull();
    for (const k of ['alt+left', 'alt+right', 'f5', 'ctrl+t', 'ctrl+shift+t', 'cmd+[', 'cmd+]', 'cmd+r', 'cmd+t', 'cmd+shift+t']) expect(parseKeys(k), k).toBeDefined();
  });

  it('"click", "left click", "double click" and "right click" are clicks where the pointer is', () => {
    expect(matchInstant('Click.')).toEqual({ kind: 'click', action: 'click' });
    expect(matchInstant('left click')).toEqual({ kind: 'click', action: 'click' });
    expect(matchInstant('Double-click.')).toEqual({ kind: 'click', action: 'double_click' });
    expect(matchInstant('double click here')).toEqual({ kind: 'click', action: 'double_click' });
    expect(matchInstant('Right click please')).toEqual({ kind: 'click', action: 'right_click' });
    expect(matchInstant('okay, right-click')).toEqual({ kind: 'click', action: 'right_click' });
    expect(matchInstant('click here')).toEqual({ kind: 'click', action: 'click' });
  });

  it('a click that names a thing, or more than a click, is the agent\'s', () => {
    for (const t of ['Click the button.', 'click on save', 'click it', 'click that', 'click there', 'click send and then close', 'right click the file', 'double click the folder', 'triple click', 'click twice', 'clicks', 'click and drag', 'middle click']) {
      expect(matchInstant(t), t).toBeNull();
    }
  });

  it('a click needs no app in front: the pointer decides; "again" repeats it', () => {
    expect(instantCall({ kind: 'click', action: 'click' }, undefined)?.call).toEqual({ tool: 'system_ui_point', at: 'pointer', action: 'click' });
    expect(instantCall({ kind: 'click', action: 'double_click' }, 'chrome')?.call).toEqual({ tool: 'system_ui_point', at: 'pointer', action: 'double_click' });
    expect(instantCall({ kind: 'click', action: 'right_click' }, undefined)?.call).toEqual({ tool: 'system_ui_point', at: 'pointer', action: 'right_click' });
    // What it makes is exactly the call the host takes (protocol.ts pointerHere), and never one an agent could send.
    for (const action of ['click', 'double_click', 'right_click'] as const) {
      const call = instantCall({ kind: 'click', action }, undefined)!.call;
      expect(pointerHere(call)).toEqual(call);
      expect(parseCall(call.tool, { ...call, tool: undefined })).toBeNull();
    }
    expect(instantCall({ kind: 'again' }, undefined, { kind: 'click', action: 'right_click' })?.call).toEqual({ tool: 'system_ui_point', at: 'pointer', action: 'right_click' });
    expect(instantCall({ kind: 'more', little: false }, undefined, { kind: 'click', action: 'click' })).toBeUndefined();
  });

  it('reads the app in front from the Companion, checked', () => {
    const line = (o: object) => JSON.stringify({ v: 1, ...o });
    expect(parseVoiceMessage(line({ type: 'final', utterance: 'u1', seq: 0, text: 'scroll down', front: 'chrome' }))).toMatchObject({ front: 'chrome' });
    expect(parseVoiceMessage(line({ type: 'final', utterance: 'u1', seq: 0, text: 'scroll down', front: 'a;b"c' }))).not.toHaveProperty('front');
  });
});

/** The call as the bridge would take it from an agent: an instant command never sends one an agent could not. */
const bridgeTakes = (call: SystemCall): boolean => {
  const { tool, ...args } = call;
  return parseCall(tool, args) !== null;
};

describe('zoom', () => {
  it('knows zoom in, out and reset', () => {
    expect(matchInstant('Zoom in.')).toEqual({ kind: 'zoom', dir: 'in' });
    expect(matchInstant('zoom out a little please')).toEqual({ kind: 'zoom', dir: 'out' });
    expect(matchInstant('Reset zoom.')).toEqual({ kind: 'zoom', dir: 'reset' });
    expect(matchInstant('reset the zoom')).toEqual({ kind: 'zoom', dir: 'reset' });
    for (const t of ['zoom in on the chart', 'Zoom out of the map and find Paris.', 'zoom', 'reset everything']) expect(matchInstant(t), t).toBeNull();
  });

  it('is Ctrl on Windows and Linux, Cmd on the Mac', () => {
    const keys = (dir: 'in' | 'out' | 'reset', mac: boolean) => (instantCall({ kind: 'zoom', dir }, 'chrome', undefined, mac)?.call as { keys: string }).keys;
    expect([keys('in', false), keys('out', false), keys('reset', false)]).toEqual(['ctrl+=', 'ctrl+-', 'ctrl+0']);
    expect([keys('in', true), keys('out', true), keys('reset', true)]).toEqual(['cmd+=', 'cmd+-', 'cmd+0']);
    for (const k of ['ctrl+=', 'ctrl+-', 'ctrl+0', 'cmd+=', 'cmd+-', 'cmd+0']) expect(parseKeys(k), k).toBeDefined();
    expect(instantCall({ kind: 'zoom', dir: 'in' }, undefined), 'no app in front: the agent').toBeUndefined();
  });

  it('"more" zooms once more the same way; "again" repeats a reset too', () => {
    const zoomIn = { kind: 'zoom', dir: 'in' } as const;
    expect(instantCall({ kind: 'more', little: false }, 'msedge', zoomIn)?.call).toEqual({ tool: 'system_ui_keys', app: 'msedge', keys: 'ctrl+=' });
    expect(instantCall({ kind: 'more', little: false }, 'msedge', { kind: 'zoom', dir: 'reset' })).toBeUndefined();
    expect(instantCall({ kind: 'again' }, 'msedge', { kind: 'zoom', dir: 'reset' }, true)?.call).toEqual({ tool: 'system_ui_keys', app: 'msedge', keys: 'cmd+0' });
  });
});

describe('press', () => {
  it('knows the listed keys, alone or with modifiers', () => {
    expect(matchInstant('Press enter.')).toEqual({ kind: 'press', mods: [], key: 'return' });
    expect(matchInstant('press return')).toEqual({ kind: 'press', mods: [], key: 'return' });
    expect(matchInstant('Press Escape.')).toEqual({ kind: 'press', mods: [], key: 'escape' });
    expect(matchInstant('hit the escape key')).toEqual({ kind: 'press', mods: [], key: 'escape' });
    expect(matchInstant('press tab')).toEqual({ kind: 'press', mods: [], key: 'tab' });
    expect(matchInstant('press space')).toEqual({ kind: 'press', mods: [], key: 'space' });
    expect(matchInstant('press backspace')).toEqual({ kind: 'press', mods: [], key: 'backspace' });
    expect(matchInstant('press delete')).toEqual({ kind: 'press', mods: [], key: 'delete' });
    expect(matchInstant('press the down arrow')).toEqual({ kind: 'press', mods: [], key: 'down' });
    expect(matchInstant('press left')).toEqual({ kind: 'press', mods: [], key: 'left' });
    expect(matchInstant('press page down')).toEqual({ kind: 'press', mods: [], key: 'pagedown' });
    expect(matchInstant('press home')).toEqual({ kind: 'press', mods: [], key: 'home' });
    expect(matchInstant('press end')).toEqual({ kind: 'press', mods: [], key: 'end' });
    expect(matchInstant('Press F5.')).toEqual({ kind: 'press', mods: [], key: 'f5' });
    expect(matchInstant('press f12')).toEqual({ kind: 'press', mods: [], key: 'f12' });
    expect(matchInstant('Press control T.')).toEqual({ kind: 'press', mods: ['ctrl'], key: 't' });
    expect(matchInstant('press Ctrl+Shift+T')).toEqual({ kind: 'press', mods: ['ctrl', 'shift'], key: 't' });
    expect(matchInstant('press command t')).toEqual({ kind: 'press', mods: ['cmd'], key: 't' });
    expect(matchInstant('okay press shift tab please')).toEqual({ kind: 'press', mods: ['shift'], key: 'tab' });
  });

  it('leaves anything outside the list to the agent', () => {
    for (const t of ['Press the button.', 'press the send button', 'press it', 'press submit', 'press enter twice', 'press enter and then type hello', 'press a', 'press shift a', 'press control', 'press f13', 'press windows', 'press print screen', 'press']) {
      expect(matchInstant(t), t).toBeNull();
    }
  });

  it('becomes one system_ui_keys call, with Delete per platform', () => {
    const keys = (said: string, mac = false) => (instantCall(matchInstant(said)!, 'notepad', undefined, mac)?.call as { keys: string } | undefined)?.keys;
    expect(keys('press enter')).toBe('return');
    expect(keys('press escape')).toBe('escape');
    expect(keys('press page up')).toBe('pageup');
    expect(keys('press f1')).toBe('f1');
    expect(keys('press control t')).toBe('ctrl+t');
    expect(keys('press control shift t')).toBe('ctrl+shift+t');
    expect(keys('press command t'), 'cmd is Ctrl on Windows, as system_ui_keys has it').toBe('cmd+t');
    // Backspace is system_ui_keys' "delete" everywhere; the Delete key is Windows' forward delete, the Mac's backspace.
    expect(keys('press backspace')).toBe('delete');
    expect(keys('press backspace', true)).toBe('delete');
    expect(keys('press delete')).toBe('forwarddelete');
    expect(keys('press delete', true)).toBe('delete');
    for (const said of ['press enter', 'press escape', 'press tab', 'press space', 'press backspace', 'press delete', 'press up', 'press down', 'press left', 'press right', 'press page up', 'press page down', 'press home', 'press end', 'press f1', 'press f12', 'press control t', 'press control shift t', 'press alt left']) {
      const plan = instantCall(matchInstant(said)!, 'notepad');
      expect(plan && bridgeTakes(plan.call), said).toBe(true);
    }
  });

  it('a combination system_ui_keys refuses (quit, close, switch away) goes to the agent', () => {
    for (const said of ['press alt f4', 'press control w', 'press command q', 'press alt tab', 'press control alt delete', 'press control escape']) {
      const cmd = matchInstant(said);
      expect(cmd, said).not.toBeNull();
      expect(instantCall(cmd!, 'notepad'), said).toBeUndefined();
      expect(instantCall(cmd!, 'notepad', undefined, true), said).toBeUndefined();
    }
    expect(instantCall({ kind: 'press', mods: [], key: 'return' }, undefined), 'no app in front: the agent').toBeUndefined();
  });
});

describe('type', () => {
  it('types short plain text as said, case and punctuation kept', () => {
    expect(matchInstant('Type hello world.')).toEqual({ kind: 'type', text: 'hello world' });
    expect(matchInstant("type Thanks, I'll be there at 5!")).toEqual({ kind: 'type', text: "Thanks, I'll be there at 5!" });
    expect(matchInstant('Okay, type see you soon')).toEqual({ kind: 'type', text: 'see you soon' });
    expect(matchInstant('type yes')).toEqual({ kind: 'type', text: 'yes' });
    expect(matchInstant('type wait...')).toEqual({ kind: 'type', text: 'wait...' });
    expect(matchInstant('type ok?')).toEqual({ kind: 'type', text: 'ok?' });
    expect(matchInstant(`type ${'x'.repeat(80)}`)).toEqual({ kind: 'type', text: 'x'.repeat(80) });
  });

  it('quoted text is always literal, even when it reads like a task', () => {
    expect(matchInstant('Type "a summary of this page".')).toEqual({ kind: 'type', text: 'a summary of this page' });
    expect(matchInstant('type “my address”')).toEqual({ kind: 'type', text: 'my address' });
    expect(matchInstant("type 'the end'")).toEqual({ kind: 'type', text: 'the end' });
  });

  it('text that reads like a task, or is long, goes to the agent', () => {
    for (const t of [
      'Type a summary of this page.',
      'type the date',
      'type my email address',
      'type it in the search box',
      'type hello in the search box',
      'type out a reply to Sam',
      'type up the notes',
      'type something nice',
      'type notes about the meeting',
      'type a reply for me',
      'type check the project',
      'Type hello and press enter.',
      'type hello and then send it to Sam',
      'type hi, then send it',
      `type ${'x'.repeat(81)}`,
      `type "${'x'.repeat(81)}"`,
      'type',
      'type ""',
      'TypeScript is great',
    ]) {
      expect(matchInstant(t), t).toBeNull();
    }
  });

  it('becomes one system_ui_type call in the app in front', () => {
    const plan = instantCall({ kind: 'type', text: 'Hello, world' }, 'notepad');
    expect(plan?.call).toEqual({ tool: 'system_ui_type', app: 'notepad', text: 'Hello, world' });
    expect(bridgeTakes(plan!.call)).toBe(true);
    expect(instantCall({ kind: 'type', text: 'hello' }, undefined), 'no app in front: the agent').toBeUndefined();
  });
});

describe('open a website', () => {
  it('a bare domain with a real top-level domain is an https page', () => {
    expect(matchInstant('Open github.com')).toEqual({ kind: 'site', url: 'https://github.com/' });
    expect(matchInstant('open amazon.com.')).toEqual({ kind: 'site', url: 'https://amazon.com/' });
    expect(matchInstant('Open example.com/path')).toEqual({ kind: 'site', url: 'https://example.com/path' });
    expect(matchInstant('open www.bbc.co.uk please')).toEqual({ kind: 'site', url: 'https://www.bbc.co.uk/' });
    expect(matchInstant('go to GitHub.com')).toEqual({ kind: 'site', url: 'https://github.com/' });
    expect(matchInstant('visit wikipedia dot org')).toEqual({ kind: 'site', url: 'https://wikipedia.org/' });
    expect(matchInstant('open http://example.com')).toEqual({ kind: 'site', url: 'http://example.com/' });
  });

  it('apps and requests are as before', () => {
    expect(matchInstant('Open Notepad.')).toEqual({ kind: 'open', app: 'Notepad' });
    expect(matchInstant('open the settings')).toBeNull();
    for (const t of ['open readme.md', 'open main.py', 'open notes.zip', 'open github.com and star the repo', 'open user:pass@example.com', 'open .com', 'open printer.']) {
      expect(matchInstant(t)?.kind, t).not.toBe('site');
    }
  });

  it('the sites people name, however they say it, with her name or a word before it', () => {
    const youtube = { kind: 'site', url: 'https://www.youtube.com/' };
    for (const t of ['open youtube', 'Open YouTube.', 'Hey Maya, open YouTube.', 'Hey Maya open you tube', 'Maya, open YouTube please', 'bro open youtube', 'open up YouTube', 'go to YouTube', 'can you open YouTube for me', 'take me to YouTube', 'Open the tube.', 'opened YouTube', 'show me youtube', 'open youtube website', 'open YouTube!']) expect(matchInstant(t), t).toEqual(youtube);
    for (const t of ['open YouTube in Chrome', 'Open Chrome and go to YouTube.', 'open google chrome and open youtube', 'Hey Maya, open Chrome and then go to YouTube']) expect(matchInstant(t), t).toEqual({ ...youtube, in: 'Google Chrome' });
    expect(matchInstant('open youtube in my browser')).toEqual(youtube);
    expect(matchInstant('go to gmail')).toEqual({ kind: 'site', url: 'https://mail.google.com/' });
    // An app of that name first, the site where there is none.
    expect(matchInstant('Hey Maya, open WhatsApp.')).toEqual({ kind: 'open', app: 'WhatsApp', site: 'https://web.whatsapp.com/' });
    for (const t of ['Hey Maya, open Chrome.', 'open up chrome', 'open chrome for me', 'opened Chrome', 'bro open chrome']) expect(matchInstant(t), t).toEqual({ kind: 'open', app: 'Chrome' });
    expect(matchInstant('open settings')).toEqual({ kind: 'open', app: 'Settings' });
    // More than the opening, or another thing: the agent's.
    for (const t of ['open youtube and play a song', 'open the youtube settings', 'open chrome and find a flight', 'go to the youtube tab', 'do not open youtube', 'open youtube in the second window', 'open the google sheet from Priya', 'Maya', 'hey', 'go to the store', 'open two files']) {
      const m = matchInstant(t);
      expect(m?.kind === 'site' || (m?.kind === 'open' && !!m.site), t).toBe(false);
    }
  });

  it('"the calculator" is an app said with its article; "the report" and "the settings" are the agent\'s', () => {
    expect(matchInstant('Open the calculator.')).toEqual({ kind: 'open', app: 'Calculator', the: true });
    expect(matchInstant('Okay, start my text editor please.')).toEqual({ kind: 'open', app: 'Text Editor', the: true });
    expect(matchInstant('open the image viewer')).toEqual({ kind: 'open', app: 'Image Viewer', the: true });
    expect(matchInstant('Open Photo Booth')).toEqual({ kind: 'open', app: 'Photo Booth' });
    for (const t of ['open the report', 'open my email', 'open the file', 'open the new window', 'open the calculator and add two and two', 'open the settings', 'open the same one', 'open the']) {
      expect(matchInstant(t), t).toBeNull();
    }
    // Through the same call, and so the same approvals, as "open Calculator".
    expect(instantCall({ kind: 'open', app: 'Calculator', the: true }, undefined)?.call).toEqual({ tool: 'system_open', app: 'Calculator' });
  });

  it('becomes one system_open call with the url, no app in front needed', () => {
    const plan = instantCall({ kind: 'site', url: 'https://github.com/' }, undefined);
    expect(plan?.call).toEqual({ tool: 'system_open', url: 'https://github.com/' });
    expect(bridgeTakes(plan!.call)).toBe(true);
    expect(instantCall({ kind: 'again' }, undefined, { kind: 'site', url: 'https://github.com/' })?.call).toEqual({ tool: 'system_open', url: 'https://github.com/' });
  });
});

function fakeCore(answer: (call: SystemCall) => Promise<string>) {
  const calls: string[] = [];
  const chats = new Map<string, { busy: boolean; label: string }>();
  let n = 0;
  const core: VoiceCore = {
    async createChat(_agent, options) {
      const id = `chat-${++n}`;
      chats.set(id, { busy: false, label: 'Claude' });
      calls.push(`create "${options?.title}"`);
      return { id, label: 'Claude' };
    },
    chat: (id) => chats.get(id),
    async send(id, text) {
      calls.push(`send ${id} ${text}`);
    },
    async followUp(id, text) {
      calls.push(`followUp ${id} ${text}`);
      return { into: 'next', done: Promise.resolve() };
    },
    async cancel() {},
    clearQueue() {},
    async bridgeCall(id, call) {
      calls.push(`${id} ${JSON.stringify(call)}`);
      return answer(call);
    },
  };
  return { core, calls };
}

describe('instant commands in the editor', () => {
  it('runs them with no agent turn, repeats them, and sends everything else to the agent', async () => {
    const { core, calls } = fakeCore(async (c) => (c.tool === 'system_ui_keys' ? `Pressed ${c.keys} in ${c.app}.` : 'Opened.'));
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m) });
    await run.take({ type: 'partial', utterance: 'u1', seq: 0, text: 'scroll down' });
    await run.take({ type: 'final', utterance: 'u1', seq: 1, text: 'Scroll down.', front: 'chrome' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'A little more.', front: 'chrome' });
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'Make the button blue.' });
    await run.idle();
    run.dispose();
    expect(calls).toEqual([
      'create "Scroll down."',
      'chat-1 {"tool":"system_ui_keys","app":"chrome","keys":"pagedown"}',
      'chat-1 {"tool":"system_ui_keys","app":"chrome","keys":"down"}',
      'followUp chat-1 Make the button blue.',
    ]);
    expect(replies.slice(0, 2)).toEqual([
      { type: 'said', agent: 'FriedLiver', text: 'Pressed pagedown in chrome.' },
      { type: 'said', agent: 'FriedLiver', text: 'Pressed down in chrome.' },
    ]);
  });

  it('"open the reports": no app of that name, so the agent, never one that only sounds like it', async () => {
    const { core, calls } = fakeCore(async () => {
      throw new Error('No app named "Reports" is installed.');
    });
    core.appBySound = async () => (calls.push('by sound'), 'Report Viewer');
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: () => {} });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Open the reports.' });
    await run.idle();
    run.dispose();
    expect(calls).toEqual(['create "Open the reports."', 'chat-1 {"tool":"system_open","app":"Reports"}', 'followUp chat-1 Open the reports.']);
  });

  it('"open WhatsApp" with no such app is the site; "in Chrome" with no Chrome is the browser there is; both with the words said', async () => {
    const { core, calls } = fakeCore(async (c) => {
      if (c.tool === 'system_open' && ('app' in c || 'in' in c)) throw new Error('No installed app is named that.');
      return 'Opened.';
    });
    const heard: (string | undefined)[] = [];
    const call = core.bridgeCall!;
    core.bridgeCall = (id, c, signal, said) => (heard.push(said), call(id, c, signal, said));
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: () => {} });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Open WhatsApp.' });
    await run.idle();
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'Open YouTube in Chrome.' });
    await run.idle();
    run.dispose();
    expect(calls.slice(1)).toEqual([
      'chat-1 {"tool":"system_open","app":"WhatsApp"}',
      'chat-1 {"tool":"system_open","url":"https://web.whatsapp.com/"}',
      'chat-1 {"tool":"system_open","url":"https://www.youtube.com/","in":"Google Chrome"}',
      'chat-1 {"tool":"system_open","url":"https://www.youtube.com/"}',
    ]);
    expect(heard).toEqual(['Open WhatsApp.', 'Open WhatsApp.', 'Open YouTube in Chrome.', 'Open YouTube in Chrome.']);
  });

  it('hands the words to the agent when the command cannot be done, but not when the person said no', async () => {
    const { core, calls } = fakeCore(async (c) => {
      if (c.tool === 'system_open') throw new Error('No app named "Fox Paint" is installed.');
      throw new Error('The user did not allow this. Carry on without it, or ask the user about it in your reply.');
    });
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m) });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Open Fox Paint.' });
    await run.idle();
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'Next tab.', front: 'chrome' });
    await run.idle();
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'Scroll down.' });
    await run.idle();
    run.dispose();
    expect(calls).toEqual([
      'create "Open Fox Paint."',
      'chat-1 {"tool":"system_open","app":"Fox Paint"}',
      'followUp chat-1 Open Fox Paint.',
      'chat-1 {"tool":"system_ui_keys","app":"chrome","keys":"ctrl+tab"}',
      // No app in front: the agent.
      'followUp chat-1 Scroll down.',
    ]);
    expect(replies).toContainEqual({ type: 'error', message: 'The user did not allow this. Carry on without it, or ask the user about it in your reply.' });
  });

  it('zooms, presses, types and opens pages the same way, by the editor\'s platform', async () => {
    const { core, calls } = fakeCore(async (c) => (c.tool === 'system_ui_type' ? 'Typed.' : 'Done.'));
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: () => {}, platform: 'darwin' });
    await run.take({ type: 'partial', utterance: 'u1', seq: 0, text: 'zoom in' });
    await run.take({ type: 'final', utterance: 'u1', seq: 1, text: 'Zoom in.', front: 'Safari' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'More.', front: 'Safari' });
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'Press delete.', front: 'TextEdit' });
    await run.take({ type: 'final', utterance: 'u4', seq: 0, text: 'Type "Hello there".', front: 'TextEdit' });
    await run.take({ type: 'final', utterance: 'u5', seq: 0, text: 'Open github.com.' });
    // Refused by system_ui_keys: the agent's, with the same words.
    await run.take({ type: 'final', utterance: 'u6', seq: 0, text: 'Press command Q.', front: 'TextEdit' });
    await run.idle();
    run.dispose();
    expect(calls).toEqual([
      'create "Zoom in."',
      'chat-1 {"tool":"system_ui_keys","app":"Safari","keys":"cmd+="}',
      'chat-1 {"tool":"system_ui_keys","app":"Safari","keys":"cmd+="}',
      'chat-1 {"tool":"system_ui_keys","app":"TextEdit","keys":"delete"}',
      'chat-1 {"tool":"system_ui_type","app":"TextEdit","text":"Hello there"}',
      'chat-1 {"tool":"system_open","url":"https://github.com/"}',
      'followUp chat-1 Press command Q.',
    ]);
  });

  it('typing the person declines on its card (a terminal, a secret) is not handed to the agent', async () => {
    const { core, calls } = fakeCore(async () => {
      throw new Error('The user did not allow this. Carry on without it, or ask the user about it in your reply.');
    });
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m), platform: 'win32' });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Type rm -rf build', front: 'WindowsTerminal' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'Press enter.', front: 'WindowsTerminal' });
    await run.idle();
    run.dispose();
    expect(calls).toEqual([
      'create "Type rm -rf build"',
      'chat-1 {"tool":"system_ui_type","app":"WindowsTerminal","text":"rm -rf build"}',
      'chat-1 {"tool":"system_ui_keys","app":"WindowsTerminal","keys":"return"}',
    ]);
    expect(replies.filter((r) => r.type === 'error')).toHaveLength(2);
  });

  it('a spoken click goes to the pointer with no app in front; one that cannot be done is said, never handed to the agent', async () => {
    const { core, calls } = fakeCore(async (c) => {
      if (c.tool === 'system_ui_point' && 'at' in c && c.action === 'right_click') throw new Error('That is one of FriedLiver’s own windows: FriedLiver does not act on itself.');
      return 'Done: Click button “Save” in notepad under the pointer at (30, 40) on display 0.';
    });
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m) });
    await run.take({ type: 'partial', utterance: 'u1', seq: 0, text: 'click' });
    await run.take({ type: 'final', utterance: 'u1', seq: 1, text: 'Click.' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'Right click.' });
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'Click the blue button.' });
    await run.idle();
    run.dispose();
    expect(calls).toEqual([
      'create "Click."',
      'chat-1 {"tool":"system_ui_point","at":"pointer","action":"click"}',
      'chat-1 {"tool":"system_ui_point","at":"pointer","action":"right_click"}',
      // Not the failed right click: only words that name a thing go to the agent.
      'followUp chat-1 Click the blue button.',
    ]);
    expect(replies).toContainEqual({ type: 'said', agent: 'FriedLiver', text: 'Done: Click button “Save” in notepad under the pointer at (30, 40) on display 0.' });
    expect(replies).toContainEqual({ type: 'error', message: 'That is one of FriedLiver’s own windows: FriedLiver does not act on itself.' });
  });

  it('is off without the system tools, and for a named agent', async () => {
    const { core, calls } = fakeCore(async () => 'x');
    const plain = { ...core, bridgeCall: undefined };
    const run = new VoiceRun({ core: plain, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: () => {} });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Scroll down.', front: 'chrome' });
    await run.idle();
    run.dispose();
    expect(calls).toEqual(['create "Scroll down."', 'send chat-1 Scroll down.']);
  });
});

describe('changing the mode by voice', () => {
  it('knows the phrases, said plainly or politely', () => {
    expect(matchModeChange('Use auto mode.')).toEqual({ kind: 'appControl', to: 'doit' });
    expect(matchModeChange('okay switch to automatic mode please')).toEqual({ kind: 'appControl', to: 'doit' });
    expect(matchModeChange('Be careful.')).toEqual({ kind: 'appControl', to: 'careful' });
    expect(matchModeChange('ask me first')).toEqual({ kind: 'appControl', to: 'careful' });
    expect(matchModeChange('Do it in front.')).toEqual({ kind: 'whileIWork', to: 'pause' });
    expect(matchModeChange('work in the foreground')).toEqual({ kind: 'whileIWork', to: 'pause' });
    expect(matchModeChange('do it in front of me')).toEqual({ kind: 'whileIWork', to: 'pause' });
    expect(matchModeChange('Do it in the background.')).toEqual({ kind: 'whileIWork', to: 'background' });
    expect(matchModeChange('in the background')).toEqual({ kind: 'whileIWork', to: 'background' });
    expect(matchModeChange('I just want to see it on the screen.')).toEqual({ kind: 'showMeHow', on: true });
    expect(matchModeChange('just show me')).toEqual({ kind: 'showMeHow', on: true });
    expect(matchModeChange('Stop showing me, do it yourself.')).toBeNull();
    expect(matchModeChange('do it yourself')).toEqual({ kind: 'showMeHow', on: false });
    expect(matchModeChange('stop showing me')).toEqual({ kind: 'showMeHow', on: false });
  });

  it('knows the ways to ask for the front or the background in the middle of a task', () => {
    for (const t of ['switch to the background', 'Go back to the background, please.', 'work in the bg', 'in bg', 'background', 'give me my screen back', 'I need my mouse', 'continue in the background']) expect(matchModeChange(t), t).toEqual({ kind: 'whileIWork', to: 'background' });
    for (const t of ['come to the front', 'switch back to the foreground', 'let me watch', 'let me see you work', 'do it where I can see it', 'use my screen', 'work in front of me now']) expect(matchModeChange(t), t).toEqual({ kind: 'whileIWork', to: 'pause' });
    for (const t of ['put the logo in the background', 'make the background blue', 'switch to the front page', 'go to the front desk notes', 'let me see the budget', 'I need my computer science notes']) expect(matchModeChange(t), t).toBeNull();
    expect(modeWithin('Open my budget in front of me.')).toEqual({ kind: 'whileIWork', to: 'pause' });
    expect(modeWithin('Sort the invoices in the background while I write')).toEqual({ kind: 'whileIWork', to: 'background' });
    for (const t of ['Rename my screenshots in the background', 'finish the report in bg', 'In the background, sort the invoices']) expect(modeWithin(t), t).toEqual({ kind: 'whileIWork', to: 'background' });
    for (const t of ['put the logo in the background', 'play music in the background', 'make the text in the background', 'the car in front of me is red']) expect(modeWithin(t), t).toBeNull();
  });

  it('knows hands-free: one Allow for everything said', () => {
    for (const t of ['Allow always.', 'always allow', 'allow everything', 'Turn on hands-free.', 'hands free mode please', 'go hands free', 'Stop asking me.', 'no more asking', "don't ask me every time", 'do not ask me again']) {
      expect(matchModeChange(t), t).toEqual({ kind: 'handsFree' });
    }
    for (const t of ['allow always for the clipboard and then paste it', 'stop asking the server for updates', 'open the hands free settings in Teams', "don't ask me about the database"]) {
      expect(matchModeChange(t), t).toBeNull();
    }
    expect(asksLess({ kind: 'handsFree' }), 'it asks less: a click decides, never the voice').toBe(true);
  });

  it('leaves requests to the agent', () => {
    for (const t of ['Do it.', 'just do it', 'Hey Jarvis, do it', 'Open Notepad.', 'Do it in front of the file list.', 'show me the flights to Delhi', 'make it automatic', 'be careful with the database and run the migration', 'run the tests in the background and tell me when they pass']) {
      expect(matchModeChange(t), t).toBeNull();
    }
  });

  it('only switching to auto mode asks less, so only it waits for a click', () => {
    expect(asksLess({ kind: 'appControl', to: 'doit' })).toBe(true);
    for (const c of [{ kind: 'appControl', to: 'careful' }, { kind: 'whileIWork', to: 'pause' }, { kind: 'whileIWork', to: 'background' }, { kind: 'showMeHow', on: true }, { kind: 'showMeHow', on: false }] as const) {
      expect(asksLess(c), JSON.stringify(c)).toBe(false);
    }
  });

  it('a request that says how it is to be done changes that first, and goes to the agent whole', async () => {
    const { core, calls } = fakeCore(async () => 'x');
    const changes: ModeChange[] = [];
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: () => {}, mode: async (c) => (changes.push(c), 'In front.') });
    await run.take({ type: 'partial', utterance: 'u1', seq: 0, text: 'sort my invoices in front of me' });
    await run.take({ type: 'final', utterance: 'u1', seq: 1, text: 'Sort my invoices in front of me.' });
    await run.idle();
    run.dispose();
    expect(changes).toEqual([{ kind: 'whileIWork', to: 'pause' }]);
    expect(calls).toEqual(['create "Sort my invoices in front of me."', 'send chat-1 Sort my invoices in front of me.']);
  });

  it('goes to the editor, never to the agent, and what the editor says comes back', async () => {
    const { core, calls } = fakeCore(async () => 'x');
    const replies: VoiceOut[] = [];
    const changes: ModeChange[] = [];
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m), mode: async (c) => (changes.push(c), 'Working in front.') });
    await run.take({ type: 'partial', utterance: 'u1', seq: 0, text: 'do it in front' });
    await run.take({ type: 'final', utterance: 'u1', seq: 1, text: 'Do it in front.' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'Do it in front of the file list.' });
    await run.idle();
    run.dispose();
    expect(changes).toEqual([{ kind: 'whileIWork', to: 'pause' }]);
    expect(replies[0]).toEqual({ type: 'said', agent: 'FriedLiver', text: 'Working in front.' });
    expect(calls).toEqual(['create "Do it in front of the file list."', 'send chat-1 Do it in front of the file list.']);
  });
});

it.each([
  ['go back one page', 'cmd+[', 'alt+left'],
  ['go forward in the browser', 'cmd+]', 'alt+right'],
  ['focus the address bar', 'cmd+l', 'ctrl+l'],
])('routes "%s" only to a browser', (words, mac, other) => {
  const command = matchInstant(words)!;
  expect(instantCall(command, 'Safari', undefined, true)?.call).toMatchObject({ keys: mac });
  expect(instantCall(command, 'chrome.exe')?.call).toMatchObject({ keys: other });
  expect(instantCall(command, 'Terminal')).toBeUndefined();
});

it.each(['Firefox ESR', 'firefox-esr', 'Firefox Web Browser', 'Mozilla Firefox'])('recognizes %s as a browser for navigation', name => {
  expect(instantCall({ kind: 'browser', action: 'back' }, name)?.call).toEqual({ tool: 'system_ui_keys', app: name, keys: 'alt+left' });
});
