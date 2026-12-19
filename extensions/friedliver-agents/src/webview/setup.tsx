// Set Up App Control, the first-run setup (host/setupPage.ts, host/setupFlow.ts, shared/firstRun.ts): pick an agent,
// a character (its name is the wake word), how much agents do before they ask, what they do while you work, the OS
// permissions (asked again every two seconds while this shows, so a switch turned on in System Settings ticks here by
// itself), then a harmless try-it task. The page only names things from fixed lists: the host does the rest.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { AGENT_TITLES, canContinue, CHARACTERS, MAYA, nextStep, prevStep, TRY_APP, TRY_LINE, wakePhrase, type AgentTile, type FlowMessage, type FlowStep, type FlowView } from '../shared/firstRun';
import { readyToAct, type PermissionRow } from '../shared/setup';
import { send } from './common';
import { BrandMark, Button, ChoiceRow, Icon } from './ui';

const post = (m: FlowMessage) => send(m as never);

const STEP_TITLES: Record<FlowStep, string> = { agent: 'Agent', character: 'Character', mode: 'App control', work: 'While you work', permissions: 'Permissions', try: 'Try it' };
const STATE_WORDS: Record<PermissionRow['state'], string> = { granted: 'Granted', missing: 'Missing', unknown: 'Could not check', none: 'Nothing to grant' };
const MARK: Record<PermissionRow['state'], string> = { granted: 'signed-in', none: 'signed-in', missing: 'needs-sign-in', unknown: 'error' };
const AGENT_WORDS: Record<AgentTile['state'], string> = {
  'signed-in': 'Signed in',
  'needs-sign-in': 'Installed, needs you to sign in',
  'not-installed': 'Not installed yet',
  error: 'Problem signing in',
  // The page checks every unchecked agent as it opens (host/setupFlow.ts checkAgents).
  unknown: 'Checking…',
};

/** The character pictures ship beside the stylesheets (media/characters): found from the page's own stylesheet link. */
function characterUrl(id: string): string {
  const css = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]')?.href;
  try {
    return new URL(`characters/${id}.svg`, css ?? location.href).toString();
  } catch {
    return '';
  }
}

