import * as vscode from 'vscode';
import { parseHistoryMessage } from '../shared/actionHistory';
import type { ActionHistory } from './actionHistory';
import { plainText } from './notify';
import { webviewHtml, webviewOptions } from './webviews';

export const HISTORY_PANEL = 'friedliver.historyPanel';

/** What the page needs to take the last action back (system.ts SystemControl.undoable/undo). */
export interface Undoer {
  undoable(): { seq: number; words: string } | undefined;
  undo(signal: AbortSignal): Promise<string>;
}

/**
 * App Control History: what each action did, in which app, when, its risk and who allowed it, with the window's
 * picture while it exists; filtered by chat and app on the page. "Undo last action" asks first, then takes it back.
 */
export class HistoryPage implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  /** Pictures leave the temp store by themselves: the page is drawn again while open so "picture deleted" shows. */
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly history: ActionHistory,
    private readonly undoer: Undoer,
    private readonly audit: (line: string) => void,
  ) {}

  show(): void {
    if (this.panel) {
      this.panel.reveal();
      void this.refresh();
      return;
    }
    this.adopt(vscode.window.createWebviewPanel(HISTORY_PANEL, 'App Control History', vscode.ViewColumn.Active, { retainContextWhenHidden: false }));
  }

  adopt(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'agents.svg');
    panel.webview.options = webviewOptions(this.extensionUri);
    panel.webview.html = webviewHtml(panel.webview, this.extensionUri, 'history', 'App Control History');
    const sub = panel.webview.onDidReceiveMessage((raw: unknown) => {
      const m = parseHistoryMessage(raw);
      if (!m) return;
      if (m.type === 'ready') void this.refresh();
      else if (m.type === 'undo') void this.undo();
      else if (m.type === 'log') void vscode.commands.executeCommand('friedliver.system.showLog');
      else void this.clear();
    });
    this.timer = setInterval(() => void this.refresh(), 30_000);
    panel.onDidDispose(() => {
      sub.dispose();
      if (this.timer) clearInterval(this.timer);
      this.timer = undefined;
      if (this.panel === panel) this.panel = undefined;
    });
  }

  async refresh(): Promise<void> {
    const panel = this.panel;
    if (!panel) return;
    void panel.webview.postMessage({ type: 'history', view: await this.history.view() });
  }

  /** "Undo last action" (page button and FriedLiver: Undo Last App Action): asks, then undoes once. */
  async undo(): Promise<void> {
    const u = this.undoer.undoable();
    const entry = this.history.undoEntry();
    if (!u || !entry) {
      void vscode.window.showInformationMessage('There is nothing FriedLiver can undo now. Sends, payments and deletes can’t be undone; other actions only for a few minutes.');
      return;
    }
    const pick = await vscode.window.showWarningMessage(`${plainText(u.words)}?`, { modal: true, detail: `Takes back: ${plainText(entry.summary)}` }, 'Undo');
    if (pick !== 'Undo') return;
    try {
      const said = await this.undoer.undo(new AbortController().signal);
      this.history.markUndone(entry.id);
      this.audit(`${new Date().toISOString()} undo (the person): ${said}`);
      void vscode.window.setStatusBarMessage(`$(discard) ${plainText(said).replace(/\$\(/g, '$ (')}`, 5000);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.audit(`${new Date().toISOString()} undo not done: ${message}`);
      void vscode.window.showWarningMessage(plainText(message));
    }
    void this.refresh();
  }

  private async clear(): Promise<void> {
    const pick = await vscode.window.showWarningMessage('Clear the app control history?', { modal: true, detail: 'The action log (FriedLiver: System Actions) is not affected.' }, 'Clear');
    if (pick !== 'Clear') return;
    this.history.clear();
    void this.refresh();
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.panel?.dispose();
  }
}
