// The model a voice chat starts on (friedliver.voice.model): "fast" by default, so the clicks and keys of a spoken
// request come quickly; the work a voice chat hands on (the workforce, a consult, your own chats) keeps its own model.
// Resolved against the models the agent reported, as /discuss's @mentions are; nothing fits → the agent's own default.
import type { AgentKey } from './model';
import { resolveMention } from './discussMentions';
import type { OptionChoice } from './session';

/**
 * Each agent's quick families, quickest first, by the name its models carry: an account without Haiku (Claude reports
 * only `default` and `sonnet` on some plans) gets Sonnet. An agent with none here keeps its default for "fast".
 */
export const FAST_FAMILY: Partial<Record<AgentKey, string[]>> = { claude: ['haiku', 'sonnet'], gemini: ['flash'], antigravity: ['flash'] };

/** The model id to start a voice chat on, or undefined for the agent's own default. */
export function voiceModel(setting: unknown, agent: AgentKey, models: OptionChoice[]): string | undefined {
  const s = typeof setting === 'string' ? setting.trim() : 'fast';
  if (!s || s === 'default') return undefined;
  if (!models.length) return undefined;
  for (const query of s === 'fast' ? (FAST_FAMILY[agent] ?? []) : [s]) {
    const found = resolveMention(query, { [agent]: models });
    if ('ok' in found && found.ok.agent === agent && found.ok.model) return found.ok.model;
  }
  return undefined;
}
