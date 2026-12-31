// The composer's bottom-row menus: Add, the agent (and its model), how much it does alone, and the
// Agent map. Each opens above the composer (the map is a modal); Esc closes.
import { memo, type ComponentProps, type ReactNode } from 'react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SignInState } from '../shared/accounts';
import type { Attachment } from '../shared/messages';
import { agentFace, type ChatView } from '../shared/model';
import { APPROVAL_NAMES, agentOverride, choiceName, formatCost, formatTokens, modeClass, modeOption, optionGroups, planToggle, planning, savedLines, turnsLeft, usageLines, usagePercent, type ApprovalLevel, type SessionOption } from '../shared/session';
import { agentMissing, sameAgents, sameControls, shortDuration, subagents } from '../shared/view';
import { Dot, Icon, scrollBehavior, send, useNow, useRoster, type IconName } from './common';
import { agentName, chatTip } from '../shared/names';
import { Button, IconButton, Toggle, cx } from './ui';

export type ComposerMenu = 'add' | 'model' | 'modes' | 'agents' | null;

/** Short names, as on the mode button. */
export const MODE_NAMES: Record<ApprovalLevel | 'plan', string> = { ...APPROVAL_NAMES, plan: 'Plan only' };

export function currentMode(chat: Pick<ChatView, 'approval' | 'session'>): ApprovalLevel | 'plan' {
  return planning(chat.session) ? 'plan' : (chat.approval ?? 'ask');
}

/** What each stops for, in a line under its name. */
const MODE_HINTS: Record<ApprovalLevel | 'plan', string> = {
  full: 'Asks only before paying',
  edits: 'Asks before running commands',
  ask: 'Asks before every change',
  plan: 'Reads and plans, changes nothing',
};

/** The model as the pill names it: "Default (recommended)" names the model it resolves to ("Opus 5.5 · Best for…"). */
export function modelLabel(model: SessionOption | undefined): string | undefined {
  const name = choiceName(model);
  const picked = model?.type === 'select' ? model.choices.find((c) => c.value === model.current) : undefined;
  const resolved = name && /^default\b/i.test(name) ? picked?.description?.match(/^([^·]+?)\s+·/)?.[1] : undefined;
  return resolved ?? name;
}

/** The model pill's tooltip: model, effort, context, cost and the turns-left estimate. */
export function usageTitle(chat: ChatView, samples: number[]): string {
  const { model, effort } = optionGroups(chat.session);
  const usage = chat.session?.usage;
  const parts = [[choiceName(model), choiceName(effort)].filter(Boolean).join(' · ') || 'Model'];
  if (usage) {
    parts.push(`Context ${usagePercent(usage)}% · ${formatTokens(Math.max(0, usage.size - usage.used))} of ${formatTokens(usage.size)} tokens left`);
    if (usage.cost) parts.push(`${formatCost(usage.cost)} this chat`);
    const turns = turnsLeft(samples, usage.size);
    parts.push(turns === undefined ? 'Context lasts — (needs a couple of turns to estimate)' : `Context lasts ~${turns} more turns (estimate)`);
  }
  parts.push(...savedLines(chat.tokens), ...usageLines(chat.usageLog));
  return parts.join('\n');
}

