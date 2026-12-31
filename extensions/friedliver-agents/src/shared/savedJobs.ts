// Teach once, repeat without a model: "save that as morning setup" keeps the app steps the last request took, and
// "morning setup" does them again with no agent at all. A saved job is a list of the same system_* steps an agent's
// were, so each goes through the same approvals, risk checks and stops when it is repeated (AgentCore.repeatJob →
// bridgeCall). Controls are kept by what they are (role and name), not by an id: ids are places in one window, and are
// looked up afresh. A step whose control is not there, or that fails, stops the job, and the agent takes over from it.
// What cannot be repeated blindly is not saved: clicks at a point in a picture, and jobs with work outside apps.
import type { SystemCall } from '../bridge/protocol';
import { PLAN_MAX, type PlanCheck, type PlanStep } from './system';

/** A control by what it is. `id` is where it was: tried first, and what tells two of the same name apart. */
export interface JobControl {
  id: string;
  role: string;
  name: string;
  /** It was the window's only place to write a text in: found again as that, though it has no name and its id moved (another tab). */
  only?: true;
  /** It was the only one of its role and name: where there are two now, its place does not say which was meant. */
  one?: true;
}
export type JobStep =
  | { do: 'call'; call: SystemCall }
  | { do: 'press' | 'select' | 'focus'; app: string; at: JobControl; expect?: PlanCheck; effect?: 'irreversible' }
  | { do: 'set_value'; app: string; at: JobControl; value: string; expect?: PlanCheck; effect?: 'irreversible' }
  | { do: 'keys'; app: string; keys: string; expect?: PlanCheck; effect?: 'irreversible' }
  | { do: 'type'; app: string; text: string; expect?: PlanCheck; effect?: 'irreversible' }
  | { do: 'wait'; app: string; ms: number; expect?: PlanCheck };

/** After this step nothing in the window was seen to change when it was taught (Clear on a clear calculator): it need not now. */
export interface Quiet {
  quiet?: true;
}

export interface SavedJob {
  name: string;
  steps: (JobStep & Quiet)[];
  /** What its app showed of the words the job writes when it was saved: they are there again after a repeat, or it did not work. */
  shows?: { app: string; texts: string[] };
  /** What was asked, for the agent when a repeat stops part way. */
  asked: string;
  savedAt: number;
  runs?: number;
  lastMs?: number;
}

/** The steps of the request running now (or the last one), and why they cannot be repeated, when they cannot. */
export interface JobRecord {
  asked: string;
  steps: (JobStep & Quiet)[];
  cannot?: string;
}

export const JOBS_MAX = 100;
export const JOB_STEPS_MAX = 120;

/** With nothing in its quotes, one within another too: “Replace “a.odt”?” becomes “”. */
function unquoted(said: string): string {
  let now = said;
  for (let was = ''; was !== now; ) now = (was = now).replace(/“[^“”]*”/g, '\u0001');
  return now.replaceAll('\u0001', '“”');
}
/**
 * What a step's answer says of the step itself. `did`: it was done, and nothing speaks against it. `not`: it never began, so
 * leaving it out leaves nothing out. `unsure`: it was sent and may have worked, all of it or a part. A job with an unsure step
 * is not saved, and a repeat with one is not done: a saved note once lost its last line that way and was called done
 * (the audit of 2026-12-25). What is not known to have never begun is unsure.
 */
export function wentHow(said: string): 'did' | 'not' | 'unsure' {
  // What a control or a file is called is not FriedLiver's word on how it went.
  const own = unquoted(said.split(/\n\s*\n/)[0]);
  if (/\bmay have been done\b|\bcut off part way\b/i.test(own)) return 'unsure';
  if (NEVER_BEGAN.test(own)) return 'not';
  return UNSURE.test(own) ? 'unsure' : 'did';
}
/** Said by a refusal, or by a check that comes before the helper is asked to act. */
const NEVER_BEGAN =
  /needs its own approval|it changed since it was approved|was not on the card|would now replace text already|\bnot there any more\b|\bNothing was (?:done|run|typed|opened|clicked)\b|\bso nothing was (?:typed|done)\b|\bso no keys were sent\b|\bthat control does not take this action\b|\bit was not done\b|\bwas not approved\b|^(?:Error: )?(?:The user did not allow|Nobody answered|There is no (?:window|file|Shortcut)|MCP error|FriedLiver does not (?:read|type|fill|open))|\bis disabled in\b|\bhas no window on screen\b/i;
