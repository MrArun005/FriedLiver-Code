// Guards for the GitHub workflows, without a YAML parser: plain checks on the text.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLATFORMS } from '../scripts/platforms.mjs';
import { REQUIRED } from '../scripts/release-gate.mjs';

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
    expect(workflows.sort()).toEqual(['app-sweep.yml', 'behind-maya-check.yml', 'build.yml', 'chores.yml', 'ci.yml', 'companion-app.yml', 'companion-cross.yml', 'companion-release.yml', 'demo.yml', 'index-bench.yml', 'live-model.yml', 'mac-speed.yml', 'maya-app.yml', 'maya-cross-voice.yml', 'maya-cross.yml', 'maya-demo.yml', 'maya-video.yml', 'release-check.yml', 'release.yml', 'speed-bench.yml', 'tinyasr-bench.yml', 'update-prs.yml', 'upstream.yml', 'voice-bench.yml', 'win-update.yml', 'workbench-shots.yml']);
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
    // Only with a version, which only release.yml gives: a pushed tag builds and publishes nothing.
    expect(release).toContain('${{ !cancelled() && inputs.version && inputs.sha\n');
    expect(release).not.toContain('github.ref_type');
    // Each platform's packages were installed and run first; a check that was skipped for a platform it holds is no pass.
    for (const [p, job] of [['windows', 'windows-install'], ['linux', 'linux-install'], ['mac', 'mac-install']]) expect(release).toContain(`(needs.plan.outputs.${p} != 'true' || needs.${job}.result == 'success')`);
    expect(build).toMatch(/^ {2}workflow_call:$/m);
  });

  /** The `on:` block of a workflow. */
  const triggers = (f: string) => /^on:\n((?: .*\n|\n)*?)(?=^\S)/m.exec(read(f))![1];

  it('builds only from a release, a manual run or a v* tag, never a branch push', () => {
    const on = triggers('build.yml');
    // workflow_dispatch may take inputs (the speed bench's), indented under it.
    expect(on).toMatch(/^ {2}push:\n {4}tags: \['v\*'\]\n {2}workflow_dispatch:\n(?: {4}.*\n)* {2}workflow_call:\n/);
    expect(on).not.toMatch(/branches|pull_request/);
  });

  it('runs CI once per change: pull requests on Linux only, main pushes on every OS', () => {
    const ci = read('ci.yml');
    expect(triggers('ci.yml')).toMatch(/^ {2}push:\n {4}branches: \[main\]\n {2}pull_request:\n/);
    expect(ci).toContain(`os: \${{ github.event_name == 'pull_request' && fromJSON('["ubuntu-latest"]') || fromJSON('["ubuntu-latest", "windows-latest", "macos-latest"]') }}`);
    expect(ci).toMatch(/^concurrency:\n {2}group: ci-\$\{\{ github\.ref \}\}\$\{\{ inputs\.everyday && '-everyday' \|\| inputs\.pictures && '-pictures' \|\| '' \}\}\n {2}cancel-in-progress: true$/m);
  });

  it('starts the slow or fan-out workflows only by hand (index bench: also on index changes)', () => {
    for (const f of ['demo.yml', 'live-model.yml', 'update-prs.yml', 'workbench-shots.yml', 'release-check.yml']) {
      expect(triggers(f), f).not.toMatch(/^ {2}(push|pull_request|schedule):/m);
    }
    const bench = triggers('index-bench.yml');
    expect(bench).toMatch(/^ {2}push:\n {4}paths:\n/m);
    expect(bench).not.toMatch(/pull_request|branches/);
  });

  it('runs the chores by hand or nightly, Claude only with its secret, which no script prints or saves', () => {
    const chores = read('chores.yml');
    const on = triggers('chores.yml');
    expect(on).toMatch(/^ {2}workflow_dispatch:\n/m);
    expect(on).toMatch(/^ {2}schedule:\n(?: {4}#.*\n)* {4}- cron: '[\d*]+ [\d*]+ \* \* \*'\n/m);
    expect(on).not.toMatch(/^ {2}(push|pull_request):/m);
    // The secret is named in two places only: whether it is there (the plan), and the chores step's environment.
    expect([...chores.matchAll(/secrets\.CLAUDE_CODE_OAUTH_TOKEN/g)]).toHaveLength(2);
    expect(chores).toContain("HAS_CLAUDE: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN != '' }}");
    expect(chores).toContain("CLAUDE_CODE_OAUTH_TOKEN: ${{ matrix.brain == 'claude' && secrets.CLAUDE_CODE_OAUTH_TOKEN || '' }}");
    expect(chores).toContain('Claude run skipped');
    for (const script of runScripts(chores)) expect(script, script).not.toMatch(/CLAUDE_CODE_OAUTH_TOKEN|\bset -x\b/);
    // The adapter is a pinned version, never whatever is newest.
    expect(chores).toMatch(/npm install -g @agentclientprotocol\/claude-agent-acp@\d+\.\d+\.\d+\n/);
  });

  it('installs an Open VSX extension into the Linux build and requires a successful signature check', () => {
    const build = read('build.yml');
    const step = build.slice(build.indexOf('- name: Install an extension from Open VSX'), build.indexOf('- name: Remove the signing keychain'));
    expect(step).toContain("if: runner.os == 'Linux'");
    expect(step).toContain('shell: bash');
    expect(step).toContain('--install-extension redhat.vscode-yaml');
    expect(step).toContain(': Success\\.');
  });

  it('releases only from main after the gate, then checks the published Mac app', () => {
    const release = read('release.yml');
    expect(release).toMatch(/^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}platforms:\n/m);
    expect(release).toMatch(/\n {6}platforms:\n(?: {8}.*\n)*? {8}type: string\n {8}required: true\n {8}default: 'windows,linux,mac'\n/);
    expect(release).toContain('refs/heads/main');
    // The gate (release-gate.test.ts) before the version and notes.
    expect(release.indexOf('- name: Main only')).toBeLessThan(release.indexOf('run: node scripts/release-gate.mjs'));
    expect(release.indexOf('run: node scripts/release-gate.mjs')).toBeLessThan(release.indexOf('- id: version'));
    expect(release).toMatch(/PLATFORMS: \$\{\{ steps\.plan\.outputs\.platforms \}\}\n\s+run: node scripts\/release\.mjs/);
    expect(release).toContain('uses: ./.github/workflows/build.yml');
    expect(release).toContain('platforms: ${{ needs.prepare.outputs.platforms }}');
    const verify = release.slice(release.indexOf('\n  verify:'));
    // After build whatever its result: the screenshots (nice to have) timing out after the release was out made
    // build "cancelled" and skipped this check in run 50672224108. It checks the published release itself.
    expect(verify).toContain('needs: [prepare, build]');
    expect(verify).toContain("if: always() && needs.prepare.result == 'success' && needs.prepare.outputs.mac == 'true'");
    expect(verify).toContain('BUILD: ${{ needs.build.result }}');
    // No release published: fine only when build did not pass (it failed or was cancelled before publishing).
    expect(verify).toMatch(/if ! gh release view "\$TAG" --json tagName > \/dev\/null; then\n\s+if \[ "\$BUILD" = success \]; then echo "::error::[^"]*"; exit 1; fi\n/);
    expect(verify).toContain('runs-on: macos-latest');
    expect(verify).toContain('shasum -a 256 -c');
    expect(verify).toContain('codesign --verify --deep --strict');
    expect(verify).toContain('codesign -d -r-');
    expect(verify).toContain('CERT_ROOT: b96aa277e482e0496e8a4c1cda1b881748597643');
  });

  /** One job's text: from `  <name>:` to the next job. */
  const job = (text: string, name: string) => {
    const start = text.indexOf(`\n  ${name}:\n`);
    expect(start, name).toBeGreaterThan(0);
    const rest = text.slice(start + 1);
    const end = rest.slice(1).search(/\n {2}[\w-]+:\n/);
    return end < 0 ? rest : rest.slice(0, end + 1);
  };

  it('builds and publishes only the chosen platforms, all of them unless told otherwise', () => {
    const build = read('build.yml');
    for (const trigger of ['workflow_dispatch', 'workflow_call']) {
      const block = triggers('build.yml').slice(triggers('build.yml').indexOf(`  ${trigger}:`));
      expect(block, trigger).toMatch(/\n {6}platforms:\n(?: {8}.*\n)*? {8}default: 'windows,linux,mac'\n/);
    }
    const plan = job(build, 'plan');
    expect(plan).toContain('PLATFORMS: ${{ inputs.platforms }}');
    expect(plan).toContain('run: node scripts/platforms.mjs plan');
    expect(plan).not.toMatch(/secrets\./);
    // The matrix comes from the plan (scripts/platforms.mjs), never a fixed list here.
    const b = job(build, 'build');
    expect(b).toContain('needs: plan');
    expect(b).toMatch(/matrix:\n\s+include: \$\{\{ fromJSON\(needs\.plan\.outputs\.include\) \}\}\n/);
    expect(build).not.toMatch(/- \{ os: /);
    const probe = job(build, 'downloads-probe');
    expect(probe).toContain("needs.plan.outputs.probe != '[]'");
    expect(probe).toContain('os: ${{ fromJSON(needs.plan.outputs.probe) }}');
    expect(job(build, 'shots')).toContain("needs.plan.outputs.mac == 'true'");
    // A stuck window can't hold the shots job to its timeout: the script gives up first, then the step.
    const shots = job(build, 'shots');
    expect(shots).toMatch(/- name: Screenshots\n\s+timeout-minutes: 20\n\s+run: node scripts\/workbench-shots\.mjs .* --max-minutes 15\n/);
    expect(shots).toMatch(/- name: First-run panel\n\s+if: always\(\)\n\s+timeout-minutes: 10\n/);
    expect(Number(/^ {4}timeout-minutes: (\d+)$/m.exec(shots)![1])).toBeGreaterThan(20 + 10);
    expect(job(build, 'windows-install')).toContain("needs.plan.outputs.windows == 'true'");
    // Publishes what was built, checks each chosen platform's files are there, and is "latest" only with all of them.
    const release = job(build, 'release');
    expect(release).toContain('needs: [plan, build, downloads-probe, windows-install, linux-install, mac-install]');
    expect(release).toContain('PLATFORMS: ${{ needs.plan.outputs.platforms }}');
    expect(release).toContain('LATEST: ${{ needs.plan.outputs.all }}');
    expect(release).not.toContain('no macOS arm64 DMG in the release');
    const creates = [...release.matchAll(/gh release create .*$/gm)].map((m) => m[0]);
    expect(creates).toHaveLength(1);
    for (const c of creates) expect(c).toMatch(/ --latest="\$LATEST"$/);
  });

  it("checks each platform's files under the names scripts/platforms.mjs gives them", () => {
    const release = job(read('build.yml'), 'release');
    for (const [p, { assets, build }] of Object.entries(PLATFORMS)) {
      const line = new RegExp(`^\\s+${p}\\) want=\\((.*)\\) ;;$`, 'm').exec(release);
      expect(line, p).not.toBeNull();
      expect(line![1], p).toBe(assets.map((re: RegExp) => `'${re.source.replace(/^\^|\$$/g, '')}'`).join(' '));
      // The portable app is the build's artifact name.
      expect(line![1], p).toContain(build.artifact.replace(/\./g, '\\.'));
    }
  });

  it("has the CI jobs the release gate asks for, and the shared job doesn't wait for every OS", () => {
    const ci = read('ci.yml');
    expect(ci).toContain(`fromJSON('["ubuntu-latest", "windows-latest", "macos-latest"]')`);
    for (const name of REQUIRED.editor['ci.yml']) {
      const m = /^test \((.+)\)$/.exec(name);
      if (m) expect(ci, name).toContain(`"${m[1]}"`);
      else job(ci, name);
    }
    // One OS's failure would skip it, and then no platform could be released from that run.
    expect(job(ci, 'extensions')).not.toMatch(/^\s+needs:/m);
    expect(job(ci, 'extensions-windows')).not.toMatch(/^\s+needs:/m);
  });

  it('runs the app-control coverage suite on a Linux desktop, on ubuntu-24.04, failing CI when a task fails, and keeps its report', () => {
    const linux = job(read('ci.yml'), 'app-control-linux');
    expect(linux).toContain('runs-on: ubuntu-24.04');
    expect(linux).toContain("if: github.event_name != 'pull_request'");
    expect(REQUIRED.editor['ci.yml']).toContain('app-control-linux');
    expect(linux).not.toContain('continue-on-error');
    expect(linux).not.toMatch(/^\s+needs:/m);
    expect(linux).not.toMatch(/secrets\./);
    // What the helper needs, the desktop it works in, and the helper put in bin/ by its own install script.
    const apt = (/apt-get install ((?:[^\n]*\\\n)*[^\n]*)/.exec(linux)?.[1] ?? '').replace(/\\\n/g, ' ').split(/\s+/);
    for (const pkg of ['xvfb', 'openbox', 'xdotool', 'x11-utils', 'x11-xserver-utils', 'wmctrl', 'imagemagick', 'xinput', 'xclip', 'at-spi2-core', 'dbus-x11', 'python3-gi', 'gir1.2-atspi-2.0', 'mousepad']) {
      expect(apt, pkg).toContain(pkg);
    }
    expect(linux).toContain("DISPLAY: ':99'");
    expect(linux).toMatch(/Xvfb "\$DISPLAY" -screen 0 /);
    expect(linux).toContain('at-spi-bus-launcher');
    expect(linux).toContain('DBUS_SESSION_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS" >> "$GITHUB_ENV"');
    expect(linux).toContain('run: sh extensions/friedliver-agents/native/linux/install.sh');
    expect(linux.indexOf('native/linux/install.sh')).toBeLessThan(linux.indexOf('test/appControlCoverage.test.ts'));
    // The suite, gated by its own variable, its log beside its JSON, both uploaded whatever happened.
    expect(linux).toContain("FRIEDLIVER_COVERAGE: '1'");
    expect(linux).toContain('FRIEDLIVER_COVERAGE_DIR: ${{ runner.temp }}/app-control-coverage');
    expect(linux).toContain('npx vitest run test/appControlCoverage.test.ts 2>&1 | tee "$FRIEDLIVER_COVERAGE_DIR/coverage.log"');
    // tee keeps the suite's exit status only with pipefail, which "shell: bash" sets.
    expect(linux).toMatch(/defaults:\n\s+run:\n\s+shell: bash\n/);
    expect(linux).toMatch(/- name: Action coverage \(Linux\)\n\s+if: always\(\)\n\s+uses: actions\/upload-artifact@[0-9a-f]{40} .*\n\s+with:\n\s+name: app-control-coverage-linux\n/);
  });

  it('checks the newest release with the runner\'s installer when no tag is given', () => {
    const check = read('release-check.yml');
    expect(check).not.toContain('releases/latest');
    expect(check).toContain("re='^FriedLiver-darwin-arm64-.+\\\\.dmg$'");
    expect(check).toContain("re='^FriedLiverUserSetup-x64-.+\\\\.exe$'");
  });

  it('checks a published release as people install it, then runs the real-desktop suites inside the installed app', () => {
    const check = read('release-check.yml');
    expect(triggers('release-check.yml')).toMatch(/^ {2}workflow_dispatch:\n {4}inputs:\n {6}tag:\n/);
    expect(check).toContain(`default: '["windows-latest", "macos-latest"]'`);
    // The installers people download, checked against SHA256SUMS.txt and the digests GitHub recorded.
    expect(check).toContain("app_glob='FriedLiverUserSetup-x64-*.exe'");
    expect(check).toContain("app_glob='FriedLiver-darwin-arm64-*.dmg'");
    expect(check).toContain('SHA256SUMS.txt');
    expect(check).toContain('.digest');
    expect(check).toContain("'/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', '/MERGETASKS=!runcode'");
    expect(check).toContain('hdiutil attach -nobrowse -readonly');
    // Each suite inside the installed app, never the source tree's host code.
    for (const suite of ['appControlTasks', 'appControlCoverage', 'scenario']) expect(check).toContain(`node test/release/run.mjs "$FRIEDLIVER_APP" test/${suite}.test.ts`);
    expect(check).toContain('FRIEDLIVER_SCENARIO_PART: overlap');
    expect(check).toContain('node test/release/report.mjs');
    expect(check).toMatch(/name: release-check-\$\{\{ steps\.which\.outputs\.tag/);
  });

  it('skips a runner whose platform the release has no files for, instead of failing it', () => {
    const check = read('release-check.yml');
    // The plan (scripts/platforms.mjs releaseCheckRunners, tested in release.test.ts) names the runners to use.
    const plan = job(check, 'plan');
    expect(plan).toContain('TAG: ${{ inputs.tag }}');
    expect(plan).toContain(`RUNNERS: \${{ inputs.runners || '["windows-latest", "macos-latest"]' }}`);
    expect(plan).toMatch(/run: node scripts\/platforms\.mjs release-check\n/);
    expect(plan).not.toMatch(/secrets\./);
    const installed = job(check, 'installed');
    expect(installed).toContain('needs: plan');
    expect(installed).toContain("if: needs.plan.outputs.runners != '[]'");
    expect(installed).toContain('os: ${{ fromJSON(needs.plan.outputs.runners) }}');
    expect(installed).not.toContain('fromJSON(inputs.runners');
  });

  it("answers only the runner's own Local Network question on the Mac, for the whole job, before the suites", () => {
    const check = read('release-check.yml');
    const start = check.indexOf("- name: Answer the runner's own Local Network question (macOS)");
    expect(start).toBeGreaterThan(check.indexOf('- name: Install (macOS'));
    expect(start).toBeLessThan(check.indexOf('- name: App-control tasks, in the installed app'));
    expect(check.slice(start)).toMatch(/^- name: .*\n\s+if: runner\.os == 'macOS'\n\s+run: nohup bash extensions\/friedliver-agents\/test\/release\/runnerPrompt\.sh "\$RUNNER_TEMP\/release-check\/logs\/runner-prompt\.log" > \/dev\/null 2>&1 &\n/);
    const js = fs.readFileSync(path.resolve(__dirname, '..', 'extensions', 'friedliver-agents', 'test', 'release', 'runnerPrompt.js'), 'utf8');
    // The runner's agent's question and no other: FriedLiver's own prompts stay for the suites to see.
    expect(js).toContain("se.processes.whose({ name: 'UserNotificationCenter' })");
    expect(js).toContain('/hosted-compute/i.test(text)');
    expect(js).toContain('/local networks?/i.test(text)');
    expect(js).toContain("=== 'Allow'");
    // An accessibility press: no pointer or key event the take-over watcher could take for the person's.
    expect(js).toContain("actions.byName('AXPress').perform()");
    expect(js).not.toMatch(/\.click\(|keystroke|key code|CGEvent/);
  });

  it('keeps pull requests up to date by merging main, never rebasing', () => {
    const update = read('update-prs.yml');
    expect(update).toContain('/update-branch');
    expect(update).not.toMatch(/rebase"|update_method|--force/);
    expect(update).toContain('gh workflow run ci.yml');
    expect(read('ci.yml')).toMatch(/^ {2}workflow_dispatch:$/m);
  });
});
