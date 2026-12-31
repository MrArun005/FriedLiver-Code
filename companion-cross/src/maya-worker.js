// Maya's voice in its own process (Electron's utilityProcess): the model's memory and threads stay out of the app,
// and ending the process gives all of it back. The app sends { kind: 'say', id, text }, { kind: 'cancel', id } or
// { kind: 'warm' }; this answers { kind: 'piece', id, samples, rate, text, last }, { kind: 'done', id },
// { kind: 'error', id, message } and { kind: 'ready' }.
const { Maya } = require('./maya.js');

const port = process.parentPort;
const dir = process.argv.find((a) => a.startsWith('--maya-dir='))?.slice('--maya-dir='.length) || '';
// The app ends this process after a quiet spell: here the model is kept for as long as the process lives.
const maya = new Maya({ dir, idleMs: 0 });
const cancelled = new Set();

port.on('message', async ({ data }) => {
  if (!data || typeof data !== 'object') return;
  if (data.kind === 'cancel') { cancelled.add(data.id); return; }
  if (data.kind === 'warm') {
    try { await maya.load(); port.postMessage({ kind: 'ready' }); } catch (e) { port.postMessage({ kind: 'error', id: null, message: String(e.message || e) }); }
    return;
  }
  if (data.kind !== 'say' || typeof data.text !== 'string') return;
  const id = data.id;
  try {
    await maya.say(data.text, {
      cancelled: () => cancelled.has(id),
      onPiece: ({ samples, rate, text, last, leadMs }) => port.postMessage({ kind: 'piece', id, samples, rate, text, last, leadMs }),
    });
    port.postMessage({ kind: 'done', id, cancelled: cancelled.has(id) });
  } catch (e) {
    port.postMessage({ kind: 'error', id, message: String(e.message || e) });
  } finally {
    cancelled.delete(id);
  }
});