const UNSURE =
  /(?:^|[.:]\s+)Not (?:done|confirmed)\b|^Stopped at step|\bnothing FriedLiver saw shows\b|\bmay not have done anything\b|\bdid not answer in time\b|\bnot all were seen to arrive\b|\bsome keys did not arrive\b|\bread back\b.*\b(?:not what was|holds nothing)\b|\bnot read back\b|\bcould not read .{0,80} afterwards\b|\bNobody had read\b|\bmay (?:have been done|not have worked|have worked)\b|\bis still starting\b|\bFriedLiver could not find “/i;

/** Which of a plan's `count` steps nothing was seen to change after (0 for the first), from its answer. */
export function quietSteps(said: string, count: number): number[] {
  const own = said.split(/\n\s*\n/)[0];
  if (/\bThe window reads the same as before them\b/.test(own)) return Array.from({ length: count }, (_, i) => i);
  const m = /\bsteps? (\d+(?:, \d+)*) changed nothing FriedLiver could see\b/i.exec(own);
  return m ? m[1].split(', ').map((n) => Number(n) - 1).filter((n) => n < count) : [];
}

/** Of the words a job writes, those its app shows: long enough to mean something, spacing and case aside. */
export function wordsShown(steps: readonly JobStep[], app: string, window: readonly { name?: string; value?: string }[]): string[] {
  const norm = (x: string) => x.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const all = window.map((n) => norm(`${n.value ?? ''}\n${n.name ?? ''}`));
  const lines = steps.flatMap((s) => ('app' in s && s.app === app ? (s.do === 'type' ? s.text : s.do === 'set_value' ? s.value : '').split(/\r?\n/) : []));
  return [...new Set(lines.map((l) => l.trim()).filter((l) => norm(l).length >= 3 && all.some((v) => v.includes(norm(l)))))];
}

/** Looking changes nothing: left out of a job. */
const LOOKS = new Set(['system_apps', 'system_clipboard_read', 'system_screen', 'system_screenshot_window', 'system_ui_read', 'system_ui_say', 'system_ui_annotate']);

/** An expectation that still means something in another window: never one by id. */
const lasting = (e: PlanCheck | undefined): { expect?: PlanCheck } => (e && e.id === undefined ? { expect: e } : {});

/**
 * Of what the agent said a step does, only that it cannot be taken back is kept: that adds caution whenever it is done
 * again. That it was harmless was said of a window as it was then, and is not repeated.
 */
const final = (s: { effect?: string }): { effect?: 'irreversible' } => (s.effect === 'irreversible' ? { effect: 'irreversible' } : {});

/** A whole call without that word, as it is kept and as it is done again: a job's file may hold anything. A plan's steps too. */
export function unsaidCall(call: SystemCall): SystemCall {
  const bare = <T extends object>(x: T): object => ({ ...Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'effect')), ...final(x as { effect?: string }) });
  return { ...bare(call), ...('steps' in call && call.steps ? { steps: call.steps.map(bare) } : {}) } as SystemCall;
}

/**
 * The steps to keep for a call that was done, or why it cannot be repeated. `control` says what an id was when the call
 * used it, undefined when that is not known for sure.
 */
