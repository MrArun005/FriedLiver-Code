// LICENSES.txt: the licence of everything that ships in the app and is not FriedLiver's own, read from the packages
// themselves. What is built from source (whisper.cpp, TinyASR's ear, llama.cpp) has its LICENSE.txt beside it, and
// Electron its own two files.       node scripts/licences.js
const fs = require('fs');
const path = require('path');

const here = path.join(__dirname, '..');
const repo = path.join(here, '..');
const ext = path.join(repo, 'extensions', 'friedliver-agents');
const core = path.join(repo, 'agent-core');

/** Each package folder a list of bundled files comes from. */
const packages = (files) => [...new Set(files.flatMap((f) => /^(.*node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)/.exec(f)?.[1] ?? []))];
function engine() {
  const { buildSync } = require(path.join(ext, 'node_modules', 'esbuild'));
  const entries = ['src/standalone/main.ts', 'src/bridge/server.ts', path.join(core, 'main/agents/openaiAcpMain.ts'), path.join(core, 'main/agents/agyAcpMain.ts')];
  const out = buildSync({ entryPoints: entries, absWorkingDir: ext, outdir: 'nowhere', write: false, metafile: true, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent', external: ['vscode'], nodePaths: [path.join(ext, 'node_modules')], alias: { '@friedliver/main': path.join(core, 'main') } });
  return packages(Object.keys(out.metafile.inputs).map((f) => path.resolve(ext, f)));
}
function shipped() {
  const all = new Set();
  const add = (name) => {
    const dir = path.join(here, 'node_modules', name);
    if (all.has(dir) || !fs.existsSync(dir)) return;
    all.add(dir);
    const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const d of Object.keys({ ...p.dependencies, ...p.optionalDependencies })) add(d);
  };
  Object.keys(require('../package.json').dependencies).forEach(add);
  return [...all];
}

// Packages that name their licence and leave its text out.
const MIT = (who) => `MIT License\n\nCopyright (c) ${who}\n\n${/Permission is hereby granted[\s\S]*?SOFTWARE\./.exec(fs.readFileSync(path.join(repo, 'THIRD-PARTY-NOTICES.md'), 'utf8'))[0]}`;
const TEXTS = { 'onnxruntime-node': () => MIT('Microsoft Corporation'), 'onnxruntime-common': () => MIT('Microsoft Corporation') };
const parts = [], bare = [];
for (const dir of [...shipped(), ...engine()]) {
  const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  const own = /^@koromix\/koffi-/.test(p.name) ? path.join(here, 'node_modules', 'koffi', 'LICENSE.txt') : file && path.join(dir, file);
  const text = own ? fs.readFileSync(own, 'utf8').trim() : TEXTS[p.name]?.();
  if (!text) bare.push(p.name);
  parts.push([`${p.name} ${p.version} (${typeof p.license === 'string' ? p.license : 'see below'})`, text ?? `Licensed under ${p.license}. ${p.homepage ?? ''}`]);
}
parts.push(['Geist, the letters in her windows', fs.readFileSync(path.join(repo, 'companion-cross', 'src', 'fonts', 'OFL-Geist.txt'), 'utf8').trim()]);
parts.push(['Code adapted from other projects', fs.readFileSync(path.join(repo, 'THIRD-PARTY-NOTICES.md'), 'utf8').trim()]);
if (process.platform === 'win32') parts.push(['Microsoft Visual C++ runtime', 'Shipped beside the program, as Microsoft allows for local deployment.']);
const seen = new Set();
fs.writeFileSync(path.join(here, 'LICENSES.txt'), `Maya is part of FriedLiver, under the MIT licence. In this app there is also:\n\n${parts.filter(([n]) => !seen.has(n) && seen.add(n)).map(([n, t]) => `${'='.repeat(100)}\n${n}\n${'='.repeat(100)}\n\n${t}\n`).join('\n')}`);
console.log(`licences: ${seen.size}${bare.length ? `; named only, with no text of their own: ${bare.join(', ')}` : ''}`);
