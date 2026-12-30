// The Welcome page (COMPONENTS.md v2 §2.38, redrawn Bold v3): the greeting as the page's display line and one
// sentence of state, the hero Ask box, then three blocks: what needs you is the one block of colour (blue); what is
// working and what got done today, and your agents and recent folders, are calm white cards (owner, 2026-12-14:
// "less things, more clean"). First run (no
// folders, no chats): the Ask box, "Connect an agent" and "Try the demo agent" instead of the lists.
import { createRoot } from 'react-dom/client';
import { useRef, useState } from 'react';
import type { RecentFolder } from '../shared/messages';
import type { AgentKey, ChatView } from '../shared/model';
import { agentFace } from '../shared/model';
import { isVendor, preselectAgents } from '../shared/accounts';
import { ago, cardLine, needsYou, openChats, planProgress } from '../shared/view';
import { agentWords, canStart, connectStatus, welcomeSummary } from '../shared/welcome';
import { Dot, send, useHost, useNow, useRoster } from './common';
import { AskBox, Avatar, Block, BlockItem, BlockNote, BlockSub, BrandMark, Button, Eyebrow, Icon, Keycaps, Mega, Progress, type IconName } from './ui';

/** First run: what happens after you connect an agent (V17). */
const NEXT_STEPS: { icon: IconName; title: string; text: string }[] = [
  { icon: 'user', title: 'Connect an agent', text: 'Sign in with its account or an API key. Nothing runs until you do.' },
  { icon: 'ask', title: 'Describe a task', text: 'Type it in the box above. The agent plans it and starts in this window.' },
  { icon: 'hand', title: 'Decide when it asks', text: 'Before it runs a command or changes files, it asks. Requests wait in Needs you.' },
  { icon: 'diff', title: 'Review and keep', text: 'Read the changes, then keep them or send them back.' },
];

/** A count as the labels print it: two digits, so 3 reads 03. */
const two = (n: number) => String(n).padStart(2, '0');

const greeting = (d: Date) => (d.getHours() < 12 ? 'Good morning' : d.getHours() < 18 ? 'Good afternoon' : 'Good evening');

