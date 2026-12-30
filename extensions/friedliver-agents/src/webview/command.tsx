// The Command Center (docs/WORKFORCE.md): the named agents at a glance. A greeting and one sentence of state, a plain
// command box ("Pilot, build the login page" — not the chat composer), a card per named agent with what it does now and
// its own Pause and Stop, what waits for your answer (the same approval cards as the chat and the Inbox), and the
// latest steps across all of them. Who uses the screen, and who waits for it, is on top: one screen, several agents.
import { createRoot } from 'react-dom/client';
import { useMemo, useState } from 'react';
import type { HostMessage } from '../shared/messages';
import type { ChatView } from '../shared/model';
import { inbox } from '../shared/inbox';
import { ago } from '../shared/view';
import { crewView, greeting, ROLE_KEYS, ROLES, type CrewMember, type CrewState, type CrewView, type RoleKey } from '../shared/workforce';
import { send, useHost, useNow } from './common';
import { ApprovalCard } from './approval';
import { AskBox, Block, BlockItem, BlockNote, BlockSurface, Button, Card, Eyebrow, FilterPill, Input, Mega, NameMark, Pill, Segmented, type Tone } from './ui';

type Crew = Extract<HostMessage, { type: 'crew' }>;

const STATE: Record<CrewState, { words: string; tone: Tone }> = {
  idle: { words: 'Free', tone: 'muted' },
  working: { words: 'Working', tone: 'working' },
  'waiting-screen': { words: 'Waiting for the screen', tone: 'waiting' },
  'needs-you': { words: 'Needs you', tone: 'review' },
  paused: { words: 'Paused', tone: 'warn' },
  error: { words: 'Problem', tone: 'error' },
};

const two = (n: number) => String(n).padStart(2, '0');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One sentence of how the agents are doing. */
function summary(views: CrewView[], asks: number): string {
  const working = views.filter((v) => v.state === 'working' || v.state === 'waiting-screen').length;
  const parts = [working ? `${plural(working, 'agent')} working` : 'No agent is working', asks ? `${plural(asks, 'request')} for you` : ''];
  return `${parts.filter(Boolean).join(', ')}.`;
}

function CrewCard({ v, hue, now }: { v: CrewView; hue: number; now: number }) {
  const s = STATE[v.state];
  const busy = v.state === 'working' || v.state === 'waiting-screen' || v.state === 'needs-you';
  return (
    <Card variant="raised" as="article" label={`${v.name}: ${s.words}`} className="cc-card" data-state={v.state}>
      <div className="cc-card__head">
        <NameMark name={v.name} hue={hue} size="lg" working={v.state === 'working'} />
        <span className="cc-two">
          <b>{v.name}</b>
          <span>
            {ROLES[v.role].title} · {v.agent}
          </span>
        </span>
        <Pill tone={s.tone} dot={busy}>
          {s.words}
        </Pill>
      </div>
      <div className="cc-card__body">
        <p className="cc-task">{v.task ?? 'No task yet. Say “Hey ' + v.name + ', …” or type below.'}</p>
        {v.activity && <p className="cc-activity">{v.activity}</p>}
        <p className="cc-meta">
          {v.folder}
          {v.lastActivity ? ` · ${ago(v.lastActivity, now)}` : ''}
          {v.waiting ? ` · ${plural(v.waiting, 'request')} waiting` : ''}
        </p>
      </div>
      <div className="cc-card__foot">
        <Button size="sm" variant="quiet" icon="open" disabled={!v.chatId} onClick={() => send({ type: 'crewAct', id: v.id, act: 'open' })}>
          Open
        </Button>
        <span className="cc-grow" />
        {v.state === 'paused' ? (
          <Button size="sm" variant="secondary" icon="play" onClick={() => send({ type: 'crewAct', id: v.id, act: 'resume' })}>
            Resume
          </Button>
        ) : (
          <Button size="sm" variant="secondary" icon="hand" aria-label={`Pause ${v.name}`} onClick={() => send({ type: 'crewAct', id: v.id, act: 'pause' })}>
            Pause
          </Button>
        )}
        <Button size="sm" variant="danger" icon="stop" disabled={!busy} aria-label={`Stop ${v.name}`} onClick={() => send({ type: 'crewAct', id: v.id, act: 'stop' })}>
          Stop
        </Button>
      </div>
    </Card>
  );
}

