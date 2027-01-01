// The commands that went to a model in the 100 jobs of 2027-01-01 and took 27 to 76 s: now one call, with no model.
import { describe, expect, it } from 'vitest';
import { parseCall, type SystemCall } from '../src/bridge/protocol';
import { instantCall, instantSaid, matchInstant } from '../src/shared/instant';

const callOf = (said: string, front = 'TextEdit', mac = true): SystemCall | undefined => {
  const cmd = matchInstant(said);
  return cmd ? instantCall(cmd, front, undefined, mac)?.call : undefined;
};

describe('done at once', () => {
  it.each([
    ['Minimise Chrome.', { tool: 'system_window', app: 'Chrome', action: 'minimize' }],
    ['hey Maya, maximize the Google Chrome window', { tool: 'system_window', app: 'Google Chrome', action: 'maximize' }],
    ['minimize this window', { tool: 'system_window', app: 'TextEdit', action: 'minimize' }],
    ['Open a new browser tab in Chrome', { tool: 'system_ui_keys', app: 'Chrome', keys: 'cmd+t' }],
    ['Pause the video in Chrome', { tool: 'system_ui_keys', app: 'Finder', keys: 'play_pause' }],
    ['next song', { tool: 'system_ui_keys', app: 'Finder', keys: 'next_track' }],
    ['turn the brightness down', { tool: 'system_ui_keys', app: 'Finder', keys: 'brightness_down' }],
    ['Lock my screen.', { tool: 'system_ui_keys', app: 'Finder', keys: 'lock_screen' }],
    ['put my Mac to sleep', { tool: 'system_ui_keys', app: 'Finder', keys: 'sleep_computer' }],
    ['Turn off Wi-Fi.', { tool: 'system_setting', name: 'wifi', on: false }],
    ['turn the wifi on', { tool: 'system_setting', name: 'wifi', on: true }],
    ['switch my Mac to dark mode', { tool: 'system_setting', name: 'dark_mode', on: true }],
    ['turn off dark mode on my mac', { tool: 'system_setting', name: 'dark_mode', on: false }],
    ['Quit Chrome', { tool: 'system_window', app: 'Chrome', action: 'quit' }],
    ['Create a folder called Trip Photos on my desktop.', { tool: 'system_files', action: 'create_folder', paths: ['~/Desktop/Trip Photos'] }],
  ] as [string, SystemCall][])('%s', (said, call) => {
    expect(callOf(said)).toEqual(call);
    // What the bridge would take from an agent too.
    const { tool, ...args } = call;
    expect(parseCall(tool, args)).toEqual(call);
  });
  it('in a browser that is in front, a new tab is there', () => expect(callOf('open a new browser tab', 'Google Chrome')).toEqual({ tool: 'system_ui_keys', app: 'Google Chrome', keys: 'cmd+t' }));
  it('leaves what is more than that to the agent', () => {
    for (const t of ['minimise everything but the report', 'minimize all windows', 'hide the sidebar in Word', 'turn the brightness down, then back up', 'create a folder on my desktop', 'create a folder called a/b on the desktop', 'create a folder for my trip on the desktop', 'pause the download', 'maximize the picture of the house'])
      expect(callOf(t), t).toBeUndefined();
    expect(callOf('pause the video', 'Chrome', false), 'no such key elsewhere').toBeUndefined();
  });
  it('quits, locks and sleeps only when exactly that is said, and only on a Mac', () => {
    for (const t of ['quit', 'quit it', 'quit everything', 'quit all apps', 'quit Maya', 'quit talking', 'quit without saving', 'lock the file', 'sleep', 'go to sleep', 'turn off the wifi at the office', 'dark mode']) expect(callOf(t), t).toBeUndefined();
    for (const t of ['quit Chrome', 'lock my screen', 'turn off wifi']) expect(callOf(t, 'Chrome', false), t).toBeUndefined();
    expect(instantSaid({ kind: 'window', action: 'quit', app: 'Notes' }, 'Done: Notes has quit.')).toBe('It has quit.');
    expect(instantSaid({ kind: 'setting', name: 'wifi', on: false }, 'Done: Wi-Fi is off.')).toBe('Wi-Fi is off.');
  });
  it('says only what was done', () => {
    expect(instantSaid({ kind: 'media', key: 'play_pause' }, 'Pressed play_pause. Take a new …')).toBe('I pressed play/pause.');
    expect(instantSaid({ kind: 'folder', path: '~/Desktop/Trips' }, 'Created /Users/x/Desktop/Trips.')).toBe('Made the folder Trips.');
  });
});
