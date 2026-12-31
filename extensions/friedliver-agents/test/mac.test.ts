// What Maya knows of a Mac by heart (shared/mac.ts), done with no model.
import { describe, expect, it } from 'vitest';
import { instantCall, matchInstant } from '../src/shared/instant';
import { MAC_KNOWS, macPane } from '../src/shared/mac';
import { likeAPersonBrief, parseKeys } from '../src/shared/system';

const call = (said: string, front = 'Safari', mac = true) => {
  const cmd = matchInstant(said);
  return cmd ? instantCall(cmd, front, undefined, mac)?.call : undefined;
};

describe('a Mac by heart', () => {
  it('settings pages, however they are said', () => {
    for (const [said, page] of [
      ['Open Wi-Fi settings.', 'Wi-Fi'], ['wifi settings', 'Wi-Fi'], ['Maya, open the Bluetooth settings', 'Bluetooth'], ['show me display settings', 'Displays'], ['open sound preferences', 'Sound'],
      ['software update', 'Software Update'], ['go to privacy and security settings', 'Privacy & Security'], ['open battery settings please', 'Battery'],
    ]) expect(call(said), said).toEqual({ tool: 'system_open', app: `${page} settings` });
    expect(macPane('Wi-Fi settings')?.url).toBe('x-apple.systempreferences:com.apple.wifi-settings-extension');
    expect(macPane('Software Update settings')?.name).toBe('Software Update');
    for (const no of ['Slack settings', 'settings', 'Bluetooth', 'Wi-Fi password']) expect(macPane(no), no).toBeUndefined();
  });

  it('folders and keys', () => {
    expect(call('open downloads')).toEqual({ tool: 'system_open', path: '~/Downloads' });
    expect(call('show me my documents')).toEqual({ tool: 'system_open', path: '~/Documents' });
    expect(call('open the desktop folder')).toEqual({ tool: 'system_open', path: '~/Desktop' });
    expect(call('take a screenshot')).toEqual({ tool: 'system_ui_keys', app: 'Safari', keys: 'cmd+shift+3' });
    expect(call('open a new window')).toEqual({ tool: 'system_ui_keys', app: 'Safari', keys: 'cmd+n' });
    for (const [said, k] of [['record my screen', 'cmd+shift+5'], ['open the emoji picker', 'ctrl+cmd+space']]) {
      expect(call(said), said).toMatchObject({ keys: k });
      expect(parseKeys(k), k).toBeDefined();
    }
    expect(call('open music')).toEqual({ tool: 'system_open', app: 'Music' });
    expect(call('take a screenshot and send it to Dana')).toBeUndefined();
  });

  it('is the agent\'s anywhere but on a Mac', () => {
    for (const said of ['open wifi settings', 'open downloads', 'take a screenshot']) expect(call(said, 'chrome', false), said).toBeUndefined();
  });

  it('the model is told it too, on a Mac only', () => {
    expect(likeAPersonBrief(undefined, 'onScreen', true)).toContain(MAC_KNOWS);
    expect(likeAPersonBrief()).not.toContain(MAC_KNOWS);
  });
});
