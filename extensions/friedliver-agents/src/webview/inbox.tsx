// Needs you: every request any agent waits on, one at a time. The list on the left (the riskiest first, then the
// oldest), one decision on the right: the question in plain words, what it is about, the exact command or change in the
// request's own card (approval.tsx: the same answers, risks and hold to allow as in the chat), and "or tell it what to
// do instead". The logic is shared/inbox.ts; every key it answers to is in the tooltips.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { InboxSelection, KEY_GRACE_MS, answered, batchable, browserOrigin, confirmKey, entryActions, inbox, inboxKey, type InboxEntry } from '../shared/inbox';
import type { WebviewMessage } from '../shared/messages';
import { agentFace, age, basename, cardChatTitle, formatDuration, type AppState, type ChatView } from '../shared/model';
import { approvalOf, type Approvable } from '../shared/approval';
import { oneClickQuestion, recommended } from '../shared/questions';
import { Markdown, isTyping, ownKey, send } from './common';
import { ApprovalCard, cardKeys } from './approval';
import { chatTip } from '../shared/names';
import { PageHead } from './page';
import { AskBox, Button, ChoiceRow, Row as PlainRow } from './ui';

/** How long an answered row takes to fold away. */
const LEAVE_MS = 200;

const openAt = (e: { chatId: string; id: string }) => send({ type: 'openChat', chatId: e.chatId, item: e.id });

/** The request as one plain question: "Delete the old build folder?", "Run this command?", "Edit cart.ts?". */
export function ask(item: InboxEntry['item'], chat: ChatView, state: AppState, title: string): string {
  if (item.kind === 'question') return title.replace(/^Answer: /, '');
  if (item.kind === 'bridge' && item.money && item.moneyLine) return `${item.moneyLine.replace(/[.?]$/, '')}?`;
  const a = approvalOf(item, chat, state);
  if (!a.verb) return `${a.target.replace(/[.?]$/, '')}?`;
  if (a.verb === 'Run' && a.mono) return 'Run this command?';
  return `${a.verb} ${a.mono && !/^https?:|^[\w-]+(\.[\w-]+)+(\/|$)/.test(a.target) ? basename(a.target) : a.target}?`;
}

/** What a routine request runs, whole: its card is one sentence. */
const line = (item: Approvable) => (item.kind === 'command' ? item.commandLine : item.kind === 'permission' ? item.detail?.command?.line : undefined);

