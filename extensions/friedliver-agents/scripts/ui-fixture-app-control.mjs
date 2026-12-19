// Set Up App Control and App Control History as the host would send them (setupPage.ts, historyPage.ts). Only the
// UI harness uses it: ?surface=setup[&platform=windows|linux][&granted=1][&step=agent|character|mode|work|permissions|try]
// [&try=passed|failed|running][&drag=1][&voice=1] (the first-run setup's view, host/setupFlow.ts) and ?surface=history.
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

export function setupFixture(now, platform = 'mac', granted = false, more = {}) {
  const p = platform === 'windows' ? 'win' : platform === 'linux' ? 'other' : 'mac';
  const rows = (ROWS[p] ?? []).map((r) => (granted && r.state === 'missing' ? { ...r, state: 'granted' } : r)).map((r) => (r.key === 'uia' ? { ...r, state: 'granted' } : r));
  const steps = p === 'other' ? ['agent'] : ['agent', 'mode', 'work', 'permissions', 'try'];
  const step = steps.includes(more.step) ? more.step : steps[0];
  const tries = {
    passed: { status: 'passed', app: p === 'win' ? 'Notepad' : 'TextEdit', steps: [{ what: `Opened ${p === 'win' ? 'Notepad' : 'TextEdit'}`, ok: true }, { what: 'Made a new document', ok: true }, { what: 'Filled in “Hello from FriedLiver: app control works.”', ok: true }, { what: `Read it back from ${p === 'win' ? 'Notepad' : 'TextEdit'}`, ok: true }] },
    failed: { status: 'failed', app: 'TextEdit', steps: [{ what: 'Opened TextEdit', ok: true }, { what: 'FriedLiver may not use Accessibility yet: turn it on in Permissions.', ok: false }], error: 'FriedLiver may not use Accessibility yet: turn it on in Permissions.' },
    running: { status: 'running', app: 'TextEdit', steps: [{ what: 'Opened TextEdit', ok: true }] },
  };
  return {
    platform: p,
    steps,
    step,
    choices: step === 'agent' ? { agent: 'claude', mode: 'careful', work: 'background', character: 'jas', maya: true } : { agent: 'claude', character: 'jas', maya: true, mode: 'careful', work: 'background' },
    agents: [
      { key: 'claude', name: 'Claude', state: 'signed-in', available: true },
      { key: 'codex', name: 'Codex', state: 'needs-sign-in', available: true },
      { key: 'gemini', name: 'Gemini', state: 'not-installed', available: true },
      { key: 'antigravity', name: 'Antigravity', state: 'unknown', available: p === 'mac' },
    ],
    rows,
    at: now,
    try: { ...(tries[more.try] ?? { status: 'idle', steps: [] }), ...(more.voice ? { voiceHeard: 'open TextEdit and type hello' } : {}) },
    dragHint: more.drag && p === 'mac' && !granted ? ['accessibility'] : [],
    finished: false,
  };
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
