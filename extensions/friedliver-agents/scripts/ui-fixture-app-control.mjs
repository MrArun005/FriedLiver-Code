// Set Up App Control and App Control History as the host would send them (setupPage.ts, historyPage.ts). Only the
// UI harness uses it: ?surface=setup[&platform=windows|linux][&granted=1] and ?surface=history.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const ROWS = {
  mac: [
    { key: 'accessibility', name: 'Accessibility', why: "Read and use the controls in another app's window (system_ui_*).", state: 'missing', pane: true },
    { key: 'screen', name: 'Screen Recording', why: 'Window titles in the app list, and window screenshots for the pointer tools.', state: 'granted', pane: true },
    { key: 'microphone', name: 'Microphone', why: 'Dictation in the composer and the Companion’s voice.', state: 'granted', pane: true },
    { key: 'speech', name: 'Speech Recognition', why: 'Turns what you say into text, on this Mac.', state: 'missing', pane: true },
  ],
  win: [
    { key: 'uia', name: 'UI Automation', why: 'Reading and using other apps’ controls. Windows asks for nothing here.', state: 'none', pane: false },
    { key: 'microphone', name: 'Microphone', why: 'Dictation in the composer and the Companion’s voice.', state: 'missing', pane: true },
  ],
};

export function setupFixture(now, platform = 'mac', granted = false) {
  const p = platform === 'windows' ? 'win' : platform === 'linux' ? 'other' : 'mac';
  const rows = (ROWS[p] ?? []).map((r) => (granted && r.state === 'missing' ? { ...r, state: 'granted' } : r));
  return { platform: p, rows, at: now };
}

export function historyFixture(now) {
  const shot = fs.readFileSync(path.join(here, '..', 'screenshots', '07-chat-center.png')).toString('base64');
  const e = (min, over) => ({ id: `h${min}`, at: now - min * 60_000, chatId: 'chat-c1', chat: 'Reply to Priya', agent: 'Claude', tool: 'system_ui_act', app: 'Mail', risk: 'none', by: 'doit', ok: true, ...over });
  return {
    undoable: 'h1',
    rows: [
      e(1, { summary: 'Fill text field “Subject” with 18 characters in Mail', undo: 'value' }),
      e(2, { summary: 'Press button “Send” in Mail', risk: 'send', by: 'you', final: true, ok: false, error: 'The user did not allow this. Carry on without it, or ask the user about it in your reply.' }),
      e(3, { tool: 'system_screenshot_window', summary: 'Screenshot Safari', app: 'Safari', risk: 'browser', by: 'you', picture: { url: `data:image/png;base64,${shot}` } }),
      e(4, { tool: 'system_ui_point', summary: 'Click button “Continue” at (412, 88) in Safari', app: 'Safari', risk: 'browser', picture: 'deleted' }),
      e(14, { tool: 'system_screenshot_window', summary: 'Screenshot Numbers', app: 'Numbers', chatId: 'chat-c2', chat: 'Q3 budget', by: 'you', picture: 'deleted' }),
      e(15, { tool: 'system_ui_type', summary: 'Type 42 characters in Numbers', app: 'Numbers', chatId: 'chat-c2', chat: 'Q3 budget', by: 'auto', undone: true }),
      e(16, { tool: 'system_ui_act', summary: 'Press button “Pay £49.00” in Safari', app: 'Safari', risk: 'money', by: 'you', final: true }),
    ],
  };
}
