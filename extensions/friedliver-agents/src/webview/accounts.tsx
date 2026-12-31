// Settings (host/accountsPage.ts): a quiet list of sections, one at a time. Agents has a row per agent, and a page of
// its own for each: its sign-in, keys, its CLI's own login and the model and effort new chats start with.
// The page shows what the host sends and asks it to act; it never sees a key.
import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import { SETTINGS_SECTIONS, SIGN_IN_TEXT, type AccountCard, type AccountsView, type CliLine, type CliWhat, type DefaultKey, type KeyView, type LineKey, type MethodView, type RulesView, type SettingsPlace, type SettingsSection, type VendorKey } from '../shared/accounts';
import type { HistoryView } from '../shared/actionHistory';
import { AGENT_EXAMPLE, AGENT_GLYPHS, EMPTY_DRAFT, idFromName, looksSecret, validateDraft, type AgentDraft, type AgentTestResult, type DraftErrors, type EnvRow } from '../shared/agentForm';
import { age, setCustomAgents, type AgentKey } from '../shared/model';
import type { Remembered } from '../shared/permissions';
import { APPROVAL_HINTS, type ApprovalLevel, type SessionOption } from '../shared/session';
import { Icon, send, usePersisted } from './common';
import { HistorySection } from './history';
import { RulesSection } from './rules';
import { COMPUTER, ComputerSection, GeneralSection, MayaSection, More, Pick, SetRow } from './settings';
import { Button, Field, IconButton, Input, MarkSvg, Segmented } from './ui';

const KIND_TEXT: Record<MethodView['kind'], string> = { browser: 'In your browser', terminal: 'In a terminal', key: 'API key' };
const SECTION_NAMES: Record<SettingsSection, string> = { agents: 'Agents', computer: `Your ${COMPUTER}`, maya: 'Maya', rules: 'Rules', history: 'History', general: 'General' };

type HostMessage = { type: 'accounts'; view: AccountsView } | { type: 'rules'; view: RulesView } | { type: 'permissions'; rules: Remembered[] } | { type: 'history'; view: HistoryView };

function Page() {
  const [view, setView] = useState<AccountsView | null>(null);
  const [rules, setRules] = useState<RulesView>();
  const [grants, setGrants] = useState<Remembered[]>();
  const [history, setHistory] = useState<HistoryView>();
  /** Where the page is, kept over a reload of the tab; `n` is the last place the host asked for. */
  const [at, setAt] = usePersisted<SettingsPlace & { n: number }>('settings', { section: 'agents', n: 0 });
  /** The agent the form edits; undefined for a new one. */
  const [editing, setEditing] = useState<AgentDraft>();
  const main = useRef<HTMLElement>(null);
  const go = (to: SettingsPlace) => {
    if (!to.form) setEditing(undefined);
    setAt({ ...to, n: at.n });
  };
  useEffect(() => {
    const listener = (e: MessageEvent) => {
      const m = e.data as HostMessage;
      if (m?.type === 'accounts' && m.view) {
        // Custom agents' names and marks.
        setCustomAgents(m.view.custom ?? []);
        setView(m.view);
      } else if (m?.type === 'rules' && m.view) setRules(m.view);
      else if (m?.type === 'permissions' && m.rules) setGrants(m.rules);
      else if (m?.type === 'history' && m.view) setHistory(m.view);
    };
    window.addEventListener('message', listener);
    send({ type: 'ready' });
    return () => window.removeEventListener('message', listener);
  }, []);
  // Opened from a command, or a chat that needs a sign-in: there, once per opening.
  const place = view?.place;
  useEffect(() => {
    if (!place || place.n === at.n) return;
    setEditing(undefined);
    setAt(place);
  }, [place?.n]);
  // The host reads Rules and History only while they show.
  useEffect(() => {
    if (view) send({ type: 'section', section: at.section });
  }, [!view, at.section]);
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
    // Narrow, the sections are one line scrolled sideways.
    document.querySelector('.set-nav [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    if (at.agent) document.getElementById(`card-${at.agent}`)?.focus({ preventScroll: true });
  }, [!view, at.section, at.agent, at.form]);

  if (!view) return <div className="set-page" />;
  const card = at.agent && view.cards.find((c) => c.agent === at.agent);
  return (
    <div className="set-page">
      <nav className="set-nav fl-nav" aria-label="Settings">
        <Button variant="quiet" size="lg" icon="back" onClick={() => send({ type: 'run', what: 'tasks' })}>
          Back to tasks
        </Button>
        {SETTINGS_SECTIONS.map((id) => (
          <Button key={id} variant="quiet" size="lg" data-section={id} aria-current={id === at.section ? 'page' : undefined} onClick={() => go({ section: id })}>
            {SECTION_NAMES[id]}
          </Button>
        ))}
      </nav>
      <main className="set-main" ref={main} data-section={at.section}>
        <div className="set-column">
          {at.section === 'agents' && at.form ? (
            <AgentForm
              key={editing?.id ?? at.n}
              initial={editing ?? EMPTY_DRAFT}
              editing={editing?.id}
              taken={(view.custom ?? []).map((c) => c.id).filter((id) => id !== editing?.id)}
              onJump={(agent) => go({ section: 'agents', agent })}
              onClose={() => go({ section: 'agents', ...(editing ? { agent: `custom:${editing.id}` as AgentKey } : {}) })}
            />
          ) : at.section === 'agents' && card ? (
            <AgentPage
              card={card}
              onBack={() => go({ section: 'agents' })}
              onEdit={() => {
                setEditing(card.custom);
                go({ section: 'agents', agent: card.agent, form: true });
              }}
            />
          ) : at.section === 'agents' ? (
            <Agents view={view} go={go} />
          ) : at.section === 'computer' ? (
            view.system && <ComputerSection s={view.system} r={view.research} spend={view.maya?.spend} />
          ) : at.section === 'maya' ? (
            <MayaSection view={view} />
          ) : at.section === 'rules' ? (
            <RulesSection rules={rules} grants={grants} />
          ) : at.section === 'history' ? (
            <HistorySection view={history} />
          ) : (
            <GeneralSection view={view} />
          )}
        </div>
      </main>
    </div>
  );
}