function AgentStep({ view }: { view: FlowView }) {
  const chosen = view.choices.agent;
  const tile = view.agents.find((a) => a.key === chosen);
  return (
    <>
      <p class="hint">Your requests, typed or spoken, go to this agent. You can change it any time.</p>
      <div class="setup-choices" role="listbox" aria-label="Agent">
        {view.agents.map((a) => (
          <ChoiceRow
            key={a.key}
            data-agent={a.key}
            selected={chosen === a.key}
            disabled={!a.available}
            label={AGENT_TITLES[a.key]}
            desc={a.available ? AGENT_WORDS[a.state] : 'On the Mac only'}
            onPick={() => post({ type: 'choose', choices: { agent: a.key } })}
          />
        ))}
      </div>
      {chosen && (
        <div class="acct-block">
          <p class="hint">
            {tile?.state === 'signed-in'
              ? `${AGENT_TITLES[chosen]} is signed in.`
              : `Sign in to ${AGENT_TITLES[chosen]} yourself on its card in Agents & Accounts: FriedLiver never signs in for you, and your password never passes through it.`}
          </p>
          <div class="setup-actions">
            <Button size="sm" onClick={() => post({ type: 'checkAgent', agent: chosen })}>
              Check
            </Button>
            {tile?.state !== 'signed-in' && (
              <Button size="sm" variant="primary" onClick={() => post({ type: 'signIn', agent: chosen })}>
                Sign in…
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function CharacterStep({ view }: { view: FlowView }) {
  const chosen = view.choices.character;
  const maya = !!view.choices.maya;
  return (
    <>
      <p class="hint">
        {maya ? 'Maya is your wake word' : 'Its name is your wake word'}: say “{wakePhrase(chosen, maya)}, open {view.platform === 'win' ? 'Notepad' : 'TextEdit'} and type hello”. The Companion takes this
        character and listens for {maya ? 'her name' : 'its name'}, on this computer only; turn the wake word off or mute it from its menu.
      </p>
      <div class="setup-characters" role="listbox" aria-label="Character">
        {CHARACTERS.map((c) => (
          <ChoiceRow
            key={c.id}
            data-character={c.id}
            selected={chosen === c.id}
            label={
              <span class="setup-character">
                <img class="setup-character__img" src={characterUrl(c.id)} alt="" />
                <strong>{c.name}</strong>
              </span>
            }
            desc={maya ? `“${MAYA}”` : `“Hey ${c.name}”`}
            onPick={() => post({ type: 'choose', choices: { character: c.id } })}
          />
        ))}
      </div>
      <div class="setup-characters" role="group" aria-label="Name">
        <ChoiceRow
          multi
          data-maya
          selected={maya}
          label={<strong>Call her {MAYA}</strong>}
          desc={`Say “${MAYA}, open ${view.platform === 'win' ? 'Notepad' : 'TextEdit'}”: her name alone wakes the Companion${view.platform === 'win' ? ', and she answers in her own voice, made on this PC' : ''}.`}
          onPick={() => post({ type: 'choose', choices: { maya: !maya } })}
        />
      </div>
    </>
  );
}

function ModeStep({ view }: { view: FlowView }) {
  const mode = view.choices.mode;
  return (
    <>
      <p class="hint">App control is on, in Careful unless you choose Do it: agents can read and use your other apps from now on. Agents & Accounts → Mac & Windows control can turn off each tool.</p>
      <div class="setup-choices" role="listbox" aria-label="App control">
        <ChoiceRow
          data-mode="careful"
          selected={mode === 'careful'}
          label="Careful (recommended to start)"
          desc="Asks before each app, and every time before anything that sends, deletes or pays."
          onPick={() => post({ type: 'choose', choices: { mode: 'careful' } })}
        />
        <ChoiceRow
          data-mode="doit"
          selected={mode === 'doit'}
          label="Do it"
          desc="Finishes the task without asking at each step. Money, caution (deleting, overwriting, signing out, installing, granting access) and apps that hold secrets still ask every time, and passwords are never typed."
          onPick={() => post({ type: 'choose', choices: { mode: 'doit' } })}
        />
      </div>
    </>
  );
}

function WorkStep({ view }: { view: FlowView }) {
  const work = view.choices.work;
  return (
    <div class="setup-choices" role="listbox" aria-label="While you work">
      <ChoiceRow
        data-work="background"
        selected={work === 'background'}
        label="Keep working in the background (recommended)"
        desc="Agents use apps without taking your screen. A step that needs it (keys, the pointer) asks first and can wait until you are idle, then puts your app, focus and pointer back."
        onPick={() => post({ type: 'choose', choices: { work: 'background' } })}
      />
      <ChoiceRow
        data-work="pause"
        selected={work === 'pause'}
        label="Pause when I use the computer"
        desc="Your own mouse or keyboard pauses the agent at once; Esc twice stops it."
        onPick={() => post({ type: 'choose', choices: { work: 'pause' } })}
      />
    </div>
  );
}

function PermissionsStep({ view }: { view: FlowView }) {
  const ok = readyToAct(view.rows);
  return (
    <>
      <p class="hint">
        {view.platform === 'mac'
          ? 'macOS asks you, not FriedLiver, to allow each of these. Open the pane, turn FriedLiver on, and the row ticks by itself.'
          : 'Windows asks for nothing to use apps: the check reads the taskbar to see that UI Automation answers. The microphone is only for speaking; typing works without it.'}
      </p>
      <span class="acct-status" data-state={ok ? 'signed-in' : 'needs-sign-in'}>
        <span class="signin-mark" data-state={ok ? 'signed-in' : 'needs-sign-in'} aria-hidden="true" />
        {ok ? 'Ready to use apps' : view.platform === 'mac' ? 'Accessibility is missing' : 'UI Automation did not answer'}
      </span>
      {view.rows.map((r) => (
        <div key={r.key} class="acct-key" data-perm={r.key} data-state={r.state} {...(r.state === 'granted' || r.state === 'none' ? { 'data-active': '' } : {})}>
          <span class="grow">
            {(r.state === 'granted' || r.state === 'none') && <Icon name="check" />} <strong>{r.name}</strong>
            {(r.key === 'microphone' || r.key === 'speech') && <span class="hint"> (optional: typing works without it)</span>}
            <span class="acct-status acct-tag" data-state={MARK[r.state]}>
              {STATE_WORDS[r.state]}
            </span>
            <br />
            <span class="hint">{r.why}</span>
            {view.dragHint.includes(r.key) && (
              <span class="setup-drag" data-drag={r.key}>
                <br />
                Not in the list? Drag FriedLiver’s icon from the Finder window into it (or click + and choose FriedLiver), then turn it on.{' '}
                <Button size="sm" variant="link" onClick={() => post({ type: 'reveal' })}>
                  Show FriedLiver in Finder
                </Button>
              </span>
            )}
          </span>
          {r.pane && r.state !== 'granted' && (
            <Button size="sm" onClick={() => post({ type: 'open', key: r.key })} title="Opens this pane of System Settings">
              Open Settings
            </Button>
          )}
        </div>
      ))}
      {view.platform === 'win' && (
        <p class="hint setup-note" data-note="smartscreen">
          If Windows showed “Windows protected your PC” when you installed: FriedLiver is not signed by Microsoft yet. “More info → Run anyway” is how you started it; it asks
          once.
        </p>
      )}
      <p class="hint">
        Checked {new Date(view.at).toLocaleTimeString()}, and again every two seconds while this page is open.{' '}
        <Button variant="link" onClick={() => post({ type: 'recheck' })}>
          Check now
        </Button>
      </p>
    </>
  );
}

function TryStep({ view }: { view: FlowView }) {
  const t = view.try;
  const app = view.platform === 'win' ? TRY_APP.win : TRY_APP.mac;
  return (
    <>
      <p class="hint">
        FriedLiver opens {app}, makes a new document and fills in “{TRY_LINE}”, with its pointer showing where it acts. Nothing is saved: close the window afterwards
        (Don’t Save).
      </p>
      <div class="setup-actions">
        <Button variant="primary" loading={t.status === 'running'} onClick={() => post({ type: 'try' })}>
          {t.status === 'idle' ? 'Try it' : 'Try again'}
        </Button>
        {t.status === 'passed' && (
          <span class="acct-status" data-state="signed-in" data-try="passed">
            <span class="signin-mark" data-state="signed-in" aria-hidden="true" /> App control works
          </span>
        )}
        {t.status === 'failed' && (
          <span class="acct-status" data-state="error" data-try="failed">
            {t.error ?? 'It did not work.'}
          </span>
        )}
      </div>
      {t.steps.length > 0 && (
        <ol class="setup-steps">
          {t.steps.map((s, i) => (
            <li key={i} data-ok={s.ok ? '' : undefined}>
              <Icon name={s.ok ? 'check' : 'warn'} /> {s.what}
            </li>
          ))}
        </ol>
      )}
      <div class="acct-block">
        <h3>And by voice</h3>
        <p class="hint">
          With the Companion running, say “{wakePhrase(view.choices.character, !!view.choices.maya)}, open {app} and type hello”. It goes to {view.choices.agent ? AGENT_TITLES[view.choices.agent] : 'your agent'}
          {view.choices.mode === 'doit' ? '' : ', which asks before it uses the app'}.
        </p>
        <p class="hint" data-voice={t.voiceHeard ? 'heard' : 'waiting'}>
          {t.voiceHeard ? (
            <>
              <Icon name="check" /> Heard: “{t.voiceHeard}”
            </>
          ) : (
            'Waiting to hear you… (no Companion? typing in a chat works the same)'
          )}
        </p>
        {!t.voiceHeard && (
          <div class="setup-actions">
            <Button size="sm" onClick={() => post({ type: 'companion' })}>
              Get the Companion
            </Button>
          </div>
        )}
      </div>
    </>
  );
}

export function FlowPage({ view }: { view: FlowView | null }) {
  if (!view) return <main class="acct-page" />;
  const go = (step: FlowStep | null) => step && post({ type: 'go', step });
  const next = nextStep(view.steps, view.step);
  const back = prevStep(view.steps, view.step);
  const can = canContinue(view.step, view.choices, view.rows);
  const index = view.steps.indexOf(view.step);
  return (
    <main class="acct-page" data-step={view.step}>
      <header class="acct-head">
        <h1>
          <BrandMark size={20} /> Set up FriedLiver
        </h1>
        {view.platform === 'other' ? (
          <p class="hint">App control and voice are not supported on Linux yet: agents cannot read or use other apps here. Pick the agent you work with.</p>
        ) : (
          <p class="hint">A few choices, then a quick try. You can come back any time: FriedLiver: Set Up App Control, or the Companion’s menu.</p>
        )}
        {view.steps.length > 1 && (
          <ol class="setup-stepper" aria-label="Steps">
            {view.steps.map((s, i) => (
              <li key={s} data-current={s === view.step ? '' : undefined} data-done={i < index ? '' : undefined}>
                <Button size="sm" variant="text" aria-current={s === view.step ? 'step' : undefined} onClick={() => go(s)}>
                  {i + 1}. {STEP_TITLES[s]}
                </Button>
              </li>
            ))}
          </ol>
        )}
      </header>
      <section class="acct-card" aria-labelledby="setup-step">
        <div class="acct-top">
          <h2 id="setup-step">{STEP_TITLES[view.step]}</h2>
        </div>
        {view.step === 'agent' && <AgentStep view={view} />}
        {view.step === 'character' && <CharacterStep view={view} />}
        {view.step === 'mode' && <ModeStep view={view} />}
        {view.step === 'work' && <WorkStep view={view} />}
        {view.step === 'permissions' && <PermissionsStep view={view} />}
        {view.step === 'try' && <TryStep view={view} />}
        <div class="acct-block setup-foot">
          {back && (
            <Button onClick={() => go(back)} icon="back">
              Back
            </Button>
          )}
          <span class="grow" />
          {!can.ok && view.step !== 'permissions' && <span class="hint">{can.why}</span>}
          {view.step === 'permissions' && !can.ok && next && (
            <Button variant="quiet" onClick={() => go(next)}>
              Not now
            </Button>
          )}
          {next ? (
            <Button variant="primary" disabled={!can.ok} onClick={() => go(next)} data-next={next}>
              Continue
            </Button>
          ) : (
            <Button variant="primary" disabled={!can.ok} onClick={() => post({ type: 'finish' })} data-finish="">
              Finish
            </Button>
          )}
        </div>
      </section>
    </main>
  );
}

function Page() {
  const [view, setView] = useState<FlowView | null>(null);
  useEffect(() => {
    const listener = (e: MessageEvent) => {
      const m = e.data as { type?: string; view?: FlowView };
      if (m?.type === 'flow' && m.view) setView(m.view);
    };
    window.addEventListener('message', listener);
    post({ type: 'ready' });
    return () => window.removeEventListener('message', listener);
  }, []);
  return <FlowPage view={view} />;
}

const root = document.getElementById('root');
if (root && document.body.dataset.surface === 'setup') render(<Page />, root);
