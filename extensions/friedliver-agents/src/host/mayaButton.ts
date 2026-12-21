// The Maya item on the left of the status bar (friedliver.maya.statusBar): whether she is running (linked to this
// window), installed or not, and whether hands-free is on. A click opens her menu: open or get her, hands-free on or off
// (the existing commands, so turning it on still asks on its modal), the spending limit, the setup.
import * as vscode from 'vscode';
import { mayaPicks, mayaStatus, mayaSupported, type MayaState } from '../shared/maya';
import { controlPlatform } from './controlPlatform';
import { mayaState, openMaya, type MayaOpened, type MayaSystem } from './maya';
import { RELEASES_PAGE } from './updateCheck';

/** The Companion has its own releases (companion-v*): the releases page, filtered to them. */
export const MAYA_DOWNLOADS = `${RELEASES_PAGE}?q=Companion`;

export class MayaButton implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem('friedliver.maya', vscode.StatusBarAlignment.Left, 1);
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly sys: MayaSystem,
    /** Whether a Companion is linked to this window's voice link now. */
    private readonly linked: () => boolean,
    onLinked: vscode.Event<unknown>,
  ) {
    this.item.name = 'Maya';
    this.item.command = 'friedliver.maya.menu';
    this.disposables.push(
      this.item,
      vscode.commands.registerCommand('friedliver.maya.open', () => this.open()),
      vscode.commands.registerCommand('friedliver.maya.menu', () => this.menu()),
      onLinked(() => this.refresh()),
      vscode.window.onDidChangeWindowState((w) => w.focused && this.refresh()),
      vscode.workspace.onDidChangeConfiguration((e) => (e.affectsConfiguration('friedliver.maya.statusBar') || e.affectsConfiguration('friedliver.system.handsFree')) && this.refresh()),
    );
    this.refresh();
  }

  state(): MayaState {
    return mayaState(this.sys, this.linked());
  }

  /** Hands-free counts from the user's own settings only (as everywhere else). */
  handsFree(): boolean {
    return vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>('handsFree')?.globalValue === true;
  }

  refresh(): void {
    const on = mayaSupported(this.sys.platform) && vscode.workspace.getConfiguration('friedliver.maya').get<boolean>('statusBar', true) !== false;
    if (!on) return this.item.hide();
    const { text, tooltip } = mayaStatus(this.state(), this.handsFree(), this.sys.platform);
    this.item.text = text;
    this.item.tooltip = tooltip;
    this.item.show();
  }

  /** FriedLiver: Open Maya. */
  async open(): Promise<MayaOpened> {
    const opened = await openMaya(this.sys, this.linked(), {
      info: (message, ...actions) => vscode.window.showInformationMessage(message, ...actions),
      openDownloads: () => void vscode.env.openExternal(vscode.Uri.parse(MAYA_DOWNLOADS, true)),
    });
    this.refresh();
    return opened;
  }

  /** The status-bar item's click: a small menu of commands the editor already has. */
  async menu(): Promise<void> {
    const state = this.state();
    const handsFree = this.handsFree();
    const words: Record<MayaState, string> = { running: 'Maya is running', installed: 'Maya is installed', missing: "Maya isn't installed" };
    const chosen = await vscode.window.showQuickPick(
      mayaPicks(state, handsFree, this.sys.platform, controlPlatform(this.sys.platform) !== null).map((p) => ({ label: p.label, description: p.description, command: p.command })),
      { title: 'Maya', placeHolder: `${words[state]} · hands-free is ${handsFree ? 'on' : 'off'}` },
    );
    if (chosen) await vscode.commands.executeCommand(chosen.command);
    this.refresh();
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