export function jobSteps(call: SystemCall, control: (app: string, id: string) => JobControl | undefined): JobStep[] | string {
  if (LOOKS.has(call.tool)) return [];
  const AT_A_PLACE = 'it clicked at places in a picture, which may be somewhere else next time';
  const unknown = 'one of its buttons could not be told apart from others';
  switch (call.tool) {
    case 'system_ui_act': {
      const at = control(call.app, call.id);
      if (!at) return unknown;
      return [call.action === 'set_value' ? { do: 'set_value', app: call.app, at, value: call.value, ...final(call) } : { do: call.action, app: call.app, at, ...final(call) }];
    }
    case 'system_ui_keys':
      return [{ do: 'keys', app: call.app, keys: call.keys, ...final(call) }];
    case 'system_ui_type':
      return [{ do: 'type', app: call.app, text: call.text, ...final(call) }];
    case 'system_ui_plan': {
      const out: JobStep[] = [];
      for (const s of call.steps) {
        if (s.do === 'keys') out.push({ do: 'keys', app: call.app, keys: s.keys, ...lasting(s.expect), ...final(s) });
        else if (s.do === 'type') out.push({ do: 'type', app: call.app, text: s.text, ...lasting(s.expect), ...final(s) });
        else if (s.do === 'wait') out.push({ do: 'wait', app: call.app, ms: s.ms, ...lasting(s.expect) });
        // One that was done has become its parts by now (system.ts).
        // A point on the screen is where it was that time only.
        else if (s.do === 'click' || s.do === 'double_click' || s.do === 'drag') return AT_A_PLACE;
        else if (s.do === 'save_as') return 'it began to save a file and did not finish';
        else {
          const at = control(call.app, s.id);
          if (!at) return unknown;
          out.push(s.do === 'set_value' ? { do: 'set_value', app: call.app, at, value: s.value, ...lasting(s.expect), ...final(s) } : { do: s.do, app: call.app, at, ...lasting(s.expect), ...final(s) });
        }
      }
      return out;
    }
    case 'system_ui_point':
      return AT_A_PLACE;
    case 'system_focus':
      return 'window' in call ? 'it used one window that will not be the same next time' : [{ do: 'call', call: unsaidCall(call) }];
    default:
      return [{ do: 'call', call: unsaidCall(call) }];
  }
}

/** The app a job works in first, opened before its first step unless the job opens something itself. */
export function withOpen(steps: readonly JobStep[]): JobStep[] {
  const first = steps[0];
  return first && first.do !== 'call' ? [{ do: 'call', call: { tool: 'system_open', app: first.app } }, ...steps] : [...steps];
}

/**
 * Whether a job may be done again in the window its app has open: it only presses, chooses and moves the focus. One that
 * types, fills or presses keys gets a window of its own, as when it was taught: in an open one it could write over what
 * the person has there.
 */
export function reusesWindow(steps: readonly JobStep[]): boolean {
  const [open, ...rest] = steps;
  const app = open?.do === 'call' && open.call.tool === 'system_open' && 'app' in open.call ? open.call.app : undefined;
  return app !== undefined && rest.length > 0 && rest.every((s) => (s.do === 'press' || s.do === 'select' || s.do === 'focus' || s.do === 'wait') && s.app === app);
}

/**
 * Where the control is now: the same place when it still is that control, else the only one of that role and name. Not the
 * same place where another of that name has come since: a new "Add" put in front of the old one stands there.
 */
export function findControl(at: JobControl, now: ReadonlyMap<string, { role: string; name: string; only?: true }>): string | undefined {
  const same = (n: { role: string; name: string } | undefined) => !!n && n.role === at.role && n.name === at.name;
  const twin = !!at.one && !!at.name && [...now.values()].filter(same).length > 1;
  if (same(now.get(at.id)) && !twin) return at.id;
  if (!at.name) return at.only ? [...now].find(([, n]) => n.only && n.role === at.role && !n.name)?.[0] : undefined;
  const hits = [...now].filter(([, n]) => same(n));
  return hits.length === 1 ? hits[0][0] : undefined;
}

/**
 * The next steps that can be done in one go in the window as it is now: all in one app, each control there. Empty when
 * the first one's control is not there (yet).
 */
export function nextTogether(steps: readonly JobStep[], from: number, now: ReadonlyMap<string, { role: string; name: string; only?: true }>): PlanStep[] {
  const out: PlanStep[] = [];
  const first = steps[from];
  if (!first || first.do === 'call') return out;
  for (let i = from; i < steps.length && out.length < PLAN_MAX; i++) {
    const s = steps[i];
    if (s.do === 'call' || s.app !== first.app) break;
    const expect = { ...(s.expect ? { expect: s.expect } : {}), ...('effect' in s ? final(s) : {}) };
    if (s.do === 'keys') out.push({ do: 'keys', keys: s.keys, ...expect });
    else if (s.do === 'type') out.push({ do: 'type', text: s.text, ...expect });
    else if (s.do === 'wait') out.push({ do: 'wait', ms: s.ms, ...expect });
    else {
      const id = findControl(s.at, now);
      if (!id) break;
      out.push(s.do === 'set_value' ? { do: 'set_value', id, value: s.value, ...expect } : { do: s.do, id, ...expect });
    }
  }
  return out;
}

