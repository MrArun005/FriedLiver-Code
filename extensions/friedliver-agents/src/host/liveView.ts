// The Live panel (shared/liveWrite.ts): a page or drawing an agent wrote, typed in line by line beside what it looks
// like so far, then the real file. While it plays, the picture is drawn from the text so far in a sandbox with no
// scripts; the finished file then runs in a sandbox of its own (scripts, no access to the editor or this panel), as it
// would in a browser.
import path from 'node:path';
import * as vscode from 'vscode';
import { LIVE_MAX_BYTES, livePace } from '../shared/liveWrite';
import { liveHtml } from './liveHtml';

export const LIVE_PANEL = 'friedliver.livePanel';

export class LiveView implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;

  constructor(private readonly extensionUri: vscode.Uri) {}

  /** Plays `content` (just written to `file` by `agent`) in the Live panel beside the active editor. */
  show(file: string, content: string, agent: string): void {
    const dir = vscode.Uri.file(path.dirname(file));
    const title = `Live: ${path.basename(file)}`;
    if (!this.panel) {
      this.panel = vscode.window.createWebviewPanel(LIVE_PANEL, title, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, localResourceRoots: [dir] });
      this.panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'agents.svg');
      this.panel.onDidDispose(() => (this.panel = undefined));
    } else {
      this.panel.title = title;
      this.panel.webview.options = { enableScripts: true, localResourceRoots: [dir] };
      this.panel.reveal(vscode.ViewColumn.Beside, true);
    }
    const webview = this.panel.webview;
    const src = webview.asWebviewUri(vscode.Uri.file(file)).toString();
    const text = content.length > LIVE_MAX_BYTES ? '' : content;
    webview.html = liveHtml(webview.cspSource, { name: path.basename(file), agent, text, src, pace: livePace(text.split('\n').length) });
  }

  dispose(): void {
    this.panel?.dispose();
  }
}
