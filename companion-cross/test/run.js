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

console.log('companion-cross logic: all checks pass');
