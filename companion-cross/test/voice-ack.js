// A typed request counts as sent only once FriedLiver says it got it (`got`), not once it was written to the socket
// (required by test/run.js): a stand-in FriedLiver on a real pipe (a socket on Linux), answering as the editor's
// host/voiceLink.ts does, or not at all, or as an older FriedLiver that never answers.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { VoiceLink } = require('../src/voice-link.js');
const vo = require('../src/voice.js');

// Long enough for a busy test run to answer in (it ran with the others at once), short enough to wait for.
const ACK = 600;
let focused = 0;

/**
 * A stand-in FriedLiver. `ready`: what its ready says ('acks', 'older': no acks, 'none': never ready). `typed`: what it
 * does with a typed line that has an id: 'got' (answers, after `lateMs`), 'quiet' (reads it, never answers), 'close'.
 */
async function editor({ ready = 'acks', typed = 'got', lateMs = 0 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-voice-ack-'));
  const hex = crypto.randomBytes(8).toString('hex');
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\friedliver-voice-${process.pid}-${hex}` : path.join(dir, `voice-${process.pid}.sock`);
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
        const m = JSON.parse(l);
        seen.push(m);
        if (m.type === 'hello' && ready !== 'none') say(s, { type: 'ready', workspace: 'shop', ...(ready === 'acks' ? { acks: true } : {}) });
        if (m.type !== 'typed' || !m.id) continue;
        if (typed === 'close') s.destroy();
        else if (typed === 'got') {
          // Another line's got first: it settles nothing.
          say(s, { type: 'got', id: 'tother' });
          setTimeout(() => say(s, { type: 'got', id: m.id }), lateMs);
        }
      }
    });
  });
  await new Promise((r) => server.listen(address, r));
  fs.writeFileSync(path.join(dir, `voice-${process.pid}.json`), JSON.stringify({ version: 1, pid: process.pid, address, token: 'c'.repeat(32), focusedAt: ++focused }));
  return { dir, seen, server, address };
}

/** Types `text` once through a fresh link: how it went, its id, and the replies passed on to the app. */
async function typeOnce(ed, text = 'and make it bold') {
  const replies = [];
  const link = new VoiceLink((r) => replies.push(r), ed.dir, { ackMs: ACK });
  assert.strictEqual(await link.connect(), true);
  const id = link.newId();
  const how = await link.deliverHow(vo.wire.typed(text, id), id);
  link.close();
  ed.server.close();
  return { how, id, replies };
}

module.exports = (async () => {
  // The wire: an id goes out only when it is one the editor takes; the replies parse `got` and `acks`.
  assert.strictEqual(JSON.parse(vo.wire.typed('x')).id, undefined);
  assert.strictEqual(JSON.parse(vo.wire.typed('x', 't1')).id, 't1');
  assert.strictEqual(JSON.parse(vo.wire.typed('x', 'no id!')).id, undefined);
  assert.ok(/^[A-Za-z0-9_-]{1,40}$/.test(new VoiceLink(() => {}).newId()), 'an id the editor takes');
  assert.deepStrictEqual(vo.parseReply('{"v":1,"type":"got","id":"t1"}'), { type: 'got', id: 't1' });
  assert.strictEqual(vo.parseReply('{"v":1,"type":"got","id":"no id!"}'), null);
  assert.strictEqual(vo.parseReply('{"v":1,"type":"got"}'), null);
  assert.strictEqual(vo.parseReply('{"v":1,"type":"ready","workspace":"w"}').acks, false, 'an older ready: no acks');
  assert.strictEqual(vo.parseReply('{"v":1,"type":"ready","workspace":"w","acks":true}').acks, true);

  // Got it: 'sent' on its own `got`, and `got` is never passed on as a reply to show.
  const ok = await editor();
  const taken = await typeOnce(ok);
  assert.strictEqual(taken.how, 'sent', 'FriedLiver said it got it');
  assert.deepStrictEqual(taken.replies, [{ type: 'ready', workspace: 'shop', acks: true }], 'ready reaches the app; got does not');
  assert.strictEqual(ok.seen.find((m) => m.type === 'typed').id, taken.id, 'the line carries its id');

  // Read, but never answered (taking it failed, or FriedLiver hangs): not sent, so the draft stays.
  assert.strictEqual((await typeOnce(await editor({ typed: 'quiet' }))).how, 'unanswered');
  // Something listens and reads, but never even says ready: no success either.
  assert.strictEqual((await typeOnce(await editor({ ready: 'none', typed: 'quiet' }))).how, 'unanswered');
  // A got after the wait: it already counted as not answered, and the late one breaks nothing.
  assert.strictEqual((await typeOnce(await editor({ lateMs: ACK * 3 }))).how, 'unanswered');
  // The link closes before FriedLiver answers.
  assert.strictEqual((await typeOnce(await editor({ typed: 'close' }))).how, 'lost');
  // An older FriedLiver (its ready says nothing of acks) never answers: written is all that can be known, as before.
  assert.strictEqual((await typeOnce(await editor({ ready: 'older', typed: 'quiet' }))).how, 'sent', 'older FriedLiver: as before');

  // Held while FriedLiver starts: answered only once it listens and says it got it.
  {
    const later = await editor();
    const file = fs.readdirSync(later.dir).find((f) => f.endsWith('.json'));
    const kept = fs.readFileSync(path.join(later.dir, file));
    fs.rmSync(path.join(later.dir, file));
    const link = new VoiceLink(() => {}, later.dir, { ackMs: ACK });
    const started = new Promise((resolve) => link.startEditor(() => {}, resolve, { everyMs: 20, waitMs: 5000 }));
    const id = link.newId();
    let answered = null;
    const held = link.deliverHow(vo.wire.typed('and the PDF', id), id).then((h) => (answered = h));
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(answered, null, 'held: not answered yet');
    fs.writeFileSync(path.join(later.dir, file), kept);
    assert.strictEqual(await started, true);
    assert.strictEqual(await held, 'sent', 'held, written once it listens, then answered');
    link.close();
    later.server.close();
  }

  // Closed by the app: what still waits is answered at once, not after the wait.
  {
    const quiet = await editor({ typed: 'quiet' });
    const link = new VoiceLink(() => {}, quiet.dir, { ackMs: 60_000 });
    await link.connect();
    const id = link.newId();
    const waiting = link.deliverHow(vo.wire.typed('x', id), id);
    await new Promise((r) => setTimeout(r, 50));
    const t0 = Date.now();
    link.close();
    assert.strictEqual(await waiting, 'lost');
    assert.ok(Date.now() - t0 < 1000, 'answered at once');
    quiet.server.close();
  }

  // main.js: a typed request carries an id and waits for it; not answered, the draft stays with a plain reason.
  const mainJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(mainJs.includes('const delivered = voiceLink.deliverHow(voice.wire.typed(t, id), id);'));
  assert.ok(/unanswered: "Not sent: FriedLiver didn't answer\./.test(mainJs), 'not answered: said, and the draft is kept');
  console.log('typed requests answered by FriedLiver: ok');
})();
