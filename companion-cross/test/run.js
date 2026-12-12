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

console.log('companion-cross logic: all checks pass');
