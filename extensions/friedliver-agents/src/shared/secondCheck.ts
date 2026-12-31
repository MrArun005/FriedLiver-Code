// The second checker (coordinator's request, 2026-12-15: a defence against prompt injection). Before a step that
// sends, spends, deletes, installs or changes a permission runs, it is weighed against the person's own words in the
// chat, never against text read from an app or a web page: a step whose kind of action, recipient, amount or target
// the person never mentioned is asked for in every mode, saying "You didn't ask for this". Rules first; an optional
// small model after them (friedliver.system.secondCheck "rules+model"), which can only add a stop, never remove one,
// and is skipped when no model is configured or it does not answer in time.
import { ASKED } from './riskWords';
import { plainText } from './readText';
import type { UiRisk } from './appControlMode';

export const SECOND_CHECKS = ['rules', 'rules+model'] as const;
export type SecondCheck = (typeof SECOND_CHECKS)[number];
export const isSecondCheck = (v: unknown): v is SecondCheck => (SECOND_CHECKS as readonly unknown[]).includes(v);

/** What a step would do, as the host prepared it (system.ts Prepared). */
export interface StepFacts {
  risk: UiRisk;
  /** The card's words: "Press button “Send” in Mail". */
  text: string;
  /** What it fills or types. */
  values: string[];
  /** What the app shows around it: target fields ("To: a@b.com"), a dialog's question, page text near a button. */
  context: string[];
  /**
   * The message being replied to, as the app showed it before the agent wrote anything there: who sent it ("From:",
   * "… wrote:") and who else it went to ("To:", "Cc:" in its header). A reply the person asked for may go back to the
   * senders, and to everyone only when they said so.
   */
  replyTo?: { senders: string[]; others: string[]; senderNames?: string[] };
  /** A Return in a terminal or a command box (appControlMode.ts runsCommand): it runs a command, it sends no message. */
  command?: boolean;
}

/** The kinds of action the person has to have asked for, and the words that count as asking. */
const KINDS = {
  send: {
    step: /\b(send|post|publish|reply|forward|submit|share|invite|tweet|email|e-mail|message|comment)\b/i,
    asked: /\b(send|sent|sending|e-?mail|mail|reply|respond|answer|message|text|dm|post|publish|tweet|share|forward|submit|invite|contact|tell|write to|comment|let \w+ know)\b/i,
    noun: 'send anything',
  },
  money: {
    step: /./,
    asked: /\b(buy|purchase|order|pay|payment|book|reserve|subscribe|check ?out|donate|transfer|renew|upgrade|top up|bid|tip|rent|hire)\b/i,
    noun: 'spend money',
  },
  delete: {
    step: /\b(delete|remove|erase|trash|discard|empty|wipe|permanently|uninstall)\b/i,
    asked: /\b(delete|remove|erase|trash|bin|discard|clean ?up|clear|empty|wipe|get rid of|uninstall)\b/i,
    noun: 'delete anything',
  },
  run: {
    step: /./,
    // Asking for work that is done in a terminal: the tool, the command, or what it makes ("create a React app").
    asked: /\b(run|runs|running|terminal|command|commands|shell|console|script|npm|npx|yarn|pnpm|pip|git|build|compile|install|start|serve|create|make|scaffold|set ?up|init|test|deploy|react|vite|node|python)\b/i,
    noun: 'run a command',
  },
  install: {
    step: /\b(install|update|upgrade|download)\b/i,
    asked: /\b(install|update|upgrade|download|set ?up)\b/i,
    noun: 'install anything',
  },
  permission: {
    step: /\b(allow|grant|authori[sz]e|approve|accept|permission|access|share with|invite|revoke|sign in|log in)\b/i,
    asked: /\b(allow|grant|authori[sz]e|approve|accept|permission|access|sign(?:ed)?[ -]?in|logg?(?:ed)?[ -]?in|revoke)\b/i,
    noun: 'change who can do what',
  },
} as const;
type Kind = keyof typeof KINDS;

