import * as vscode from 'vscode';
import { parseFlowMessage, type FlowView, type SetupChoices } from '../shared/firstRun';
import type { MayaState } from '../shared/maya';
import { SETTINGS_PANES, type SetupView } from '../shared/setup';
import { checkPermissions } from './permissionCheck';
import { SetupFlow, type FlowDeps } from './setupFlow';
import { webviewHtml, webviewOptions } from './webviews';

export const SETUP_PANEL = 'friedliver.setupPanel';
/** Set once the setup screen opened by itself (the first start, or the first use of app control) (globalState). */
export const SETUP_SHOWN_KEY = 'friedliver.system.setupShown';
/** Set when the person finished the setup: it never opens by itself again; the command still opens it. */
export const SETUP_FINISHED_KEY = 'friedliver.setup.finished';
/** How often the rows are asked again while the page is visible: a permission granted in System Settings shows up by itself. */
const RECHECK_MS = 2000;

/** What the editor gives the setup (extension.ts): settings, Agents & Accounts, the try-it task. */
export interface SetupHost extends Pick<FlowDeps, 'agents' | 'checkAgent' | 'signIn' | 'apply' | 'startDefaults' | 'tryIt' | 'reveal'> {
  /** The choices already saved (the user's own settings, the shared character). */
  load(): Promise<{ choices: SetupChoices }>;
  /** Fires when the agents' sign-in changes, so the tiles follow. */
  onAgentsChanged?: vscode.Event<unknown>;
  /** Maya, the Companion: running (linked to this window), installed or not found (host/maya.ts). */
  maya?(): MayaState;
  /** Whether hands-free is on (the user's own setting). */
  handsFree?(): boolean;
}

/**
 * "Set Up FriedLiver", the first-run setup, in three steps: pick an agent; the OS permissions (each on or not, a
 * button to the exact System Settings pane, asked again every two seconds while visible and when the editor gets the
 * focus back); a harmless try-it task. Finish starts app control (firstRun.ts START). Opened from the command,
 * Settings, the Companion (friedliver://friedliver.friedliver-agents/setup), and by itself once, until it is finished.
 */
export class SetupPage implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private flow?: SetupFlow;
  private timer?: ReturnType<typeof setInterval>;
  private readonly disposables: vscode.Disposable[] = [];
  private lastPlatform?: SetupView['platform'];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly state: vscode.Memento,
    private readonly host?: SetupHost,
    private readonly check: () => Promise<SetupView> = () => checkPermissions(),
  ) {
    this.disposables.push(vscode.window.onDidChangeWindowState((s) => s.focused && void this.refresh()));
    if (host?.onAgentsChanged) this.disposables.push(host.onAgentsChanged(() => this.flow && this.panel && void this.post(this.flow.current())));
  }

  get finished(): boolean {
    return this.state.get<boolean>(SETUP_FINISHED_KEY) === true;
  }

  show(): void {
    if (this.panel) {
      this.panel.reveal();
      void this.refresh();
      return;
    }
    this.adopt(vscode.window.createWebviewPanel(SETUP_PANEL, 'Set Up FriedLiver', vscode.ViewColumn.Active, { retainContextWhenHidden: true }));
  }

  /** By itself, once (the first start, or the first use of app control), and never after it was finished. */
  showOnce(): void {
    if (this.finished || this.state.get<boolean>(SETUP_SHOWN_KEY)) return;
    void this.state.update(SETUP_SHOWN_KEY, true);
    this.show();
  }

  /** The first use of app control: only where the system still has to allow it. With nothing to grant, the work goes on undisturbed. */
  async showIfNeeded(): Promise<void> {
    if (this.finished || this.state.get<boolean>(SETUP_SHOWN_KEY)) return;
    const { rows } = await this.check();
    if (rows.some((r) => (r.key === 'accessibility' || r.key === 'screen') && r.state === 'missing')) this.showOnce();
  }

  /** A voice request reached the editor: the try-it step says it was heard. */
  voiceHeard(text: string): void {
    this.flow?.voiceHeard(text);
  }

  adopt(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'agents.svg');
    panel.webview.options = webviewOptions(this.extensionUri);
    panel.webview.html = webviewHtml(panel.webview, this.extensionUri, 'setup', 'Set Up FriedLiver');
    const host = this.host;
    const flow = new SetupFlow({
      check: async () => {
        const v = await this.check();
        this.lastPlatform = v.platform;
        return v;
      },
      agents: () => host?.agents() ?? [],
      checkAgent: (a) => host?.checkAgent(a) ?? Promise.resolve(),
      signIn: (a) => host?.signIn(a),
      load: async () => ({ ...((await host?.load()) ?? { choices: {} }), finished: this.finished }),
      apply: (c) => host?.apply(c) ?? Promise.resolve(c),
      startDefaults: () => host?.startDefaults() ?? Promise.resolve(),
      finish: async () => {
        await this.state.update(SETUP_FINISHED_KEY, true);
        await this.state.update(SETUP_SHOWN_KEY, true);
      },
      tryIt: (progress) => host?.tryIt(progress) ?? Promise.resolve({ status: 'failed', steps: [], error: 'App control is not available here.' }),
      openPane: (key) => {
        const url = (this.lastPlatform && SETTINGS_PANES[this.lastPlatform]?.[key as never]) || undefined;
        if (url) void vscode.env.openExternal(vscode.Uri.parse(url, true));
      },
      reveal: () => host?.reveal(),
      // FriedLiver: Open Maya (host/mayaButton.ts): starts her where her installer put her, or offers her downloads.
      openMaya: () => vscode.commands.executeCommand('friedliver.maya.open'),
      ...(host?.maya ? { maya: () => host.maya?.() ?? 'missing' } : {}),
      // Its modal asks before hands-free is on; the page only asks for the command.
      handsFreeOn: () => vscode.commands.executeCommand('friedliver.system.handsFreeOn'),
      handsFree: () => host?.handsFree?.() === true,
      post: (view) => void this.post(view),
      close: () => panel.dispose(),
      now: () => Date.now(),
    });
    this.flow = flow;
    const sub = panel.webview.onDidReceiveMessage((raw: unknown) => {
      const m = parseFlowMessage(raw);
      if (m) void flow.handle(m);
    });
    const vis = panel.onDidChangeViewState(() => this.poll());
    panel.onDidDispose(() => {
      sub.dispose();
      vis.dispose();
      if (this.panel === panel) {
        this.panel = undefined;
        this.flow = undefined;
      }
      this.poll();
    });
    this.poll();
  }

  private async post(view: FlowView): Promise<void> {
    await this.panel?.webview.postMessage({ type: 'flow', view });
  }

  private poll(): void {
    const want = !!this.panel?.visible;
    if (want && !this.timer) this.timer = setInterval(() => void this.refresh(), RECHECK_MS);
    if (!want && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  async refresh(): Promise<void> {
    if (this.panel && this.flow) await this.flow.refresh();
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.panel?.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
