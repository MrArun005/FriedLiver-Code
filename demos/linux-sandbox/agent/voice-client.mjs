// A tiny Linux stand-in for the Companion's voice side (sandbox demo only). It finds the FriedLiver window that was
// in front last (~/.friedliver/companion/voice-*.json), says hello with its token, then streams an utterance the way
// the Companion does: partials word by word, then the final text. Everything is from arguments or env, nothing fixed.
//   node voice-client.mjs "write this week's ops status report"      or      echo "stop" | node voice-client.mjs -
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const dir = process.env.FL_COMPANION_DIR ?? path.join(os.homedir(), '.friedliver', 'companion');
const wordMs = Number(process.env.VOICE_WORD_MS ?? 180);
const waitMs = Number(process.env.VOICE_WAIT_MS ?? 4000);
const client = process.env.VOICE_CLIENT ?? 'companion-linux';

const text = (process.argv[2] === '-' ? fs.readFileSync(0, 'utf8') : process.argv.slice(2).join(' ')).trim();
if (!text) { console.error('usage: voice-client.mjs <words> | -'); process.exit(2); }

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const links = fs.readdirSync(dir).filter((f) => /^voice-\d+\.json$/.test(f))
  .map((f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } })
  .filter((l) => l && alive(l.pid))
  .sort((a, b) => b.focusedAt - a.focusedAt);
if (!links.length) { console.error('no FriedLiver window is listening for voice'); process.exit(1); }
const link = links[0];

const sock = net.createConnection(link.address);
const send = (m) => sock.write(JSON.stringify({ v: 1, ...m }) + '\n');
let buf = '';
sock.on('data', (d) => {
  buf += d;
  for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) console.log('FriedLiver:', buf.slice(0, i));
});
sock.on('error', (e) => { console.error('socket:', e.message); process.exit(1); });
sock.on('connect', async () => {
  send({ type: 'hello', token: link.token, client });
  const utterance = `u${Date.now().toString(36)}`;
  const words = text.split(/\s+/);
  let seq = 0;
  for (let n = 1; n <= words.length; n++) {
    send({ type: 'partial', utterance, seq: seq++, text: words.slice(0, n).join(' ') });
    await new Promise((r) => setTimeout(r, wordMs));
  }
  send({ type: 'final', utterance, seq: seq++, text });
  console.log(`sent to ${link.workspace} (window ${link.pid}): "${text}"`);
  setTimeout(() => { sock.end(); process.exit(0); }, waitMs);
});
