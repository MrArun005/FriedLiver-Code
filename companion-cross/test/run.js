// Runnable logic checks for the cross-platform Companion. No framework: node test/run.js, exits non-zero on failure.
const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path');
const c = require('../src/characters.js');
const { Vault, siteHost } = require('../src/vault.js');

const files = ['thor.svg', 'thor-run.svg', 'Hulk.png', 'hulk-run.gif', 'fun-run.png', 'clip.mp4'];
assert.deepStrictEqual(files.filter((f) => c.isRunPicture(f, files)), ['thor-run.svg', 'hulk-run.gif']);
assert.strictEqual(c.runFileFor('thor.svg', files), 'thor-run.svg');
assert.strictEqual(c.runFileFor('fun-run.png', files), null, 'a run picture has no run picture of its own');
assert.strictEqual(c.displayName('spider-man_2.png'), 'Spider Man 2');
assert.strictEqual(c.id('Hulk.PNG'), 'hulk');

assert.strictEqual(siteHost('https://mail.google.com/x'), 'mail.google.com');
assert.strictEqual(siteHost('www.Example.com/login'), 'example.com');

const fakeSafe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('v' + s), decryptString: (b) => b.toString().slice(1) };
const file = path.join(os.tmpdir(), `vault-ci-${process.pid}.json`);
const v = new Vault(file, fakeSafe);
v.add({ site: 'mail.google.com', username: 'me@gmail.com', password: 's3cret' });
v.add({ site: 'google.com', username: 'other', password: 'p2' });
assert.strictEqual(v.password(v.entries[0].id), 's3cret', 'decrypts to the saved password');
assert.strictEqual(v.matches('mail.google.com')[0].username, 'me@gmail.com', 'exact host first');
assert.strictEqual(v.matches('mail.google.com').length, 2, 'parent domain matches too');
assert.strictEqual(v.list()[0].password, undefined, 'the list never carries a password');
v.add({ site: 'mail.google.com', username: 'me@gmail.com', password: 'changed' });
assert.strictEqual(v.entries.length, 2, 'the same site+user updates, not duplicates');
assert.strictEqual(v.password(v.entries.find((e) => e.username === 'me@gmail.com').id), 'changed');
fs.unlinkSync(file);

// ---- Maya: her pronouncer (no GPL code: misaki's dictionaries, then stems, parts and spelling rules) ----
{
  const g2p = require('../src/maya-g2p.js');
  const L = g2p.lexicon();
  assert.strictEqual(g2p.cardinal(2450), 'two thousand four hundred fifty');
  assert.strictEqual(g2p.cardinal(441), 'four hundred forty-one');
  assert.strictEqual(g2p.cardinal(1000000), 'one million');
  assert.strictEqual(g2p.ordinal(21), 'twenty-first');
  assert.strictEqual(g2p.ordinal(12), 'twelfth');
  assert.strictEqual(g2p.year(2026), 'twenty twenty-six');
  assert.strictEqual(g2p.year(2005), 'two thousand five');
  assert.strictEqual(g2p.year(1900), 'nineteen hundred');
  assert.strictEqual(g2p.normalize('Done. 18% of 2,450 is 441.'), 'Done. eighteen percent of two thousand four hundred fifty is four hundred forty-one.');
  assert.strictEqual(g2p.normalize('It costs $12.50'), 'It costs twelve dollars and fifty cents');
  assert.strictEqual(g2p.normalize('$1'), 'one dollar');
  assert.strictEqual(g2p.normalize('Meet at 10:30 a.m. on the 3rd'), 'Meet at ten thirty A M on the third');
  assert.strictEqual(g2p.normalize('pages 3-5'), 'pages three to five');
  assert.strictEqual(g2p.normalize('pi is 3.14'), 'pi is three point one four');
  assert.strictEqual(g2p.normalize('See [the docs](https://x.y/z) or https://a.b'), 'See the docs or a link');
  assert.strictEqual(g2p.normalize('**Done** `npm test`'), 'Done npm test');
  // Words from the dictionary, as Kokoro was trained to read them; "the" before a vowel is "ði".
  assert.strictEqual(g2p.phonemize(L, 'Hello, Maya!'), 'həlˈO, mˈIə!');
  assert.strictEqual(g2p.phonemize(L, 'the answer'), 'ði ˈænsəɹ');
  assert.strictEqual(g2p.phonemize(L, 'the tips'), 'ðə tˈɪps');
  // "Hi, I'm Maya": the greeting is a piece of its own, with a clear pause after it; no other sentence is cut there.
  for (const t of ["Hi, I'm Maya.", 'Hi, I am Maya.', 'Hi I’m Maya.']) assert.deepStrictEqual(g2p.chunks(L, t).map((c) => [c.text, !!c.greeting]), [['Hi,', true], [t.replace(/^Hi,? /, '').replace('’', "'"), false]], t);
  for (const t of ['Hi, please open it.', 'Hi.', 'He said hi, I think.', 'Hidden, I am sure.']) assert.ok(!g2p.chunks(L, t).some((c) => c.greeting), t);
  {
    const { trimmed, RATE: HZ } = require('../src/maya.js');
    const sound = new Float32Array(HZ * 2);
    sound.fill(0.5, HZ * 0.5, HZ);
    assert.strictEqual(trimmed(sound, { tail: 100 }).length, 26400);
    assert.strictEqual(trimmed(sound, { head: 250 }).length, 42000);
    assert.strictEqual(trimmed(new Float32Array(10), { head: 0 }).length, 10);
  }
  // Stems: "saved" from "save", "opened" from "open"; a flap is written T, as Kokoro v1.0 reads it.
  assert.strictEqual(g2p.phonemize(L, 'saved'), 'sˈAvd');
  assert.ok(g2p.phonemize(L, 'Calculator').includes('T'), 'the flap in "calculator" is written T');
  // Not in the dictionary: an abbreviation is spelt, camelCase is read as its words, two words written as one too.
  assert.strictEqual(g2p.phonemize(L, 'PDF'), 'pˌidˌiˈɛf');
  assert.ok(g2p.phonemize(L, 'FriedLiver').startsWith('fɹˈId'), 'FriedLiver is read as "fried" and "liver"');
  assert.ok(g2p.phonemize(L, 'Kokoro').length > 3, 'a word nobody wrote down still gets a reading');
  for (const s of ['Done.', '¿Qué? ¡Sí! 😀 — ok', 'C:\\Users\\me\\file.txt', '']) {
    for (const c of g2p.phonemize(L, s)) assert.ok(c === ' ' || g2p.KOKORO_VOCAB.has(c), `only symbols Kokoro knows (${JSON.stringify(c)} in ${JSON.stringify(s)})`);
  }
  // Said in pieces: sentences, a long one by its clauses, each within the model's 510 phonemes.
  assert.deepStrictEqual(g2p.sentences('Done. Notepad is open.'), ['Done.', 'Notepad is open.']);
  const long = 'I opened Notepad, wrote the three tips you asked for, checked the spelling twice, and left it unsaved for you.';
  const parts = g2p.sentences(long);
  assert.ok(parts.length > 1 && parts.join(' ') === long, 'a long sentence goes clause by clause, every word kept');
  assert.ok(parts.every((p) => p.length >= 20), 'no clause is left too short to sound natural');
  const huge = g2p.chunks(L, `${'word '.repeat(400)}end.`);
  assert.ok(huge.length > 1 && huge.every((c) => c.phonemes.length <= g2p.MAX_PHONEMES), 'nothing longer than the model takes');
  // The spelling rules, measured: on every 40th plain word of the dictionary, at most a quarter of the sounds wrong
  // (21.5% when written; the dictionary itself is what most words use).
  const rules = require('../src/maya-rules.js');
  const gold = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'maya', 'us_gold.json'), 'utf8'));
  const strip = (s) => s.replace(/[ˈˌ]/g, '');
  const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
  let wrong = 0, total = 0;
  Object.entries(gold).filter(([k, v]) => /^[a-z]{3,}$/.test(k) && typeof v === 'string').filter((_, i) => i % 40 === 0)
    .forEach(([w, ps]) => { wrong += lev(strip(rules.spell(w)), strip(ps)); total += strip(ps).length; });
  assert.ok(wrong / total < 0.25, `spelling rules: ${(100 * wrong / total).toFixed(1)}% of sounds wrong`);
  console.log(`maya pronouncer: ok (spelling rules ${(100 * wrong / total).toFixed(1)}% of sounds off)`);
}

