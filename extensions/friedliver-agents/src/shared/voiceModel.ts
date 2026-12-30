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

/** Verbs that make or change software: thinking work, for the agent's own model. */
const BUILDS = /\b(make|making|build|building|create|creating|write|writing|code|coding|program|develop|implement|add|change|fix|fixing|debug|refactor|rewrite|port|migrate|test|review|explain|optimi[sz]e|design)\b/;
/** What is software: a request to make one of these is a build. */
const SOFTWARE = /\b(game|games|app|apps|application|website|web ?site|web ?page|webpage|program|script|function|class|component|api|server|backend|frontend|extension|plugin|bot|tool|cli|library|module|bug|bugs|test|tests|code|repo|project|feature|database|schema|query|endpoint|react|python|typescript|javascript|java|html|css|swift|rust)\b/;
/** Verbs that are never a build on their own: thinking about the code itself. */
const THINKS = /\b(debug|refactor|implement|optimi[sz]e)\b/;

/**
 * Hands or brain: whether a spoken request is thinking work (make a game, fix the bug, refactor the API) that should
 * start on the agent's own model, rather than the quick one that opens, clicks, types, searches and draws.
 */
export function needsBrain(text: string): boolean {
  const t = text.toLowerCase();
  return THINKS.test(t) || (BUILDS.test(t) && SOFTWARE.test(t));
}

/**
 * The model id to start a voice chat on, or undefined for the agent's own default. With `fast` and the request's
 * words, a request that needs thinking (needsBrain) keeps the agent's own model: the hands are quick, the brain is not.
 */
export function voiceModel(setting: unknown, agent: AgentKey, models: OptionChoice[], text?: string): string | undefined {
  const s = typeof setting === 'string' ? setting.trim() : 'fast';
  if (!s || s === 'default') return undefined;
  if (s === 'fast' && text !== undefined && needsBrain(text)) return undefined;
  if (!models.length) return undefined;
  for (const query of s === 'fast' ? (FAST_FAMILY[agent] ?? []) : [s]) {
    const found = resolveMention(query, { [agent]: models });
    if ('ok' in found && found.ok.agent === agent && found.ok.model) return found.ok.model;
  }
  return undefined;
}

/** Where a typed request is about the project's code, or could be: never a computer task, whatever else it names. */
const CODE = /\b(fix|page|screen|button|layout|component|code|codebase|repo|repository|project|commits?|branch|pull request|merge|function|class|bug|bugs|tests?|todos?|lint|compile|stack ?trace|terminal|npm|git|api|server|script|regex|deploy|\w+\.(?:[cm]?[jt]sx?|py|go|rs|java|rb|cs|cpp|h|swift|css|html|json|ya?ml|sh))\b/;
/** What a person asks to have done in their apps, on the web or with their files. */
const ON_COMPUTER = /\b(e-?mails?|inbox|calendar|meetings?|appointments?|reminders?|signature|spreadsheets?|sheet|(?:libre)?office|calc|writer|impress|excel|word|powerpoint|outlook|gimp|photos?|pictures?|pdfs?|folders?|downloads|desktop|notepad|textedit|notes|browser|chrome|firefox|safari|spotify|youtube|whatsapp|slack|teams|wi-?fi|bluetooth|volume|wallpaper|dark mode|flights?|hotels?|rentals?|tickets?|shopping|groceries|grocery|recipes?|wishlist|invoices?|receipts?|expenses|newsletter|posts?|form|website)\b|\b(?:open|launch|close|quit|switch to|go to|click|scroll|play|pause|search for|look up|download|book|order|buy)\s+\S|\bhttps?:\/\/|\.(?:xlsx?|ods|docx?|odt|pptx?|odp|pdf|csv|png|jpe?g)\b/;

/**
 * Whether typed words are plainly something to do on this computer, for the quick model that a spoken request gets: most of
 * such a task's time is the model's. Anything that may be about code keeps the agent's own model.
 */
export function computerTask(text: string): boolean {
  const t = text.toLowerCase();
  const words = t.replace(/https?:\/\/\S+/g, ' https://x ').replace(/(?:~|[a-z]:)?(?:[\\/][\w.-]+){2,}/g, ' ');
  return ON_COMPUTER.test(words) && !CODE.test(words) && !needsBrain(words);
}
