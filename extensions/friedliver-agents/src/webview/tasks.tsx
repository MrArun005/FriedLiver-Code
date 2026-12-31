// All tasks: every chat as one plain row under where it stands (Needs you, Working, Problem, Done), with what it is
// doing or did. The rest of a task is in its "…" menu and in the details that open under its row. The same window holds
// New task, Needs you (inbox.tsx) and Images (gallery.tsx).
import { createRoot } from 'react-dom/client';
import { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { agentFace, age, fileConflicts, type AppState, type ChatStatus, type ChatView } from '../shared/model';
import {
  agentName,
  ago,
  cardModel,
  claudeColumn,
  claudeSubagents,
  conflictText,
  counts,
  defaultDir,
  filterChats,
  filterClaudeSessions,
  foldSubs,
  openChats,
  sortChats,
  subagents,
  turnsOf,
  turnsText,
  withoutLinkedChats,
  type CardLine,
  type CardModel,
  type Sort,
  type SortKey,
  linkedRows,
} from '../shared/view';
import type { ClaudeSession } from '../shared/messages';
import { formatTokens, reportedMode, totalSaved, usageTotalLines, usageTotals, type ApprovalLevel } from '../shared/session';
import { approvalOf, type Approvable } from '../shared/approval';
import type { ImageStoreInfo, OutsideImages } from '../shared/gallery';
import { inbox } from '../shared/inbox';
import { chatTip } from '../shared/names';
import { DOT_LABEL, Dot, LiveState, Popover, isTyping, scrollBehavior, send, useHost, useNow, usePersisted, useSettledOrder } from './common';
import { ApprovalCard } from './approval';
import { Compare, ofGroup } from './compare';
import { AskMenu, HandoffMenu, HandoffTargets, PipeMenu, PipeTargets } from './connect';
import { decisionId } from './controls';
import { Gallery } from './gallery';
import { Linked, Subagents } from './helpers';
import { Inbox } from './inbox';
import { useComposer } from './newTask';
import { HeadSearch, PageHead, PageTabs, focusSearch } from './page';
import { Button, Icon, IconButton, MenuItem, MenuSep, MenuTitle } from './ui';

type View = 'list' | 'images' | 'inbox';

/** Needs you, Working and Done always say something; Problem and Not started only when a task is in them. */
const GROUPS: { id: ChatStatus; title: string }[] = [
  { id: 'needs-you', title: 'Needs you' },
  { id: 'working', title: 'Working' },
  { id: 'error', title: 'Problem' },
  { id: 'idle', title: 'Not started' },
  { id: 'done', title: 'Done' },
];

const SORTS: { key: SortKey; title: string }[] = [
  { key: 'activity', title: 'Latest activity' },
  { key: 'age', title: 'When it started' },
  { key: 'task', title: 'Name' },
  { key: 'agent', title: 'Agent' },
  { key: 'files', title: 'Files changed' },
];

const open = (chatId: string) => send({ type: 'openChat', chatId });
const openClaude = (sessionId: string) => send({ type: 'openClaudeSession', sessionId });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const MORE = 'fl-btn fl-btn--quiet fl-btn--icon';

function Tasks() {
  const [startLevel, setStartLevel] = useState<ApprovalLevel>('ask');
  const [claude, setClaude] = useState<ClaudeSession[]>([]);
  const [outsideImages, setOutsideImages] = useState<OutsideImages[]>([]);
  const [imageStore, setImageStore] = useState<ImageStoreInfo>();
  const composer = useComposer(startLevel);
  const { state } = useHost((m) => {
    composer.on(m);
    if (m.type === 'claudeImages') setOutsideImages(m.sessions);
    if (m.type === 'imageStore') setImageStore(m.store);
    if ((m.type === 'snapshot' || m.type === 'defaults') && m.start) setStartLevel(m.start);
    if (m.type === 'claudeSessions') setClaude(m.sessions);
    if (m.type === 'showInbox') setView('inbox');
    if (m.type === 'showImages') setView('images');
  });
  const now = useNow(15_000);
  // A board or a map kept from before is the list now.
  const [saved, setSaved] = usePersisted<string>('view', 'list');
  const view: View = saved === 'images' || saved === 'inbox' ? saved : 'list';
  const setView = (next: View) => {
    composer.setOpen(false);
    setSaved(next);
  };
  const [savedSort, setSort] = usePersisted<Sort>('sort', {
    key: 'activity',
    dir: 'asc',
  });
  const sort: Sort = savedSort.key === 'status' ? { key: 'activity', dir: 'asc' } : savedSort;
  const [query, setQuery] = useState('');
  const [archive, setArchive] = useState(false);
  const [comparing, setComparing] = useState<string>();

  // A chat that only resumed an outside session shows as that session, not as an idle task of its own.
  const own = useMemo(() => withoutLinkedChats(state.chats, claude), [state, claude]);
  const shown = useMemo(() => filterChats(openChats(own), query), [own, query]);
  const outside = useMemo(
    () =>
      filterClaudeSessions(
        claude.filter((s) => !s.archived),
        query,
      ),
    [claude, query],
  );
  const oldOutside = useMemo(() => claude.filter((s) => s.archived), [claude]);
  const waiting = useMemo(() => inbox(state).entries.length, [state]);
  const archived = counts({ ...state, chats: own }).archived + oldOutside.length;
  const tokens = totalSaved(own);
  const used = useMemo(() => usageTotals(own, now), [own, now]);
  const empty = !query && !shown.length && !outside.length;
  // Nothing here yet: the page is the box a task starts from.
  const composing = view === 'list' && (composer.open || empty);
  // Esc leaves Needs you for the page you came from.
  const cameFrom = useRef<View>('list');
  if (view !== 'inbox') cameFrom.current = view;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // Needs you has its own keys (inbox.tsx): its digits pick answers, not pages.
      if (view === 'inbox' || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.fl-menu, [role="dialog"]')) return;
      if (e.key === 'Escape' && composer.open) return composer.setOpen(false);
      if (isTyping(t)) return;
      const onRow = !t || t === document.body || t.hasAttribute('data-nav');
      if (e.key === '/') {
        e.preventDefault();
        focusSearch();
      } else if (e.key === '1') setView('list');
      else if (e.key === '2') setView('inbox');
      else if (e.key === '3') setView('images');
      else if (view === 'images' || composing) return;
      else if (e.key === 'j' || (onRow && e.key === 'ArrowDown')) {
        e.preventDefault();
        move(1);
      } else if (e.key === 'k' || (onRow && e.key === 'ArrowUp')) {
        e.preventDefault();
        move(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const move = (delta: number) => {
    const all = [...document.querySelectorAll<HTMLElement>('[data-nav]')];
    const at = all.findIndex((el) => el.contains(document.activeElement));
    const el = all[at < 0 ? 0 : Math.max(0, Math.min(all.length - 1, at + delta))];
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
  };

  const tabs = (at: 'tasks' | 'images') => (
    <PageTabs
      at={at}
      onPage={(id) => {
        // Agents is a window of its own; this one is back on its list when you return to it.
        setView(id === 'images' ? 'images' : 'list');
        return id !== 'agents';
      }}
    />
  );
  if (view === 'images') return <Gallery state={state} outside={outsideImages} now={now} store={imageStore} tabs={tabs('images')} />;
  if (view === 'inbox') return <Inbox state={state} now={now} onClose={() => setView(cameFrom.current)} />;
  return (
    <LiveState.Provider value={state}>
      <main className="page">
        <PageHead tabs={tabs('tasks')} onBack={composer.open && !empty ? () => composer.setOpen(false) : undefined}>
          {!composing && <HeadSearch value={query} onInput={setQuery} label="Search tasks" />}
          <Popover label="All tasks: more" title="More" align="end" buttonClass={MORE} trigger={<Icon name="more" />}>
            {(close) => (
              <>
                <MenuItem label="Needs you" end={waiting || undefined} kbd="2" onSelect={() => (close(false), setView('inbox'))} />
                {archived > 0 && (
                  <MenuItem
                    label="Archived"
                    end={archived}
                    onSelect={() => {
                      close(false);
                      setArchive(true);
                      requestAnimationFrame(() =>
                        document.getElementById('archived')?.scrollIntoView({
                          block: 'start',
                          behavior: scrollBehavior(),
                        }),
                      );
                    }}
                  />
                )}
                <MenuSep />
                <MenuTitle>Order</MenuTitle>
                {SORTS.map((s) => (
                  <MenuItem
                    key={s.key}
                    label={s.title}
                    checked={sort.key === s.key}
                    title={sort.key === s.key ? 'Turn the order around' : undefined}
                    onSelect={() => (
                      close(),
                      setSort(
                        sort.key === s.key
                          ? {
                              key: s.key,
                              dir: sort.dir === 'asc' ? 'desc' : 'asc',
                            }
                          : { key: s.key, dir: defaultDir(s.key) },
                      )
                    )}
                  />
                ))}
                {(tokens > 0 || used.window.turns > 0) && <MenuSep />}
                {used.window.turns > 0 && (
                  <p className="menu-fact" title={usageTotalLines(used)}>
                    {formatTokens(used.today.total)} tokens today
                  </p>
                )}
                {tokens > 0 && (
                  <p
                    className="menu-fact"
                    title="Estimated tokens FriedLiver's compact answers saved across these chats: index reads and diffs instead of whole files, page text instead of page dumps, smaller screenshots, compacted command output and hand-offs."
                  >
                    About {formatTokens(tokens)} tokens saved
                  </p>
                )}
              </>
            )}
          </Popover>
          {!composing && (
            <Button variant="primary" size="lg" onClick={() => composer.setOpen(true)}>
              New task
            </Button>
          )}
        </PageHead>
        <div className="page-body">
          {composing && composer.page}
          {!composing && (
            <div className="page-col">
              {query && !shown.length && !outside.length && <p className="page-empty">No task matches “{query}”.</p>}
              <List state={state} chats={shown} outside={outside} now={now} sort={sort} onDecide={() => setView('inbox')} onCompare={setComparing} />
            </div>
          )}
          {archived > 0 && !composer.open && <Archived chats={own.filter((c) => c.archived)} outside={oldOutside} now={now} open={archive} setOpen={setArchive} />}
        </div>
        {comparing && <Compare chats={state.chats} id={comparing} now={now} onClose={() => setComparing(undefined)} />}
      </main>
    </LiveState.Provider>
  );
}

/** `chats` are the ones the search shows; `state` is everything, for links and shared files. */
function List({
  state,
  chats,
  outside,
  now,
  sort,
  onDecide,
  onCompare,
}: {
  state: AppState;
  chats: ChatView[];
  outside: ClaudeSession[];
  now: number;
  sort: Sort;
  onDecide(): void;
  onCompare(id: string): void;
}) {
  const rows = useSettledOrder(sortChats(chats, sort), `${sort.key}:${sort.dir}`);
  const [focusId, setFocusId] = useState<string>();
  const [details, setDetails] = useState<ReadonlySet<string>>(new Set());
  const toggle = useRef((id: string) =>
    setDetails((d) => {
      const next = new Set(d);
      if (!next.delete(id)) next.add(id);
      return next;
    }),
  ).current;
  const compare = useRef(onCompare);
  compare.current = onCompare;
  const onGroup = useRef((id: string) => compare.current(id)).current;
  const conflicts = fileConflicts(state);
  const models = new Map(rows.map((c) => [c.id, cardModel(state, c, now, conflicts)]));
  const groups = GROUPS.map((g) => ({
    ...g,
    chats: rows.filter((c) => models.get(c.id)!.status === g.id),
    outside: outside.filter((s) => claudeColumn(s, now) === g.id),
  })).filter((g) => g.chats.length || g.outside.length);
  const first = rows.some((c) => c.id === focusId) ? focusId : groups.find((g) => g.chats.length)?.chats[0].id;
  return groups.map((g) => (
    <section key={g.id} className="page-group" aria-labelledby={`g-${g.id}`} data-status={g.id}>
      <header>
        <h2 id={`g-${g.id}`}>{g.title}</h2>
        {g.id === 'needs-you' && (
          <Button variant="quiet" size="sm" title="One question at a time (2)" onClick={onDecide}>
            Answer them
          </Button>
        )}
      </header>
      {g.chats.map((c) => {
        const live = foldSubs(subagents(c)).live.length;
        return (
          <div key={c.id}>
            <Row
              chat={c}
              model={models.get(c.id)!}
              time={age(c.lastActivity, now)}
              helpers={live ? plural(live, 'subagent') : undefined}
              part={ofGroup(state.chats, c)}
              tabbable={c.id === first}
              expanded={details.has(c.id)}
              onFocus={setFocusId}
              onToggle={toggle}
              onCompare={onGroup}
            />
            {details.has(c.id) && <Details state={state} chat={c} model={models.get(c.id)!} now={now} onCompare={onCompare} />}
          </div>
        );
      })}
      {g.outside.map((s) => (
        <ClaudeRow key={s.id} session={s} now={now} expanded={details.has(s.id)} onToggle={toggle} />
      ))}
    </section>
  ));
}

interface RowProps {
  chat: ChatView;
  model: CardModel;
  /** "3m". */
  time: string;
  /** "2 subagents", while they run. */
  helpers?: string;
  /** "1 of 3" of a task several agents do. */
  part?: string;
  tabbable: boolean;
  expanded: boolean;
  onFocus(id: string): void;
  onToggle(id: string): void;
  onCompare(id: string): void;
}

/** A row draws again only when what it shows changed, not on every chunk its agent streams. */
const Row = memo(
  RowView,
  (a: RowProps, b: RowProps) =>
    a.model.key === b.model.key && a.time === b.time && a.helpers === b.helpers && a.part === b.part && a.tabbable === b.tabbable && a.expanded === b.expanded && a.chat.approval === b.chat.approval,
);

function RowView({ chat: c, model, time, helpers, part, tabbable, expanded, onFocus, onToggle, onCompare }: RowProps) {
  const { status, line, conflicts } = model;
  const words = [line.code ? `${line.text}: ${line.code}` : line.text, line.waiting > 1 && `and ${line.waiting - 1} more`, helpers].filter(Boolean).join(' · ');
  return (
    <article
      className="pr"
      data-status={status}
      data-nav={c.id}
      tabIndex={tabbable ? 0 : -1}
      aria-label={`${chatTip(c)}. ${DOT_LABEL[status]}`}
      onFocus={(e) => e.target === e.currentTarget && onFocus(c.id)}
      onClick={(e) => !(e.target as HTMLElement).closest('button, [role="menu"], [role="dialog"]') && e.currentTarget.contains(e.target as Node) && open(c.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter') open(c.id);
        if ((e.key === 'ArrowRight' && !expanded) || (e.key === 'ArrowLeft' && expanded)) onToggle(c.id);
      }}
    >
      <Dot state={status} />
      <span className="pr-title" title={c.title}>
        {c.title}
      </span>
      {c.approval === 'full' && (
        <span className="pr-sign" role="img" aria-label="Full auto" title="Full auto (this chat's mode): its edits and commands go through without asking">
          <Icon name="bolt" />
        </span>
      )}
      {conflicts.length > 0 && (
        <span className="pr-sign" role="img" aria-label={`${conflicts.length} shared with other chats`} title={conflicts.map(conflictText).join('\n')}>
          <Icon name="diff" />
        </span>
      )}
      <span className="pr-line" title={words}>
        {words}
      </span>
      {part && <span className="pr-quiet">{part}</span>}
      <span className="pr-who" title={chatTip(c)}>
        {agentName(c.agent)}
      </span>
      <time className="pr-time">{time}</time>
      <span className="pr-acts">
        <Answer chat={c} line={line} />
        <IconButton icon="chevron" label={`Details of ${c.title}`} title={expanded ? 'Hide details' : 'Details'} className="pr-chevron" aria-expanded={expanded} onClick={() => onToggle(c.id)} />
        <More chat={c} part={part} expanded={expanded} onToggle={onToggle} onCompare={onCompare} />
      </span>
    </article>
  );
}

/** The one answer that is safe in a click from a row; anything careful is looked at first. */
function Answer({ chat, line }: { chat: ChatView; line: CardLine }) {
  const d = line.decision;
  if (!d) {
    return chat.busy ? (
      <Button variant="quiet" onClick={() => send({ type: 'stop', chatId: chat.id })}>
        Stop
      </Button>
    ) : null;
  }
  if (d.kind === 'review') return <Button onClick={() => send({ type: 'review', reviewId: d.id, action: 'open' })}>Review</Button>;
  // A careful request is allowed by holding on its card, never in one click from a row.
  const item = chat.items.find((i): i is Approvable => decisionId(i) === d.id && i.kind !== 'question');
  if (item && approvalOf(item, chat).hold) return <Button onClick={() => open(chat.id)}>Review</Button>;
  if (d.kind === 'command') return <Button onClick={() => send({ type: 'command', commandId: d.id, approve: true })}>Run</Button>;
  if (d.kind === 'bridge') return <Button onClick={() => send({ type: 'bridge', requestId: d.id, answer: 'allow' })}>Allow</Button>;
  return <Button onClick={() => open(chat.id)}>Answer</Button>;
}

const canMerge = (c: ChatView) => !!c.branch && !c.merged && !c.busy;
const hasChanges = (c: ChatView) => c.files.length > 0 || !!c.changedFiles || !!c.branch;

/** "…" on a row: open it, its changes, the connections, and the rest. */
function More({ chat, part, expanded, onToggle, onCompare }: { chat: ChatView; part?: string } & Pick<RowProps, 'expanded' | 'onToggle' | 'onCompare'>) {
  // Ask needs its form: the one in the row's details.
  const ask = () => {
    if (!expanded) onToggle(chat.id);
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-details="${CSS.escape(chat.id)}"] [aria-haspopup="dialog"]`)?.click());
  };
  return (
    <Popover label={`More for ${chat.title}`} title="More" align="end" buttonClass={MORE} trigger={<Icon name="more" />}>
      {(close) => (
        <>
          <MenuItem icon="open" label="Open chat" onSelect={() => (close(false), open(chat.id))} />
          <MenuItem
            icon="diff"
            label="View changes"
            disabled={!hasChanges(chat)}
            title={hasChanges(chat) ? undefined : 'No changes yet'}
            onSelect={() => (close(), send({ type: 'viewChanges', chatId: chat.id }))}
          />
          {part && chat.group && <MenuItem icon="compare" label="Compare and keep one…" onSelect={() => (close(false), onCompare(chat.group!))} />}
          <MenuItem icon="ask" label="Ask another agent…" onSelect={() => (close(false), ask())} />
          <MenuSep />
          <HandoffTargets chat={chat} close={close} title="Hand off to" />
          <MenuSep />
          <PipeTargets chat={chat} close={close} />
          <MenuSep />
          {chat.busy && <MenuItem icon="stop" label="Stop" onSelect={() => (close(), send({ type: 'stop', chatId: chat.id }))} />}
          <MenuItem icon="rename" label="Rename chat" onSelect={() => (close(), send({ type: 'renameChat', chatId: chat.id }))} />
          {canMerge(chat) && <MenuItem icon="merge" label="Merge into main" onSelect={() => (close(), send({ type: 'merge', chatId: chat.id }))} />}
          {chat.branch && !chat.busy && <MenuItem icon="trash" label="Delete worktree" tone="error" onSelect={() => (close(), send({ type: 'removeWorktree', chatId: chat.id }))} />}
          <MenuItem icon="archive" label="Archive" onSelect={() => (close(false), send({ type: 'archive', chatId: chat.id, archived: true }))} />
        </>
      )}
    </Popover>
  );
}

/** What opens under a row: the request itself, how far it is, where it works, who works with it, and what you can do. */
function Details({ state, chat: c, model, now, onCompare }: { state: AppState; chat: ChatView; model: CardModel; now: number; onCompare(id: string): void }) {
  const { line, progress, conflicts } = model;
  const live = useContext(LiveState);
  const d = line.decision;
  const item = d && c.items.find((i): i is Approvable => decisionId(i) === d.id && i.kind !== 'question');
  const files = c.files.length || c.changedFiles;
  const mode = c.approval === 'full' ? 'Full auto' : reportedMode(c.session)?.name;
  const facts = [progress && `${progress.done} of ${progress.steps.length} steps done`, files > 0 && plural(files, 'file'), turnsOf(c) > 0 && turnsText(c), `started ${model.age} ago`, mode].filter(
    Boolean,
  );
  return (
    <div className="pr-more" data-details={c.id}>
      {item && <ApprovalCard item={item} chat={c} state={live} />}
      <p>{facts.join(' · ')}</p>
      {c.branch && (
        <p title={c.cwd}>
          On branch <span className="mono">{c.branch}</span>
          {c.merged && ', merged'}
        </p>
      )}
      {conflicts.map((x) => (
        <p key={x.file} title={`Changed here and in ${x.others.map((o) => `${o.title} (${agentName(o.agent)})`).join(', ')}: they clash when merged`}>
          Shared file, {conflictText(x)}
        </p>
      ))}
      <Subagents chat={c} subs={subagents(c)} now={now} />
      <Linked rows={linkedRows(state, c)} />
      <div className="pr-do">
        {canMerge(c) && !d && <Button onClick={() => send({ type: 'merge', chatId: c.id })}>Merge</Button>}
        {hasChanges(c) && (
          <Button variant="quiet" onClick={() => send({ type: 'viewChanges', chatId: c.id })}>
            Changes
          </Button>
        )}
        {c.group && ofGroup(state.chats, c) && (
          <Button variant="quiet" onClick={() => onCompare(c.group!)}>
            Compare
          </Button>
        )}
        <HandoffMenu chat={c} buttonClass="fl-btn fl-btn--quiet" />
        <AskMenu chat={c} buttonClass="fl-btn fl-btn--quiet" />
        <PipeMenu chat={c} buttonClass="fl-btn fl-btn--quiet" />
      </div>
    </div>
  );
}

/** A Claude Code session from outside FriedLiver: read-only until you open it here, with its subagents in its details. */
function ClaudeRow({ session: s, now, expanded, onToggle }: { session: ClaudeSession; now: number; expanded: boolean; onToggle(id: string): void }) {
  const col = claudeColumn(s, now);
  const subs = claudeSubagents(s, now);
  const live = foldSubs(subs).live.length;
  const where = `${col === 'working' ? 'Working' : 'Started'} outside FriedLiver${s.project ? `, in ${s.project}` : ''}`;
  const tip = s.chatId
    ? 'Open the FriedLiver chat that continues it'
    : `Continue it in a FriedLiver chat${col === 'working' ? '. It is still running elsewhere: stop it there first, or the two will interleave.' : ''}`;
  return (
    <div>
      <article
        className="pr"
        data-status={col}
        data-nav={s.id}
        tabIndex={-1}
        aria-label={`Claude Code session: ${s.title}. ${DOT_LABEL[col]}`}
        onClick={(e) => !(e.target as HTMLElement).closest('button') && openClaude(s.id)}
        onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && openClaude(s.id)}
      >
        <Dot state={col} />
        <span className="pr-title" title={s.title}>
          {s.title}
        </span>
        <span className="pr-line" title="The claude CLI or the Claude Code extension. FriedLiver only reads it until you open it here.">
          {[where, live && plural(live, 'subagent')].filter(Boolean).join(' · ')}
        </span>
        <span className="pr-who">Claude Code</span>
        <time className="pr-time">{age(s.lastActivity, now)}</time>
        <span className="pr-acts">
          <Button title={tip} onClick={() => openClaude(s.id)}>
            Open here
          </Button>
          {subs.length > 0 && (
            <IconButton icon="chevron" label={`Details of ${s.title}`} title={expanded ? 'Hide details' : 'Details'} className="pr-chevron" aria-expanded={expanded} onClick={() => onToggle(s.id)} />
          )}
        </span>
      </article>
      {expanded && (
        <div className="pr-more">
          <p>{plural(s.messages, 'message')}</p>
          <Subagents session={s} subs={subs} now={now} />
        </div>
      )}
    </div>
  );
}

/** Archived chats: kept for their history, out of the way. */
function Archived({ chats, outside, now, open: isOpen, setOpen }: { chats: ChatView[]; outside: ClaudeSession[]; now: number; open: boolean; setOpen(v: boolean): void }) {
  return (
    <section className="page-col page-group" id="archived" aria-label="Archived">
      <header>
        <Button variant="quiet" className="pr-chevron" iconEnd="chevron" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          Archived · {chats.length + outside.length}
        </Button>
      </header>
      {isOpen &&
        sortChats(chats, { key: 'activity', dir: 'asc' }).map((c) => (
          <article key={c.id} className="pr" aria-label={chatTip(c)} onClick={(e) => !(e.target as HTMLElement).closest('button') && open(c.id)}>
            <span className="pr-title" title={c.title}>
              <Button variant="text" truncate onClick={() => open(c.id)}>
                {c.title}
              </Button>
            </span>
            <span className="pr-line" />
            <span className="pr-who">{agentFace(c.agent).name}</span>
            <time className="pr-time">{age(c.createdAt, now)}</time>
            <span className="pr-acts">
              <Button variant="quiet" onClick={() => send({ type: 'archive', chatId: c.id, archived: false })}>
                Unarchive
              </Button>
              <Button variant="quiet-danger" onClick={() => send({ type: 'removeChat', chatId: c.id })}>
                Remove
              </Button>
            </span>
          </article>
        ))}
      {isOpen &&
        outside.map((s) => (
          <article key={s.id} className="pr" aria-label={s.title} onClick={(e) => !(e.target as HTMLElement).closest('button') && openClaude(s.id)}>
            <span className="pr-title" title={s.title}>
              <Button variant="text" truncate onClick={() => openClaude(s.id)}>
                {s.title}
              </Button>
            </span>
            <span className="pr-line">Outside FriedLiver, {ago(s.lastActivity, now)}</span>
            <span className="pr-who">Claude Code</span>
          </article>
        ))}
    </section>
  );
}

createRoot(document.getElementById('root')!).render(<Tasks />);
