// The agent's changes in the editor, as the Editor board draws them: its lines on green, with Keep and Undo under
// them. Keep takes the marks away; Undo puts the file back as it was before the chat (the editor's own undo brings it back).
import path from 'node:path';
import * as vscode from 'vscode';
import { openChanges } from '../shared/keepChanges';
import type { AgentCore } from './core';

export class KeepChanges implements vscode.Disposable, vscode.CodeLensProvider {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.changed.event;
  /** What a file held when its changes were kept: only what comes after is marked. */
  private readonly kept = new Map<string, string>();
  private readonly disposables: vscode.Disposable[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly mark = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('friedliver.agentChangeBackground'),
  });

  constructor(private readonly core: AgentCore) {
    const soon = () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.draw(), 150);
    };
    this.disposables.push(
      this.changed,
      this.mark,
      { dispose: core.onAction(soon) },
      vscode.languages.registerCodeLensProvider({ scheme: 'file' }, this),
      vscode.window.onDidChangeVisibleTextEditors(soon),
      vscode.workspace.onDidChangeTextDocument((e) => e.document.uri.scheme === 'file' && soon()),
      vscode.commands.registerCommand('friedliver.changes.keep', (uri: vscode.Uri) => this.keep(uri)),
      vscode.commands.registerCommand('friedliver.changes.undo', (uri: vscode.Uri) => this.undo(uri)),
    );
    soon();
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const d of this.disposables) d.dispose();
  }

  /** The file as it was before the agent changed it, or as it was last kept; undefined when no chat here changed it. */
  private async before(file: string): Promise<string | null | undefined> {
    const kept = this.kept.get(file);
    if (kept !== undefined) return kept;
    for (const chat of [...this.core.snapshot.chats].sort((a, b) => b.lastActivity - a.lastActivity)) {
      if (!chat.files.some((f) => path.resolve(chat.cwd, f) === file)) continue;
      const before = await this.core.beforeChat(chat.id, file);
      if (before !== undefined) return before;
    }
    return undefined;
  }

  private async changes(doc: vscode.TextDocument) {
    const before = await this.before(doc.uri.fsPath);
    return before === undefined ? undefined : openChanges(before?.replace(/\r\n/g, '\n') ?? null, doc.getText().replace(/\r\n/g, '\n'));
  }

  private async draw(): Promise<void> {
    for (const editor of vscode.window.visibleTextEditors) {
      // A diff shows its own colours (its two sides have no column).
      if (editor.document.uri.scheme !== 'file' || editor.viewColumn === undefined) continue;
      const found = await this.changes(editor.document);
      editor.setDecorations(this.mark, (found?.added ?? []).map(([a, b]) => new vscode.Range(a, 0, b, 0)));
    }
    this.changed.fire();
  }

  async provideCodeLenses(doc: vscode.TextDocument): Promise<vscode.CodeLens[]> {
    const found = await this.changes(doc);
    if (!found) return [];
    const at = new vscode.Range(found.at, 0, found.at, 0);
    return [
      new vscode.CodeLens(at, { title: 'Keep', tooltip: 'Keep the agent’s changes', command: 'friedliver.changes.keep', arguments: [doc.uri] }),
      new vscode.CodeLens(at, { title: 'Undo', tooltip: 'Undo the agent’s changes', command: 'friedliver.changes.undo', arguments: [doc.uri] }),
    ];
  }

  private async keep(uri: vscode.Uri): Promise<void> {
    const doc = await vscode.workspace.openTextDocument(uri);
    this.kept.set(uri.fsPath, doc.getText());
    await this.draw();
  }

  private async undo(uri: vscode.Uri): Promise<void> {
    const before = await this.before(uri.fsPath);
    if (before === undefined) return;
    const edit = new vscode.WorkspaceEdit();
    if (before === null) edit.deleteFile(uri, { ignoreIfNotExists: true });
    else {
      const doc = await vscode.workspace.openTextDocument(uri);
      edit.replace(uri, new vscode.Range(0, 0, doc.lineCount, 0), before);
    }
    if (!(await vscode.workspace.applyEdit(edit))) throw new Error('The file could not be put back.');
    if (before !== null) await (await vscode.workspace.openTextDocument(uri)).save();
    await this.draw();
  }
}
