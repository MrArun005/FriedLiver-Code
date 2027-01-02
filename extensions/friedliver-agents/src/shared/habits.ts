// How an agent reads everyday app-control requests (docs/SYSTEM-CONTROL.md, "Reading the request"): the habits it
// gets with the system_ui_* tools, and the two the host can tell from the person's own latest words and holds to
// itself: "don't click" (show, never act) and "don't send" (a send is asked, whatever the mode). General, never per app.

/** The habits, in the server's instructions when system_ui_* tools are offered. */
export const APP_HABITS = [
  'Reading requests in apps:',
  'Few calls: go straight to a site\'s page or search results with system_open `url`; skip system_apps when you know the app; send known steps in one system_ui_plan; open all pages you need in one turn; do not re-read a window an answer already shows.',
  'Use the app and the item exactly as the person named them; prefer the app they named over a similar one.',
  '"Don\'t send it", "stop before submitting", "then wait", "leave it open": do everything up to that point, then stop and say so; never press send or submit.',
  '"Circle it, don\'t click it", "show me where", "don\'t click anything", "teach me step by step, wait for me": teach mode even with the setting off: system_ui_annotate with `step` and `wait`, never act. "Do it and show me where": both, in that order.',
  '"Ask before each one": one approval per item, no system_ui_plan batching.',
  'A short correction mid-task ("no, the other one") redirects the last target: move to the one they mean.',
  '"Check off each change as you finish it": keep a short checklist on screen with system_ui_say (✓ done, ☐ next).',
  '"Read me…", "tell me…": put the answer first: FriedLiver shows it on screen.',
].join(' ');

const NOT = String.raw`(?:don['’]?t|do not|never|without|not)`;

/** The person asked to be shown, not for the agent to act: "don't click", "circle it", "show me where", "teach me". */
const SHOW_ONLY = new RegExp(
  String.raw`\b${NOT} (?:click|tap)(?:ing)?(?: on)?(?: (?:anything|it|them|a thing))?(?=\s*(?:[.,;:!?)]|$|and\b|but\b|just\b|yet\b))|\bcircle (?:it|them|where)\b|\bshow me (?:where|how)\b(?! (?:much|many|big|long|often|far))|\bteach me\b|\bpoint (?:it |them )?out\b|\bjust (?:show|point)\b`,
  'i',
);

/** The person asked to stop short of sending: "don't send", "stop before submitting", "leave it open", "then wait". */
const HOLD_SEND = new RegExp(
  String.raw`\b${NOT} (?:(?:press|click|tap|hit) )?(?:send|submit|post)(?:t?ing)?\b|\bbut not (?:send|submit|post)\b|\bstop (?:right |just )?before (?:send|submit|post)(?:t?ing)?\b|\bleave it open\b|\bthen wait\b|\bwait for me\b`,
  'i',
);

/** Something to do, and to be shown after it: "save it as a template and show me where templates live". The showing is one more
 *  thing asked for, not instead of the doing. Only words that change something: "open Settings and show me where" is showing. */
const DO_THEN_SHOW =
  /^((?:please |can you |could you |hey \w+,? )?(?:add|archive|attach|book|change|copy|create|delete|download|draft|edit|export|fill|fix|make|move|paste|put|rename|replace|save|schedule|send|set|sort|switch|turn|type|write)\b.*?)[,;.]?\s+(?:and|then|and then)\s+show me (?:where|how)\b[^,.;!?\n]*/is;

/** Whether the person's latest words ask to be shown only (teach mode from their words). */
export const showOnly = (latest: string): boolean => SHOW_ONLY.test(latest.trim().replace(DO_THEN_SHOW, '$1'));
/** Whether the person's latest words ask to stop before anything is sent or submitted. */
export const holdsSend = (latest: string): boolean => HOLD_SEND.test(latest);

/**
 * Whether a step only puts the cursor or text in a field, with no Return: "stop before submitting" asks for exactly that, though the
 * field is named "Email" or "Message". A press, a key or a plan with one in it is not such a step.
 */
export function onlyFills(call: { tool: string; action?: unknown; text?: unknown; steps?: readonly { do: string; text?: unknown; keys?: string }[] }): boolean {
  const typed = (text: unknown) => typeof text === 'string' && !/[\r\n]/.test(text);
  if (call.tool === 'system_ui_act') return call.action === 'set_value' || call.action === 'focus';
  if (call.tool === 'system_ui_type') return typed(call.text);
  if (call.tool !== 'system_ui_plan') return false;
  return !!call.steps?.length && call.steps.every((s) => s.do === 'set_value' || s.do === 'focus' || s.do === 'wait' || (s.do === 'type' && typed(s.text)) || (s.do === 'keys' && /^(?:escape|esc|tab|shift\+tab)$/i.test(s.keys ?? '')));
}

export const SHOW_ONLY_REFUSAL =
  "The person asked to be shown, not for you to act (“don't click”, “show me where”): show it with system_ui_annotate (`step`, a short `text`, `wait`) and let them do it.";
export const HELD_SEND = 'You said not to send or submit yet: this would.';

/** The person's words (or the agent's offer they answer) speak of another agent, or of a review or second opinion. */
const OTHER_AGENT = /\b(?:agents?|claude|codex|(?:chat)?gpt|gemini|antigravity|copilot|opencode|consult|delegate|review|(?:second|another|other|different) (?:opinion|model|ai|chat|assistant))\b/i;
/** Addresses, folders and file names: "~/claude/notes" or "review.txt" asks for nobody. */
const PLACES = /\S*(?:[/\\]\S*){2,}|(?<!\S)[/~]\S+|[\w-]+\.[a-z][a-z0-9]{0,4}\b/g;

/** Whether another agent was asked for in `words`; `names` are those of the one the agent wants (a custom or named one has any). */
export const asksForAgent = (words: string, names: readonly (string | undefined)[]): boolean => {
  const said = words.replace(PLACES, ' ');
  return OTHER_AGENT.test(said) || names.some((n) => !!n && said.toLowerCase().includes(n.toLowerCase()));
};

/** Said to an agent that hands app work on before trying it (bridgeRequests.ts selfFirst). */
export const DO_IT_FIRST =
  'Not asked: do this yourself first. The other agent has the same apps and waits for the same person. ' +
  'Without a file tool, write a file in an editor: open one with system_open, fill it with system_ui_act set_value, and save it under the exact name and folder. ' +
  'Read a page with system_open and system_ui_read. If you tried and still need another agent, ask again.';
