import { memo, Fragment, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { DiscussionCard } from './discussion';
import { discussingLabel, parseDiscuss, withoutDiscussionTurns } from '../shared/discuss';
import { applyDiscussMention, currentModel, discussMentionAt, mentionSuggestions, modelCatalog, type Choice, type MentionProblem } from '../shared/discussMentions';
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LIMITS, type Attachment, type HostMessage, type PageAt } from '../shared/messages';
import { spliceDictation, type DictationState, type MicProblem, type Segment } from '../shared/dictation';
import { MicVisualizer } from './micVisualizer';
import { doer,
  agentFace,
  EXPIRED,
  bridgeTitle,
  fileConflicts,
  formatDuration,
  waitingItems,
  waitingElsewhere,
  EMPTY_STATE,
  parseMention,
  shortCommand,
  type AgentKey,
  type AppState,
  type BridgeItem,
  type ChatView,
  type CodeRef,
  type CommandItem,
  type FileConflict,
  type Item,
  type LinkItem,
  type ReviewItem,
  age,
} from '../shared/model';
import {
  commandLabel,
  tabAfterClose,
  tabForKey,
  tabTip,
  openTab,
  closeTab,
  applyMention,
  clip,
  linkBadges,
  mentionOptions,
  mentionQuery,
  mentionedAgent,
  openChats,
  recentChats,
  relativePath,
  rosterKey,
  slashAction,
  slashMenu,
  switcherGroups,
  starters,
  foldTurns,
  shortDuration,
  transcriptGroups,
  statusOf,
  needsYou,
  turnsOf,
  messageStamp,
  workingLine,
} from '../shared/view';
import { agentName, chatName, chatTip, chatRef } from '../shared/names';
import { applyFile, hashQuery, nextInCycle, slashOptions, slashQuery } from '../shared/session';
import { questionGroups } from '../shared/questions';
import { inbox } from '../shared/inbox';
import { foldApprovals } from '../shared/steps';
import { AddAgentItem, ClampedText, CopyButton, itemKey, useNow, useTabStrip, DOT_LABEL, Dot, Glyph, Icon, LiveState, Markdown, Popover, SignInMark, basename, isTyping, ownKey, OpenImage, scrollBehavior, send, useAgentDefaults, useHost, usePersisted, useRoster, useWidth } from './common';
import { Viewer } from './viewer';
import { ContextRail } from './contextRail';
import { ReviewPane } from './reviewPane';
import type { FileChanges } from '../shared/diff';

/** The chat page's width from which it shows the context rail (COMPONENTS.md v2 §2.34). */
const RAIL_MIN = 1100;
/** From here a chat's changes are read beside it; a narrower page opens them in the editor. */
const REVIEW_MIN = 860;
import { chatGallery } from '../shared/gallery';

/**
 * Tells the host the person is in a message box (at most every 2 s): a "finished" notification it showed over the
 * composer is put away, so the next request is never typed under it.
 */
let lastComposerActive = 0;
function composerActive(): void {
  const now = Date.now();
  if (now - lastComposerActive < 2000) return;
  lastComposerActive = now;
  send({ type: 'composerActive' });
}
import { AskMenu, HandoffTargets, PipeTargets } from './connect';
import type { SettingsSection } from '../shared/accounts';
import { syncDecisionTarget, usageSamples, EditsBar, PermissionCard, QuestionCard, QueueList, WaitingCard, decisionKey, decisionKeyUp } from './controls';
import { Steps } from './steps';
import { TextSize } from './textSize';
import { chatImages } from '../shared/stepImages';
import { RunningAgents, SubagentCard } from './subagents';
import { AgentMap, AttachmentChip, ComposerPills, ModeButton, ModelMenu, ModesMenu, AddMenu, currentMode, type ComposerMenu } from './composerMenus';
import { SettingsNav } from './settingsNav';
import { RefChip, RefList, refsOf, sameRef } from './refs';
import { AgentMark, Banner, Button, Card, CardHead, ChipButton, IconButton, PlainButton, type IconName, MenuItem, MenuRow, Tab, Timestamp, Toast, ToastRegion } from './ui';
import { MAX_TOASTS, TOAST_SECONDS, addToasts, isToastNotice, standingError, type NoticeItem } from '../shared/toasts';
import { agentOverride } from '../shared/session';

const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp|bmp|svg\+xml)$/;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** The mic button: dictation through the app's macOS speech helper (host/dictation.ts). */
const MAC = document.body.dataset.platform === 'mac';
/** The OS's own dictation keys, for the mic's fallback hint; none on Linux, where the hint isn't shown. */
const TAB_FOCUS_KEY = MAC ? 'Ctrl+Shift+M' : 'Ctrl+M';
const DICTATE_HINT = MAC ? 'Press Fn twice to dictate' : document.body.dataset.platform === 'windows' ? 'Press Win+H to dictate' : undefined;
/** This webview is the side bar's chat list, not a chat tab. */
const LIST = document.body.dataset.view === 'list';
/** The chat beside the code (the Code view). */
const PANEL = document.body.dataset.view === 'panel';
/** A chat's own editor tab (chats in the editor area): this chat only, no strip; the editor's tab row is the strip. */
const SINGLE = document.body.dataset.chat || undefined;

type Select = (chatId: string) => void;

