// Her voice in a process of its own (Electron's utilityProcess, or a plain Node in a test): one Kokoro model for both of
// them, her voice and the guest's of a demo. Says what companion-cross/src/maya-worker.js says, each line with `who`.
const fs = require('fs');
const { Maya } = require('../shared/maya.js');

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) || '';
const port = process.parentPort || { on: (_m, fn) => process.on('message', (data) => fn({ data })), postMessage: (m) => process.send(m) };
const maya = new Maya({ dir: arg('dir'), idleMs: 0 });
/** The guest speaks with her model: only the voice is his. His words are never one of her recordings (speed 1). */
const guest = new Maya({ dir: arg('dir'), idleMs: 0 });
guest.load = async () => {
  await maya.load();
  guest.session = maya.session;
  guest.lexicon = maya.lexicon;
  if (!guest.voice) { const b = fs.readFileSync(arg('guest')); guest.voice = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
};
const GUEST_SPEED = 1.02;
const cancelled = new Set();

port.on('message', async ({ data: m }) => {
  if (!m || typeof m !== 'object') return;
  const key = `${m.who}:${m.id}`;
  const say = (o) => port.postMessage({ who: m.who, ...o });
  if (m.kind === 'cancel') { cancelled.add(key); return; }
  const voice = m.who === 'guest' ? guest : maya;
  if (m.kind === 'warm') {
    try { await voice.load(); say({ kind: 'ready' }); } catch (e) { say({ kind: 'error', id: null, message: String(e.message || e) }); }
    return;
  }
  if (m.kind !== 'say' || typeof m.text !== 'string') return;
  try {
    await voice.say(m.text, {
      ...(m.who === 'guest' ? { speed: GUEST_SPEED } : {}),
      cancelled: () => cancelled.has(key),
      onPiece: ({ samples, rate, text, last, leadMs }) => say({ kind: 'piece', id: m.id, samples: Float32Array.from(samples), rate, text, last, leadMs }),
    });
    say({ kind: 'done', id: m.id });
  } catch (e) {
    say({ kind: 'error', id: m.id, message: String(e.message || e) });
  } finally {
    cancelled.delete(key);
  }
});
