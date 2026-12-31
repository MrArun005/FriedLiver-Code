// "What should we do?": the one box a task starts from, on the Welcome page and behind New task on All tasks and Agents.
// Who does it, with which model, how much it may do alone and whether it works in its own copy are quiet pickers under
// the words.
import { useRef, useState, type ReactNode } from 'react';
import { agentFace, type AgentKey } from '../shared/model';
import { LIMITS, type Attachment, type HostMessage, type TaskChoices, type WebviewMessage } from '../shared/messages';
import { preselectAgents } from '../shared/accounts';
import { APPROVAL_HINTS, APPROVAL_LEVELS, APPROVAL_NAMES, type ApprovalLevel } from '../shared/session';
import { Popover, SignInMark, send, useAgentDefaults, usePersisted, useRoster } from './common';
import { TaskOptions } from './controls';
import { AskBox, Button, ChipButton, Icon, IconButton, MenuItem, MenuRow, MenuSep, MenuTitle, Row } from './ui';

const SUGGESTIONS = ['Find a failing test and fix it', 'Rename my photos by date', 'What is on my calendar today?'];
const HERE = document.body?.dataset.platform === 'mac' ? 'this Mac' : 'this computer';

export interface TaskSetup {
  agents: AgentKey[];
  /** The message that starts these words with what is picked. */
  message(prompt: string): Extract<WebviewMessage, { type: 'createTask' | 'fanout' }>;
  /** Started: what was picked for that one task goes back to how tasks start. */
  reset(): void;
  /** Pictures that go with the task. */
  images: Attachment[];
  attach(images: Attachment[]): void;
  detach(at: number): void;
  /** Several agents: where they run. */
  note?: string;
  pickers: ReactNode;
}

const checkRow = (label: string, on: boolean, toggle: () => void, desc?: string, mark?: ReactNode) => (
  <MenuRow key={label} role="menuitemcheckbox" className="fl-menu__item" aria-checked={on} onClick={toggle}>
    <span className="fl-menu__text">
      <span className="fl-menu__label">{label}</span>
      {desc && <span className="fl-menu__desc">{desc}</span>}
    </span>
    <span className="fl-menu__end">
      {mark}
      <span className="fl-menu__check">
        <Icon name="check" />
      </span>
    </span>
  </MenuRow>
);

/** What a new task is given, and its pickers. `level`: how much a task may do alone unless you say. */
export function useTaskSetup(level: ApprovalLevel): TaskSetup {
  const roster = useRoster();
  const defaults = useAgentDefaults();
  const shown = roster.agents;
  const [saved, setSaved] = usePersisted<AgentKey[]>('agents', ['claude']);
  // Until you pick, the choice leaves out agents the Accounts page found not installed (and hidden ones);
  // an agent you pick yourself stays picked whatever its status.
  const [touched, setTouched] = useState(false);
  const kept = saved.filter((a) => shown.includes(a));
  const agents: AgentKey[] = touched && kept.length ? kept : preselectAgents(roster, saved);
  const [worktree, setWorktree] = useState<boolean | null>(null);
  // Model and effort per agent, and how much the task may do without asking; Full auto is confirmed by the editor.
  const [choices, setChoices] = useState<TaskChoices>({});
  const [chosen, setApproval] = useState<ApprovalLevel>();
  const approval = chosen ?? level;
  const [images, setImages] = useState<Attachment[]>([]);
  const several = agents.length > 1;
  // On by default when several agents take the same task, so they can't clash.
  const own = worktree ?? several;
  const toggle = (a: AgentKey) => {
    const next = agents.includes(a) ? agents.filter((x) => x !== a) : shown.filter((x) => x === a || agents.includes(x));
    if (!next.length) return;
    setTouched(true);
    setSaved(next);
  };
  const who = agents.length > 2 ? `${agents.length} agents` : agents.map((a) => agentFace(a).name).join(', ');
  return {
    agents,
    message(prompt) {
      const picked = Object.fromEntries(Object.entries(choices).filter(([a]) => agents.includes(a as AgentKey))) as TaskChoices;
      const extras = {
        ...(Object.keys(picked).length ? { choices: picked } : {}),
        ...(chosen ? { approval: chosen } : {}),
      };
      return several
        ? { type: 'fanout', agents, prompt, worktree: own, ...extras }
        : {
            type: 'createTask',
            agent: agents[0],
            prompt,
            worktree: own,
            ...extras,
            ...(images.length ? { images } : {}),
          };
    },
    reset() {
      setWorktree(null);
      setApproval(undefined);
      setImages([]);
    },
    images,
    attach: (more) => setImages((all) => [...all, ...more].slice(0, LIMITS.images)),
    detach: (at) => setImages((all) => all.filter((_, i) => i !== at)),
    note: several
      ? `Runs on ${agents.length === 2 ? 'both' : `all ${agents.length}`}, ${own ? 'each in its own copy' : 'in the same folder'}. Compare them and keep one.`
      : own
        ? 'Works in its own copy, on its own branch.'
        : undefined,
    pickers: (
      <>
        {!several && <IconButton icon="plus" label="Add pictures" title="Add pictures" muted onClick={() => send({ type: 'attach' })} />}
        <Popover label="Agents" title={`Agent: ${who}`} buttonClass="fl-btn fl-btn--quiet pick-agents" trigger={who}>
          {(close) => (
            <>
              <MenuTitle>Pick one, or several to compare</MenuTitle>
              {shown.map((a) => checkRow(agentFace(a).name, agents.includes(a), () => toggle(a), undefined, <SignInMark agent={a} />))}
              <MenuItem icon="plus" label="Add an agent…" title="Settings: add any ACP agent" onSelect={() => (close(), send({ type: 'addAgent' }))} />
              <MenuSep />
              {checkRow('Own worktree', own, () => setWorktree(!own), 'A separate git checkout on its own branch, so agents can’t clash')}
            </>
          )}
        </Popover>
        <TaskOptions
          agents={agents}
          defaults={defaults}
          choices={choices}
          onChange={(agent, key, value) =>
            setChoices((c) => ({
              ...c,
              [agent]: { ...c[agent], [key]: value },
            }))
          }
        />
        <Popover label="Without asking" title={`Without asking: ${APPROVAL_NAMES[approval]}`} buttonClass="fl-btn fl-btn--quiet pick-level" trigger={APPROVAL_NAMES[approval]}>
          {(close) =>
            APPROVAL_LEVELS.map((l) => (
              <MenuItem
                key={l}
                value={l}
                label={APPROVAL_NAMES[l]}
                desc={`${APPROVAL_HINTS[l]}${l === 'full' ? '. Asks once to confirm.' : ''}`}
                checked={approval === l}
                onSelect={() => (close(), setApproval(l))}
              />
            ))
          }
        </Popover>
      </>
    ),
  };
}

