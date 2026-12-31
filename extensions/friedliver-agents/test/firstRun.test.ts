// The first-run setup (shared/firstRun.ts, host/setupFlow.ts, host/setupTry.ts, host/setupShare.ts): the steps and
// what each needs, the permission rows' state on the way, the drag hint, the page's messages, the character shared
// with the Companion, and the try-it task. On CI's real Mac and Windows desktops (FRIEDLIVER_SYSTEM_SMOKE) the setup's
// checks run against the OS and the try-it task really opens TextEdit / Notepad and fills in its line, with the
// FriedLiver pointer showing; desktop pictures go to FRIEDLIVER_FIRST_RUN_DIR (uploaded by ci.yml).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { checkPermissions, WIN_CHECK } from '../src/host/permissionCheck';
import { SetupFlow, type FlowDeps } from '../src/host/setupFlow';
import { readSharedSetup, sharedSetupPath, writeSharedSetup } from '../src/host/setupShare';
import { isEmptyBox, runTryIt, type TryControl } from '../src/host/setupTry';
import {
  canContinue,
  CHARACTERS,
  DEFAULT_CHARACTER,
  DRAG_HINT_MS,
  dragHints,
  FLOW_STEPS,
  MAYA,
  parseChoices,
  parseFlowMessage,
  parseSharedSetup,
  sharedSetupText,
  START,
  startLine,
  stepsFor,
  suggestAgent,
  TRY_LINE,
  wakePhrase,
  type AgentTile,
  type FlowView,
  type SetupAgent,
  type SetupChoices,
  type TryState,
} from '../src/shared/firstRun';
import type { MayaState } from '../src/shared/maya';
import { setupRows, type PermissionRow, type SetupView } from '../src/shared/setup';

const repo = path.join(__dirname, '..', '..', '..');
const mac = (s: Partial<Record<string, string>>): PermissionRow[] => setupRows('mac', s);
const ALL_MAC = { accessibility: 'granted', screen: 'granted', microphone: 'granted', speech: 'granted' };

describe('the steps', () => {
  it('a Mac or PC gets every step; the permissions step only while something is missing or unknown', () => {
    expect(stepsFor('mac', mac({ ...ALL_MAC, accessibility: 'missing' }))).toEqual([...FLOW_STEPS]);
    expect(stepsFor('mac', mac({ ...ALL_MAC, speech: 'unknown' }))).toContain('permissions');
    expect(stepsFor('mac', mac(ALL_MAC))).toEqual(['agent', 'try']);
    expect(stepsFor('win', setupRows('win', { uia: 'granted', microphone: 'granted' }))).not.toContain('permissions');
    expect(stepsFor('win', setupRows('win', { uia: 'granted', microphone: 'missing' }))).toContain('permissions');
    // Linux: app control and voice aren't there yet, so only the agent.
    expect(stepsFor('other', [])).toEqual(['agent']);
  });

  it('Continue needs the step’s choice; permissions need Accessibility (Mac) or UI Automation answering (Windows), not the microphone', () => {
    expect(canContinue('agent', {}, []).ok).toBe(false);
    expect(canContinue('agent', { agent: 'codex' }, []).ok).toBe(true);
    expect(canContinue('permissions', {}, mac({ ...ALL_MAC, accessibility: 'missing' })).ok).toBe(false);
    expect(canContinue('permissions', {}, mac({ ...ALL_MAC, microphone: 'missing', speech: 'missing', screen: 'missing' })).ok).toBe(true);
    expect(canContinue('permissions', {}, setupRows('win', { uia: 'missing', microphone: 'granted' })).ok).toBe(false);
    expect(canContinue('permissions', {}, setupRows('win', { uia: 'granted', microphone: 'missing' })).ok).toBe(true);
    expect(canContinue('try', {}, []).ok).toBe(true);
  });

  it('suggests the agent already signed in, else Claude; Antigravity only where it runs', () => {
    const tile = (key: AgentTile['key'], state: AgentTile['state'], available = true): AgentTile => ({ key, name: key, state, available });
    expect(suggestAgent([tile('claude', 'needs-sign-in'), tile('codex', 'signed-in')])).toBe('codex');
    expect(suggestAgent([tile('antigravity', 'signed-in', false), tile('gemini', 'unknown')])).toBe('claude');
  });

  it('the wake phrase is Maya’s, whatever the helper looks like', () => {
    expect(wakePhrase()).toBe('Hey Maya');
    expect(wakePhrase()).toBe(`Hey ${MAYA}`);
    // The helper's look is a choice of its own; there is no other name to choose.
    expect(parseChoices({ character: 'fox' })).toEqual({ character: 'fox' });
    expect(parseChoices({ maya: true, character: 'fox' })).toEqual({ character: 'fox' });
  });
});

