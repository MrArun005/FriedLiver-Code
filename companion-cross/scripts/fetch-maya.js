// Maya's model and voice for a build: downloaded from Hugging Face at the commit pinned in src/maya.js into
// vendor/maya, each checked against its SHA-256 before it is kept (a mismatch stops the build). Files already there and
// matching are kept. The app ships them as resources/maya.
//   node scripts/fetch-maya.js [dir]
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const path = require('path');
const { FILES } = require('../src/maya.js');

const dir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'vendor', 'maya'));
fs.mkdirSync(dir, { recursive: true });

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}
function get(url, out, hops = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'friedliver-companion-build' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 5) {
        res.resume();
        resolve(get(new URL(res.headers.location, url).toString(), out, hops + 1));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`${url}: HTTP ${res.statusCode}`)); return; }
      const file = fs.createWriteStream(out);
      res.pipe(file);
      file.on('finish', () => file.close(resolve));
      file.on('error', reject);
    }).on('error', reject);
  });
}

(async () => {
  for (const f of Object.values(FILES)) {
    const target = path.join(dir, f.file);
    if (fs.existsSync(target) && fs.statSync(target).size === f.bytes && (await sha256(target)) === f.sha256) { console.log(`${f.file}: already here, checksum ok`); continue; }
    const part = `${target}.part`;
    await get(f.url, part);
    const got = await sha256(part);
    if (got !== f.sha256 || fs.statSync(part).size !== f.bytes) { fs.rmSync(part, { force: true }); throw new Error(`${f.file}: checksum ${got} does not match ${f.sha256}`); }
    fs.renameSync(part, target);
    console.log(`${f.file}: downloaded, checksum ok`);
  }
  fs.writeFileSync(path.join(dir, 'SOURCE.txt'), [
    'Maya, the Companion\'s voice: Kokoro-82M v1.0 (hexgrad), Apache-2.0 weights, as exported to ONNX by onnx-community.',
    ...Object.values(FILES).map((f) => `${f.file}  sha256 ${f.sha256}  from ${f.url}`),
    '',
  ].join('\n'));
})().catch((e) => { console.error(`::error::${e.message}`); process.exit(1); });
