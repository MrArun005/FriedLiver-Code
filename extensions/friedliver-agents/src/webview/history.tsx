// App Control History (host/historyPage.ts): what each action did, in which app, when, how risky it was and who
// allowed it, newest first, filtered by chat and app. Typed or filled text never reaches this page (the host's
// summaries say "12 characters"); a window's picture shows only while it is still in the temp store.
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { BY_WORDS, CANNOT_UNDO_WORDS, filterRows, type HistoryMessage, type HistoryRow, type HistoryView } from '../shared/actionHistory';
import { RISK_WORDS } from '../shared/appControlMode';
import { Popover, send } from './common';
import { BrandMark, Button, MenuItem, selectTrigger } from './ui';

const post = (m: HistoryMessage) => send(m as never);

const RISK_TAG: Record<HistoryRow['risk'], string> = { money: 'Money', caution: 'Caution', secrets: 'Secrets', send: 'Sends', browser: 'Browser', none: 'Ordinary' };

const when = (at: number) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

function Row({ r, undoable }: { r: HistoryRow; undoable: boolean }) {
  return (
    <div className="acct-key" data-entry={r.id} data-ok={r.ok ? '1' : '0'} {...(r.ok && !r.undone ? { 'data-active': '' } : {})} style={{ alignItems: 'flex-start' }}>
      <span className="grow" style={{ minWidth: 0 }}>
        <strong>{r.app || 'Your computer'}</strong>
        <span className="hint"> · {when(r.at)} · {r.chat}</span>
        <br />
        <span>{r.ok ? r.summary : `Not done: ${r.summary}`}</span>
        {!r.ok && r.error && (
          <>
            <br />
            <span className="hint">{r.error}</span>
          </>
        )}
        <br />
        <span className="acct-tag" title={r.risk !== 'none' ? RISK_WORDS[r.risk] : undefined} data-risk={r.risk}>
          {RISK_TAG[r.risk]}
        </span>
        <span className="acct-tag" data-by={r.by}>
          {BY_WORDS[r.by]}
        </span>
        {r.final && (
          <span className="acct-tag" data-final="">
            {CANNOT_UNDO_WORDS}
          </span>
        )}
        {r.undone && <span className="acct-tag">Undone</span>}
        {undoable && <span className="acct-tag">Can be undone</span>}
      </span>
      {r.picture === 'deleted' ? (
        <span className="hint" data-picture="deleted">
          picture deleted
        </span>
      ) : r.picture ? (
        <img src={r.picture.url} alt={`The window of ${r.app}`} style={{ maxWidth: '160px', maxHeight: '110px', borderRadius: '6px' }} />
      ) : null}
    </div>
  );
}

/** A filter, as our menu (like Agents & Accounts' pickers, not a native select). */
function Pick({ label, all, value, options, onPick }: { label: string; all: string; value: string; options: [string, string][]; onPick(v: string): void }) {
  const name = options.find(([v]) => v === value)?.[1] ?? all;
  return (
    <div className="acct-choice">
      <span className="hint">{label}</span>
      <Popover label={`Filter by ${label.toLowerCase()}`} title={`${label}: ${name}`} buttonClass="fl-select fl-select--sm" trigger={selectTrigger(name)}>
        {(close) =>
          [['', all] as [string, string], ...options].map(([v, n]) => (
            <MenuItem
              key={v}
              label={n}
              checked={v === value}
              value={v}
              onSelect={() => {
                close();
                onPick(v);
              }}
            />
          ))
        }
      </Popover>
    </div>
  );
}

export function HistoryPage({ view, chat, app, onChat, onApp }: { view: HistoryView | null; chat: string; app: string; onChat(v: string): void; onApp(v: string): void }) {
  if (!view) return <main className="acct-page" />;
  const chats = [...new Map(view.rows.map((r) => [r.chatId, r.chat])).entries()];
  const apps = [...new Set(view.rows.map((r) => r.app).filter(Boolean))].sort();
  const rows = filterRows(view.rows, chat, app);
  return (
    <main className="acct-page">
      <header className="acct-head">
        <h1>
          <BrandMark size={20} /> App control history
        </h1>
        <p className="hint">
          What agents did in your apps, when, and who let it go ahead. Text they typed or filled shows as its length only; password fields never show. A window’s
          picture shows only while FriedLiver still keeps it (10 minutes at most).
        </p>
      </header>
      <section className="acct-card" aria-label="History">
        <div className="acct-top">
          <Pick label="Chat" all="All chats" value={chat} options={chats} onPick={onChat} />
          <Pick label="App" all="All apps" value={app} options={apps.map((a) => [a, a] as [string, string])} onPick={onApp} />
          <span className="grow" />
          <Button size="sm" disabled={!view.undoable} onClick={() => post({ type: 'undo' })} title="Takes back the last action, after asking">
            Undo last action
          </Button>
          <Button size="sm" variant="quiet" onClick={() => post({ type: 'log' })}>
            Action log
          </Button>
          <Button size="sm" variant="quiet-danger" disabled={!view.rows.length} onClick={() => post({ type: 'clear' })}>
            Clear
          </Button>
        </div>
        {!rows.length && <p className="hint acct-note">{view.rows.length ? 'Nothing for this chat and app.' : 'Agents have not acted in your apps yet.'}</p>}
        {rows.map((r) => (
          <Row key={r.id} r={r} undoable={view.undoable === r.id} />
        ))}
      </section>
    </main>
  );
}

function Page() {
  const [view, setView] = useState<HistoryView | null>(null);
  const [chat, setChat] = useState('');
  const [app, setApp] = useState('');
  useEffect(() => {
    const listener = (e: MessageEvent) => {
      const m = e.data as { type?: string; view?: HistoryView };
      if (m?.type === 'history' && m.view) setView(m.view);
    };
    window.addEventListener('message', listener);
    post({ type: 'ready' });
    return () => window.removeEventListener('message', listener);
  }, []);
  return <HistoryPage view={view} chat={chat} app={app} onChat={setChat} onApp={setApp} />;
}

const root = document.getElementById('root');
if (root && document.body.dataset.surface === 'history') createRoot(root).render(<Page />);
