// What ships is whole: the unpacked app (which every package is made from) holds her engine, what she hears, speaks and
// thinks with, each licence, and nothing of another system.       node scripts/check-package.js [dist]
const fs = require('fs');
const path = require('path');

const dist = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist'));
const win = process.platform === 'win32';
const root = path.join(dist, win ? 'win-unpacked' : 'linux-unpacked');
const exe = win ? '.exe' : '';
const ort = 'resources/app.asar.unpacked/node_modules/onnxruntime-node/bin/napi-v6';
const need = [
  `${win ? 'Maya' : 'maya'}${exe}`, 'resources/app.asar', 'resources/LICENSES.txt', 'LICENSE.electron.txt', 'LICENSES.chromium.html',
  ...['maya', 'bridge', 'openai-agent', 'agy-acp'].map((f) => `resources/engine/dist/${f}.js`),
  `${ort}/${process.platform}/x64/onnxruntime_binding.node`,
  `resources/app.asar.unpacked/node_modules/@koromix/koffi-${process.platform}-x64`,
  ...(win ? ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'] : ['resources/engine/bin/friedliver-ui', 'resources/engine/bin/friedliver-screen']),
  // scripts/native.sh makes these.
  ...(fs.existsSync(path.join(__dirname, 'native.sh')) ? [`resources/whisper/whisper-cli${exe}`, 'resources/whisper/LICENSE.txt', `resources/ear/maya-ear${exe}`, 'resources/ear/en.tzf', 'resources/ear/silero_vad.onnx', 'resources/ear/LICENSE.txt', `resources/brain/llama-server${exe}`] : []),
];
const missing = need.filter((f) => !fs.existsSync(path.join(root, f)));
const others = ['darwin', win ? 'linux' : 'win32'].filter((o) => fs.existsSync(path.join(root, ort, o)));
if (!win) for (const f of need.filter((x) => /engine\/bin|whisper-cli|maya-ear|llama-server/.test(x))) if (!missing.includes(f) && !(fs.statSync(path.join(root, f)).mode & 0o111)) missing.push(`${f} (it cannot be run)`);
if (missing.length || others.length) {
  console.error(`::error::${[missing.length && `missing in the app: ${missing.join(', ')}`, others.length && `shipped for nothing: ${others.join(', ')}`].filter(Boolean).join('; ')}`);
  process.exit(1);
}
console.log(`the app is whole: ${need.length} things looked for`);
