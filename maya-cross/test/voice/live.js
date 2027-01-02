// Talk, whole, in a real Electron: her voice fetched, made and played, and a person's voice from a sound file that Chromium
// takes for the microphone, so the words go the way a microphone's do. Prints each time it measured and exits 1 on a miss.
//   npx electron test/voice/live.js --dir=<her folder> --wav=<file by speech.js> --plan=<json> [--out=<folder>] + Chromium's fake-device switches
// A plan: { says: [[ms after the microphone opened, text, final]], want: [{ said: regex, by: ms, from: ms }], quietBy: [[from, to]] }
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { Talk } = require('../../src/voice/index.js');

const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
app.on('window-all-closed', () => {});
process.on('unhandledRejection', (e) => { console.log('::error::' + (e.stack || e)); app.exit(1); });
app.whenReady().then(async () => {
  const plan = JSON.parse(fs.readFileSync(arg('plan'), 'utf8'));
  const began = Date.now();
  const log = [];
  const speaks = [];
  const note = (l) => { if (/she waits$/.test(l)) speaks.push({ at: Date.now(), on: false }); log.push(`${Date.now() - began} ${l}`); console.log(`${Date.now() - began} ${l}`); };
  const talk = new Talk({ dataDir: arg('dir'), resourcesDir: path.join(__dirname, '..', '..', 'vendor'), log: note, ...(plan.closesMs ? { closesMs: plan.closesMs } : {}) });
  note(`check ${JSON.stringify(await talk.check())}`);
  const said = [];
  let last = {};
  let peak = 0;
  talk.on('change', (s) => {
    peak = Math.max(peak, s.level);
    for (const k of ['mic', 'speaking', 'words', 'note', 'trouble']) if (s[k] !== last[k]) { note(`${k}: ${JSON.stringify(s[k])}`); if (k === 'speaking') speaks.push({ at: Date.now(), on: s.speaking }); }
    last = s;
  });
  talk.on('mark', (m) => note(`mark: ${m}`));
  talk.on('said', (text, how) => { said.push({ at: Date.now(), text }); note(`SAID (${how}): ${text}`); });
  const ready = new Promise((r) => talk.once('ready', r));
  // Her voice ready first, so the plan's clock is not the download's.
  if (plan.warm !== false) { const t = Date.now(); note(`voice: ${(await talk.voices.prepare()) ?? 'ok'} in ${Date.now() - t} ms`); const w = Date.now(); note(`whisper: ${(await talk.exact.prepare()) ?? 'ok'} in ${Date.now() - w} ms`); }
  void ready;
  await talk.open();
  const open = Date.now();
  note('opened');
  // In a room (Linux, PulseAudio): the person's voice from another program, over the same loudspeaker as hers.
  let person;
  if (arg('person')) person = require('child_process').spawn('paplay', ['--latency-msec=40', arg('person')], { stdio: 'inherit' });
  for (const [at, text, final = true] of plan.says ?? []) setTimeout(() => talk.say(text, { final }), at);
  const bad = [];
  await new Promise((r) => setTimeout(r, plan.ms));
  for (const w of plan.want ?? []) {
    const hit = said.find((s) => new RegExp(w.said, 'i').test(s.text) && s.at - open >= (w.from ?? 0) && s.at - open <= w.by);
    if (!hit) bad.push(`not heard: ${w.said}`); else note(`heard "${hit.text}" ${hit.at - open - (w.end ?? 0)} ms after it was said`);
  }
  if (plan.only !== undefined && said.length !== plan.only) bad.push(`${said.length} requests heard, not ${plan.only}: ${said.map((s) => s.text).join(' | ')}`);
  for (const w of plan.silent ?? []) {
    const off = speaks.find((s) => !s.on && s.at - open >= w.from);
    if (!off || off.at - open > w.by) bad.push(`she spoke on past ${w.by}`); else note(`she fell silent ${off.at - open - w.from} ms after the person began`);
  }
  if (plan.peak && peak < plan.peak) bad.push(`the level never rose (${peak})`);
  if (plan.mic && talk.state.mic !== plan.mic) bad.push(`the microphone is ${talk.state.mic}, not ${plan.mic}`);
  if (arg('out')) fs.writeFileSync(path.join(arg('out'), `${path.basename(arg('plan'), '.json')}.log`), log.join('\n'));
  for (const b of bad) console.log(`::error::${b}`);
  person?.kill();
  talk.dispose();
  app.exit(bad.length ? 1 : 0);
});
