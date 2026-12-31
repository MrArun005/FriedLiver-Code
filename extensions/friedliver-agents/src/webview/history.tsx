// Settings, History (accounts.tsx): what agents did in your apps, newest first, by day; a row opens to the task, how
// risky it was, who allowed it and the window's picture. Typed or filled text never reaches this page (the host's
// summaries say "12 characters"); a picture shows only while it is still in the temp store.
import { useState } from 'react';
import { BY_WORDS, CANNOT_UNDO_WORDS, filterRows, type HistoryRow, type HistoryView } from '../shared/actionHistory';
import { RISK_WORDS } from '../shared/appControlMode';
import { Popover, send } from './common';
import { Pick } from './settings';
import { Button, Icon, MenuItem } from './ui';

const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

function day(at: number): string {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ago = Math.round((start(new Date()) - start(new Date(at))) / 86_400_000);
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : new Date(at).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

function Row({ r }: { r: HistoryRow }) {
  return (
    <details className="set-hist" data-entry={r.id} data-ok={r.ok ? '1' : '0'}>
      <summary>
        <span className="set-hist__time">{time(r.at)}</span>
        <span className="set-hist__what">
          {r.ok ? r.summary : `Not done: ${r.summary}`}
          {r.undone && ' (undone)'}
        </span>
        <span className="set-hist__app">{r.app || 'Your computer'}</span>
      </summary>
      <div className="set-hist__more">
        <p>{r.chat}</p>
        <p data-by={r.by}>{BY_WORDS[r.by]}</p>
        {r.risk !== 'none' && <p data-risk={r.risk}>{RISK_WORDS[r.risk]}</p>}
        {r.final && <p data-final="">{CANNOT_UNDO_WORDS}</p>}
        {!r.ok && r.error && <p>{r.error}</p>}
        {r.picture === 'deleted' ? <p data-picture="deleted">Its picture is deleted</p> : r.picture ? <img src={r.picture.url} alt={`The window of ${r.app}`} /> : null}
      </div>
    </details>
  );
}

export function HistorySection({ view }: { view?: HistoryView }) {
  const [chat, setChat] = useState('');
  const [app, setApp] = useState('');
  if (!view) return <h1>History</h1>;
  const chats = [...new Map(view.rows.map((r) => [r.chatId, r.chat])).entries()];
  const apps = [...new Set(view.rows.map((r) => r.app).filter(Boolean))].sort();
  const rows = filterRows(view.rows, chat, app);
  const days = [...new Set(rows.map((r) => day(r.at)))];
  return (
    <>
      <h1>History</h1>
      <p className="set-lead">Everything agents did in your apps.</p>
      <div className="set-filters">
        <Pick label="App" align="start" value={app} options={[{ value: '', label: 'Every app' }, ...apps.map((a) => ({ value: a, label: a }))]} onPick={setApp} />
        <Pick label="Task" align="start" value={chat} options={[{ value: '', label: 'Every task' }, ...chats.map(([value, label]) => ({ value, label }))]} onPick={setChat} />
        <span className="grow" />
        <span className="head-more">
        {view.undoable && (
          <Button variant="quiet" title="Takes back the last action, after asking" onClick={() => send({ type: 'undoAction' })}>
            Undo last
          </Button>
        )}
        <Popover label="History" title="More" align="end" buttonClass="fl-btn fl-btn--quiet fl-btn--icon" trigger={<Icon name="more" />}>
          {(close) => (
            <>
              <MenuItem
                label="Open the action log"
                onSelect={() => {
                  close();
                  send({ type: 'systemLog' });
                }}
              />
              <MenuItem
                label="Clear history"
                disabled={!view.rows.length}
                onSelect={() => {
                  close();
                  send({ type: 'clearHistory' });
                }}
              />
            </>
          )}
        </Popover>
        </span>
      </div>
      {!rows.length && <p className="set-note">{view.rows.length ? 'Nothing for this app and task.' : 'Nothing yet.'}</p>}
      {days.map((d) => (
        <section key={d} aria-label={d}>
          <h2>{d}</h2>
          {rows
            .filter((r) => day(r.at) === d)
            .map((r) => (
              <Row key={r.id} r={r} />
            ))}
        </section>
      ))}
    </>
  );
}
