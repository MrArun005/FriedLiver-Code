// Send Feedback (docs/SYSTEM-CONTROL.md, "Send feedback"; Skydive parity): a GitHub issue for this repository, prefilled
// with FriedLiver's version, the system, and the last app-control actions by name and target only — never text an
// agent filled or typed, never a screenshot, never audio. Nothing is sent by FriedLiver: the person reads the text
// first, then GitHub's own form opens with it, and they submit it there (or not). Pure, so the command and the tests
// agree on what goes in.

export const FEEDBACK_REPO = 'MrArun005/FriedLiver-Code';
/** How many recent actions the report lists, newest first. */
export const FEEDBACK_ACTIONS = 15;
/** GitHub's new-issue link is kept well under the length browsers and GitHub take. */
export const FEEDBACK_URL_MAX = 7000;

/** One app-control attempt as the report names it: the tool, the kind of action, the target. Nothing else of the call. */
export interface FeedbackAction {
  at: number;
  tool: string;
  /** system_ui_act's action, system_ui_point's, system_window's (press, click, tile_left…): a fixed word, never typed text. */
  action?: string;
  /** "app:Mail", "url:https://example.com" (the site only), a file's name (not its folder). */
  target: string;
  ok: boolean;
}

export interface FeedbackInfo {
  product: string;
  version: string;
  /** The editor's own version (VS Code's), when there is one. */
  editor?: string;
  os: string;
  arch: string;
  actions: FeedbackAction[];
}

/** The fixed words an action may carry (the tools' enums): anything else is left out. */
const ACTION_WORD = /^[a-z_]{1,24}$/;
/** A tool's name: `system_ui_act`. */
const TOOL_WORD = /^[a-z_]{1,40}$/;

/** One line, short, no control or direction characters, no backticks (the report is Markdown). */
function plain(s: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const t = String(s).replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069`]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/**
 * A target as the report shows it: an app by name, a site by its origin (no path, query or user name), a file by
 * its name only (its folder can name the person), a Shortcut by name; anything else is left out.
 */
export function feedbackTarget(target: string): string {
  const [kind, ...rest] = target.split(':');
  const value = rest.join(':');
  if (kind === 'app') return `app ${plain(value, 60)}`;
  if (kind === 'url') {
    try {
      const u = new URL(value);
      return u.protocol === 'http:' || u.protocol === 'https:' ? `site ${u.host}` : '';
    } catch {
      return '';
    }
  }
  if (kind === 'file') return `file ${plain(value.split(/[\\/]/).pop() ?? '', 60)}`;
  if (kind === 'shortcut') return `Shortcut ${plain(value, 60)}`;
  return '';
}

/** An action-history entry as the report takes it: the tool, its action word, the target. The rest of the call is dropped. */
export function feedbackAction(e: { at: number; call: { tool: string; action?: unknown }; target: string; ok: boolean }): FeedbackAction {
  const action = typeof e.call.action === 'string' && ACTION_WORD.test(e.call.action) ? e.call.action : undefined;
  return { at: e.at, tool: TOOL_WORD.test(e.call.tool) ? e.call.tool : 'unknown', ...(action ? { action } : {}), target: e.target, ok: e.ok };
}

/** An action-history entry (actionHistory.ts keeps the app or site, never the call's text): its tool and target. */
export function fromHistory(e: { at: number; tool: string; app: string; ok: boolean }): FeedbackAction {
  const app = e.app ?? '';
  const target = /^https?:\/\//i.test(app) ? `url:${app}` : /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(app) ? `file:${app}` : app ? `app:${app}` : '';
  return { at: e.at, tool: TOOL_WORD.test(e.tool) ? e.tool : 'unknown', target, ok: !!e.ok };
}

/** The issue's title and body (Markdown) for the person to read before anything is opened. */
export function feedbackReport(info: FeedbackInfo): { title: string; body: string } {
  const recent = [...info.actions].sort((a, b) => b.at - a.at).slice(0, FEEDBACK_ACTIONS);
  const lines = recent.map((a) => {
    const target = feedbackTarget(a.target);
    return `- ${new Date(a.at).toISOString().slice(11, 19)} \`${a.tool}\`${a.action ? ` ${a.action}` : ''}${target ? ` · ${target}` : ''} · ${a.ok ? 'done' : 'not done'}`;
  });
  const body = [
    '**What happened, and what you expected:**',
    '',
    '<!-- Write here. -->',
    '',
    '---',
    `- ${plain(info.product, 40)}: ${plain(info.version, 40)}${info.editor ? ` (editor ${plain(info.editor, 40)})` : ''}`,
    `- System: ${plain(info.os, 80)} (${plain(info.arch, 20)})`,
    '',
    `**Last app-control actions** (newest first; names and targets only, never typed text, screenshots or audio):`,
    '',
    ...(lines.length ? lines : ['- none']),
  ].join('\n');
  return { title: `Feedback: ${plain(info.product, 40)} ${plain(info.version, 40)}`, body };
}

/** GitHub's new-issue form with the title and body filled in; actions are dropped from the end while it is too long. */
export function feedbackUrl(info: FeedbackInfo): { url: string; title: string; body: string } {
  let actions = [...info.actions].sort((a, b) => b.at - a.at).slice(0, FEEDBACK_ACTIONS);
  for (;;) {
    const { title, body } = feedbackReport({ ...info, actions });
    const url = `https://github.com/${FEEDBACK_REPO}/issues/new?${new URLSearchParams({ title, body }).toString()}`;
    if (url.length <= FEEDBACK_URL_MAX || !actions.length) return { url, title, body };
    actions = actions.slice(0, -1);
  }
}