export function Inbox({ state, now, onClose }: { state: AppState; now: number; onClose(): void }) {
  const box = useMemo(() => inbox(state), [state]);
  const history = useMemo(() => answered(state), [state]);
  const chats = useMemo(() => new Map(state.chats.map((c) => [c.id, c])), [state]);
  const selection = useRef(new InboxSelection()).current;
  const [, redraw] = useState(0);
  const [confirm, setConfirm] = useState<{ ids: string[]; at: number } | null>(null);
  const reply = useRef<HTMLTextAreaElement>(null);
  const selected = selection.selected(box.entries, Date.now());
  const same = selected ? batchable(box.entries, selected) : [];
  const confirming = confirm && selected && confirm.ids.includes(selected.id) ? same.filter((e) => confirm.ids.includes(e.id)) : [];

  // Answered rows fold away instead of vanishing; the selection has already moved on.
  const [leaving, setLeaving] = useState<InboxEntry[]>([]);
  const before = useRef<InboxEntry[]>(box.entries);
  useLayoutEffect(() => {
    const gone = before.current.filter((e) => !box.entries.some((x) => x.id === e.id));
    before.current = box.entries;
    if (!gone.length) return;
    setLeaving((l) => [...l, ...gone]);
    const timer = setTimeout(() => setLeaving((l) => l.filter((x) => !gone.includes(x))), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [box.entries]);

  // The confirmation is for the requests it listed: once fewer than two of them wait, it closes.
  useEffect(() => {
    if (confirm && confirming.length < 2) setConfirm(null);
  });

  // The selected row stays in sight.
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) list.current?.querySelector(`[data-id="${CSS.escape(selected.id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected?.id]);

  const choose = (id: string) => {
    selection.choose(id, box.entries, Date.now());
    setConfirm(null);
    redraw((n) => n + 1);
  };
  const sendAll = (messages: WebviewMessage[]) => messages.forEach(send);

  // A layout effect: the keys work from the first frame the Inbox is on screen.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ownKey: Enter on a focused Deny denies; it used to start the hold that allows.
      if (e.defaultPrevented || isTyping(e.target) || ownKey(e) || (e.target as HTMLElement | null)?.closest?.('.fl-menu')) return;
      const at = Date.now();
      if (confirming.length >= 2) {
        const answer = confirmKey(e, at - confirm!.at >= KEY_GRACE_MS && selection.armed(box.entries, at));
        if (!answer) return;
        e.preventDefault();
        if (answer === 'cancel') setConfirm(null);
        else if (answer !== 'wait') {
          sendAll(confirming.flatMap((x) => entryActions(x)[answer] ?? []));
          setConfirm(null);
        }
        return;
      }
      const command = inboxKey(e, selected, selection.armed(box.entries, at), box.entries);
      if (!command) return;
      e.preventDefault();
      if (command.do === 'move') {
        selection.move(command.by, box.entries, at);
        setConfirm(null);
        redraw((n) => n + 1);
      } else if (command.do === 'close') onClose();
      else if (command.do === 'open' && selected) openAt(selected);
      else if (command.do === 'batch' && selected) setConfirm({ ids: same.map((x) => x.id), at });
      else if (command.do === 'send') sendAll(command.messages);
      else if (command.do === 'allow' && selected && !e.repeat) cardKeys.get(selected.id)?.press();
      else if (command.do === 'scope' && selected) cardKeys.get(selected.id)?.cycle();
      else if (command.do === 'reply') reply.current?.focus();
    };
    // Enter let go: a hold not yet done drains back.
    const onUp = (e: KeyboardEvent) => e.key === 'Enter' && selected && cardKeys.get(selected.id)?.release();
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
    };
  });

  if (!box.entries.length && !leaving.length)
    return (
      <main className="page">
        <PageHead title="Needs you" onBack={onClose} />
        <Empty history={history} chats={chats} now={now} />
      </main>
    );

  // The lanes, with the rows still folding away kept where they were.
  const lanes = (['careful', 'review', 'routine'] as const)
    .map((tone) => ({
      tone,
      rows: [...box.entries, ...leaving].filter((r) => r.risk === tone).sort((a, b) => (a.at ?? 0) - (b.at ?? 0)),
    }))
    .filter((l) => l.rows.length);
  return (
    <main className="page">
      <PageHead title="Needs you" note={`${box.entries.length} waiting`} onBack={onClose} />
      <div className="inbox">
        <div
          className="inbox-list"
          ref={list}
          role="listbox"
          aria-label="Waiting for you"
          title="J and K move, O opens the chat"
          aria-activedescendant={selected ? `inbox-${selected.id}` : undefined}
          tabIndex={0}
        >
          {lanes.map((lane) => (
            <div key={lane.tone} role="group" aria-label={LANE[lane.tone]}>
              {lane.rows.map((e) => {
                const chat = chats.get(e.chatId);
                return chat ? (
                  <Row key={e.id} entry={e} chat={chat} text={ask(e.item, chat, state, e.title)} now={now} on={e.id === selected?.id} leaving={leaving.includes(e)} onPick={() => choose(e.id)} />
                ) : null;
              })}
            </div>
          ))}
        </div>
        {selected && chats.get(selected.chatId) && (
          <Detail
            key={selected.id}
            entry={selected}
            chat={chats.get(selected.chatId)!}
            state={state}
            now={now}
            same={same}
            confirming={confirming}
            reply={reply}
            onBatch={() => setConfirm({ ids: same.map((x) => x.id), at: Date.now() })}
            onCancel={() => setConfirm(null)}
            onAnswerAll={(answer) => {
              sendAll(confirming.flatMap((x) => entryActions(x)[answer] ?? []));
              setConfirm(null);
            }}
          />
        )}
      </div>
    </main>
  );
}

const LANE: Record<InboxEntry['risk'], string> = {
  careful: 'Careful',
  review: 'Review',
  routine: 'Routine',
};

function Row({ entry: e, chat, text, now, on, leaving, onPick }: { entry: InboxEntry; chat: ChatView; text: string; now: number; on: boolean; leaving: boolean; onPick(): void }) {
  return (
    <div
      id={`inbox-${e.id}`}
      data-id={e.id}
      role="option"
      aria-selected={on}
      className="inbox-row"
      data-leaving={leaving ? '' : undefined}
      title={`${e.title}\n${chatTip(chat)}`}
      onMouseDown={(ev) => (ev.preventDefault(), !leaving && onPick())}
    >
      <span className="inbox-title">{text}</span>
      {e.at !== undefined && <time className="inbox-age">{age(e.at, now)}</time>}
      <span className="inbox-chat">{cardChatTitle(e.item, chat)}</span>
    </div>
  );
}

function timeLeft(e: InboxEntry, now: number): string | undefined {
  if (e.timeoutAt === undefined) return undefined;
  const left = e.timeoutAt - now;
  return left > 60_000 ? `times out in ${Math.ceil(left / 60_000)}m` : left > 0 ? 'times out in under a minute' : 'timing out';
}

interface DetailProps {
  entry: InboxEntry;
  chat: ChatView;
  state: AppState;
  now: number;
  same: InboxEntry[];
  confirming: InboxEntry[];
  reply: { current: HTMLTextAreaElement | null };
  onBatch(): void;
  onCancel(): void;
  onAnswerAll(answer: 'allow' | 'deny'): void;
}

function Detail({ entry: e, chat, state, now, same, confirming, reply, onBatch, onCancel, onAnswerAll }: DetailProps) {
  const i = e.item;
  const left = timeLeft(e, now);
  const a = i.kind === 'question' ? undefined : approvalOf(i, chat, state);
  const routine = i.kind !== 'question' && a?.risk.tone === 'routine' ? line(i) : undefined;
  return (
    <section className="inbox-detail" aria-label={e.title} aria-live="polite">
      <div className="inbox-main">
        <h2>{ask(i, chat, state, e.title)}</h2>
        <p className="inbox-about">
          <span title={chatTip(chat)}>{agentFace(chat.agent).name}</span> asks in{' '}
          <Button variant="link" muted title="See it in its chat (O)" onClick={() => openAt(e)}>
            {cardChatTitle(i, chat)}
          </Button>
          {a?.where && `, ${a.where}`}
          {e.at !== undefined && `, waiting ${age(e.at, now)}`}
          {left && (
            <span className="inbox-timeout" title={`Refused on its own after ${formatDuration(e.timeoutAt! - (e.at ?? 0))} without an answer`}>
              , {left}
            </span>
          )}
          .
        </p>
        {a && (
          <p className="inbox-risk" data-tone={a.risk.tone}>
            {a.risk.label}.
          </p>
        )}
        {routine && <pre className="code inbox-code">{routine}</pre>}
        {i.kind === 'question' ? <QuestionWhat entry={e} /> : <ApprovalCard item={i} chat={chat} state={state} on />}
        {confirming.length >= 2 ? (
          <Confirm entries={confirming} state={state} now={now} onAnswer={onAnswerAll} onCancel={onCancel} />
        ) : (
          same.length >= 2 && (
            <Button variant="quiet" className="inbox-all" title="Shift+Enter" onClick={onBatch}>
              Allow all {same.length} like this, in {new Set(same.map((x) => x.chatId)).size} chats
            </Button>
          )
        )}
        {i.kind !== 'question' && <Reply entry={e} chat={chat} box={reply} />}
      </div>
    </section>
  );
}

/** "Or tell Claude what to do instead": denies the request and sends the message to its chat. */
function Reply({ entry, chat, box }: { entry: InboxEntry; chat: ChatView; box: { current: HTMLTextAreaElement | null } }) {
  const [text, setText] = useState('');
  const deny = entryActions(entry).deny;
  const words = `Or tell ${agentFace(chat.agent).name} what to do instead`;
  const go = () => {
    const t = text.trim();
    if (!t) return;
    if (deny) send(deny);
    send({ type: 'send', chatId: chat.id, text: t, images: [] });
    setText('');
  };
  return (
    <div
      className="inbox-reply"
      title="R"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        (e.target as HTMLElement).blur();
      }}
    >
      <AskBox ref={box} rows={1} value={text} maxLength={10_000} onInput={setText} onSubmit={go} label={words} placeholder={words} send="Deny and send this" />
    </div>
  );
}

function QuestionWhat({ entry: e }: { entry: InboxEntry }) {
  const i = e.item;
  if (i.kind !== 'question') return null;
  const actions = entryActions(e);
  const field = oneClickQuestion(i.fields);
  const options = (field?.options ?? []).map((o) => ({ o, ...recommended(o.title) })).sort((a, b) => Number(b.recommended) - Number(a.recommended));
  return (
    <div className="inbox-question">
      {i.message.length > 80 && <Markdown text={i.message} />}
      {field ? (
        <div className="q-options" role="listbox" aria-label={field.title}>
          {options.map(({ o, label, recommended: rec }, n) => (
            <ChoiceRow
              key={o.value}
              className="q-opt"
              selected={false}
              title={n < 9 ? String(n + 1) : undefined}
              onPick={() => send(actions.choices[n].message)}
              label={rec ? `${label} (recommended)` : label}
              desc={o.description}
            />
          ))}
        </div>
      ) : (
        <p className="hint">
          {i.fields.length} question{i.fields.length === 1 ? '' : 's'} to answer in the chat: {i.fields.map((f) => f.title).join(', ')}.
        </p>
      )}
      <div className="inbox-do">
        <Button variant={field ? 'secondary' : 'primary'} size="lg" title="Enter" onClick={() => openAt(e)}>
          Answer in the chat
        </Button>
        <Button variant="quiet" size="lg" title="Esc" onClick={() => actions.deny && send(actions.deny)}>
          Skip
        </Button>
      </div>
    </div>
  );
}

/** "Allow all N": the requests it answers, by chat, before anything happens. Once each, never remembered. */
function Confirm({ entries, state, now, onAnswer, onCancel }: { entries: InboxEntry[]; state: AppState; now: number; onAnswer(a: 'allow' | 'deny'): void; onCancel(): void }) {
  return (
    <div className="inbox-confirm" role="group" aria-label={`Answer ${entries.length} identical requests`}>
      <h3>Allow these {entries.length} identical routine requests, once each?</h3>
      <ul>
        {entries.map((e) => {
          const chat = state.chats.find((c) => c.id === e.chatId);
          const where =
            e.item.kind === 'command' ? e.item.cwd : e.item.kind === 'permission' ? (e.item.detail?.command?.cwd ?? chat?.cwd) : e.item.kind === 'bridge' ? browserOrigin(e.item) : undefined;
          return (
            <li key={e.id} title={chat ? chatTip(chat) : undefined}>
              {chat ? `${agentFace(chat.agent).name}, ${cardChatTitle(e.item, chat)}` : e.chatId}
              {where && <span className="mono">{where}</span>}
              {e.at !== undefined && <time>{age(e.at, now)}</time>}
            </li>
          );
        })}
      </ul>
      <div className="inbox-do">
        <Button variant="primary" title="Enter" onClick={() => onAnswer('allow')}>
          Allow all {entries.length} once
        </Button>
        <Button title="D" onClick={() => onAnswer('deny')}>
          Deny all {entries.length}
        </Button>
        <Button variant="quiet" title="Esc" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function Empty({ history, chats, now }: { history: ReturnType<typeof answered>; chats: Map<string, ChatView>; now: number }) {
  return (
    <div className="page-body">
      <div className="page-col">
        <div className="page-empty">
          <h2>Nothing waits for you</h2>
          <p>Commands, edits, questions and requests between agents land here, from every chat.</p>
        </div>
        {history.length > 0 && (
          <section className="page-group" aria-label="Answered lately">
            <header>
              <h2>Answered lately</h2>
            </header>
            {history.map((h) => (
              <PlainRow key={h.id} className="pr" title="Show it in its chat" meta={[h.outcome, h.at !== undefined && age(h.at, now)].filter(Boolean).join(' · ')} onPress={() => openAt(h)}>
                <span className="pr-title">{h.title}</span> <span className="pr-quiet">{chats.get(h.chatId)?.title}</span>
              </PlainRow>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
