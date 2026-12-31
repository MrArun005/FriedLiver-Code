// The first-run setup (host/setupPage.ts, host/setupFlow.ts, shared/firstRun.ts) in three steps: the agent, what the OS
// must allow (asked again every two seconds while this shows, so a switch turned on in System Settings turns on here by
// itself), and a harmless try. The page only names things from fixed lists: the host does the rest.
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { AGENT_TITLES, canContinue, MAYA, nextStep, prevStep, startLine, TRY_APP, type AgentTile, type FlowMessage, type FlowStep, type FlowView } from '../shared/firstRun';
import { mayaSetupButton } from '../shared/maya';
import { computerWord, type PermissionRow } from '../shared/setup';
import { send } from './common';
import { SetRow } from './settings';
import { Button, ChoiceRow, Icon } from './ui';

const post = (m: FlowMessage) => send(m as never);

const AGENT_WORDS: Record<AgentTile['state'], string> = {
  'signed-in': 'Signed in',
  'needs-sign-in': 'Sign in needed',
  'not-installed': 'Not installed',
  error: 'Problem signing in',
  // The page checks every unchecked agent as it opens (host/setupFlow.ts checkAgents).
  unknown: 'Checking…',
};
const LINUX = {
  on: 'App control works here with nothing to grant. In an X11 session agents can read and use other apps’ windows; under Wayland they can only list apps and read and press their controls. Apps show their controls through AT-SPI (python3-gi, gir1.2-atspi-2.0). The guided try is not on Linux yet.',
  off: 'Using your other apps is not on here: on Linux it needs FriedLiver’s Linux helper (native/linux/install.sh) and, for clicks and keys, an X11 session with xdotool, xprop, xwininfo, wmctrl, xrandr, xinput and ImageMagick; reading controls needs python3-gi and gir1.2-atspi-2.0.',
};

const On = ({ children = 'On' }: { children?: string }) => (
  <span className="set-value">
    <Icon name="check" size={14} /> {children}
  </span>
);

function AgentStep({ view }: { view: FlowView }) {
  const chosen = view.choices.agent;
  const tile = view.agents.find((a) => a.key === chosen);
  return (
    <>
      <h1 id="setup-step">Who should do the work?</h1>
      <p className="set-lead">Everything you type or say goes to this agent. You can switch at any time.</p>
      <div role="listbox" aria-label="Agent">
        {view.agents.map((a) => (
          <ChoiceRow
            key={a.key}
            data-agent={a.key}
            className="fl-radio--tile"
            selected={chosen === a.key}
            disabled={!a.available}
            label={AGENT_TITLES[a.key]}
            end={a.available ? AGENT_WORDS[a.state] : 'On the Mac only'}
            onPick={() => post({ type: 'choose', choices: { agent: a.key } })}
          />
        ))}
      </div>
      {chosen && tile && tile.state !== 'signed-in' && tile.state !== 'unknown' && (
        <SetRow label={`${AGENT_TITLES[chosen]} needs you`} desc="You sign in with its company. FriedLiver never sees your password">
          <Button variant="quiet" onClick={() => post({ type: 'checkAgent', agent: chosen })}>
            Check
          </Button>
          <Button onClick={() => post({ type: 'signIn', agent: chosen })}>{tile.state === 'not-installed' ? 'Set up' : 'Sign in'}</Button>
        </SetRow>
      )}
      {view.platform === 'other' && <p className="set-note">{view.linuxControl ? `${LINUX.on} ${startLine(view.choices)}` : LINUX.off}</p>}
    </>
  );
}

const isOn = (r: PermissionRow) => r.state === 'granted' || r.state === 'none';

function PermissionsStep({ view }: { view: FlowView }) {
  const mac = view.platform === 'mac';
  return (
    <>
      <h1 id="setup-step">Let FriedLiver use your {computerWord(view.platform)}</h1>
      <p className="set-lead">{mac ? 'macOS asks you for each one. A row turns on here by itself once you allow it.' : 'Windows asks for nothing to use your apps. Only the microphone needs your yes, if you want to talk.'}</p>
      {view.rows.map((r) => (
        <SetRow
          key={r.key}
          data-perm={r.key}
          data-state={r.state}
          data-active={isOn(r) ? '' : undefined}
          label={r.name}
          desc={
            <>
              {r.why}
              {view.dragHint.includes(r.key) && (
                <span className="set-fields" data-drag={r.key}>
                  Not in the list? Drag FriedLiver’s icon from the Finder window into it, or click + and choose FriedLiver, then turn it on.{' '}
                  <Button variant="link" muted onClick={() => post({ type: 'reveal' })}>
                    Show FriedLiver in Finder
                  </Button>
                </span>
              )}
            </>
          }
        >
          {isOn(r) ? (
            <On />
          ) : r.pane ? (
            <Button onClick={() => post({ type: 'open', key: r.key })} aria-label={`Turn on ${r.name}`} title="Opens this pane of the system’s settings">
              Turn on
            </Button>
          ) : (
            <span className="set-value">{r.state === 'missing' ? 'No answer' : 'Could not check'}</span>
          )}
        </SetRow>
      ))}
      {!view.rows.every(isOn) && (
        <p className="set-note">
          Checked again every two seconds.{' '}
          <Button variant="link" muted onClick={() => post({ type: 'recheck' })}>
            Check now
          </Button>
        </p>
      )}
      {view.platform === 'win' && (
        <p className="set-note" data-note="smartscreen">
          If Windows said “Windows protected your PC” when you installed: FriedLiver is not signed by Microsoft yet. It asks once.
        </p>
      )}
    </>
  );
}

