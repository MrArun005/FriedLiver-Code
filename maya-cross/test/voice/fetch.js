// Everything she fetches on first use, into a folder, each file checked as she checks it; and how long the small brain
// takes to answer on this computer.      node test/voice/fetch.js <folder>
const path = require('path');
const { download, FILES } = require('../../src/shared/maya.js');
const { GUEST } = require('../../src/voice/voices.js');
const { Exact } = require('../../src/voice/hearing.js');
const { localBrain } = require('../../src/brain.js');

const dir = path.resolve(process.argv[2]);
const timed = async (what, work) => { const at = Date.now(); const why = await work(); console.log(`${what}: ${why ?? 'ok'} in ${Date.now() - at} ms`); if (why) process.exitCode = 1; };
(async () => {
  const vendor = path.join(__dirname, '..', '..', 'vendor');
  await timed('her voice and the guest’s', () => download(path.join(dir, 'voice'), { files: { ...FILES, guest: GUEST } }).then(() => null, (e) => e.message));
  await timed('whisper', () => new Exact({ dir: path.join(dir, 'whisper'), resources: vendor }).prepare());
  const brain = localBrain({ dataDir: dir, resourcesDir: vendor, log: (l) => console.log(l) });
  await timed('the small brain', () => brain.prepare());
  for (const words of ['it is way too loud in here', 'make this window as big as it goes', 'write a letter to my landlord']) { const at = Date.now(); console.log(`"${words}": ${await brain.ask(words)} in ${Date.now() - at} ms`); }
  brain.dispose();
})();
