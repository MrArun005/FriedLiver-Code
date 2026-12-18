// The named agents (docs/WORKFORCE.md): who they are, kept in the workspace's state, and what giving one work,
// stopping one or pausing one does. Each named agent is one chat of its own, kept across its tasks, working in its own
// project folder with the tools its role allows; several work at once, and only the desktop lock (desktopLock.ts)
// makes their screen steps take turns.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { AgentKey, ChatView } from '../shared/model';
import { agentFace } from '../shared/model';
import { cleanCrewName, crewView, DEFAULT_CREW, isRoleKey, MAX_CREW, routeWords, statusLine, type CrewMember, type CrewView, type RoleKey, type Route } from '../shared/workforce';

/** The part of AgentCore the workforce uses. */
export interface WorkforceCore {
  createChat(agent: AgentKey, options: { title?: string; messageFollows?: boolean; cwd?: string; crew?: string; role?: RoleKey }): Promise<Pick<ChatView, 'id' | 'label'>>;
  chat(chatId: string): ChatView | undefined;
  send(chatId: string, text: string, images?: never[], options?: { context?: string }): Promise<void>;
  followUp(chatId: string, text: string): Promise<{ into: 'turn' | 'queue' | 'next'; done: Promise<void> }>;
  cancel(chatId: string): Promise<void>;
  clearQueue(chatId: string): void;
}

export interface WorkforceDeps {
  core: WorkforceCore;
  /** The workspace's saved members, and saving them. */
  load(): CrewMember[] | undefined;
  save(members: CrewMember[]): void | Thenable<void>;
  /** The workspace folders, first one first. */
  folders(): string[];
  /** A member's chat just made, before its first words go: hands-free starts it on Full auto (extension.ts). Its role still limits it. */
  started?(chatId: string): Promise<void>;
  /** The agent a member without its own uses. */
  defaultAgent(): AgentKey;
  /** Something changed: the Command Center redraws. */
  changed?(): void;
  /** A turn failed to start: shown, never thrown at the voice link. */
  error?(err: unknown): void;
  /** New ids (tests pass their own). */
  id?(): string;
}

/** What giving work did. */
export interface Assigned {
  member: CrewMember;
  chatId: string;
  /** `new`: a turn started; else where the words went in the running one. */
  into: 'new' | 'turn' | 'queue' | 'next';
}

export class Workforce {
  private members: CrewMember[];
  private n = 0;
  /** Members paused while their chat was working: resuming tells the agent to go on. */
  private readonly pausedBusy = new Set<string>();

  constructor(private readonly deps: WorkforceDeps) {
    const raw = deps.load();
    const saved = (Array.isArray(raw) ? raw : []).filter((m) => m && typeof m.id === 'string' && cleanCrewName(m.name) && isRoleKey(m.role));
    this.members = raw === undefined ? DEFAULT_CREW.map((d) => ({ id: this.newId(), name: d.name, role: d.role })) : saved;
  }

  list(): CrewMember[] {
    return this.members.map((m) => ({ ...m }));
  }

  names(): string[] {
    return this.members.map((m) => m.name);
  }

  find(name: string): CrewMember | undefined {
    const key = name.trim().toLowerCase();
    return this.members.find((m) => m.name.toLowerCase() === key);
  }

  get(id: string): CrewMember | undefined {
    return this.members.find((m) => m.id === id);
  }

  /** The member whose chat this is. */
  ofChat(chatId: string): CrewMember | undefined {
    return this.members.find((m) => m.chatId === chatId);
  }

  /** Whom these words are for (shared/workforce.ts routeWords). */
  route(text: string, to?: string): Route {
    return routeWords(text, this.names(), to);
  }

  /** The cards, in the order the person made them. */
  views(): CrewView[] {
    const { core } = this.deps;
    return this.members.map((m) => crewView(m, m.chatId ? core.chat(m.chatId) : undefined, this.shownFolder(m), agentFace(m.agent ?? this.deps.defaultAgent()).name));
  }

  /** "How's it going", answered from the agent's own state. */
  status(id: string): string {
    const v = this.views().find((x) => x.id === id);
    return v ? statusLine(v) : 'No agent by that name.';
  }

  add(name: string, opts: { role?: RoleKey; agent?: AgentKey; folder?: string } = {}): CrewMember {
    const clean = cleanCrewName(name);
    if (!clean) throw new Error('A name is one or two words of letters, 2 to 24 characters.');
    if (this.find(clean)) throw new Error(`There is already an agent called ${clean}.`);
    if (this.members.length >= MAX_CREW) throw new Error(`At most ${MAX_CREW} named agents. Remove one first.`);
    const member: CrewMember = { id: this.newId(), name: clean, role: opts.role ?? 'all', ...(opts.agent ? { agent: opts.agent } : {}), ...(opts.folder ? { folder: this.checkFolder(opts.folder) } : {}) };
    this.members.push(member);
    this.persist();
    return { ...member };
  }

