// Guards for the GitHub workflows, without a YAML parser: plain checks on the text.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = path.resolve(__dirname, '..', '.github', 'workflows');
const workflows = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
// Windows checkouts may turn LF into CRLF; the checks are about content.
const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n');

/** The script text of every `run:` step (single line or block). */
function runScripts(text: string): string[] {
  const lines = text.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:- )?run:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    if (m[2] && m[2] !== '|' && m[2] !== '>') {
      out.push(m[2]);
      continue;
    }
    const indent = m[1].length;
    const block: string[] = [];
    while (i + 1 < lines.length && (lines[i + 1].trim() === '' || lines[i + 1].search(/\S/) > indent + 2)) block.push(lines[++i]);
    out.push(block.join('\n'));
  }
  return out;
}

describe('GitHub workflows', () => {
  it('exist', () => {
    expect(workflows.sort()).toEqual(['build.yml', 'ci.yml', 'companion-app.yml', 'companion-cross.yml', 'companion-release.yml', 'index-bench.yml', 'release.yml', 'update-prs.yml', 'upstream.yml', 'win-update.yml', 'workbench-shots.yml']);
  });

  for (const file of workflows) {
    describe(file, () => {
      const text = read(file);

      it('default to a read-only token', () => {
        expect(text).toMatch(/^permissions:\n {2}contents: read\n/m);
      });

      it('pin every action to a full commit', () => {
        const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
        // update-prs.yml only calls the API; it checks nothing out.
        if (file !== 'update-prs.yml') expect(uses.length).toBeGreaterThan(0);
        // A workflow of this repository (release.yml calls build.yml) is pinned by being here.
        for (const u of uses) expect(u, u).toMatch(/^([\w.-]+\/[\w.-]+(\/[\w./-]+)?@[0-9a-f]{40}|\.\/\.github\/workflows\/[\w.-]+\.yml)$/);
      });

      it('keep untrusted ${{ }} values out of scripts', () => {
        for (const script of runScripts(text)) {
          expect(script, script).not.toMatch(/\$\{\{/);
        }
      });

      it('leave no credentials on disk unless the job pushes', () => {
        const checkouts = text.split('uses: actions/checkout@').slice(1);
        for (const c of checkouts) {
          const setting = /persist-credentials:\s*(true|false)/.exec(c.slice(0, 300))?.[1];
          expect(setting, file).toBe(file === 'upstream.yml' ? 'true' : 'false');
        }
      });

      it('never fetch a package outside a lockfile (npx -y) in a job that gets secrets', () => {
        const jobs = text.slice(text.indexOf('\njobs:\n')).split(/\n(?= {2}[\w-]+:\n)/).slice(1);
        expect(jobs.length).toBeGreaterThan(0);
        for (const job of jobs) {
          if (/\bsecrets\./.test(job)) expect(job, job.split('\n')[0]).not.toMatch(/\bnpx\s+(-y|--yes)\b/);
        }
      });

      it('never runs pull requests from forks with write access', () => {
        const code = text.replace(/(^|\s)#.*$/gm, '');
        expect(code).not.toMatch(/pull_request_target|workflow_run/);
      });
    });
  }

  it('lets only the release job write, and only contents', () => {
    const build = read('build.yml');
    const writes = [...build.matchAll(/^\s+contents: write$/gm)];
    expect(writes).toHaveLength(1);
    const release = build.slice(build.indexOf('\n  release:'));
    expect(release).toMatch(/permissions:\n\s+contents: write/);
    expect(release).toContain("if: inputs.version || github.ref_type == 'tag'");
    expect(build).toMatch(/^ {2}workflow_call:$/m);
  });

  /** The `on:` block of a workflow. */
  const triggers = (f: string) => /^on:\n((?: .*\n|\n)*?)(?=^\S)/m.exec(read(f))![1];

  it('builds only from a release, a manual run or a v* tag, never a branch push', () => {
    const on = triggers('build.yml');
    expect(on).toMatch(/^ {2}push:\n {4}tags: \['v\*'\]\n {2}workflow_dispatch:\n {2}workflow_call:\n/);
    expect(on).not.toMatch(/branches|pull_request/);
  });

  it('runs CI once per change: pull requests on Linux only, main pushes on every OS', () => {
    const ci = read('ci.yml');
    expect(triggers('ci.yml')).toMatch(/^ {2}push:\n {4}branches: \[main\]\n {2}pull_request:\n/);
    expect(ci).toContain(`os: \${{ github.event_name == 'pull_request' && fromJSON('["ubuntu-latest"]') || fromJSON('["ubuntu-latest", "windows-latest", "macos-latest"]') }}`);
    expect(ci).toMatch(/^concurrency:\n {2}group: ci-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: true$/m);
  });

  it('starts the slow or fan-out workflows only by hand (index bench: also on index changes)', () => {
    for (const f of ['update-prs.yml', 'workbench-shots.yml']) {
      expect(triggers(f), f).not.toMatch(/^ {2}(push|pull_request|schedule):/m);
    }
    const bench = triggers('index-bench.yml');
    expect(bench).toMatch(/^ {2}push:\n {4}paths:\n/m);
    expect(bench).not.toMatch(/pull_request|branches/);
  });

  it('installs an Open VSX extension into the Linux build and requires a successful signature check', () => {
    const build = read('build.yml');
    const step = build.slice(build.indexOf('- name: Install an extension from Open VSX'), build.indexOf('- name: Remove the signing keychain'));
    expect(step).toContain("if: runner.os == 'Linux'");
    expect(step).toContain('shell: bash');
    expect(step).toContain('--install-extension redhat.vscode-yaml');
    expect(step).toContain(': Success\\.');
  });

  it('releases only from main after CI passed, then checks the published Mac app', () => {
    const release = read('release.yml');
    expect(release).toMatch(/^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}platforms:\n[^\n]*\n {8}type: choice\n {8}options: \[all, windows-linux, macos-add\]\n {8}default: all\n {6}version:\n[\s\S]*?\n {6}ci_override:\n/m);
    expect(release).toContain('refs/heads/main');
    expect(release).toContain('completed/success');
    // Not green: it stops unless the owner gave a reason, which then heads the notes.
    const guard = release.slice(release.indexOf('Main only, and only when CI passed'), release.indexOf('uses: actions/checkout@'));
    expect(guard).toMatch(/if \[ -z "\$CI_OVERRIDE" \]; then\n\s+echo "::error::CI on main[^\n]*\n\s+exit 1/);
    expect(release).toMatch(/CI_OVERRIDE: \$\{\{ inputs\.ci_override \}\}\n\s+run: node scripts\/release\.mjs/);
    expect(release).toContain('uses: ./.github/workflows/build.yml');
    const verify = release.slice(release.indexOf('\n  verify:'));
    expect(verify).toContain('runs-on: macos-latest');
    expect(verify).toContain('shasum -a 256 -c');
    expect(verify).toContain('codesign --verify --deep --strict');
    expect(verify).toContain('codesign -d -r-');
    expect(verify).toContain('CERT_ROOT: b96aa277e482e0496e8a4c1cda1b881748597643');
  });

  it('can release Windows and Linux first and add the Mac files to that release later', () => {
    const release = read('release.yml');
    // macos-add: an existing tag, no CI check (it passed when released), no new version, the tag's commit.
    const guard = release.slice(release.indexOf('Main only, and only when CI passed'), release.indexOf('uses: actions/checkout@'));
    expect(guard).toMatch(/if \[ "\$PLATFORMS" = macos-add \]; then\n[\s\S]*?\^v\[0-9\][\s\S]*?exit 1\n\s+fi\n\s+exit 0\n\s+fi\n/);
    expect(guard.indexOf('exit 0')).toBeLessThan(guard.indexOf('gh run list'));
    expect(release).toMatch(/- id: version\n\s+if: inputs\.platforms != 'macos-add'\n/);
    expect(release).toMatch(/- id: existing\n\s+if: inputs\.platforms == 'macos-add'\n/);
    expect(release).toContain('git rev-parse --verify "refs/tags/$TAG^{commit}"');
    expect(release).toContain('sha: ${{ steps.existing.outputs.sha || github.sha }}');
    expect(release).toMatch(/sha: \$\{\{ needs\.prepare\.outputs\.sha \}\}\n\s+notes: [^\n]*\n\s+platforms: \$\{\{ inputs\.platforms \}\}\n/);
    expect(release.slice(release.indexOf('\n  verify:'))).toMatch(/^ {4}if: inputs\.platforms != 'windows-linux'$/m);

    const build = read('build.yml');
    expect(build).toMatch(/^ {6}platforms:\n[^\n]*\n {8}type: string\n {8}required: false\n {8}default: all\n/m);
    const pick = build.slice(build.indexOf('\n  platforms:'), build.indexOf('\n  build:'));
    expect(pick).toContain(`''|all) include="[$win,$mac,$linux]" ;;`);
    expect(pick).toContain('windows-linux) include="[$win,$linux]" ;;');
    expect(pick).toContain('macos-add) include="[$mac]" ;;');
    expect(pick).toMatch(/\*\) echo "::error::[^\n]*; exit 1 ;;/);
    const job = build.slice(build.indexOf('\n  build:'), build.indexOf('    runs-on: ${{ matrix.os }}'));
    expect(job).toMatch(/needs: platforms\n\s+strategy:\n\s+fail-fast: false\n\s+matrix:\n\s+include: \$\{\{ fromJSON\(needs\.platforms\.outputs\.include\) \}\}\n/);
    // No job waits on a macOS runner in a windows-linux release.
    expect(build).toContain(`os: \${{ fromJSON(inputs.platforms == 'windows-linux' && '["windows-latest"]' || inputs.platforms == 'macos-add' && '["macos-latest"]' || '["macos-latest", "windows-latest"]') }}`);
    expect(build).toContain("if: ${{ !cancelled() && github.event_name == 'workflow_dispatch' && inputs.platforms != 'windows-linux' }}");

    const publish = build.slice(build.indexOf('\n  release:'));
    // The DMG check holds for every release with Mac files; windows-linux says the Mac files follow.
    expect(publish).toMatch(/if \[ "\$PLATFORMS" != windows-linux \]; then\n[^\n]*\n\s+grep -Eq ' {2}FriedLiver-darwin-arm64-\.\+\\\.dmg\$'[^\n]*exit 1; \}\n\s+fi\n/);
    expect(publish).toContain(`if [ "$PLATFORMS" = windows-linux ]; then printf '\\n%s\\n' 'macOS files will be added to this release shortly.' >> "$RUNNER_TEMP/notes.md"; fi`);
    // macos-add merges into the existing SHA256SUMS.txt and uploads into the existing release only.
    expect(publish).toContain('gh release download "$TAG" -p SHA256SUMS.txt -O "$RUNNER_TEMP/old-sums.txt"');
    expect(publish).toContain(`awk 'NR == FNR { new[$2] = 1; next } !($2 in new)' "$RUNNER_TEMP/new-sums.txt" "$RUNNER_TEMP/old-sums.txt" > SHA256SUMS.txt`);
    expect(publish).toContain('cat "$RUNNER_TEMP/new-sums.txt" >> SHA256SUMS.txt');
    expect(publish).toMatch(/if \[ "\$PLATFORMS" = macos-add \]; then\n[^\n]*\n\s+gh release view "\$TAG" > \/dev\/null \|\| \{[^\n]*exit 1; \}\n\s+gh release upload "\$TAG" release\/\* --clobber\n\s+elif /);
  });

  it('keeps pull requests up to date by merging main, never rebasing', () => {
    const update = read('update-prs.yml');
    expect(update).toContain('/update-branch');
    expect(update).not.toMatch(/rebase"|update_method|--force/);
    expect(update).toContain('gh workflow run ci.yml');
    expect(read('ci.yml')).toMatch(/^ {2}workflow_dispatch:$/m);
  });
});
