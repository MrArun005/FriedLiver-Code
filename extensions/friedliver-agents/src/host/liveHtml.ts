// The Live panel's page (liveView.ts), apart from vscode so the tests can check it.
import { randomBytes } from 'node:crypto';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The panel's page: everything inline under a nonce; the file's text goes in as JSON, never as markup. */
export function liveHtml(cspSource: string, play: { name: string; agent: string; text: string; src: string; pace: { perStep: number; stepMs: number } }): string {
  const nonce = randomBytes(16).toString('base64');
  const csp = [
    "default-src 'none'",
    `img-src ${cspSource} data: blob:`,
    "style-src 'unsafe-inline'",
    `script-src 'nonce-${nonce}'`,
    `frame-src ${cspSource}`,
  ].join('; ');
  // "</script>" in the file must not end this script: the JSON's "<" are escaped.
  const data = JSON.stringify(play).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>Live: ${esc(play.name)}</title>
<style>
  html, body { height: 100%; margin: 0; }
  body { display: grid; grid-template-rows: auto 1fr; font: 12px var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); }
  header { display: flex; gap: 8px; align-items: center; padding: 6px 10px; border-bottom: 1px solid var(--vscode-panel-border); }
  header b { font-weight: 600; }
  header .state { margin-left: auto; opacity: .75; }
  header .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--vscode-charts-red, #e5484d); }
  body.done header .dot { background: var(--vscode-charts-green, #30a46c); }
  main { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); min-height: 0; }
  pre { margin: 0; padding: 10px; overflow: auto; font: 12px/1.45 var(--vscode-editor-font-family); white-space: pre-wrap; word-break: break-word; border-right: 1px solid var(--vscode-panel-border); }
  pre .caret { display: inline-block; width: 7px; height: 1.1em; vertical-align: text-bottom; background: var(--vscode-editorCursor-foreground, currentColor); }
  body.done pre .caret { display: none; }
  iframe { width: 100%; height: 100%; border: 0; background: #fff; }
</style>
</head>
<body>
<header><span class="dot" aria-hidden="true"></span><b>${esc(play.agent)}</b> is writing <b>${esc(play.name)}</b><span class="state" role="status">Writing…</span></header>
<main><pre aria-label="The file as it is written"><span id="code"></span><span class="caret"></span></pre><iframe id="view" title="What it looks like" sandbox=""></iframe></main>
<script nonce="${nonce}">
(() => {
  const play = ${data};
  const code = document.getElementById('code');
  const pre = code.parentElement;
  const state = document.querySelector('.state');
  let view = document.getElementById('view');
  const lines = play.text ? play.text.split('\\n') : [];
  let shown = 0, drawnAt = 0;
  const draw = () => { view.srcdoc = lines.slice(0, shown).join('\\n'); drawnAt = Date.now(); };
  const finish = () => {
    // The real file, scripts and all, in a sandbox of its own.
    const real = document.createElement('iframe');
    real.title = 'What it looks like';
    real.setAttribute('sandbox', 'allow-scripts');
    real.src = play.src;
    view.replaceWith(real);
    view = real;
    document.body.classList.add('done');
    state.textContent = 'Done';
  };
  const step = () => {
    const next = lines.slice(shown, shown + play.pace.perStep);
    code.append(document.createTextNode((shown ? '\\n' : '') + next.join('\\n')));
    shown += next.length;
    pre.scrollTop = pre.scrollHeight;
    if (Date.now() - drawnAt > 150 || shown >= lines.length) draw();
    if (shown < lines.length) setTimeout(step, play.pace.stepMs);
    else setTimeout(finish, 400);
  };
  if (lines.length) step(); else finish();
})();
</script>
</body>
</html>`;
}