describe('the drag hint (Mac: FriedLiver not in the list yet)', () => {
  const rows = mac({ ...ALL_MAC, accessibility: 'missing', microphone: 'missing' });
  it('only for a missing row whose pane was opened a few seconds ago, and only for the lists that take a drag', () => {
    expect(dragHints('mac', rows, {}, 10_000)).toEqual([]);
    expect(dragHints('mac', rows, { accessibility: 10_000 }, 10_000 + DRAG_HINT_MS - 1)).toEqual([]);
    expect(dragHints('mac', rows, { accessibility: 10_000, microphone: 10_000 }, 10_000 + DRAG_HINT_MS)).toEqual(['accessibility']);
    // Granted on the way: the hint goes.
    expect(dragHints('mac', mac(ALL_MAC), { accessibility: 0 }, 60_000)).toEqual([]);
    expect(dragHints('win', setupRows('win', { uia: 'missing' }), { uia: 0 }, 60_000)).toEqual([]);
  });
});

describe('the page’s messages', () => {
  it('names from fixed lists only, never a URL, a path or a command', () => {
    expect(parseFlowMessage({ type: 'choose', choices: { agent: 'claude', character: 'owl', mode: 'doit', work: 'pause' } })).toEqual({ type: 'choose', choices: { agent: 'claude', character: 'owl' } });
    // How much agents do before they ask is never the page's to send: Finish starts it, and Settings asks before Do it.
    expect(parseFlowMessage({ type: 'choose', choices: { mode: 'doit', work: 'background' } })).toBeNull();
    expect(parseFlowMessage({ type: 'startDefaults' })).toBeNull();
    expect(parseFlowMessage({ type: 'choose', choices: { agent: 'rm -rf /', character: '../../x', mode: 'yolo' } })).toBeNull();
    expect(parseFlowMessage({ type: 'choose', choices: { character: 'owl', extra: 'x' } })).toEqual({ type: 'choose', choices: { character: 'owl' } });
    expect(parseFlowMessage({ type: 'open', key: 'x-apple.systempreferences:com.apple.preference.security' })).toBeNull();
    expect(parseFlowMessage({ type: 'open', key: 'accessibility' })).toEqual({ type: 'open', key: 'accessibility' });
    expect(parseFlowMessage({ type: 'go', step: 'permissions' })).toEqual({ type: 'go', step: 'permissions' });
    expect(parseFlowMessage({ type: 'go', step: 'done; rm' })).toBeNull();
    expect(parseFlowMessage({ type: 'companion', url: 'https://example.com' })).toEqual({ type: 'companion' });
    expect(parseFlowMessage({ type: 'handsFree', on: true })).toEqual({ type: 'handsFree' });
    expect(parseFlowMessage({ type: 'signIn', agent: 'codex', method: 'password' })).toEqual({ type: 'signIn', agent: 'codex' });
    expect(parseFlowMessage({ type: 'signIn', agent: 'copilot' })).toBeNull();
    expect(parseFlowMessage({ type: 'reveal', path: '/Applications/Evil.app' })).toEqual({ type: 'reveal' });
    expect(parseFlowMessage('try')).toBeNull();
  });

  it('the Windows check only reads: the registry and the taskbar through UI Automation, never pressing, focusing or typing', () => {
    expect(WIN_CHECK).toContain('Shell_TrayWnd');
    expect(WIN_CHECK).not.toMatch(/Set-ItemProperty|New-Item|Remove-Item|Invoke\(|InvokePattern|SetFocus|SendKeys|SetValue|ValuePattern/);
  });

  it('Windows: the UI Automation row is the self-test’s answer', async () => {
    const run = async () => ({ code: 0, stdout: '{"microphone":"granted","uia":"missing","uiaSeen":"UI Automation failed: x"}', stderr: '' });
    const v = await checkPermissions({ platform: 'win32', run });
    expect(v.rows.map((r) => [r.key, r.state])).toEqual([
      ['uia', 'missing'],
      ['microphone', 'granted'],
    ]);
  });
});

describe('the character shared with the Companion', () => {
  it('the eight built-in characters are the Companions’ own (same files, same names)', () => {
    const svgs = (dir: string) =>
      readdirSync(dir)
        .filter((f) => f.endsWith('.svg') && !f.endsWith('-run.svg'))
        .map((f) => f.slice(0, -4))
        .sort();
    const ids = CHARACTERS.map((c) => c.id).sort();
    expect(svgs(path.join(repo, 'companion-app/Resources/characters'))).toEqual(ids);
    expect(svgs(path.join(repo, 'companion-cross/src/characters'))).toEqual(ids);
    const cast = /names = \[([^\]]+)\]/.exec(readFileSync(path.join(repo, 'companion-app/Sources/CompanionCore/Lists.swift'), 'utf8'))?.[1];
    expect(cast?.match(/"(\w+)"/g)?.map((s) => s.slice(1, -1)).sort()).toEqual(ids);
    // The page's pictures are copies of the Companion's.
    for (const id of ids) expect(readFileSync(path.join(__dirname, '..', 'media/characters', `${id}.svg`))).toEqual(readFileSync(path.join(repo, 'companion-app/Resources/characters', `${id}.svg`)));
    // The name is what the Companion makes of the file name ("fox.svg" → "Fox").
    for (const c of CHARACTERS) expect(c.name).toBe(c.id[0].toUpperCase() + c.id.slice(1));
  });

  it('the file: a built-in character and the wake word only; anything else is ignored', () => {
    const text = sharedSetupText({ character: 'panda', wake: true, at: 5, by: 'editor' });
    expect(parseSharedSetup(text)).toEqual({ v: 1, character: 'panda', wake: true, at: 5, by: 'editor' });
    expect(parseSharedSetup('{"v":1,"character":"../evil","wake":true,"at":1}')).toBeNull();
    expect(parseSharedSetup('{"v":2,"character":"fox","wake":true,"at":1}')).toBeNull();
    expect(parseSharedSetup('{"v":1,"character":"fox","wake":"yes","at":1}')).toBeNull();
    expect(parseSharedSetup('not json')).toBeNull();
  });

  it('the file carries Maya’s name, and no other', () => {
    const text = sharedSetupText({ character: 'jas', wake: true, at: 7, by: 'editor', name: 'Maya' });
    expect(parseSharedSetup(text)).toEqual({ v: 1, character: 'jas', wake: true, at: 7, by: 'editor', name: 'Maya' });
    expect(parseSharedSetup('{"v":1,"character":"jas","wake":true,"at":7,"name":"Rm -rf"}')).toEqual({ v: 1, character: 'jas', wake: true, at: 7, by: 'editor' });
    expect(JSON.parse(sharedSetupText({ character: 'jas', wake: true, at: 7, by: 'editor' }))).not.toHaveProperty('name');
  });

  it('written whole, readable only by you', async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), 'fl-share-'));
    const file = sharedSetupPath(home);
    await writeSharedSetup({ character: 'owl', wake: true, at: 42, by: 'editor' }, file);
    expect(await readSharedSetup(file)).toEqual({ v: 1, character: 'owl', wake: true, at: 42, by: 'editor' });
    expect(readdirSync(path.dirname(file))).toEqual(['setup.json']);
    if (process.platform !== 'win32') {
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
    }
    expect(await readSharedSetup(path.join(home, 'nothing.json'))).toBeNull();
  });
});