function AddAgent() {
  const [name, setName] = useState('');
  const [role, setRole] = useState<RoleKey>('build');
  const add = () => {
    if (!name.trim()) return;
    send({ type: 'crewAdd', name: name.trim(), role });
    setName('');
  };
  return (
    <Card variant="flat" as="article" label="Add a named agent" className="cc-card cc-add">
      <Eyebrow>New agent</Eyebrow>
      <Input value={name} placeholder="A name: Atlas, Nova, Juno…" aria-label="Its name" maxLength={24} onInput={(e) => setName(e.currentTarget.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
      <Segmented label="Its role" value={role} options={ROLE_KEYS.filter((k) => k !== 'all').map((k) => ({ value: k, label: ROLES[k].title, title: ROLES[k].hint }))} onChange={(v) => setRole(v as RoleKey)} />
      <p className="cc-meta">{ROLES[role].hint}.</p>
      <Button variant="primary" icon="plus" disabled={!name.trim()} onClick={add}>
        Add {name.trim() || 'agent'}
      </Button>
    </Card>
  );
}

function CommandCenter() {
  const [crew, setCrew] = useState<Crew>({ type: 'crew', members: [], folders: {}, agents: {} });
  const [said, setSaid] = useState('');
  const { state } = useHost((m) => {
    if (m.type !== 'crew') return;
    setCrew(m);
    if (m.said) setSaid(m.said);
  });
  const now = useNow(15_000);
  const [text, setText] = useState('');
  const [to, setTo] = useState<string | undefined>();
  const byId = useMemo(() => new Map(state.chats.map((c) => [c.id, c])), [state.chats]);
  const views = crew.members.map((m: CrewMember) => crewView(m, m.chatId ? byId.get(m.chatId) : undefined, crew.folders[m.id] ?? '', crew.agents[m.id] ?? ''));
  const chats = crew.members.flatMap((m) => (m.chatId && byId.get(m.chatId) ? [byId.get(m.chatId)!] : []));
  const asks = inbox({ chats }).entries;
  const cards = asks.flatMap((e) => (e.item.kind === 'question' ? [] : [{ e, item: e.item }]));
  const questions = asks.filter((e) => e.item.kind === 'question');
  const target = crew.members.find((m) => m.id === to) ?? crew.members[0];
  const steps = chats
    .flatMap((c: ChatView) => {
      const who = crew.members.find((m) => m.chatId === c.id)?.name ?? c.label;
      return c.items.flatMap((i) => (i.kind === 'tool' ? [{ who, title: i.title, at: c.lastActivity, key: `${c.id}:${i.id}` }] : [])).slice(-4);
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, 8);
  const go = () => {
    const words = text.trim();
    if (!words) return;
    send({ type: 'crewCommand', text: words, ...(target ? { to: target.id } : {}) });
    setText('');
  };
  const screen = crew.screen;

  return (
    <main className="command">
      <header className="cc-hero">
        <div className="cc-hello">
          <Eyebrow>Command Center</Eyebrow>
          <Mega>{greeting(new Date(now).getHours()).toLowerCase()}</Mega>
          <p>{summary(views, asks.length)}</p>
        </div>
        <span className="cc-grow" />
        <Pill tone={screen?.holder ? 'working' : 'muted'} icon="pointer" size="md" dot={!!screen?.holder} sub={screen?.waiting.length ? `${screen.waiting.join(', ')} waiting` : undefined}>
          {screen?.holder ? `${screen.holder} is using the screen` : 'The screen is free'}
        </Pill>
      </header>

      <section className="cc-ask" aria-label="Give an agent work">
        <AskBox hero value={text} onInput={setText} onSubmit={go} label="Command" placeholder={target ? `${target.name}, build the login page…  Start with a name, or it goes to ${target.name}.` : 'Add a named agent below to start.'}>
          <Button variant="primary" kbd="⏎" disabled={!text.trim() || !target} onClick={go}>
            Send
          </Button>
        </AskBox>
        <div className="cc-to" role="group" aria-label="Sends to">
          <span className="cc-meta">To</span>
          {crew.members.map((m) => (
            <FilterPill key={m.id} pressed={m.id === target?.id} onPress={() => setTo(m.id)}>
              {m.name}
            </FilterPill>
          ))}
        </div>
        <p className="cc-said" aria-live="polite">
          {said}
        </p>
      </section>

      <div className="cc-grid">
        {views.map((v, i) => (
          <CrewCard key={v.id} v={v} hue={i} now={now} />
        ))}
        <AddAgent />
      </div>

      <div className="cc-blocks">
        <Block tone="needs" label={`Pending approval (${asks.length})`} eyebrow="Needs you" meta={`${two(asks.length)} waiting`} title={`pending approval (${asks.length})`}>
          {asks.length ? (
            <>
              {cards.length > 0 && (
                <BlockSurface label="Requests">
                  {cards.map(({ e, item }) => (
                    <ApprovalCard key={e.id} item={item} chat={byId.get(e.chatId)!} state={state} />
                  ))}
                </BlockSurface>
              )}
              {questions.map((e) => (
                <BlockItem key={e.id} label={`Answer: ${e.title}`} onPress={() => send({ type: 'openChat', chatId: e.chatId })}>
                  <b className="cc-who">{crew.members.find((m) => m.chatId === e.chatId)?.name}</b>
                  <span className="cc-step">asks: {e.title}</span>
                </BlockItem>
              ))}
            </>
          ) : (
            <BlockNote>Nothing waits for you. When a named agent asks, its card shows here.</BlockNote>
          )}
        </Block>
        <Block tone="calm" label="Activity" eyebrow="Activity" meta={`${two(steps.length)} steps`} title="latest steps">
          {steps.length ? (
            steps.map((s) => (
              <BlockItem key={s.key} slim>
                <b className="cc-who">{s.who}</b>
                <span className="cc-step">{s.title}</span>
                <span className="cc-grow" />
                <span className="cc-meta">{ago(s.at, now)}</span>
              </BlockItem>
            ))
          ) : (
            <BlockNote>The agents' steps show here as they work.</BlockNote>
          )}
        </Block>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<CommandCenter />);
