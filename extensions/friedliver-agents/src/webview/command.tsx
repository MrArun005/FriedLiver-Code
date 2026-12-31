// Agents: every agent running now, side by side, each with its last few steps, who it put to work, and what it asks;
// under them your named agents (docs/WORKFORCE.md), each in a chat, a folder and a role of its own, and a box to give
// them work ("Pilot, build the login page"). Who uses the screen, and who waits for it, is one quiet line: there is one
// screen and several agents.
import { createRoot } from 'react-dom/client';
import { memo, useMemo, useRef, useState } from 'react';
import type { HostMessage } from '../shared/messages';
import { age, type AppState, type ChatView } from '../shared/model';
import type { ApprovalLevel } from '../shared/session';
import type { Approvable } from '../shared/approval';
import { agentName, cardLine, clip, foldSubs, messageStamp, openChats, statusOf, subagents, linkedRows, type HelperRow } from '../shared/view';
import { chatTip } from '../shared/names';
import { crewView, ROLE_KEYS, ROLES, type CrewMember, type CrewState, type CrewView, type RoleKey } from '../shared/workforce';
import { Dot, LiveState, Popover, send, useHost, useNow } from './common';
import { ApprovalCard } from './approval';
import { Compare, ofGroup } from './compare';
import { decisionId } from './controls';
import { Linked, Subagents } from './helpers';
import { useComposer } from './newTask';
import { PageHead, PageTabs } from './page';
import { AskBox, Button, IconButton, Input, MenuItem, Row, Segmented } from './ui';

type Crew = Extract<HostMessage, { type: 'crew' }>;

const STATE: Record<CrewState, { words: string; dot: string }> = {
  idle: { words: 'Free', dot: 'idle' },
  working: { words: 'Working', dot: 'working' },
  'waiting-screen': { words: 'Waiting for the screen', dot: 'working' },
  'needs-you': { words: 'Needs you', dot: 'needs-you' },
  paused: { words: 'Paused', dot: 'idle' },
  error: { words: 'Problem', dot: 'error' },
};

const act = (id: string, a: 'open' | 'pause' | 'resume' | 'stop') => send({ type: 'crewAct', id, act: a });

/** The last few things it did or said, the newest last; of what it says, the end. */
function liveLines(chat: ChatView, n = 3): { key: string; text: string }[] {
  const out: { key: string; text: string }[] = [];
  for (let at = chat.items.length - 1; at >= 0 && out.length < n; at--) {
    const i = chat.items[at];
    if (i.kind === 'user') break;
    if (i.kind === 'tool' && !i.parent) out.push({ key: i.id, text: i.title });
    if (i.kind === 'agent' && i.text.trim())
      out.push({
        key: `a${at}`,
        text: clip(i.text.trim().split('\n').at(-1)!, 200),
      });
  }
  return out.reverse();
}

/** When the turn it is in began: your last message, else the chat's start. */
function since(chat: ChatView): number {
  const asked = chat.items.findLast((i) => i.kind === 'user');
  return (asked && messageStamp(asked)?.at) ?? chat.createdAt;
}

interface TileProps {
  chat: ChatView;
  /** Its named agent, when it is one's chat. */
  name?: string;
  time: string;
  part?: string;
  linked: HelperRow[];
  /** `linked`, as one string: the tile draws again for its own chat, its links or its minute, never for another agent's words. */
  linkedKey: string;
  state: { current: AppState };
  now: number;
  onCompare(group: string): void;
}

const Tile = memo(TileView, (a: TileProps, b: TileProps) => a.chat === b.chat && a.name === b.name && a.time === b.time && a.part === b.part && a.linkedKey === b.linkedKey);

function TileView({ chat: c, name, time, part, linked, state, now, onCompare }: TileProps) {
  const line = cardLine(state.current, c);
  const d = line.decision;
  const item = d && c.items.find((i): i is Approvable => decisionId(i) === d.id && i.kind !== 'question');
  const live = liveLines(c);
  const open = () => send({ type: 'openChat', chatId: c.id });
  return (
    <article className="tile" data-status={statusOf(c)} aria-label={`${c.title}, ${name ?? agentName(c.agent)}`}>
      <header>
        <Dot state={statusOf(c)} />
        <h3 title={chatTip(c)}>
          <Button variant="text" truncate onClick={open}>
            {c.title}
          </Button>
        </h3>
        <time title="How long this turn has run">{time}</time>
        <span className="tile-acts">
          <IconButton icon="open" label={`Open ${c.title}`} title="Open" onClick={open} />
          {c.busy && <IconButton icon="stop" label={`Stop ${c.title}`} title="Stop" onClick={() => send({ type: 'stop', chatId: c.id })} />}
        </span>
      </header>
      <p className="tile-who">
        {[name ?? agentName(c.agent), name && agentName(c.agent), part].filter(Boolean).join(' · ')}
        {part && c.group && (
          <Button variant="link" muted onClick={() => onCompare(c.group!)}>
            Compare
          </Button>
        )}
      </p>
      {d && !item && (
        <p className="tile-ask">
          {line.text}
          {line.waiting > 1 && `, and ${line.waiting - 1} more`}
        </p>
      )}
      {item ? (
        <ApprovalCard item={item} chat={c} state={state.current} />
      ) : d ? (
        <div>
          <Button onClick={open}>Answer</Button>
        </div>
      ) : (
        <ol className="tile-lines" aria-label="What it is doing">
          {live.map((l) => (
            <li key={l.key} title={l.text}>
              {l.text}
            </li>
          ))}
          {!live.length && <li>{line.text}</li>}
        </ol>
      )}
      <Subagents chat={c} subs={subagents(c)} now={now} />
      <Linked rows={linked} />
    </article>
  );
}

