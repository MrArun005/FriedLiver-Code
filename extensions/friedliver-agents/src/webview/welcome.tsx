// The Welcome page: the box a task starts from (newTask.tsx), then what you may want instead of
// typing, as plain rows: what waits or works in one quiet line, your recent folders, opening one, and on a first run
// the agents to connect and the demo.
import { createRoot } from 'react-dom/client';
import { useRef, useState } from 'react';
import type { RecentFolder } from '../shared/messages';
import { agentFace } from '../shared/model';
import { isVendor } from '../shared/accounts';
import type { ApprovalLevel } from '../shared/session';
import { openChats } from '../shared/view';
import { canStart, connectStatus, welcomeSummary } from '../shared/welcome';
import { send, useHost, useNow, useRoster } from './common';
import { NewTask, useTaskSetup } from './newTask';
import { Button, Row } from './ui';

function Welcome() {
  const [recent, setRecent] = useState<RecentFolder[]>([]);
  const [level, setLevel] = useState<ApprovalLevel>('ask');
  const { state } = useHost((m) => {
    if ((m.type === 'snapshot' || m.type === 'defaults') && m.start) setLevel(m.start);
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
  const setup = useTaskSetup(level);
  const [text, setText] = useState('');
  /** Start was pressed with no agent connected: the words stay and the page says what to do. */
  const [blocked, setBlocked] = useState(false);
  /** Start was pressed with no folder open: the words stay, with an Open folder button that carries the task. */
  const [needFolder, setNeedFolder] = useState(false);
  const sent = useRef('');
  const agent = setup.agents.find((a) => !canStart(a, roster.signIn[a]).ok) ?? setup.agents[0];
  const chats = openChats(state.chats);
  const sum = welcomeSummary(chats, now);
  const firstRun = !recent.length && !state.chats.length;
  const ready = canStart(agent, roster.signIn[agent]);
  const start = () => {
    const prompt = text.trim();
    if (!prompt) return;
    if (!ready.ok) return setBlocked(true);
    sent.current = prompt;
    send(setup.message(prompt));
    setup.reset();
    setText('');
    setBlocked(false);
    setNeedFolder(false);
  };

  return (
    <main className="page">
      <div className="page-body">
        <NewTask
          setup={setup}
          text={text}
          onText={setText}
          onStart={start}
          notice={
            <>
              {needFolder && (
                <div className="new-notice" role="alert" data-need-folder="">
                  <span>
                    <b>Open a folder first</b>
                    <span>Agents work inside the folder you open. Your task starts there once it is open.</span>
                  </span>
                  <Button variant="primary" onClick={() => send({ type: 'openFolder', ...(text.trim() ? { task: { agent, prompt: text.trim() } } : {}) })}>
                    Open folder
                  </Button>
                </div>
              )}
              {blocked && !ready.ok && (
                <div className="new-notice" role="alert" data-blocked="">
                  <span>
                    <b>{ready.title}</b>
                    <span>{ready.detail}</span>
                  </span>
                  <Button variant="primary" onClick={() => send({ type: 'openAccounts', agent })}>
                    {roster.signIn[agent] === 'not-installed' ? `Set up ${agentFace(agent).name}` : `Sign in to ${agentFace(agent).name}`}
                  </Button>
                  <Button
                    variant="quiet"
                    onClick={() =>
                      send({
                        type: 'createTask',
                        agent: 'demo',
                        prompt: text.trim(),
                        worktree: false,
                      })
                    }
                  >
                    Try it with the demo agent
                  </Button>
                </div>
              )}
            </>
          }
        >
          {firstRun ? (
            <section aria-labelledby="wl-connect">
              <h2 id="wl-connect">Connect an agent</h2>
              {roster.agents.filter(isVendor).map((a) => {
                const s = connectStatus(roster.signIn[a]);
                return s.connected ? (
                  <Row key={a} meta={s.words}>
                    {agentFace(a).name}
                  </Row>
                ) : (
                  <Row key={a} label={`Connect ${agentFace(a).name}`} meta={s.words} onPress={() => send({ type: 'openAccounts', agent: a })}>
                    {agentFace(a).name}
                  </Row>
                );
              })}
              <Row
                title="Shows a chat, a request and a review before you sign in"
                meta="No account needed"
                onPress={() =>
                  send({
                    type: 'createTask',
                    agent: 'demo',
                    prompt: 'Show me what you can do',
                    worktree: false,
                  })
                }
              >
                Try the demo agent
              </Row>
              <p>Nothing runs until you sign in. An agent asks before it runs a command or changes files, and you keep or undo what it did.</p>
            </section>
          ) : (
            recent.length > 0 && (
              <section aria-labelledby="wl-recent">
                <h2 id="wl-recent">Recent folders</h2>
                {recent.slice(0, 5).map((r, i) => (
                  <Row key={r.path} title={r.path} label={r.name} meta={r.current ? 'this window' : r.path} onPress={() => send({ type: 'openRecent', index: i })}>
                    {r.name}
                  </Row>
                ))}
              </section>
            )
          )}
          <div className="new-more">
            <Button variant="quiet" onClick={() => send({ type: 'openFolder' })}>
              Open folder
            </Button>
            <Button variant="quiet" onClick={() => send({ type: 'cloneRepo' })}>
              Get a project from GitHub
            </Button>
            <Button variant="quiet" onClick={() => send({ type: 'openAccounts' })}>
              Agents and accounts
            </Button>
          </div>
          {state.chats.length > 0 && (
            <div className="new-more">
              <Button variant="quiet" title="All tasks" onClick={() => send({ type: 'openTasks' })}>
                <span className="ellipsis">{sum.sentence}</span>
              </Button>
            </div>
          )}
        </NewTask>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Welcome />);
