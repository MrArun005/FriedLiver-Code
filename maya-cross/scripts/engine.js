// Her engine into vendor/engine, as maya-app/scripts/bundle.sh puts it into the Mac app: the scripts built from
// extensions/friedliver-agents, and on Linux the helper that uses apps (one Python script under two names).
//   node scripts/engine.js          (that extension's packages must be installed)
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ext = path.join(__dirname, '..', '..', 'extensions', 'friedliver-agents');
const to = path.join(__dirname, '..', 'vendor', 'engine');
execFileSync(process.execPath, ['esbuild.mjs', '--production'], { cwd: ext, stdio: 'inherit' });
fs.rmSync(to, { recursive: true, force: true });
fs.mkdirSync(path.join(to, 'dist'), { recursive: true });
fs.mkdirSync(path.join(to, 'bin'), { recursive: true });
fs.copyFileSync(path.join(ext, '..', '..', 'maya-app', 'engine', 'maya.js'), path.join(to, 'dist', 'maya.js'));
for (const f of ['bridge.js', 'openai-agent.js', 'agy-acp.js']) fs.copyFileSync(path.join(ext, 'dist', f), path.join(to, 'dist', f));
if (process.platform === 'linux') for (const name of ['friedliver-ui', 'friedliver-screen']) {
  fs.copyFileSync(path.join(ext, 'native', 'linux', 'friedliver-linux.py'), path.join(to, 'bin', name));
  fs.chmodSync(path.join(to, 'bin', name), 0o755);
}
console.log(`engine: ${fs.readdirSync(path.join(to, 'dist')).join(', ')}; ${fs.readdirSync(path.join(to, 'bin')).join(', ') || 'no helper needed here'}`);