/** The flow with fake OS answers and settings that keep what is applied. */
function harness(opts: { platform?: SetupView['platform']; rows?: PermissionRow[]; saved?: SetupChoices; finished?: boolean; agents?: AgentTile[]; refuse?: SetupChoices; found?: Partial<Record<SetupAgent, AgentTile['state']>>; maya?: MayaState; handsFree?: boolean } = {}) {
  let now = 1_000_000;
  let rows = opts.rows ?? mac({ ...ALL_MAC, accessibility: 'missing' });
  const saved: SetupChoices = { ...opts.saved };
  const views: FlowView[] = [];
  /** Each page drawn, with what was saved when it was drawn. */
  const drawn: { step: string; saved: SetupChoices }[] = [];
  const calls: string[] = [];
  let agents = opts.agents ?? [{ key: 'claude', name: 'Claude', state: 'needs-sign-in', available: true }, { key: 'codex', name: 'Codex', state: 'signed-in', available: true }];
  const deps: FlowDeps = {
    check: async () => ({ platform: opts.platform ?? 'mac', rows, at: now }),
    agents: () => agents,
    checkAgent: async (a) => {
      calls.push(`check ${a}`);
      // As Agents & Accounts finds it: opts.found, else signed in.
      agents = agents.map((t) => (t.key === a ? { ...t, state: opts.found?.[a] ?? 'signed-in' } : t));
    },
    signIn: (a) => void calls.push(`signIn ${a}`),
    load: async () => ({ choices: { ...saved }, finished: !!opts.finished }),
    apply: async (c) => {
      calls.push(`apply ${JSON.stringify(c)}`);
      // The person says no to Do it's confirmation: it stays as it was.
      const kept = Object.fromEntries(Object.entries(c).filter(([k, v]) => opts.refuse?.[k as keyof SetupChoices] !== v));
      Object.assign(saved, kept);
      return { ...saved };
    },
    // As the host's (setupPage.ts): only what was never chosen.
    startDefaults: async () => {
      calls.push('startDefaults');
      saved.mode ??= START.mode;
      saved.work ??= START.work;
    },
    finish: async () => void calls.push('finish'),
    tryIt: async (progress) => {
      progress({ status: 'running', steps: [{ what: 'Opened TextEdit', ok: true }] });
      return { status: 'passed', app: 'TextEdit', steps: [{ what: 'Opened TextEdit', ok: true }, { what: 'Read it back', ok: true }] };
    },
    openPane: (k) => void calls.push(`open ${k}`),
    openMaya: () => void calls.push('companion'),
    ...(opts.maya ? { maya: () => opts.maya ?? 'missing' } : {}),
    handsFreeOn: () => void calls.push('handsFree'),
    handsFree: () => !!opts.handsFree,
    reveal: () => void calls.push('reveal'),
    post: (v) => {
      views.push(v);
      drawn.push({ step: v.step, saved: { ...saved } });
    },
    close: () => void calls.push('close'),
    now: () => now,
  };
  const flow = new SetupFlow(deps);
  return {
    flow,
    views,
    drawn,
    calls,
    saved,
    last: () => views.at(-1)!,
    tick: (ms: number) => (now += ms),
    grant: (r: PermissionRow[]) => (rows = r),
  };
}