/** One step in words, for the agent that takes over. */
export function stepWords(s: JobStep): string {
  const thing = 'at' in s ? `${s.at.role}${s.at.name ? ` “${s.at.name}”` : ''}` : '';
  switch (s.do) {
    case 'call':
      return `${s.call.tool} ${JSON.stringify({ ...s.call, tool: undefined })}`;
    case 'set_value':
      return `fill ${thing} with ${JSON.stringify(s.value)} in ${s.app}`;
    case 'keys':
      return `press ${s.keys} in ${s.app}`;
    case 'type':
      return `type ${JSON.stringify(s.text)} in ${s.app}`;
    case 'wait':
      return `wait ${s.ms / 1000} s`;
    default:
      return `${s.do} ${thing} in ${s.app}`;
  }
}

const opens = (s: JobStep | undefined): boolean => s?.do === 'call' && s.call.tool === 'system_open';
/** What the agent is asked when a repeat stopped part way: what was asked, what is done, what is left, and why. */
export function takeOver(job: SavedJob, done: number, why: string): string {
  return [
    `Finish my saved job “${job.name}” (when I first asked: “${job.asked}”).`,
    done ? `Its first ${done} of ${job.steps.length} steps are done already, do not do them again.` : 'None of its steps is done yet.',
    `It stopped because: ${why.slice(0, 600)}`,
    ...(done && opens(job.steps[0]) ? ['This time the job opened its app or page anew. Words from an earlier time may still stand in another window or tab: they are not from this run, and no step below is done because of them.'] : []),
    `Look at the window as it is now, then do what is left:\n${job.steps.slice(done).map((s, i) => `${done + i + 1}. ${stepWords(s)}`).join('\n')}`,
  ].join('\n');
}

// ---- What is said ----

export type JobCommand = { kind: 'save'; name: string } | { kind: 'run'; name: string } | { kind: 'forget'; name: string } | { kind: 'list' };

/** A job's name as compared: words only, any case, without "my" or "the" in front. */
export const jobKey = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:my|the) )+/, '');

/**
 * "Save that as morning setup", "remember this as my report", "forget morning setup", "what jobs do you know", and a
 * saved job's own name, alone or after "do", "run" or "start". Anything else, and a name nothing is saved under, is null.
 */
export function matchJob(text: string, saved: readonly string[]): JobCommand | null {
  const said = jobKey(text).replace(/^(?:(?:ok|okay|please|now|can you|could you) )+/, '').replace(/(?: (?:please|now|again|for me))+$/, '');
  if (!said) return null;
  const save = /^(?:save|remember|keep) (?:that|this|it|what you (?:just )?did|how (?:you did|to do) (?:that|this|it)) as (?:a job (?:called|named) )?(.+)$/.exec(said);
  if (save) {
    const name = jobKey(save[1]);
    return name && name.split(' ').length <= 6 && name.length <= 60 ? { kind: 'save', name } : null;
  }
  if (/^(?:what|which) (?:saved )?jobs (?:do you (?:know|have|remember)|are saved|did i save)$|^(?:list|show|tell me) (?:my |the )?saved jobs$/.test(said)) return { kind: 'list' };
  const has = (name: string) => saved.find((s) => jobKey(s) === jobKey(name));
  const forget = /^(?:forget|delete|remove) (?:the )?(?:saved )?(?:job )?(.+?)(?: job)?$/.exec(said);
  const gone = forget && has(forget[1]);
  if (gone) return { kind: 'forget', name: gone };
  const run = has(said) ?? has(said.replace(/^(?:do|run|start|repeat) (?:my |the )?(?:saved )?(?:job )?/, ''));
  return run ? { kind: 'run', name: run } : null;
}
