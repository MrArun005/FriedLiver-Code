// Asks a built engine one thing and prints what it says, with times: ask.mjs <engine folder> "<request>" [her folder]
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { clearTimeout, setTimeout } from 'node:timers';

const [engine, request, data] = process.argv.slice(2);
const began = Date.now();
const child = spawn(path.join(engine, 'node'), [path.join(engine, 'dist', 'maya.js'), '--root', engine, '--data', data ?? mkdtempSync(path.join(os.tmpdir(), 'maya-'))], { stdio: ['pipe', 'pipe', 'inherit'] });
const tell = (o) => child.stdin.write(`${JSON.stringify(o)}\n`);
const late = setTimeout(() => { console.error('Nothing after 40 s'); child.kill(); process.exit(1); }, 40_000);
readline.createInterface({ input: child.stdout }).on('line', (line) => {
  console.log(`${Date.now() - began} ms ${line.slice(0, 600)}`);
  const m = JSON.parse(line);
  if (m.type === 'ready') tell({ type: 'settings', set: { asks: 'money' } });
  if (m.type === 'settings') tell({ type: 'ask', text: request });
  const end = m.type === 'said' && ['done', 'error'].includes(m.message.type);
  if (end || m.type === 'failed') {
    clearTimeout(late);
    child.stdin.end();
    child.once('exit', () => process.exit(end && m.message.type === 'done' ? 0 : 1));
  }
});
