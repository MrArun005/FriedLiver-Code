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
  it('says only what was done', () => {
    expect(instantSaid({ kind: 'media', key: 'play_pause' }, 'Pressed play_pause. Take a new …')).toBe('I pressed play/pause.');
    expect(instantSaid({ kind: 'folder', path: '~/Desktop/Trips' }, 'Created /Users/x/Desktop/Trips.')).toBe('Made the folder Trips.');
  });
});
