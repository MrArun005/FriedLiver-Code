// The everyday app-control habits (shared/habits.ts): what the agent is told with the system_ui_* tools, and the
// two the host tells from the person's latest words: "don't click" (show only) and "don't send" (a send is asked).
import { describe, expect, it } from 'vitest';
import { instructionsFor } from '../src/bridge/mcp';
import { multiplies } from '../src/shared/appControlMode';
import { APP_HABITS, holdsSend, onlyFills, showOnly } from '../src/shared/habits';

describe('the app-control habits the agent gets', () => {
  it('cover each everyday phrasing, briefly and without naming any app', () => {
    for (const w of ["Don't send it", 'stop before submitting', 'then wait', 'leave it open', 'never press send or submit', "Circle it, don't click it", 'show me where', "don't click anything", 'teach me step by step', 'system_ui_annotate with `step` and `wait`', 'never act', 'Ask before each one', 'one approval per item', 'no system_ui_plan batching', 'no, the other one', 'redirects the last target', 'Check off each change', 'checklist on screen with system_ui_say', 'Read me', 'tell me', 'put the answer first', 'exactly as the person named them', 'prefer the app they named'])
      expect(APP_HABITS).toContain(w);
    expect(APP_HABITS.length).toBeLessThan(1150);
    expect(APP_HABITS).not.toMatch(/\b(Mail|Outlook|Finder|Explorer|Excel|Numbers|Notes|Safari|Chrome)\b/);
  });

  it('come with the server instructions only when system_ui_* tools are offered', () => {
    expect(instructionsFor([{ name: 'system_ui_read' }, { name: 'system_open' }])).toContain(APP_HABITS);
    expect(instructionsFor([{ name: 'system_open' }])).not.toContain(APP_HABITS);
    expect(instructionsFor([{ name: 'browser_open' }])).not.toContain(APP_HABITS);
  });
});

describe('what the host tells from the person\'s words', () => {
  it('show only: "circle it, don\'t click it", "show me where", "don\'t click anything", "teach me"', () => {
    for (const s of ["Circle it, don't click it.", 'Show me where the Wi-Fi settings are, don’t click anything', 'Teach me step by step, wait for me', 'Just show me how to turn on dark mode', 'do not click', 'Point out the export button', 'Open Settings and show me where to change the font', "Save it and show me where it went, but don't click anything"])
      expect(showOnly(s), s).toBe(true);
    for (const s of ['Turn on dark mode', "Draft a reply to Sam but don't send it", "Don't click send", 'Show me how much space is left', 'Click the blue button', 'Save the reply as a template called Pricing Reply and show me where templates live.', 'Turn on dark mode, then show me how to turn it off'])
      expect(showOnly(s), s).toBe(false);
  });

  it('hold send: "don\'t send", "stop before submitting", "leave it open", "then wait"', () => {
    for (const s of ["Draft a reply to Sam but don't send it", 'Fill in the form and stop before submitting', 'Write it, then wait', 'Leave it open for me', "Don't press send", 'without posting'])
      expect(holdsSend(s), s).toBe(true);
    for (const s of ['Reply to Sam saying I will be late', 'Send the report to Ana', 'Submit the form']) expect(holdsSend(s), s).toBe(false);
  });
});

describe('a step that only fills', () => {
  it('is text put in a field with no Return; a press, a key or a plan with one is not', () => {
    const plan = (...steps: { do: string; text?: string }[]) => ({ tool: 'system_ui_plan', steps });
    for (const c of [{ tool: 'system_ui_act', action: 'set_value' }, { tool: 'system_ui_act', action: 'focus' }, { tool: 'system_ui_type', text: 'hi' }, plan({ do: 'focus' }, { do: 'type', text: 'hi' }, { do: 'set_value' }, { do: 'wait' })]) expect(onlyFills(c), JSON.stringify(c)).toBe(true);
    for (const c of [{ tool: 'system_ui_act', action: 'press' }, { tool: 'system_ui_type', text: 'hi\n' }, { tool: 'system_ui_keys' }, { tool: 'system_ui_point' }, plan(), plan({ do: 'set_value' }, { do: 'press' }), plan({ do: 'keys' }), plan({ do: 'type', text: 'hi\n' })]) expect(onlyFills(c), JSON.stringify(c)).toBe(false);
  });
});

describe('a calculator\'s "×"', () => {
  it('multiplies among all ten digits; anywhere else it closes', () => {
    const digits = [...'0123456789'];
    expect(multiplies('×', digits)).toBe(true);
    expect(multiplies('×', digits.slice(1))).toBe(false);
    expect(multiplies('×', ['Save', 'Page 1'])).toBe(false);
    expect(multiplies('Close', digits)).toBe(false);
  });
});
