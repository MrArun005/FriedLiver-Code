import { describe, expect, it } from 'vitest';
import { computerTask, needsBrain, voiceModel } from '../src/shared/voiceModel';

const claude = [
  { value: 'default', name: 'Default (recommended)' },
  { value: 'claude-opus-4-5', name: 'Opus 4.5' },
  { value: 'claude-haiku-4-5', name: 'Haiku 4.5' },
  { value: 'claude-haiku-3-5', name: 'Haiku 3.5' },
];
const gemini = [
  { value: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
  { value: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
];

describe('the model a voice chat starts on', () => {
  it('"fast" (the default) is the newest of the agent\'s quick family', () => {
    expect(voiceModel('fast', 'claude', claude)).toBe('claude-haiku-4-5');
    expect(voiceModel(undefined, 'claude', claude)).toBe('claude-haiku-4-5');
    expect(voiceModel('fast', 'gemini', gemini)).toBe('gemini-2.5-flash');
  });

  it('takes the next quickest when the account has no Haiku, with the ids Claude reports', () => {
    // As Claude reported them on a real machine (state.vscdb): aliases, no Haiku.
    expect(voiceModel('fast', 'claude', [{ value: 'default', name: 'Default (recommended)' }, { value: 'sonnet', name: 'Sonnet' }])).toBe('sonnet');
    // Aliases with Haiku (scripts/ui-fixture-reference.mjs): the alias, not an older pinned id.
    expect(voiceModel('fast', 'claude', [{ value: 'opus', name: 'Opus 5.5' }, { value: 'sonnet', name: 'Sonnet 5.5' }, { value: 'haiku', name: 'Haiku 5.5' }, { value: 'haiku-4-5', name: 'Haiku 4.5' }])).toBe('haiku');
  });

  it('keeps the agent\'s own default when asked to, when nothing fits, or before it reported its models', () => {
    expect(voiceModel('default', 'claude', claude)).toBeUndefined();
    expect(voiceModel('', 'claude', claude)).toBeUndefined();
    expect(voiceModel('fast', 'codex', [{ value: 'gpt-5.6-terra', name: 'GPT-5.6 Terra' }])).toBeUndefined();
    expect(voiceModel('sonnet', 'claude', claude)).toBeUndefined();
    expect(voiceModel('fast', 'claude', [{ value: 'default', name: 'Default (recommended)' }, { value: 'opus', name: 'Opus' }])).toBeUndefined();
    expect(voiceModel('fast', 'claude', [])).toBeUndefined();
  });

  it('takes a model named in the setting, by id or a family', () => {
    expect(voiceModel('opus', 'claude', claude)).toBe('claude-opus-4-5');
    expect(voiceModel('claude-haiku-3-5', 'claude', claude)).toBe('claude-haiku-3-5');
    // An agent's name is not a model.
    expect(voiceModel('gemini', 'claude', claude)).toBeUndefined();
  });
});

describe('hands or brain: the model a spoken task starts on', () => {
  it('making or fixing software is thinking work, on the agent\'s own model', () => {
    for (const t of ['make a tic-tac-toe game', 'build me a website for my bakery', 'fix the bug in the login', 'refactor the API client', 'write a Python script that renames my photos', 'explain this code', 'add tests for the parser'])
      expect(needsBrain(t), t).toBe(true);
    expect(voiceModel('fast', 'claude', claude, 'make a tic-tac-toe game')).toBeUndefined();
  });

  it('opening, clicking, searching, drawing and writing a note stay on the quick model', () => {
    for (const t of ['open a whiteboard and draw a tree', 'find me a flight to Delhi', 'open Notes', 'write an email to Sam', 'play some music', 'search for cheap hotels', 'create a new folder on the desktop', 'add a reminder for 5 pm'])
      expect(needsBrain(t), t).toBe(false);
    expect(voiceModel('fast', 'claude', claude, 'find me a flight to Delhi')).toBe('claude-haiku-4-5');
  });

  it('a model named in the setting is kept whatever the request', () => {
    expect(voiceModel('opus', 'claude', claude, 'open notes')).toBe('claude-opus-4-5');
    expect(voiceModel('claude-haiku-3-5', 'claude', claude, 'make a game')).toBe('claude-haiku-3-5');
  });
});

describe('typed words that are a task on this computer', () => {
  it('get the quick model', () => {
    for (const t of [
      'Write a shopping list and save it', 'What is on my calendar today?', 'Open the latest email from Mark and draft a friendly reply',
      'In sales.ods, sort by revenue and add a Total row in LibreOffice Calc', 'Find flights from Chicago to Austin under $300 at https://fly.example/api/x',
      'Rename the 40 photos in /home/me/project/shoot to client-shoot-001', 'Fill in the form with my name and phone number', 'Turn on dark mode',
    ]) expect(computerTask(t), t).toBe(true);
  });
  it('and nothing that is, or may be, about code', () => {
    for (const t of [
      'Explain how this project works', 'Find a failing test and fix it', 'Open src/auth.ts and explain it', 'Add an email field to the signup component',
      'Download the npm package and pin it', 'Make a website for my bakery', 'Find every TODO in the repo and list them in a spreadsheet', 'Review my pull request',
      'Why is this slow?', 'hello', 'Fix the calendar page', 'Refactor the invoice form',
    ]) expect(computerTask(t), t).toBe(false);
  });
});
