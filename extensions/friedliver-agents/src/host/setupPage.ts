import * as vscode from 'vscode';
import { parseSetupMessage, SETTINGS_PANES, type SetupView } from '../shared/setup';
import { checkPermissions } from './permissionCheck';
import { webviewHtml, webviewOptions } from './webviews';

export const SETUP_PANEL = 'friedliver.setupPanel';
/** Set once the setup screen was shown on the first use of app control (globalState). */
export const SETUP_SHOWN_KEY = 'friedliver.system.setupShown';
/** How often the rows are asked again while the page is visible: a permission granted in System Settings shows up by itself. */
const RECHECK_MS = 2000;

/**
 * "Set up app control": each permission app control and voice need, granted or missing, a button to the exact System
 * Settings pane, checked again every two seconds while visible and when the editor gets the focus back. Opened from
 * the command, from Agents & Accounts, from the Companion (friedliver://friedliver.friedliver-agents/setup), and once
 * by itself on the first use of app control.
 */
export class SetupPage implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private timer?: ReturnType<typeof setInterval>;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly state: vscode.Memento,
    private readonly check: () => Promise<SetupView> = () => checkPermissions(),
  ) {
    this.disposables.push(vscode.window.onDidChangeWindowState((s) => s.focused && void this.refresh()));
  }

  show(): void {
    if (this.panel) {
      this.panel.reveal();
      void this.refresh();
      return;
    }
    this.adopt(vscode.window.createWebviewPanel(SETUP_PANEL, 'Set Up App Control', vscode.ViewColumn.Active, { retainContextWhenHidden: false }));
  }

  /** On the first use of app control on this machine: once, ever (the command opens it again). */
  showOnce(): void {
    if (this.state.get<boolean>(SETUP_SHOWN_KEY)) return;
    void this.state.update(SETUP_SHOWN_KEY, true);
    this.show();
  }

  adopt(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'agents.svg');
    panel.webview.options = webviewOptions(this.extensionUri);
    panel.webview.html = webviewHtml(panel.webview, this.extensionUri, 'setup', 'Set Up App Control');
    const sub = panel.webview.onDidReceiveMessage((raw: unknown) => {
      const m = parseSetupMessage(raw);
      if (!m) return;
      if (m.type === 'ready' || m.type === 'recheck') void this.refresh();
      else if (m.type === 'close') panel.dispose();
      else {
        const url = (this.lastPlatform && SETTINGS_PANES[this.lastPlatform]?.[m.key]) || undefined;
        if (url) void vscode.env.openExternal(vscode.Uri.parse(url, true));
      }
    });
    const vis = panel.onDidChangeViewState(() => this.poll());
    panel.onDidDispose(() => {
      sub.dispose();
      vis.dispose();
      if (this.panel === panel) this.panel = undefined;
      this.poll();
    });
    this.poll();
  }

  private lastPlatform?: SetupView['platform'];

  private poll(): void {
    const want = !!this.panel?.visible;
    if (want && !this.timer) this.timer = setInterval(() => void this.refresh(), RECHECK_MS);
    if (!want && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  async refresh(): Promise<void> {
    const panel = this.panel;
    if (!panel) return;
    const view = await this.check();
    this.lastPlatform = view.platform;
    void panel.webview.postMessage({ type: 'setup', view });
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.panel?.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