function App() {
  const width = useWidth();
  // Images and code references waiting in each chat's composer, so they go with that chat's next message only.
  const [attachments, setAttachments] = useState<Record<string, Attachment[]>>({});
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [refs, setRefs] = useState<Record<string, CodeRef[]>>({});
  const [focusTick, setFocusTick] = useState(0);
  const [viewer, setViewer] = useState<{ path: string; from: HTMLElement } | null>(null);
  const [found, setFound] = useState<{ chatId: string; query: string; files: string[] } | null>(null);
  /** Settings is on screen: its sections stand here in place of the chats (the side bar's list only). */
  const [settingsAt, setSettingsAt] = useState<SettingsSection>();
  /** What stands around the list: Maya, and the page on screen. */
  const [around, setAround] = useState<Around>({ listening: false });
  const shown = useRef<string | undefined>(undefined);
  const resync = useRef(false);
  const { state, selected, setSelected } = useHost((m) => {
    if (m.type === 'snapshot') resync.current = true;
    if (m.type === 'settingsNav') setSettingsAt(m.at);
    if (m.type === 'around') setAround({ listening: m.listening, page: m.page });
    if (m.type === 'foundFiles') setFound({ chatId: m.chatId, query: m.query, files: m.files });
    if (m.type === 'attached') {
      const to = m.chatId ?? shown.current;
      if (to) setAttachments((all) => ({ ...all, [to]: [...(all[to] ?? []), ...m.images].slice(0, 10) }));
    }
    if (m.type === 'reveal') setReveal((r) => ({ id: m.id, n: (r?.n ?? 0) + 1 }));
    if (m.type === 'addRef') {
      setRefs((all) => (all[m.chatId]?.some((r) => sameRef(r, m.ref)) ? all : { ...all, [m.chatId]: [...(all[m.chatId] ?? []), m.ref].slice(-10) }));
      setFocusTick((n) => n + 1);
    }
  });
  // The tabs, as a browser keeps them: the chats opened in this window, in the order they were opened.
  // Closing one takes only the tab away; the chat goes on, in the Chats list and All tasks.
  // A window from before this kept no tabs: the recent chats it showed become its tabs.
  const [saved, setTabs] = usePersisted<string[] | null>('openTabs', null);
  const tabs = (saved ?? (state.chats.length ? recentChats(state.chats, selected, 6).map((c) => c.id) : [])).filter((id) => state.chats.some((c) => c.id === id));
  // Opening a chat (a new one, or from the list, a notification, a card, All tasks) adds its tab at the end.
  useEffect(() => {
    if (SINGLE) return;
    if (selected && state.chats.some((c) => c.id === selected) && !tabs.includes(selected)) setTabs(openTab(tabs, selected));
    else if (saved === null && tabs.length) setTabs(tabs);
  }, [selected, state.chats.length]);
  // The selected chat when it has a tab (archived ones too, opened from History); otherwise the last tab.
  const chat = SINGLE ? state.chats.find((c) => c.id === SINGLE) : (state.chats.find((c) => c.id === selected) ?? state.chats.find((c) => c.id === tabs.at(-1)));
  shown.current = chat?.id;
  const toasts = useErrorToasts(chat, resync);

  const select = useCallback((chatId: string) => {
    // In its own tab, another chat opens in that chat's tab.
    if (SINGLE) {
      if (chatId !== SINGLE) send({ type: 'openChat', chatId });
      return;
    }
    setSelected(chatId);
    send({ type: 'select', chatId });
  }, []);
  const close = (chatId: string) => {
    const next = tabAfterClose(tabs, chatId, chat?.id);
    setTabs(closeTab(tabs, chatId));
    if (next && next !== chat?.id) select(next);
    else if (!next) setSelected(undefined);
  };
  const closeActive = useRef(() => {});
  closeActive.current = () => chat && close(chat.id);
  const switchTab = useRef<(e: KeyboardEvent) => boolean>(() => false);
  switchTab.current = (e) => {
    const to = tabForKey(tabs, chat?.id, e, IS_MAC);
    if (to && to !== chat?.id) select(to);
    return to !== undefined;
  };
  useEffect(() => {
    // Cmd/Ctrl+W closes the open chat's tab; Ctrl+Tab, Ctrl+Shift+Tab and Cmd/Ctrl+1..9 switch tabs.
    // Caught before the webview forwards them, so the editor's own tabs stay.
    // In its own tab the editor's keys do it: Cmd/Ctrl+W, Ctrl+Tab and the rest go to the editor tabs.
    if (SINGLE) return;
    const onKey = (e: KeyboardEvent) => {
      if (switchTab.current(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!(IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'w') return;
      e.preventDefault();
      e.stopPropagation();
      closeActive.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  // The tabs' row is there when it has something to say: more than one chat open, one elsewhere that needs you, or the start
  // screen's list of all chats. A lone chat says its name once, in its own header, with the way back beside it.
  const openTabs = tabs.filter((id) => state.chats.some((c) => c.id === id)).length;
  const strip = state.chats.length > 0 && (!chat || openTabs > 1 || state.chats.some((c) => c.id !== chat.id && !c.archived && needsYou(c)));
  const conflicts = chat ? fileConflicts(state).filter((f) => f.chats.includes(chat.id)) : [];
  // Wide (the chat in the editor area): the chat list stays open beside it. Narrow: tabs and a dropdown.

  const openImage = useCallback((path: string, from: HTMLElement) => setViewer({ path, from }), []);
  if (LIST) {
    // The side bar's chat list (its own activity-bar view): picking a chat opens it in the chat tab.
    return (
      <LiveState.Provider value={state}>
        <aside className="chat-side chat-list-view" aria-label="Chats">
          {settingsAt ? <SettingsNav at={settingsAt} onBack={() => send({ type: 'closeSettings' })} onGo={(section) => send({ type: 'openAccounts', section })} /> : <AllChats state={state} active={around.page ? undefined : chat?.id} around={around} onPick={(chatId) => send({ type: 'openChat', chatId })} />}
        </aside>
      </LiveState.Provider>
    );
  }

  // A wide chat page (an editor tab) can show its details beside it (§2.34), closed until asked for; a side bar keeps the one column.
  const [railOpen, setRailOpen] = usePersisted('details', false);
  const [reviewing, setReviewing] = useState<{ chatId: string; files: FileChanges[] } | null>(null);
  useEffect(() => {
    const onMessage = (e: MessageEvent<{ type?: string; chatId?: string; files?: FileChanges[] }>) => e.data?.type === 'changes' && e.data.chatId && setReviewing({ chatId: e.data.chatId, files: e.data.files ?? [] });
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  const review = chat && reviewing?.chatId === chat.id && width >= REVIEW_MIN ? reviewing.files : undefined;
  // What it shows follows the work: asked for again when an edit is decided or a turn ends.
  const edits = review ? chat!.items.filter((i) => i.kind === 'changes' || (i.kind === 'review' && i.state !== 'pending')).length : 0;
  const shownEdits = useRef(edits);
  useEffect(() => {
    if (review && shownEdits.current !== edits) send({ type: 'viewChanges', chatId: chat!.id, here: true });
    shownEdits.current = edits;
  }, [edits]);
  const rail = !review && railOpen && width >= RAIL_MIN;
  // The image viewer: the open chat's images, transcript order, opened on the one clicked; focus goes back to it on close.
  const gallery = viewer && chat ? chatGallery(chat, state.images) : [];
  const viewerAt = gallery.findIndex((g) => g.path === viewer?.path);

  return (
    <LiveState.Provider value={state}>
      <OpenImage.Provider value={openImage}>
      {viewer && chat && viewerAt >= 0 && (
        <Viewer
          images={gallery}
          start={viewerAt}
          state={state}
          now={Date.now()}
          chatOf={(id) => state.chats.find((c) => c.id === id)}
          onClose={() => {
            const from = viewer.from;
            setViewer(null);
            requestAnimationFrame(() => from.isConnected && from.focus());
          }}
        />
      )}
      <div className="chat-app">
        <TextSize />
        {!SINGLE && strip && <Switcher state={state} active={chat?.id} onSelect={select} tabs={tabs} onClose={close} />}
        <div className="chat-main">
        {chat ? (
          <>
            <ChatHeader chat={chat} state={state} onSelect={select} onShowErrors={toasts.reopen} onBack={SINGLE || strip ? undefined : () => close(chat.id)} railOpen={rail} onRail={!review && width >= RAIL_MIN ? () => setRailOpen(!railOpen) : undefined} onReviewed={review ? () => setReviewing(null) : undefined} />
            <div className="chat-body" data-rail={rail ? '' : undefined} data-review={review ? '' : undefined}>
            <main className="chat-col">
            <Transcript
              chat={chat}
              state={state}
              roster={rosterKey(state.chats)}
              conflicts={conflicts}
              conflictKey={JSON.stringify(conflicts)}
              reveal={reveal}
              onSelect={select}
              rail={rail}
            />
            <Composer
              key={chat.id}
              chat={chat}
              attachments={attachments[chat.id] ?? []}
              setAttachments={(fn) => setAttachments((all) => ({ ...all, [chat.id]: fn(all[chat.id] ?? []) }))}
              refs={refs[chat.id] ?? []}
              setRefs={(fn) => setRefs((all) => ({ ...all, [chat.id]: fn(all[chat.id] ?? []) }))}
              focusTick={focusTick}
              found={found?.chatId === chat.id ? found : null}
              linked={state.chats.filter((c) => c.origin?.chatId === chat.id && !c.archived)}
              onSelect={select}
            />
            </main>
            {rail && <ContextRail chat={chat} />}
            {review && <ReviewPane files={review} cwd={chat.cwd} />}
            </div>
          </>
        ) : state === EMPTY_STATE ? (
          // Until the host's snapshot comes: saying so, not an empty page or "no chats".
          <div className="boot" role="status">
            Loading…
          </div>
        ) : (
          <Empty chats={state.chats} onSelect={select} />
        )}
        </div>
      </div>
      {chat && toasts.shown.length > 0 && (
        <ToastRegion>
          {toasts.shown.map((t) => (
            <Toast
              key={itemKey(t)}
              tone="error"
              title={t.text}
              text={t.detail && <NoticeDetail item={t} />}
              actions={[...(t.actions ?? []).map((a) => ({ label: a.label, run: () => send({ type: 'notice', chatId: chat.id, action: a }) })), { label: 'Show log', run: () => send({ type: 'showLog' }) }]}
              seconds={TOAST_SECONDS}
              onClose={() => toasts.dismiss(t)}
            />
          ))}
        </ToastRegion>
      )}
      </OpenImage.Provider>
    </LiveState.Provider>
  );
}

/**
 * The open chat's error notices as toasts (shared/toasts.ts): each one that arrives while the chat is
 * open, once. Ones already there on opening (or re-sent in a snapshot) don't pop up; "N errors" reopens them.
 */
function useErrorToasts(chat: ChatView | undefined, resync: { current: boolean }) {
  const [shown, setShown] = useState<NoticeItem[]>([]);
  const known = useRef<{ chatId?: string; keys: Set<number> }>({ keys: new Set() });
  const errors = useMemo(() => (chat ? chat.items.filter(isToastNotice) : []), [chat?.items]);
  useEffect(() => {
    if (known.current.chatId !== chat?.id || resync.current) {
      if (known.current.chatId !== chat?.id) setShown([]);
      known.current = { chatId: chat?.id, keys: new Set(errors.map(itemKey)) };
      resync.current = false;
      return;
    }
    const fresh = errors.filter((e) => !known.current.keys.has(itemKey(e)));
    for (const e of fresh) known.current.keys.add(itemKey(e));
    // The one the chat stands on is in the transcript (standingError): no toast beside it.
    const standing = chat && standingError(chat.items);
    const pop = fresh.filter((e) => e !== standing);
    if (pop.length) setShown((s) => addToasts(s, pop));
  }, [chat?.id, errors]);
  return {
    shown,
    count: errors.length,
    reopen: () => setShown(errors.slice(-MAX_TOASTS)),
    dismiss: (t: NoticeItem) => setShown((s) => s.filter((x) => x !== t)),
  };
}

/** Recent chats as tabs, and every open chat one click away in "All chats", for fifteen agents and more. */
function Switcher({ state, active, onSelect, tabs, onClose }: { state: AppState; active?: string; onSelect: Select; tabs: string[]; onClose(chatId: string): void }) {
  const strip = tabs.flatMap((id) => state.chats.find((c) => c.id === id) ?? []);
  const shortcut = IS_MAC ? '⌘W' : 'Ctrl+W';
  const box = useRef<HTMLDivElement>(null);
  const agents = useRoster().agents;
  const { over, fit } = useTabStrip(box, tabs.length, active);
  // A tablist: one Tab stop; ←/→/Home/End move between tabs, Enter or Space opens one, Delete closes it.
  const focusable = active && strip.some((c) => c.id === active) ? active : strip[0]?.id;
  const onKeys = (e: KeyboardEvent | React.KeyboardEvent) => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const go = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (go !== undefined) {
      e.preventDefault();
      all[(go + all.length) % all.length]?.focus();
    } else if (e.key === 'Delete') {
      e.preventDefault();
      const id = all[at].dataset.chat!;
      const next = all[at + 1] ?? all[at - 1];
      onClose(id);
      requestAnimationFrame(() => next?.isConnected && next.focus());
    }
  };
  const open = openChats(state.chats);
  const needs = open.filter(needsYou).length;
  return (
    <nav className="switcher" aria-label="Chats">
      <div className="tabs" ref={box} role="tablist" aria-label="Open chats" data-fit={fit} data-overflow={over ? '' : undefined} onKeyDown={onKeys}>
        {strip.map((c) => (
          <Tab
            key={c.id}
            selected={c.id === active}
            data-chat={c.id}
            tabIndex={c.id === focusable ? 0 : -1}
            aria-keyshortcuts="Delete"
            title={chatTip(c)}
            aria-label={tabTip(c)}
            tip={fit === 'icon' && c.id !== active ? tabTip(c) : undefined}
            onSelect={() => onSelect(c.id)}
            onAuxClick={(e) => e.button === 1 && (e.preventDefault(), onClose(c.id))}
            onClose={() => onClose(c.id)}
            closeTitle={`Close tab (${shortcut} · Delete)`}
          >
            {fit === 'icon' && c.id !== active && <AgentMark agent={c.agent} />}
            <span className="fl-tab__label tab-title">{c.title}</span>
            {(needsYou(c) || c.busy) && <Dot state={statusOf(c)} />}
          </Tab>
        ))}
      </div>
      <Popover
        kind="dialog"
        label="All chats"
        title={`All chats · ${open.length}`}
        align="end"
        buttonClass="fl-btn fl-btn--quiet fl-btn--icon fl-btn--muted all-btn"
        trigger={
          <>
            <Icon name="list" />
            {needs > 0 && <Dot state="needs-you" still />}
          </>
        }
      >
        {(close) => (
          <AllChats
            state={state}
            active={active}
            tabs={tabs}
            onPick={(id) => {
              close(false);
              onSelect(id);
            }}
          />
        )}
      </Popover>
      <Popover label="New chat with" title="New chat" align="end" buttonClass="fl-btn fl-btn--quiet fl-btn--icon fl-btn--muted" trigger={<Icon name="plus" />}>
        {(close) => {
          const menuAgents = agents.includes('antigravity') ? ['antigravity' as const, ...agents.filter((a) => a !== 'antigravity')] : agents;
          return (
            <>
              <div className="fl-menu__title" aria-hidden="true">New chat with</div>
              {menuAgents.map((agent) => (
                <MenuRow
                  key={agent}
                  onClick={() => {
                    close(false);
                    send({ type: 'newChat', agent });
                  }}
                >
                  <AgentMark agent={agent} />
                  <span className="grow">{agentFace(agent).name}</span>
                  <SignInMark agent={agent} />
                </MenuRow>
              ))}
              <div className="fl-menu__sep" role="separator" />
              <AddAgentItem close={close} />
              <MenuItem icon="key" label="Settings…" onSelect={() => (close(false), send({ type: 'openAccounts' }))} />
            </>
          );
        }}
      </Popover>
      </nav>
  );
}

/** A place to go, over or under the list of chats: an icon, a word, and a mark when something there waits. */
function NavRow({ icon, label, title, end, className, here, onClick }: { icon: IconName; label: string; title: string; end?: ReactNode; className?: string; /** Its page is on screen. */ here?: boolean; onClick(): void }) {
  return (
    <PlainButton className={`pick-row nav-row${className ? ` ${className}` : ''}`} title={title} aria-current={here ? 'page' : undefined} onClick={onClick}>
      <Icon name={icon} />
      <span className="grow">{label}</span>
      {end}
    </PlainButton>
  );
}

interface Around {
  listening: boolean;
  page?: PageAt;
}

/** `around`: in the side bar, with the ways to go over the list and Maya under it; without it, a menu of chats with its own search. */
function AllChats({ state, active, around, onPick, newAgent, tabs }: { state: AppState; active?: string; around?: Around; onPick: Select; newAgent?: AgentKey; tabs?: string[] }) {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const listId = useId();
  const now = useNow(10_000);
  const groups = switcherGroups(state.chats, query, tabs, now);
  const flat = groups.flatMap((g) => g.chats);
  const current = flat[Math.min(at, flat.length - 1)];
  const waiting = useMemo(() => inbox(state).entries.length, [state]);
  useEffect(() => {
    if (current) document.getElementById(`${listId}-${current.id}`)?.scrollIntoView({ block: 'nearest' });
  }, [current?.id]);
  return (
    <div className="all-chats">
      <NavRow icon="plus" label="New task" title={`New task (${IS_MAC ? '⌘N' : 'Ctrl+N'})`} className="new-chat" here={around?.page === 'home'} onClick={() => send(around ? { type: 'home' } : { type: 'newChat', agent: newAgent ?? 'claude' })} />
      {around && <NavRow icon="search" label="Search" title="Search tasks and files, or say what to do" onClick={() => send({ type: 'search' })} />}
      {!around && <label className="search">
        <Icon name="search" />
        <input
          type="search"
          aria-controls={listId}
          aria-activedescendant={current ? `${listId}-${current.id}` : undefined}
          aria-label="Search tasks"
          placeholder="Search"
          value={query}
          onInput={(e) => {
            setQuery(e.currentTarget.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const n = flat.length || 1;
              setAt((a) => (Math.min(a, n - 1) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
            } else if (e.key === 'Enter' && current) {
              e.preventDefault();
              onPick(current.id);
            }
          }}
        />
      </label>}
      <NavRow icon="list" label="All tasks" here={around?.page === 'tasks'} className="all-tasks" title={waiting ? `All tasks · ${waiting} waiting for you` : 'All tasks'} onClick={() => send({ type: 'openTasks' })} />
      <NavRow icon="images" label="Images" here={around?.page === 'images'} title="Images from every chat" onClick={() => send({ type: 'openImages' })} />
      <div className="all-list" id={listId} role="listbox" aria-label="Chats">
        {groups.map((g) => (
          <div key={g.status} role="group" aria-label={g.title}>
            <div className="pop-group" aria-hidden="true">
              {g.title}
            </div>
            {g.chats.map((c) => (
              <div
                key={c.id}
                id={`${listId}-${c.id}`}
                role="option"
                className="pick-row chat-item"
                aria-selected={LIST ? c.id === active : c === current}
                data-open={c.id === active ? '' : undefined}
                onClick={() => onPick(c.id)}
                onMouseMove={LIST ? undefined : () => setAt(flat.indexOf(c))}
              >
                <span className="chat-item-text">
                  <span className="pick-title" title={`${chatTip(c)} · ${DOT_LABEL[statusOf(c)]}`}>
                    {c.title}
                  </span>
                </span>
                <span className="chat-item-time">{needsYou(c) || c.busy || statusOf(c) === 'error' ? <Dot state={statusOf(c)} /> : age(c.lastActivity, now)}</span>
                <span className="chat-item-more" onClick={(e) => e.stopPropagation()}>
                  <Popover label={`More for ${c.title}`} title="More" align="end" rightClickIn=".chat-item" buttonClass="fl-btn fl-btn--quiet fl-btn--icon fl-btn--muted fl-btn--sm" trigger={<Icon name="more" />}>
                    {(close) => (
                      <>
                        <MenuItem icon="rename" label="Rename" onSelect={() => {
                            close();
                            send({ type: 'renameChat', chatId: c.id });
                          }} />
                        <MenuItem icon="star" label={<>{c.starred ? 'Unstar' : 'Star'}</>} onSelect={() => {
                            close();
                            send({ type: 'star', chatId: c.id, starred: !c.starred });
                          }} />
                        <MenuItem icon="archive" label="Archive" onSelect={() => {
                            close();
                            send({ type: 'archive', chatId: c.id, archived: true });
                          }} />
                      </>
                    )}
                  </Popover>
                </span>
              </div>
            ))}
          </div>
        ))}
        {!flat.length && <div className="pop-empty">{query ? 'No chat matches.' : 'No open chats.'}</div>}
      </div>
      <div className="pop-foot">
        <NavRow icon="mic" label="Maya" end={around?.listening ? <span className="nav-count">Listening</span> : undefined} title="Maya: open her, hands-free, spending limit" onClick={() => send({ type: 'maya' })} />
        <IconButton icon="code" label="Code view" muted title="Files and code, the agent beside them" onClick={() => send({ type: 'moveToSide' })} />
        <IconButton icon="gear" label="Settings" muted title="Settings" onClick={() => send({ type: 'openAccounts', section: 'general' })} />
      </div>
    </div>
  );
}

/** What the person calls this computer. */
const COMPUTER = MAC ? 'Mac' : document.body.dataset.platform === 'windows' ? 'PC' : 'computer';
const IS_MAC = /Mac/.test(navigator.platform);

/** The open chat: who and what, its connections, and the actions that join it to other agents. */
function ChatHeader({ chat, state, onSelect, onShowErrors, onBack, railOpen, onRail, onReviewed }: { chat: ChatView; state: AppState; onSelect: Select; onShowErrors(): void; /** To the start screen, when no tab's × is there to do it. */ onBack?(): void; /** The details column, on a page wide enough for it. */ railOpen?: boolean; onRail?(): void; /** Its changes are open beside it: closes them. */ onReviewed?(): void }) {
  const openImage = useContext(OpenImage);
  const errors = useMemo(() => chat.items.filter(isToastNotice).length, [chat.items]);
  const status = statusOf(chat);
  const discussing = discussingLabel(chat.items);
  const statusWords = chat.session?.starting && status === 'idle' ? 'Starting' : (status !== 'needs-you' && discussing) || DOT_LABEL[status];
  const parent = chat.origin && state.chats.find((c) => c.id === chat.origin!.chatId);
  // The banner covers where this chat came from; chips cover the rest.
  // The banner covers where this chat came from, and a handoff has its card in the transcript; chips cover the rest.
  const chips = linkBadges(state, chat).filter((b) => !(b.kind === 'origin' && b.chatId === parent?.id) && b.kind !== 'handoff');
  const images = useMemo(() => chatImages(chat.items), [chat.items]);
  return (
    <>
      <header className="chat-head">
        <div className="chat-head-text">
          <div className="chat-head-row">
            {onBack && <IconButton icon="back" label="All chats" muted title="All chats" className="chat-back" onClick={onBack} />}
            <h1 className="chat-head-h">
              <button className="chat-head-title" title={`${chatTip(chat)} · click to rename`} onClick={() => send({ type: 'renameChat', chatId: chat.id })}>
                {chat.title}
              </button>
            </h1>
            <span className="chat-head-where" title={[chat.cwd, chat.branch, chat.merged && 'merged'].filter(Boolean).join('\n')}>
              {chat.usesApp ?? basename(chat.cwd)}
            </span>
          </div>
        </div>
        {(status === 'error' || discussing || (chat.session?.starting && status === 'idle')) && (
          <span className="chat-status" title={statusWords}>
            <Dot state={status} still={status !== 'working'} />
            <span className="status-words">{statusWords}</span>
          </span>
        )}
        <div className="chat-head-actions head-more">
          <AskMenu chat={chat} compact />
          <Popover label={`More for ${chat.title}`} title="More" align="end" buttonClass="fl-btn fl-btn--quiet fl-btn--icon fl-btn--muted" trigger={<Icon name="more" />}>
            {(close) => (
              <>
                <MenuItem icon="star" label={chat.starred ? 'Unstar' : 'Star'} onSelect={() => (close(), send({ type: 'star', chatId: chat.id, starred: !chat.starred }))} />
                {images.length > 0 && <MenuItem icon="center" label={`Images · ${images.length}`} onSelect={() => (close(), openImage?.(images[0].path, document.body))} />}
                <div className="fl-menu__sep" role="separator" />
                <HandoffTargets chat={chat} close={close} title="Hand off to" />
                <PipeTargets chat={chat} close={close} />
                <div className="fl-menu__sep" role="separator" />
                {errors > 0 && <MenuItem icon="alert" label={`${errors} error${errors === 1 ? '' : 's'}`} onSelect={() => (close(), onShowErrors())} />}
                <MenuItem label="Rules…" onSelect={() => (close(), send({ type: 'openRules' }))} />
                <MenuItem icon="history" label="Rewind…" disabled={chat.busy} onSelect={() => {
                    close();
                    send({ type: 'rewind', chatId: chat.id });
                  }} />
                <MenuRow
                  onClick={() => {
                    close();
                    send({ type: 'archive', chatId: chat.id, archived: !chat.archived });
                  }}
                >
                  <Icon name={chat.archived ? 'unarchive' : 'archive'} /> {chat.archived ? 'Unarchive' : 'Archive'}
                </MenuRow>
              </>
            )}
          </Popover>
        </div>
        <div className="chat-head-actions">
          {onReviewed && (
            <>
              {chat.busy && (
                <Button variant="quiet" onClick={() => send({ type: 'stop', chatId: chat.id })}>
                  Stop
                </Button>
              )}
              <Button
                variant="primary"
                onClick={() => {
                  for (const i of chat.items) if (i.kind === 'review' && i.state === 'pending') send({ type: 'review', reviewId: i.reviewId, action: 'accept' });
                  onReviewed();
                }}
              >
                Keep changes
              </Button>
              <IconButton icon="close" label="Close changes" title="Close changes" muted onClick={onReviewed} />
            </>
          )}
          {!onReviewed && chat.usesApp && (
            <Button variant="quiet" title={`Bring ${chat.usesApp} to the front`} onClick={() => send({ type: 'showApp', chatId: chat.id })}>
              Show window
            </Button>
          )}
          {onRail && !(chat.usesApp && !railOpen) && <IconButton icon="sideR" label="Details" muted title={railOpen ? 'Hide details' : 'Show details'} aria-pressed={!!railOpen} onClick={onRail} />}
        </div>
      </header>
      {chat.origin && parent && (
        <div className="origin-banner" data-kind={chat.origin.kind}>
          <Icon name={chat.origin.kind === 'handoff' ? 'handoff' : 'ask'} />
          <span>{chat.origin.kind === 'handoff' ? 'Continues' : 'Asked by'}</span>
          <ChipButton lead={<Glyph agent={parent.agent} size="sm" />} title={parent.title} onPress={() => onSelect(parent.id)}>
            {agentName(parent.agent)}
          </ChipButton>
          <span className="origin-title">{parent.title}</span>
          {chat.origin.by === 'agent' && <span className="fl-pill" data-tone="muted">by agent</span>}
        </div>
      )}
      {(chips.length > 0 || chat.archived) && (
        <div className="link-strip">
          {chat.archived && <span className="fl-pill" data-tone="muted">archived</span>}
          {chips.map((b) => (
            <ChipButton
              key={b.text}
              className="badge"
              icon={b.kind === 'pipe' ? 'pipe' : b.kind === 'consult' ? 'ask' : b.kind === 'group' ? 'compare' : 'handoff'}
              title={b.chatId ? 'Open that chat' : 'Compare in All tasks'}
              onPress={() => (b.chatId ? onSelect(b.chatId) : send({ type: 'openTasks' }))}
              onRemove={b.linkId ? () => send({ type: 'unlink', linkId: b.linkId! }) : undefined}
              removeLabel={`Stop: ${b.text}`}
            >
              {b.text}
            </ChipButton>
          ))}
        </div>
      )}
    </>
  );
}

/** "Claude is asking — 2 questions" over the composer while a question waits; Show scrolls to it and focuses its first option. */
function AskingBar({ chat }: { chat: ChatView }) {
  const waiting = chat.items.filter((i): i is Extract<Item, { kind: 'question' }> => i.kind === 'question' && i.state === 'awaiting');
  const first = waiting[0]?.requestId;
  // Only while the card is out of view: over the composer it would cover the card's own last rows.
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const card = first && document.getElementById(`item-${first}`);
    if (!card) return setSeen(false);
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.2 });
    io.observe(card);
    return () => io.disconnect();
  }, [first]);
  if (!waiting.length || seen) return null;
  const n = waiting.reduce((sum, q) => sum + questionGroups(q.fields).length, 0);
  const show = () => {
    const card = document.getElementById(`item-${waiting[0].requestId}`);
    card?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    card?.querySelector<HTMLElement>('.q-opt, input, button')?.focus({ preventScroll: true });
  };
  return (
    <div className="banner asking-bar" role="status">
      <Dot state="needs-you" still />
      <span className="banner-text">
        {agentFace(chat.agent).name} is asking · {n} question{n === 1 ? '' : 's'}
      </span>
      <Button size="sm" onClick={show}>
        Show
      </Button>
    </div>
  );
}

/** The box's own words: what a person would say here. */
function askWords(chat: ChatView): string {
  if (needsYou(chat)) return `Tell ${doer(chat)} something else`;
  if (chat.items.at(-1)?.kind === 'discussion') return 'Ask them something else';
  return PANEL ? 'Ask about this file' : 'Ask for a change';
}

/** "Another chat is waiting: “Report” wants to … · 2 more" over the composer; Show opens that chat, where its card is. */
function ElsewhereBar({ chat, onSelect }: { chat: ChatView; onSelect: Select }) {
  const state = useContext(LiveState);
  const waiting = waitingElsewhere(state, chat.id);
  // On a page of its own the side bar's list says so, with its dot.
  if (!waiting || SINGLE) return null;
  const from = state.chats.find((c) => c.id === waiting.first.chatId);
  const more = waiting.count - 1;
  // A request's title already names its chat (“Report” wants to …); anything else gets the chat's name in front.
  const what = waiting.first.title.startsWith('“') || !from ? waiting.first.title : `${chatName(from)}: ${waiting.first.title}`;
  return (
    <div className="banner elsewhere-bar" role="status">
      <Dot state="needs-you" still />
      <span className="banner-text" title={waiting.first.title}>
        Waiting in another chat: {what}
        {more > 0 ? ` · ${more} more` : ''}
      </span>
      <Button size="sm" onClick={() => onSelect(waiting.first.chatId)}>
        Show
      </Button>
    </div>
  );
}

/** No tab open: one box to say what you want, the agent it goes to, and the latest chats to go back to. */
function Empty({ chats, onSelect }: { chats: ChatView[]; onSelect: Select }) {
  const now = useNow(10_000);
  const { agents, signIn } = useRoster();
  const [chosen, setChosen] = usePersisted<AgentKey | ''>('startAgent', '');
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const recent = recentChats(chats, undefined, 4).sort((a, b) => b.lastActivity - a.lastActivity);
  const signedIn = agents.find((a) => signIn[a] === 'signed-in');
  const agent = agents.find((a) => a === chosen) ?? signedIn ?? agents[0] ?? 'claude';
  useEffect(() => area.current?.focus(), []);
  // The new chat takes this screen's place; still here after a while, it did not start, and the words are kept.
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(false), 5000);
    return () => clearTimeout(t);
  }, [sent]);
  const start = () => {
    if (sent || !text.trim()) return;
    setSent(true);
    send({ type: 'newChat', agent, text });
  };
  return (
    <div className="empty">
      <div className="start">
        <h2>What should we do?</h2>
        <div className="composer">
          <div className="cc-input">
            <textarea
              ref={area}
              value={text}
              rows={2}
              aria-label={`Ask ${agentFace(agent).name}`}
              placeholder={`Build something, or do something on this ${COMPUTER}`}
              onInput={(e) => setText(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                start();
              }}
            />
          </div>
          <div className="composer-bar">
            <Popover
              label="Agent"
              title={`${agentFace(agent).name}: change the agent`}
              buttonClass="fl-btn fl-btn--quiet fl-btn--sm"
              trigger={
                <>
                  {agentFace(agent).name}
                </>
              }
            >
              {(close) => (
                <>
                  {agents.map((a) => (
                    <MenuItem key={a} lead={<AgentMark agent={a} />} label={agentFace(a).name} end={<SignInMark agent={a} />} checked={a === agent} onSelect={() => (close(false), setChosen(a), area.current?.focus())} />
                  ))}
                  <div className="fl-menu__sep" role="separator" />
                  <AddAgentItem close={close} />
                  <MenuItem icon="key" label="Settings…" onSelect={() => (close(false), send({ type: 'openAccounts' }))} />
                </>
              )}
            </Popover>
            <span className="spacer" />
            <IconButton icon="up" label="Send" variant="primary" round onClick={start} disabled={sent || !text.trim()} />
          </div>
        </div>
        {!signedIn && (
          <p className="hint">
            <Button variant="link" onClick={() => send({ type: 'openAccounts' })}>
              Sign in to an agent
            </Button>{' '}
            to start.
          </p>
        )}
        {recent.length > 0 ? (
          <section className="start-list" aria-label="Reopen a chat">
            {recent.map((c) => (
              <button key={c.id} type="button" className="pick-row reopen-row" data-chat={c.id} title={chatTip(c)} onClick={() => onSelect(c.id)}>
                <span className="pick-title">{c.title}</span>
                <span className="pick-label">{age(c.lastActivity, now)}</span>
              </button>
            ))}
          </section>
        ) : (
          <div className="start-list" role="menu" aria-label="Ways to start">
            {starters(agent).map((line) => (
              <MenuItem key={line} label={line} className="start-idea" onSelect={() => (setText(line), area.current?.focus())} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface TranscriptProps {
  chat: ChatView;
  /** For other chats' names, images and shared files; what the transcript reads of it is in `roster`, `conflictKey` and `state.images`. */
  state: AppState;
  roster: string;
  conflicts: FileConflict[];
  conflictKey: string;
  reveal: { id: string; n: number } | null;
  onSelect: Select;
  /** The context rail is shown: "In this chat" moves into it (its slot, #ctx-jump). */
  rail?: boolean;
}

/** Drawn again when this chat, or what it shows of the others, changed: not for every chunk another agent streams. */
const Transcript = memo(
  TranscriptView,
  (a: TranscriptProps, b: TranscriptProps) =>
    a.chat === b.chat &&
    a.roster === b.roster &&
    a.conflictKey === b.conflictKey &&
    a.state.images === b.state.images &&
    a.reveal === b.reveal &&
    a.onSelect === b.onSelect &&
    a.rail === b.rail,
);

/** The ids a notification can reveal an item by (its element is item-<id>). */
function revealIds(i: Item): string[] {
  const ids: unknown[] = [i.kind === 'tool' ? i.id : undefined, (i as { requestId?: string }).requestId, (i as { reviewId?: string }).reviewId, (i as { commandId?: string }).commandId];
  return ids.filter((x): x is string => typeof x === 'string');
}

/**
 * "In this chat": every message of yours, to jump to. A long chat has a thousand; it is drawn again only when
 * that list or the message in view changes, not on every word the agent writes or every lot of earlier
 * messages scrolled in.
 */
const JumpList = memo(function JumpList({ asks, current, onShow }: { asks: { key: string; text: string; label: string }[]; current: string; onShow(key: string): void }) {
  return (
    <nav className="jump-list" aria-label="In this chat">
      <b>In this chat</b>
      {asks.map((a) => (
        <button key={a.key} className="jump-item" title={a.text} aria-current={current === `msg-${a.key}` ? 'true' : undefined} onClick={() => onShow(a.key)}>
          {a.label}
        </button>
      ))}
    </nav>
  );
});

/** Groups drawn in a chat's first frame: the newest, so they show at once however long the chat is. */
const FIRST = 24;
/** Groups shown once that frame is up: a few screens of the newest (a long chat's draw costs per group). */
const WINDOW = 60;
/**
 * Groups added each time you scroll up to the earliest one shown. Fewer than the first window: 120 at once held
 * the page for 60 to 100ms (445ms on a four-times-slower machine) in the middle of a scroll; a third of that is
 * under two frames, and the next lot is asked for as soon as this one is in.
 */
const EARLIER = 40;

function TranscriptView({ chat, state, roster, conflicts, conflictKey, reveal, onSelect, rail }: TranscriptProps) {
  // With the context rail, "In this chat" draws in the rail's slot (§2.34) instead of beside the transcript.
  const [railSlot, setRailSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setRailSlot(rail ? document.getElementById('ctx-jump') : null), [rail]);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // Only the newest groups are in the page; scrolling up to the first one shown brings earlier ones in.
  const [limit, setLimit] = useState(FIRST);
  useEffect(() => {
    stick.current = true;
    setLimit(FIRST);
    // The rest of the first window comes in after the newest are on screen.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => (timer = setTimeout(() => setLimit((n) => Math.max(n, WINDOW)), 0)));
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [chat.id]);
  const { items, approvals } = useMemo(() => {
    const standing = standingError(chat.items);
    return foldApprovals(withoutDiscussionTurns(chat.items).filter((i) => !isToastNotice(i) || i === standing));
  }, [chat.items]);
  // The marked decision card moves on when it is answered: its hint and outline follow.
  useEffect(() => syncDecisionTarget(chat), [chat.items]);
  const groups = useMemo(() => {
    // Keys that stay with their items (common.tsx keyItems), unique in this list.
    const seen = new Set<string>();
    return transcriptGroups(items).map((g) => {
      const first = g.kind === 'steps' ? g.items[0] : g.item;
      let key = String(itemKey(first));
      if (seen.has(key)) key = `${key}:${g.at}`;
      seen.add(key);
      return { ...g, key };
    });
  }, [items]);
  const shownFrom = Math.max(0, groups.length - limit);
  const shown = useMemo(() => foldTurns(shownFrom ? groups.slice(shownFrom) : groups, chat.busy && !needsYou(chat)), [groups, shownFrom, chat]);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  // Keep the reading position when earlier groups come in above it.
  const anchor = useRef<{ height: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (anchor.current) {
      el.scrollTop = anchor.current.top + (el.scrollHeight - anchor.current.height);
      anchor.current = null;
    } else if (stick.current) el.scrollTop = el.scrollHeight;
  });
  // What is in it can grow without this drawing again (a picture arrives, a card opens, the bar over the message box
  // appears): still at the end, it stays at the end.
  const lastTop = useRef(0);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (stick.current && !anchor.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    return () => ro.disconnect();
  }, [shown.length, shownFrom, chat.id]);
  const more = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = more.current;
    if (!el || !box.current) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || !box.current) return;
        anchor.current = { height: box.current.scrollHeight, top: box.current.scrollTop };
        setLimit((n) => n + EARLIER);
      },
      { root: box.current, rootMargin: '400px 0px 0px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shownFrom > 0, chat.id]);
  useEffect(() => {
    if (!reveal) return;
    const at = groups.findIndex((g) => (g.kind === 'steps' ? g.items : g.kind === 'subagent' ? [g.item, ...g.steps] : [g.item]).some((i) => revealIds(i).includes(reveal.id)));
    if (at >= 0 && at < shownFrom) {
      setLimit(groups.length - at + 10);
      return;
    }
    const fold = shown.find((g) => g.kind === 'worked' && at >= 0 && g.groups.includes(groups[at]));
    if (fold?.kind === 'worked' && !unfolded.has(fold.groups[0].key)) {
      setUnfolded(new Set([...unfolded, fold.groups[0].key]));
      return;
    }
    const el = document.getElementById(`item-${reveal.id}`);
    el?.scrollIntoView({ block: 'center' });
    el?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [reveal, shownFrom, unfolded]);
  const lastChanges = items.map((i) => i.kind).lastIndexOf('changes');
  const waiting = new Set(chat.items.flatMap((i) => (i.kind === 'permission' && !i.answer && i.toolCallId ? [i.toolCallId] : [])));
  const waitingKey = [...waiting].join('\n');
  const waitingNow = waitingItems(chat.items).length > 0;

  const asks = useMemo(() => groups.flatMap((g) => (g.kind === 'one' && g.item.kind === 'user' && g.item.text.trim() ? [{ key: g.key, text: g.item.text, at: g.at, label: clip(g.item.text, 60) }] : [])), [groups]);
  const jump = asks.length >= 2;
  const seen = useInView(box, jump ? asks.filter((a) => a.at >= (groups[shownFrom]?.at ?? 0)).map((a) => `msg-${a.key}`) : []);
  // The jump list keeps one handler for the chat's life, so it redraws only when its messages or the one in view change.
  const showNow = useRef<(key: string) => void>(() => {});
  const jumpTo = useCallback((key: string) => showNow.current(key), []);
  const show = (key: string) => {
    if (document.getElementById(`msg-${key}`)) scrollToMessage(key);
    else {
      setLimit(groups.length);
      requestAnimationFrame(() => scrollToMessage(key));
    }
  };
  showNow.current = show;
  const draw = (g: (typeof groups)[number]) =>
    g.kind === 'subagent' ? (
      <SubagentCard key={g.key} chat={chat} item={g.item} steps={g.steps} />
    ) : g.kind === 'steps' ? (
      <Steps key={g.key} tools={g.items} approvals={approvals} waiting={waiting} waitingKey={waitingKey} busy={chat.busy} chatId={chat.id} cwd={chat.cwd} />
    ) : (
      <TranscriptItem
        key={g.key}
        item={g.item}
        chat={chat}
        state={state}
        roster={roster}
        conflicts={conflicts}
        conflictKey={conflictKey}
        onSelect={onSelect}
        canUndo={g.at === lastChanges && !chat.busy}
        live={chat.busy && g.at === items.length - 1}
        msgKey={g.key}
      />
    );
  return (
    <div className="transcript-wrap">
    <div
      className="transcript"
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        // Only going up leaves the end; content growing under it does not.
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 40) stick.current = true;
        else if (el.scrollTop < lastTop.current) stick.current = false;
        lastTop.current = el.scrollTop;
      }}
    >
      {shownFrom > 0 && <div ref={more} className="transcript-more" aria-hidden="true" />}
      {shown.map((g) => {
        if (g.kind !== 'worked') return draw(g);
        const key = g.groups[0].key;
        const open = unfolded.has(key);
        return (
          <Fragment key={`worked-${key}`}>
            <PlainButton className="worked" aria-expanded={open} onClick={() => setUnfolded(open ? new Set([...unfolded].filter((k) => k !== key)) : new Set([...unfolded, key]))}>
              {g.ms ? `Worked for ${shortDuration(g.ms)}` : 'What it did'} <Icon name="forward" size={12} />
            </PlainButton>
            {open && g.groups.map(draw)}
          </Fragment>
        );
      })}
      <QueueList chat={chat} />
      <WorkingRow chat={chat} waiting={waitingNow} />
      {/* Read out what matters, not every streamed word. */}
      <div className="sr" aria-live="polite">
        {waitingNow ? `${agentName(chat.agent)} needs your decision` : chat.busy ? '' : turnsOf(chat) ? `${agentName(chat.agent)} finished` : ''}
      </div>
    </div>
      {jump && railSlot && createPortal(<JumpList asks={asks} current={seen ?? `msg-${asks[0].key}`} onShow={jumpTo} />, railSlot)}
    </div>
  );
}

/** Puts your message at the top of the transcript. */
function scrollToMessage(key: string) {
  document.getElementById(`msg-${key}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

/** The id, of `ids`, of the topmost element showing in `root`: the message you're reading. */
function useInView(root: { current: HTMLElement | null }, ids: string[]): string | undefined {
  const [seen, setSeen] = useState<string | undefined>();
  const key = ids.join(' ');
  useEffect(() => {
    if (!root.current || !ids.length) return;
    const showing = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) showing.add(e.target.id);
          else showing.delete(e.target.id);
        }
        // Showing now, else the last one scrolled past: what you're reading belongs to it.
        const top = root.current!.getBoundingClientRect().top;
        const past = ids.filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= top);
        setSeen(ids.find((id) => showing.has(id)) ?? past.at(-1) ?? ids[0]);
      },
      { root: root.current },
    );
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [key]);
  return seen;
}

/** The lines each file of a turn's changes gained and lost, from the edits accepted in that turn. */
function editCounts(chat: ChatView, changes: Extract<Item, { kind: 'changes' }>): Map<string, { added: number; removed: number }> {
  const counts = new Map<string, { added: number; removed: number }>();
  const at = chat.items.indexOf(changes);
  for (let i = at - 1; i >= 0 && chat.items[i].kind !== 'changes'; i--) {
    const r = chat.items[i];
    if (r.kind !== 'review' || r.state !== 'accepted') continue;
    const file = changes.files.find((f) => f === r.path || relativePath(chat.cwd, f) === relativePath(chat.cwd, r.path));
    if (!file) continue;
    const n = counts.get(file) ?? { added: 0, removed: 0 };
    counts.set(file, { added: n.added + r.added, removed: n.removed + r.removed });
  }
  return counts;
}

/** A changed file's folder within the project, "src/money/", to stand before its name. */
function shortDir(file: string, cwd: string): string {
  const dir = file.slice(0, file.length - basename(file).length);
  return dir.startsWith(cwd) ? dir.slice(cwd.length).replace(/^[\\/]/, '') : dir;
}

const PLAN_STATE: Record<string, string> = { completed: 'done', in_progress: 'working', pending: 'next' };

interface ItemProps {
  item: Item;
  chat: ChatView;
  state: AppState;
  roster: string;
  conflicts: FileConflict[];
  conflictKey: string;
  onSelect: Select;
  canUndo: boolean;
  /** The reply still streams in: it isn't collapsed. */
  live?: boolean;
  /** Its stable key (keyItems), for the "In this chat" list and the sticky copy. */
  msgKey: string;
}

/**
 * One transcript item, drawn again only when it changed (the reducer keeps
 * items that didn't as the same objects), or what it shows of this chat or
 * the others did. While a reply streams, only its last item draws.
 */
const TranscriptItem = memo(
  ItemView,
  (a: ItemProps, b: ItemProps) =>
    a.item === b.item &&
    a.canUndo === b.canUndo &&
    a.msgKey === b.msgKey &&
    a.live === b.live &&
    a.chat.id === b.chat.id &&
    a.chat.label === b.chat.label &&
    a.chat.agent === b.chat.agent &&
    a.chat.cwd === b.chat.cwd &&
    a.chat.busy === b.chat.busy &&
    a.roster === b.roster &&
    a.conflictKey === b.conflictKey &&
    a.state.images === b.state.images &&
    a.onSelect === b.onSelect,
);

function ItemView({ item, chat, state, conflicts, onSelect, canUndo, live, msgKey }: ItemProps) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="user-msg" id={`msg-${msgKey}`} data-stamp="">
          {/* Not a button: it holds Show more and reference buttons (QA F19). */}
          <div className="bubble">
            {item.checkpoint && !chat.busy && (
              <IconButton icon="history" label="Rewind to here" size="sm" muted className="rewind-btn" onClick={() => send({ type: 'rewind', chatId: chat.id, turnId: item.checkpoint })} />
            )}
            <Timestamp stamp={messageStamp(item)} className="msg-when" />
            {item.text && <ClampedText text={item.text} />}
            {item.steered && (
              <span className="fl-pill steered-mark" data-tone="muted" title={`Went into ${agentName(chat.agent)}'s turn while it worked`}>
                sent while working
              </span>
            )}
            <RefList refs={refsOf(item)} cwd={chat.cwd} />
            {item.images.length > 0 && (
              <div className="thumbs">
                {item.images.map((id) => {
                  const img = state.images.find((i) => i.id === id);
                  return img ? <img key={id} src={img.src} alt={img.title} /> : null;
                })}
              </div>
            )}
          </div>
        </div>
      );
    case 'agent':
      return (
        <div className="prose" data-stamp="">
          <div className="msg-tools">
            <Timestamp stamp={messageStamp(item)} className="msg-when" />
            <CopyButton text={item.text} label="Copy reply" />
          </div>
          <Markdown key={chat.id} text={item.text} chatId={chat.id} cwd={chat.cwd} full={live} />
        </div>
      );
    case 'thought':
      return (
        <details className="tl thought">
          <summary>
            Thinking
            <Icon name="chevron" />
          </summary>
          <div className="thought-text">{item.text}</div>
        </details>
      );
    case 'tool':
      return null; // Rendered in Steps.
    case 'plan':
      return (
        <ol className="msg-card plan-steps" aria-label={`Plan: ${item.entries.filter((e) => e.status === 'completed').length} of ${item.entries.length} done`}>
          {item.entries.map((e, i) => {
            const s = PLAN_STATE[e.status] ?? 'next';
            return (
              <li key={i} data-state={s}>
                {s === 'done' ? <Icon name="check" /> : <Dot state={s} still={!chat.busy} />}
                <span className="step-title">{e.content}</span>
              </li>
            );
          })}
        </ol>
      );
    case 'permission':
      return <PermissionCard item={item} chat={chat} />;
    case 'review':
      return <Review item={item} chat={chat} state={state} conflicts={conflicts} />;
    case 'command':
      return <Command item={item} chat={chat} />;
    case 'notice':
      return (
        <div className="msg-card notice" data-stop={item.tone === 'error' && item.actions?.length && item.text.length < 60 ? '' : undefined}>
          <Banner
            tone={item.tone === 'error' ? 'error' : undefined}
            actions={item.actions?.map((a, n) => (
              <Button key={a.label} variant={n === 0 ? 'primary' : 'quiet'} onClick={() => send({ type: 'notice', chatId: chat.id, action: a })}>
                {a.label}
              </Button>
            ))}
          >
            <div className="notice-say">{item.text}</div>
            {item.detail && <NoticeDetail item={item} />}
          </Banner>
        </div>
      );
    case 'changes': {
      const counts = editCounts(chat, item);
      return (
        <Card size="sm" className="msg-card changes" data-muted={item.undone ? '' : undefined}>
          <CardHead title={item.undone ? 'Turn undone' : `${item.files.length} file${item.files.length === 1 ? '' : 's'} changed`}>
            {!item.undone && (
              <span className="changes-acts">
                {canUndo && (
                  <Button variant="quiet" title="Undo this turn" onClick={() => send({ type: 'undo', chatId: chat.id, turnId: item.turnId })}>
                    Undo
                  </Button>
                )}
                <Button variant={canUndo ? 'primary' : 'secondary'} title="See every change" onClick={() => send({ type: 'viewChanges', chatId: chat.id, ...(window.innerWidth >= REVIEW_MIN ? { here: true as const } : {}) })}>
                  Review
                </Button>
              </span>
            )}
          </CardHead>
          <div className="changes-files">
            {item.files.map((f) => (
              <PlainButton key={f} className="changes-file" title={f} onClick={() => send({ type: 'openFile', path: f })}>
                <span className="changes-name">
                  <span className="changes-dir">{shortDir(f, chat.cwd)}</span>
                  {basename(f)}
                </span>
                {counts.has(f) && <Stats item={counts.get(f)!} />}
              </PlainButton>
            ))}
          </div>
        </Card>
      );
    }
    case 'link':
      return <LinkView item={item} chat={chat} state={state} onSelect={onSelect} />;
    case 'bridge':
      return <BridgeView item={item} chat={chat} state={state} />;
    case 'question':
      return <QuestionCard item={item} chat={chat} />;
    case 'discussion':
      return <DiscussionCard item={item} chat={chat} />;
  }
}

function NoticeDetail({ item }: { item: NoticeItem }) {
  if (item.detailKind === 'code') return <code className="notice-detail">{item.detail}</code>;
  // Prose (an agent's words, a hint) in the body font; `backticks` are its code spans.
  return <p className="notice-detail">{item.detail?.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</p>;
}

const LINK_HEAD: Record<LinkItem['role'], (label: string) => string> = {
  asked: (l) => `Asked ${l}`,
  reply: (l) => `${l} replied`,
  consulted: (l) => `Asked by ${l}`,
  'handoff-from': (l) => `Continues ${l}`,
  'handoff-to': (l) => `Handed off to ${l}`,
  'piped-in': (l) => `From ${l}`,
  'piped-out': (l) => `Sent to ${l}`,
};
const LINK_ICON = { asked: 'ask', reply: 'ask', consulted: 'ask', 'handoff-from': 'handoff', 'handoff-to': 'handoff', 'piped-in': 'pipe', 'piped-out': 'pipe' } as const;
/** Words the other agent wrote read as its prose; words sent to it read as a quote. */
const LINK_PROSE = new Set<LinkItem['role']>(['reply', 'handoff-from', 'piped-in', 'consulted']);

/** A message that crossed between two chats, with the other agent's face and a way there. */
function LinkView({ item, chat, state, onSelect }: { item: LinkItem; chat: ChatView; state: AppState; onSelect: Select }) {
  const other = state.chats.find((c) => c.id === item.chatId);
  const long = item.text.length > 700 || item.text.split('\n').length > 12;
  const [expanded, setExpanded] = useState(!long);
  // A hand-off names the chat it went to (or came from) by its topic, like the header chips; "<topic> · Agent" is its tooltip.
  const name = item.role.startsWith('handoff') && other ? other.title : agentName(item.agent);
  const head = LINK_HEAD[item.role](name);
  return (
    <section className="link-card" data-role={item.role} aria-label={head} data-stamp="">
      <div className="link-head">
        <Icon name={LINK_ICON[item.role]} />
        <span className="link-title" title={other ? chatTip(other) : agentName(item.agent)}>
          {head}
        </span>
        {item.by === 'agent' && <span className="link-by">by the agent</span>}
        <span className="spacer" />
        <Timestamp stamp={messageStamp(item)} />
        {other && other.id !== chat.id && (
          <Button variant="quiet" size="sm" onClick={() => onSelect(other.id)}>
            Open <Icon name="open" />
          </Button>
        )}
      </div>
      {item.text && (
        <div className={`link-body ${expanded ? '' : 'clamped'}`}>
          {LINK_PROSE.has(item.role) ? <Markdown text={item.text} chatId={chat.id} cwd={chat.cwd} full /> : <div className="quote">{item.text}</div>}
        </div>
      )}
      {(long || item.role === 'reply') && (
        <div className="actions">
          {item.role === 'reply' && (
            <Button icon="send" size="sm" disabled={!other} title={other ? `Give this answer to ${agentName(chat.agent)} in ${chatRef(chat)} as a message` : 'That chat is gone'} onClick={() => send({ type: 'forward', fromChatId: item.chatId, toChatId: chat.id })}>
              Send to {agentName(chat.agent)}
            </Button>
          )}
          {long && (
            <Button variant="quiet" size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? 'Show less' : 'Show all'}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

/** An agent asks to reach another agent or chat through the FriedLiver tools: a decision. */
function BridgeView({ item, chat, state }: { item: BridgeItem; chat: ChatView; state: AppState }) {
  const title = bridgeTitle(state, chat, item);
  if (item.state !== 'awaiting') {
    return (
      <div className="answered">
        <Icon name={item.state === 'allowed' ? 'check' : 'close'} /> {title}{' '}
        <span className="hint">
          · {item.expired ? EXPIRED : item.state === 'allowed' ? 'allowed' : 'denied'}
          {item.auto ? ` · ${item.auto}` : ''}
        </span>
      </div>
    );
  }
  return <WaitingCard item={item} chat={chat} state={state} />;
}

function Stats({ item }: { item: { added: number; removed: number } }) {
  return (
    <span className="stats">
      <span className="plus">+{item.added}</span> <span className="minus">−{item.removed}</span>
    </span>
  );
}

/** "also in <that chat's topic>" when another open chat changed the same file. */
function ConflictChip({ item, chat, state, conflicts }: { item: ReviewItem; chat: ChatView; state: AppState; conflicts: FileConflict[] }) {
  const file = relativePath(chat.cwd, item.path);
  const hit = conflicts.find((f) => f.file === file);
  if (!hit) return null;
  const others = hit.chats.filter((id) => id !== chat.id).flatMap((id) => {
    const other = state.chats.find((c) => c.id === id);
    return other ? [chatName(other)] : [];
  });
  return (
    <span className="fl-pill" data-tone="warn" title={`${file} is changed in ${others.join(', ')} too: they clash when merged`}>
      <Icon name="diff" />
      also in {others.join(', ')}
    </span>
  );
}

function Review({ item, chat, state, conflicts }: { item: ReviewItem; chat: ChatView; state: AppState; conflicts: FileConflict[] }) {
  const name = basename(item.path);
  if (item.state !== 'pending') {
    return (
      <div className="answered">
        <Icon name={item.expired ? 'clock' : item.state === 'accepted' ? 'check' : 'close'} /> {item.expired ? 'Edit to' : item.state === 'accepted' ? 'Accepted edit to' : 'Rejected edit to'}{' '}
        <Button variant="link" title={item.path} onClick={() => send({ type: 'openFile', path: item.path })}>
          {name}
        </Button>{' '}
        <Stats item={item} />
        {item.expired && <span className="hint">· {EXPIRED}</span>}
        {item.auto && <span className="hint">· {item.auto}</span>}
        <ConflictChip item={item} chat={chat} state={state} conflicts={conflicts} />
      </div>
    );
  }
  return (
    <>
      <WaitingCard item={item} chat={chat} />
      <ConflictChip item={item} chat={chat} state={state} conflicts={conflicts} />
    </>
  );
}

const COMMAND_STATE: Record<CommandItem['state'], string> = { awaiting: 'needs-you', running: 'working', denied: 'idle', exited: 'done' };

function Command({ item, chat }: { item: CommandItem; chat: ChatView }) {
  if (item.state === 'awaiting') return <WaitingCard item={item} chat={chat} />;
  const failed = item.state === 'exited' && item.exitCode !== 0;
  const meta =
    item.expired
      ? EXPIRED
      : item.state === 'denied'
      ? 'denied'
      : item.state === 'running'
        ? 'running…'
        : `exit ${item.exitCode ?? '?'}${item.durationMs !== undefined ? ` · ${formatDuration(item.durationMs)}` : ''}`;
  return (
    <section className="command" id={`item-${item.commandId}`} data-failed={failed ? '' : undefined}>
      <div className="command-head">
        <Dot state={failed ? 'error' : COMMAND_STATE[item.state]} />
        <code className="command-line" title={item.commandLine}>
          <span className="prompt">$ </span>
          {shortCommand(item.commandLine, 200)}
        </code>
        {item.auto && <span className="fl-pill" data-tone="muted" title="Ran without asking">{item.auto}</span>}
        <span className="hint">{meta}</span>
      </div>
      {item.output && <pre className="output">{item.output}</pre>}
    </section>
  );
}

/** The /discuss mention chip's words: "Which @gpt-5.6?", "No agent or model @opsu". */
const fixTitle = (p: MentionProblem): string => (p.kind === 'ambiguous' ? `Which @${p.mention.word}?` : `No agent or model @${p.mention.word}`);

/** What the picker offers to settle it: the models it could mean, the nearest names, or everything when nothing is near. */
function fixChoices(p: MentionProblem, catalog: ReturnType<typeof modelCatalog>, agents: readonly AgentKey[]): Choice[] {
  const list = p.kind === 'ambiguous' ? p.options : p.suggestions;
  return list.length ? list : mentionSuggestions('', catalog, agents);
}

/** Drafts kept per chat across reloads of the view: text only, the newest few chats. */
const MAX_DRAFTS = 30;

function Composer({
  chat,
  attachments,
  setAttachments,
  refs,
  setRefs,
  focusTick,
  found,
  linked,
  onSelect,
}: {
  linked: ChatView[];
  /** Open another chat (a decision waiting there). */
  onSelect: Select;
  chat: ChatView;
  attachments: Attachment[];
  setAttachments(fn: (a: Attachment[]) => Attachment[]): void;
  refs: CodeRef[];
  setRefs(fn: (r: CodeRef[]) => CodeRef[]): void;
  focusTick: number;
  /** Files the host found for the "#" picker. */
  found: { query: string; files: string[] } | null;
}) {
  const [drafts, setDrafts] = usePersisted<Record<string, string>>('drafts', {});
  const [text, setTextState] = useState(drafts[chat.id] ?? '');
  const [caret, setCaret] = useState(0);
  // The banners over the composer: their height is room at the transcript's foot (--banners-h), so they never
  // cover the last card's own Allow button (a tester's -22 run: "Edits waiting" covered it).
  const bannersRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bannersRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const set = () => root.style.setProperty('--banners-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    const ro = new ResizeObserver(set);
    ro.observe(el);
    set();
    return () => (ro.disconnect(), void root.style.removeProperty('--banners-h'));
  }, []);
  const [pick, setPick] = useState(0);
  const [shut, setShut] = useState(false);
  /** The /discuss mention the picker is settling (its chip pressed, or Send pressed while it was unsettled). */
  const [fixing, setFixing] = useState(false);
  // Tab and Shift+Tab are the decision's scope and the mode while you type (as in Claude Code), so the box would be a
  // keyboard trap (WCAG 2.1.2). Ctrl+M (macOS: Ctrl+Shift+M), VS Code's own "Toggle Tab Key Moves Focus", hands
  // Tab back to the browser until pressed again.
  const [tabMoves, setTabMoves] = useState(false);
  const tabMovesNow = useRef(false);
  tabMovesNow.current = tabMoves;
  const area = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  useEffect(() => area.current?.focus(), [chat.id, focusTick]);

  const setText = (value: string) => {
    setTextState(value);
    const rest = Object.fromEntries(Object.entries(drafts).filter(([id]) => id !== chat.id).slice(-(MAX_DRAFTS - 1)));
    setDrafts(value ? { ...rest, [chat.id]: value } : rest);
  };

  // "@" at the very start picks an agent to ask; the answer comes back into this chat.
  const query = shut ? null : mentionQuery(text, caret);
  const shownAgents = useRoster().agents;
  const mentions = query === null ? [] : mentionOptions(query, shownAgents);
  // "/" at the very start picks one of the agent's own commands, or one of FriedLiver's.
  const state = useContext(LiveState);
  const agentCommands = chat.session?.commands ?? [];
  const commands = slashMenu(agentCommands);
  const slash = shut ? null : slashQuery(text, caret);
  const slashes = slash === null ? [] : slashOptions(commands, slash);
  // After /discuss, an @ anywhere picks an agent or one of the models it reported; the same list settles the mentions.
  const defaults = useAgentDefaults();
  const catalog = useMemo(() => modelCatalog(defaults, state.chats), [defaults, state.chats]);
  const plan = /^\s*\/discuss\b/i.test(text) ? parseDiscuss(text, { agent: chat.agent, model: currentModel(chat.session) }, catalog) : null;
  const problem: MentionProblem | undefined = plan && plan !== 'incomplete' ? plan.problems[0] : undefined;
  const discussAt = shut ? null : discussMentionAt(text, caret);
  const fixes = problem && fixing && !shut ? fixChoices(problem, catalog, shownAgents) : [];
  const models = fixes.length ? fixes : discussAt ? mentionSuggestions(discussAt.query, catalog, shownAgents) : [];
  const at = fixes.length ? problem!.mention : discussAt;
  const menu: { key: string; title: string; label: string; agent?: (typeof mentions)[number]['agent']; group?: string; head?: boolean; full?: string; choose(): void }[] = models.length
    ? models.map((o) => ({
        key: `${o.agent}-${o.model ?? ''}`,
        title: o.name,
        label: `@${o.insert}`,
        agent: o.agent,
        group: o.agent,
        head: !o.model,
        full: o.label,
        choose: () => {
          setFixing(false);
          insert(applyDiscussMention(text, at!, o.insert));
        },
      }))
    : mentions.length
      ? mentions.map((o) => ({ key: o.agent, title: o.name, label: `@${o.insert}`, agent: o.agent, choose: () => insert(applyMention(text, o)) }))
      : query !== null
        ? // No agent by that name: the way to add one.
          [{ key: 'add-agent', title: 'Add an agent…', label: query ? `No agent called @${query}` : 'Any ACP agent', choose: () => send({ type: 'addAgent' }) }]
        : slashes.map((c) => ({ key: c.name, title: commandLabel(c), label: c.description, choose: () => insert({ text: `/${c.name} `, caret: c.name.length + 2 }) }));
  // "#" names a workspace file; the agent gets it as a file, not only as words.
  const hash = shut || mentions.length || slashes.length || models.length ? null : hashQuery(text, caret);
  const asked = useRef('');
  useEffect(() => {
    if (!hash || asked.current === hash.query) return;
    const timer = setTimeout(() => {
      asked.current = hash.query;
      send({ type: 'findFiles', chatId: chat.id, query: hash.query });
    }, 120);
    return () => clearTimeout(timer);
  }, [hash?.query]);
  if (hash && found && found.query === hash.query) {
    for (const f of found.files) menu.push({ key: f, title: f.split('/').pop() ?? f, label: f, choose: () => insert(applyFile(text, hash, f)) });
  }
  const picking = menu.length > 0;
  const picked = menu[Math.min(pick, menu.length - 1)];
  const asking = mentionedAgent(text);
  const question = parseMention(text);
  const hint = (tabMoves ? `Tab moves focus · ${TAB_FOCUS_KEY} turns it off` : undefined) ?? commands.find((c) => c.hint && text === `/${c.name} `)?.hint ?? (chat.busy && text.trim() ? 'Sends after this turn · Esc stops' : undefined) ;

  const reset = () => {
    setText('');
    setCaret(0);
    setAttachments(() => []);
    setRefs(() => []);
  };
  const withRefs = refs.length ? { refs } : {};
  const empty = !text.trim() && attachments.length === 0 && refs.length === 0;
  const submit = () => {
    if (asking) {
      if (!question) return;
      // Images go with an ordinary message; the host reads the leading @ there too.
      if (attachments.length || refs.length) {
        sentAt.set(chat.id, Date.now());
        send({ type: 'send', chatId: chat.id, text: text.trim(), images: attachments, ...withRefs });
      }
      else send({ type: 'consult', chatId: chat.id, agent: question.agent, text: question.text });
      reset();
      return;
    }
    if (empty) return;
    const action = slashAction(text, chat, state.chats, agentCommands, catalog);
    if (action === 'incomplete') {
      // A /discuss mention to settle: the picker opens on it.
      if (problem) {
        setShut(false);
        setFixing(true);
      }
      return;
    }
    if (action) {
      send(action);
      reset();
      return;
    }
    // While the agent works, the message waits in the queue and goes when the turn ends.
    sentAt.set(chat.id, Date.now());
    send({ type: 'send', chatId: chat.id, text: text.trim(), images: attachments, ...withRefs });
    reset();
  };
  function insert(next: { text: string; caret: number }) {
    // Write the field now, not on the next render, so keys typed right after land after the choice.
    if (area.current) {
      area.current.value = next.text;
      area.current.setSelectionRange(next.caret, next.caret);
    }
    setText(next.text);
    setCaret(next.caret);
  }
  const track = (el: HTMLTextAreaElement) => setCaret(el.selectionStart ?? el.value.length);
  const lastSent = () => [...chat.items].reverse().find((i): i is Extract<Item, { kind: 'user' }> => i.kind === 'user' && !!i.text)?.text;
  const cycle = () => {
    const next = nextInCycle(chat.approval ?? 'ask', chat.session);
    send('plan' in next ? { type: 'plan', chatId: chat.id, on: true } : { type: 'approval', chatId: chat.id, level: next.approval });
  };

  // The waiting decision's keys work from anywhere in the view, not only the message box.
  const live = useRef(chat);
  live.current = chat;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The box handles its own keys; other fields keep theirs.
      if (e.defaultPrevented || isTyping(e.target)) return;
      // A focused control does what it says: Enter or Space on Deny denies (it used to approve), and Tab moves
      // on from it (it used to change the scope, so the view was a keyboard trap). The keys still work from
      // the page itself, and Tab never once Ctrl+M has handed it back.
      if ((e.key === 'Tab' && tabMovesNow.current) || ownKey(e)) return;
      decisionKey(e, live.current, true);
    };
    // Enter let go anywhere (the message box included) ends a hold that hasn't finished.
    const onUp = (e: KeyboardEvent) => decisionKeyUp(e, live.current);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  const addFiles = (files: File[]) => {
    for (const file of files) {
      if (!IMAGE_TYPES.test(file.type) || file.size > MAX_IMAGE_BYTES) continue;
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result);
        setAttachments((list) => [...list, { name: file.name || 'pasted image', mimeType: file.type, data: url.slice(url.indexOf(',') + 1) }].slice(0, 10));
      };
      reader.readAsDataURL(file);
    }
  };

  const canSend = asking ? !!question : !empty;
  const [micHint, setMicHint] = useState(false);
  /** Why the mic can't listen (no microphone, permission off, no dictation here): shown under the box until dismissed. */
  const [micProblem, setMicProblem] = useState<MicProblem | null>(null);
  // An image you removed, for Undo; the image you are looking at.
  const [removed, setRemoved] = useState<{ a: Attachment; at: number } | null>(null);
  const [preview, setPreview] = useState<Attachment | null>(null);
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(() => setRemoved(null), 6000);
    return () => clearTimeout(t);
  }, [removed]);
  // Registered at once (a layout effect), so an Esc pressed right after opening closes it.
  useLayoutEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.preventDefault(), e.stopPropagation(), setPreview(null), area.current?.focus());
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [preview]);
  // The mic: what the host's helper hears goes into the box at the caret, each partial replacing the last.
  const [mic, setMic] = useState<DictationState>('idle');
  const spoken = useRef<Segment | null>(null);
  // The input's loudness, for the visualizer; a ref, so 30 levels a second don't redraw the composer.
  const level = useRef({ level: 0, at: 0 });
  const latestInsert = useRef(insert);
  latestInsert.current = insert;
  const dictate = (on: boolean) => {
    if (on) {
      const el = area.current;
      const start = el?.selectionStart ?? text.length;
      spoken.current = { start, len: (el?.selectionEnd ?? start) - start };
      setMicHint(false);
      setMicProblem(null);
      setMic('listening');
      el?.focus();
    } else {
      setMic((m) => (m === 'idle' ? m : 'stopping'));
    }
    send({ type: 'dictate', chatId: chat.id, on });
  };
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const m = e.data as HostMessage;
      if (m?.type !== 'dictation' || m.chatId !== chat.id) return;
      if ('level' in m) {
        if (typeof m.level === 'number' && Number.isFinite(m.level)) level.current = { level: Math.min(1, Math.max(0, m.level)), at: performance.now() };
        return;
      }
      if ('text' in m) {
        if (!spoken.current) return;
        const next = spliceDictation(area.current?.value ?? '', spoken.current, m.text, m.final, LIMITS.text);
        spoken.current = next.seg;
        latestInsert.current(next);
        return;
      }
      if ('problem' in m) {
        setMicProblem(m.problem);
        return;
      }
      if (m.state === 'idle' || m.state === 'fallback') spoken.current = null;
      setMic(m.state === 'fallback' ? 'idle' : m.state);
      if (m.state === 'fallback') setMicHint(true);
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      // Another chat, or the view closed: the helper stops.
      if (spoken.current) send({ type: 'dictate', chatId: chat.id, on: false });
    };
  }, [chat.id]);
  useEffect(() => {
    if (mic !== 'listening') return;
    // Esc stops listening (before the box's own Esc, which would stop the agent's turn).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      dictate(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mic]);
  const [openMenu, setMenu] = useState<ComposerMenu>(null);
  const closeMenu = useCallback(() => {
    setMenu(null);
    area.current?.focus();
  }, []);
  useEffect(() => {
    if (!openMenu || openMenu === 'agents') return;
    // A click outside the menu and its buttons closes it.
    const outside = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!t.closest?.('.cc-menu, .cc-pill, .cc-mode, .cc-slash-btn')) setMenu(null);
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [openMenu]);
  const samples = usageSamples(chat);
  const queueing = chat.busy && !needsYou(chat) && !asking;
  // Busy with nothing typed: the send button stops the turn, as in Claude Code.
  const stopping = chat.busy && !needsYou(chat) && !asking && empty;
  const override = agentOverride(chat.approval ?? 'ask', chat.session);
  return (
    <div className="composer-dock">
      <div className="composer-col">
        {chat.items.length === 0 && !text && (
          <div className="starters" role="group" aria-label="Ways to start">
            {starters(chat.agent).map((line) => (
              <button key={line} type="button" className="starter" onClick={() => insert({ text: line, caret: line.length })}>
                {line}
              </button>
            ))}
          </div>
        )}
        <div className="banners" ref={bannersRef}>
          <AskingBar chat={chat} />
          <ElsewhereBar chat={chat} onSelect={onSelect} />
          {removed && (
            <div className="banner" role="status">
              <span className="banner-text">Removed {removed.a.name}</span>
              <Button size="sm" onClick={() => {
                  setAttachments((list) => [...list.slice(0, removed.at), removed.a, ...list.slice(removed.at)].slice(0, 10));
                  setRemoved(null);
                }}>
                Undo
              </Button>
            </div>
          )}
          <EditsBar chat={chat} />
          <RunningAgents chat={chat} />
          {micProblem && (
            <div className="banner mic-problem" role="alert" data-problem={micProblem.kind}>
              <span className="banner-text">
                <b>{micProblem.title}</b> {micProblem.detail}
              </span>
              {micProblem.settings && (
                <Button size="sm" onClick={() => send({ type: 'micSettings' })}>
                  Microphone settings
                </Button>
              )}
              <Button
                size="sm"
                variant="quiet"
                onClick={() => {
                  setMicProblem(null);
                  area.current?.focus();
                }}
              >
                Type instead
              </Button>
            </div>
          )}
          {micHint && DICTATE_HINT && (
            <div className="banner mic-hint" role="status">
              <span className="banner-text">{DICTATE_HINT}</span>
              <a href="#" onClick={(e) => (e.preventDefault(), send({ type: 'dictationSettings' }))}>
                Dictation settings
              </a>
            </div>
          )}
        </div>
        <div
          className="composer"
          data-mode={override ? 'full' : currentMode(chat)}
          data-menu={openMenu ?? undefined}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            const files = Array.from(e.dataTransfer?.files ?? []);
            if (files.length) {
              e.preventDefault();
              addFiles(files);
            }
          }}
        >
          {picking && (
            <div
              className="cc-menu cc-typeahead mention-menu"
              id={listId}
              role="listbox"
              aria-label={fixes.length ? fixTitle(problem!) : models.length ? 'Agents and models' : mentions.length ? 'Ask an agent' : slashes.length ? 'Commands' : 'Files'}
            >
              {fixes.length > 0 && <div className="cc-menu-sub">{fixTitle(problem!)}</div>}
              {menu.map((o, i) => (
                <Fragment key={o.key}>
                  {/* /discuss suggestions come grouped by agent: led by the agent's own row, else under its logo and name. */}
                  {o.group &&
                    o.group !== menu[i - 1]?.group &&
                    (o.head ? (
                      i > 0 && <div className="cc-divider" role="presentation" />
                    ) : (
                      <div className="cc-menu-sub" aria-hidden="true">
                        <Glyph agent={o.agent!} size="sm" /> {agentFace(o.agent!).name}
                      </div>
                    ))}
                  <div
                    id={`${listId}-${o.key}`}
                    role="option"
                    className="cc-item pick-row"
                    aria-selected={o === picked}
                    aria-label={o.full}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      o.choose();
                    }}
                    onMouseMove={() => setPick(menu.indexOf(o))}
                  >
                    {o.agent && <Glyph agent={o.agent} size="sm" />}
                    <span className="cc-item-name">{o.title}</span>
                    <span className="cc-item-value">{o.label}</span>
                  </div>
                </Fragment>
              ))}
              {slashes.length > 0 && !agentCommands.length && !chat.session?.live && (
                <div className="cc-item pick-row" aria-disabled="true">
                  <span className="cc-item-value">Agent is starting…</span>
                </div>
              )}
            </div>
          )}
          {(attachments.length > 0 || refs.length > 0 || problem) && (
            <div className="cc-chips" data-over={attachments.length > 3 ? '' : undefined}>
              {problem && (
                <ChipButton
                  icon={problem.kind === 'ambiguous' ? 'model' : 'alert'}
                  tone={problem.kind === 'ambiguous' ? 'warn' : 'error'}
                  title={problem.kind === 'ambiguous' ? 'Pick which one' : 'Pick an agent or model'}
                  onPress={() => {
                    setShut(false);
                    setFixing(true);
                    area.current?.focus();
                  }}
                  onRemove={() => insert({ text: text.slice(0, problem.mention.at) + text.slice(problem.mention.end).replace(/^ /, ''), caret: problem.mention.at })}
                  removeLabel={`Remove @${problem.mention.word}`}
                >
                  {fixTitle(problem)}
                </ChipButton>
              )}
              {attachments.length > 3 && <span className="cc-chips-count">{attachments.length} images</span>}
              {attachments.map((a, i) => (
                <AttachmentChip
                  key={i}
                  a={a}
                  onPreview={() => setPreview(a)}
                  onRemove={() => {
                    setAttachments((list) => list.filter((_, n) => n !== i));
                    setRemoved({ a, at: i });
                  }}
                />
              ))}
              {refs.map((r) => (
                <RefChip key={`${r.path}:${r.startLine}-${r.endLine}`} codeRef={r} cwd={chat.cwd} onRemove={() => setRefs((list) => list.filter((x) => !sameRef(x, r)))} />
              ))}
            </div>
          )}
          <div className="cc-input">
            <textarea
              ref={area}
              value={text}
              rows={1}
              aria-label={`Message ${agentName(chat.agent)}`}
              aria-description={`Shift+Tab changes the mode; while a request waits, Tab changes its scope. ${TAB_FOCUS_KEY} makes Tab move focus.`}
              aria-keyshortcuts={TAB_FOCUS_KEY.replace('Ctrl', 'Control')}
              aria-autocomplete="list"
              aria-controls={picking ? listId : undefined}
              aria-activedescendant={picking && picked ? `${listId}-${picked.key}` : undefined}
              placeholder={chat.session?.starting && !chat.busy ? 'Starting…' : chat.items.length ? askWords(chat) : `Build something, or do something on this ${COMPUTER}`}
              onInput={(e) => {
                // Typing takes the box back from the mic.
                if (spoken.current) {
                  spoken.current = null;
                  dictate(false);
                }
                setText(e.currentTarget.value);
                track(e.currentTarget);
                setShut(false);
                setFixing(false);
                setPick(0);
                composerActive();
              }}
              onKeyUp={(e) => !['ArrowUp', 'ArrowDown'].includes(e.key) && track(e.currentTarget)}
              onClick={(e) => track(e.currentTarget)}
              onBlur={() => setShut(true)}
              onFocus={() => {
                setShut(false);
                composerActive();
              }}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData?.items ?? [])
                  .filter((i) => i.kind === 'file')
                  .map((i) => i.getAsFile())
                  .filter((f): f is File => f !== null && f.type.startsWith('image/'));
                if (files.length) {
                  e.preventDefault();
                  addFiles(files);
                }
              }}
              onKeyDown={(e) => {
                if (picking && picked) {
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    setPick((p) => (Math.min(p, menu.length - 1) + (e.key === 'ArrowDown' ? 1 : menu.length - 1)) % menu.length);
                    return;
                  }
                  if ((e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) || e.key === 'Tab') {
                    e.preventDefault();
                    picked.choose();
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setShut(true);
                    return;
                  }
                }
                if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'm' && e.shiftKey === MAC) {
                  e.preventDefault();
                  setTabMoves((on) => !on);
                  return;
                }
                // Tab moves focus: the browser's own Tab, before any shortcut can take it.
                if (tabMoves && e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) return;
                if (decisionKey(e.nativeEvent, chat, !text.trim())) return;
                if (e.key === 'Tab' && e.shiftKey) {
                  // Shift+Tab, as in Claude Code: Ask → Auto-accept edits → Plan.
                  e.preventDefault();
                  cycle();
                  return;
                }
                if (e.key === 'Escape' && !text && chat.busy) {
                  e.preventDefault();
                  send({ type: 'stop', chatId: chat.id });
                  return;
                }
                if (e.key === 'ArrowUp' && !text) {
                  const last = lastSent();
                  if (last) {
                    e.preventDefault();
                    insert({ text: last, caret: last.length });
                  }
                  return;
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
          </div>
          {openMenu === 'model' && <ModelMenu chat={chat} close={closeMenu} discuss={() => insert({ text: `/discuss ${text}`, caret: 9 + text.length })} />}
          {openMenu === 'modes' && <ModesMenu chat={chat} close={closeMenu} />}
          {openMenu === 'add' && (
            <AddMenu
              chat={chat}
              close={closeMenu}
              mention={() => insert({ text: `${text}${text && !/\s$/.test(text) ? ' ' : ''}#`, caret: text.length + (text && !/\s$/.test(text) ? 2 : 1) })}
            />
          )}
          <div className="composer-bar">
            <button type="button" className="cc-icon-btn cc-slash-btn" aria-label="Add" title="Add. Type / for commands" onClick={() => setMenu('add')}>
              <Icon name="plus" />
            </button>
            <ComposerPills chat={chat} linked={linked} samples={samples} open={setMenu} />
            <ModeButton chat={chat} open={setMenu} />
            {asking && (
              <span className="composer-hint composer-agent">
                <Glyph agent={asking} size="sm" /> {agentFace(asking).name} · reply comes back here
              </span>
            )}
            {hint && <span className="composer-hint">{hint}</span>}
            <span className="spacer" />
            {!MAC && <IconButton icon="mic" label="Talk to Maya" muted title="Talk to Maya" onClick={() => send({ type: 'talk' })} />}
            {MAC && (
              <button
                type="button"
                className="cc-icon-btn cc-mic mic-btn"
                data-state={mic === 'idle' ? undefined : mic}
                aria-pressed={mic !== 'idle'}
                aria-label={mic === 'idle' ? 'Dictate' : 'Stop dictating'}
                title={mic === 'listening' ? 'Listening… click to stop' : mic === 'stopping' ? 'Finishing…' : 'Dictate'}
                onClick={() => dictate(mic === 'idle')}
              >
                <Icon name="mic" />
                {mic === 'listening' && <MicVisualizer level={level} />}
              </button>
            )}
            <button
              className="primary send-btn"
              onClick={stopping ? () => send({ type: 'stop', chatId: chat.id }) : submit}
              disabled={!stopping && !canSend}
              data-stop={stopping ? '' : undefined}
              aria-label={stopping ? 'Stop' : asking ? `Ask ${agentFace(asking).name}` : queueing ? 'Queue' : 'Send'}
              title={stopping ? 'Stop (Esc in an empty message box)' : asking ? `Ask ${agentFace(asking).name}` : queueing ? `Sends while ${agentName(chat.agent)} works: into this turn, or when it ends (friedliver.agents.whileWorking)` : 'Send (Enter)'}
            >
              <Icon name={stopping ? 'stop' : asking ? 'ask' : queueing ? 'queue' : 'up'} />
            </button>
          </div>
        </div>
      </div>
      {openMenu === 'agents' && <AgentMap chat={chat} linked={linked} close={closeMenu} />}
      {preview && (
        <div className="cc-overlay image-preview" role="dialog" aria-modal="true" aria-label={`Preview of ${preview.name}`} onMouseDown={() => setPreview(null)}>
          <img src={`data:${preview.mimeType};base64,${preview.data}`} alt={preview.name} />
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

/** When a message was sent from this view, per chat, until the host says its turn began: "Working…" shows at once. */
const sentAt = new Map<string, number>();

/** "Working…" from the moment a message is sent, with the step in flight named once it runs past a second. */
function WorkingRow({ chat, waiting }: { chat: ChatView; waiting: boolean }) {
  const now = useNow(chat.busy || sentAt.has(chat.id) ? 500 : 60_000);
  if (chat.busy) sentAt.delete(chat.id);
  const line = workingLine(chat, now, sentAt.get(chat.id), waiting);
  // A plan just above says it already: its step turns.
  const last = chat.items.at(-1);
  if (!line || (last?.kind === 'plan' && last.entries.some((e) => e.status === 'in_progress'))) return null;
  return (
    <div className="working" role="status" data-working="">
      <span className="spinner" aria-hidden="true" /> {line}
    </div>
  );
}
