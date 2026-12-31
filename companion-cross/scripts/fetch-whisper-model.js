// whisper's model for the Windows installer (vendor/whisper, shipped as resources/whisper), from the commit and with the
// SHA-256 pinned in src/whisper.js: a computer that may not download it hears as well as any other.
const path = require('path');
const whisper = require('../src/whisper.js');

const dir = path.join(__dirname, '..', 'vendor', 'whisper');
(async () => {
  if (!(await whisper.modelReady(dir))) await whisper.download(dir);
  if (!(await whisper.modelReady(dir))) throw new Error('the model does not match its checksum');
  console.log(`whisper's model: ${whisper.modelPath(dir)}`);
})().catch((err) => { console.error(`::error::${err.message}`); process.exit(1); });
