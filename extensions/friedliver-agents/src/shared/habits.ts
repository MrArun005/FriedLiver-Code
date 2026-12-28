// How an agent reads everyday app-control requests (docs/SYSTEM-CONTROL.md, "Reading the request"): the habits it
// gets with the system_ui_* tools, and the two the host can tell from the person's own latest words and holds to
// itself: "don't click" (show, never act) and "don't send" (a send is asked, whatever the mode). General, never per app.

/** The habits, in the server's instructions when system_ui_* tools are offered. */
export const APP_HABITS = [
  'Reading requests in apps:',
  'Few calls: go straight to a site\'s page or search results with system_open `url`; skip system_apps when you know the app; send known steps together in one system_ui_plan; do not re-read a window an answer already shows.',
  'Use the app and the item exactly as the person named them; prefer the app they named over a similar one.',
  '"Don\'t send it", "stop before submitting", "then wait", "leave it open": do everything up to that point, then stop and say so; never press send or submit.',
  '"Circle it, don\'t click it", "show me where", "don\'t click anything", "teach me step by step, wait for me": teach mode even with the setting off: system_ui_annotate with `step` and `wait`, never act.',
  '"Ask before each one": one approval per item, no system_ui_plan batching.',
  'A short correction mid-task ("no, the other one") redirects the last target: move to the one they mean.',
  '"Check off each change as you finish it": keep a short checklist on screen with system_ui_say (✓ done, ☐ next).',
  '"Read me…", "tell me…": answer on screen with system_ui_say and in the chat.',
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

/** Whether the person's latest words ask to be shown only (teach mode from their words). */
export const showOnly = (latest: string): boolean => SHOW_ONLY.test(latest);
/** Whether the person's latest words ask to stop before anything is sent or submitted. */
export const holdsSend = (latest: string): boolean => HOLD_SEND.test(latest);

export const SHOW_ONLY_REFUSAL =
  "The person asked to be shown, not for you to act (“don't click”, “show me where”): show it with system_ui_annotate (`step`, a short `text`, `wait`) and let them do it.";
export const HELD_SEND = 'You said not to send or submit yet: this would.';