/** The heading, the box, and three things to try. `children`: what the page keeps under them. */
export function NewTask({ setup, text, onText, onStart, notice, children }: { setup: TaskSetup; text: string; onText(v: string): void; onStart(): void; notice?: ReactNode; children?: ReactNode }) {
  return (
    <section className="new-task" aria-label="New task">
      <h1>What should we do?</h1>
      <AskBox autoFocus value={text} onInput={onText} onSubmit={onStart} label="Describe a task" send="Start" placeholder={`Build something, or do something on ${HERE}`}>
        {setup.pickers}
        <span className="spacer" />
        <IconButton icon="mic" label="Talk to Maya" title="Talk to Maya" muted onClick={() => send({ type: 'talk' })} />
      </AskBox>
      {setup.images.length > 0 && (
        <div className="new-images">
          {setup.images.map((img, i) => (
            <ChipButton key={i} title={img.name} onPress={() => setup.detach(i)} onRemove={() => setup.detach(i)} removeLabel={`Remove ${img.name}`}>
              {img.name}
            </ChipButton>
          ))}
        </div>
      )}
      {setup.note && <p className="new-note">{setup.note}</p>}
      {notice}
      {!text && (
        <div className="new-ideas" role="group" aria-label="Things to try">
          {SUGGESTIONS.map((s) => (
            <Row key={s} onPress={() => onText(s)}>
              {s}
            </Row>
          ))}
        </div>
      )}
      {children}
    </section>
  );
}

/** New task as a page of All tasks and Agents: opened by the button, put away once it started; the words come back when no folder is open. */
export function useComposer(level: ApprovalLevel) {
  const setup = useTaskSetup(level);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [noFolder, setNoFolder] = useState(false);
  const sent = useRef('');
  const start = () => {
    const prompt = text.trim();
    if (!prompt) return;
    sent.current = prompt;
    send(setup.message(prompt));
    setup.reset();
    setText('');
    setNoFolder(false);
    setOpen(false);
  };
  return {
    open,
    setOpen,
    on(m: HostMessage) {
      if (m.type === 'attached' && !m.chatId) setup.attach(m.images);
      if (m.type !== 'needFolder') return;
      setText(sent.current);
      setNoFolder(true);
      setOpen(true);
    },
    page: (
      <NewTask
        setup={setup}
        text={text}
        onText={setText}
        onStart={start}
        notice={
          noFolder && (
            <div className="new-notice" role="alert">
              <span>
                <b>Open a folder first</b>
                <span>Agents work inside the folder you open. Your task starts there once it is open.</span>
              </span>
              <Button
                variant="primary"
                onClick={() =>
                  send({
                    type: 'openFolder',
                    ...(text.trim()
                      ? {
                          task: { agent: setup.agents[0], prompt: text.trim() },
                        }
                      : {}),
                  })
                }
              >
                Open folder
              </Button>
            </div>
          )
        }
      />
    ),
  };
}