/** Every chat that works or waits for you: what waits first, then the ones that began first, so tiles keep their place. */
function Running({ state, names, now, onCompare, onNew }: { state: AppState; names: Map<string, string>; now: number; onCompare(group: string): void; onNew(): void }) {
  const latest = useRef(state);
  latest.current = state;
  const waits = (c: ChatView) => statusOf(c) === 'needs-you';
  const chats = openChats(state.chats)
    .filter((c) => waits(c) || c.busy || foldSubs(subagents(c)).live.some((s) => s.state === 'working'))
    .sort((a, b) => Number(waits(b)) - Number(waits(a)) || a.createdAt - b.createdAt);
  const working = chats.filter((c) => !waits(c)).length;
  return (
    <section className="page-group" aria-labelledby="g-running">
      <header>
        <h2 id="g-running">Running now</h2>
        {chats.length > 0 && <span className="pr-quiet">{[working && `${working} working`, chats.length > working && `${chats.length - working} waiting for you`].filter(Boolean).join(', ')}</span>}
      </header>
      {chats.length ? (
        <div className="tiles">
          {chats.map((c) => {
            const linked = linkedRows(state, c);
            return (
              <Tile
                key={c.id}
                chat={c}
                name={names.get(c.id)}
                time={age(since(c), now)}
                part={ofGroup(state.chats, c)}
                linked={linked}
                linkedKey={JSON.stringify(linked)}
                state={latest}
                now={now}
                onCompare={onCompare}
              />
            );
          })}
        </div>
      ) : (
        <div className="page-empty">
          <p>Nothing is running.</p>
          <Button variant="quiet" onClick={onNew}>
            New task
          </Button>
        </div>
      )}
    </section>
  );
}

function CrewRow({ v, now, onTo }: { v: CrewView; now: number; onTo(id: string): void }) {
  const s = STATE[v.state];
  const busy = v.state === 'working' || v.state === 'waiting-screen' || v.state === 'needs-you';
  const words = [v.state === 'needs-you' || v.state === 'paused' || v.state === 'error' ? s.words : '', v.activity ?? v.task ?? 'No task yet', v.waiting > 1 ? `${v.waiting} requests waiting` : '']
    .filter(Boolean)
    .join(' · ');
  return (
    <article
      className="pr"
      data-state={v.state}
      aria-label={`${v.name}: ${s.words}`}
      title={v.folder}
      onClick={(e) => !(e.target as HTMLElement).closest('button') && (v.chatId ? act(v.id, 'open') : onTo(v.id))}
    >
      <Dot state={s.dot} />
      <span className="pr-title">{v.name}</span>
      <span className="pr-quiet" title={ROLES[v.role].hint}>
        {ROLES[v.role].title}
      </span>
      <span className="pr-line" title={words}>
        {words}
      </span>
      <span className="pr-who">{v.agent}</span>
      <time className="pr-time">{v.lastActivity ? age(v.lastActivity, now) : ''}</time>
      <span className="pr-acts">
        {v.chatId && (
          <Button variant="quiet" aria-label={`Open ${v.name}`} onClick={() => act(v.id, 'open')}>
            Open
          </Button>
        )}
        {v.state === 'paused' ? (
          <Button variant="quiet" aria-label={`Resume ${v.name}`} onClick={() => act(v.id, 'resume')}>
            Resume
          </Button>
        ) : (
          <Button variant="quiet" aria-label={`Pause ${v.name}`} onClick={() => act(v.id, 'pause')}>
            Pause
          </Button>
        )}
        {busy && (
          <Button variant="quiet" aria-label={`Stop ${v.name}`} onClick={() => act(v.id, 'stop')}>
            Stop
          </Button>
        )}
      </span>
    </article>
  );
}

