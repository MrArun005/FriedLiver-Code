// Linux parity (required by test/run.js), without a desktop, a microphone, parec or whisper: meeting notes on Linux
// (src/notes-linux.js) with stand-ins for each; Open at Login's autostart entry (src/autostart-linux.js) on a
// stand-in file system; the Voice ⇄ Typing shortcut per platform (src/switch-shortcut.js).
const assert = require('assert');
const { EventEmitter } = require('events');
const nl = require('../src/notes-linux.js');
const al = require('../src/autostart-linux.js');
const sk = require('../src/switch-shortcut.js');
const notes = require('../src/notes.js');

/** `ms` of a 440 Hz tone (loud) or a faint hiss, 16 kHz mono 16-bit. */
function sound(ms, loud, amp = 8000) {
  const n = (ms * 16000) / 1000;
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(loud ? Math.round(amp * Math.sin((2 * Math.PI * 440 * i) / 16000)) : (i % 7) - 3, i * 2);
  return b;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

module.exports = (async () => {
  assert.deepStrictEqual(notes.support('linux'), { ok: true }, 'notes on Linux: whisper hears both sides');

  // ---- one side: each stretch of speech that ends in quiet is handed on once; short sounds and quiet are not ----
  {
    const got = [];
    const s = new nl.Side('you', { onStretch: (pcm, at) => got.push({ ms: pcm.length / 32, at }) });
    s.push(sound(500, false));
    s.push(sound(150, true)); // a click
    s.push(sound(900, false));
    s.push(sound(1200, true));
    s.push(sound(900, false));
    assert.strictEqual(got.length, 1, 'only the stretch of speech, not the click');
    assert.ok(got[0].ms >= 1200 && got[0].ms < 1800, `the stretch with its pre-roll and a little quiet: ${got[0].ms}`);
    assert.ok(got[0].at >= 1500 && got[0].at <= 1700, `where it began in the side's sound: ${got[0].at}`);
    // Speech that goes on is cut at MAX_MS.
    const long = [];
    const s2 = new nl.Side('others', { onStretch: (pcm) => long.push(pcm.length / 32), maxMs: 2000 });
    for (let i = 0; i < 10; i++) s2.push(sound(500, true));
    assert.ok(long.length >= 2 && long.every((ms) => ms <= 2800), `long speech is cut: ${long}`);
    // Seconds of sound handed over at once, in pieces of odd length: cut at the pause, not in the middle of the next words.
    const lump = [];
    const s4 = new nl.Side('others', { onStretch: (pcm) => lump.push(pcm.length / 32) });
    const all = Buffer.concat([sound(1000, true), sound(900, false), sound(1500, true), sound(900, false)]);
    for (const [a, b] of [[0, 77_777], [77_777, all.length]]) s4.push(all.subarray(a, b));
    assert.strictEqual(lump.length, 2, 'two stretches');
    assert.ok(lump[0] < 1500 && lump[1] >= 1500 && lump[1] < 2100, `each its own words: ${lump}`);
    // flush hands on what is held.
    const held = [];
    const s3 = new nl.Side('you', { onStretch: (pcm) => held.push(pcm.length) });
    s3.push(sound(1000, true));
    s3.flush();
    assert.strictEqual(held.length, 1, 'stop hands on the stretch still going');
  }

  // ---- both sides: the microphone through the stand-in, the PC's sound through a stand-in parec ----
  {
    const events = [];
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    let killed = false;
    child.kill = () => { killed = true; };
    let spawned = null;
    let mic = null;
    let micClosed = false;
    const said = [];
    const wiped = [];
    const l = new nl.LinuxNotesListener((e) => events.push(e), {
      openMic: async (h) => { mic = h; return { close: () => { micClosed = true; } }; },
      transcribe: async (pcm) => { said.push(pcm.length); wiped.push(pcm); return { text: said.length === 1 ? 'Can you send the draft?' : 'Yes, Friday.' }; },
      spawn: (bin, args, opts) => { spawned = { bin, args, opts }; setTimeout(() => child.stdout.emit('data', sound(100, false)), 0); return child; },
      parec: '/usr/bin/parec',
    });
    await l.start();
    assert.deepStrictEqual(spawned.args, nl.PAREC_ARGS);
    assert.ok(spawned.args.includes('--device=@DEFAULT_MONITOR@'), "the sound server's monitor of the default output");
    assert.strictEqual(spawned.opts.shell, false);
    assert.deepStrictEqual(events.find((e) => e.kind === 'listening'), { kind: 'listening', you: true, others: true, recognizer: 'whisper' });
    child.stdout.emit('data', sound(1200, true));
    child.stdout.emit('data', sound(900, false));
    // The microphone's floats at 48 kHz, resampled to 16 kHz.
    const f = new Float32Array(48000);
    for (let i = 0; i < f.length; i++) f[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / 48000);
    mic.onAudio(new Float32Array(4800), 48000);
    mic.onAudio(f, 48000);
    mic.onAudio(new Float32Array(48000), 48000);
    for (let i = 0; i < 5; i++) await tick();
    const lines = events.filter((e) => e.kind === 'said');
    assert.deepStrictEqual(lines.map((e) => [e.who, e.text]), [['others', 'Can you send the draft?'], ['you', 'Yes, Friday.']]);
    assert.ok(lines.every((e) => Number.isInteger(e.at) && e.at >= 0));
    assert.ok(events.some((e) => e.kind === 'level' && e.who === 'others'), 'the meter moves');
    assert.ok(wiped.every((b) => b.every((x) => x === 0)), 'the samples are wiped once transcribed');
    l.stop();
    for (let i = 0; i < 3; i++) await tick();
    assert.ok(micClosed && killed, 'stop closes the microphone and parec');
    assert.strictEqual(events.at(-1).kind, 'stopped');
  }

  // ---- no parec: only your side, said as such; neither side: an error ----
  {
    const events = [];
    const l = new nl.LinuxNotesListener((e) => events.push(e), { openMic: async () => ({ close() {} }), transcribe: async () => ({ text: '' }), parec: null });
    await l.start();
    assert.deepStrictEqual(events[0], { kind: 'listening', you: true, others: false, recognizer: 'whisper' });
    const ev2 = [];
    const l2 = new nl.LinuxNotesListener((e) => ev2.push(e), { openMic: async () => { throw new Error('NotFoundError: Requested device not found'); }, transcribe: async () => ({}), parec: null });
    await l2.start();
    assert.strictEqual(ev2[0].kind, 'error');
    assert.strictEqual(ev2[0].who, '', 'neither side: the notes stop (main.js notesFailed)');
    assert.match(ev2[0].message, /Requested device not found/);
    // parec that never sends sound counts as no PC sound.
    const ev3 = [];
    const quiet = new EventEmitter(); quiet.stdout = new EventEmitter(); quiet.stderr = new EventEmitter(); quiet.kill = () => {};
    const l3 = new nl.LinuxNotesListener((e) => ev3.push(e), { openMic: async () => ({ close() {} }), transcribe: async () => ({}), parec: '/bin/parec', spawn: () => quiet, othersStartMs: 20 });
    await l3.start();
    assert.deepStrictEqual(ev3[0], { kind: 'listening', you: true, others: false, recognizer: 'whisper' });
  }
  assert.strictEqual(nl.findParec({ PATH: ['/nope', '/usr/bin'].join(require('path').delimiter) }, (f) => { if (!/usr.bin.parec$/.test(f.replace(/\\/g, '/'))) throw new Error('no'); }).replace(/\\/g, '/'), '/usr/bin/parec');
  assert.strictEqual(nl.findParec({ PATH: '' }, () => {}), null);

  // ---- Open at Login on Linux: the XDG autostart entry ----
  {
    assert.strictEqual(al.autostartDir({}, '/home/a'), '/home/a/.config/autostart');
    assert.strictEqual(al.autostartDir({ XDG_CONFIG_HOME: '/cfg' }, '/home/a'), '/cfg/autostart');
    assert.strictEqual(al.autostartDir({ XDG_CONFIG_HOME: 'relative' }, '/home/a'), '/home/a/.config/autostart', 'a relative XDG_CONFIG_HOME is ignored (the spec)');
    assert.strictEqual(al.launchPath({ APPIMAGE: '/home/a/Apps/Companion.AppImage' }, '/tmp/.mount_x/companion'), '/home/a/Apps/Companion.AppImage', 'the AppImage, not its mount');
    assert.strictEqual(al.launchPath({}, '/opt/Companion/companion'), '/opt/Companion/companion');
    assert.strictEqual(al.execQuoted('/home/a/My Apps/C 100%.AppImage'), '"/home/a/My Apps/C 100%%.AppImage"');
    for (const bad of ['/a/"b', '/a/$b', '/a/`b', '/a/\\b', '/a/b\nc', '']) assert.strictEqual(al.execQuoted(bad), null);
    const entry = al.desktopEntry('/opt/Companion/companion');
    assert.match(entry, /^\[Desktop Entry\]\nType=Application\n/);
    assert.match(entry, /\nExec="\/opt\/Companion\/companion"\n/);
    assert.ok(entry.includes(al.MARK));
    const files = new Map();
    const fsStub = {
      readFileSync: (f) => { if (!files.has(f)) throw new Error('ENOENT'); return files.get(f); },
      writeFileSync: (f, t) => files.set(f, t),
      unlinkSync: (f) => files.delete(f),
      mkdirSync: () => {},
    };
    const deps = { fsImpl: fsStub, env: { APPIMAGE: '/home/a/C.AppImage' }, home: '/home/a', execPath: '/tmp/.mount/c' };
    const file = '/home/a/.config/autostart/' + al.FILE_NAME;
    assert.deepStrictEqual(al.setOpenAtLogin(true, deps), { ok: true });
    assert.ok(files.get(file).includes('Exec="/home/a/C.AppImage"'));
    assert.strictEqual(al.isOpenAtLogin(deps), true);
    assert.deepStrictEqual(al.setOpenAtLogin(false, deps), { ok: true });
    assert.strictEqual(files.has(file), false);
    assert.deepStrictEqual(al.setOpenAtLogin(false, deps), { ok: true }, 'off when already off');
    files.set(file, '[Desktop Entry]\nExec=someone-else\n');
    assert.strictEqual(al.setOpenAtLogin(false, deps).ok, false, "a file we did not write is left alone");
    assert.ok(files.has(file));
    assert.strictEqual(al.setOpenAtLogin(true, { ...deps, env: {}, execPath: 'relative' }).ok, false);
  }

  // ---- the Voice ⇄ Typing shortcut: Ctrl+Alt+T stays on Windows; Linux's terminal keeps it there ----
  assert.strictEqual(sk.switchShortcut(undefined, 'win32'), 'Control+Alt+T');
  assert.strictEqual(sk.switchShortcut(undefined, 'linux'), 'Control+Alt+Y');
  assert.strictEqual(sk.switchShortcut('Control+Alt+T', 'linux'), 'Control+Alt+Y', "Ubuntu's terminal shortcut is never taken on Linux");
  assert.ok(!sk.choices('linux').includes('Control+Alt+T'));
  assert.strictEqual(sk.switchShortcut('Control+Alt+U', 'linux'), 'Control+Alt+U');
  assert.strictEqual(sk.switchShortcut('off', 'linux'), '');
  assert.strictEqual(sk.switchShortcut('Control+Q', 'win32'), 'Control+Alt+T');
  for (const p of ['win32', 'linux']) assert.strictEqual(new Set(sk.choices(p)).size, 3);

  console.log('notes, open at login and the switch shortcut on Linux: ok');
})();