// ---- Agents: a row each ----

const LEVELS: { value: ApprovalLevel; label: string }[] = [
  { value: 'full', label: 'Full auto' },
  { value: 'edits', label: 'Edit automatically' },
  { value: 'ask', label: 'Manual' },
];

function Agents({ view, go }: { view: AccountsView; go(to: SettingsPlace): void }) {
  const ready = view.cards.filter((c) => c.record?.status === 'signed-in');
  const rest = view.cards.filter((c) => c.record?.status !== 'signed-in' && !c.unavailable);
  const away = view.cards.filter((c) => c.unavailable);
  const level = view.plain?.['approvals.default'];
  const list = (title: string, cards: AccountCard[]) =>
    cards.length > 0 && (
      <section aria-label={title}>
        <h2>{title}</h2>
        {cards.map((c) => (
          <AgentRow key={c.agent} card={c} onManage={() => go({ section: 'agents', agent: c.agent })} />
        ))}
      </section>
    );
  return (
    <>
      <h1>Agents</h1>
      {list('Ready', ready)}
      {list('Not signed in', rest)}
      {list('Not on this computer', away)}
      <div className="set-end">
        <Button variant="quiet" icon="plus" title="Any program that speaks ACP" onClick={() => go({ section: 'agents', form: true })}>
          Add another agent
        </Button>
      </div>
      {level && (
        <>
          <h2>New tasks</h2>
          <SetRow label="How much it does alone in the project" desc={level === 'full' ? `${APPROVAL_HINTS.full}. Paying always asks` : APPROVAL_HINTS[level]}>
            <Pick label="New tasks start on" value={level} onPick={(value) => send({ type: 'setPlain', key: 'approvals.default', value })} options={LEVELS} />
          </SetRow>
        </>
      )}
    </>
  );
}

/** What it is doing, or how it is signed in, or what is wrong, in one line. */
function stateLine(card: AccountCard): string {
  const r = card.record;
  if (card.unavailable) return card.unavailable;
  if (card.checking) return 'Checking…';
  if (card.busy) return card.busy;
  if (!r) return 'Not checked yet';
  if (r.status === 'signed-in') return card.active ?? 'Signed in';
  return r.status === 'error' && r.message ? r.message.split('\n')[0] : SIGN_IN_TEXT[r.status];
}

