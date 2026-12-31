import * as vscode from 'vscode';
import type { ActionHistory } from './actionHistory';
import { plainText } from './notify';

/** What taking the last action back needs (system.ts SystemControl.undoable/undo). */
export interface Undoer {
  undoable(): { seq: number; words: string } | undefined;
  undo(signal: AbortSignal): Promise<string>;
}

/** What Settings, History can do besides show (accountsPage.ts): take the last action back, or clear the list. Both ask first. */
export class HistoryPage {
  constructor(
    readonly history: ActionHistory,
    private readonly undoer: Undoer,
    private readonly audit: (line: string) => void,
  ) {}

  /** "Undo last action" (the page's button and FriedLiver: Undo Last App Action): asks, then undoes once. */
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
  }

  async clear(): Promise<void> {
    const pick = await vscode.window.showWarningMessage('Clear the app control history?', { modal: true, detail: 'The action log (FriedLiver: System Actions) is not affected.' }, 'Clear');
    if (pick !== 'Clear') return;
    this.history.clear();
  }
}
