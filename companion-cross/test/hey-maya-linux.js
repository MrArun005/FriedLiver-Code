// "Hey Maya, open the text editor and type hello", said aloud to the real Companion on CI's Ubuntu runner, end to end:
// the app (electron ., under Xvfb) with the wake word turned on in its settings file, hearing PulseAudio's default
// source (the workflow makes it a null sink's monitor), whisper-cli as built for the app, and a stand-in FriedLiver on
// the voice link (a socket in ~/.friedliver/companion, answering as the editor's host does: test/voice-ack.js) that
// records every line that arrives. The spoken clip (Piper, made by the workflow) is played into the null sink once the
// app has had time to start, and again up to 3 more times until a request arrives. Passes when a `final` line carries
// the request ("open the text editor and type hello"). The screen is recorded the whole time (ffmpeg x11grab) to
// <out>/hey-maya-linux.mp4, the app's output to <out>/hey-maya-linux.log, what arrived to <out>/hey-maya-linux.json.
// CI only: it writes the Companion's settings file and the voice link's folder in this user's home.
//   node test/hey-maya-linux.js <clip.wav> <sink name> <out folder>
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const whisper = require('../src/whisper.js');

const [clip, sink, out] = process.argv.slice(2);
if (process.platform !== 'linux' || !process.env.CI || !process.env.DISPLAY) { console.log('hey-maya-linux: CI on Linux only, under a display'); process.exit(0); }
if (!clip || !sink || !out) { console.error('usage: node test/hey-maya-linux.js <clip.wav> <sink name> <out folder>'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The request as whisper may write it: "Open the text editor and type hello." (any case, a hyphen or a comma). */
const wanted = (text) => /text[\s-]?editor/i.test(text) && /\bhello\b/i.test(text);
// Electron's userData for this app when run from the checkout: ~/.config/<productName> (package.json).
const USER_DATA = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), require('../package.json').productName);
const LINK_DIR = path.join(os.homedir(), '.friedliver', 'companion');

/** The settings the run needs, over whatever an earlier check left: setup done, the wake word on (off by default on Linux), whisper on, no spoken replies. */
function settingsOn() {
  const file = path.join(USER_DATA, 'settings.json');
  let s = {};
  try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  Object.assign(s, { setupDone: true, wakeWord: true, wakeMuted: false, wakeSensitivity: 'normal', accurateSpeech: true, hearing: 'fast', speakReplies: false });
  fs.mkdirSync(USER_DATA, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(s, null, 2));
  return s;
}

/** A stand-in FriedLiver on the voice link: ready with acks, `got` for typed lines; every line is kept. */
async function editor() {
  fs.mkdirSync(LINK_DIR, { recursive: true });
  const address = path.join(LINK_DIR, `voice-${process.pid}.sock`);
  try { fs.unlinkSync(address); } catch { /* not there */ }
  const seen = [];
  const say = (s, o) => s.write(`${JSON.stringify({ v: 1, ...o })}\n`);
  const server = net.createServer((s) => {
    s.setEncoding('utf8');
    let buf = '';
    s.on('error', () => {});
    s.on('data', (d) => {
      buf += d;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        let m;
        try { m = JSON.parse(l); } catch { continue; }
        seen.push({ at: new Date().toISOString(), ...m, token: m.token ? '(set)' : undefined });
        console.log(`editor got: ${m.type}${m.text ? ` "${m.text}"` : ''}`);
        if (m.type === 'hello') say(s, { type: 'ready', workspace: 'ci', acks: true });
        if (m.type === 'typed' && m.id) say(s, { type: 'got', id: m.id });
      }
    });
  });
  await new Promise((r) => server.listen(address, r));
  const info = path.join(LINK_DIR, `voice-${process.pid}.json`);
  fs.writeFileSync(info, JSON.stringify({ version: 1, pid: process.pid, address, token: 'c'.repeat(32), focusedAt: Date.now() }));
  return { seen, close: () => { server.close(); for (const f of [info, address]) { try { fs.unlinkSync(f); } catch { /* gone */ } } } };
}

(async () => {
  // The speech model where the app looks for it (userData/whisper), as its first use would download it.
  await whisper.download(path.join(USER_DATA, 'whisper'));
  if (!(await whisper.modelReady(path.join(USER_DATA, 'whisper')))) throw new Error('the speech model did not match its checksum');
  if (!whisper.findBinary()) throw new Error('whisper-cli is not built (scripts/build-whisper.sh)');
  const settings = settingsOn();
  console.log(`settings: wake word ${settings.wakeWord}, accurate speech ${settings.accurateSpeech}`);
  const ed = await editor();

  const video = path.join(out, 'hey-maya-linux.mp4');
  const rec = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-framerate', '10', '-video_size', process.env.SCREEN_SIZE || '1280x800', '-i', process.env.DISPLAY, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', video], { stdio: ['pipe', 'ignore', 'inherit'] });
  const log = fs.openSync(path.join(out, 'hey-maya-linux.log'), 'w');
  const app = spawn(require('electron'), ['.', '--no-sandbox'], { cwd: path.join(__dirname, '..'), stdio: ['ignore', log, log], env: { ...process.env, COMPANION_DEBUG: '1' } });
  let final = null;
  try {
    // Start-up: the app, its microphone window, whisper's first load. Not measured: a margin.
    await sleep(20_000);
    for (let i = 1; i <= 4 && !final; i++) {
      console.log(`playing the clip into ${sink} (${i})`);
      execFileSync('paplay', [`--device=${sink}`, clip]);
      for (let t = 0; t < 40 && !final; t++) {
        await sleep(500);
        final = ed.seen.find((m) => m.type === 'final' && wanted(String(m.text || '')));
      }
    }
    await sleep(3000); // the end of it, in the video
  } finally {
    app.kill();
    rec.stdin.end('q');
    await new Promise((r) => { rec.on('exit', r); setTimeout(r, 10_000); });
    ed.close();
    fs.writeFileSync(path.join(out, 'hey-maya-linux.json'), JSON.stringify(ed.seen, null, 2));
  }
  const lines = ed.seen.map((m) => `${m.type}${m.text ? ` "${m.text}"` : ''}`);
  console.log(`what arrived on the voice link: ${lines.join('; ') || 'nothing'}`);
  console.log(`video: ${video} (${fs.existsSync(video) ? fs.statSync(video).size : 0} bytes)`);
  // What the app said about its microphone and whisper (COMPANION_DEBUG): Electron's own noise left out.
  const said = fs.readFileSync(path.join(out, 'hey-maya-linux.log'), 'utf8').split('\n').filter((l) => /microphone|whisper|wake|listener:/i.test(l) && !/^\[\d+:/.test(l));
  console.log(said.length ? `the app said:\n  ${said.slice(-30).join('\n  ')}` : 'the app said nothing about its microphone');
  if (!final) throw new Error('the request did not arrive on the voice link ("open the text editor and type hello")');
  console.log(`arrived: "${final.text}"`);
})().catch((err) => { console.error(err); process.exitCode = 1; });