function AgentRow({ card, onManage }: { card: AccountCard; onManage(): void }) {
  const r = card.record;
  const only = card.signIn.length === 1 ? card.signIn[0] : undefined;
  return (
    <SetRow label={card.name} desc={stateLine(card)} data-agent={card.agent} data-state={card.checking ? 'checking' : (r?.status ?? 'unknown')}>
      {r?.status === 'signed-in' && card.model && <Choice card={card} option={card.model} k="model" label="Model" />}
      {!card.unavailable && r?.status === 'needs-sign-in' && (
        <Button onClick={() => (only ? send({ type: 'signIn', agent: card.agent, methodId: only.id }) : onManage())}>Sign in</Button>
      )}
      {r?.status === 'not-installed' && card.installCommand && (
        <Button title={`Runs ${card.installCommand} in a new terminal`} onClick={() => send({ type: 'terminal', agent: card.agent as LineKey, what: 'install' })}>
          Install
        </Button>
      )}
      {!card.unavailable && (!r || r.status === 'error') && (
        <Button disabled={card.checking} onClick={() => send({ type: 'check', agent: card.agent })} title="Starts the agent and a short session, then stops using it">
          Check
        </Button>
      )}
      {!card.unavailable && (
        <Button variant="quiet" aria-label={`Manage ${card.name}`} onClick={onManage}>
          Manage
        </Button>
      )}
    </SetRow>
  );
}

// ---- One agent's page ----

function AgentPage({ card, onBack, onEdit }: { card: AccountCard; onBack(): void; onEdit(): void }) {
  const r = card.record;
  const vendor = card.agent !== 'demo';
  const back = (
    <div className="set-back">
      <Button variant="quiet" size="sm" icon="back" onClick={onBack}>
        Agents
      </Button>
    </div>
  );
  if (card.unavailable)
    return (
      <section id={`card-${card.agent}`} tabIndex={-1} aria-labelledby={`title-${card.agent}`}>
        {back}
        <h1 id={`title-${card.agent}`}>{card.name}</h1>
        <p className="set-lead">{card.unavailable}. FriedLiver runs it only inside macOS’s sandbox, so on this system it isn’t offered yet.</p>
      </section>
    );
  const known = card.model || card.effort;
  return (
    <section id={`card-${card.agent}`} tabIndex={-1} aria-labelledby={`title-${card.agent}`}>
      {back}
      <h1 id={`title-${card.agent}`}>{card.name}</h1>
      <p className="set-lead" role="status" data-state={card.checking ? 'checking' : (r?.status ?? 'unknown')}>
        {vendor ? stateLine(card) : 'A fake local agent: no account, no network.'}
      </p>
      {r?.message && r.status !== 'signed-in' && r.status !== 'error' && <p className="set-note">{r.message.split('\n')[0]}</p>}
      {r?.update && <p className="set-note">{r.update}</p>}
      <SetRow label={r?.version ? `Version ${r.version}` : 'Status'} desc={r ? `Checked ${age(r.at, Date.now())} ago` : 'Nothing here starts an agent until you press Check or sign in'}>
        <Button variant="quiet" disabled={card.checking} onClick={() => send({ type: 'check', agent: card.agent })} title="Starts the agent and a short session to read its sign-in and models, then stops using it">
          Check
        </Button>
      </SetRow>
      {vendor && card.installCommand && (r?.status === 'not-installed' || !r) && (
        <>
          <h2>{r ? 'Install' : 'Not installed yet?'}</h2>
          <Line agent={card.agent as LineKey} what="install" line={{ command: card.installCommand }} />
        </>
      )}
      {r?.status !== 'not-installed' && (
        <>
          {known ? (
            <>
              <h2>New chats start with</h2>
              {card.model && (
                <SetRow label="Model">
                  <Choice card={card} option={card.model} k="model" label="Model" />
                </SetRow>
              )}
              {card.effort && (
                <SetRow label="Effort" desc={card.model ? 'Can change with the model' : undefined}>
                  <Choice card={card} option={card.effort} k="thought_level" label="Effort" />
                </SetRow>
              )}
            </>
          ) : (
            <p className="set-note">Its models show after a check or a first chat.</p>
          )}
          {vendor && <SignIn card={card} />}
          {vendor && <SignOut card={card} />}
        </>
      )}
      {card.custom && (
        <>
          <h2>Your agent</h2>
          <SetRow label="Name, command and variables">
            <Button variant="quiet" onClick={onEdit}>
              Edit
            </Button>
          </SetRow>
          <SetRow label={`Remove ${card.name}`} desc="Asks first. Its chats stay">
            <Button variant="quiet" onClick={() => send({ type: 'removeAgent', agent: card.agent as `custom:${string}` })}>
              Remove
            </Button>
          </SetRow>
        </>
      )}
    </section>
  );
}

