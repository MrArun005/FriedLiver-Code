import { describe, expect, it } from 'vitest';
import { voiceModel } from '../src/shared/voiceModel';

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
