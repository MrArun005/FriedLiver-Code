// Makes the comparison with Skydive one file that needs only Node (docs/project/SKYDIVE-COMPARISON.md):
//   node scripts/compare.mjs <out.mjs> [a file of fresh chores that exports UNSEEN]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const chores = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test/chores');
const [out = 'compare-skydive.mjs', fresh] = process.argv.slice(2);
await build({
  stdin: { contents: `import { main } from './compare';\n${fresh ? `import { UNSEEN } from ${JSON.stringify(path.resolve(fresh))};` : 'const UNSEEN = [];'}\nawait main(UNSEEN, process.argv.slice(2));`, resolveDir: chores, loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', target: 'node20', outfile: out, logLevel: 'warning',
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
console.log(out);