function SignIn({ card }: { card: AccountCard }) {
  const r = card.record;
  return (
    <>
      <h2>Sign in</h2>
      {card.signIn.length > 0 ? (
        card.signIn.map((m) => (
          <SetRow key={m.id} label={m.name} desc={KIND_TEXT[m.kind]}>
            <Button variant={r?.status === 'needs-sign-in' ? 'secondary' : 'quiet'} title={m.description} aria-label={`Sign in with ${m.name}`} onClick={() => send({ type: 'signIn', agent: card.agent, methodId: m.id })}>
              Sign in
            </Button>
          </SetRow>
        ))
      ) : (
        <p className="set-note">{r ? `${card.name} offered no browser or terminal sign-in.` : `Check to see the ways ${card.name} offers to sign in.`}</p>
      )}
      {card.keys.map((k) => (
        <KeyRow key={k.id} card={card} k={k} />
      ))}
      <p className="set-note">You sign in with its company. FriedLiver never sees a password; a key you set stays in the editor’s secret storage and goes only to {card.name}.</p>
      {card.envKey && !card.keys.some((k) => k.active) && <p className="set-note">{card.envKey} is set in the editor’s environment, so {card.name} gets it.</p>}
      {card.hint && <p className="set-note">{card.hint}</p>}
      {card.cli?.signIn && (
        <More label="Or with its own command">
          <Line agent={card.agent as VendorKey} what="signIn" line={card.cli.signIn} />
          <p className="set-note">{card.cli.note}</p>
        </More>
      )}
    </>
  );
}

function KeyRow({ card, k }: { card: AccountCard; k: KeyView }) {
  const set = k.fields.some((f) => f.set);
  return (
    <SetRow
      label={k.name}
      desc={
        <>
          {k.active ? 'In use. ' : ''}
          {k.description}
          <span className="set-fields mono">{k.fields.map((f) => `${f.env}: ${f.set ? (f.secret ? 'set' : f.value) : 'not set'}`).join('  ')}</span>
        </>
      }
      data-key={k.id}
      data-active={k.active ? '' : undefined}
    >
      {k.active && (
        <Button variant="quiet" aria-label={`Remove ${k.name}`} onClick={() => send({ type: 'clearKey', agent: card.agent as VendorKey })}>
          Remove
        </Button>
      )}
      <Button variant="quiet" aria-label={`${set ? 'Change' : 'Set'} ${k.name}`} onClick={() => send({ type: 'setKey', agent: card.agent as VendorKey, setup: k.id })}>
        {set ? 'Change' : 'Set'}
      </Button>
    </SetRow>
  );
}

function SignOut({ card }: { card: AccountCard }) {
  const r = card.record;
  if (!card.cli || r?.status !== 'signed-in') return null;
  return (
    <>
      <h2>Sign out</h2>
      {r.logout && (
        <SetRow label={`Sign out of ${card.name}`} desc={card.keys.some((k) => k.active) ? 'A key saved here keeps working until you remove it' : undefined}>
          <Button variant="quiet" disabled={!!card.busy} onClick={() => send({ type: 'signOut', agent: card.agent })}>
            Sign out
          </Button>
        </SetRow>
      )}
      <More label={r.logout ? 'Or with its own command' : 'With its own command'}>
        <Line agent={card.agent as VendorKey} what="signOut" line={card.cli.signOut} />
      </More>
    </>
  );
}

/** One of FriedLiver's own lines for a terminal, with Copy and Run. */
function Line({ agent, what, line }: { agent: LineKey; what: CliWhat; line: CliLine }) {
  return (
    <div className="set-line">
      <code>{line.command}</code>
      <IconButton icon="copy" label={`Copy ${line.command}`} muted size="sm" title="Copy" onClick={() => send({ type: 'copy', agent, what })} />
      <Button variant="quiet" icon="terminal" size="sm" title="Runs it in a new terminal" onClick={() => send({ type: 'terminal', agent, what })}>
        Run in terminal
      </Button>
      {line.then && <span className="set-row__desc">{line.then}</span>}
    </div>
  );
}

