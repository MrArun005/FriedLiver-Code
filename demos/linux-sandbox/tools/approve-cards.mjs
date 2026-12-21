// Sandbox demo only (Arun: "You approve anything for demo it's a safe product"). When the companion's island says
// FriedLiver needs the person, brings FriedLiver forward, presses Enter (the card's "Allow once"), and minimizes it again.
import { execFileSync } from 'node:child_process';
const port = process.env.CDP_PORT || 9333;
const show = Number(process.env.SHOW_MS || 1400);
const idleMs = Number(process.env.IDLE_MS || 240000);
// A card that allows itself after a short countdown (FriedLiver's "Do it" mode) is left alone: only one still up after
// HOLD_MS is pressed, which is the kind asked every time (a terminal).
const holdMs = Number(process.env.HOLD_MS || 4500);
const flWin = () => execFileSync('bash', ['-c', "wmctrl -lx | awk 'tolower($3) ~ /friedliver\\.friedliver/ {print $1; exit}'"]).toString().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function islandText() {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const t = list.find((x) => x.url.includes('island'));
  if (!t) return '';
  return new Promise((resolve) => {
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.body.innerText', returnByValue: true } }));
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { resolve(d.result?.result?.value || ''); ws.close(); } };
    ws.onerror = () => resolve('');
  });
}
let last = Date.now(), n = 0, since = 0;
while (Date.now() - last < idleMs) {
  const text = await islandText().catch(() => '');
  if (!/needs you/i.test(text)) since = 0;
  else if (!since) since = Date.now();
  if (since && Date.now() - since >= holdMs) {
    since = 0;
    const w = flWin();
    execFileSync('wmctrl', ['-i', '-a', w]);
    await sleep(show);
    execFileSync('xdotool', ['key', '--window', String(parseInt(w, 16)), 'Return']);
    n += 1; console.log(`approved ${n} ${new Date().toLocaleTimeString()}: ${text.slice(0, 80)}`);
    // FriedLiver can bring itself forward again just after the press, so it is hidden twice.
    for (const gap of [700, 900]) { await sleep(gap); execFileSync('xdotool', ['windowminimize', String(parseInt(w, 16))]); }
    last = Date.now();
    await sleep(1500);
  }
  if (/working/i.test(text)) last = Date.now();
  await sleep(500);
}
console.log(`stopped after ${n} approvals`);