function Welcome() {
  const [recent, setRecent] = useState<RecentFolder[]>([]);
  const { state } = useHost((m) => {
    if (m.type === 'recent') setRecent(m.items);
    // Started with no folder open: the words come back, with Open folder (the task starts once it is open).
    if (m.type === 'needFolder') {
      setText(sent.current);
      setNeedFolder(true);
    }
    // Words typed in the built-in Agents window (patch 0230): kept here, never sent by themselves.
    if (m.type === 'draft') {
      setText(m.text);
      setBlocked(false);
    }
  });
  const now = useNow(30_000);
  const roster = useRoster();
  const [text, setText] = useState('');
  /** Start was pressed with no agent connected: the words stay and the page says what to do. */
  const [blocked, setBlocked] = useState(false);
  /** Start was pressed with no folder open: the words stay, with an Open folder button that carries the task. */
  const [needFolder, setNeedFolder] = useState(false);
  const sent = useRef('');
  const agent: AgentKey = preselectAgents(roster, ['claude'])[0] ?? 'claude';
  const chats = openChats(state.chats);
  const sum = welcomeSummary(chats, now);
  const firstRun = !recent.length && !state.chats.length;
  const ready = canStart(agent, roster.signIn[agent]);
  const start = () => {
    const prompt = text.trim();
    if (!prompt) return;
    if (!ready.ok) return setBlocked(true);
    sent.current = prompt;
    send({ type: 'createTask', agent, prompt, worktree: false });
    setText('');
    setBlocked(false);
    setNeedFolder(false);
  };
  const open = (c: ChatView) => send({ type: 'openChat', chatId: c.id });

  return (
    <main className="welcome">
      <header className="wl-hero">
        <div className="wl-hello">
          <Eyebrow>
            <BrandMark size={16} className="wl-mark" /> FriedLiver
          </Eyebrow>
          <Mega>{greeting(new Date(now)).toLowerCase()}</Mega>
          <p>{sum.sentence}</p>
        </div>
        <span className="wl-grow" />
        <Button variant="quiet" icon="folder" onClick={() => send({ type: 'openFolder' })}>
          Open folder
        </Button>
        <Button variant="quiet" icon="branch" onClick={() => send({ type: 'cloneRepo' })}>
          Get a project from GitHub
        </Button>
        {!firstRun && (
          <Button variant="secondary" icon="agents" onClick={() => send({ type: 'openTasks' })}>
            Agent Manager
          </Button>
        )}
      </header>

      <div className="wl-ask-row">
        <AskBox hero value={text} onInput={setText} onSubmit={start} label="Describe a task" placeholder={`What do you want to build or change? ${agentFace(agent).name} will start on it.`}>
          <Button variant="primary" kbd="⏎" disabled={!text.trim()} onClick={start}>
            Start
          </Button>
        </AskBox>
      </div>
      {needFolder && (
        <div className="wl-blocked" role="alert" data-need-folder="">
          <Icon name="folder" />
          <span className="wl-two">
            <b>Open a folder first</b>
            <span>Agents work inside the folder you open. Your task starts there once it is open.</span>
          </span>
          <Button size="sm" variant="primary" icon="folder" onClick={() => send({ type: 'openFolder', ...(text.trim() ? { task: { agent, prompt: text.trim() } } : {}) })}>
            Open folder
          </Button>
        </div>
      )}
      {blocked && !ready.ok && (
        <div className="wl-blocked" role="alert" data-blocked="">
          <Icon name="info" />
          <span className="wl-two">
            <b>{ready.title}</b>
            <span>{ready.detail}</span>
          </span>
          <Button size="sm" variant="primary" onClick={() => send({ type: 'openAccounts', agent })}>
            {roster.signIn[agent] === 'not-installed' ? `Set up ${agentFace(agent).name}` : `Sign in to ${agentFace(agent).name}`}
          </Button>
          <Button size="sm" variant="quiet" onClick={() => send({ type: 'createTask', agent: 'demo', prompt: text.trim(), worktree: false })}>
            Try it with the demo agent
          </Button>
        </div>
      )}

      {firstRun ? (
        <div className="wl-blocks wl-first">
          <Block tone="calm" label="Connect an agent" eyebrow="Start here" meta={`${two(roster.agents.filter(isVendor).length)} agents`} title="connect an agent">
            <div className="wl-agents">
              {roster.agents.filter(isVendor).map((a) => {
                const s = connectStatus(roster.signIn[a]);
                return (
                  <BlockItem key={a}>
                    <Avatar agent={a} size="lg" />
                    <span className="wl-two">
                      <b>{agentFace(a).name}</b>
                      <span>{s.words}</span>
                    </span>
                    {s.connected ? (
                      <Dot state="done" still />
                    ) : (
                      <Button size="sm" aria-label={`Connect ${agentFace(a).name}`} onClick={() => send({ type: 'openAccounts', agent: a })}>
                        Connect
                      </Button>
                    )}
                  </BlockItem>
                );
              })}
            </div>
            <section aria-label="Try the demo agent" className="wl-demo">
              <Button variant="quiet" icon="play" onClick={() => send({ type: 'createTask', agent: 'demo', prompt: 'Show me what you can do', worktree: false })}>
                Try the demo agent
              </Button>
              <p className="wl-empty">It runs on this machine with no account, so you can see a chat, a request and a review before you sign in.</p>
            </section>
            <Button variant="link" muted onClick={() => send({ type: 'openAccounts' })}>
              Agents &amp; Accounts
            </Button>
          </Block>
          <Block tone="calm" label="What happens next" eyebrow="How it goes" meta={`${two(NEXT_STEPS.length)} steps`} title="what happens next">
            <ol className="wl-steps">
              {NEXT_STEPS.map((step) => (
                <li key={step.title}>
                  <BlockItem>
                    <Icon name={step.icon} />
                    <span className="wl-two">
                      <b>{step.title}</b>
                      <span>{step.text}</span>
                    </span>
                  </BlockItem>
                </li>
              ))}
            </ol>
          </Block>
        </div>
      ) : (
        <div className="wl-blocks">
          <Block tone="needs" label="Needs you" eyebrow="Needs you" meta={`${two(sum.needs.length)} waiting`} title="your call">
            {sum.needs.length ? (
              sum.needs.slice(0, 4).map((c) => (
                <BlockItem key={c.id}>
                  <Avatar agent={c.agent} />
                  <span className="wl-two">
                    <b>{c.title}</b>
                    <span>
                      {cardLine(state, c).text} · {ago(c.lastActivity, now)}
                    </span>
                  </span>
                  <Button size="sm" aria-label={`Open ${c.title}`} onClick={() => open(c)}>
                    Open
                  </Button>
                </BlockItem>
              ))
            ) : (
              <BlockNote>Nothing waits for you. When an agent asks, it shows here first.</BlockNote>
            )}
          </Block>
          <Block tone="calm" label="Working" eyebrow="Working" meta={`${two(sum.working.length)} running`} title="in motion">
            {sum.working.length ? (
              sum.working.slice(0, 4).map((c) => {
                const p = planProgress(c);
                return (
                  <BlockItem key={c.id} label={c.title} onPress={() => open(c)}>
                    <Avatar agent={c.agent} working />
                    <span className="wl-two">
                      <b>{c.title}</b>
                      <span>{p?.currentText ? `${p.currentText} · step ${p.current} of about ${p.steps.length}` : cardLine(state, c).text}</span>
                      {p && (
                        <span className="wl-bar">
                          <Progress value={p.done} max={p.steps.length} label={`${p.done} of ${p.steps.length} steps`} />
                        </span>
                      )}
                    </span>
                  </BlockItem>
                );
              })
            ) : (
              <BlockNote>Nothing is running. Describe a task above and an agent starts on it.</BlockNote>
            )}
            {sum.done.length > 0 && (
              <>
                <BlockSub>Done today · {two(sum.done.length)}</BlockSub>
                {sum.done.slice(0, 3).map((c) => (
                  <BlockItem key={c.id} slim label={c.title} onPress={() => open(c)}>
                    <Dot state="done" still />
                    <span className="wl-name">{c.title}</span> <span className="wl-sub">{agentFace(c.agent).name}</span>
                    <span className="wl-grow" />
                    <span className="wl-meta">{new Date(c.lastActivity).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                  </BlockItem>
                ))}
                {sum.done.length > 3 && <BlockNote>and {sum.done.length - 3} more</BlockNote>}
              </>
            )}
          </Block>
          <Block tone="calm" label="Agents" eyebrow="Agents" meta={`${two(roster.agents.length)} here`} title="the team">
            <div className="wl-agents">
              {roster.agents.map((a) => {
                const mine = chats.filter((c) => c.agent === a);
                const working = mine.filter((c) => c.busy).length;
                const waiting = mine.filter(needsYou).length;
                const words = agentWords(roster.signIn[a], working, waiting);
                const missing = roster.signIn[a] === 'not-installed';
                return (
                  <BlockItem key={a} label={`${agentFace(a).name}: ${words}${missing ? '. Install' : ''}`} onPress={() => send({ type: 'openAccounts', agent: a })}>
                    <Avatar agent={a} working={working > 0} />
                    <span className="wl-two">
                      <b>{agentFace(a).name}</b>
                      <span data-not-installed={missing ? '' : undefined}>{words}</span>
                    </span>
                    {missing && (
                      // The whole row opens Agents & Accounts, where it installs: said as its action.
                      <>
                        <span className="wl-grow" />
                        <span className="fl-pill" data-install="">
                          Install
                        </span>
                      </>
                    )}
                  </BlockItem>
                );
              })}
            </div>
            <BlockSub>Recent</BlockSub>
            {recent.length ? (
              recent.slice(0, 5).map((r, i) => (
                <BlockItem key={r.path} slim title={r.path} label={r.name} onPress={() => send({ type: 'openRecent', index: i })}>
                  <Icon name="folder" />
                  <span className="wl-name">{r.name}</span> <span className="wl-sub">{r.path}</span>
                  {r.current && (
                    <>
                      <span className="wl-grow" />
                      <span className="wl-meta">this window</span>
                    </>
                  )}
                </BlockItem>
              ))
            ) : (
              <BlockNote>Folders you open show here.</BlockNote>
            )}
          </Block>
        </div>
      )}
      <p className="wl-keys">
        <Keycaps keys="⇧⌘A" /> opens a chat in the editor · <Keycaps keys="⇧⌘P" /> runs any command
      </p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Welcome />);