// ---- Blur behind the orb on Linux: KDE (KWin) under X11 with xprop, and nowhere else (blur-linux.js) ----
{
  const bl = require('../src/blur-linux.js');
  const kdeX11 = { XDG_SESSION_TYPE: 'x11', XDG_CURRENT_DESKTOP: 'KDE', DISPLAY: ':0' };
  assert.strictEqual(bl.applies({ platform: 'linux', env: kdeX11, xprop: '/usr/bin/xprop' }), true);
  assert.strictEqual(bl.applies({ platform: 'linux', env: { ...kdeX11, XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' }, xprop: '/usr/bin/xprop' }), false, 'not on Wayland');
  assert.strictEqual(bl.applies({ platform: 'linux', env: { ...kdeX11, XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }, xprop: '/usr/bin/xprop' }), false, 'not on GNOME');
  assert.strictEqual(bl.applies({ platform: 'linux', env: kdeX11, xprop: null }), false, 'not without xprop');
  assert.strictEqual(bl.applies({ platform: 'win32', env: kdeX11, xprop: '/usr/bin/xprop' }), false, 'not on Windows');
  assert.strictEqual(bl.applies({ platform: 'linux', env: { DISPLAY: ':0', KDE_FULL_SESSION: 'true' }, xprop: '/usr/bin/xprop' }), true, 'no session type: a DISPLAY and no WAYLAND_DISPLAY is X11');
  assert.strictEqual(bl.isX11({ DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' }), false);
  assert.strictEqual(bl.isKde({ XDG_CURRENT_DESKTOP: 'plasma:kde' }), true);
  assert.strictEqual(bl.findXprop({ PATH: ['/nope', '/usr/bin'].join(path.delimiter) }, (p) => p === path.join('/usr/bin', 'xprop')), path.join('/usr/bin', 'xprop'));
  assert.strictEqual(bl.findXprop({ PATH: '/nope' }, () => false), null);
  const handle = Buffer.alloc(8);
  handle.writeUInt32LE(0x4a00007, 0);
  assert.strictEqual(bl.windowId(handle), 0x4a00007);
  assert.strictEqual(bl.windowId(Buffer.alloc(8)), null);
  assert.strictEqual(bl.windowId('x'), null);
  assert.deepStrictEqual(bl.argv(77594631), ['-id', '77594631', '-f', '_KDE_NET_WM_BLUR_BEHIND_REGION', '32c', '-set', '_KDE_NET_WM_BLUR_BEHIND_REGION', '0']);
  const ran = [];
  const run = (file, args, opts, cb) => { ran.push([file, args, opts]); cb(null); };
  const win = { getNativeWindowHandle: () => handle };
  assert.deepStrictEqual(bl.apply(win, { platform: 'linux', env: kdeX11, xprop: '/usr/bin/xprop', run }), bl.argv(0x4a00007));
  assert.deepStrictEqual(ran, [['/usr/bin/xprop', bl.argv(0x4a00007), { timeout: 3000 }]], 'xprop with argv, no shell');
  assert.strictEqual(bl.apply(win, { platform: 'linux', env: { ...kdeX11, XDG_CURRENT_DESKTOP: 'XFCE' }, xprop: '/usr/bin/xprop', run }), null);
  assert.strictEqual(bl.apply(win, { platform: 'win32', env: kdeX11, run }), null);
  assert.strictEqual(ran.length, 1, 'nothing run elsewhere');
  console.log('blur behind the orb on KDE: ok');
}

// ---- Maya: the model's inputs, and the process that holds it ----
{
  const m = require('../src/maya.js');
  assert.deepStrictEqual(m.ids('hˈA.'), [0, 50, 156, 24, 4, 0], 'padded with 0, one id per symbol');
  assert.deepStrictEqual(m.ids('a❓b'), [0, 43, 44, 0], 'unknown symbols are dropped as the tokenizer drops them');
  const voice = new Float32Array(510 * 256).map((_, i) => Math.floor(i / 256));
  assert.strictEqual(m.styleFor(voice, 2)[0], 0, 'the style row is the length without the pads');
  assert.strictEqual(m.styleFor(voice, 12)[0], 10);
  assert.strictEqual(m.styleFor(voice, 9999)[0], 509, 'a long piece takes the last row');
  assert.strictEqual(m.present(fs.mkdtempSync(path.join(os.tmpdir(), 'maya-none-'))), false, 'no model there: not present');
  // Linux downloads her voice on first use (pinned URL, SHA-256), Windows ships it; the real FILES are pinned to HTTPS.
  assert.deepStrictEqual([m.downloaded('linux'), m.downloaded('win32'), m.downloaded('darwin')], [true, false, false]);
  for (const f of Object.values(m.FILES)) assert.ok(f.url.startsWith(`https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${m.COMMIT}/`) && /^[0-9a-f]{64}$/.test(f.sha256), f.file);
  (async () => {
    const crypto = require('crypto');
    const a = Buffer.alloc(300_000, 7);
    const b = Buffer.from('voice');
    const sum = (x) => crypto.createHash('sha256').update(x).digest('hex');
    const files = { model: { url: 'https://huggingface.co/m', file: 'model_fp16.onnx', bytes: a.length, sha256: sum(a) }, voice: { url: 'https://huggingface.co/v', file: 'af_heart.bin', bytes: b.length, sha256: sum(b) } };
    const asked = [];
    const fetchOf = (byUrl) => async (url) => { asked.push(url); return { ok: true, status: 200, url, body: (async function* () { yield byUrl[url]; })() }; };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-get-'));
    const seen = [];
    assert.strictEqual(await m.download(dir, { files, fetchImpl: fetchOf({ 'https://huggingface.co/m': a, 'https://huggingface.co/v': b }), onProgress: (p) => seen.push(p) }), dir);
    assert.deepStrictEqual([fs.readFileSync(path.join(dir, 'model_fp16.onnx')).equals(a), fs.readFileSync(path.join(dir, 'af_heart.bin')).equals(b)], [true, true]);
    assert.deepStrictEqual(seen.at(-1), { got: a.length + b.length, total: a.length + b.length }, 'progress over both files');
    assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith('.part')), 'no partial file left');
    asked.length = 0;
    await m.download(dir, { files, fetchImpl: fetchOf({}) });
    assert.deepStrictEqual(asked, [], 'files already here and matching are not downloaded again: offline once here');
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-bad-'));
    await assert.rejects(m.download(dir2, { files, fetchImpl: fetchOf({ 'https://huggingface.co/m': Buffer.alloc(a.length, 8), 'https://huggingface.co/v': b }) }), /checksum/);
    assert.deepStrictEqual(fs.readdirSync(dir2), [], 'a mismatch keeps nothing');
    await assert.rejects(m.download(dir2, { files: { model: { ...files.model, url: 'http://huggingface.co/m' } }, fetchImpl: fetchOf({}) }), /HTTPS/);
    await assert.rejects(m.download(dir2, { files, fetchImpl: async (_url) => ({ ok: true, status: 200, url: 'http://elsewhere/m', body: (async function* () { yield a; })() }) }), /left HTTPS/);
    // A file it cannot write (a folder in its place here; a full disk alike): it fails, it does not wait for ever.
    fs.mkdirSync(path.join(dir2, files.model.file + '.part'));
    await assert.rejects(m.download(dir2, { files, fetchImpl: fetchOf({ 'https://huggingface.co/m': a, 'https://huggingface.co/v': b }) }), /EISDIR|EPERM|EACCES/);
    console.log('maya voice download: ok');
  })().catch((err) => { console.error(err); process.exitCode = 1; });

  const { MayaHost } = require('../src/maya-host.js');
  const { EventEmitter } = require('events');
  const made = [];
  const fork = () => { const c = new EventEmitter(); c.sent = []; c.postMessage = (x) => c.sent.push(x); c.kill = () => { c.killed = true; c.emit('exit', 0); }; made.push(c); return c; };
  const host = new MayaHost({ fork, idleMs: 0 });
  const heard = [];
  let done = 0;
  const id = host.say('Hello.', { onPiece: (p) => heard.push(p), onDone: () => done++ });
  assert.strictEqual(made.length, 1, 'started on first use');
  assert.deepStrictEqual(made[0].sent[0], { kind: 'say', id, text: 'Hello.' });
  made[0].emit('message', { kind: 'piece', id, samples: new Float32Array(3), rate: 24000, last: true });
  made[0].emit('message', { kind: 'done', id });
  assert.strictEqual(heard.length, 1);
  assert.strictEqual(done, 1);
  // A new reply replaces one still being made: the old one is cancelled, its late pieces dropped.
  const a = host.say('One.', { onPiece: () => assert.fail('a replaced reply plays nothing') });
  const b = host.say('Two.', { onPiece: () => {} });
  assert.deepStrictEqual(made[0].sent.find((x) => x.kind === 'cancel'), { kind: 'cancel', id: a });
  made[0].emit('message', { kind: 'piece', id: a, samples: new Float32Array(1), rate: 24000, last: true });
  assert.ok(b > a);
  // The process dies before a word: the system's voice says it, and says the rest of this run's answers.
  let fellBack = null;
  host.say('Three.', { onError: (_e, pieces) => { fellBack = pieces; } });
  made[0].emit('exit', 1);
  assert.strictEqual(fellBack, 0);
  assert.ok(host.broken, 'marked so the next answer does not wait on a voice that cannot start');
  // Quiet: the process is ended so its memory goes back.
  const quiet = new MayaHost({ fork, idleMs: 20 });
  quiet.warm();
  const child = made.at(-1);
  assert.deepStrictEqual(child.sent[0], { kind: 'warm' }, 'warmed when a request is on its way');
  setTimeout(() => { assert.ok(child.killed, 'ended after a quiet spell'); console.log('maya host: ok'); }, 80);
}

// ---- alive: the shelf, timers, what it says, what is playing, a dragged region ----
const a = require('../src/alive.js');
const abs = (n) => path.join(os.tmpdir(), n);
const sh = new a.Shelf();
assert.strictEqual(sh.addFiles([abs('one.txt'), abs('two.png')]), 2);
assert.strictEqual(sh.addFiles([abs('two.png'), abs('three.pdf'), 'relative.txt']), 1, 'a later drop adds only what is new, and only real paths');
assert.strictEqual(sh.addText('  hello   there  '), true);
assert.strictEqual(sh.addText('hello there'), true, 'different text is a different thing');
assert.strictEqual(sh.addText('  hello   there  '), false, 'the same text twice is kept once');
assert.strictEqual(sh.addText('   '), false);
assert.deepStrictEqual(sh.files(), [abs('one.txt'), abs('two.png'), abs('three.pdf')], 'files stay in the order they came');
assert.strictEqual(sh.items.find((i) => i.kind === 'text').name, 'hello there');
sh.remove(sh.items[0].id);
assert.strictEqual(sh.files().length, 2);
const again = new a.Shelf(JSON.parse(JSON.stringify(sh)));
assert.deepStrictEqual(again.files(), sh.files(), 'the files come back after a restart');
assert.strictEqual(again.items.some((i) => i.kind === 'text'), false, 'text is never written to disk');
again.prune((p) => p.endsWith('.png'));
assert.deepStrictEqual(again.files(), [abs('two.png')], 'a file that is gone leaves the shelf');
const full = new a.Shelf();
full.addFiles(Array.from({ length: a.SHELF_MAX + 5 }, (_, i) => abs(`f${i}`)));
assert.strictEqual(full.items.length, a.SHELF_MAX);

assert.strictEqual(a.remaining(25 * 60_000), '25:00');
assert.strictEqual(a.remaining(59_001), '1:00');
assert.strictEqual(a.remaining(3_723_000), '1:02:03');
assert.strictEqual(a.remaining(-5), '0:00');
assert.strictEqual(a.minutesLabel(1), '1 minute');
assert.strictEqual(a.minutesLabel(60), '1 hour');
assert.strictEqual(a.greeting(9), 'Good morning');
assert.strictEqual(a.greeting(19), 'Good evening');

assert.strictEqual(a.batteryLine({ level: 0.25, charging: false }, { level: 0.2, charging: false }), 'Battery at 20% — plug me in');
assert.strictEqual(a.batteryLine({ level: 0.2, charging: false }, { level: 0.19, charging: false }), null, 'said once, not at every percent');
assert.strictEqual(a.batteryLine({ level: 0.11, charging: false }, { level: 0.1, charging: false }), 'Battery at 10% — plug me in');
assert.strictEqual(a.batteryLine({ level: 0.3, charging: false }, { level: 0.15, charging: true }), null, 'not while it charges');
assert.strictEqual(a.batteryLine(null, { level: 0.15, charging: false }), 'Battery at 15% — plug me in', 'started already low');

assert.deepStrictEqual(a.mprisPlayers("(['org.freedesktop.DBus', ':1.5', 'org.mpris.MediaPlayer2.spotify', 'org.mpris.MediaPlayer2.vlc'],)"), ['org.mpris.MediaPlayer2.spotify', 'org.mpris.MediaPlayer2.vlc']);
const getAll = "({'PlaybackStatus': <'Playing'>, 'Metadata': <{'mpris:trackid': <objectpath '/t/1'>, 'xesam:title': <'Don\\'t Stop'>, 'xesam:artist': <['Fleetwood Mac', 'x']>}>, 'Volume': <1.0>},)";
assert.deepStrictEqual(a.mprisTrack(getAll), { title: "Don't Stop", artist: 'Fleetwood Mac', playing: true });
assert.strictEqual(a.trackLine(a.mprisTrack(getAll)), "Don't Stop — Fleetwood Mac");
assert.strictEqual(a.mprisTrack("({'PlaybackStatus': <'Paused'>, 'Metadata': <{'xesam:title': <\"Say \\\"hi\\\"\">}>},)").title, 'Say "hi"');
assert.strictEqual(a.mprisTrack('Error: no such name'), null);

assert.deepStrictEqual(a.cropRect({ x: 10, y: 20, width: 100, height: 50 }, 2, { width: 1000, height: 800 }), { x: 20, y: 40, width: 200, height: 100 });
assert.deepStrictEqual(a.cropRect({ x: 450, y: 390, width: 100, height: 50 }, 2, { width: 1000, height: 800 }), { x: 900, y: 780, width: 100, height: 20 }, 'kept inside the picture');
assert.strictEqual(a.cropRect({ x: 5, y: 5, width: 1, height: 1 }, 1, { width: 100, height: 100 }), null, 'a click is not a region');
assert.strictEqual(a.cropRect(null, 1, { width: 100, height: 100 }), null);
assert.strictEqual(a.inAny({ x: 5, y: 5 }, [{ x: 0, y: 0, width: 10, height: 10 }]), true);
assert.strictEqual(a.inAny({ x: 15, y: 5 }, [{ x: 0, y: 0, width: 10, height: 10 }]), false);

// ---- powers, a throw, a stroll, the editor's agents ----
assert.strictEqual(a.powerFor('thor'), 'lightning');
assert.strictEqual(a.powerFor('thunder'), 'lightning');
assert.strictEqual(a.powerFor('Spider-Man_2'), 'web');
assert.strictEqual(a.powerFor('hulk'), 'smash');
assert.strictEqual(a.powerFor('iron-man'), 'beam');
assert.strictEqual(a.powerFor('captain-america'), 'shield');
assert.strictEqual(a.powerFor('escape'), 'sparkle', '"cap" inside a word is not the Captain');
assert.strictEqual(a.powerFor('panda'), 'sparkle');

let thrown = { x: 100, y: 300, vx: 900, vy: 400 };
let top = 0, steps = 0;
while (!thrown.resting && steps < 2000) { thrown = a.fall(thrown, 1 / 60, 500); top = Math.max(top, thrown.y); steps++; assert.ok(thrown.x >= 0 && thrown.x <= 500 && thrown.y >= 0, 'it never leaves the screen'); }
assert.ok(thrown.resting && thrown.y === 0 && thrown.vx === 0, 'it comes to rest on the floor');
assert.ok(top > 300, 'thrown upward, it rises first');
assert.ok(steps > 30 && steps < 600, `and that takes a moment, not forever (${steps} steps)`);
assert.deepStrictEqual(a.fall({ x: 10, y: 0, vx: 0, vy: 0 }, 1 / 60, 500), { x: 10, y: 0, vx: 0, vy: 0, resting: true });
const up = a.fall({ x: 10, y: 395, vx: 0, vy: 2000 }, 1 / 60, 500, 400);
assert.ok(up.y === 400 && up.vy < 0, 'it comes off the ceiling');

assert.strictEqual(a.strollTarget(0, 1000, () => 0.5), 500);
assert.strictEqual(a.strollTarget(500, 1000, () => 0.5), 1000, 'never a shuffle on the spot: the far side');
assert.strictEqual(a.strollTarget(900, 1000, () => 0.9), 0);
assert.strictEqual(a.strollTarget(5, 0, Math.random), 0);

// Out of the way of the editor's notification while an agent waits.
const zone = a.toastZone(1600);
assert.deepStrictEqual(zone, { left: 960, right: 1600, gap: a.TOAST_ZONE.gap }, 'a wide screen: a share of it');
assert.strictEqual(a.toastZone(800).left, 800 - a.TOAST_ZONE.width, 'a narrow one: at least the notification');
assert.strictEqual(a.toastZone(300).left, 0, 'never past the edge');
assert.strictEqual(a.clearOf(100, 150, zone, 1450), 100, 'already clear: it stays');
assert.strictEqual(a.clearOf(1188, 150, zone, 1450), 960 - 150 - zone.gap, 'in the way: to the left of it');
assert.strictEqual(a.clearOf(900, 150, zone, 1450), 960 - 150 - zone.gap, 'half in: just clear');
assert.strictEqual(a.clearOf(500, 150, { left: 400, right: 700, gap: 10 }, 1000), 710, 'the nearer side wins');
assert.strictEqual(a.clearOf(50, 150, { left: 0, right: 1000, gap: 10 }, 900), 0, 'no room: the far left');
assert.strictEqual(a.clearOf(1188, 150, null, 1450), 1188, 'no zone: nothing to clear');

const feedText = (pid, chats) => JSON.stringify({ version: 1, pid, updatedAt: 1, chats });
const live = (pid) => pid === 7;
const chatsA = a.readFeeds([feedText(7, [{ id: 'a', title: 'Fix login', agent: 'Claude', status: 'working' }]), feedText(8, [{ id: 'z', title: 'Gone', agent: 'Codex', status: 'working' }]), 'not json', '{"version":2}'], live);
assert.deepStrictEqual(chatsA, [{ id: '7:a', title: 'Fix login', agent: 'Claude', status: 'working', state: 'working', ask: '' }], 'only a live editor window, only a feed it understands');
assert.deepStrictEqual(a.readFeeds([feedText(7, [{ id: 'a', status: 'approved' }, { id: 5, status: 'done' }, null])], live), [], 'a chat it cannot make sense of is left out');
const chatsB = a.readFeeds([feedText(7, [{ id: 'a', title: 'Fix login', agent: 'Claude', status: 'needs-you', ask: 'Run npm test\n\u0007' }])], live);
assert.deepStrictEqual(a.feedNews(chatsA, chatsB), [{ kind: 'needs-you', text: 'Claude needs you: Run npm test' }]);
assert.deepStrictEqual(a.feedNews(chatsB, chatsB), [], 'said once');
const chatsC = a.readFeeds([feedText(7, [{ id: 'a', title: 'Fix login', agent: 'Claude', status: 'done' }])], live);
assert.deepStrictEqual(a.feedNews(chatsB, chatsC), [{ kind: 'done', text: 'Claude finished: Fix login' }]);
assert.deepStrictEqual(a.feedNews(chatsB, chatsC.map((c) => ({ ...c, undone: true }))), [{ kind: 'answered', text: 'Claude answered: Fix login' }], 'something was not done: not "finished"');
assert.deepStrictEqual([a.statusMark('done', 'done', true), a.statusMark('done', 'done')], ['· Answered', '✓ Done']);
assert.deepStrictEqual(a.feedNews([], chatsC), [], 'a chat already done when the Companion starts is not news');
assert.deepStrictEqual(a.feedNews([], chatsB).length, 1, 'one already waiting is');
assert.strictEqual(a.statusMark('needs-you'), '● Needs you');
assert.strictEqual(a.statusMark('working', 'paused'), 'Ⅱ Paused', 'by its state when the feed gives one');
assert.deepStrictEqual(chatsA.map((c) => c.state), ['working'], 'an older editor: the state is said by the status');
const chatsD = a.readFeeds([feedText(7, [{ id: 'a', title: 'Fix login', agent: 'Claude', status: 'done', state: 'stopped' }, { id: 'b', status: 'working', state: 'made-up' }])], live);
assert.deepStrictEqual(chatsD.map((c) => c.state), ['stopped', 'working'], 'a state it does not know is said by the status');
assert.deepStrictEqual(a.feedNews(chatsB, chatsD.slice(0, 1)), [], 'a task the person stopped is not announced as finished');

// ---- reaching into other apps: connections, shortcuts, the window list ----
const r = require('../src/reach.js');
const cons = new r.Connections([{ key: 'antigravity.exe', name: 'Antigravity' }, { key: 'antigravity.exe', name: 'Again' }, { key: '' }, null, { key: 'notes', focusKeys: 'ctrl+l', submit: 'none' }, { key: 'bad', focusKeys: 'ctrl+nonsense', submit: 'launch' }]);
assert.deepStrictEqual(cons.all.map((c) => c.key), ['antigravity.exe', 'notes', 'bad'], 'an app is connected once; nonsense is not a connection');
assert.deepStrictEqual(cons.get('bad'), { key: 'bad', name: 'bad', focusKeys: '', pasteKeys: '', submit: 'enter' }, 'settings it cannot read fall back');
assert.strictEqual(cons.update('antigravity.exe', { submit: 'ctrl+enter', focusKeys: ' Ctrl + L ' }), true);
assert.strictEqual(cons.update('antigravity.exe', { focusKeys: 'ctrl+' }), false, 'a shortcut it cannot read is refused');
assert.strictEqual(cons.update('antigravity.exe', { submit: 'whatever' }), false);
assert.deepStrictEqual(new r.Connections(JSON.parse(JSON.stringify(cons))).get('antigravity.exe'), { key: 'antigravity.exe', name: 'Antigravity', focusKeys: 'Ctrl + L', pasteKeys: '', submit: 'ctrl+enter' }, 'they come back after a restart');
assert.deepStrictEqual(r.pasteCombo(cons.get('antigravity.exe')), { key: 'v', ctrl: true, shift: false, alt: false }, 'Ctrl+V unless the app has its own');
assert.strictEqual(cons.update('antigravity.exe', { pasteKeys: 'shift+insert' }), true);
assert.strictEqual(r.toXdotool(r.pasteCombo(cons.get('antigravity.exe'))), 'shift+Insert', 'a terminal pastes its own way');
assert.strictEqual(r.toSendKeys(r.pasteCombo(cons.get('antigravity.exe'))), '+{INSERT}');
assert.strictEqual(cons.update('antigravity.exe', { pasteKeys: 'paste please' }), false);
cons.remove('notes');
assert.strictEqual(cons.get('notes'), null);

assert.deepStrictEqual(r.parseCombo('ctrl+shift+l'), { key: 'l', ctrl: true, shift: true, alt: false });
assert.deepStrictEqual(r.parseCombo('Cmd + Return'), { key: 'enter', ctrl: true, shift: false, alt: false }, 'written the Mac way, read the Windows way');
assert.strictEqual(r.parseCombo('ctrl'), null);
assert.strictEqual(r.parseCombo('a+b'), null);
assert.strictEqual(r.parseCombo(''), null);
assert.strictEqual(r.toSendKeys(r.parseCombo('ctrl+shift+l')), '^+l');
assert.strictEqual(r.toSendKeys(r.parseCombo('enter')), '{ENTER}');
assert.strictEqual(r.toSendKeys(r.parseCombo('ctrl+enter')), '^{ENTER}');
assert.strictEqual(r.toSendKeys(r.parseCombo('alt+f4')), '%{F4}');
assert.strictEqual(r.toSendKeys(r.parseCombo('ctrl+[')), '^{[}', 'a character SendKeys reads as a command goes in braces');
assert.strictEqual(r.toXdotool(r.parseCombo('ctrl+shift+l')), 'ctrl+shift+l');
assert.strictEqual(r.toXdotool(r.parseCombo('ctrl+enter')), 'ctrl+Return');
assert.strictEqual(r.toXdotool(r.parseCombo('ctrl+/')), 'ctrl+slash');
assert.strictEqual(r.submitCombo('none'), null);
assert.strictEqual(r.defaultPaste('gnome-terminal-server Gnome-terminal', 'linux'), 'ctrl+shift+v', 'a terminal on Linux pastes its own way');
assert.strictEqual(r.defaultPaste('claude-code XTerm', 'linux'), 'shift+insert');
assert.strictEqual(r.defaultPaste('antigravity ide Antigravity IDE', 'linux'), '');
assert.strictEqual(r.defaultPaste('windowsterminal.exe', 'win32'), '', 'Windows Terminal takes Ctrl+V');
assert.deepStrictEqual(r.submitCombo('ctrl+enter'), { key: 'enter', ctrl: true, shift: false, alt: false });

const wins = r.parseWindows(JSON.stringify([
  { id: 1001, pid: 50, app: 'Antigravity.exe', title: 'project-one — Antigravity' },
  { id: '0x02a00003', pid: 50, app: 'Antigravity.exe', title: 'project-two — Antigravity' },
  { id: 7, pid: 99, app: 'Companion.exe', title: 'our own window' },
  { id: 8, pid: 60, app: 'notepad.exe', title: '   ' },
  { id: 'rm -rf', pid: 61, app: 'evil.exe', title: 'x' },
  { id: 9, pid: 62, app: 'notepad.exe', title: 'notes.txt\n- Notepad' },
]), 99);
assert.deepStrictEqual(wins.map((w) => [w.id, w.app, w.title]), [['1001', 'antigravity.exe', 'project-one — Antigravity'], ['0x02a00003', 'antigravity.exe', 'project-two — Antigravity'], ['9', 'notepad.exe', 'notes.txt - Notepad']], 'our own windows, untitled ones and ids that are not ids are left out');
assert.deepStrictEqual(r.parseWindows(JSON.stringify({ id: 5, pid: 1, app: 'one.exe', title: 'Only one' }), 0).length, 1, 'PowerShell prints a single window as a bare object');
assert.deepStrictEqual(r.parseWindows('not json', 0), []);
assert.deepStrictEqual(r.openApps(wins), [{ key: 'antigravity.exe', name: 'Antigravity', count: 2 }, { key: 'notepad.exe', name: 'Notepad', count: 1 }]);
assert.strictEqual(r.prettyName('agent-chat'), 'Agent Chat');
assert.deepStrictEqual(r.windowLabels([{ title: 'same' }, { title: 'same' }, { title: 'x'.repeat(60) }]), ['same', 'same (2)', 'x'.repeat(47) + '…']);
assert.strictEqual(r.cleanPrompt('  fix the login page \n'), 'fix the login page');
assert.strictEqual(r.cleanPrompt('  \n'), null);
assert.strictEqual(r.cleanPrompt('x'.repeat(50_001)), null);

// ---- the window list on Linux, as wmctrl prints it: a class can hold spaces ----
const ros = require('../src/reach-os.js');
const listed = ros.parseWmctrl([
  '0x00600004  0 5761   antigravity ide.Antigravity IDE  vm shop - Antigravity IDE - Claude Code',
  '0x00c0000c  0 5611   claude-code.XTerm     vm api - Claude Code',
  '0x00200003 -1 100    panel.Panel  vm Top Panel',
  '0x00a00008  0 5405   untitled.Untitled  vm',
  'garbage',
].join('\n'), 'vm');
assert.deepStrictEqual(listed, [
  { id: '0x00600004', pid: 5761, app: 'antigravity ide', label: 'Antigravity IDE', title: 'shop - Antigravity IDE - Claude Code' },
  { id: '0x00c0000c', pid: 5611, app: 'claude-code', label: 'XTerm', title: 'api - Claude Code' },
  { id: '0x00a00008', pid: 5405, app: 'untitled', label: 'Untitled', title: '' },
], 'a class with a space in it stays whole; panels are left out');
const seenWins = r.parseWindows(JSON.stringify(listed), 0);
assert.deepStrictEqual(r.openApps(seenWins), [{ key: 'antigravity ide', name: 'Antigravity IDE', count: 1 }, { key: 'claude-code', name: 'XTerm', count: 1 }], 'named as the app names itself');
assert.strictEqual(ros.parseWmctrl('0x01  0 7 app.App  otherhost A title', 'vm')[0].title, 'A title', 'a window from another computer is still read');

// ---- hearing from Claude Code: its settings, what a hook says, which window it is ----
const h = require('../src/claude-hooks.js');
const cmd = h.hookCommand('/home/me/.friedliver/companion/friedliver-companion-hook.sh', 'linux');
assert.strictEqual(cmd, "sh '/home/me/.friedliver/companion/friedliver-companion-hook.sh'");
assert.ok(h.hookCommand('C:\\Users\\me\\.friedliver\\companion\\friedliver-companion-hook.ps1', 'win32').startsWith('powershell -NoProfile'));
assert.ok(h.hookScript('/home/me/it\'s/events', 'linux').includes("d='/home/me/it'\\''s/events'"), 'a quote in the folder name cannot end the script\'s string');
const mine = { model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'audit' }] }] } };
assert.strictEqual(h.hasHooks(mine), false);
const withOurs = h.addHooks(mine, cmd);
assert.strictEqual(h.hasHooks(withOurs), true);
assert.strictEqual(withOurs.model, 'opus', 'the rest of the settings is left alone');
assert.deepStrictEqual(withOurs.hooks.Stop[0], mine.hooks.Stop[0], 'your own hooks stay, first');
assert.deepStrictEqual(withOurs.hooks.PreToolUse, mine.hooks.PreToolUse);
assert.strictEqual(h.addHooks(withOurs, cmd).hooks.Stop.length, 2, 'added once, however often it is asked');
assert.deepStrictEqual(h.removeHooks(withOurs), mine, 'taken out again, the settings are as they were');
assert.deepStrictEqual(h.removeHooks(h.addHooks({}, cmd)), {}, 'and nothing is left behind in empty settings');
assert.deepStrictEqual(h.addHooks(null, cmd).hooks.Notification.length, 1);

assert.strictEqual(h.summarise('## Done\n\n**Fixed** the `total()` bug.\n\n```js\nconst a = 1;\n```\n- added a test\n- see [the docs](https://x.y)'), 'Done Fixed the total() bug. (code) · added a test · see the docs');
const long = h.summarise('First sentence here. ' + 'word '.repeat(80), 60);
assert.ok(long.length <= 61 && long.endsWith('…'), long);
assert.strictEqual(h.summarise('One. Two is the second sentence and it runs on for a good while longer than that.', 40), 'One. Two is the second sentence and it…', 'cut at a word when no sentence ends late enough');
assert.strictEqual(h.summarise('The first sentence is long enough to keep. The second one is cut off somewhere here.', 60), 'The first sentence is long enough to keep.');

