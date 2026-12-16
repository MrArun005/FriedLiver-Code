// An installed FriedLiver with this checkout's Agents extension in place of its own: the speed bench's candidate
// (scripts/perf-bench.mjs) when only the extension changed, without a full build. The app is copied first; the copy's
// extension folder gets this checkout's dist/, media/ and package.json, the manifest changed as prepare.mjs changes it
// for the fork (the Agents panel in the secondary side bar). Build the extension first (npm run build in it).
//
//   node scripts/perf-candidate.mjs <installed app> <copy to>
//
// Prints the copy's executable (or .app). On macOS the copy is signed again ad hoc, as its resources changed.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'extensions', 'friedliver-agents');
const [from, to] = process.argv.slice(2);
if (!from || !to) {
  console.error('usage: node scripts/perf-candidate.mjs <installed app> <copy to>');
  process.exit(2);
}
const mac = from.endsWith('.app');
const appDir = mac ? path.resolve(from) : fs.statSync(from).isDirectory() ? path.resolve(from) : path.dirname(path.resolve(from));
const exeName = mac ? undefined : fs.statSync(from).isDirectory() ? undefined : path.basename(from);
const dest = path.resolve(to);
fs.rmSync(dest, { recursive: true, force: true });
if (mac) execFileSync('ditto', [appDir, dest]);
else fs.cpSync(appDir, dest, { recursive: true, verbatimSymlinks: true });

function extensionIn(dir) {
  const want = mac ? path.join(dir, 'Contents', 'Resources', 'app', 'extensions', 'friedliver-agents') : path.join(dir, 'resources', 'app', 'extensions', 'friedliver-agents');
  if (fs.existsSync(want)) return want;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name, 'resources', 'app', 'extensions', 'friedliver-agents');
    if (d.isDirectory() && fs.existsSync(p)) return p;
  }
  throw new Error(`no friedliver-agents extension in ${dir}`);
}
const ext = extensionIn(dest);
const installed = JSON.parse(fs.readFileSync(path.join(ext, 'package.json'), 'utf8'));
for (const d of ['dist', 'media']) {
  fs.rmSync(path.join(ext, d), { recursive: true, force: true });
  fs.cpSync(path.join(SRC, d), path.join(ext, d), { recursive: true, filter: (p) => !/\.map$/.test(p) && !/[\\/]dist[\\/]test([\\/]|$)/.test(p) });
}
// The checkout's manifest, with the installed one's fork changes (prepare.mjs FORK_MANIFEST_CHANGES).
const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
const containers = pkg.contributes?.viewsContainers ?? {};
const moved = (containers.activitybar ?? []).filter((c) => c.id === 'friedliver');
if (moved.length) {
  containers.activitybar = containers.activitybar.filter((c) => c.id !== 'friedliver');
  if (!containers.activitybar.length) delete containers.activitybar;
  containers.secondarySidebar = [...(containers.secondarySidebar ?? []), ...moved];
}
if (installed.enabledApiProposals) pkg.enabledApiProposals = installed.enabledApiProposals;
fs.writeFileSync(path.join(ext, 'package.json'), JSON.stringify(pkg, null, '\t'));
if (mac) execFileSync('codesign', ['--force', '--deep', '--sign', '-', dest]);
console.log(mac ? dest : path.join(dest, exeName ?? (process.platform === 'win32' ? 'FriedLiver.exe' : 'friedliver')));
