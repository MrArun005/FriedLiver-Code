import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Every runtime bundle esbuild writes to dist/ (tests aside) must be shipped by .vscodeignore,
// or the built app references a file that isn't there (externalStdio.js in 1.142.0-2).
describe('packaging', () => {
  it('ships every dist bundle the extension builds', () => {
    const build = readFileSync('esbuild.mjs', 'utf8');
    const outfiles = [...build.matchAll(/outfile: '(dist\/[^']+)'/g)].map((m) => m[1]);
    const shipped = readFileSync('.vscodeignore', 'utf8').split('\n').filter((l) => l.startsWith('!')).map((l) => l.slice(1));
    expect(outfiles).toContain('dist/externalStdio.js');
    expect(outfiles.filter((f) => !shipped.includes(f))).toEqual([]);
  });

  // Every Mac helper native/build.sh makes must ship too: 1.142.0-19 and -20 left out friedliver-ui,
  // -pointer and -screen, so app control on the Mac said "This build of FriedLiver has no helper".
  it('ships every native helper the Mac build makes', () => {
    const build = readFileSync('native/build.sh', 'utf8');
    const helpers = [...new Set([...build.matchAll(/bin\/(friedliver-[a-z]+)/g), ...build.matchAll(/\/(friedliver-[a-z]+)"$/gm)].map((m) => `bin/${m[1]}`))];
    const shipped = readFileSync('.vscodeignore', 'utf8').split('\n').filter((l) => l.startsWith('!')).map((l) => l.slice(1));
    expect(helpers).toEqual(expect.arrayContaining(['bin/friedliver-dictate', 'bin/friedliver-ui', 'bin/friedliver-pointer', 'bin/friedliver-screen']));
    expect(helpers.filter((h) => !shipped.includes(h))).toEqual([]);
  });
});