describe('the flow', () => {
  it('opens on the agent, with the signed-in agent and Maya suggested (not saved until moving on)', async () => {
    const h = harness();
    await h.flow.handle({ type: 'ready' });
    expect(h.last().step).toBe('agent');
    expect(h.last().choices).toEqual({ agent: 'codex', character: DEFAULT_CHARACTER });
    expect(h.calls.filter((c) => c.startsWith('apply'))).toEqual([]);
    await h.flow.handle({ type: 'go', step: 'try' });
    expect(h.saved).toEqual({ agent: 'codex', character: DEFAULT_CHARACTER });
    expect(h.last().step).toBe('try');
  });

  it('someone who chose a look before keeps it; she is Maya whatever it is', async () => {
    const h = harness({ saved: { agent: 'claude', character: 'fox' } });
    await h.flow.handle({ type: 'ready' });
    expect(h.last().choices.character).toBe('fox');
    expect(h.last().choices).not.toHaveProperty('maya');
  });

  it('checks the agents nobody checked yet as it opens, and suggests the one found signed in', async () => {
    const h = harness({
      agents: [
        { key: 'claude', name: 'Claude', state: 'unknown', available: true },
        { key: 'codex', name: 'Codex', state: 'unknown', available: true },
        { key: 'antigravity', name: 'Antigravity', state: 'unknown', available: false },
      ],
      found: { claude: 'not-installed', codex: 'signed-in' },
    });
    await h.flow.handle({ type: 'ready' });
    await new Promise((r) => setTimeout(r, 0));
    expect(h.calls.filter((c) => c.startsWith('check')).sort()).toEqual(['check claude', 'check codex']);
    expect(h.last().agents.map((a) => a.state)).toEqual(['not-installed', 'signed-in', 'unknown']);
    expect(h.last().choices.agent).toBe('codex');
  });

  it('Continue moves the page at once, and saves the suggestions after', async () => {
    const h = harness();
    await h.flow.handle({ type: 'ready' });
    await h.flow.handle({ type: 'go', step: 'try' });
    expect(h.drawn.find((d) => d.step === 'try')?.saved).toEqual({});
    expect(h.saved).toEqual({ agent: 'codex', character: DEFAULT_CHARACTER });
    expect(h.last().step).toBe('try');
  });

  it('cannot skip ahead past a step that needs a choice; back always works', async () => {
    const h = harness({ refuse: { agent: 'codex' } });
    await h.flow.handle({ type: 'ready' });
    expect(h.last().step).toBe('agent');
    // The agent not kept (refused here): the page goes back to the step that needs it.
    await h.flow.handle({ type: 'go', step: 'try' });
    expect(h.last().step).toBe('agent');
    await h.flow.handle({ type: 'choose', choices: { agent: 'claude' } });
    expect(h.saved.agent).toBe('claude');
    await h.flow.handle({ type: 'go', step: 'try' });
    // Permissions may be skipped ("Not now"): it goes on to try it even with Accessibility missing.
    expect(h.last().step).toBe('try');
    await h.flow.handle({ type: 'go', step: 'agent' });
    expect(h.last().step).toBe('agent');
  });

  it('Finish, and only Finish, starts "Do it" and the background for someone who never chose', async () => {
    const h = harness();
    await h.flow.handle({ type: 'ready' });
    await h.flow.handle({ type: 'go', step: 'try' });
    await h.flow.handle({ type: 'try' });
    expect(h.saved).not.toHaveProperty('mode');
    expect(h.saved).not.toHaveProperty('work');
    // Closed without finishing: nothing is turned on.
    const closed = harness();
    await closed.flow.handle({ type: 'ready' });
    await closed.flow.handle({ type: 'close' });
    expect(closed.calls).toEqual(['close']);
    await h.flow.handle({ type: 'finish' });
    expect(h.saved).toMatchObject({ mode: 'doit', work: 'background' });
  });

  it('Finish never changes what the person chose before, and the page says what it leaves on', async () => {
    const h = harness({ saved: { agent: 'claude', character: 'fox', mode: 'careful', work: 'pause' } });
    await h.flow.handle({ type: 'ready' });
    await h.flow.handle({ type: 'finish' });
    expect(h.saved).toMatchObject({ mode: 'careful', work: 'pause' });
    expect(startLine({})).toBe('Maya works in the background and asks before paying. You can change both in Settings.');
    expect(startLine({ mode: 'careful', work: 'pause' })).toBe('Maya pauses when you use your mouse or keys and asks before each app. You can change both in Settings.');
    // The host writes a setting only where the person has none.
    const host = readFileSync(path.join(__dirname, '..', 'src/extension.ts'), 'utf8');
    expect(host).toMatch(/if \(own\('appControl'\) === undefined\) await sys\(\)\.update\('appControl', 'doit'/);
    expect(host).toMatch(/if \(own\('whileIWork'\) === undefined\) await sys\(\)\.update\('whileIWork', 'background'/);
  });

  it('Linux without app control: Finish turns nothing on', async () => {
    const h = harness({ platform: 'other', rows: [] });
    await h.flow.handle({ type: 'ready' });
    await h.flow.handle({ type: 'finish' });
    expect(h.calls).not.toContain('startDefaults');
    expect(h.calls.slice(-2)).toEqual(['finish', 'close']);
  });

  it('permissions: skipped when all granted; otherwise each row follows the OS, ticks when granted, and keeps its step', async () => {
    const granted = harness({ rows: mac(ALL_MAC), saved: { agent: 'claude', character: 'fox' } });
    await granted.flow.handle({ type: 'ready' });
    expect(granted.last().steps).not.toContain('permissions');

    const h = harness({ saved: { agent: 'claude', character: 'fox', mode: 'careful', work: 'background' } });
    await h.flow.handle({ type: 'ready' });
    await h.flow.handle({ type: 'go', step: 'permissions' });
    expect(h.last().rows.find((r) => r.key === 'accessibility')?.state).toBe('missing');
    await h.flow.handle({ type: 'open', key: 'accessibility' });
    expect(h.calls).toContain('open accessibility');
    expect(h.last().dragHint).toEqual([]);
    h.tick(DRAG_HINT_MS);
    await h.flow.refresh();
    expect(h.last().dragHint).toEqual(['accessibility']);
    await h.flow.handle({ type: 'reveal' });
    expect(h.calls).toContain('reveal');
    // Turned on in System Settings: the next check ticks it, the hint goes, the step stays.
    h.grant(mac(ALL_MAC));
    await h.flow.refresh();
    expect(h.last().rows.every((r) => r.state === 'granted')).toBe(true);
    expect(h.last().dragHint).toEqual([]);
    expect(h.last().steps).toContain('permissions');
    expect(canContinue('permissions', h.last().choices, h.last().rows).ok).toBe(true);
  });

  it('sign-in is the person’s own: the page opens the agent’s card and checks, nothing more', async () => {
    const h = harness();
    await h.flow.handle({ type: 'ready' });
    await h.flow.handle({ type: 'signIn', agent: 'claude' });
    await h.flow.handle({ type: 'checkAgent', agent: 'claude' });
    await h.flow.handle({ type: 'companion' });
    expect(h.calls).toEqual(['signIn claude', 'check claude', 'companion']);
  });

  it('try it shows each step, a voice request heard, and Finish ends it for good', async () => {
    const h = harness({ saved: { agent: 'claude', character: 'fox', mode: 'careful', work: 'background' } });
    await h.flow.handle({ type: 'ready' });
    await h.flow.handle({ type: 'go', step: 'try' });
    await h.flow.handle({ type: 'try' });
    expect(h.views.some((v) => v.try.status === 'running')).toBe(true);
    expect(h.last().try.status).toBe('passed');
    h.flow.voiceHeard('open TextEdit and type hello');
    expect(h.last().try.voiceHeard).toBe('open TextEdit and type hello');
    await h.flow.handle({ type: 'finish' });
    expect(h.calls.slice(-3)).toEqual(['startDefaults', 'finish', 'close']);
  });

  it('opened again after it was finished: from the first step', async () => {
    const h = harness({ saved: { agent: 'claude', character: 'fox', mode: 'careful', work: 'background' }, finished: true });
    await h.flow.handle({ type: 'ready' });
    expect(h.last().step).toBe('agent');
    expect(h.last().finished).toBe(true);
  });

  it('says whether Maya runs, is installed or is missing, and whether hands-free is on', async () => {
    for (const maya of ['running', 'installed', 'missing'] as const) {
      const h = harness({ maya, handsFree: maya === 'running' });
      await h.flow.handle({ type: 'ready' });
      expect(h.last().maya).toBe(maya);
      expect(!!h.last().handsFree).toBe(maya === 'running');
    }
    const unknown = harness();
    await unknown.flow.handle({ type: 'ready' });
    expect(unknown.last().maya).toBeUndefined();
  });

  it('the Maya button runs Open Maya and Turn on hands-free runs its command (whose modal asks), then redraws', async () => {
    const h = harness({ maya: 'installed' });
    await h.flow.handle({ type: 'ready' });
    const drawn = h.views.length;
    await h.flow.handle({ type: 'companion' });
    await h.flow.handle({ type: 'handsFree' });
    expect(h.calls).toEqual(['companion', 'handsFree']);
    expect(h.views.length).toBe(drawn + 2);
    expect(h.calls.filter((c) => c.startsWith('apply'))).toEqual([]);
  });
});

// ---- The try-it task against a stand-in app: what an agent's calls would see ----

/** A stand-in TextEdit / Notepad: its front window as an outline, a document with or without text, ⌘N / Ctrl+N. */
function fakeApp(platform: 'mac' | 'win', first: string | null) {
  const docs: string[] = first === null ? [] : [first];
  const calls: SystemCall[] = [];
  const title = () => (platform === 'mac' ? 'TextEdit — Untitled' : 'notepad — Untitled - Notepad');
  const outline = () => {
    if (!docs.length) return platform === 'mac' ? 'TextEdit — Open\n#0.1 button "New Document"' : 'notepad — \n#0.1 pane';
    const v = docs.at(-1)!;
    const box = platform === 'mac' ? '#0.1.1 text area' : '#0.1 text field "Text editor"';
    return `${title()}\n#0.1 scroll area (more inside)\n${box}${v ? ` = "${v}"` : ''} (focused)`;
  };
  const control: TryControl = {
    prepare: async (c) => {
      calls.push(c);
      return {
        text: c.tool,
        summary: c.tool,
        run: async () => {
          if (c.tool === 'system_apps') return JSON.stringify({ installed: ['Calculator', 'Notepad', 'Paint'] });
          if (c.tool === 'system_ui_read') return outline();
          if (c.tool === 'system_ui_keys') docs.push('');
          if (c.tool === 'system_ui_act' && c.action === 'set_value') {
            if (docs.at(-1) !== '') throw new Error('filled a document that had text');
            docs[docs.length - 1] = c.value;
          }
          return 'ok';
        },
      };
    },
  };
  return { control, calls, docs };
}

describe('the try-it task', () => {
  const quick = { sleep: async () => undefined, tries: 3 };

  it('Mac: TextEdit opens on its Open panel, so a new document (⌘N), then the line, read back', async () => {
    const app = fakeApp('mac', null);
    const seen: TryState[] = [];
    const r = await runTryIt({ control: app.control, platform: 'mac', progress: (s) => seen.push(s), ...quick });
    expect(r.status).toBe('passed');
    expect(app.calls.map((c) => c.tool)).toEqual(expect.arrayContaining(['system_open', 'system_ui_keys', 'system_focus', 'system_ui_act']));
    expect(app.calls.find((c) => c.tool === 'system_ui_keys')).toEqual({ tool: 'system_ui_keys', app: 'TextEdit', keys: 'cmd+n' });
    expect(app.calls.find((c) => c.tool === 'system_open')).toEqual({ tool: 'system_open', app: 'TextEdit' });
    expect(app.docs).toEqual([TRY_LINE]);
    expect(r.steps.map((s) => s.what)).toEqual(['Opened TextEdit', 'Made a new document', `Filled in “${TRY_LINE}”`, 'Read it back from TextEdit']);
    expect(seen.length).toBeGreaterThanOrEqual(4);
  });

  it('Windows: Notepad by its Start menu name, filled in its empty document (no new one needed)', async () => {
    const app = fakeApp('win', '');
    const r = await runTryIt({ control: app.control, platform: 'win', ...quick });
    expect(r.status).toBe('passed');
    expect(app.calls.find((c) => c.tool === 'system_open')).toEqual({ tool: 'system_open', app: 'Notepad' });
    expect(app.calls.some((c) => c.tool === 'system_ui_keys')).toBe(false);
    expect(app.docs).toEqual([TRY_LINE]);
  });

  it('never types over the person’s text: a document with text gets a new one beside it', async () => {
    const app = fakeApp('win', 'my unsaved notes');
    const r = await runTryIt({ control: app.control, platform: 'win', ...quick });
    expect(r.status).toBe('passed');
    expect(app.docs).toEqual(['my unsaved notes', TRY_LINE]);
  });

  it('and when no empty document comes, nothing is typed and it says why', async () => {
    const app = fakeApp('mac', 'my notes');
    app.control.prepare = ((orig) => async (c: SystemCall) => (c.tool === 'system_ui_keys' ? { text: '', summary: '', run: async () => 'ok' } : orig(c)))(app.control.prepare);
    const r = await runTryIt({ control: app.control, platform: 'mac', ...quick });
    expect(r.status).toBe('failed');
    expect(r.error).toMatch(/no empty document, so nothing was typed/);
    expect(app.calls.some((c) => c.tool === 'system_ui_act')).toBe(false);
    expect(app.docs).toEqual(['my notes']);
  });

  it('an empty box is one with no value; a disabled one is never used', () => {
    expect(isEmptyBox('mac', { id: '0.1', role: 'text area', name: '', disabled: false, focused: true, more: false })).toBe(true);
    expect(isEmptyBox('mac', { id: '0.1', role: 'text area', name: '', value: 'x', disabled: false, focused: true, more: false })).toBe(false);
    expect(isEmptyBox('win', { id: '0.1', role: 'text field', name: 'Text editor', disabled: true, focused: true, more: false })).toBe(false);
    expect(isEmptyBox('win', { id: '0.1', role: 'text field', name: 'Search', disabled: false, focused: true, more: false })).toBe(false);
  });
});

// ---- On a real desktop (CI's macOS and Windows runners) ----

const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const ON = !!process.env.FRIEDLIVER_SYSTEM_SMOKE && (MAC || WIN);
const OUT = process.env.FRIEDLIVER_FIRST_RUN_DIR ?? path.join(os.tmpdir(), 'first-run');

const SHOT_PS = String.raw`Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
$bmp.Save($env:FL_SHOT_FILE, [System.Drawing.Imaging.ImageFormat]::Png)`;
let shots = 0;
function desktop(label: string): void {
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${String(++shots).padStart(2, '0')}-${label.replace(/[^\w.-]+/g, '-').slice(0, 60)}.png`);
  try {
    if (MAC) execFileSync('/usr/sbin/screencapture', ['-x', file], { timeout: 15_000, stdio: 'ignore' });
    else execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SHOT_PS], { env: { ...process.env, FL_SHOT_FILE: file }, timeout: 60_000, stdio: 'ignore', windowsHide: true });
  } catch {
    // A missing picture is not a failed check.
  }
}

describe.runIf(ON)('on a real desktop: the setup’s checks and the try-it task', () => {
  afterAll(() => {
    // What it opened is closed without saving (it saved nothing).
    try {
      if (MAC) execFileSync('/usr/bin/killall', ['TextEdit'], { stdio: 'ignore' });
      else execFileSync('taskkill.exe', ['/IM', 'notepad.exe', '/F'], { stdio: 'ignore' });
    } catch {
      // Not running.
    }
  });

  it('the permission rows are what the OS says', async () => {
    const view = await checkPermissions();
    const got = Object.fromEntries(view.rows.map((r) => [r.key, r.state]));
    console.log('setup check said', got);
    if (WIN) {
      // UI Automation answers on a real desktop: the taskbar (or a top-level window) was read.
      expect(got.uia).toBe('granted');
      expect(stepsFor('win', view.rows).includes('permissions')).toBe(got.microphone !== 'granted');
    } else {
      // The Mac runner grants Accessibility to the test's process (ui-check.sh checks it too).
      if (process.env.FRIEDLIVER_REQUIRE_AX) expect(got.accessibility).toBe('granted');
      expect(Object.keys(got)).toEqual(['accessibility', 'screen', 'microphone', 'speech']);
    }
  });

  it(
    `opens ${MAC ? 'TextEdit' : 'Notepad'}, makes a new document and fills in the line, with the pointer showing`,
    async () => {
      const { SystemControl } = await import('../src/host/system');
      const { DEFAULT_POINTER, PointerOverlay } = await import('../src/host/pointerOverlay');
      let uiHelper: string | undefined;
      if (MAC) {
        const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-ui-bin-'));
        execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 600_000 });
        uiHelper = path.join(bin, 'friedliver-ui');
        expect(existsSync(uiHelper)).toBe(true);
      }
      const pointer = new PointerOverlay({ platform: MAC ? 'mac' : 'win', ...(uiHelper ? { helper: path.join(path.dirname(uiHelper), 'friedliver-pointer') } : {}), settings: () => DEFAULT_POINTER });
      const sys = new SystemControl({ home: os.homedir(), shotsBase: mkdtempSync(path.join(os.tmpdir(), 'fl-first-run-')), ...(uiHelper ? { uiHelper } : {}), pointer });
      desktop('before');
      const result = await runTryIt({
        control: sys,
        platform: MAC ? 'mac' : 'win',
        progress: (s) => {
          const last = s.steps.at(-1);
          if (last) desktop(`${s.steps.length}-${last.what}`);
        },
      });
      console.log('try-it:', JSON.stringify(result, null, 2));
      desktop('done');
      pointer.dispose();
      await sys.dispose();
      expect(result.status, result.error).toBe('passed');
      expect(result.steps.at(-1)?.what).toMatch(/^Read it back/);
      expect(readdirSync(OUT).filter((f) => f.endsWith('.png')).length).toBeGreaterThan(2);
    },
    900_000,
  );
});
