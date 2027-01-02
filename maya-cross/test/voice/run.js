// Her voice and ears checked with real sound in a real Electron, one plan (plans.js) after another: the person's lines are
// made, played into the microphone, and what she heard and said is measured.
//   node test/voice/run.js <her folder> <folder for the logs> <plan…>
// Linux needs a display (scripts/desktop.sh); `over` and `alone` also a room (test/voice/room.sh), where what she says
// comes back through the microphone.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const plans = require('./plans.js');

const [dir, out, ...names] = process.argv.slice(2).map((a, i) => (i < 2 ? path.resolve(a) : a));
const ROOM = ['over', 'alone'];
const win = process.platform === 'win32';
fs.mkdirSync(out, { recursive: true });
let bad = 0;
for (const name of names) {
  const { lines = [], ...plan } = plans[name];
  const wav = path.join(out, `${name}.wav`);
  const made = spawnSync(process.execPath, [path.join(__dirname, 'speech.js'), path.join(dir, 'voice'), wav, JSON.stringify(lines), '0.002', ROOM.includes(name) && lines.length ? '500' : '0'], { stdio: 'inherit' });
  if (made.status) process.exit(1);
  const ends = JSON.parse(fs.readFileSync(`${wav}.json`, 'utf8'));
  for (const w of plan.want ?? []) if (w.line) w.end = ends[lines.findIndex(([, l]) => l === w.line)];
  const file = path.join(out, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify(plan));
  const room = ROOM.includes(name);
  const flags = [
    `--dir=${dir}`, `--plan=${file}`, `--out=${out}`, ...(win ? [] : ['--no-sandbox']),
    // A runner has no sound card: Chromium plays into a clock of its own, which takes as long as a loudspeaker.
    ...(room ? [] : ['--disable-audio-output']),
    ...(room ? ['--use-fake-ui-for-media-stream', ...(lines.length ? [`--person=${wav}`] : [])] : name === 'none' ? ['--use-fake-ui-for-media-stream'] : ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`]),
    ...(name === 'denied' ? ['--denied'] : []),
  ];
  console.log(`\n== ${name}`);
  const r = spawnSync(require('electron'), [path.join(__dirname, 'live.js'), ...flags], { encoding: 'utf8', timeout: plan.ms + 90_000, env: { ...process.env, ...(name === 'none' ? { PULSE_SERVER: '/nowhere' } : {}) } });
  const text = `${r.stdout}${r.stderr}`.split(/\r?\n/).filter((l) => l && !/:(ERROR|WARNING|INFO):|libva|GLX|dbus|level:/.test(l)).join('\n');
  fs.writeFileSync(path.join(out, `${name}.out`), text);
  console.log(text.split('\n').filter((l) => !/ words: | note: /.test(l)).join('\n'));
  if (r.status) { bad++; console.log(`::error::${name} failed (${r.status ?? r.signal ?? r.error})`); } else console.log(`PASS ${name}`);
}
process.exit(bad ? 1 : 0);