  update(id: string, patch: { name?: string; role?: RoleKey; agent?: AgentKey | null; folder?: string | null }): void {
    const m = this.require(id);
    if (patch.name !== undefined) {
      const clean = cleanCrewName(patch.name);
      if (!clean) throw new Error('A name is one or two words of letters, 2 to 24 characters.');
      const other = this.find(clean);
      if (other && other.id !== id) throw new Error(`There is already an agent called ${clean}.`);
      m.name = clean;
    }
    // A new role, agent or folder applies from its next chat: the running one keeps what it started with.
    if (patch.role !== undefined || patch.agent !== undefined || patch.folder !== undefined) m.chatId = m.chatId && this.deps.core.chat(m.chatId)?.busy ? m.chatId : undefined;
    if (patch.role !== undefined) m.role = patch.role;
    if (patch.agent === null) delete m.agent;
    else if (patch.agent) m.agent = patch.agent;
    if (patch.folder === null) delete m.folder;
    else if (patch.folder) m.folder = this.checkFolder(patch.folder);
    this.persist();
  }

  remove(id: string): void {
    this.members = this.members.filter((m) => m.id !== id);
    this.persist();
  }

  /**
   * Gives a named agent work: into its running turn when it is working, else as its chat's next turn (a new chat on
   * its first task). Never waits for the turn: the others keep working meanwhile.
   */
  async assign(id: string, text: string): Promise<Assigned> {
    const m = this.require(id);
    const words = text.trim();
    if (!words) throw new Error('What should it do?');
    // New work from the person is a go: a paused agent works again.
    if (m.paused) {
      m.paused = false;
      this.pausedBusy.delete(m.id);
    }
    const { core } = this.deps;
    let chat = m.chatId ? core.chat(m.chatId) : undefined;
    if (chat && !chat.archived && chat.busy) {
      const { into, done } = await core.followUp(chat.id, words);
      done.catch((err: unknown) => this.deps.error?.(err));
      this.persist();
      return { member: { ...m }, chatId: chat.id, into };
    }
    if (!chat || chat.archived) {
      const cwd = this.folderOf(m);
      await mkdir(cwd, { recursive: true });
      const made = await core.createChat(m.agent ?? this.deps.defaultAgent(), { title: words, messageFollows: true, cwd, crew: m.name, role: m.role });
      await this.deps.started?.(made.id);
      m.chatId = made.id;
      chat = core.chat(made.id);
    }
    this.persist();
    const chatId = m.chatId!;
    core.send(chatId, words, [], this.brief(m, chat)).catch((err: unknown) => this.deps.error?.(err));
    return { member: { ...m }, chatId, into: 'new' };
  }

  /** "Hey Pilot, stop": that agent's turn stops and what waited behind it is dropped; the others go on. */
  async stop(id: string): Promise<void> {
    const m = this.require(id);
    this.pausedBusy.delete(m.id);
    const chat = m.chatId ? this.deps.core.chat(m.chatId) : undefined;
    if (!chat) return;
    this.deps.core.clearQueue(chat.id);
    if (chat.busy) await this.deps.core.cancel(chat.id);
    this.deps.changed?.();
  }

  /** Pause: its turn stops where it is and it takes no new work until resumed, which tells it to go on. */
  async pause(id: string): Promise<void> {
    const m = this.require(id);
    if (m.paused) return;
    m.paused = true;
    const chat = m.chatId ? this.deps.core.chat(m.chatId) : undefined;
    if (chat?.busy) {
      this.pausedBusy.add(m.id);
      await this.deps.core.cancel(chat.id);
    }
    this.persist();
  }

  async resume(id: string): Promise<void> {
    const m = this.require(id);
    if (!m.paused) return;
    m.paused = false;
    this.persist();
    if (this.pausedBusy.delete(m.id) && m.chatId && this.deps.core.chat(m.chatId)) {
      this.deps.core.send(m.chatId, 'The person paused you and now resumed you. Go on with the task where you stopped; check what was already done first.').catch((err: unknown) => this.deps.error?.(err));
    }
  }

  /** Its first turn is told who it is (the agent gets it, the chat does not show it); later ones are the person's words only. */
  private brief(m: CrewMember, chat: ChatView | undefined): { context?: string } {
    if (chat && chat.turns > 0) return {};
    return { context: `You are ${m.name}, one of several named agents the person runs at once. Others may be working at the same time on other tasks; steps that need the screen take turns with theirs. Your project folder is ${this.folderOf(m)}.` };
  }

  /** Its folder: its own, else the first workspace folder. */
  folderOf(m: CrewMember): string {
    const root = this.deps.folders()[0];
    if (!root) throw new Error('Open a folder first. Agents work inside the folder you open.');
    return m.folder ?? root;
  }

  private shownFolder(m: CrewMember): string {
    const root = this.deps.folders()[0];
    if (!m.folder || !root) return root ? path.basename(root) : '';
    const rel = path.relative(root, m.folder);
    return rel && !rel.startsWith('..') ? `${path.basename(root)}/${rel.split(path.sep).join('/')}` : m.folder;
  }

  /** A folder inside one of the workspace folders: the agents' file access ends at the workspace. */
  private checkFolder(folder: string): string {
    const roots = this.deps.folders();
    const abs = path.resolve(roots[0] ?? '', folder);
    if (!roots.some((r) => abs === r || abs.startsWith(r.endsWith(path.sep) ? r : r + path.sep))) throw new Error('A named agent works in a folder inside this workspace.');
    return abs;
  }

  private require(id: string): CrewMember {
    const m = this.members.find((x) => x.id === id);
    if (!m) throw new Error('That agent was removed.');
    return m;
  }

  private newId(): string {
    return this.deps.id?.() ?? `crew-${Date.now().toString(36)}-${++this.n}`;
  }

  private persist(): void {
    void Promise.resolve(this.deps.save(this.list())).catch(() => {});
    this.deps.changed?.();
  }
}
