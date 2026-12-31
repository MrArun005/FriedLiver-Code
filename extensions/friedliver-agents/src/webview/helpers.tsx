// Who works for whom: a chat's subagents and the chats it asked, handed to or pipes to, as small rows under it, on
// All tasks (in a row's details) and on Agents (in its tile). A subagent's row opens to its steps and its answer.
import { useState } from 'react';
import type { ClaudeSession } from '../shared/messages';
import type { ChatView } from '../shared/model';
import { foldSubs, shortDuration, subagentAnswer, type HelperRow, type Subagent, type ToolItem } from '../shared/view';
import { Dot, send } from './common';
import { OutsideSubagent } from './subagentDetail';
import { Button, Row } from './ui';

export const SUB_DOT = {
  working: 'working',
  done: 'done',
  failed: 'error',
  quiet: 'idle',
} as const;
const SUB_LABEL = {
  working: 'Working',
  done: 'Done',
  failed: 'Problem',
  quiet: 'Quiet',
} as const;

export const openRow = (r: HelperRow) =>
  send({
    type: 'openChat',
    chatId: r.chatId,
    ...(r.item ? { item: r.item } : {}),
  });

const subMeta = (s: Subagent, now: number) => {
  const ms = s.ms ?? (s.startedAt !== undefined ? Math.max(0, now - s.startedAt) : undefined);
  return [SUB_LABEL[s.state], ms !== undefined && shortDuration(ms), s.tools && `${s.tools} tool${s.tools === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
};

/** A chat's own subagent: the last of its steps, its answer, and the way to its place in the chat. */
function SubDetail({ chat, id }: { chat: ChatView; id: string }) {
  const tools = chat.items.filter((i): i is ToolItem => i.kind === 'tool');
  const steps = tools.filter((t) => t.parent === id);
  const call = tools.find((t) => t.id === id);
  const answer = call && subagentAnswer(call);
  return (
    <div className="sub-detail">
      {steps.length > 0 && (
        <ol aria-label="Steps">
          {steps.slice(-8).map((t) => (
            <li key={t.id} title={t.title}>
              {t.title}
            </li>
          ))}
        </ol>
      )}
      {answer && <p>{answer.length > 600 ? `${answer.slice(0, 599)}…` : answer}</p>}
      {!steps.length && !answer && <p>No steps reported yet.</p>}
      <Button variant="link" muted onClick={() => send({ type: 'openChat', chatId: chat.id, item: id })}>
        Show in its chat
      </Button>
    </div>
  );
}

/** Subagents of a chat, or of a Claude Code session from outside: running and failed ones show, the done ones fold into one row. */
export function Subagents({ chat, session, subs, now }: { chat?: ChatView; session?: ClaudeSession; subs: Subagent[]; now: number }) {
  const [all, setAll] = useState(false);
  const [at, setAt] = useState<string>();
  if (!subs.length) return null;
  const { live, done } = foldSubs(subs);
  return (
    <ul className="helpers" aria-label="Subagents">
      {(all ? [...live, ...done] : live).map((s) => (
        <li key={s.id}>
          <Row
            expanded={at === s.id}
            title={[s.title, s.note, s.about, s.last && `Last step: ${s.last}`].filter(Boolean).join('\n')}
            meta={subMeta(s, now)}
            onPress={() => setAt(at === s.id ? undefined : s.id)}
          >
            <Dot state={SUB_DOT[s.state]} /> {s.title}
          </Row>
          {at === s.id && (chat ? <SubDetail chat={chat} id={s.id} /> : session && <div className="sub-detail">{<OutsideSubagent session={session} id={s.id} state={s.state} now={now} />}</div>)}
        </li>
      ))}
      {done.length > 0 && (
        <li>
          <Row expanded={all} onPress={() => setAll(!all)}>
            {done.length} done subagent{done.length === 1 ? '' : 's'}
          </Row>
        </li>
      )}
    </ul>
  );
}

/** The chats linked to this one, each opening its chat. */
export function Linked({ rows }: { rows: HelperRow[] }) {
  if (!rows.length) return null;
  return (
    <ul className="helpers" aria-label="Linked chats">
      {rows.map((r) => (
        <li key={r.id}>
          <Row title={r.text} meta={r.meta} onPress={() => openRow(r)}>
            <Dot state={r.state} /> {r.text}
          </Row>
        </li>
      ))}
    </ul>
  );
}
