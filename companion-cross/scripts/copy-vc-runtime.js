// Windows builds only. Maya's runtime (onnxruntime-node) needs Microsoft's C++ runtime (MSVCP140.dll and its kin),
// which a fresh Windows may not have. Microsoft documents shipping these DLLs beside the app ("local deployment");
// this copies them from the build machine's Visual Studio redistributable folder into vendor/vcrt, and the app is
// packaged with them beside its program (package.json, win.extraFiles). Without them Maya's voice cannot load and
// the Companion speaks with Windows' voice instead.
//   node scripts/copy-vc-runtime.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

if (process.platform !== 'win32') { console.log('copy-vc-runtime: Windows only'); process.exit(0); }
/** What onnxruntime.dll imports from the C++ runtime (its import table, read when this was written). */
const DLLS = ['msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_atomic_wait.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'];
const fail = (why) => { console.error(`::error::${why}`); process.exit(1); };

const vswhere = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
if (!fs.existsSync(vswhere)) fail('vswhere.exe was not found: Visual Studio is needed to copy its C++ runtime');
const vs = execFileSync(vswhere, ['-latest', '-products', '*', '-property', 'installationPath'], { encoding: 'utf8' }).trim();
const msvc = path.join(vs, 'VC', 'Redist', 'MSVC');
const versions = fs.existsSync(msvc) ? fs.readdirSync(msvc).filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) : [];
let crt = null;
for (const v of versions.reverse()) {
  const x64 = path.join(msvc, v, 'x64');
  const dir = fs.existsSync(x64) && fs.readdirSync(x64).find((d) => /^Microsoft\.VC\d+\.CRT$/.test(d));
  if (dir && DLLS.every((f) => fs.existsSync(path.join(x64, dir, f)))) { crt = path.join(x64, dir); break; }
}
if (!crt) fail(`no C++ runtime with ${DLLS.join(', ')} under ${msvc}`);
const out = path.join(__dirname, '..', 'vendor', 'vcrt');
fs.mkdirSync(out, { recursive: true });
for (const f of DLLS) fs.copyFileSync(path.join(crt, f), path.join(out, f));
fs.writeFileSync(path.join(out, 'SOURCE.txt'), `Microsoft Visual C++ runtime, local deployment, copied from ${crt}\n`);
console.log(`copy-vc-runtime: ${DLLS.length} DLLs from ${crt}`);