/** Effort as a slider: a thumb on a 76px track with a notch per level; arrows, Home/End, a click or a drag set it. */
export function EffortRow({ chat }: { chat: ChatView }) {
  const [drag, setDrag] = useState<number | null>(null);
  const { effort } = optionGroups(chat.session);
  if (!effort || effort.type !== 'select' || !effort.choices.length) return null;
  const n = effort.choices.length;
  const clamp = (i: number) => Math.max(0, Math.min(n - 1, i));
  const current = Math.max(0, effort.choices.findIndex((c) => c.value === effort.current));
  // While dragging, the thumb shows where it is; the agent hears once, on release.
  const at = drag ?? current;
  const set = (i: number) => {
    const c = effort.choices[clamp(i)];
    if (c.value !== effort.current) send({ type: 'setOption', chatId: chat.id, optionId: effort.id, value: c.value });
  };
  const fromPointer = (e: PointerEvent | React.PointerEvent) => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return clamp(Math.round(((e.clientX - box.left - 9) / Math.max(1, box.width - 18)) * (n - 1)));
  };
  const name = choiceName(effort, effort.choices[at].value);
  return (
    <div className="cc-item cc-effort">
      <span className="cc-item-name">
        Effort <span className="cc-item-value">({name})</span>
      </span>
      <span
        className="cc-slider"
        role="slider"
        tabIndex={0}
        aria-label="Effort"
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={at}
        aria-valuetext={name}
        style={{ '--at': n > 1 ? at / (n - 1) : 0 }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(fromPointer(e));
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && setDrag(fromPointer(e))}
        onPointerUp={(e) => {
          set(fromPointer(e));
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
          if (step !== undefined) set(at + step);
          else if (e.key === 'Home') set(0);
          else if (e.key === 'End') set(n - 1);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {effort.choices.map((c, i) => (
          <span key={c.value} className="cc-notch" style={{ '--i': n > 1 ? i / (n - 1) : 0 }} title={c.name} />
        ))}
        <span className="cc-thumb" />
      </span>
    </div>
  );
}

function ToggleRow({ chat, option }: { chat: ChatView; option: SessionOption }) {
  const on = option.current === true;
  return (
    <div className="cc-item cc-toggle-row">
      <span className="cc-item-name" title={option.description}>
        {option.name}
      </span>
      <Toggle className="cc-toggle" checked={on} label={option.name} onChange={(value) => send({ type: 'setOption', chatId: chat.id, optionId: option.id, value })} />
    </div>
  );
}

/** Up/Down move through a menu's items; Esc closes. */
function useMenuKeys(close: () => void) {
  const panel = useRef<HTMLDivElement>(null);
  // Before paint, so a key pressed right after opening already lands in the menu.
  useLayoutEffect(() => {
    panel.current?.querySelector<HTMLElement>('input, [aria-checked="true"], [role^="menuitem"]')?.focus();
  }, []);
  const onKeyDown = (e: KeyboardEvent | React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...(panel.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  };
  return { panel, onKeyDown };
}

const SIGNED: Record<SignInState, string> = { 'signed-in': 'Signed in', 'needs-sign-in': 'Sign in', 'not-installed': 'Not installed', error: 'Problem' };

type MenuProps = { chat: ChatView; close: () => void };

/** One row of a menu. */
function Item({ className, ...rest }: ComponentProps<'button'>) {
  return <button type="button" className={cx('cc-item', className)} {...rest} />;
}

/** Who does it: an agent each, how it is signed in, and several at once; its model and effort behind one more row. */
export function ModelMenu({ chat, close, discuss }: MenuProps & { discuss(): void }) {
  const { panel, onKeyDown } = useMenuKeys(close);
  const [open, setOpen] = useState(false);
  const roster = useRoster();
  const { model, modelConfig, other } = optionGroups(chat.session);
  const pick = model ?? [...modelConfig, ...other].find((o) => o.type === 'select');
  const toggles = [...modelConfig, ...other].filter((o) => o.type === 'boolean');
  const missing = agentMissing(chat, roster.signIn[chat.agent]);
  const agents = roster.agents.includes(chat.agent) ? roster.agents : [chat.agent, ...roster.agents];
  return (
    <div ref={panel} className="cc-menu cc-model-menu" role="menu" aria-label="Agent" onKeyDown={onKeyDown}>
      {agents.map((a) => (
        <Item
          key={a}
          role="menuitemradio"
          aria-checked={a === chat.agent}
          title={a === chat.agent ? undefined : `${agentFace(a).name} carries this on in a chat of its own`}
          onClick={() => {
            if (a !== chat.agent) send(chat.items.length ? { type: 'handoff', chatId: chat.id, agent: a } : { type: 'newChat', agent: a });
            close();
          }}
        >
          <span className="cc-item-name">{agentFace(a).name}</span>
          <span className="cc-item-value">{roster.signIn[a] && SIGNED[roster.signIn[a]]}</span>
        </Item>
      ))}
      <span className="cc-gap" />
      <Item
        role="menuitem"
        onClick={() => {
          close();
          discuss();
        }}
      >
        <span className="cc-item-name">Ask several agents</span>
      </Item>
      <Item role="menuitem" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="cc-item-name">Model</span>
        <span className="cc-item-value">{modelLabel(pick) ?? ''}</span>
      </Item>
      {open && (
        <>
          <ScrollList>
            {pick?.choices.map((c) => (
              <Item
                key={c.value}
                role="menuitemradio"
                aria-checked={pick.current === c.value}
                onClick={() => {
                  send({ type: 'setOption', chatId: chat.id, optionId: pick.id, value: c.value });
                  close();
                }}
              >
                <span className="cc-item-text">
                  <span className="cc-item-name">{c.name}</span>
                  {c.description && <span className="cc-item-desc">{c.description}</span>}
                </span>
              </Item>
            ))}
            {!pick &&
              (missing ? (
                <div className="cc-empty cc-missing">
                  <span>{agentName(chat.agent)}: Not installed</span>
                  <Button
                    variant="quiet"
                    size="sm"
                    onClick={() => {
                      send({ type: 'notice', chatId: chat.id, action: { label: 'Install in terminal', do: 'install', agent: chat.agent } });
                      close();
                    }}
                  >
                    Install
                  </Button>
                </div>
              ) : (
                <div className="cc-empty">{chat.session?.live ? `${agentName(chat.agent)} offers no model choice` : `${agentName(chat.agent)} is starting…`}</div>
              ))}
          </ScrollList>
          <EffortRow chat={chat} />
          {toggles.map((o) => (
            <ToggleRow key={o.id} chat={chat} option={o} />
          ))}
        </>
      )}
    </div>
  );
}

export function ModesMenu({ chat, close }: MenuProps) {
  const { panel, onKeyDown } = useMenuKeys(close);
  // The agent's own, more permissive mode wins the check: the rows must not claim Asks first while it bypasses.
  const override = agentOverride(chat.approval ?? 'ask', chat.session);
  const now = override ? (override.cls === 'auto' ? 'full' : null) : currentMode(chat);
  const inPlan = planning(chat.session);
  const plan = planToggle(chat.session);
  const own = modeOption(chat.session);
  // The agent's modes the four rows don't cover (e.g. Bypass permissions), behind More modes….
  const extra = own?.type === 'select' ? own.choices.filter((c) => !['ask', 'edits', 'plan', 'auto'].includes(modeClass(c) ?? '')) : [];
  const [more, setMore] = useState(() => extra.some((c) => c.value === own?.current));
  const modes: (ApprovalLevel | 'plan')[] = plan ? ['full', 'edits', 'ask', 'plan'] : ['full', 'edits', 'ask'];
  const pick = (m: ApprovalLevel | 'plan') => {
    if (m === 'plan') send({ type: 'plan', chatId: chat.id, on: !inPlan });
    else {
      if (inPlan) send({ type: 'plan', chatId: chat.id, on: false });
      send({ type: 'approval', chatId: chat.id, level: m });
    }
    close();
  };
  return (
    <div ref={panel} className="cc-menu cc-modes-menu" role="menu" aria-label="How much it does alone" title="Shift+Tab switches" onKeyDown={onKeyDown}>
      <div className="cc-menu-title">How much it does alone</div>
      {modes.map((m) => (
        <Item key={m} role="menuitemradio" aria-checked={now === m} onClick={() => pick(m)}>
          <span className="cc-item-text">
            <span className="cc-item-name">{MODE_NAMES[m]}</span>
            <span className="cc-item-desc">{MODE_HINTS[m]}</span>
          </span>
        </Item>
      ))}
      {extra.length > 0 && (
        <>
          <Item role="menuitem" className="cc-more-btn" aria-expanded={more} onClick={() => setMore(!more)}>
            <span className="cc-item-name">{agentFace(chat.agent).name}’s own modes</span>
          </Item>
          {more &&
            extra.map((c) => (
              <Item
                key={c.value}
                role="menuitemradio"
                aria-checked={own?.current === c.value}
                title={c.description}
                onClick={() => {
                  send({ type: 'setOption', chatId: chat.id, optionId: own!.id, value: c.value });
                  close();
                }}
              >
                <span className="cc-item-text">
                  <span className="cc-item-name">{c.name}</span>
                  {c.description && <span className="cc-item-desc">{c.description}</span>}
                </span>
              </Item>
            ))}
        </>
      )}
    </div>
  );
}

/** What can go along with the words: a picture, a window as it looks now, or a file of the project. Commands: type "/". */
export function AddMenu({ chat, close, mention }: MenuProps & { mention(): void }) {
  const { panel, onKeyDown } = useMenuKeys(close);
  const item = (icon: IconName, label: string, run: () => void) => (
    <Item
      role="menuitem"
      onClick={() => {
        close();
        run();
      }}
    >
      <Icon name={icon} size={16} />
      <span className="cc-item-name">{label}</span>
    </Item>
  );
  return (
    <div ref={panel} className="cc-menu cc-add-menu" role="menu" aria-label="Add" onKeyDown={onKeyDown}>
      {item('file', 'Photo or file', () => send({ type: 'attach', chatId: chat.id }))}
      {item('sideR', 'Screenshot of a window', () => send({ type: 'attach', chatId: chat.id, window: true }))}
      {item('search', 'File in this project', mention)}
    </div>
  );
}

/** A menu's list that says when more is below: its end fades while it can scroll further. */
export function ScrollList({ children, className: extra }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const measure = () => {
    const el = box.current;
    if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 1);
  };
  useLayoutEffect(measure);
  return (
    <div ref={box} className={`cc-menu-list ${extra ?? ''}`} data-more={more ? '' : undefined} onScroll={measure}>
      {children}
    </div>
  );
}

/** Agent map: this chat on the left, its subagents, hand-offs and consultations on the right. */
export function AgentMap({ chat, linked, close }: { chat: ChatView; linked: ChatView[]; close: () => void }) {
  const now = useNow(1000);
  const dialog = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    dialog.current?.querySelector<HTMLElement>('.cc-map-close')?.focus();
    // Esc closes it wherever focus is.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close]);
  const subs = subagents(chat);
  const usage = chat.session?.usage;
  const model = modelLabel(optionGroups(chat.session).model);
  const rows = [
    ...subs.map((s) => ({
      key: s.id,
      title: s.title,
      tip: s.title,
      state: s.state === 'working' ? 'working' : s.state === 'failed' ? 'error' : 'done',
      meta: [s.ms !== undefined ? shortDuration(s.ms) : s.startedAt !== undefined ? shortDuration(Math.max(0, now - s.startedAt)) : undefined, `${s.tools} tool call${s.tools === 1 ? '' : 's'}`].filter(Boolean).join(' · '),
      go: () => {
        close();
        const el = document.getElementById(`item-${s.id}`);
        el?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
        el?.querySelector<HTMLButtonElement>('.sa-head')?.focus({ preventScroll: true });
      },
    })),
    ...linked.map((c) => ({
      key: c.id,
      title: c.title,
      tip: chatTip(c),
      state: c.busy ? 'working' : 'done',
      meta: [shortDuration(Math.max(0, (c.busy ? now : c.lastActivity) - c.createdAt)), c.session?.usage ? `${formatTokens(c.session.usage.used)} tokens` : c.origin?.kind === 'consult' ? 'consultation' : 'hand-off'].join(' · '),
      go: () => {
        close();
        send({ type: 'openChat', chatId: c.id });
      },
    })),
  ];
  return (
    <div className="cc-overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} className="cc-map" role="dialog" aria-modal="true" aria-label="Agent map">
        <div className="cc-map-head">
          <div className="cc-map-title">Agent map</div>
          <span className="cc-map-actions">
            <IconButton
              icon="tasks"
              label="Open All tasks"
              size="sm"
              muted
              className="cc-map-manager"
              onClick={() => {
                close();
                send({ type: 'openTasks' });
              }}
            />
            <IconButton icon="close" label="Close" muted size="sm" className="cc-map-close" title="Close (Esc)" onClick={close} />
          </span>
        </div>
        <div className="cc-map-sub">
          {rows.length} agent{rows.length === 1 ? '' : 's'} · click an agent for details
        </div>
        <div className="cc-map-body">
          <div className="cc-map-tree">
            <div className="cc-map-node cc-map-main">
              <span className="cc-map-name">
                <Dot state={chat.busy ? 'working' : 'idle'} still={!chat.busy} />
                {chat.title}
              </span>
              <span className="cc-map-meta">{[model, usage ? `${formatTokens(usage.used)} tokens in context` : undefined].filter(Boolean).join(' · ') || agentName(chat.agent)}</span>
            </div>
            {rows.length > 0 && (
              <div className="cc-map-children">
                {rows.map((r) => (
                  <button key={r.key} type="button" className="cc-map-node" title={r.tip} onClick={r.go}>
                    <span className="cc-map-name">
                      <Dot state={r.state} still={r.state !== 'working'} />
                      {r.title}
                    </span>
                    <span className="cc-map-meta">{r.meta}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The bottom row's pills and mode button; redrawn only when what they show changes. */
export const ComposerPills = memo(function ComposerPills({
  chat,
  linked,
  samples,
  open,
}: {
  chat: ChatView;
  linked: ChatView[];
  samples: number[];
  open: (m: ComposerMenu) => void;
}) {
  const model = modelLabel(optionGroups(chat.session).model);
  // The model by name once one is picked; the agent's own default needs no word.
  const named = model && !/^default\b/i.test(model) ? model : undefined;
  // A scan of the whole transcript: once per change of this chat, not per redraw.
  const subs = useMemo(() => subagents(chat), [chat]);
  const agents = subs.length + linked.length;
  const running = subs.filter((s) => s.state === 'working').length + linked.filter((c) => c.busy).length;
  return (
    <>
      {agents > 0 && (
        <button type="button" className="cc-pill cc-agents" title={`${running} running · open the agent map`} aria-label={`${agents} agent${agents === 1 ? '' : 's'}, ${running} running: open the agent map`} onClick={() => open('agents')}>
          {running ? `${running} working` : `${agents} agent${agents === 1 ? '' : 's'}`}
        </button>
      )}
      <button type="button" className="cc-pill cc-model" title={usageTitle(chat, samples)} aria-label={`Model: ${usageTitle(chat, samples)}`} onClick={() => open('model')}>
        <span className="cc-pill-text">{agentFace(chat.agent).name}</span>
        {named && <span className="cc-pill-sub">{named}</span>}
      </button>
    </>
  );
}, sameControlsAndAgents);

function sameControlsAndAgents<T extends { chat: ChatView; linked: ChatView[]; samples: number[] }>(a: T, b: T) {
  return sameControls(a, b) && sameAgents(a, b);
}

export const ModeButton = memo(function ModeButton({ chat, open }: { chat: ChatView; open: (m: ComposerMenu) => void; samples?: number[] }) {
  const m = currentMode(chat);
  const agent = agentFace(chat.agent).name;
  const override = agentOverride(chat.approval ?? 'ask', chat.session);
  if (override) {
    return (
      <button type="button" className="cc-mode" data-warn={override.tone} title={`${agent} is in ${override.name} — it won't ask. Click to change.`} aria-label={`Mode: ${override.name} (${agent}'s own mode, it won't ask)`} onClick={() => open('modes')}>
        {override.name}
      </button>
    );
  }
  return (
    <button type="button" className="cc-mode" data-mode={m} title={`${MODE_NAMES[m]}: ${MODE_HINTS[m]}. Shift+Tab switches.`} aria-label={`Mode: ${MODE_NAMES[m]}`} onClick={() => open('modes')}>
      {m === 'edits' ? 'Edits' : MODE_NAMES[m]}
    </button>
  );
}, sameControls);

/** A long file name cut in the middle, so its end (what tells screenshots apart) stays. */
export function middleCut(name: string, max = 24): string {
  return name.length <= max ? name : `${name.slice(0, Math.ceil((max - 1) / 2))}…${name.slice(-Math.floor((max - 1) / 2))}`;
}

/** An image waiting to go: click previews it; its own × removes it. */
export function AttachmentChip({ a, onPreview, onRemove }: { a: Attachment; onPreview: () => void; onRemove: () => void }) {
  const [size, setSize] = useState('');
  return (
    <span className="cc-chip">
      <button type="button" className="cc-chip-open" title={a.name} aria-label={`Preview ${a.name}${size ? `, ${size}` : ''}`} onClick={onPreview}>
        <img src={`data:${a.mimeType};base64,${a.data}`} alt="" onLoad={(e) => setSize(`${e.currentTarget.naturalWidth}×${e.currentTarget.naturalHeight}`)} />
        <span className="cc-chip-name">{middleCut(a.name)}</span>
        {size && <span className="cc-chip-meta">{size}</span>}
      </button>
      <button type="button" className="cc-chip-remove" aria-label={`Remove ${a.name}`} title={`Remove ${a.name}`} onClick={onRemove}>
        <Icon name="close" size={12} />
      </button>
    </span>
  );
}