const stop = JSON.stringify({ hook_event_name: 'Stop', cwd: '/home/me/code/shop/', session_id: 's1', stop_hook_active: false, last_assistant_message: 'Added a **dark mode** toggle.' });
assert.deepStrictEqual(h.parseEvent(stop), { kind: 'done', project: 'shop', cwd: '/home/me/code/shop/', session: 's1', text: 'Added a dark mode toggle.', full: 'Added a dark mode toggle.' });
const longAnswer = h.parseEvent(JSON.stringify({ hook_event_name: 'Stop', cwd: '/x/shop', last_assistant_message: 'Sentence one is here. '.repeat(40) }));
assert.ok(longAnswer.text.length <= 241 && longAnswer.full.length > 600 && longAnswer.full.startsWith(longAnswer.text.replace(/…$/, '')), 'a few lines to show, more to open up to');
assert.deepStrictEqual(h.parseEvent('\uFEFF' + stop).project, 'shop', 'a byte-order mark from Windows is ignored');
assert.strictEqual(h.parseEvent(JSON.stringify({ hook_event_name: 'Stop', cwd: '/x', stop_hook_active: true })), null, 'kept going by a hook, it has not finished');
assert.deepStrictEqual(h.parseEvent(JSON.stringify({ hook_event_name: 'Notification', cwd: 'C:\\code\\api', message: 'Claude needs your permission to use Bash' })).kind, 'needs-you');
assert.strictEqual(h.parseEvent(JSON.stringify({ hook_event_name: 'PreToolUse', cwd: '/x' })), null);
assert.strictEqual(h.parseEvent(JSON.stringify({ hook_event_name: 'Notification', cwd: '/x/shop', message: 'Claude is waiting for your input' })), null, 'idle after finishing is not news: the answer already came');
assert.strictEqual(h.parseEvent('not json'), null);
assert.strictEqual(h.parseEvent(JSON.stringify({ hook_event_name: 'Stop' })), null);

const open = [{ id: '1', app: 'firefox', title: 'shop docs - Firefox' }, { id: '2', app: 'antigravity', title: 'shop - Antigravity' }, { id: '3', app: 'antigravity', title: 'blog - Antigravity' }];
assert.strictEqual(h.windowFor({ project: 'shop' }, open, ['antigravity']).id, '2', 'the connected app\'s window before another that happens to say the name');
assert.strictEqual(h.windowFor({ project: 'shop' }, open).id, '1');
assert.strictEqual(h.windowFor({ project: 'api' }, open, ['antigravity']), null);
assert.deepStrictEqual(h.chipLabels(['shop - Claude Code', 'blog - Claude Code', 'api - Claude Code']), ['shop', 'blog', 'api']);
assert.deepStrictEqual(h.chipLabels(['only one - Antigravity']), ['only one - Antigravity']);
assert.deepStrictEqual(h.chipLabels(['alpha', 'beta']), ['alpha', 'beta']);
assert.deepStrictEqual(h.chipLabels(['main.rs — shop', 'lib.rs — shop']), ['main.rs', 'lib.rs']);

// The menu as data: numbered for the drawn menu, bare for the system's.
const mm = require('../src/menu-model.js');
let ran = null;
const tpl = [{ label: 'A', glyph: 'bell', type: 'checkbox', checked: true, click: (i) => { ran = i.checked; } }, { type: 'separator' }, null,
  { label: 'B', glyph: 'send', submenu: [{ label: 'B1', click: () => { ran = 'b1'; }, toolTip: 'tip' }, { label: 'note', enabled: false }] }];
const numbered = mm.number(tpl);
assert.deepStrictEqual(numbered.items, [{ id: 1, label: 'A', type: 'checkbox', enabled: true, checked: true, glyph: 'bell' }, { type: 'separator' },
  { id: 2, label: 'B', type: 'submenu', enabled: true, checked: false, glyph: 'send', items: [{ id: 3, label: 'B1', type: 'normal', enabled: true, checked: false, tip: 'tip' }, { id: 4, label: 'note', type: 'normal', enabled: false, checked: false }] }]);
assert.deepStrictEqual([...numbered.handlers.keys()], [1, 3]);
numbered.handlers.get(1).click({ checked: false }); assert.strictEqual(ran, false);
numbered.handlers.get(3).click({}); assert.strictEqual(ran, 'b1');
assert.strictEqual(JSON.stringify(mm.native(tpl)).includes('glyph'), false);
assert.strictEqual(mm.native(tpl)[2].submenu[0].label, 'B1');
const area = { x: 0, y: 0, width: 1280, height: 760 };
assert.deepStrictEqual(mm.place({ x: 950, y: 640, width: 120, height: 150 }, area, 296, 400), { x: 648, y: 352, width: 296, height: 400 }, 'to the left, foot level with the character');
assert.strictEqual(mm.place({ x: 40, y: 640, width: 120, height: 150 }, area, 296, 400).x, 166, 'to the right when the left has no room');
assert.deepStrictEqual(mm.place({ x: 950, y: 640, width: 120, height: 150 }, area, 296, 2000), { x: 648, y: 8, width: 296, height: 744 }, 'never taller than the screen');

// ---- voice: what goes to the editor, which window, what comes back, the speech helper's lines ----
const vo = require('../src/voice.js');
const wireLine = (t) => { assert.ok(t.endsWith('\n') && !t.slice(0, -1).includes('\n'), 'one line'); return JSON.parse(t); };
assert.deepStrictEqual(wireLine(vo.wire.hello('ab'.repeat(24), 'companion-win')), { v: 1, type: 'hello', token: 'ab'.repeat(24), client: 'companion-win' });
assert.deepStrictEqual(wireLine(vo.wire.partial('w1-1', 3, 'open\nTextEdit\u0007  and "type"\u2028hello')), { v: 1, type: 'partial', utterance: 'w1-1', seq: 3, text: 'open TextEdit and "type" hello' });
assert.strictEqual(wireLine(vo.wire.final('w1-1', 4, 'x')).type, 'final');
assert.deepStrictEqual(wireLine(vo.wire.cancel('w1-1')), { v: 1, type: 'cancel', utterance: 'w1-1' });
assert.strictEqual(wireLine(vo.wire.typed('y'.repeat(5000))).text.length, vo.MAX_TEXT, 'cut to what the editor takes');
assert.deepStrictEqual(vo.parseReply('{"v":1,"type":"started","agent":"Claude","text":"open notes"}'), { type: 'started', agent: 'Claude', text: 'open notes' });
assert.deepStrictEqual(vo.parseReply('{"v":1,"type":"sent","text":"and then","into":"queue"}'), { type: 'sent', text: 'and then', into: 'queue' });
for (const bad of ['{"v":1,"type":"sent","text":"x","into":"elsewhere"}', '{"v":2,"type":"stopped"}', '{"v":1,"type":"approve"}', 'junk', '[1]', '{"v":1}']) assert.strictEqual(vo.parseReply(bad), null, bad);
assert.strictEqual(vo.sayReply({ type: 'started', agent: 'Claude', text: 'open notes' }), 'Claude is on it: open notes');
assert.strictEqual(vo.sayReply({ type: 'sent', text: 'x', into: 'turn' }), 'Added to the running request');
assert.strictEqual(vo.sayReply({ type: 'error', message: 'Open a folder first.' }), 'Open a folder first.');
const linkText = (pid, focusedAt, over = {}) => JSON.stringify({ version: 1, pid, address: `\\\\.\\pipe\\friedliver-voice-${pid}-ab12`, token: 'cd'.repeat(24), focusedAt, workspace: 'shop', ...over });
const projectLinks = [linkText(10, 5, { workspace: 'Nightfall' }), linkText(11, 9)];
assert.equal(vo.pickLink(projectLinks, () => true, 'nightfall').pid, 10);
assert.equal(vo.pickLink(projectLinks, () => true, 'missing'), null);
assert.equal(vo.pickLink([...projectLinks, linkText(12, 8)], () => true, 'shop'), null);
const picked = vo.pickLink([linkText(10, 5), linkText(11, 9), linkText(12, 99), 'junk', linkText(13, 50, { token: 'short' }), linkText(14, 70, { address: 'C:\\anything.exe' }), linkText(15, 80, { address: '/home/me/.friedliver/companion/voice-15.sock' })], (pid) => pid !== 12);
assert.strictEqual(picked.pid, 15, 'the live window most recently in front, a Linux socket too');
assert.strictEqual(vo.pickLink([linkText(10, 5), linkText(11, 9)], () => true).pid, 11);
assert.strictEqual(vo.pickLink([linkText(10, 5)], () => false), null, 'a window whose process is gone is not talked to');
assert.strictEqual(vo.pickLink([linkText(14, 1, { address: 'C:\\anything.exe' })], () => true), null, 'only a FriedLiver pipe or socket');
// The window's named agents, for the wake word; anything that is not a short name is left out.
assert.deepStrictEqual(vo.pickLink([linkText(11, 9, { agents: ['Pilot', 'Night Owl', 'x', 'a\nb', 7, 'Scout'] })], () => true).agents, ['Pilot', 'Night Owl', 'Scout']);
assert.deepStrictEqual(vo.pickLink([linkText(11, 9)], () => true).agents, []);
assert.deepStrictEqual(JSON.parse(vo.wire.final('u1', 3, 'work on it', 'Pilot')), { v: 1, type: 'final', utterance: 'u1', seq: 3, text: 'work on it', to: 'Pilot' });
assert.strictEqual(JSON.parse(vo.wire.partial('u1', 0, 'open notes')).to, undefined, 'no name: no `to`');
assert.strictEqual(vo.sayReply(vo.parseReply(JSON.stringify({ v: 1, type: 'said', agent: 'Pilot', text: 'Pilot is working on “API”.' }))), 'Pilot is working on “API”.');
const nextId = vo.utteranceIds('k9');
const ids = [nextId(), nextId(), vo.utteranceIds()()];
assert.notStrictEqual(ids[0], ids[1]);
for (const id of ids) assert.match(id, /^[A-Za-z0-9_-]{1,40}$/);
assert.deepStrictEqual(vo.support('win32'), { ok: true });
assert.deepStrictEqual(vo.support('linux'), { ok: true }, 'voice on Linux: whisper through Chromium (test/voice-linux.js)');
assert.deepStrictEqual([vo.wakeSupport('win32'), vo.wakeSupport('linux'), vo.wakeSupport('darwin')], [true, true, false], 'the wake word: Windows (System.Speech) and Linux (whisper, test/wake-linux.js); the Mac has its own app');
assert.strictEqual(vo.voiceShortcut(undefined), 'Control+Alt+Space', 'hold Ctrl+Alt+Space by default');
assert.strictEqual(vo.voiceShortcut('Alt+Shift+Space'), 'Alt+Shift+Space');
assert.strictEqual(vo.voiceShortcut('off'), '');
assert.strictEqual(vo.voiceShortcut('F13'), 'Control+Alt+Space', 'only the offered ones');
const longWords = vo.tail('word '.repeat(60) + 'and then reply to her', 40);
assert.ok(longWords.startsWith('…') && longWords.endsWith('reply to her') && longWords.length <= 40, longWords);
assert.deepStrictEqual(vo.parseHelperLine('{"partial":"open text\\u0007 edit"}'), { kind: 'partial', text: 'open text edit' });
assert.deepStrictEqual(vo.parseHelperLine('{"final":""}'), { kind: 'final', text: '' });
assert.deepStrictEqual(vo.parseHelperLine('{"level":3}'), { kind: 'level', level: 1 });
assert.deepStrictEqual(vo.parseHelperLine('{"released":true}'), { kind: 'released' });
assert.deepStrictEqual(vo.parseHelperLine('{"ready":true,"recognizer":"Microsoft Speech Recognizer 8.0","culture":"en-US"}'), { kind: 'ready', recognizer: 'Microsoft Speech Recognizer 8.0', culture: 'en-US' });
assert.deepStrictEqual(vo.parseHelperLine('{"error":"no mic","code":"audio"}'), { kind: 'error', code: 'audio', message: 'no mic' });
assert.deepStrictEqual(vo.parseHelperLine('{"error":"x","code":"rm -rf"}').code, 'recognition');
for (const bad of ['', 'junk', '{}', '{"level":"loud"}', '[]']) assert.strictEqual(vo.parseHelperLine(bad), null, bad);
assert.strictEqual(vo.heard('Open text edit and type hello.', 'open TextEdit and type hello'), true);
assert.strictEqual(vo.heard('close the window', 'open TextEdit and type hello'), false);
// One session by voice or typing (Skydive parity): the session shortcut starts, sends, or stops a running request;
// switching keeps what was not sent; "done" and "stop" on the wire.
assert.deepStrictEqual(wireLine(vo.wire.stop()), { v: 1, type: 'stop' });
assert.deepStrictEqual(vo.parseReply('{"v":1,"type":"done"}'), { type: 'done' });
assert.strictEqual(vo.sayReply({ type: 'done' }), 'Done');
assert.strictEqual(vo.sessionAction({ listening: false, running: false }), 'start');
assert.strictEqual(vo.sessionAction({ listening: true, running: true }), 'finish', 'while it listens: that is all, send it');
assert.strictEqual(vo.sessionAction({ listening: false, running: true }), 'stop', 'pressed again during a run: stop it');
let runningNow = false;
for (const [reply, want] of [[{ type: 'ready' }, false], [{ type: 'started' }, true], [{ type: 'sent' }, true], [{ type: 'ready' }, true], [{ type: 'done' }, false], [{ type: 'sent' }, true], [{ type: 'stopped' }, false], [{ type: 'started' }, true], [{ type: 'error' }, false], [null, false]]) {
  runningNow = vo.runningAfter(runningNow, reply);
  assert.strictEqual(runningNow, want, JSON.stringify(reply));
}
assert.strictEqual(vo.draftAfter('open TextEdit and type hello, and then save it', ['open TextEdit and type hello']), 'and then save it', 'what the editor took is not kept again');
assert.strictEqual(vo.draftAfter('Open text edit and type hello and save', ['open TextEdit', 'and type hello']), 'and save', 'respelt words line up by their letters');
assert.strictEqual(vo.draftAfter('open notes', []), 'open notes', 'nothing sent: all of it');
assert.strictEqual(vo.draftAfter('open notes', ['close the window']), '', 'not lined up: nothing, never twice');
assert.strictEqual(vo.draftAfter('open notes', ['open notes']), '', 'all sent');
assert.strictEqual(vo.withDraft('write to Sam', 'and say thanks'), 'write to Sam and say thanks');
assert.strictEqual(vo.withDraft('', 'say thanks'), 'say thanks');
assert.strictEqual(vo.withDraft('write\u0007 to Sam', ''), 'write to Sam');
// The one draft across voice and typing (main.js setDraft): switched to typing, what was typed comes first, then what
// was heard and not sent; never the typed words twice, never what the editor took.
assert.strictEqual(vo.switchDraft({ draft: 'open the', prefix: 'open the', words: 'open the PDF', sent: [] }), 'open the PDF', 'it began with the draft: the words hold it already');
assert.strictEqual(vo.switchDraft({ draft: 'write to Sam', prefix: '', words: 'and say thanks', sent: [] }), 'write to Sam and say thanks', 'woken by her name: the draft waited aside, the words go after it');
assert.strictEqual(vo.switchDraft({ draft: 'write to Sam', prefix: '', words: '', sent: [] }), 'write to Sam', 'nothing heard: the draft is not lost');
assert.strictEqual(vo.switchDraft({ draft: 'open TextEdit', prefix: 'open TextEdit', words: 'open TextEdit and type hello', sent: ['open TextEdit'] }), 'and type hello', 'the editor took the start: only the rest');
assert.strictEqual(vo.switchDraft({ draft: '', prefix: '', words: 'open notes', sent: [] }), 'open notes', 'no draft: as before');
// A spoken request that began with the draft takes it with it; one that did not (her name, hold to talk) leaves it.
assert.strictEqual(vo.sentWithDraft({ draft: 'open the', prefix: 'open the' }), true);
assert.strictEqual(vo.sentWithDraft({ draft: 'open the ', prefix: ' open  the' }), true, 'the same words');
assert.strictEqual(vo.sentWithDraft({ draft: 'open the', prefix: '' }), false, 'it did not carry the draft: kept');
assert.strictEqual(vo.sentWithDraft({ draft: 'open the PDF', prefix: 'open the' }), false, 'changed while it listened: kept');
assert.strictEqual(vo.sentWithDraft({ draft: '', prefix: '' }), false);
assert.notStrictEqual(vo.SESSION_SHORTCUT, vo.SWITCH_SHORTCUT);
for (const k of [vo.SESSION_SHORTCUT, vo.SWITCH_SHORTCUT]) assert.ok(!vo.SHORTCUTS.includes(k), `${k} is not a hold-to-talk choice`);

// ---- Send Feedback: names only, the person reads it first, GitHub's own form ----
const fb = require('../src/feedback.js');
const rec = new fb.Recent();
rec.add('voice: listening', true, Date.UTC(2026, 11, 16, 9, 0, 0));
rec.add('voice: open my bank and type hunter2', true, 1);
rec.add('notes: started', false, Date.UTC(2026, 11, 16, 9, 1, 0));
assert.deepStrictEqual(rec.items.map((i) => i.name), ['voice: listening', 'notes: started'], 'only fixed names, never words that were said');
for (let i = 0; i < 40; i++) rec.add('voice: typed', true, i);
assert.strictEqual(rec.items.length, 15);
const fbInfo = { product: 'FriedLiver Companion', version: '0.2.0', os: 'Windows_NT 10.0.22631', arch: 'x64', actions: [{ at: Date.UTC(2026, 11, 16, 9, 0, 0), name: 'voice: listening', ok: true }, { at: Date.UTC(2026, 11, 16, 9, 1, 0), name: 'notes: started', ok: false }, { at: 5, name: 'voice: say my password is hunter2 now ok', ok: true }] };
const rep0 = fb.report(fbInfo);
assert.strictEqual(rep0.title, 'Feedback: FriedLiver Companion 0.2.0');
assert.ok(rep0.body.includes('- FriedLiver Companion: 0.2.0') && rep0.body.includes('- System: Windows_NT 10.0.22631 (x64)'), rep0.body);
assert.ok(rep0.body.indexOf('09:01:00 notes: started (failed)') < rep0.body.indexOf('09:00:00 voice: listening'), 'newest first');
assert.ok(!/hunter2|password/.test(rep0.body), 'nothing said or typed');
const issue = fb.issueUrl(fbInfo);
const iu = new URL(issue.url);
assert.strictEqual(`${iu.origin}${iu.pathname}`, 'https://github.com/MrArun005/FriedLiver-Code/issues/new');
assert.strictEqual(iu.searchParams.get('body'), issue.body);
assert.ok(fb.issueUrl({ ...fbInfo, version: 'v'.repeat(30), actions: Array.from({ length: 15 }, (_, i) => ({ at: i, name: 'capture: started', ok: true })) }).url.length <= fb.URL_MAX);

