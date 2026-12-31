// FriedLiver behind Maya (src/behind.js): found only where an installer puts it and when it says it can, started with no
// window, started again when it ends by itself and not when it is closed, and what was under way is said, never redone.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const b = require('../src/behind.js');
const { VoiceLink, START_HIDDEN_FILE } = require('../src/voice-link.js');

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

module.exports = (async () => {
  assert.deepStrictEqual(b.places('win32', { LOCALAPPDATA: 'C:\\U\\Local', ProgramFiles: 'C:\\PF' }), ['C:\\U\\Local\\Programs\\FriedLiver\\FriedLiver.exe', 'C:\\PF\\FriedLiver\\FriedLiver.exe']);
  assert.deepStrictEqual(b.places('darwin', {}), []);
  const can = (o) => ({ list: ['/a/friedliver', '/b/friedliver'], read: (f) => { if (!o[f.split(path.sep).join('/')]) throw new Error('none'); return JSON.stringify(o[f.split(path.sep).join('/')]); } });
  const pkg = (d) => `/${d}/resources/app/extensions/friedliver-agents/package.json`;
  assert.strictEqual(b.find(can({ [pkg('a')]: { version: '0.1.1' }, [pkg('b')]: { behindMaya: true } })), '/b/friedliver');
  assert.strictEqual(b.find(can({ [pkg('a')]: { version: '0.1.1' } })), null, 'an older one would open a window');
  assert.strictEqual(require('../../extensions/friedliver-agents/package.json').behindMaya, true, 'this one can');

  const ran = [];
  await b.start('/b/friedliver', { failsMs: 5, env: { HOME: '/h', ELECTRON_RUN_AS_NODE: '1', VSCODE_PID: '4' }, run: (...a) => { ran.push(a); const c = new EventEmitter(); c.unref = () => ran.push('left alone'); setImmediate(() => c.emit('spawn')); return c; } });
  assert.deepStrictEqual([ran[0][0], ran[0][1], ran[0][2].detached, ran[0][2].env, ran[1]], ['/b/friedliver', ['--behind-maya'], true, { HOME: '/h' }, 'left alone']);
  await assert.rejects(b.start('/none', { run: () => { const c = new EventEmitter(); setImmediate(() => c.emit('error', new Error('ENOENT'))); return c; } }), /ENOENT/);
  await assert.rejects(b.start('/b', { run: () => { const c = new EventEmitter(); c.unref = () => {}; setImmediate(() => { c.emit('spawn'); c.emit('exit', 1); }); return c; } }), /ended with 1/);

  assert.strictEqual(b.whyEnded({ pid: 1, file: 'x' }, { alive: () => true }), null);
  assert.strictEqual(b.whyEnded({ pid: 1, file: 'x' }, { alive: () => false, there: () => true }), 'crashed');
  assert.strictEqual(b.whyEnded({ pid: 1, file: 'x' }, { alive: () => false, there: () => false }), 'closed');

  let how = 'crashed', starts = 0, ok = true, now = 0;
  const said = [];
  const w = new b.Behind({ readyMs: 25, restart: async () => { starts++; return ok; }, ended: () => how, say: (text, aloud) => said.push([text, !!aloud]), now: () => now, lookMs: 5 });
  // Until something was said, or, where nothing should be, long enough for it.
  const goes = async (quiet = false) => { w.gone({ pid: 1 }); w.gone({ pid: 1 }); const from = said.length; for (let i = 0; i < (quiet ? 20 : 400) && said.length === from; i++) await tick(10); };
  w.heard({ type: 'started', text: 'Email the report to Dana' });
  w.heard({ type: 'sent', text: 'and copy Lee' });
  await goes();
  assert.strictEqual(starts, 1, 'once');
  assert.deepStrictEqual(said.pop(), ['FriedLiver stopped unexpectedly. It runs again. You had asked: “Email the report to Dana” and 1 more. I don’t know how much of it was done, and I did not start it again.', true]);
  w.heard({ type: 'started', text: 'x' });
  w.heard({ type: 'stopped', working: true });
  w.heard({ type: 'done' });
  await goes();
  assert.deepStrictEqual(said.pop(), ['FriedLiver stopped unexpectedly. It runs again.', false], 'nothing under way: shown, not said');
  // It knows itself what was done: that is said by it, and only that it runs again by her.
  w.heard({ type: 'started', text: 'Pay the bill' });
  w.restart = async () => { starts++; setTimeout(() => w.heard({ type: 'ready', recovered: true }), 1); return true; };
  await goes();
  await tick(20);
  assert.deepStrictEqual(said.pop(), ['FriedLiver stopped unexpectedly. It runs again.', false]);
  // Started already by words of the person's, before she looked: what it says of itself counts the same.
  w.heard({ type: 'started', text: 'Pay the bill' });
  w.again = w.again.slice(1);
  w.restart = async () => true;
  w.gone({ pid: 1 });
  w.heard({ type: 'ready', recovered: true });
  for (let i = 0; i < 400 && !said.length; i++) await tick(10);
  assert.deepStrictEqual(said.pop(), ['FriedLiver stopped unexpectedly. It runs again.', false]);
  w.restart = async () => { starts++; return ok; };
  w.again = w.again.slice(1); starts--;
  how = 'closed';
  await goes(true);
  how = null;
  await goes(true);
  assert.deepStrictEqual([starts, said.length], [2, 0], 'closed by the person, or only loaded anew: nothing');
  how = 'crashed';
  ok = false;
  await goes();
  assert.match(said.pop()[0], /did not start again/);
  await goes();
  assert.strictEqual(starts, 3, 'not for ever');
  assert.match(said.pop()[0], /keeps stopping/);
  now = b.AGAIN_MS + 1;
  await goes();
  assert.strictEqual(starts, 4);

  // The link tells when the window's side goes, not when she closes it herself; and the note says that no window shows.
  if (process.platform !== 'win32') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'behind-'));
    const gone = [];
    const address = path.join(dir, 'voice-1.sock');
    let last;
    const server = require('net').createServer((s) => { last = s; s.on('error', () => {}); s.resume(); });
    await new Promise((r) => server.listen(address, r));
    const file = path.join(dir, `voice-${process.pid}.json`);
    const link = new VoiceLink(() => {}, dir, { onGone: (l) => gone.push(l) });
    const started = new Promise((r) => link.startEditor(() => {
      assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, START_HIDDEN_FILE), 'utf8')).behind, true);
      fs.writeFileSync(file, JSON.stringify({ version: 1, pid: process.pid, address, token: 'a'.repeat(32), focusedAt: 1 }));
    }, r, { everyMs: 10, waitMs: 3000, behind: true }));
    const alsoStarted = link.whenStarted(); // the same start, waited for by another
    assert.strictEqual(await started, true);
    assert.strictEqual(await alsoStarted, true);
    await tick(20);
    last.destroy();
    await tick(30);
    assert.deepStrictEqual(gone, [{ pid: process.pid, file }]);
    await link.connect();
    link.close();
    await tick(30);
    assert.strictEqual(gone.length, 1);

    // Where it does not come up that way (its program ends, or nothing listens), it is started as before, once, and what
    // was said meanwhile is sent then; with no other way, it is told that it did not start.
    fs.rmSync(file);
    for (const how of ['ends', 'silent']) {
      const heard = [];
      server.once('connection', (s) => s.on('data', (d) => heard.push(String(d))));
      let ways = 0;
      const other = new VoiceLink(() => {}, dir);
      const up = new Promise((r) => other.startEditor(async () => { if (how === 'ends') throw new Error('ended with 1'); }, r, { everyMs: 10, waitMs: 3000, insteadMs: how === 'ends' ? 60_000 : 50, behind: true, instead: () => {
        ways++;
        assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, START_HIDDEN_FILE), 'utf8')).behind, undefined);
        fs.writeFileSync(file, JSON.stringify({ version: 1, pid: process.pid, address, token: 'a'.repeat(32), focusedAt: 1 }));
      } }));
      other.send('{"asked":"meanwhile"}\n');
      assert.deepStrictEqual([await up, ways], [true, 1], how);
      await tick(30);
      assert.ok(heard.join('').includes('meanwhile'), how);
      other.close();
      fs.rmSync(file);
    }
    const none = new VoiceLink(() => {}, dir);
    assert.strictEqual(await new Promise((r) => none.startEditor(async () => { throw new Error('ended'); }, r, { everyMs: 10, waitMs: 3000, behind: true, instead: () => { throw new Error('not now'); } })), false);
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // main.js: only through the menu's own switch, and never a request again.
  const mainJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(mainJs.includes('settings.behind !== false && settings.setupDone ? behind.find() : null'));
  // Closed while she listened, FriedLiver is started again for what was said then, which waits for it; no words start nothing.
  const from = mainJs.indexOf('async function sendWords(');
  const link = (o) => ({ open: false, starting: false, sent: [], connect: async () => false, send(l) { this.sent.push(l); }, ...o });
  const say = async (voiceLink, words = true) => { const ran = []; await new Function('voiceLink', 'startEditorForVoice', `${mainJs.slice(from, mainJs.indexOf('\n}', from) + 2)} return sendWords;`)(voiceLink, () => { ran.push('start'); return true; })('line', words); return [ran, voiceLink.sent]; };
  assert.deepStrictEqual(await say(link({})), [['start'], ['line']]);
  assert.deepStrictEqual(await say(link({ connect: async () => true })), [[], ['line']], 'another window took over');
  assert.deepStrictEqual(await say(link({ open: true })), [[], ['line']]);
  assert.deepStrictEqual(await say(link({ starting: true })), [[], ['line']]);
  assert.deepStrictEqual(await say(link({}), false), [[], ['line']]);
  assert.ok(mainJs.includes('sendWords(voice.wire.final('));
  assert.ok(mainJs.includes('{ behind: !!program, instead: program ? openInstead : null }') && mainJs.includes('const behindProgram = () => (behindFailed ? null'), 'and the way from before where it does not start');
  assert.ok(mainJs.includes('behindNow.heard(r);') && mainJs.includes('setTimeout(startBehind, 3000);'));
  console.log('FriedLiver behind Maya: ok');
})();
