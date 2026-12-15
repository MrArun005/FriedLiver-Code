// Set Up App Control (host/setupPage.ts): each permission app control and voice need, granted or missing, with a
// button to its System Settings pane. The host asks the OS again every two seconds while this is visible, so a
// switch turned on in System Settings shows here by itself. Built from Agents & Accounts' classes only.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { readyToAct, type PermissionRow, type SetupMessage, type SetupView } from '../shared/setup';
import { send } from './common';
import { BrandMark, Button } from './ui';

const STATE_WORDS: Record<PermissionRow['state'], string> = { granted: 'Granted', missing: 'Missing', unknown: 'Could not check', none: 'Nothing to grant' };
const MARK: Record<PermissionRow['state'], string> = { granted: 'signed-in', none: 'signed-in', missing: 'needs-sign-in', unknown: 'error' };

const post = (m: SetupMessage) => send(m as never);

export function SetupPage({ view }: { view: SetupView | null }) {
  if (!view) return <main class="acct-page" />;
  const ok = readyToAct(view.rows);
  return (
    <main class="acct-page">
      <header class="acct-head">
        <h1>
          <BrandMark size={20} /> Set up app control
        </h1>
        <p class="hint">
          {view.platform === 'other'
            ? 'App control is not supported on Linux yet: agents cannot read or use other apps here, so there is nothing to set up.'
            : view.platform === 'mac'
              ? 'macOS asks you, not FriedLiver, to allow each of these. Open the pane, turn FriedLiver on, and this page updates by itself.'
              : 'Windows needs nothing for app control. The microphone switch is only for dictation and voice.'}
        </p>
      </header>
      {view.rows.length > 0 && (
        <section class="acct-card" aria-labelledby="setup-title">
          <div class="acct-top">
            <h2 id="setup-title">Permissions</h2>
            <span class="grow" />
            <span class="acct-status" data-state={ok ? 'signed-in' : 'needs-sign-in'}>
              <span class="signin-mark" data-state={ok ? 'signed-in' : 'needs-sign-in'} aria-hidden="true" />
              {ok ? 'Ready to use apps' : 'Accessibility is missing'}
            </span>
          </div>
          {view.rows.map((r) => (
            <div key={r.key} class="acct-key" data-perm={r.key} data-state={r.state} {...(r.state === 'granted' || r.state === 'none' ? { 'data-active': '' } : {})}>
              <span class="grow">
                <strong>{r.name}</strong>
                <span class="acct-status acct-tag" data-state={MARK[r.state]}>
                  {STATE_WORDS[r.state]}
                </span>
                <br />
                <span class="hint">{r.why}</span>
              </span>
              {r.pane && r.state !== 'granted' && (
                <Button size="sm" onClick={() => post({ type: 'open', key: r.key })} title="Opens this pane of System Settings">
                  Open Settings
                </Button>
              )}
            </div>
          ))}
          <div class="acct-block">
            <p class="hint">
              Checked {new Date(view.at).toLocaleTimeString()} — again every two seconds while this page is open.{' '}
              <Button variant="link" onClick={() => post({ type: 'recheck' })}>
                Check now
              </Button>
            </p>
          </div>
        </section>
      )}
    </main>
  );
}

function Page() {
  const [view, setView] = useState<SetupView | null>(null);
  useEffect(() => {
    const listener = (e: MessageEvent) => {
      const m = e.data as { type?: string; view?: SetupView };
      if (m?.type === 'setup' && m.view) setView(m.view);
    };
    window.addEventListener('message', listener);
    post({ type: 'ready' });
    return () => window.removeEventListener('message', listener);
  }, []);
  return <SetupPage view={view} />;
}

const root = document.getElementById('root');
if (root && document.body.dataset.surface === 'setup') render(<Page />, root);
