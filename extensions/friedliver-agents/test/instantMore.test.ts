// The commands that went to a model in the 100 jobs of 2027-01-01 and took 27 to 76 s: now one call, with no model.
import { describe, expect, it } from 'vitest';
import { parseCall, type SystemCall } from '../src/bridge/protocol';
import { aloud, instantCall, instantNeeds, instantSaid, matchInstant } from '../src/shared/instant';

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
    ['Create a folder called Fresh in the Bench folder on my Desktop.', { tool: 'system_files', action: 'create_folder', paths: ['~/Desktop/Bench/Fresh'] }],
    ['make a folder "Sun in the Sea" in my documents', { tool: 'system_files', action: 'create_folder', paths: ['~/Documents/Sun in the Sea'] }],
    ['Rename rename-me.txt to renamed.txt in the Bench folder on my Desktop', { tool: 'system_files', action: 'rename', paths: ['~/Desktop/Bench/rename-me.txt'], to: 'renamed.txt' }],
    ['rename the file old notes.txt on my desktop to new notes.txt', { tool: 'system_files', action: 'rename', paths: ['~/Desktop/old notes.txt'], to: 'new notes.txt' }],
    ['Drag drag-me.txt into the Target folder in the Bench folder on my Desktop', { tool: 'system_files', action: 'move', paths: ['~/Desktop/Bench/drag-me.txt'], to: '~/Desktop/Bench/Target' }],
    ['move report.pdf from my downloads to the Work folder in my documents', { tool: 'system_files', action: 'move', paths: ['~/Downloads/report.pdf'], to: '~/Documents/Work' }],
    ['Take a screenshot and save it in the Bench folder on my Desktop as shot.png', { tool: 'system_screen', to: '~/Desktop/Bench/shot.png' }],
    ['take a screenshot and save it on my desktop', { tool: 'system_screen', to: '~/Desktop' }],
    ['Open a new browser tab', { tool: 'system_ui_keys', app: 'browser', keys: 'cmd+t' }],
    ['Pause the video that is playing in Chrome', { tool: 'system_ui_keys', app: 'Finder', keys: 'play_pause' }],
    ['turn the brightness down a little', { tool: 'system_ui_keys', app: 'Finder', keys: 'brightness_down' }],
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
  it('leaves a file or folder that is not said whole to the agent', () => {
    for (const t of ['create a folder called Fresh in Bench on my desktop', 'rename my notes to plan in the Bench folder on my desktop', 'rename a.txt to b.txt', 'move a.txt to the Work folder', 'move a.txt to my desktop', 'move the photos to my desktop', 'move a.txt and b.txt into a new folder on my desktop', 'put a.txt in the same folder on my desktop', 'take a screenshot and save it', 'take a screenshot and save it on my desktop as shot.jpg', 'take a screenshot and send it to Ana'])
      expect(callOf(t), t).toBeUndefined();
  });
  it('names the folders that must be there already', () => {
    const needs = (t: string) => instantNeeds(matchInstant(t)!);
    expect(needs('create a folder called Fresh in the Bench folder on my desktop')).toEqual(['~/Desktop/Bench']);
    expect(needs('create a folder called Fresh on my desktop')).toEqual([]);
    expect(needs('drag a.txt into the Target folder in the Bench folder on my desktop')).toEqual(['~/Desktop/Bench', '~/Desktop/Bench/Target']);
    expect(needs('take a screenshot and save it in the Bench folder on my desktop as shot.png')).toEqual(['~/Desktop/Bench']);
  });
  it('never says an agent\'s notes, a tool or a window\'s title aloud', () => {
    expect(instantSaid({ kind: 'open', app: 'Chrome' }, 'Opened Google Chrome (the app named "Chrome"): its window is up ("Bank - Chrome"). (It was running, and is in front now.)')).toBe('Chrome is open.');
    // No window was seen: not said to be open.
    expect(instantSaid({ kind: 'open', app: 'Chrome' }, 'Opened Google Chrome.')).toBe('I opened Chrome.');
    expect(instantSaid({ kind: 'open', app: 'Chrome' }, 'Chrome is still starting: no window of it is up after 10 seconds.')).toBe('Chrome is still starting.');
    expect(instantSaid({ kind: 'site', url: 'https://www.example.com/a' }, 'Opened https://www.example.com/a in Chrome: its window shows "Hi" (read it with system_ui_read, app "Chrome", before acting on it).')).toBe('Opened example.com.');
    expect(aloud('Pressed Page Down in Chrome. Take a new system_screen or read the app before the next step: what is on screen has likely changed.')).toBe('Pressed Page Down in Chrome.');
    expect(aloud('Opened X ("Secret (1)"). Read it (system_ui_read).\n\nSaved password: 1')).toBe('Opened X.');
  });
  it('says only what was done', () => {
    expect(instantSaid({ kind: 'file', do: 'rename', path: '~/Desktop/a.txt', to: 'b.txt' }, 'Renamed to b.txt: a.txt.')).toBe('Renamed it to b.txt.');
    expect(instantSaid({ kind: 'shot', to: '~/Desktop/Bench/shot.png' }, 'Saved the screenshot as /x/shot.png (1 KB).')).toBe('Saved the screenshot in Bench.');
    expect(instantSaid({ kind: 'media', key: 'play_pause' }, 'Pressed play_pause. Take a new …')).toBe('I pressed play/pause.');
    expect(instantSaid({ kind: 'folder', path: '~/Desktop/Trips' }, 'Created /Users/x/Desktop/Trips.')).toBe('Made the folder Trips.');
  });
});