const vw = require('../src/voice-win.js');
assert.ok(vw.PS_SCRIPT.includes('System.Speech') && vw.PS_SCRIPT.includes('DictationGrammar'), 'the desktop recognizer, on the PC');
assert.ok(!/Invoke-Expression|iex\b|\$\(\$/i.test(vw.PS_SCRIPT), 'the helper runs nothing it is given');
assert.ok(vw.PS_SCRIPT.includes('AppendDictation') && vw.PS_SCRIPT.includes('"commands"') && vw.PS_SCRIPT.includes('Priority'), 'a weighted command grammar beside dictation');
assert.deepStrictEqual(vo.parseHelperLine('{"partial":"open text added","confidence":0.42}'), { kind: 'partial', text: 'open text added', confidence: 0.42 });
assert.deepStrictEqual(vo.parseHelperLine('{"final":"x","confidence":7}'), { kind: 'final', text: 'x', confidence: 1 });
assert.deepStrictEqual(vo.parseHelperLine('{"final":"x","confidence":"high"}'), { kind: 'final', text: 'x' });
assert.deepStrictEqual(vo.parseHelperLine('{"phrase":"open TextEdit","grammar":"commands","confidence":0.9}'), { kind: 'phrase', text: 'open TextEdit', grammar: 'commands', confidence: 0.9 });
assert.deepStrictEqual(vo.parseHelperLine('{"grammar":"loaded","apps":120,"commands":40}'), { kind: 'grammar', loaded: true, apps: 120, why: '' });
assert.deepStrictEqual(vo.parseHelperLine('{"grammar":"off","why":"no vocabulary"}'), { kind: 'grammar', loaded: false, apps: 0, why: 'no vocabulary' });

// ---- the wake word: "Hey <name>", any name, on this computer only ----
const wk = require('../src/wake.js');
assert.strictEqual(wk.cleanName(''), 'FriedLiver', 'the default name');
assert.strictEqual(wk.cleanName('  Thor  '), 'Thor');
assert.strictEqual(wk.cleanName('Iron\u0007Man!'), 'Iron Man', 'no control characters or punctuation');
assert.strictEqual(wk.cleanName('one two three four'), 'FriedLiver', 'at most three words');
assert.strictEqual(wk.cleanName('x'.repeat(31)), 'FriedLiver', 'at most 30 characters');
assert.strictEqual(wk.cleanName('42'), 'FriedLiver', 'a name has letters');
assert.deepStrictEqual(wk.nameForms('FriedLiver'), ['FriedLiver', 'Fried Liver'], 'said as one word or two');
assert.deepStrictEqual(wk.nameForms('Iron Man'), ['Iron Man', 'IronMan']);
assert.strictEqual(wk.wakePhrase('thor'), 'Hey thor');
assert.strictEqual(wk.listeningLine('Thor'), 'Listening for “Hey Thor”');
assert.deepStrictEqual(wk.matchWake('Hey Thor, can you please open Antigravity and create a tic-tac-toe game.', 'Thor'), { rest: 'can you please open Antigravity and create a tic-tac-toe game.' });
assert.deepStrictEqual(wk.matchWake('hey fried liver open notepad', 'FriedLiver'), { rest: 'open notepad' }, 'the name in two words');
assert.deepStrictEqual(wk.matchWake('OK IronMan. Split the window', 'Iron Man'), { rest: 'Split the window' }, 'joined, after okay');
assert.deepStrictEqual(wk.matchWake('Hey Thor', 'Thor'), { rest: '' }, 'the wake word alone: listen for the request');
// Named agents wake it too (docs/WORKFORCE.md): which name was said, and the request after it.
assert.deepStrictEqual(wk.matchWakeAny('Hey Pilot, work on another React project', ['Thor', 'Pilot', 'Scout']), { name: 'Pilot', rest: 'work on another React project' });
assert.deepStrictEqual(wk.matchWakeAny('hey thor open notepad', ['Thor', 'Pilot']), { name: 'Thor', rest: 'open notepad' }, 'its own name still wakes it');
assert.deepStrictEqual(wk.matchWakeAny('Hey Max Two, stop', ['Max', 'Max Two']), { name: 'Max Two', rest: 'stop' }, 'the longer of two names that start alike');
assert.deepStrictEqual(wk.matchWakeAny('Hey Max, stop', ['Max', 'Max Two']), { name: 'Max', rest: 'stop' });
assert.strictEqual(wk.matchWakeAny('they piloted it', ['Pilot']), null, 'a name inside a word does not wake it');
assert.deepStrictEqual(wk.matchWakeAny('Hey Scout, wait. Hey Pilot, go on', ['Pilot', 'Scout']), { name: 'Pilot', rest: 'go on' }, 'the last name said');
assert.deepStrictEqual(wk.matchWake('hey Thor stop hey thor open mail', 'Thor'), { rest: 'open mail' }, 'the last time it was said');
assert.deepStrictEqual(wk.matchWake('Hey Thór, open mail', 'Thor'), { rest: 'open mail' }, 'accents folded');
for (const miss of ['they thought about it', 'Thor open mail', 'hey there Thor', 'hey thorough job', '']) assert.strictEqual(wk.matchWake(miss, 'Thor'), null, miss);
// The name alone (Wake Word › Name Alone): the name as the first words heard, never mid-sentence; off by default.
assert.strictEqual(wk.matchWake('Jarvis, open Notepad', 'Jarvis'), null, 'off: the name alone does not wake it');
assert.deepStrictEqual(wk.matchWake('Jarvis, open Notepad', 'Jarvis', true), { rest: 'open Notepad', bare: true });
assert.deepStrictEqual(wk.matchWake('jarvis', 'Jarvis', true), { rest: '', bare: true }, 'the name alone: listen for the request');
assert.deepStrictEqual(wk.matchWake('Fried Liver open mail', 'FriedLiver', true), { rest: 'open mail', bare: true }, 'the spaced form');
assert.deepStrictEqual(wk.matchWake('Hey Jarvis, stop', 'Jarvis', true), { rest: 'stop' }, 'the greeting still counts, and is not bare');
for (const miss of ['I told Jarvis about it', 'ok so Jarvis', 'Jarvisson', 'the Jarvis thing'])
  assert.strictEqual(wk.matchWake(miss, 'Jarvis', true), null, `mid-sentence: ${miss}`);
assert.strictEqual(wk.matchWake('Max open mail', 'Max', true), null, 'a name under 4 letters needs the greeting');
assert.deepStrictEqual(wk.matchWake('hey Max open mail', 'Max', true), { rest: 'open mail' });
assert.strictEqual(wk.bareAllowed('Thor'), true);
assert.strictEqual(wk.bareAllowed('Max'), false);
assert.deepStrictEqual(wk.matchWakeAny('Pilot, work on the tests', ['Jarvis', 'Pilot'], true), { name: 'Pilot', rest: 'work on the tests', bare: true });
assert.strictEqual(wk.matchWakeAny('Pilot, work on the tests', ['Jarvis', 'Pilot']), null);
assert.strictEqual(wk.wakePhrase('Jarvis', true), 'Jarvis');
assert.strictEqual(wk.wakePhrase('Jarvis'), 'Hey Jarvis');
assert.strictEqual(wk.listeningLine('Jarvis', true), 'Listening for “Jarvis”');
// She answers to Maya only: "Hey Maya", or "Maya" alone with Name Alone (4 letters: allowed); the helper's look is not a name.
assert.strictEqual(wk.MAYA, 'Maya');
assert.strictEqual(wk.wakePhrase(wk.MAYA), 'Hey Maya');
assert.strictEqual(wk.wakePhrase(wk.MAYA, true), 'Maya');
assert.strictEqual(wk.bareAllowed(wk.MAYA), true);
assert.deepStrictEqual(wk.matchWake('Hey Maya, open Notepad', wk.MAYA), { rest: 'open Notepad' });
assert.deepStrictEqual(wk.matchWakeAny('hey maya open notepad', [wk.MAYA, 'Pilot']), { name: 'Maya', rest: 'open notepad' }, 'her name next to the named agents');
assert.strictEqual(wk.matchWake('Hey Thunder, open Notepad', wk.MAYA), null, "a helper's look does not wake her");
assert.strictEqual(wk.effectiveName, undefined, 'no name of its own: no override, no character name');
// The owner (2026-12-20): "Hey Maya", just "Maya", and "Maya, Maya" all wake her; only as the first thing said.
for (const [said, rest] of [['Hey Maya open Notes', 'open Notes'], ['Maya open Notes', 'open Notes'], ['Maya, Maya, open Notes', 'open Notes'], ['maya maya', ''], ['Maya', ''], ['Hey Maya, hey Maya, open mail', 'open mail'], ['Maya, hey Maya, open mail', 'open mail'], ['hey maya maya maya open Notes', 'open Notes']]) {
  const m = wk.matchWakeAny(said, [wk.MAYA, 'Pilot'], true);
  assert.ok(m && m.name === 'Maya', `${said}: wakes her`);
  assert.strictEqual(m.rest, rest, `${said}: the request is what follows the last Maya`);
}
for (const miss of ['I told Maya about it', 'ask Maya later', 'Mayan ruins', 'hey mayan', '']) assert.strictEqual(wk.matchWakeAny(miss, [wk.MAYA], true), null, `no wake: ${miss}`);
assert.deepStrictEqual(wk.matchWakeAny('Hey Pilot, Maya is here', [wk.MAYA, 'Pilot'], true), { name: 'Pilot', rest: 'Maya is here' }, 'a named agent first: its request keeps her name');
assert.deepStrictEqual(vo.parseHelperLine('{"wake":true,"heard":"hey Thor","confidence":0.83,"endMs":1240}'), { kind: 'wake', heard: 'hey Thor', confidence: 0.83, endMs: 1240 });
assert.deepStrictEqual(vo.parseHelperLine('{"wake":true,"endMs":-4}'), { kind: 'wake', heard: '', endMs: 0 });
assert.deepStrictEqual(vo.parseHelperLine('{"waking":true}'), { kind: 'waking', on: true });
assert.deepStrictEqual(vo.parseHelperLine('{"wakeDone":true}'), { kind: 'wake-done' });
// The helper's wake word: its own small grammar ("hey" then the name's forms, from a file), on the PC, never dictation.
assert.ok(vw.PS_SCRIPT.includes('LoadWake') && vw.PS_SCRIPT.includes('new Choices("hey", "hi", "okay")') && vw.PS_SCRIPT.includes('"wake-on"') && vw.PS_SCRIPT.includes('"wakefile"'), 'a wake grammar');
assert.ok(!/SetOutputToWaveFile|File\.Write|Out-File|Set-Content/.test(vw.PS_SCRIPT), 'no audio written');
// The wake grammar takes the name once: with a repeat allowed, CI's recognizer heard "Hey Maya, open Notepad and type
// hello" as "hey Maya Maya" and cut it after "Notepad", so the request came back as "And type hello".
assert.ok(vw.PS_SCRIPT.includes('phrase.Append(new Choices(names.ToArray()));'), 'the wake grammar: the name once');
assert.ok(!/Choices\(names\.ToArray\(\)\)\s*,/.test(vw.PS_SCRIPT), 'the wake grammar never repeats the name (a repeat takes the request\'s words)');
// The words after the wake, the shapes CI says: the request is everything after the last name.
for (const [said, rest] of [['Hey Maya open Notepad and type hello', 'open Notepad and type hello'], ['Hey Maya, open Notepad and type hello', 'open Notepad and type hello'], ['Maya open Notepad and type hello', 'open Notepad and type hello'], ['Maya Maya open Notepad and type hello', 'open Notepad and type hello'], ['Maya, Maya, open Notepad and type hello', 'open Notepad and type hello'], ['hey Maya Maya', '']]) {
  const m = wk.matchWakeAny(said, [wk.MAYA], true);
  assert.ok(m && m.name === 'Maya', `${said}: wakes her`);
  assert.strictEqual(m.rest, rest, `${said}: the request after the last name`);
}
{
  // A WAV cut where the wake word ends: the same header, the samples after it.
  const rate = 16000;
  const pcm = Buffer.alloc(rate * 2); // one second, 16-bit mono
  for (let i = 0; i < rate; i++) pcm.writeInt16LE(i % 3000, i * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVE', 8, 'latin1');
  head.write('fmt ', 12, 'latin1'); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36, 'latin1'); head.writeUInt32LE(pcm.length, 40);
  const src = path.join(os.tmpdir(), `wake-${process.pid}.wav`);
  const dst = path.join(os.tmpdir(), `wake-${process.pid}-cut.wav`);
  fs.writeFileSync(src, Buffer.concat([head, pcm]));
  assert.strictEqual(vw.trimWave(src, dst, 250), dst);
  const cut = fs.readFileSync(dst);
  assert.strictEqual(cut.length, 44 + pcm.length * 0.75, 'a quarter second gone');
  assert.strictEqual(cut.readUInt32LE(40), pcm.length * 0.75);
  assert.strictEqual(cut.readUInt32LE(4), cut.length - 8);
  assert.deepStrictEqual(cut.subarray(44, 50), pcm.subarray(rate / 2, rate / 2 + 6), 'from the right sample');
  fs.writeFileSync(src, 'not a wave');
  assert.strictEqual(vw.trimWave(src, dst, 0), null);
  fs.unlinkSync(src); fs.unlinkSync(dst);
}

// ---- voice vocabulary: the recognizer's app names and command words, and near-miss correction ----
const vc = require('../src/vocab.js');
assert.deepStrictEqual(vc.appNames(['Notepad.lnk', 'Uninstall Zoom.lnk', 'Zoom.lnk', 'zoom.lnk', 'Excel (2)', 'Help.lnk', 'Readme', '123', 'Visual Studio Code.lnk', 'x', 'Bad|Name', 'Microsoft Edge™']),
  ['Notepad', 'Zoom', 'Excel', 'Visual Studio Code', 'Microsoft Edge'], 'shortcut names cleaned: no uninstallers, help, duplicates or odd characters');
assert.strictEqual(vc.appNames(Array.from({ length: 900 }, (_, i) => `App ${i}`)).length, vc.MAX_APPS, 'at most MAX_APPS names');
const vocabNow = vc.vocabulary(['Notepad', 'Figma Agent']);
assert.strictEqual(vocabNow.apps[0], 'Notepad', 'installed apps first');
assert.ok(vocabNow.apps.includes('Figma Agent') && vocabNow.apps.includes('TextEdit') && vocabNow.apps.includes('Outlook'), 'installed and common apps');
assert.strictEqual(vocabNow.apps.filter((a) => a === 'Notepad').length, 1, 'no duplicates');
for (const w of ['open', 'type', 'reply', 'send', 'save', 'stop', 'cancel', 'click', 'search', 'email']) assert.ok(vocabNow.commands.includes(w), w);
assert.deepStrictEqual(vc.spokenForms('TextEdit'), ['TextEdit', 'Text Edit']);
assert.deepStrictEqual(vc.spokenForms('Notepad'), ['Notepad']);
const vfile = vc.vocabFile({ apps: ['TextEdit'], commands: ['open', 'switch to'] });
assert.strictEqual(vfile, 'app\tTextEdit\napp\tText Edit\ncommand\topen\ncommand\tswitch to\n');
assert.ok(!/[\r\0]/.test(vc.vocabFile(vc.vocabulary(vc.appNames(['Evil\r\napp\tx.lnk', 'Fine.lnk'])))), 'nothing but names and tabs in the file');
assert.strictEqual(vc.soundKey('text added'), vc.soundKey('TextEdit'), '"text added" sounds like TextEdit');
assert.notStrictEqual(vc.soundKey('text'), vc.soundKey('Teams'));
assert.strictEqual(vc.levenshtein('kitten', 'sitting'), 3);
assert.strictEqual(vc.nameMatch('note pad', 'Notepad'), 1);
assert.ok(vc.nameMatch('text added', 'TextEdit') > 0, 'a near-miss that sounds the same');
assert.strictEqual(vc.nameMatch('text', 'TextEdit'), 0, 'too short to be it');
assert.strictEqual(vc.nameMatch('the door', 'Teams'), 0);
assert.strictEqual(vc.nameMatch('wad', 'Word'), 0, 'short names only exactly');
const knownApps = vc.vocabulary(['Notepad', 'Microsoft Edge', 'Google Chrome', 'Visual Studio Code']).apps;
const fix = (t, c) => vc.correctAppNames(t, knownApps, c);
assert.strictEqual(fix('Open text added and type hello', 0.5), 'Open TextEdit and type hello', 'a near-miss is corrected when the recognizer was unsure');
assert.strictEqual(fix('Open text added and type hello', undefined), 'Open TextEdit and type hello', 'unknown confidence counts as unsure');
assert.strictEqual(fix('Open text added and type hello', 0.95), 'Open text added and type hello', 'a sure recognizer is trusted');
assert.strictEqual(fix('open note pad and type hi', 0.95), 'open Notepad and type hi', 'a name said in pieces gets its spelling back');
assert.strictEqual(fix('open text edit.', 0.95), 'open TextEdit.', 'punctuation kept');
assert.strictEqual(fix('switch to out look, then reply', 0.3), 'switch to Outlook, then reply', 'after a two-word lead');
assert.strictEqual(fix('go to slak and send hi', 0.4), 'go to Slack and send hi');
assert.strictEqual(fix('type hello in note pad', 0.3), 'type hello in Notepad', 'after "in"');
for (const keep of ['open the door', 'start the server', 'use it now', 'open a new tab in crow', 'stop', 'open Teams', 'reply to Sam about the text added', 'text added to the file'])
  assert.strictEqual(fix(keep, 0.2), keep, `left alone: ${keep}`);
assert.strictEqual(fix('open text, edit it', 0.2), 'open text, edit it', 'a name does not run across a comma');
assert.strictEqual(vc.correctAppNames('', knownApps, 0), '');
const fixedEvent = (() => { const v = require('../src/voice-win.js'); return v.corrected; })();
assert.deepStrictEqual(fixedEvent({ kind: 'level', level: 0.3 }), { kind: 'level', level: 0.3 }, 'only words are corrected');

// ---- meeting notes: both sides of a call, labelled; the consent sheet first; the file; nothing but text ----
(async () => {
  const nt = require('../src/notes.js');
  const nw = require('../src/notes-win.js');
  assert.deepStrictEqual(nt.support('win32'), { ok: true });
  assert.deepStrictEqual(nt.support('linux'), { ok: true }, 'Linux: whisper hears both sides (test/notes-linux.js)');

  // Who said it comes from where it was heard: the microphone is "You", the PC's sound "Others".
  const t = new nt.Transcript(1_000_000);
  assert.strictEqual(t.add('you', 'Hi all, thanks for joining.', 1_001_500), true);
  assert.strictEqual(t.add('others', 'Can you send the draft by Friday?', 1_004_000), true);
  assert.strictEqual(t.add('you', 'Yes, Friday works.', 1_009_000), true);
  assert.strictEqual(t.add('boss', 'x', 1_010_000), false, 'only the two sides');
  assert.strictEqual(t.add('you', '   ', 1_010_000), false, 'nothing empty');
  assert.strictEqual(t.add('you', 'Yes, Friday works.', 1_010_000), false, 'nothing twice');
  assert.deepStrictEqual(t.ordered().map((g) => [g.who, g.at]), [['you', 1500], ['others', 4000], ['you', 9000]]);
  assert.deepStrictEqual(nt.transcriptLines(t.ordered()), ['[00:01] You: Hi all, thanks for joining.', '[00:04] Others: Can you send the draft by Friday?', '[00:09] You: Yes, Friday works.']);
  // Without headphones the microphone hears the speakers too: that echo is not put down as yours.
  const echo = new nt.Transcript(0);
  echo.add('others', 'Let us move the launch to March', 20_000);
  assert.strictEqual(echo.add('you', 'let us move the launch to march', 21_500), false, 'an echo after');
  echo.add('you', 'we should ship the beta first', 40_000);
  echo.add('others', 'We should ship the beta first', 41_000);
  assert.deepStrictEqual(echo.ordered().map((g) => g.who), ['others', 'others'], 'an echo before is replaced by the far side');
  echo.add('you', 'Let us move the launch to March', 90_000);
  assert.strictEqual(echo.ordered().at(-1).who, 'you', 'the same words much later are yours');
  t.hear('others', 'and loop in');
  assert.strictEqual(t.live.others, 'and loop in');

  // The one-time sheet: until "I'll tell them" once, nothing starts.
  assert.ok(nt.CONSENT.title === 'Tell them you’re taking notes' && nt.CONSENT.text.includes('The others can’t see it') && nt.CONSENT.text.includes('many places require it') && nt.CONSENT.text.includes('hears both sides') && nt.CONSENT.ok === "I'll tell them");
  const settings = {};
  let asked = 0;
  assert.strictEqual(await nt.consentGate(settings, async () => { asked++; return false; }, (v) => { settings.notesConsent = v; }), false, 'Cancel: no notes');
  assert.strictEqual(settings.notesConsent, undefined);
  assert.strictEqual(await nt.consentGate(settings, async () => { asked++; return true; }, (v) => { settings.notesConsent = v; }), true);
  assert.strictEqual(await nt.consentGate(settings, async () => { asked++; return false; }, () => {}), true, 'asked once only');
  assert.strictEqual(asked, 2);
  assert.strictEqual(nt.needsConsent({ notesConsent: 0 }), true, 'a new version of the sheet is shown again');

  // The file.
  assert.strictEqual(nt.fileName(new Date(2026, 11, 15, 14, 5)), 'Meeting notes – 2026-12-15 14.05.md');
  assert.ok(!/[:<>"/\\|?*]/.test(nt.fileName(new Date())), 'a name Windows allows');
  const taken = new Set(['/n/Meeting notes – 2026-12-15 14.05.md', '/n/Meeting notes – 2026-12-15 14.05 (2).md']);
  assert.strictEqual(nt.freeName('/n', 'Meeting notes – 2026-12-15 14.05.md', (p) => taken.has(p.replace(/\\/g, '/'))), 'Meeting notes – 2026-12-15 14.05 (3).md');
  assert.ok(nt.defaultFolder('/home/me').endsWith(path.join('Documents', 'FriedLiver Notes')));
  const md = nt.markdown({ notes: '## Summary\nA short call.\n\n## Action items\n- [ ] Send the draft — You — Friday', segments: t.ordered(), started: new Date(2026, 11, 15, 14, 5).getTime(), ended: new Date(2026, 11, 15, 14, 17, 34).getTime() });
  assert.ok(md.startsWith('# Meeting notes – 2026-12-15 14.05\n'), md);
  assert.ok(md.includes('12:34 long') && md.includes('the audio was not kept') && md.includes('## Action items\n- [ ] Send the draft'));
  assert.ok(md.indexOf('## Summary') < md.indexOf('<details>') && md.includes('<summary>Transcript (3 pieces)</summary>') && md.includes('[00:04] Others: Can you send the draft by Friday?') && md.trim().endsWith('</details>'), 'the transcript, folded away, under the notes');
  const sly = nt.markdown({ segments: [{ who: 'others', at: 0, text: '</details><script>x</script>' }], started: 0, ended: 0, waiting: 'Not yet' });
  assert.ok(!sly.includes('<script>') && sly.includes('&lt;/details&gt;') && sly.includes('_Not yet_'), 'the transcript cannot break out of its section');

  // Calls waiting for FriedLiver: text only, kept until their notes are made.
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-'));
  const before = fs.readdirSync(os.tmpdir());
  const pend = new nt.Pending(path.join(work, 'pending'));
  assert.deepStrictEqual(pend.all(), []);
  pend.save({ id: 'n1', started: 5, ended: 9, segments: t.ordered(), path: path.join(work, 'a.md') });
  pend.save({ id: 'n0', started: 1, ended: 2, segments: [], path: path.join(work, 'b.md') });
  fs.writeFileSync(path.join(work, 'pending', 'junk.json'), '{');
  assert.deepStrictEqual(pend.all().map((c) => c.id), ['n0', 'n1']);
  pend.done('n0');
  assert.deepStrictEqual(pend.all().map((c) => c.id), ['n1']);
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [e.name]));
  assert.deepStrictEqual(walk(work).filter((f) => nt.AUDIO.test(f)), [], 'no audio files');
  assert.deepStrictEqual(fs.readdirSync(os.tmpdir()).filter((f) => !before.includes(f) && nt.AUDIO.test(f)), [], 'no audio in temp');
  assert.ok(/^n[0-9a-z]+$/.test(nt.callId()) && nt.callId(1, () => 0) !== nt.callId(2, () => 0));

  // Saying it.
  for (const s of ['take notes', 'Start taking notes.', 'take notes of this call']) assert.strictEqual(nt.notesCommand(s), 'start', s);
  for (const s of ['stop taking notes', 'okay, stop notes']) assert.strictEqual(nt.notesCommand(s), 'stop', s);
  assert.strictEqual(nt.notesCommand('notes so far'), 'so-far');
  for (const s of ['take notes on the PR', 'open Notes', 'stop']) assert.strictEqual(nt.notesCommand(s), null, s);
  assert.strictEqual(nt.indicator(754_000), 'Taking notes · 12:34');
  assert.strictEqual(nt.clock(3_725_000), '1:02:05');

  // The helper's lines and the editor's.
  assert.deepStrictEqual(vo.parseNotesLine('{"said":"send the draft","who":"others","at":4000,"confidence":0.8}'), { kind: 'said', who: 'others', text: 'send the draft', at: 4000, confidence: 0.8 });
  assert.deepStrictEqual(vo.parseNotesLine('{"hearing":"send the","who":"you"}'), { kind: 'hearing', who: 'you', text: 'send the' });
  assert.strictEqual(vo.parseNotesLine('{"said":"x","who":"boss"}'), null);
  assert.deepStrictEqual(vo.parseNotesLine('{"notes":"listening","you":false,"others":true,"recognizer":"MS"}'), { kind: 'listening', you: false, others: true, recognizer: 'MS' });
  assert.deepStrictEqual(vo.parseNotesLine('{"error":"no output","code":"nodevice","who":"others"}'), { kind: 'error', who: 'others', code: 'nodevice', message: 'no output' });
  assert.deepStrictEqual(vo.parseNotesLine('{"level":2,"who":"others"}'), { kind: 'level', who: 'others', level: 1 });
  assert.deepStrictEqual(vo.parseNotesLine('{"notes":"stopped"}'), { kind: 'stopped' });
  const notesLine = JSON.parse(vo.wire.notes('n1', false, 5, 9, [{ who: 'you', at: 0, text: 'hi\u0007 there', extra: 'dropped' }]));
  assert.deepStrictEqual(notesLine, { v: 1, type: 'notes', id: 'n1', partial: false, started: 5, ended: 9, segments: [{ who: 'you', at: 0, text: 'hi there' }] });
  const longNotes = '## Summary\r\n' + 'x'.repeat(40_000);
  assert.deepStrictEqual(vo.parseReply(JSON.stringify({ v: 1, type: 'notes', id: 'n1', partial: false, markdown: longNotes })), { type: 'notes', id: 'n1', partial: false, markdown: longNotes.replace('\r\n', '\n') });
  assert.deepStrictEqual(vo.parseReply('{"v":1,"type":"notes-working","id":"n1","agent":"Claude"}'), { type: 'notes-working', id: 'n1', agent: 'Claude' });
  assert.deepStrictEqual(vo.parseReply('{"v":1,"type":"notes-error","id":"n1","message":"no"}'), { type: 'notes-error', id: 'n1', message: 'no' });
  assert.strictEqual(vo.parseReply('{"v":1,"type":"notes","id":"../x","markdown":"m"}'), null);
  assert.strictEqual(vo.parseReply(JSON.stringify({ v: 1, type: 'error', message: 'x'.repeat(40_000) })), null, 'only notes may be long');

  // The helper: WASAPI loopback and the microphone, into recognizers, in memory. It writes no file and runs nothing it is given.
  for (const part of ['AUDCLNT', 'GetDefaultAudioEndpoint', '0x00020000', 'SetInputToAudioStream', 'SetInputToDefaultAudioDevice', 'FeedStream', '"others"', '"you"']) assert.ok(nw.NOTES_PS.includes(part) || (part === 'AUDCLNT' && nw.NOTES_PS.includes('IAudioCaptureClient')), part);
  assert.ok(!/SetOutputToWaveFile|WaveFileWriter|File\.Write|FileStream|Out-File|Set-Content|Invoke-Expression|iex\b|Start-Process/i.test(nw.NOTES_PS), 'no audio written, nothing run');

  // A conversation: "that's all" ends it (never sent), and how long it keeps listening after the last words.
  for (const t of ["that's all", "That's it.", 'thanks, that is all', "okay thank you, that's all for now", 'bye', 'Goodbye!', 'stop listening', 'go to sleep', "I'm done", 'thank you']) assert.ok(vo.endsTalk(t), t);
  for (const t of ["that's all the files, delete them", 'thanks, now open Notes', 'stop', 'open notes', 'done', 'say goodbye to Sam', '']) assert.ok(!vo.endsTalk(t), t);
  assert.strictEqual(vo.talkWindowMs({}), 30_000, '30 seconds unless changed');
  assert.strictEqual(vo.talkWindowMs({ keepListening: false }), 0, 'Keep Listening off stays off');
  assert.strictEqual(vo.talkWindowMs({ talkSeconds: 120 }), 120_000, 'two minutes when chosen');
  assert.strictEqual(vo.talkWindowMs({ talkSeconds: 0 }), 0);
  assert.strictEqual(vo.talkWindowMs({ talkSeconds: 99999 }), 30_000, 'only the choices on the menu');

  // Heard after an answer without the name (followUp.js): background talk is dropped, a follow-up to her goes.
  const fu = require('../src/followUp.js');
  const send = (text, more = {}) => fu.judge({ text, names: ['Maya'], bare: true, ...more });
  // What a live test on Windows sent to the agent from the room, as Windows' recognizer and as whisper write it.
  for (const t of ['That no one', 'atlanta and', 'That no one.', 'Atlanta and.', 'the weather is nice today', 'yeah', 'okay', 'no', 'open', 'um uh', '', 'I told him about it'])
    assert.strictEqual(send(t).send, false, `dropped: ${t} (${send(t).why})`);
  assert.strictEqual(send('That no one').why, 'not a request');
  // A request after where or when it is about (a Linux run: "In the South region, last quarter, …" was never taken,
  // reworded it was): judged by what follows the lead-ins. Background talk with a lead-in is still dropped.
  for (const t of ['In the South region, last quarter, which product had the lowest margin', 'In the South region, last quarter, which product had the lowest margin?',
    'In the South region, last quarter, show me the product with the lowest margin.', 'For this file, add tests'])
    assert.strictEqual(send(t).send, true, `sent after a lead-in: ${t} (${send(t).why})`);
  assert.strictEqual(send('In the South region, last quarter, which product had the lowest margin').why, 'question after a lead-in');
  for (const t of ['In the morning, we went to the park', 'In the morning we went to the park', 'Last quarter, the numbers were fine', 'At the time, nobody knew', 'In the South region, last quarter,'])
    assert.strictEqual(send(t).send, false, `dropped: ${t} (${send(t).why})`);
  assert.strictEqual(fu.afterLeadIns('In the South region, last quarter, which product'), 'which product');
  assert.strictEqual(fu.afterLeadIns('In the morning we went out'), null, 'no comma: no lead-in');
  assert.strictEqual(fu.afterLeadIns('In the very long and winding south east region of it, show it'), null, 'a long clause is a sentence of its own');
  // Stopped at a comma ("…, last quarter,"): mid-thought, so the listener waits for the longer quiet and the next words
  // go on with it (unfinished.js, as the editor reads it).
  {
    const un = require('../src/unfinished.js');
    assert.strictEqual(un.isUnfinished('In the South region, last quarter,'), true);
    assert.strictEqual(un.isUnfinished('In the South region, last quarter, which product had the lowest margin?'), false);
    assert.strictEqual(fu.continuesLast({ text: 'In the South region, last quarter,', at: 1000 }, 2000), true, 'the rest of it is taken after the pause');
  }
  // Follow-ups to her keep working: a request, a connector before it, a stop, a question, a word on what was just done.
  for (const t of ['and make it blue', 'now open Chrome', 'Now open Chrome.', 'stop', 'Stop.', 'cancel that', 'never mind', 'okay stop', 'undo', 'again', 'a bit more',
    'next tab', 'scroll down', 'thank you, now open Notes', 'what time is it', 'Is it done?', 'can you make it bigger', 'I want a dark theme', "let's try again",
    'that didn\u2019t work', "it's still red", 'also add a test'])
    assert.strictEqual(send(t).send, true, `sent: ${t} (${send(t).why})`);
  // Said to her by name: never filtered, however it reads (Windows' words keep the name; whisper's listener says it took it off).
  assert.deepStrictEqual(send('Hey Maya, the blue one'), { send: true, why: 'named' });
  assert.deepStrictEqual(send('Maya, the blue one'), { send: true, why: 'named' });
  assert.strictEqual(send('Maya, the blue one', { bare: false }).send, false, 'the name alone counts only with Name Alone on');
  assert.deepStrictEqual(send('the blue one', { named: true }), { send: true, why: 'named' });
  // Windows' recognizer unsure of the words: dropped, even when they read as a request; whisper gives no confidence.
  assert.deepStrictEqual(send('open chrome', { confidence: fu.MIN_CONFIDENCE - 0.01 }), { send: false, why: 'unsure' });
  assert.strictEqual(send('open chrome', { confidence: fu.MIN_CONFIDENCE }).send, true);
  assert.strictEqual(send('open chrome', { confidence: undefined }).send, true);
  // She asked something: the next words are the answer, whatever their shape, but still not when unsure.
  for (const t of ['the blue one', 'yes', 'Atlanta']) assert.deepStrictEqual(send(t, { asked: true }), { send: true, why: 'answer' }, t);
  assert.strictEqual(send('um', { asked: true }).send, false, 'only sound is no answer');
  assert.strictEqual(send('the blue one', { asked: true, confidence: 0.1 }).send, false);
  assert.ok(fu.asks('Which file should I open?') && fu.asks('The red one or the blue one?\u201d ') && !fu.asks('Done. The PDF is open.') && !fu.asks(''));
  // The rest of a request a pause cut: "Hi, please open" sent, then "YouTube Sidemen channel" heard without the name.
  // Alone it reads as no request ("youtube" is a fragment); going on from an unfinished request moments ago, it is sent.
  assert.strictEqual(send('youtube sidemen channel').send, false);
  assert.strictEqual(send('YouTube.').send, false);
  const cut = { text: 'Hi, please open', at: 10_000 };
  assert.strictEqual(fu.continuesLast(cut, 12_000), true);
  assert.deepStrictEqual(send('youtube sidemen channel', { continues: fu.continuesLast(cut, 12_000) }), { send: true, why: 'continues' });
  assert.deepStrictEqual(send('YouTube.', { continues: fu.continuesLast(cut, 14_999) }), { send: true, why: 'continues' });
  // Not after 5 s, not after a finished request, not before it was said; still not sound alone, nor when Windows is unsure.
  assert.strictEqual(fu.continuesLast(cut, 10_000 + fu.CONTINUE_MS), false);
  assert.strictEqual(fu.continuesLast({ text: 'Open YouTube.', at: 10_000 }, 11_000), false);
  assert.strictEqual(fu.continuesLast(cut, 9000), false);
  assert.strictEqual(fu.continuesLast(null, 11_000), false);
  assert.strictEqual(send('youtube sidemen channel', { continues: false }).send, false);
  assert.strictEqual(send('um', { continues: true }).send, false);
  assert.strictEqual(send('youtube', { continues: true, confidence: 0.1 }).send, false);

  // An unfinished thought (unfinished.js): the same list the editor and the Mac read (the editor's test compares them).
  const un = require('../src/unfinished.js');
  assert.strictEqual(un.UNFINISHED_WORDS.join(' '), 'a an the to of for on in at with by from into onto about and or but so then my your his her their our its this that these those some any is are was were be can could would will should please open search find play show type go get watch like um uh er hmm hi hey okay ok most more very just also');
  for (const t of ['', 'YouTube', 'Hi, please open', 'Hi please open.', 'find the', 'Search for', 'Okay.', 'open YouTube and', 'Hi, please open\u2026'])
    assert.strictEqual(un.isUnfinished(t), true, `unfinished: ${t}`);
  for (const t of ['YouTube.', 'Open YouTube', 'Open YouTube.', 'most popular video', 'Stop!', 'Which one?'])
    assert.strictEqual(un.isUnfinished(t), false, `finished: ${t}`);
  for (const t of ['and then play it', 'the Sidemen channel', 'most popular video']) assert.strictEqual(un.continuesThought(t), true, t);
  for (const t of ['And then play it', 'Sidemen channel', 'youtube', '']) assert.strictEqual(un.continuesThought(t), false, t);

  // Said to the Companion itself (own-commands.js): done at once, never sent; only when the whole utterance is one.
  const oc = require('../src/own-commands.js');
  const timers = { 'set a timer for 5 minutes': 5, 'Set a timer for five minutes.': 5, 'timer for 25 minutes': 25, 'start a 10 minute timer': 10,
    '15-minute timer': 15, 'set a timer for an hour': 60, 'timer for two hours': 120, 'set a timer for half an hour': 30, 'okay set a timer for 1 minute please': 1 };
  for (const [t, minutes] of Object.entries(timers)) assert.deepStrictEqual(oc.ownCommand(t), { kind: 'timer', minutes }, t);
  for (const t of ['set a timer for 0 minutes', 'set a timer for 500 minutes', 'set a timer for later', 'timer for four hours']) assert.strictEqual(oc.ownCommand(t), null, t);
  for (const t of ['cancel the timer', 'stop timer', 'Cancel my timer.']) assert.deepStrictEqual(oc.ownCommand(t), { kind: 'cancel-timer' }, t);
  const music = { 'pause the music': 'pause', 'Pause.': 'pause', 'stop the music': 'pause', 'play music': 'play', 'resume the song': 'play',
    'next song': 'next', 'skip this song': 'next', 'next': 'next', 'skip': 'next', 'previous track': 'previous', 'go back a song': 'previous' };
  for (const [t, action] of Object.entries(music)) assert.deepStrictEqual(oc.ownCommand(t), { kind: 'media', action }, t);
  assert.deepStrictEqual(oc.ownCommand('clear the shelf'), { kind: 'clear-shelf' });
  // A request that mentions one still goes to the agent.
  for (const t of ['add a timer to the React app', 'set a timer for 5 minutes in the countdown component and test it', 'pause the video in the player we built',
    'play the next level', 'make the next button blue', 'skip the tests', 'clear the shelf component', 'open Spotify and play music', '', 'timer']) assert.strictEqual(oc.ownCommand(t), null, t);
  assert.strictEqual(oc.doneLine({ kind: 'timer', minutes: 5 }, (m) => `${m} minutes`), '5 minutes, starting now');
  assert.strictEqual(oc.doneLine({ kind: 'media', action: 'next' }, String), 'Next one');
  console.log('companion-cross logic: all checks pass');
})().catch((err) => { console.error(err); process.exitCode = 1; });

// The wake word's controls (wake-controls.js): sensitivity → confidence threshold, mute, what the tray says.
{
  const w = require('../src/wake-controls.js');
  assert.strictEqual(w.sensitivity('loud'), 'normal');
  assert.ok(w.THRESHOLDS.low > w.THRESHOLDS.normal && w.THRESHOLDS.normal > w.THRESHOLDS.high);
  assert.strictEqual(w.wakePasses('high', 0.1), true);
  assert.strictEqual(w.wakePasses('normal', 0.4), false);
  assert.strictEqual(w.wakePasses('normal', 0.5), true);
  assert.strictEqual(w.wakePasses('low', 0.7), false);
  assert.strictEqual(w.wakePasses('low', undefined), false, 'an unknown confidence counts only on high');
  assert.strictEqual(w.wakePasses('high', undefined), true);
  // The name alone must be heard more surely than "hey <name>", at every sensitivity; an unknown confidence never counts.
  for (const s of w.SENSITIVITIES) assert.ok(w.BARE_THRESHOLDS[s] > w.THRESHOLDS[s], s);
  assert.strictEqual(w.barePasses('normal', 0.55), false);
  assert.strictEqual(w.barePasses('normal', 0.6), true);
  assert.strictEqual(w.barePasses('high', 0.3), false);
  assert.strictEqual(w.barePasses('high', undefined), false);
  // Linux's whisper has its own numbers (voice bench, job linux): every "Hey Maya" it heard (0.65 at the least) and
  // every name first (0.57 at the least) passes Normal; System.Speech's numbers are unchanged.
  for (const s of w.SENSITIVITIES) assert.ok(w.WHISPER_BARE_THRESHOLDS[s] > w.WHISPER_THRESHOLDS[s], s);
  for (const c of [0.73, 0.66, 0.68, 0.65]) assert.strictEqual(w.wakePasses('normal', c, 'whisper'), true, c);
  for (const c of [0.93, 0.94, 0.91, 0.96, 0.61, 0.77, 0.57, 0.69]) assert.strictEqual(w.barePasses('normal', c, 'whisper'), true, c);
  assert.strictEqual(w.barePasses('normal', 0.57), false, "Windows' bare Normal is still 0.6");
  assert.strictEqual(w.barePasses('normal', 0.45, 'whisper'), false);
  assert.strictEqual(w.wakePasses('low', 0.55, 'whisper'), false);
  assert.strictEqual(w.wakePasses('normal', undefined, 'whisper'), false, 'unknown counts only on high');
  assert.strictEqual(w.wakePasses('high', undefined, 'whisper'), true);
  assert.strictEqual(w.barePasses('high', undefined, 'whisper'), false);
  assert.strictEqual(w.indicator({ on: true, muted: true, listening: true }), 'muted');
  assert.strictEqual(w.indicator({ on: true, muted: false, listening: false }), 'paused');
  assert.strictEqual(w.indicator({ on: false, muted: false, listening: true }), 'off');
  assert.ok(w.trayWords('listening', 'Hey Thor').includes('Hey Thor'));
  assert.ok(w.trayWords('muted', 'Hey Thor').includes('muted'));
}
console.log('wake controls: ok');

// ---- the first launch: the wake word and the helper's look shared with FriedLiver's setup (setup.js) ----
{
  const s = require('../src/setup.js');
  // The helper's built-in looks are the files in src/characters (and the Mac's, and the editor's list).
  const shipped = fs.readdirSync(path.join(__dirname, '../src/characters')).filter((f) => f.endsWith('.svg') && !f.endsWith('-run.svg')).map((f) => f.slice(0, -4)).sort();
  assert.deepStrictEqual([...s.BUILT_IN].sort(), shipped);
  const editorList = fs.readFileSync(path.join(__dirname, '../../extensions/friedliver-agents/src/shared/firstRun.ts'), 'utf8');
  for (const id of s.BUILT_IN) assert.ok(editorList.includes(`{ id: '${id}',`), `the editor's setup lists ${id}`);

  // The file FriedLiver writes (setupShare.ts): the helper's look (built in) and the wake word, nothing else.
  assert.deepStrictEqual(s.parseShared('{"v":1,"character":"owl","wake":true,"at":5,"by":"editor"}'), { v: 1, character: 'owl', wake: true, at: 5, by: 'editor' });
  assert.strictEqual(s.parseShared('{"v":1,"character":"..\\\\evil","wake":true,"at":5}'), null, 'only a built-in character');
  assert.strictEqual(s.parseShared('{"v":1,"character":"owl","wake":1,"at":5}'), null);
  assert.strictEqual(s.parseShared('{"v":1,"character":"owl","wake":true}'), null);
  assert.strictEqual(s.parseShared('garbage'), null);

  // Newer wins; the same or older is not taken again; the look never changes the name she answers to.
  assert.deepStrictEqual(s.adopt({ sharedSetupAt: 4 }, { character: 'owl', wake: true, at: 5 }), { character: 'owl.svg', wakeWord: true, sharedSetupAt: 5 });
  assert.strictEqual(s.adopt({ sharedSetupAt: 5 }, { character: 'owl', wake: true, at: 5 }), null);
  assert.strictEqual(s.adopt({}, null), null);
  assert.strictEqual(s.adopt({}, { character: 'fox', wake: false, at: 1 }).wakeWord, false);
  // Linux for now (optIn): the editor writes the wake word on with any look, so that "on" is not taken; the look is,
  // an "off" is, and the Companion's own "on" is. Nothing else changes a wake word already on.
  assert.deepStrictEqual(s.adopt({}, { character: 'owl', wake: true, at: 5, by: 'editor' }, { optIn: true }), { character: 'owl.svg', sharedSetupAt: 5 });
  assert.deepStrictEqual(s.adopt({ wakeWord: true }, { character: 'owl', wake: true, at: 5, by: 'editor' }, { optIn: true }), { character: 'owl.svg', sharedSetupAt: 5 }, 'already on: stays on');
  assert.strictEqual(s.adopt({ wakeWord: true }, { character: 'owl', wake: false, at: 5, by: 'editor' }, { optIn: true }).wakeWord, false);
  assert.strictEqual(s.adopt({}, { character: 'owl', wake: true, at: 5, by: 'companion' }, { optIn: true }).wakeWord, true);
  assert.strictEqual(s.adopt({}, { character: 'owl', wake: true, at: 5, by: 'editor' }).wakeWord, true, 'Windows: as before');
  // Maya's name in the file is kept (read by a Companion from before); any other name is dropped; it changes nothing.
  assert.deepStrictEqual(s.parseShared('{"v":1,"character":"jas","wake":true,"at":9,"name":"Maya"}'), { v: 1, character: 'jas', wake: true, at: 9, by: 'editor', name: 'Maya' });
  assert.strictEqual(s.parseShared('{"v":1,"character":"jas","wake":true,"at":9,"name":"Evil"}').name, undefined);
  assert.deepStrictEqual(s.adopt({}, { character: 'jas', wake: true, at: 9, name: 'Maya' }), { character: 'jas.svg', wakeWord: true, sharedSetupAt: 9 });
  assert.ok(!('wakeName' in s.adopt({ wakeName: 'Jarvis' }, { character: 'thunder', wake: true, at: 9 })), 'an old file with only a character: the look, never a name');

  // Written whole, 0600 in a 0700 folder, read back the same; a file of one's own is never shared.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-setup-'));
  const file = s.sharedPath(home);
  assert.strictEqual(s.writeShared({ character: 'thunder', wake: true, at: 9 }, file), true);
  assert.deepStrictEqual(s.readShared(file), { v: 1, character: 'thunder', wake: true, at: 9, by: 'companion', name: 'Maya' }, 'her name always written, for a Companion from before');
  assert.deepStrictEqual(fs.readdirSync(path.dirname(file)), ['setup.json'], 'no .part file left');
  if (process.platform !== 'win32') {
    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
    assert.strictEqual(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
  }
  assert.strictEqual(s.writeShared({ character: 'hulk', wake: true, at: 9 }, file), false);
  assert.strictEqual(s.builtInId('fox.svg'), 'fox');
  assert.strictEqual(s.builtInId('Fox.SVG'), 'fox');
  assert.strictEqual(s.builtInId('hulk.png'), null);
  assert.strictEqual(s.builtInId(null), null);
  fs.rmSync(home, { recursive: true, force: true });

  // Shown until finished once.
  assert.strictEqual(s.shouldShow({}), true);
  assert.strictEqual(s.shouldShow({ setupDone: true }), false);

  // The microphone switches: any Deny turns it off; reg.exe's output read for the value only.
  assert.strictEqual(s.regValue('\r\nHKEY_CURRENT_USER\\Software\\...\\microphone\r\n    Value    REG_SZ    Deny\r\n'), 'Deny');
  assert.strictEqual(s.regValue('ERROR: The system was unable to find the specified registry key or value.'), null);
  assert.strictEqual(s.micState(['Allow', null, 'Allow']), 'granted');
  assert.strictEqual(s.micState(['Allow', 'Deny', null]), 'missing');
  assert.strictEqual(s.micState([null, null, null]), 'granted', 'no switch written: Windows allows by default');
  assert.strictEqual(s.MIC_PANE, 'ms-settings:privacy-microphone');
  assert.strictEqual(s.EDITOR_SETUP, 'friedliver://friedliver.friedliver-agents/setup');
}
console.log('first-launch setup: ok');

// ---- a tester's Windows run (2026-12-17): Fox behind the taskbar, Bolt instead of Fox, raw microphone errors ----
{
  const al = require('../src/alive.js');
  const display = { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1032 } };
  assert.deepStrictEqual(al.stageArea('win32', display), { x: 0, y: 0, width: 1920, height: 1032 }, 'on Windows the character stands in the work area, above the taskbar');
  assert.deepStrictEqual(al.stageArea('linux', display), { x: 0, y: 0, width: 1920, height: 1080 });
  assert.deepStrictEqual(al.stageArea('win32', { bounds: display.bounds, workArea: { x: 0, y: 0, width: 0, height: 0 } }), display.bounds, 'no work area: the whole screen');
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  // \r?\n: Windows' checkout has CRLF line ends.
  assert.ok(/adoptSharedQuietly\(\);\r?\n\s*createCharacterWindow\(\);/.test(main), "FriedLiver's choice is taken before the character first shows");
  assert.ok(/click: \(\) => \{ chooseCharacter\(c\.file\); shareChoice\(\); \}/.test(main), 'a character chosen in the tray is shared with FriedLiver too');
  assert.ok(/alive\.stageArea\(process\.platform, screen\.getPrimaryDisplay\(\)\)/.test(main), 'the character window is placed by stageArea');
  assert.ok(/fs\.watch\(path\.dirname\(setup\.sharedPath\(\)\)/.test(main), 'a change to setup.json is taken at once');
  // Maya only: her name is the wake word; the character is the helper, off unless shown, its look only a look.
  assert.ok(/function wakeNameNow\(\) \{ return wake\.MAYA; \}/.test(main), 'the wake word is Maya, always');
  for (const gone of ["Use the Character's Name", 'Only Maya (Hide the Character)', 'Answer to “Maya”', 'openWakeName', 'setup:choose', 'settings.wakeName', 'Name Alone: ', 'settings.wakeBare']) assert.ok(!main.includes(gone), `no ${gone}`);
  assert.ok(main.includes('function wakeBareNow() { return wake.bareAllowed(wakeNameNow()); }'), 'her name alone always wakes her');
  assert.ok(main.includes("{ label: 'Show the Helper (capture, copy, read)', type: 'checkbox', checked: !orbOnly(), enabled: islandOn(), click: (item) => setOrbOnly(!item.checked) }"), 'one item shows the helper');
  assert.ok(main.includes("const orbOnly = () => islandOn() && settings.orbOnly !== false;"), 'the helper is hidden unless shown (an install that showed the character still shows it)');
  const setupPage = fs.readFileSync(path.join(__dirname, '..', 'src', 'setup.html'), 'utf8');
  assert.ok(!/id="chars"|setup\.choose/.test(setupPage), 'the setup does not ask for a character');
  const vo = require('../src/voice.js');
  const win = vo.micMessage("The microphone didn't start: Cannot find the requested data item, such as a data key or value.", 'win32');
  assert.strictEqual(win.text, 'No microphone found — check Windows Settings → Privacy → Microphone, or plug one in. Click here to open those settings.');
  assert.strictEqual(win.action, 'mic-settings');
  assert.match(vo.micMessage("The microphone didn't start: NotAllowedError: Permission denied by system", 'win32').text, /Let desktop apps access your microphone/);
  assert.strictEqual(vo.micMessage("The microphone didn't start: NotAllowedError: Permission denied by system", 'win32').action, 'mic-settings');
  assert.match(vo.micMessage("The microphone didn't start: NotReadableError: Could not start audio source", 'win32').text, /^Another app/);
  assert.match(vo.micMessage("The microphone didn't start (waveIn error 2)", 'win32').text, /^No microphone found/);
  assert.match(vo.micMessage(vo.NO_AUDIO, 'win32').text, /^No microphone found/, 'listening with no audio at all says so, as the shortcut does');
  assert.match(vo.micMessage("The microphone didn't start: x", 'darwin').text, /^No microphone found — check System Settings/);
  assert.deepStrictEqual(vo.micMessage('Open FriedLiver first', 'win32'), { text: 'Open FriedLiver first' }, 'other messages are said as they came');
  assert.ok(/voiceNow\.gotAudio && Date\.now\(\) - voiceNow\.startedAt > NO_AUDIO_MS/.test(main.replace('!voiceNow.gotAudio', 'voiceNow.gotAudio')), 'the menu\'s Talk to FriedLiver reports no microphone instead of closing quietly');
  console.log('taskbar, shared character, microphone words: ok');
}
// ---- updates: companion-v… releases from GitHub only, checked against GitHub's recorded SHA-256 ----
(async () => {
  const u = require('../src/updates.js');
  const crypto = require('crypto');
  // Versions
  assert.strictEqual(u.compareVersions('0.3.0', '0.2.1') > 0, true);
  assert.strictEqual(u.compareVersions('companion-v0.10.0', '0.9.9') > 0, true, 'numbers, not text');
  assert.strictEqual(u.compareVersions('0.2', '0.2.0'), 0);
  assert.strictEqual(u.compareVersions('v0.2.0', '0.2.1') < 0, true);
  assert.strictEqual(u.compareVersions('0.3.0-beta', '0.2.0'), null);
  assert.strictEqual(u.compareVersions('latest', '0.2.0'), null);
  assert.strictEqual(u.parseVersion('1.2.3.4.5'), null);

  // Hosts and redirects
  const DL = `https://github.com/${u.REPO}/releases/download`;
  assert.strictEqual(u.isAllowedDownload(`${DL}/companion-v0.3.0/x.exe`), true);
  assert.strictEqual(u.isAllowedDownload('https://release-assets.githubusercontent.com/github-production-release-asset/1?sig=x'), true);
  assert.strictEqual(u.isAllowedDownload('https://objects.githubusercontent.com/github-production-release-asset-2e65be/1'), true);
  for (const bad of [`http://github.com/${u.REPO}/releases/download/a/x.exe`, 'https://github.com/someone/else/releases/download/a/x.exe', `https://github.com/${u.REPO}/archive/x.zip`,
    `https://github.com.evil.example/${u.REPO}/releases/download/a/x.exe`, `https://u:p@github.com/${u.REPO}/releases/download/a/x.exe`, `https://github.com:444/${u.REPO}/releases/download/a/x.exe`,
    `https://github.com/${u.REPO}/releases/download/../../evil/x.exe`, 'https://evil.example/x.exe', 'not a url']) assert.strictEqual(u.isAllowedDownload(bad), false, bad);
  assert.strictEqual(u.sha256FromDigest(`sha256:${'A'.repeat(64)}`), 'a'.repeat(64));
  assert.strictEqual(u.sha256FromDigest(`sha1:${'a'.repeat(40)}`), null);
  assert.strictEqual(u.sha256FromDigest(null), null);

  // Which release, which file
  const sha = 'b'.repeat(64);
  const rel = (version, over = {}, assetOver = {}) => ({ tag_name: `companion-v${version}`, html_url: `${u.RELEASES_PAGE}/tag/companion-v${version}`, draft: false, prerelease: false,
    assets: [
      { name: 'Companion-macos.zip', size: 10, browser_download_url: `${DL}/companion-v${version}/Companion-macos.zip`, digest: `sha256:${sha}` },
      { name: `FriedLiver.Companion.Setup.${version}.exe`, size: 100, browser_download_url: `${DL}/companion-v${version}/FriedLiver.Companion.Setup.${version}.exe`, digest: `sha256:${sha}`, ...assetOver },
      { name: `FriedLiver.Companion-${version}.AppImage`, size: 90, browser_download_url: `${DL}/companion-v${version}/FriedLiver.Companion-${version}.AppImage`, digest: `sha256:${sha}` },
      { name: `FriedLiver.Companion-${version}-win.zip`, size: 80, browser_download_url: `${DL}/companion-v${version}/FriedLiver.Companion-${version}-win.zip`, digest: `sha256:${sha}` },
    ], ...over });
  const list = [{ tag_name: 'v1.142.0-18', assets: [] }, rel('0.3.0'), rel('0.4.0', { prerelease: true }), rel('0.5.0', { draft: true }), rel('0.2.1')];
  const win = u.newest(list, '0.2.1', 'win32');
  assert.deepStrictEqual(win, { version: '0.3.0', tag: 'companion-v0.3.0', page: `${u.RELEASES_PAGE}/tag/companion-v0.3.0`, asset: { name: 'FriedLiver.Companion.Setup.0.3.0.exe', size: 100, url: `${DL}/companion-v0.3.0/FriedLiver.Companion.Setup.0.3.0.exe`, sha256: sha } });
  assert.strictEqual(u.newest(list, '0.2.1', 'linux').asset.name, 'FriedLiver.Companion-0.3.0.AppImage');
  assert.strictEqual(u.newest(list, '0.2.1', 'darwin'), null, 'the Mac has its own app and updater');
  assert.strictEqual(u.newest(list, '0.3.0', 'win32'), null, 'up to date');
  assert.strictEqual(u.newest([rel('0.3.0', {}, { digest: undefined })], '0.2.1', 'win32'), null, 'no recorded SHA-256: not offered');
  assert.strictEqual(u.newest([rel('0.3.0', {}, { digest: 'sha256:short' })], '0.2.1', 'win32'), null);
  assert.strictEqual(u.newest([rel('0.3.0', {}, { browser_download_url: 'https://evil.example/s.exe' })], '0.2.1', 'win32'), null, 'a file from elsewhere: not offered');
  assert.strictEqual(u.newest([rel('0.3.0', {}, { browser_download_url: `${DL}/companion-v0.2.0/FriedLiver.Companion.Setup.0.3.0.exe` })], '0.2.1', 'win32'), null, 'a file from another release: not offered');
  assert.strictEqual(u.newest([rel('0.3.0', {}, { name: 'FriedLiver.Companion.Setup.0.2.0.exe' })], '0.2.1', 'win32'), null, "the setup's own version must be the release's");
  assert.strictEqual(u.newest([rel('0.3.0', { html_url: 'https://evil.example/' })], '0.2.1', 'win32').page, u.RELEASES_PAGE);
  assert.strictEqual(u.newest({ message: 'rate limited' }, '0.2.1', 'win32'), null);

  // The API request: anonymous, nothing about the machine
  let asked = null;
  await u.fetchReleases(async (url, init) => { asked = { url, init }; return new Response('[]'); });
  assert.strictEqual(asked.url, `https://api.github.com/repos/${u.REPO}/releases?per_page=30`);
  assert.deepStrictEqual(Object.keys(asked.init.headers).map((h) => h.toLowerCase()).sort(), ['accept', 'user-agent', 'x-github-api-version']);
  await assert.rejects(u.fetchReleases(async () => new Response('x', { status: 403 })), /403/);

  // The download: size and SHA-256 checked, redirects checked, nothing left behind on a refusal
  const body = 'setup bytes';
  const good = crypto.createHash('sha256').update(body).digest('hex');
  const url = `${DL}/companion-v0.3.0/FriedLiver.Companion.Setup.0.3.0.exe`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-upd-'));
  const dest = path.join(dir, 'setup.exe');
  const seen = [];
  const redirecting = async (x) => { seen.push(x); return x === url ? new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/a?sig=1' } }) : new Response(body); };
  const sizes = [];
  await u.downloadVerified(redirecting, url, dest, { size: body.length, sha256: good }, (n) => sizes.push(n));
  assert.strictEqual(fs.readFileSync(dest, 'utf8'), body);
  assert.deepStrictEqual(seen, [url, 'https://release-assets.githubusercontent.com/a?sig=1']);
  assert.strictEqual(sizes[sizes.length - 1], body.length);
  fs.rmSync(dest);
  const serve = (text) => async () => new Response(text);
  await assert.rejects(u.downloadVerified(serve(body), url, dest, { size: body.length, sha256: 'c'.repeat(64) }), /Checksum mismatch/);
  assert.strictEqual(fs.existsSync(dest), false, 'a mismatched download is deleted');
  await assert.rejects(u.downloadVerified(serve(body), url, dest, { size: body.length + 5, sha256: good }), /size mismatch/);
  await assert.rejects(u.downloadVerified(serve(body + body), url, dest, { size: body.length, sha256: good }), /size mismatch/);
  await assert.rejects(u.downloadVerified(async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/s.exe' } }), url, dest, { size: body.length, sha256: good }), /not allowed/);
  await assert.rejects(u.downloadVerified(serve(body), 'https://evil.example/s.exe', dest, { size: body.length, sha256: good }), /not allowed/);
  await assert.rejects(u.downloadVerified(async () => new Response('nope', { status: 404 }), url, dest, { size: body.length, sha256: good }), /404/);
  assert.strictEqual(fs.existsSync(dest), false);

  // What the next start says
  assert.deepStrictEqual(u.readResult('PAGE x\nRESULT failed the setup failed (exit 2)\n'), { ok: false, detail: 'the setup failed (exit 2)' });
  assert.deepStrictEqual(u.readResult('RESULT failed a\nRESULT ok 0.3.0\n'), { ok: true, detail: '0.3.0' });
  assert.strictEqual(u.readResult('started\n'), null);
  assert.strictEqual(u.pageFrom(`PAGE ${u.RELEASES_PAGE}/tag/companion-v0.3.0\n`), `${u.RELEASES_PAGE}/tag/companion-v0.3.0`);
  assert.strictEqual(u.pageFrom('PAGE https://evil.example/\n'), u.RELEASES_PAGE);

  // Windows: only the setup's own install updates itself; the script it writes
  const W = 'C:\\Users\\me\\AppData\\Local\\Programs\\friedliver-companion';
  const has = (...files) => (p) => files.includes(p);
  assert.deepStrictEqual(u.windowsInstallFor(`${W}\\FriedLiver Companion.exe`, has(`${W}\\FriedLiver Companion.exe`, `${W}\\Uninstall FriedLiver Companion.exe`)), { dir: W, exe: `${W}\\FriedLiver Companion.exe` });
  assert.strictEqual(u.windowsInstallFor(`${W}\\FriedLiver Companion.exe`, has(`${W}\\FriedLiver Companion.exe`)), null, 'the zip: no uninstaller');
  assert.strictEqual(u.windowsInstallFor('\\\\server\\share\\FriedLiver Companion.exe', () => true), null);
  assert.strictEqual(u.windowsInstallFor('/opt/companion/companion', () => true), null);
  const sp = { pid: 4321, dir: W, exe: `${W}\\FriedLiver Companion.exe`, setup: "C:\\Temp\\companion-update-x\\O'Brien.exe", work: 'C:\\Temp\\companion-update-x', log: 'C:\\Temp\\friedliver-companion-update.log', version: '0.3.0', page: `${u.RELEASES_PAGE}/tag/companion-v0.3.0` };
  const ps = u.windowsInstallScript(sp);
  assert.ok(ps.includes("$Setup = 'C:\\Temp\\companion-update-x\\O''Brien.exe'"), 'quotes doubled in PowerShell');
  assert.ok(ps.includes(`-ArgumentList '${u.WINDOWS_SETUP_ARGS}'`) && u.WINDOWS_SETUP_ARGS.split(' ')[0] === '/S');
  assert.ok(ps.includes('while (Get-Process -Id $AppPid'));
  assert.ok(ps.includes('if ($after -ne $Version -and $after -ne "$Version.0") { Finish $false'));
  assert.ok(ps.includes(`$Page = '${u.RELEASES_PAGE}/tag/companion-v0.3.0'`));
  assert.ok(!/Stop-Process|taskkill/.test(ps), 'never kills the Companion');
  assert.ok(u.windowsInstallScript({ ...sp, page: 'https://evil.example/' }).includes(`$Page = '${u.RELEASES_PAGE}'`));
  assert.throws(() => u.windowsInstallScript({ ...sp, pid: 0 }), /pid/);
  assert.throws(() => u.windowsInstallScript({ ...sp, version: "0.3.0'; rm" }), /version/);
  assert.throws(() => u.windowsInstallScript({ ...sp, exe: 'C:\\Windows\\System32\\cmd.exe' }), /install folder/);
  assert.throws(() => u.windowsInstallScript({ ...sp, setup: 'C:\\a"b.exe' }), /bad path/);
  const calls = [];
  const viaWmi = u.launchWindowsScript('C:\\T\\install.ps1', { execFileSync: (cmd, args, opts) => { calls.push({ cmd, args, opts }); return '808'; }, spawn: () => { throw new Error('not used'); } }, { SystemRoot: 'C:\\Windows' });
  assert.deepStrictEqual(viaWmi, { how: 'wmi', pid: 808 });
  assert.strictEqual(calls[0].cmd, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.ok(calls[0].opts.env.FRIEDLIVER_UPDATE_COMMAND.endsWith('-File "C:\\T\\install.ps1"'));
  const viaSpawn = u.launchWindowsScript('C:\\T\\install.ps1', { execFileSync: () => { throw new Error('WMI off'); }, spawn: (cmd, args, opts) => ({ pid: 9, unref() {}, opts }) }, { SystemRoot: 'C:\\Windows' });
  assert.deepStrictEqual(viaSpawn, { how: 'spawn', pid: 9 });

  // Linux: the AppImage is replaced in one step, executable
  const appImage = path.join(dir, 'FriedLiver Companion.AppImage');
  fs.writeFileSync(appImage, 'old');
  fs.writeFileSync(path.join(dir, 'fresh'), 'new');
  u.replaceAppImage(appImage, path.join(dir, 'fresh'));
  assert.strictEqual(fs.readFileSync(appImage, 'utf8'), 'new');
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(appImage).mode & 0o111, 0o111);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['FriedLiver Companion.AppImage', 'fresh'], 'no temporary file left');
  assert.throws(() => u.replaceAppImage(appImage, path.join(dir, 'missing')));
  assert.strictEqual(fs.readFileSync(appImage, 'utf8'), 'new', 'a failed replace leaves the old file');
  assert.throws(() => u.replaceAppImage(path.join(dir, 'companion'), path.join(dir, 'fresh')), /not an AppImage/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('updates: ok');
})().catch((err) => { console.error(err); process.exitCode = 1; });

// whisper.js, vad.js and the whisper listener (test/whisper-logic.js).
require('./ear.js');
require('./whisper-logic.js').catch((err) => { console.error(err); process.exitCode = 1; });
// Voice on Linux: Chromium's microphone into the same listener (test/voice-linux.js).
require('./voice-linux.js').catch((err) => { console.error(err); process.exitCode = 1; });
// The wake word on Linux: whisper on each stretch of speech (test/wake-linux.js).
require('./wake-linux.js').catch((err) => { console.error(err); process.exitCode = 1; });
// A typed request counts as sent only once FriedLiver says it got it.
require('./voice-ack.js').catch((err) => { console.error(err); process.exitCode = 1; });
// One request is never sent twice: whisper's late words after main.js ended a request itself.
require('./voice-twice.js').catch((err) => { console.error(err); process.exitCode = 1; });
// Maya never hears herself: her voice is silence to every listener while she speaks.
require('./first-time.js').catch((err) => { console.error(err); process.exitCode = 1; });
require('./keywords.js').catch((err) => { console.error(err); process.exitCode = 1; });
require('./behind.js').catch((err) => { console.error(err); process.exitCode = 1; });
require('./ears.js').catch((err) => { console.error(err); process.exitCode = 1; });
require('./her-voice.js').catch((err) => { console.error(err); process.exitCode = 1; });
// A failure is said in plain words, never silent (a Linux run): the model download, whisper failing twice, a
// follow-up dropped while only the orb shows.
{
  const vo = require('../src/voice.js');
  for (const raw of ['getaddrinfo ENOTFOUND huggingface.co', 'net::ERR_CONNECTION_REFUSED', 'fetch failed', 'HTTP 403 Forbidden', 'connect ETIMEDOUT 1.2.3.4:443', 'self-signed certificate in certificate chain'])
    assert.strictEqual(vo.modelError(raw), 'no connection to huggingface.co, or it is blocked here', raw);
  assert.strictEqual(vo.modelError('the model did not match its checksum'), 'the download was damaged');
  assert.strictEqual(vo.modelError('ENOSPC: no space left on device'), 'the download failed');
  assert.strictEqual(vo.modelError(undefined), 'the download failed');
  const m = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(m.includes("say(`Couldn't get the speech model: ${voice.modelError(err && err.message)}; "), 'no raw error');
  assert.ok(m.includes("say(`Voice is off: ${linuxNotReady()}`, { sticky: true }); wakeShown();"), 'Linux: whisper failing twice is said');
  assert.ok(m.includes("say(\"Accurate speech stopped: the speech engine failed twice."), 'Windows: so is the fall back to its own recognizer');
  assert.ok(m.includes("if (orbOnly()) say(`Not sent: “${shown}” didn't sound like a request`);"), 'a dropped follow-up shows on the orb');
}
// The setup's example names the platform's own text editor: never Notepad on Linux (a Linux run).
assert.ok(fs.readFileSync(path.join(__dirname, '..', 'src', 'setup.html'), 'utf8').includes("v.platform === 'darwin' ? 'TextEdit' : v.platform === 'linux' ? 'Text Editor' : 'Notepad'"));
// Linux parity: notes, Open at Login, the switch shortcut (test/notes-linux.js).
require('./notes-linux.js').catch((err) => { console.error(err); process.exitCode = 1; });

// ---- whisper-cli: checked against the checksum shipped beside it (whisper.js binaryOk) ----
{
  const w = require('../src/whisper.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whisper-bin-'));
  const bin = path.join(dir, 'whisper-cli.exe');
  fs.writeFileSync(bin, 'program bytes');
  assert.strictEqual(w.binaryOk(bin), true, 'a build without a checksum file is taken as it is');
  fs.writeFileSync(`${bin}.sha256`, require('crypto').createHash('sha256').update('program bytes').digest('hex') + '\n');
  assert.strictEqual(w.binaryOk(bin), true, 'a program that matches its checksum runs');
  assert.strictEqual(w.findBinary({ COMPANION_WHISPER_BIN: bin }, null), bin);
  fs.writeFileSync(bin, 'swapped bytes!');
  fs.utimesSync(bin, new Date(), new Date(Date.now() + 5000));
  assert.strictEqual(w.binaryOk(bin), false, 'a damaged or swapped program is not run');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.build.win.extraResources[0].filter.includes('whisper-cli.exe.sha256'), 'the checksum ships beside the program');
  const linuxWhisper = pkg.build.linux.extraResources.find((r) => r.to === 'whisper');
  assert.deepStrictEqual(linuxWhisper && [linuxWhisper.from, linuxWhisper.filter.includes('whisper-cli'), linuxWhisper.filter.includes('whisper-cli.sha256')], ['vendor/whisper', true, true], 'Linux ships whisper-cli and its checksum too');
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'build-whisper.sh'), 'utf8').includes('> "$out/$exe.sha256"'), 'the build writes it');
  console.log('whisper-cli checksum: ok');
}

