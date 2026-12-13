// Reading the text in a picture, on this computer: tesseract.js with the English data that ships in the app.
// Nothing is fetched; the worker starts the first time it is asked and is kept.
const fs = require('fs');
const path = require('path');

let worker = null;
async function start(dir) {
  if (worker) return worker;
  const { createWorker } = require('tesseract.js');
  // The library reads a plain file only from its "cache" folder (inside Electron it treats the data's own
  // path as a web address). So the data that ships in the app is put there once, as the file it looks for.
  const shipped = path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int', 'eng.traineddata.gz');
  const kept = path.join(dir, 'eng.traineddata');
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(kept) || fs.statSync(kept).size !== fs.statSync(shipped).size) fs.copyFileSync(shipped, kept);
  worker = await createWorker('eng', 1, {
    cachePath: dir,
    cacheMethod: 'readOnly',
    errorHandler: (err) => console.error('reading text', err), // told to the caller by the rejected promise, not thrown at the app
  });
  return worker;
}

/** The text in a PNG, lines kept, blank edges trimmed. `dir` is a folder of the app's own to keep the language data in. */
async function readText(png, dir) {
  const w = await start(dir);
  const { data } = await w.recognize(png);
  return String(data.text || '').split('\n').map((l) => l.trimEnd()).join('\n').trim();
}

async function stop() {
  if (worker) { const w = worker; worker = null; await w.terminate(); }
}

module.exports = { readText, stop };