function TryStep({ view }: { view: FlowView }) {
  const t = view.try;
  const app = view.platform === 'win' ? TRY_APP.win : TRY_APP.mac;
  const maya = mayaSetupButton(view.maya);
  return (
    <>
      <h1 id="setup-step">Try it once</h1>
      <p className="set-lead">
        Say it, or press the button. {MAYA} opens {app} and types hello. Nothing is saved.
      </p>
      <div className="setup-try">
        <span>
          “{MAYA}, open {app} and type hello”
        </span>
        <Button variant="secondary" loading={t.status === 'running'} onClick={() => post({ type: 'try' })}>
          {t.status === 'idle' ? 'Try it' : 'Try again'}
        </Button>
      </div>
      {t.steps.length > 0 && (
        <ol className="setup-steps">
          {t.steps.map((s, i) => (
            <li key={i} data-ok={s.ok ? '' : undefined}>
              <Icon name={s.ok ? 'check' : 'warn'} size={14} /> {s.what}
            </li>
          ))}
        </ol>
      )}
      {t.status === 'passed' && (
        <p className="set-note" role="status" data-try="passed">
          It works. Close the window without saving.
        </p>
      )}
      {t.status === 'failed' && (
        <p className="set-note" role="status" data-try="failed">
          {t.error ?? 'It did not work.'}
        </p>
      )}
      {t.voiceHeard && (
        <p className="set-note" role="status" data-voice="heard">
          <Icon name="check" size={14} /> Heard: “{t.voiceHeard}”
        </p>
      )}
      <p className="set-note" data-start="">
        {startLine(view.choices)}
      </p>
      {!t.voiceHeard && (
        <SetRow label="Talk to her" desc="Typing in a chat works the same" data-voice="waiting" data-maya={view.maya ?? 'missing'}>
          {maya.action ? <Button variant="quiet" onClick={() => post({ type: 'companion' })}>{maya.label}</Button> : <On>Running</On>}
        </SetRow>
      )}
      <SetRow label="Hands-free" desc="Say it, and it is done. It asks you to confirm first" data-hands-free={view.handsFree ? 'on' : 'off'}>
        {view.handsFree ? (
          <On />
        ) : (
          <Button variant="quiet" aria-label="Turn on hands-free" onClick={() => post({ type: 'handsFree' })}>
            Turn on
          </Button>
        )}
      </SetRow>
    </>
  );
}

export function FlowPage({ view }: { view: FlowView | null }) {
  if (!view) return <main className="setup-page" />;
  const go = (step: FlowStep | null) => step && post({ type: 'go', step });
  const next = nextStep(view.steps, view.step);
  const back = prevStep(view.steps, view.step);
  const can = canContinue(view.step, view.choices, view.rows);
  return (
    <main className="setup-page" data-step={view.step} aria-labelledby="setup-step">
      <div className="setup-column">
        {view.step === 'agent' && <AgentStep view={view} />}
        {view.step === 'permissions' && <PermissionsStep view={view} />}
        {view.step === 'try' && <TryStep view={view} />}
        <footer className="setup-foot">
          {view.steps.length > 1 && (
            <span className="set-row__desc">
              {view.steps.indexOf(view.step) + 1} of {view.steps.length}
            </span>
          )}
          <span className="grow" />
          {back && (
            <Button variant="quiet" size="lg" onClick={() => go(back)}>
              Back
            </Button>
          )}
          {view.step === 'permissions' && !can.ok && next && (
            <Button variant="quiet" size="lg" title={can.why} onClick={() => go(next)}>
              Not now
            </Button>
          )}
          {next ? (
            <Button variant="primary" size="lg" disabled={!can.ok} title={can.why} onClick={() => go(next)} data-next={next}>
              Continue
            </Button>
          ) : (
            <Button variant="primary" size="lg" disabled={!can.ok} title={can.why} onClick={() => post({ type: 'finish' })} data-finish="">
              Finish
            </Button>
          )}
        </footer>
      </div>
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

createRoot(document.getElementById('root')!).render(<Page />);