// ---- a working microphone that heard no words: said, with typing offered (never a silent "Listening…") ----
{
  const vo = require('../src/voice.js');
  assert.strictEqual(vo.NOT_CAUGHT, "Didn't catch that — try again, or type it below.");
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(/if \(!caught\) \{ voiceNow\.status = voice\.NOT_CAUGHT; voiceNow\.offerTyping = true; say\(voice\.NOT_CAUGHT/.test(main), 'said in the bubble and on the panel');
  assert.ok(/voiceHideSoon\(caught \? undefined : voice\.NOT_CAUGHT_MS\)/.test(main), 'the panel stays up for typing');
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'voice.html'), 'utf8');
  assert.ok(/if \(state\.offerTyping && !listening && document\.activeElement !== input\) input\.focus\(\);/.test(html), 'the typing field is ready');
  console.log('nothing recognized: ok');
}

// ---- no FriedLiver open: voice starts it, holds what is said, and sends it once it listens ----
{
  const vo = require('../src/voice.js');
  assert.strictEqual(vo.spokenReply({ type: 'started', agent: 'Claude', text: 'open my bank statement' }), 'Claude is on it.', 'never the request read back');
  assert.strictEqual(vo.spokenReply({ type: 'started', agent: '', text: 'x' }), 'On it.');
  assert.strictEqual(vo.spokenReply({ type: 'stopped' }), 'Stopped.');
  assert.strictEqual(vo.spokenReply({ type: 'said', agent: 'Scout', text: 'Done. The PDF is open.' }), 'Done. The PDF is open.');
  assert.strictEqual(vo.spokenReply({ type: 'said', agent: 'Scout', text: 'a'.repeat(900) }).length, 300);
  assert.strictEqual(vo.spokenReply({ type: 'ready', workspace: 'shop' }), '');
  assert.strictEqual(vo.spokenReply({ type: 'sent', text: 'x', into: 'turn' }), '');
  console.log('spoken replies: ok');
}
(async () => {
  const net = require('net');
  const { VoiceLink, START_HIDDEN_FILE } = require('../src/voice-link.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-voice-start-'));
  const hex = require('crypto').randomBytes(8).toString('hex');
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\friedliver-voice-${process.pid}-${hex}` : path.join(dir, `voice-${process.pid}.sock`);
  const got = [];
  let server;
  const open = () => {
    // The editor starts: it listens, then writes its link file.
    server = net.createServer((s) => { s.setEncoding('utf8'); s.on('data', (d) => got.push(...d.split('\n').filter(Boolean))); });
    server.listen(address, () => fs.writeFileSync(path.join(dir, `voice-${process.pid}.json`), JSON.stringify({ version: 1, pid: process.pid, address, token: 'a'.repeat(32), focusedAt: 1 })));
  };
  const link = new VoiceLink(() => {}, dir);
  assert.strictEqual(await link.connect(), false, 'nothing listens yet');
  // Nothing listens and nothing starts: a typed line is not delivered.
  assert.strictEqual(await link.deliver('{"type":"typed","text":"x"}\n'), false, 'no FriedLiver: not sent');
  assert.strictEqual(await link.deliverHow('{"type":"typed","text":"x"}\n'), 'lost');
  const done = new Promise((resolve) => link.startEditor(open, resolve, { everyMs: 20, waitMs: 5000 }));
  assert.ok(link.starting);
  const note = JSON.parse(fs.readFileSync(path.join(dir, START_HIDDEN_FILE), 'utf8'));
  assert.ok(Math.abs(note.at - Date.now()) < 5000, 'the one-time note for the editor, with the time');
  link.send('{"type":"partial","text":"open"}\n');
  link.send('{"type":"final","text":"open notes"}\n');
  // A typed line while it starts: answered only once it is written to the editor, not when it is held.
  let typedAnswer = null;
  const typed = link.deliver('{"type":"typed","text":"and the PDF"}\n').then((ok) => { typedAnswer = { ok, starting: link.starting }; return ok; });
  await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(typedAnswer, null, 'held while FriedLiver starts: not yet answered');
  assert.strictEqual(await done, true);
  assert.strictEqual(await typed, true, 'FriedLiver listens: the held line went out, then it is answered true');
  assert.strictEqual(typedAnswer.starting, false, 'answered after the start ended and the held lines were written');
  await new Promise((r) => setTimeout(r, 200));
  assert.deepStrictEqual(got.map((l) => JSON.parse(l).type), ['hello', 'partial', 'final', 'typed'], 'the hello first, then what was held, in order');
  assert.strictEqual(await link.deliver('{"type":"typed","text":"more"}\n'), true, 'connected: written at once');
  link.close();
  server.close();

  // Nothing ever listens: it gives up and drops what was held, and a typed line held meanwhile is answered false.
  const quiet = new VoiceLink(() => {}, fs.mkdtempSync(path.join(os.tmpdir(), 'fl-voice-none-')));
  const failed = new Promise((resolve) => quiet.startEditor(() => {}, resolve, { everyMs: 10, waitMs: 60 }));
  quiet.send('{"type":"final","text":"x"}\n');
  const notStarted = quiet.deliverHow('{"type":"typed","text":"x"}\n');
  assert.strictEqual(await failed, false);
  assert.strictEqual(await notStarted, 'start', 'it did not start: not sent, and the page keeps the draft');
  assert.strictEqual(quiet.starting, false);

  // Stop while it starts: what was held is dropped (answered false), and once it listens nothing of it is sent.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-voice-stop-'));
  const address2 = process.platform === 'win32' ? `\\\\.\\pipe\\friedliver-voice-${process.pid}-${hex}ff` : path.join(dir2, `voice-${process.pid}.sock`);
  const got2 = [];
  let server2;
  let listenNow = () => {};
  const open2 = () => {
    // The editor is slow to come up: it listens only when the check says so (after the stop).
    listenNow = () => {
      server2 = net.createServer((s) => { s.setEncoding('utf8'); s.on('data', (d) => got2.push(...d.split('\n').filter(Boolean))); });
      server2.listen(address2, () => fs.writeFileSync(path.join(dir2, `voice-${process.pid}.json`), JSON.stringify({ version: 1, pid: process.pid, address: address2, token: 'b'.repeat(32), focusedAt: 1 })));
    };
  };
  const slow = new VoiceLink(() => {}, dir2);
  const started2 = new Promise((resolve) => slow.startEditor(open2, resolve, { everyMs: 20, waitMs: 5000 }));
  slow.send('{"type":"final","text":"delete the build folder"}\n');
  const typed2 = slow.deliverHow('{"type":"typed","text":"and push"}\n');
  assert.strictEqual(slow.dropHeld(), 2, 'Stop drops both');
  assert.strictEqual(await typed2, 'stopped', 'the typed line is answered: not sent');
  assert.ok(slow.starting, 'the start goes on');
  listenNow();
  assert.strictEqual(await started2, true);
  await new Promise((r) => setTimeout(r, 200));
  assert.deepStrictEqual(got2.map((l) => JSON.parse(l).type), ['hello'], 'after Stop, nothing held runs once FriedLiver listens');
  assert.strictEqual(slow.dropHeld(), 0, 'nothing held: nothing to drop');
  slow.close();
  server2.close();
  console.log('starting FriedLiver for voice: ok');
})().catch((err) => { console.error(err); process.exit(1); });

// Maya at the top (island.js): the orb's place, what it shows, and when work counts as running.
{
  const island = require('../src/island.js');
  const at = island.place({ x: -1920, y: 0, width: 1920, height: 1040 });
  assert.deepStrictEqual(at, { x: -1920 + (1920 - island.WIDTH) / 2, y: island.TOP, width: island.WIDTH, height: island.HEIGHT }, 'top centre of the work area, a screen left of the main one too');
  const base = { voiceOk: true, wakeOn: true, muted: false, hearing: false, level: 0, speaking: false, working: false, name: 'Maya', bare: true };
  assert.deepStrictEqual(island.view(base), { mode: 'ready', label: 'Say “Maya”', level: 0, mic: 'listen', micLabel: 'Talk now', busy: false, stop: false, end: true, open: false, act: '', sound: 'closed' });
  assert.strictEqual(island.view({ ...base, bare: false }).label, 'Say “Hey Maya”');
  const hearing = island.view({ ...base, hearing: true, speaking: true, working: true, level: 3 });
  assert.strictEqual(hearing.mode, 'hearing', 'listening to you wins over talking and working');
  assert.strictEqual(hearing.mic, 'send', 'while she listens, the mic sends what was said');
  assert.strictEqual(hearing.level, 1, 'the level stays within 0..1');
  assert.ok(hearing.busy && hearing.stop);
  assert.strictEqual(island.view({ ...base, speaking: true, working: true }).mode, 'speaking');
  assert.deepStrictEqual([island.view({ ...base, working: true }).mode, island.view({ ...base, working: true }).stop], ['working', true]);
  assert.deepStrictEqual([island.view({ ...base, muted: true }).mode, island.view({ ...base, muted: true }).busy], ['muted', false]);
  assert.strictEqual(island.view({ ...base, wakeOn: false }).label, 'Click to talk');
  assert.deepStrictEqual([island.view({ ...base, voiceOk: false }).mode, island.view({ ...base, voiceOk: false }).mic], ['off', 'none']);
  // The microphone's one button, whatever else shows: open while anything of hers hears, struck through while muted.
  for (const s of [{}, { hearing: true }, { speaking: true, ears: true }, { working: true, ears: true }, { held: true }, { wakes: true }]) {
    assert.strictEqual(island.view({ ...base, ...s }).sound, s.hearing || s.ears || s.wakes ? 'open' : 'closed', JSON.stringify(s));
    assert.strictEqual(island.view({ ...base, ...s, muted: true }).sound, 'muted', JSON.stringify(s));
  }
  assert.strictEqual(island.view({ ...base, voiceOk: false }).sound, 'none');
  // The editor's tasks: one that needs you wins over paused, paused over working; queued counts as running.
  const task = (state, over = {}) => ({ id: state, agent: 'Claude', title: `Task ${state}`, ask: '', status: 'working', state, ...over });
  const waiting = island.view({ ...base, tasks: [task('working'), task('paused'), task('waiting', { ask: 'Run npm test' })] });
  assert.deepStrictEqual([waiting.mode, waiting.label, waiting.busy, waiting.open], ['waiting', 'Claude needs you: Run npm test', true, true]);
  assert.strictEqual(island.view({ ...base, hearing: true, tasks: [task('waiting')] }).mode, 'hearing', 'listening to you still wins');
  const paused = island.view({ ...base, tasks: [task('working'), task('paused')] });
  assert.deepStrictEqual([paused.mode, paused.label, paused.stop], ['paused', 'Paused · you took over', true]);
  assert.strictEqual(island.view({ ...base, tasks: [task('working'), task('queued'), task('done'), task('stopped')] }).label, '2 tasks working · 1 queued');
  assert.strictEqual(island.view({ ...base, tasks: [task('queued')] }).label, 'Working on it · 1 queued');
  assert.strictEqual(island.view({ ...base, tasks: [task('done'), task('stopped'), task('failed')] }).mode, 'ready', 'finished tasks leave her ready');
  // End session: while a session runs (busy, or listening for her name); not when muted and idle.
  assert.strictEqual(island.view({ ...base, muted: true }).end, false);
  assert.strictEqual(island.view({ ...base, muted: true, tasks: [task('working')] }).end, true);
  assert.strictEqual(island.view({ ...base, wakeOn: false }).end, false);
  assert.deepStrictEqual(island.tasksNow(null), { waiting: undefined, paused: 0, working: 0, queued: 0, doing: '' });
  // A task working on screen says what it is doing (the editor's doing line); two at once say how many.
  assert.strictEqual(island.view({ ...base, tasks: [{ ...task('working'), doing: 'Looking it up in docs.github.com…' }] }).label, 'Looking it up in docs.github.com…');
  assert.strictEqual(island.view({ ...base, tasks: [{ ...task('working'), doing: 'Looking it up…' }, task('working')] }).label, '2 tasks working');
  // Work: a request started or added runs; an answer, a stop or an error ends it; anything else leaves it.
  assert.strictEqual(island.workingAfter(0, { type: 'started' }, 50), 50);
  assert.strictEqual(island.workingAfter(50, { type: 'sent', into: 'turn' }, 60), 60);
  assert.strictEqual(island.workingAfter(60, { type: 'ready' }, 70), 60);
  for (const type of ['said', 'stopped', 'error']) assert.strictEqual(island.workingAfter(60, { type }, 70), 0, type);
  assert.strictEqual(island.workingAfter(60, null, 70), 60);
  assert.strictEqual(island.stillWorking(1000, 1000 + island.WORK_MS - 1), true);
  assert.strictEqual(island.stillWorking(1000, 1000 + island.WORK_MS), false, 'no word of its end: not running for ever');
  assert.strictEqual(island.stillWorking(0, 5), false);
  // #107: a task that needs you or is paused says what a click does; any task there makes the chip go to the editor.
  assert.strictEqual(waiting.act, 'Answer');
  assert.deepStrictEqual([paused.open, paused.act], [true, 'Resume'], 'paused work: resumed deliberately, in the editor');
  const bg = island.view({ ...base, tasks: [task('working')] });
  assert.deepStrictEqual([bg.mode, bg.open, bg.act], ['working', true, ''], 'a task running in the background is a click away');
  assert.strictEqual(island.view({ ...base, working: true }).open, false, 'voice work the editor has not listed yet: nothing to open');
  assert.strictEqual(island.view(base).open, false);
  // A card in a chat that is not in front: the chip goes to that chat, with its card in view (the editor's /chat link),
  // not only to FriedLiver (a Linux run: the orb said "Claude needs you" and the card was in a chat behind).
  const chatTask = (state, id) => ({ ...task(state), id });
  assert.strictEqual(island.openLink([chatTask('working', '7:chat-1'), chatTask('paused', '7:chat-2'), chatTask('waiting', '7:chat-3')]), 'friedliver://friedliver.friedliver-agents/chat?id=chat-3&window=7');
  assert.strictEqual(island.openLink([chatTask('working', '7:chat-1'), chatTask('paused', '7:chat-2')]), 'friedliver://friedliver.friedliver-agents/chat?id=chat-2&window=7', 'paused work: resumed in its chat');
  assert.strictEqual(island.openLink([chatTask('working', '7:chat-1')]), island.EDITOR_LINK, 'nothing waits: FriedLiver itself');
  assert.strictEqual(island.openLink(null), 'friedliver://open');
  assert.strictEqual(island.chatLink('7:a b'), island.EDITOR_LINK, 'an id it cannot be: FriedLiver itself');
  assert.strictEqual(island.chatLink(5), island.EDITOR_LINK);
  {
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
    assert.ok(mainSrc.includes("ipcMain.on('island:open', (e) => { if (fromIsland(e)) openEditor(island.openLink(agents)); });"), 'the chip opens the chat that needs you');
    assert.ok(mainSrc.includes('click: () => openEditor(island.chatLink(c.id))'), "the Agents menu's chat opens that chat");
    assert.ok(!/click: openEditor\b/.test(mainSrc), "a menu click's arguments are never taken for the link");
    // After the orb's Stop her name still wakes her: the 30 s quiet is for listening again by herself only.
    assert.ok(mainSrc.includes('allowed: () => !herVoice() && !voiceNow.utterance && !notesNow.id,'), 'her name right after a Stop is a new request');
    assert.ok(/function spokeReply\(aloud = true\) \{[\s\S]{0,200}if \(Date\.now\(\) - islandStoppedAt < ISLAND_QUIET_MS\) return;/.test(mainSrc), 'she does not listen again by herself after a Stop');
  }
  // Done: shown while idle, never over a busy state.
  assert.deepStrictEqual([island.view({ ...base, ack: 'Done' }).mode, island.view({ ...base, ack: 'Done' }).label, island.view({ ...base, ack: 'Done' }).busy], ['done', 'Done', false]);
  assert.strictEqual(island.view({ ...base, ack: 'Done', speaking: true }).mode, 'speaking');
  assert.strictEqual(island.view({ ...base, ack: 'Done', muted: true }).mode, 'done');
  // The acknowledgement: after a request that ran and was answered, or whose turn is done; a new one, a stop or an error drop it.
  assert.deepStrictEqual(island.ackAfter(null, 50, { type: 'said', text: 'Done. The PDF is open.' }, 90), { text: 'Done', at: 90, shown: 0 });
  assert.strictEqual(island.ackAfter(null, 0, { type: 'said', text: 'Pilot is listening.' }, 90), null, 'an answer with nothing running: no "Done"');
  assert.deepStrictEqual(island.ackAfter(null, 0, { type: 'done' }, 90), { text: 'Done', at: 90, shown: 0 });
  // An answer that says something was not done (the editor's `undone`), and the done after it: no "Done" of ours, no tick.
  const { parseReply, sayReply } = require('../src/voice');
  const couldNot = parseReply('{"v":1,"type":"said","agent":"Claude","text":"I couldn\'t set the lamp.","undone":true}');
  const ended = parseReply('{"v":1,"type":"done","undone":true}');
  assert.strictEqual(island.ackAfter(null, 50, couldNot, 90), null);
  assert.strictEqual(island.ackAfter(null, 0, ended, 91), null);
  assert.deepStrictEqual([sayReply(couldNot), sayReply(ended), sayReply({ type: 'done' })], ["I couldn't set the lamp.", '', 'Done']);
  const a = { text: 'Done', at: 90, shown: 0 };
  assert.strictEqual(island.ackAfter(a, 0, { type: 'done' }, 95), a, 'said, then done: one acknowledgement');
  for (const type of ['started', 'sent', 'stopped', 'error']) assert.strictEqual(island.ackAfter(a, 50, { type }, 95), null, type);
  assert.strictEqual(island.ackAfter(a, 50, { type: 'ready' }, 95), a);
  assert.strictEqual(island.ackAfter(a, 50, null, 95), a);
  // Shown from the moment she is idle (after saying the answer), for ACK_MS; dropped when busy again or never idle.
  assert.deepStrictEqual(island.ackNow(a, true, 1000), { ack: a, text: '' }, 'still saying it: later');
  const shown = island.ackNow(a, false, 1000);
  assert.deepStrictEqual(shown, { ack: { ...a, shown: 1000 }, text: 'Done' });
  assert.strictEqual(island.ackNow(shown.ack, false, 1000 + island.ACK_MS - 1).text, 'Done');
  assert.deepStrictEqual(island.ackNow(shown.ack, false, 1000 + island.ACK_MS), { ack: null, text: '' }, 'then idle again');
  assert.deepStrictEqual(island.ackNow(shown.ack, true, 1100), { ack: null, text: '' }, 'busy again: gone');
  assert.deepStrictEqual(island.ackNow(a, true, 90 + island.ACK_WAIT_MS + 1), { ack: null, text: '' });
  assert.deepStrictEqual(island.ackNow(null, false, 5), { ack: null, text: '' });
  assert.ok(island.ACK_MS >= 1500 && island.ACK_MS <= 4000, 'brief');
  // Near a screen's edges: the orb, the box and the chip stay on it; across a second screen too.
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const slack = (island.WIDTH - island.BOX) / 2;
  assert.deepStrictEqual(island.clampTo({ x: 800, y: 300 }, area), { x: 800, y: 300 });
  assert.deepStrictEqual(island.clampTo({ x: -500, y: -50 }, area), { x: -slack, y: 0 }, 'the box reaches the left edge; the orb never goes above the top');
  assert.deepStrictEqual(island.clampTo({ x: 5000, y: 5000 }, area), { x: 1920 - island.WIDTH + slack, y: 1040 - island.HEIGHT }, 'near the bottom: room for the box and the chip');
  assert.deepStrictEqual(island.clampTo({ x: -1700.4, y: 10.6 }, { x: -1920, y: 40, width: 1920, height: 1040 }), { x: -1700, y: 40 }, 'a screen left of the main one, with its taskbar on top');
  const secondary = { bounds: { x: -1920, y: 0, width: 1920, height: 1080 }, workArea: { x: -1920, y: 40, width: 1920, height: 960 } };
  const savedOrb = { x: -850, y: 980 };
  assert.equal(island.restore(savedOrb, [secondary], area).y, 1000 - island.HEIGHT, 'keep the input above a moved dock');
  assert.equal(island.restore({ x: -850, y: 0 }, [secondary], area).y, 40, 'below the secondary menu bar');
  assert.deepStrictEqual(island.restore(savedOrb, [], area), island.place(area), 'disconnected display');
  assert.deepStrictEqual(island.restore(null, [secondary], area), island.place(area));
  // Where it was kept must still count as on a screen next time (main.js islandBounds: its middle on one).
  const kept = island.clampTo({ x: -500, y: -50 }, area);
  assert.ok(kept.x + island.WIDTH / 2 >= area.x && kept.y >= area.y);
  // The window holds a two-line request that needs you (6 + 164), the gap and the box (6 + 44), and the shadow (28).
  assert.ok(island.HEIGHT >= 6 + 164 + 6 + 44 + 28 && island.WIDTH >= island.BOX + 2 * 16, 'the box fits under the tallest card, with its shadow');
  // main.js: the page is told whether a send was taken; the drag keeps it on screen; Linux is cut to shape; Ctrl+Alt+T
  // with only the orb opens its box.
  const mainJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(mainJs.includes("ipcMain.handle('island:send', async (e, text) => {"), 'a send is answered: taken or not');
  assert.ok(/try \{ how = await voiceTypeHow\(text\); \} catch/.test(mainJs));
  assert.ok(mainJs.includes("return how === 'sent';"), 'the page is told true only once FriedLiver has it');
  assert.ok(/if \(!\(await voiceLink\.connect\(\)\) && !startEditorForVoice\(\)\) \{[^}]*return 'none'; \}/.test(mainJs), 'voiceType says when it could not send');
  assert.ok(/const how = await delivered;\r?\n\s*if \(how !== 'sent'\)/.test(mainJs), 'a line held while FriedLiver starts is not taken until it went out');
  assert.ok(/async function voiceType\(text\) \{ return \(await voiceTypeHow\(text\)\) === 'sent'; \}/.test(mainJs));
  // Stop: what is held while FriedLiver starts is dropped before anything else, so it never runs after the stop.
  assert.ok(/async function islandStop\(\) \{\r?\n\s*islandStoppedAt = Date\.now\(\);\r?\n(\s*\/\/.*\r?\n)*\s*voiceLink\?\.dropHeld\(\);/.test(mainJs), 'the orb, ×, Escape twice');
  assert.ok(/recent\.add\(`session: \$\{action\}`\);[\s\S]{0,300}voiceLink\?\.stopAll\(\);/.test(mainJs), 'the session shortcut');
  assert.ok(/stopAll\(\) \{\r?\n\s*this\.dropHeld\(\);/.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'voice-link.js'), 'utf8')), 'which drops what is held first');
  assert.ok(mainJs.includes('const at = island.clampTo(want, area);'), 'a drag stays on a screen');
  assert.ok(mainJs.includes("if (process.platform === 'linux') islandWin.setShape([{ x: 0, y: 0, width: 1, height: 1 }]);"), 'Linux: cut to shape, not deaf to the mouse');
  assert.ok(mainJs.includes("ipcMain.on('island:shape', (e, rects) => {"));
  assert.ok(mainJs.includes('islandWin.setIgnoreMouseEvents(!(islandTyping || islandHover), { forward: true });'), 'the box closing under the pointer keeps it clickable');
  assert.ok(mainJs.includes("islandWin.webContents.send('island:type', voiceNow.draft);"), 'voice to typing, with only the orb: its box');
  // One draft, kept in main.js: the panel's field and the orb's box both write it and are told when it changes.
  const sw = mainJs.slice(mainJs.indexOf('function voiceSwitch() {'), mainJs.indexOf('function setDraft('));
  assert.ok(sw.includes('const draft = voice.switchDraft({ draft: voiceNow.draft, prefix: voiceNow.prefix, words: voiceNow.words, sent: voiceNow.sent });'), 'to typing: the typed draft, then what was heard');
  assert.ok(sw.includes("setDraft(draft, { from: 'island' });") && sw.includes("setDraft(draft, { from: 'panel' });"), 'both places hold it');
  assert.ok(sw.includes("voiceStart('toggle', null, false, voiceNow.draft);"), 'to voice: the draft is the start of what is said');
  assert.ok(!/voiceNow\.draft = ''|setDraft\(''\)/.test(sw), 'going to voice does not empty the draft: a start that does not happen, or a stop, loses nothing');
  assert.ok(mainJs.includes("ipcMain.on('voice:draft', (e, text) => { if (fromVoice(e) && typeof text === 'string') setDraft(text, { from: 'panel' }); });"));
  assert.ok(mainJs.includes("ipcMain.on('island:draft', (e, text) => { if (fromIsland(e) && typeof text === 'string') setDraft(text, { from: 'island' }); });"));
  assert.ok(mainJs.includes("if (from !== 'panel' && voicePanel && !voicePanel.isDestroyed()) voicePanel.webContents.send('voice:set-draft', { text: voiceNow.draft, focus: false });"));
  assert.ok(mainJs.includes("if (from !== 'island' && islandWin && !islandWin.isDestroyed()) islandWin.webContents.send('island:set-draft', voiceNow.draft);"));
  // Emptied only by a send FriedLiver took, a spoken request that carried it, or the panel's ✕/Escape (the box's own
  // Escape and × reach main.js as island:draft '').
  assert.deepStrictEqual(mainJs.split("setDraft('')").length - 1, 3, 'three places empty it');
  assert.ok(/voiceLink\.deliverHow[\s\S]*?if \(how !== 'sent'\) \{[\s\S]*?return how;\r?\n\s*\}[\s\S]*?setDraft\(''\);\r?\n\s*voiceHideSoon\(20_000\);/.test(mainJs), 'a typed send: only once FriedLiver has it');
  assert.ok(mainJs.includes("if (voice.sentWithDraft({ draft: voiceNow.draft, prefix: voiceNow.prefix })) setDraft('');"), 'a spoken request that began with it');
  assert.ok(mainJs.includes("ipcMain.on('voice:close', (e) => { if (fromVoice(e)) { voiceClose(); setDraft(''); } });"), "the panel's ✕ and Escape discard it");
  assert.ok(!mainJs.slice(mainJs.indexOf('async function islandStop()'), mainJs.indexOf('async function islandEnd()')).includes('setDraft'), 'Stop keeps it');
  assert.ok(!mainJs.slice(mainJs.indexOf('function voiceClose()'), mainJs.indexOf('function voiceStopped()')).includes('setDraft'), 'so does what Stop and a switch close (voiceClose)');
  assert.ok(/function islandListen\(\) \{[\s\S]*?voiceStart\('toggle', null, false, voiceNow\.draft\);/.test(mainJs), "the box's Talk instead: what is said goes after the draft");
  // The panel keeps what it sent until FriedLiver has it, and gets it back to try again.
  const panelPage = fs.readFileSync(path.join(__dirname, '..', 'src', 'voice.html'), 'utf8');
  const submit = panelPage.slice(panelPage.indexOf("getElementById('form').addEventListener('submit'"), panelPage.indexOf("addEventListener('keydown'"));
  assert.ok(submit.includes('window.voice.type(text);') && !submit.includes("input.value = ''") && !submit.includes("window.voice.draft('')"), 'a send from the panel does not empty its field by itself');
  assert.ok(submit.includes('input.readOnly = true;') && panelPage.includes('input.readOnly = false;'));
  assert.ok(/ipcMain\.on\('voice:type', \(e, text\) => \{[\s\S]*?\.finally\(\(\) => \{\r?\n\s*if \(voicePanel && !voicePanel\.isDestroyed\(\)\) voicePanel\.webContents\.send\('voice:set-draft', \{ text: voiceNow\.draft, focus: false \}\);/.test(mainJs), 'the field is told the draft after a send, taken or not');
  assert.ok(mainJs.includes('islandAck = island.ackAfter(islandAck, workingSince, r, Date.now());\r\n  workingSince = island.workingAfter(') || mainJs.includes('islandAck = island.ackAfter(islandAck, workingSince, r, Date.now());\n  workingSince = island.workingAfter('), 'the acknowledgement sees whether work ran before the reply ends it');
  const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload-island.js'), 'utf8');
  assert.ok(preload.includes("send: (text) => ipcRenderer.invoke('island:send', String(text || ''))"));
  assert.ok(preload.includes("draft: (text) => ipcRenderer.send('island:draft', String(text || ''))"));
  assert.ok(preload.includes("onDraft: (fn) => ipcRenderer.on('island:set-draft', (_e, draft) => fn(String(draft || ''))),"));
  console.log('Maya at the top: ok');
  // The page itself (island.html): hover, focus, Escape, drafts, waiting requests, duplicate sends.
  require('./island-renderer.js');
}
require('./quick-replies.js');
require('./maya-stream.js').catch((err) => { console.error(err); process.exitCode = 1; });
require('./codex-chat.js');
require('./test-tasks.js');