function AddAgent() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState<RoleKey>('build');
  const add = () => {
    if (!name.trim()) return;
    send({ type: 'crewAdd', name: name.trim(), role });
    setName('');
    setOpen(false);
  };
  if (!open)
    return (
      <Button variant="quiet" className="crew-add" onClick={() => setOpen(true)}>
        Add an agent
      </Button>
    );
  return (
    <section className="crew-form" aria-label="Add a named agent">
      <Input
        autoFocus
        value={name}
        placeholder="A name: Atlas, Nova, Juno…"
        aria-label="Its name"
        maxLength={24}
        onInput={(e) => setName(e.currentTarget.value)}
        onKeyDown={(e) => (e.key === 'Enter' ? add() : e.key === 'Escape' && setOpen(false))}
      />
      <Segmented
        label="Its role"
        value={role}
        options={ROLE_KEYS.filter((k) => k !== 'all').map((k) => ({
          value: k,
          label: ROLES[k].title,
          title: ROLES[k].hint,
        }))}
        onChange={(v) => setRole(v as RoleKey)}
      />
      <p>{ROLES[role].hint}.</p>
      <div>
        <Button variant="primary" disabled={!name.trim()} onClick={add}>
          Add {name.trim() || 'agent'}
        </Button>
        <Button variant="quiet" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function Agents() {
  const [crew, setCrew] = useState<Crew>({
    type: 'crew',
    members: [],
    folders: {},
    agents: {},
  });
  const [said, setSaid] = useState('');
  const [level, setLevel] = useState<ApprovalLevel>('ask');
  const composer = useComposer(level);
  const { state } = useHost((m) => {
    composer.on(m);
    if ((m.type === 'snapshot' || m.type === 'defaults') && m.start) setLevel(m.start);
    if (m.type !== 'crew') return;
    setCrew(m);
    if (m.said) setSaid(m.said);
  });
  const now = useNow(15_000);
  const [text, setText] = useState('');
  const [to, setTo] = useState<string>();
  const [comparing, setComparing] = useState<string>();
  const box = useRef<HTMLTextAreaElement>(null);
  const byId = useMemo(() => new Map(state.chats.map((c) => [c.id, c])), [state.chats]);
  const names = useMemo(() => new Map(crew.members.flatMap((m) => (m.chatId ? [[m.chatId, m.name] as const] : []))), [crew.members]);
  const views = crew.members.map((m: CrewMember) => crewView(m, m.chatId ? byId.get(m.chatId) : undefined, crew.folders[m.id] ?? '', crew.agents[m.id] ?? ''));
  const target = crew.members.find((m) => m.id === to) ?? crew.members[0];
  const steps = [...names]
    .flatMap(([id, who]) => {
      const c = byId.get(id);
      return c
        ? c.items
            .flatMap((i) =>
              i.kind === 'tool'
                ? [
                    {
                      who,
                      title: i.title,
                      at: c.lastActivity,
                      chatId: id,
                      item: i.id,
                    },
                  ]
                : [],
            )
            .slice(-4)
        : [];
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, 8);
  const go = () => {
    const words = text.trim();
    if (!words || !target) return;
    send({ type: 'crewCommand', text: words, to: target.id });
    setText('');
  };
  const screen = crew.screen;

  return (
    <LiveState.Provider value={state}>
      <main className="page">
        <PageHead tabs={<PageTabs at="agents" />} onBack={composer.open ? () => composer.setOpen(false) : undefined}>
          {!composer.open && (
            <Button variant="primary" size="lg" onClick={() => composer.setOpen(true)}>
              New task
            </Button>
          )}
        </PageHead>
        <div className="page-body">
          {composer.open ? (
            composer.page
          ) : (
            <div className="page-col page-col--wide">
              <Running state={state} names={names} now={now} onCompare={setComparing} onNew={() => composer.setOpen(true)} />
              <section className="page-group" aria-labelledby="g-crew">
                <header>
                  <h2 id="g-crew">Your agents</h2>
                  {screen?.holder && (
                    <span className="pr-quiet">
                      {screen.holder} is using the screen
                      {screen.waiting.length ? `, ${screen.waiting.join(' and ')} waiting` : ''}
                    </span>
                  )}
                </header>
                {views.map((v) => (
                  <CrewRow key={v.id} v={v} now={now} onTo={(id) => (setTo(id), box.current?.focus())} />
                ))}
                <AddAgent />
                {target && (
                  <div className="crew-ask">
                    <AskBox ref={box} rows={1} value={text} onInput={setText} onSubmit={go} label="Command" placeholder={`Give ${target.name} work, or start with another name`}>
                      <Popover label="Sends to" title={`Sends to ${target.name}`} buttonClass="fl-btn fl-btn--quiet" trigger={target.name}>
                        {(close) => crew.members.map((m) => <MenuItem key={m.id} label={m.name} desc={ROLES[m.role].title} checked={m.id === target.id} onSelect={() => (close(), setTo(m.id))} />)}
                      </Popover>
                    </AskBox>
                  </div>
                )}
                <p className="crew-said" aria-live="polite">
                  {said}
                </p>
              </section>
              {steps.length > 0 && (
                <section className="page-group" aria-labelledby="g-steps">
                  <header>
                    <h2 id="g-steps">Latest steps</h2>
                  </header>
                  {steps.map((s) => (
                    <Row
                      key={`${s.chatId}:${s.item}`}
                      className="pr"
                      title={s.title}
                      onPress={() =>
                        send({
                          type: 'openChat',
                          chatId: s.chatId,
                          item: s.item,
                        })
                      }
                    >
                      {s.who} <span className="pr-quiet">{s.title}</span>
                    </Row>
                  ))}
                </section>
              )}
            </div>
          )}
        </div>
        {comparing && <Compare chats={state.chats} id={comparing} now={now} onClose={() => setComparing(undefined)} />}
      </main>
    </LiveState.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<Agents />);
