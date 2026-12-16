// Send Feedback (the tray's "Send Feedback…"): a GitHub issue for FriedLiver's repository, prefilled with the
// Companion's version, the system and the last things it did, by name only ("voice: listening", "notes: stopped").
// Never what was said or typed, never a picture or audio. Nothing is sent by the Companion: the person reads the text
// first, then GitHub's own form opens with it, and they submit it there (or not). No Electron here: test/run.js tests it.

const { URLSearchParams } = require('url');

const REPO = 'MrArun005/FriedLiver-Code';
const URL_MAX = 7000;
const KEEP = 15;

/** One line, short, no control or direction characters, no backticks (the report is Markdown). */
function plain(s, max) {
  // eslint-disable-next-line no-control-regex
  const t = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069`]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** The Companion's own actions, by fixed name ("voice: listening"): never words that were said or typed. */
const ACTION = /^[a-z]{1,16}: [a-z][a-z ⇄-]{0,30}$/;

/** The last actions, newest last, at most KEEP; anything that is not a fixed name is left out. */
class Recent {
  constructor() { this.items = []; }
  add(name, ok = true, at = Date.now()) {
    if (!ACTION.test(name)) return;
    this.items.push({ at, name, ok: !!ok });
    if (this.items.length > KEEP) this.items.shift();
  }
}

/** The issue's title and body, for the person to read before anything opens. */
function report({ product, version, os, arch, actions }) {
  const recent = [...(actions || [])].filter((a) => ACTION.test(a.name)).sort((a, b) => b.at - a.at).slice(0, KEEP);
  const lines = recent.map((a) => `- ${new Date(a.at).toISOString().slice(11, 19)} ${a.name}${a.ok ? '' : ' (failed)'}`);
  const body = [
    '**What happened, and what you expected:**',
    '',
    '<!-- Write here. -->',
    '',
    '---',
    `- ${plain(product, 40)}: ${plain(version, 40)}`,
    `- System: ${plain(os, 80)} (${plain(arch, 20)})`,
    '',
    "**Last actions** (newest first; names only, never what was said or typed, pictures or audio):",
    '',
    ...(lines.length ? lines : ['- none']),
  ].join('\n');
  return { title: `Feedback: ${plain(product, 40)} ${plain(version, 40)}`, body };
}

/** GitHub's new-issue form with the title and body filled in; older actions are dropped while it is too long. */
function issueUrl(info) {
  let actions = [...(info.actions || [])].sort((a, b) => b.at - a.at).slice(0, KEEP);
  for (;;) {
    const { title, body } = report({ ...info, actions });
    const url = `https://github.com/${REPO}/issues/new?${new URLSearchParams({ title, body }).toString()}`;
    if (url.length <= URL_MAX || !actions.length) return { url, title, body };
    actions = actions.slice(0, -1);
  }
}

module.exports = { REPO, URL_MAX, Recent, report, issueUrl };
