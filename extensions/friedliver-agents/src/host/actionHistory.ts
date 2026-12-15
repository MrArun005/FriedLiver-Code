// The action history's store (shared/actionHistory.ts): one entry per system_* attempt, kept in the editor's global
// state without pictures (at most HISTORY_MAX). A window screenshot is never copied: the entry remembers the temp
// file's path in memory only and shows it while the file still exists (system.ts deletes it once used, after
// WINDOW_SHOT_MS at most, and when FriedLiver closes); after that, "picture deleted".
import { readFile } from 'node:fs/promises';
import { callSecrets, HISTORY_MAX, scrubbed, stillFrom, type HistoryEntry, type HistoryRow, type HistoryView } from '../shared/actionHistory';
import type { SystemRecord } from './bridgeRequests';

export const HISTORY_KEY = 'friedliver.system.history';

interface Store {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void> | Promise<void>;
}

/** The tools whose step used a screenshot of the app's window (the pointer and typing steps). */
const USES_STILL = new Set(['system_ui_point', 'system_ui_type']);

export class ActionHistory {
  private entries: HistoryEntry[];
  /** Entry id → the screenshot file it showed (memory only). */
  private readonly stills = new Map<string, string>();
  /** App → its newest screenshot file, for the pointer step that used it. */
  private readonly lastStill = new Map<string, string>();
  private seq = 0;

  constructor(
    private readonly store: Store,
    /** Whether a screenshot is still in the temp store (SystemControl.windowShots()). */
    private readonly live: (file: string) => boolean,
    /** What "Undo last action" would take back now (SystemControl.undoable()). */
    private readonly undoable: () => { seq: number } | undefined = () => undefined,
    private readonly changed: () => void = () => {},
    private readonly read: (file: string) => Promise<Buffer> = (f) => readFile(f),
  ) {
    const kept = store.get<unknown>(HISTORY_KEY);
    this.entries = Array.isArray(kept) ? (kept.filter((e) => e && typeof e === 'object' && typeof (e as HistoryEntry).id === 'string') as HistoryEntry[]) : [];
  }

  /** The undo the newest undoable entry stands for, and which entry. */
  private undoFor?: { seq: number; id: string };

  add(r: SystemRecord): HistoryEntry {
    const secrets = callSecrets(r.call as unknown as { tool: string } & Record<string, unknown>);
    const app = r.target.replace(/^(app|url|file):/, '');
    const e: HistoryEntry = {
      id: `h${Date.now().toString(36)}${(this.seq++).toString(36)}`,
      at: r.at,
      chatId: r.chatId,
      chat: r.chat,
      agent: r.agent,
      tool: r.call.tool,
      app,
      summary: scrubbed(r.summary, secrets),
      risk: r.risk,
      by: r.by,
      ok: r.ok,
      ...(r.error !== undefined ? { error: scrubbed(r.error, secrets) } : {}),
      ...(r.final ? { final: true } : {}),
    };
    if (r.ok && r.call.tool === 'system_screenshot_window' && r.result) {
      const file = stillFrom(r.result);
      if (file) {
        this.stills.set(e.id, file);
        this.lastStill.set(app, file);
      }
    } else if (USES_STILL.has(r.call.tool) && this.lastStill.has(app)) this.stills.set(e.id, this.lastStill.get(app)!);
    const u = r.ok ? this.undoable() : undefined;
    if (u && u.seq !== this.undoFor?.seq && (r.call.tool === 'system_ui_act' || r.call.tool === 'system_ui_type' || r.call.tool === 'system_window')) {
      const kind = r.call.tool === 'system_window' ? 'window' : r.call.tool === 'system_ui_act' && 'action' in r.call && r.call.action === 'set_value' ? 'value' : 'menu';
      e.undo = kind;
      this.undoFor = { seq: u.seq, id: e.id };
    }
    this.entries = [...this.entries, e].slice(-HISTORY_MAX);
    void this.save();
    return e;
  }

  /** The entry "Undo last action" would take back, while the host can still undo it. */
  undoEntry(): HistoryEntry | undefined {
    const u = this.undoable();
    if (!u || !this.undoFor || u.seq !== this.undoFor.seq) return undefined;
    return this.entries.find((e) => e.id === this.undoFor!.id && !e.undone);
  }

  markUndone(id: string): void {
    this.entries = this.entries.map((e) => (e.id === id ? { ...e, undone: true } : e));
    this.undoFor = undefined;
    void this.save();
  }

  clear(): void {
    this.entries = [];
    this.stills.clear();
    this.lastStill.clear();
    this.undoFor = undefined;
    void this.save();
  }

  all(): HistoryEntry[] {
    return [...this.entries];
  }

  /** The page's view, newest first: pictures read from the temp store while they exist. */
  async view(): Promise<HistoryView> {
    const rows: HistoryRow[] = [];
    for (const e of [...this.entries].reverse()) {
      const file = this.stills.get(e.id);
      let picture: HistoryRow['picture'];
      if (file) {
        const data = this.live(file) ? await this.read(file).catch(() => undefined) : undefined;
        picture = data ? { url: `data:image/png;base64,${data.toString('base64')}` } : 'deleted';
        if (!data) this.stills.delete(e.id);
      } else if (e.tool === 'system_screenshot_window' && e.ok) picture = 'deleted';
      rows.push({ ...e, ...(picture ? { picture } : {}) });
    }
    const u = this.undoEntry();
    return { rows, ...(u ? { undoable: u.id } : {}) };
  }

  private async save(): Promise<void> {
    this.changed();
    await this.store.update(HISTORY_KEY, this.entries);
  }
}
