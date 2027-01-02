const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { look } = require('../src/allowed');
const { Keys } = require('../src/keys');
const { spoken } = require('../src/words');
const icons = require('../scripts/icons');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'maya-test-'));
/** safeStorage's shape; what is locked is not readable in the file. */
const safe = (on, backend = 'gnome_libsecret') => ({
  isEncryptionAvailable: () => on, getSelectedStorageBackend: () => backend,
  encryptString: (s) => Buffer.from(s, 'utf8').map((b) => b ^ 0x5a), decryptString: (b) => b.map((x) => x ^ 0x5a).toString('utf8'),
});

test('a key is kept locked, and read again at the next start', () => {
  const file = path.join(temp(), 'sub', 'keys.json');
  const keys = new Keys(file, safe(true));
  keys.set('https://a/v1', 'sk-secret');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('sk-secret'));
  const again = new Keys(file, safe(true));
  assert.equal(again.get('https://a/v1'), 'sk-secret');
  assert.equal(again.get('https://b/v1'), undefined);
  assert.equal(again.has('toString'), false);
  again.set('https://a/v1', '');
  assert.equal(new Keys(file, safe(true)).has('https://a/v1'), false);
});
test('where nothing can lock it, a key is never written down', () => {
  for (const s of [safe(false), ...(process.platform === 'linux' ? [safe(true, 'basic_text')] : [])]) {
    const file = path.join(temp(), 'keys.json');
    const keys = new Keys(file, s);
    assert.equal(keys.lasting, false);
    keys.set('https://a/v1', 'sk-secret');
    assert.equal(keys.get('https://a/v1'), 'sk-secret');
    assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  }
});

test('Windows lets her use apps; Linux needs its programs, and pictures need X11', async () => {
  assert.deepEqual(await look({ platform: 'win32' }), { uses: true, sees: true, missing: [] });
  const linux = (env, without = [], controls = true) => look({ platform: 'linux', env, has: (p) => !without.includes(p), controls: async () => controls });
  assert.deepEqual(await linux({ XDG_SESSION_TYPE: 'x11' }), { uses: true, sees: true, missing: [], can: true });
  const wayland = await linux({ XDG_SESSION_TYPE: 'wayland' });
  assert.deepEqual([wayland.uses, wayland.sees, wayland.wayland], [true, false, true]);
  const bare = await linux({}, ['xdotool', 'xprop', 'xwininfo'], false);
  assert.deepEqual(bare.missing, ['xdotool', 'x11-utils', 'python3-gi', 'python3-gi-cairo', 'gir1.2-atspi-2.0', 'gir1.2-gtk-3.0', 'at-spi2-core']);
  assert.equal(bare.how, 'sudo apt-get install xdotool x11-utils python3-gi python3-gi-cairo gir1.2-atspi-2.0 gir1.2-gtk-3.0 at-spi2-core');
  assert.equal(bare.can, true);
  const fedora = await linux({}, ['xdotool', 'apt-get']);
  assert.match(fedora.how, /^sudo dnf install xdotool /);
  assert.equal(fedora.can, undefined);
});

test('what she says: no marks, and only the first sentences of a long answer', () => {
  assert.equal(spoken('Done. **Dentist** is in [your calendar](https://x.y/z),\n`10:00`.'), 'Done. Dentist is in your calendar, 10:00.');
  const long = spoken(`${'One sentence here. '.repeat(30)}`);
  assert.ok(long.length <= 280 && long.endsWith('here.'));
  assert.equal(spoken('a'.repeat(400)).length, 280);
});

test('her icons are what scripts/icons.js draws', () => {
  // The same picture, however it is packed by the zlib of this Node: what is inside each PNG.
  const pixels = (png) => zlib.inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  for (const [name, make] of Object.entries(icons.FILES)) {
    const was = fs.readFileSync(path.join(__dirname, '..', 'src', name)), now = make();
    const at = name.endsWith('.ico') ? [...Array(was.readUInt16LE(4)).keys()].map((i) => [was.readUInt32LE(18 + 16 * i), now.readUInt32LE(18 + 16 * i)]) : [[0, 0]];
    for (const [a, b] of at) assert.ok(pixels(was.subarray(a)).equals(pixels(now.subarray(b))), name);
  }
});
