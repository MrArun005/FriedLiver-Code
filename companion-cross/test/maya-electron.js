// Run by test/maya-live.js inside Electron: Maya's worker in its own process (utilityProcess), as the app runs it.
// Writes what happened to the JSON file named on the command line: how long loading and each piece took, and the
// sound (24 kHz samples, as an array of numbers per piece).
const { app, utilityProcess } = require('electron');
const fs = require('fs');
const path = require('path');

const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
const dir = process.argv.find((a) => a.startsWith('--maya-dir='))?.slice(11);
const text = process.argv.find((a) => a.startsWith('--text='))?.slice(7);

app.whenReady().then(() => {
  const result = { pieces: [], loadMs: null, error: null };
  const started = Date.now();
  const child = utilityProcess.fork(path.join(__dirname, '..', 'src', 'maya-worker.js'), [`--maya-dir=${dir}`], { serviceName: 'Maya check', stdio: 'inherit' });
  const finish = () => { fs.writeFileSync(out, JSON.stringify(result)); child.kill(); app.quit(); };
  let saidAt = 0;
  child.on('message', (m) => {
    if (m.kind === 'ready') { result.loadMs = Date.now() - started; saidAt = Date.now(); child.postMessage({ kind: 'say', id: 1, text }); }
    else if (m.kind === 'piece') result.pieces.push({ atMs: Date.now() - saidAt, rate: m.rate, samples: Array.from(m.samples, (x) => Math.round(x * 10000) / 10000), last: m.last });
    else if (m.kind === 'done') finish();
    else if (m.kind === 'error') { result.error = m.message; finish(); }
  });
  child.on('exit', (code) => { if (!fs.existsSync(out)) { result.error = `the worker exited with ${code}`; fs.writeFileSync(out, JSON.stringify(result)); app.quit(); } });
  child.postMessage({ kind: 'warm' });
  setTimeout(() => { result.error = 'timed out'; finish(); }, 180_000);
});