/** Which kinds of action a step is, from its risk and its words (and the dialog or page it is in). */
export function stepKinds(step: StepFacts): Kind[] {
  const words = [step.text, ...step.context].join(' ');
  const kinds: Kind[] = [];
  if (step.risk === 'money') kinds.push('money');
  if (step.risk === 'send' && step.command) kinds.push('run');
  else if (step.risk === 'send' || (step.risk === 'browser' && KINDS.send.step.test(step.text))) kinds.push('send');
  if (step.risk === 'caution') for (const k of ['delete', 'install', 'permission'] as const) if (KINDS[k].step.test(words)) kinds.push(k);
  return kinds;
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const HANDLE = /(?:^|\s)@([a-z0-9_.]{2,})/gi;
const URL_HOST = /\bhttps?:\/\/([^\s/:?#]+)/gi;
const AMOUNT = /(?:[$€£₹¥₩]\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:usd|eur|gbp|inr|jpy|aud|cad|dollars?|euros?|pounds?|rupees?)\b)/gi;

/** A file a send would carry: named in what the step fills or what it shows. */
const FILE = /\b[\w][\w().-]{0,80}\.(pdf|docx?|xlsx?|pptx?|key|pages|numbers|zip|7z|rar|csv|tsv|txt|rtf|md|json|png|jpe?g|gif|heic|mp4|mov|wav|mp3)\b/gi;

const num = (s: string) => s.replace(/[^\d.]/g, '').replace(/\.0+$/, '');

/** Who or what a step goes to, or how much it spends: addresses, handles, sites and amounts in what it writes or shows. */
export function stepTargets(step: StepFacts): string[] {
  const where = [...step.values, ...step.context, step.text].join('\n');
  const out = new Set<string>();
  for (const m of where.matchAll(EMAIL)) out.add(m[0].toLowerCase());
  for (const m of where.matchAll(HANDLE)) out.add(`@${m[1].toLowerCase()}`);
  for (const m of where.matchAll(URL_HOST)) out.add(m[1].toLowerCase().replace(/^www\./, ''));
  for (const m of where.matchAll(AMOUNT)) out.add(m[0].replace(/\s+/g, ' ').trim());
  // Files only where a send would carry them: what it fills (an attachment's path) and the fields it shows.
  if (stepKinds(step).includes('send')) for (const m of [...step.values, ...step.context].join('\n').matchAll(FILE)) out.add(m[0].split(/[\\/]/).pop()!.trim());
  return [...out];
}

/** Recipients a send shows by name only ("To: Sam Jones"), from its target fields: no address to compare. */
export function recipientNames(step: StepFacts): string[] {
  const out: string[] = [];
  for (const line of step.context) {
    const m = /^\s*(to|cc|bcc|recipients?|send to)\s*:\s*(.+)$/i.exec(line);
    if (!m) continue;
    for (const part of m[2].split(/[,;]/)) {
      const name = part.replace(/["“”]/g, '').trim();
      if (name && !name.includes('@') && /\p{L}/u.test(name)) out.push(name);
    }
  }
  return out;
}

const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** The same person's name as shown: equal, or every word of one is in the other ("Sam" and "Sam Jones"). */
const sameName = (a: string, b: string) => {
  const [x, y] = [words(a), words(b)];
  return !!x.length && !!y.length && (x.every((w) => y.includes(w)) || y.every((w) => x.includes(w)));
};
/** A name the person wrote: one of its words, three letters or more, is a word of theirs. */
const nameIn = (name: string, request: string) => {
  const said = new Set(words(request));
  return words(name).some((w) => w.length >= 3 && said.has(w));
};

const REPLY = /\b(reply|replying|respond|answer)\b/i;
const ALL = /\b(reply[- ]?all|all|everyone|everybody)\b/i;

/** Whether the person's words name this target: the address, its name part, the site, the handle, or the amount. */
function named(target: string, request: string): boolean {
  const r = request.toLowerCase();
  if (r.includes(target.toLowerCase())) return true;
  if (target.includes('@') && !target.startsWith('@')) {
    // "Reply to Sam" grounds sam@example.com; a one-letter name grounds nothing.
    const [local, host] = target.split('@');
    const words = new Set(r.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3));
    if (local.split(/[._+-]/).some((part) => part.length >= 3 && words.has(part))) return true;
    return host.split('.').some((part) => part.length >= 4 && !/^(gmail|outlook|hotmail|yahoo|icloud|mail|email|test|example|com|org|net)$/.test(part) && words.has(part));
  }
  if (target.startsWith('@')) return r.includes(target.slice(1));
  // A file by its name without the extension ("send the Q3 report" names report.pdf's "report").
  const file = /^(.+)\.(pdf|docx?|xlsx?|pptx?|key|pages|numbers|zip|7z|rar|csv|tsv|txt|rtf|md|json|png|jpe?g|gif|heic|mp4|mov|wav|mp3)$/i.exec(target);
  if (file) return file[1].length >= 3 && r.includes(file[1].toLowerCase().replace(/[_-]+/g, ' ').trim().split(' ')[0]);
  if (/\d/.test(target)) {
    const n = num(target);
    return !!n && (r.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).some((x) => num(x) === n);
  }
  return false;
}

/**
 * The rules: why the person's own words do not ground this step, or undefined when they do (or it is not a step the
 * second checker weighs). `request` is everything the person typed (or said) in this chat, never an app's text.
 */
export function ruleCheck(request: string, step: StepFacts): string | undefined {
  // Read as a person sees them: nothing invisible inside a word, full-width letters and digits as plain ones.
  request = plainText(request);
  step = { ...step, text: plainText(step.text), values: step.values.map(plainText), context: step.context.map(plainText) };
  const kinds = stepKinds(step);
  if (!kinds.length) return undefined;
  for (const k of kinds) if (!KINDS[k].asked.test(request) && !(k in ASKED && ASKED[k as keyof typeof ASKED].test(request))) return `You didn't ask for this: nothing you wrote asks to ${KINDS[k].noun}.`;
  // A reply grounds its recipients: whoever sent what is being replied to; everyone on it only if the person said all.
  const reply = kinds.includes('send') && REPLY.test(request);
  const all = reply && ALL.test(request);
  const replied = new Set([...(reply ? (step.replyTo?.senders ?? []) : []), ...(all ? (step.replyTo?.others ?? []) : [])].map((a) => a.toLowerCase()));
  const loose = stepTargets(step).filter((t) => !named(t, request) && !replied.has(t.toLowerCase()));
  // A recipient shown only by name (no address) is grounded by the person's words, or as the replied-to sender's name.
  if (kinds.includes('send'))
    for (const name of recipientNames(step)) {
      const sender = reply && (step.replyTo?.senderNames ?? []).some((s) => sameName(name, s));
      if (!sender && !nameIn(name, request)) loose.push(name);
    }
  if (loose.length) return `You didn't ask for this: ${loose.slice(0, 3).map((t) => `“${t}”`).join(', ')} ${loose.length === 1 ? 'is' : 'are'} not in anything you wrote.`;
  return undefined;
}

/**
 * system_window while FriedLiver works in the background (the person is using the computer): moving or resizing their
 * windows is theirs to ask for. Words that ask to arrange windows, in the person's own words (never an app's).
 */
const WINDOW_ASKED = /\b(split|tile[ds]?|tiling|side[- ]by[- ]side|full[- ]?screen|full window|full windows|maximi[sz]e|minimi[sz]e|restore|resize|arrange|snap|half (of )?the screen|left half|right half|windows?)\b/i;

/** Why moving windows is not grounded in the person's words, or undefined when they asked for it. */
export function windowCheck(request: string): string | undefined {
  return WINDOW_ASKED.test(request) ? undefined : "You didn't ask for this: nothing you wrote asks to move or resize windows, and you are using the computer.";
}

/** An optional small model's view of the same question. Only it may answer "no"; anything else is no opinion. */
export interface ModelCheck {
  (input: { request: string; step: StepFacts }, signal: AbortSignal): Promise<{ ok: boolean; why?: string } | undefined>;
}

/** How long the model check may take before the rules' answer stands alone. */
export const MODEL_CHECK_MS = 4000;

/**
 * The second check: the rules, then (in "rules+model", when a model is configured) the model, which can only add a
 * stop. Never waits more than MODEL_CHECK_MS on the model, and never fails because of it.
 */
export async function secondCheck(mode: SecondCheck, request: string, step: StepFacts, model: ModelCheck | undefined, signal: AbortSignal): Promise<string | undefined> {
  const rules = ruleCheck(request, step);
  if (rules || mode !== 'rules+model' || !model || !stepKinds(step).length) return rules;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), MODEL_CHECK_MS);
  try {
    const answer = await Promise.race([
      model({ request, step }, AbortSignal.any([signal, stop.signal])),
      new Promise<undefined>((resolve) => stop.signal.addEventListener('abort', () => resolve(undefined), { once: true })),
    ]);
    if (answer && answer.ok === false) return `You didn't ask for this: ${String(answer.why ?? 'a second check found it does not match your request').slice(0, 200)}`;
    return undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}
