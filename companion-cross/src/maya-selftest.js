// The packaged app's own check of Maya's voice, and of the recognizer that hears "stop" (run by scripts/check-package.js with COMPANION_MAYA_SELFTEST set to a
// file): her model and runtime are found where the installer put them, one sentence is made in her own process, and
// what happened is written to that file. Nothing else of the app starts; it quits when done.
const { app, utilityProcess } = require('electron');
const fs = require('fs');
const path = require('path');
const maya = require('./maya.js');
const { Keywords } = require('./keywords.js');

function run(out) {
  app.whenReady().then(async () => {
    const dir = path.join(process.resourcesPath, 'maya');
    const result = { dir, present: maya.present(dir), pieces: 0, samples: 0, firstMs: null, stopWords: null, error: null };
    // The recognizer starts with its model from resources/keywords, in its own process.
    result.stopWords = await new Promise((resolve) => {
      const k = new Keywords({ fork: () => utilityProcess.fork(path.join(__dirname, 'keywords-worker.js'), [], { serviceName: 'Stop words self-test', stdio: 'ignore' }), onFailure: (err) => resolve(err.message) });
      k.start();
      const look = setInterval(() => { if (k.ready) { clearInterval(look); k.stop(); resolve('ready'); } }, 50);
      setTimeout(() => { clearInterval(look); resolve('timed out'); }, 60_000);
    });
    const write = () => { fs.writeFileSync(out, JSON.stringify(result)); app.quit(); };
    if (!result.present) { result.error = 'the model is not in resources/maya'; write(); return; }
    const child = utilityProcess.fork(path.join(__dirname, 'maya-worker.js'), [`--maya-dir=${dir}`], { serviceName: 'Maya self-test', stdio: 'ignore' });
    const started = Date.now();
    child.on('message', (m) => {
      if (m.kind === 'piece') { result.pieces++; result.samples += m.samples.length; result.firstMs = result.firstMs ?? Date.now() - started; }
      else if (m.kind === 'done' || m.kind === 'error') { if (m.kind === 'error') result.error = m.message; child.kill(); write(); }
    });
    child.on('exit', (code) => { if (!result.pieces && !result.error) { result.error = `the voice process exited with ${code}`; write(); } });
    child.postMessage({ kind: 'say', id: 1, text: 'Hello, I am Maya.' });
    setTimeout(() => { result.error = result.error || 'timed out'; write(); }, 120_000);
  });
}

module.exports = { run };
