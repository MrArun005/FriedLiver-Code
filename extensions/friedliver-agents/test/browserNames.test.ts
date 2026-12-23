import { describe, expect, it } from 'vitest';
import { isBrowserApp } from '../src/shared/system';

describe('a browser, by any name it goes by', () => {
  for (const name of ['Safari', 'Google Chrome', 'Google-chrome', 'google-chrome-stable', 'Google Chrome Canary', 'Google Chrome Beta', 'Chromium-browser', 'chromium', 'Chromium (sandboxed)', 'firefox_firefox', 'firefox-esr', 'Firefox Developer Edition', 'Firefox Nightly', 'org.mozilla.firefox', 'Brave-browser', 'brave-browser-beta', 'Brave Browser', 'Microsoft-edge', 'microsoft-edge-stable', 'Microsoft Edge Dev', 'msedge.exe', 'Vivaldi-stable', 'Tor Browser', 'DuckDuckGo', 'Safari Technology Preview', 'Comet', 'ChatGPT Atlas', 'Mullvad Browser', 'opera_gx'])
    it(name, () => expect(isBrowserApp(name)).toBe(true));
  for (const name of ['Finder', 'File Browser', 'Arc Studio', 'Notes', 'Code', 'Visual Studio Code', 'Zed Preview', 'Mousepad', 'Object Browser', 'com.apple.TextEdit', ''])
    it(`not ${name || 'nothing'}`, () => expect(isBrowserApp(name)).toBe(false));
});

it('Dia is a browser on a Mac and on Windows, and the diagram editor on Linux', () => {
  expect(['darwin', 'win32'].map((p) => isBrowserApp('Dia', p as NodeJS.Platform))).toEqual([true, true]);
  expect(isBrowserApp('Dia')).toBe(true);
  expect(isBrowserApp('Dia', 'linux')).toBe(false);
  for (const b of ['Google Chrome', 'firefox-esr', 'Dia Browser']) expect(isBrowserApp(b, 'linux'), b).toBe(true);
});
