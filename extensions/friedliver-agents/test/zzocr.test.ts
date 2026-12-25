import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import { it } from 'vitest';
import { SystemControl } from '../src/host/system';
const S = '/tmp/claude-0/s/765838129018/scratchpad/pb/';
const signal = new AbortController().signal;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const say = (o: object) => appendFileSync(`${S}ocr.txt`, `${JSON.stringify(o)}\n`);
it('reads pictures', async () => {
  const site = http.createServer((_q, r) => { r.setHeader('content-type', 'text/html'); r.end('<title>Yard</title><body style="margin:0"><p style="font:18px sans-serif">Secret word <input type=password value="hunter2secret" style="font:20px sans-serif;width:260px;-webkit-text-security:none"> <input type=text value="plainwords" style="font:20px sans-serif"></p><canvas id=c width=900 height=500></canvas><script>const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,900,500);x.fillStyle="#222";x.font="16px sans-serif";x.fillText("Blue crates: 17",60,80);x.fillText("Red crates: 23",60,120);x.fillStyle="#06c";x.fillRect(60,160,160,40);x.fillStyle="#fff";x.fillText("Show details",84,186);c.onclick=()=>{x.fillStyle="#222";x.fillText("Details: 40 crates in all",60,260)}</script>'); }).listen(0, '127.0.0.1');
  await new Promise((r) => site.once('listening', r));
  const sys = new SystemControl({ platform: 'linux', home: os.homedir(), shotsBase: os.tmpdir(), uiHelper: `${S}bin-b/friedliver-ui`, screenHelper: `${S}bin-b/friedliver-screen`, appControl: () => 'doit', links: () => 'external' });
  const go = async (label: string, call: object) => {
    const t = Date.now(); let said = '', risk = '';
    try { const q = await sys.prepare(call as never); risk = `${q.risk} once ${!!q.once}`; said = await (q.thenRead ? q.thenRead.run(signal) : q.run(signal)); } catch (e) { said = `ERROR ${String(e).slice(0, 300)}`; }
    say({ label, ms: Date.now() - t, risk, said: said.slice(0, 6000) }); return said;
  };
  try {
    for (const args of [[], ['shown']]) {
      const p = spawn('/usr/bin/python3.12', [`${S}drawn.py`, ...args], { stdio: 'ignore', env: { ...process.env, QT_LINUX_ACCESSIBILITY_ALWAYS_ON: '1' } });
      for (let i = 0; i < 60 && !(await sys.running(signal)).windows.some((w) => /drawn/.test(w.title)); i++) await sleep(200);
      await sleep(2500);
      const app = (await sys.running(signal)).windows.find((w) => /drawn/.test(w.title))!.app;
      await go(`qt ${args} plain read`, { tool: 'system_ui_read', app });
      await go(`qt ${args} ocr`, { tool: 'system_ui_read', app, ocr: true });
      p.kill('SIGKILL'); await sleep(400);
    }
    await go('page', { tool: 'system_open', url: `http://127.0.0.1:${(site.address() as AddressInfo).port}/` });
    const app = 'Google Chrome';
    const text = await go('page ocr', { tool: 'system_ui_read', app, ocr: true });
    const at = /"Show details" at \((\d+), (\d+)\)/.exec(text);
    if (at) for (const effect of ['reversible', 'read_only', 'unknown']) await go(`click ${effect}`, { tool: 'system_ui_point', app, action: 'click', x: Number(at[1]), y: Number(at[2]), effect });
    await go('page ocr after', { tool: 'system_ui_read', app, ocr: true });
  } finally { site.close(); await sys.dispose(); spawnSync('bash', ['-c', `for q in $(pgrep chrome); do grep -qz "HOME=${process.env.HOME}" /proc/$q/environ && kill -9 $q; done`]); }
}, 200_000);