/** What new chats start with, as our menu (like the composer's pickers, not a native select). */
function Choice({ card, option, k, label }: { card: AccountCard; option: SessionOption; k: DefaultKey; label: string }) {
  return (
    <Pick
      label={`${label} for ${card.name}`}
      value={String(card.chosen[k] ?? option.current)}
      onPick={(value) => send({ type: 'setDefault', agent: card.agent, key: k, value })}
      options={option.choices.map((c) => ({ value: c.value, label: c.name, desc: c.description, group: c.group }))}
    />
  );
}

const GLYPH_NAMES: Record<(typeof AGENT_GLYPHS)[number], string> = { agent: 'Robot', terminal: 'Terminal', hexagon: 'Hexagon', spark: 'Spark' };
const EXAMPLE_JSON = `"friedliver.agents.custom": [\n  ${JSON.stringify(AGENT_EXAMPLE).replace(/,"/g, ', "').replace(/":/g, '": ')}\n]`;

/**
 * "Add an agent": a custom ACP agent into the user's friedliver.agents.custom. The host checks it all again
 * and keeps variables that look like keys in SecretStorage. Test connection starts it once, in an empty folder.
 */
function AgentForm({ initial, editing, taken, onJump, onClose }: { initial: AgentDraft; editing?: string; taken: string[]; onJump(agent: AgentKey): void; onClose(): void }) {
  const [d, setD] = useState<AgentDraft>(initial);
  const [idEdited, setIdEdited] = useState(!!editing);
  const [tried, setTried] = useState(false);
  const [hostErrors, setHostErrors] = useState<DraftErrors>({});
  const [test, setTest] = useState<AgentTestResult | 'running' | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const listener = (e: MessageEvent) => {
      const m = e.data as { type?: string; ok?: boolean; errors?: DraftErrors; result?: AgentTestResult };
      if (m?.type === 'agentTest' && m.result) setTest(m.result);
      if (m?.type === 'agentSaved') {
        setSaving(false);
        if (m.ok) onClose();
        else setHostErrors(m.errors ?? {});
      }
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, []);
  const set = (patch: Partial<AgentDraft>) => {
    setHostErrors({});
    setD((x) => ({ ...x, ...patch, ...(!idEdited && patch.name !== undefined && !editing ? { id: idFromName(patch.name) } : {}) }));
  };
  const setRow = (i: number, patch: Partial<EnvRow>) => set({ env: d.env.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const errors = { ...(tried ? validateDraft(d, taken) : {}), ...hostErrors };
  const save = () => {
    setTried(true);
    if (Object.keys(validateDraft(d, taken)).length) return;
    setSaving(true);
    send({ type: 'saveAgent', draft: d, ...(editing ? { editing } : {}) });
  };
  return (
    <section id="agent-form" aria-labelledby="agent-form-title" tabIndex={-1}>
      <div className="set-back">
        <Button variant="quiet" size="sm" icon="back" onClick={onClose}>
          Agents
        </Button>
      </div>
      <h1 id="agent-form-title">{editing ? `Edit ${initial.name || editing}` : 'Add an agent'}</h1>
      {!editing && (
        <p className="set-lead">
          Any program that speaks ACP on stdin and stdout.{' '}
          <Button variant="link" muted onClick={() => onJump('opencode')}>
            OpenCode
          </Button>{' '}
          and{' '}
          <Button variant="link" muted onClick={() => onJump('copilot')}>
            GitHub Copilot
          </Button>{' '}
          are built in.
        </p>
      )}
      <div className="set-grid">
        <Field label="Name" error={errors.name}>
          <Input value={d.name} placeholder="Qwen Code" onInput={(e) => set({ name: e.currentTarget.value })} />
        </Field>
        <Field label="ID" help={editing ? 'An agent keeps its id: chats find it by that.' : `What @ mentions it: @${d.id || 'id'}`} error={errors.id}>
          <Input
            value={d.id}
            placeholder="qwen"
            disabled={!!editing}
            onInput={(e) => {
              setIdEdited(true);
              set({ id: e.currentTarget.value.toLowerCase() });
            }}
          />
        </Field>
        <Field label="Command" help="The program, by name on your PATH or its full path. No shell: it is started directly." error={errors.command}>
          <Input className="mono" value={d.command} placeholder="qwen" onInput={(e) => set({ command: e.currentTarget.value })} />
        </Field>
        <Field label="Arguments" help={'Separated by spaces; "quote" one with spaces in it.'} error={errors.args}>
          <Input className="mono" value={d.args} placeholder="--acp" onInput={(e) => set({ args: e.currentTarget.value })} />
        </Field>
        <Field label="Install line (optional)" help="Shown on its card with Copy and Run in terminal." error={errors.install}>
          <Input className="mono" value={d.install} placeholder="npm install -g @qwen-code/qwen-code" onInput={(e) => set({ install: e.currentTarget.value })} />
        </Field>
        <Field label="Sign-in hint (optional)" error={errors.signIn}>
          <Input value={d.signIn} placeholder="Run qwen in a terminal and type /auth." onInput={(e) => set({ signIn: e.currentTarget.value })} />
        </Field>
      </div>
      <div>
        <h2>Environment variables (optional)</h2>
        {d.env.map((row, i) => {
          const secret = row.secret || row.saved || looksSecret(row.name, row.value);
          return (
            <div key={i} className="set-env">
              <Input className="mono" aria-label="Variable name" value={row.name} placeholder="NAME" onInput={(e) => setRow(i, { name: e.currentTarget.value })} />
              <Input
                className="mono grow"
                aria-label={`Value of ${row.name || 'the variable'}`}
                type={secret ? 'password' : 'text'}
                value={row.value}
                placeholder={row.saved ? 'Saved; leave empty to keep it' : 'value'}
                onInput={(e) => setRow(i, { value: e.currentTarget.value })}
              />
              {secret && (
                <span className="set-value" data-secret="" title="Kept in the editor’s secret storage, not in settings">
                  Secret
                </span>
              )}
              <IconButton icon="close" label={`Remove ${row.name || 'this variable'}`} muted size="sm" onClick={() => set({ env: d.env.filter((_, j) => j !== i) })} />
            </div>
          );
        })}
        {errors.env && <p className="fl-field__help" data-tone="error">{errors.env}</p>}
        <Button size="sm" variant="quiet" icon="plus" onClick={() => set({ env: [...d.env, { name: '', value: '', secret: false }] })}>
          Add a variable
        </Button>
        <p className="set-note">Names or values that look like keys (…_KEY, …_TOKEN, sk-…) go to the editor’s secret storage; the rest to your user settings.</p>
      </div>
      <div>
        <h2>Mark</h2>
        <Segmented
          label="Mark"
          value={d.glyph}
          onChange={(glyph) => set({ glyph })}
          options={AGENT_GLYPHS.map((g) => ({ value: g, title: GLYPH_NAMES[g], label: <><span className="fl-mark" aria-hidden="true"><MarkSvg agent="" glyph={g} /></span> {GLYPH_NAMES[g]}</> }))}
        />
      </div>
      <More label="Write it in settings.json instead">
        <pre className="set-example mono">{EXAMPLE_JSON}</pre>
        <p className="set-note">Saving writes this to your user settings.json (never a workspace’s). You can write it there by hand too: id, command and args, plus name, env, install, signIn and glyph if you like.</p>
      </More>
      {test && (
        <div role="status">
          <h2>Test connection</h2>
          {test === 'running' ? (
            <p className="set-note">Starting it in an empty folder…</p>
          ) : test.ok ? (
            <>
              <p>
                <Icon name="check" size={14} /> {test.agent ?? 'The agent'} answered over ACP.{' '}
                {test.needsSignIn ? 'It needs a sign-in first.' : test.modelCount ? `It offers ${test.modelCount} model${test.modelCount === 1 ? '' : 's'}.` : 'It reported no models.'}
              </p>
              {test.models.length > 0 && <p className="set-note">Models: {test.models.join(', ')}{test.modelCount > test.models.length ? ', …' : ''}</p>}
              {test.modes.length > 0 && <p className="set-note">Modes: {test.modes.join(', ')}</p>}
              {test.signIn.length > 0 && <p className="set-note">Sign-in: {test.signIn.join(', ')}</p>}
            </>
          ) : (
            <p className="set-note">{test.error}</p>
          )}
        </div>
      )}
      <div className="set-actions">
        <Button
          disabled={test === 'running' || !d.command.trim()}
          onClick={() => {
            setTest('running');
            send({ type: 'testAgent', draft: d, ...(editing ? { editing } : {}) });
          }}
          title="Starts it once in an empty folder: ACP initialize and a session, no prompt"
        >
          Test connection
        </Button>
        <span className="grow" />
        <Button variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" loading={saving} onClick={save}>
          {editing ? 'Save' : 'Add agent'}
        </Button>
      </div>
    </section>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
