// FriedLiver in Restricted Mode (package.json: untrustedWorkspaces "limited"). Only this runs: the Agents, Chats and
// Images views show why nothing starts and a Trust button (shared/restricted.ts), FriedLiver's commands say the same,
// and once the folder is trusted the extension host restarts so FriedLiver starts in full. No agent, no file of the
// folder, no setting of the folder's, no process: test/restricted.test.ts checks what this module may import.
import * as vscode from 'vscode';
import { parseRestrictedMessage, RESTRICTED, RESTRICTED_COMMANDS } from './shared/restricted';
import { webviewHtml, webviewOptions } from './host/webviews';

export const RESTRICTED_VIEWS = ['friedliver.agents', 'friedliver.chats', 'friedliver.images'] as const;

export function activateRestricted(context: vscode.ExtensionContext): void {
  const run = (type: 'trust' | 'openFolder') => void vscode.commands.executeCommand(RESTRICTED_COMMANDS[type]);
  for (const id of RESTRICTED_VIEWS) {
    context.subscriptions.push(
      vscode.window.registerWebviewViewProvider(id, {
        resolveWebviewView: (view) => {
          view.webview.options = webviewOptions(context.extensionUri);
          view.webview.html = webviewHtml(view.webview, context.extensionUri, 'restricted', RESTRICTED.title);
          view.webview.onDidReceiveMessage((raw: unknown) => {
            const m = parseRestrictedMessage(raw);
            if (m && m.type !== 'ready') run(m.type);
          });
        },
      }),
    );
  }
  // The Accounts tree is empty; its welcome text (package.json viewsWelcome, when !isWorkspaceTrusted) says why.
  context.subscriptions.push(vscode.window.registerTreeDataProvider('friedliver.accounts', { getTreeItem: (n: vscode.TreeItem) => n, getChildren: () => [] }));
  // Every FriedLiver command answers with the same, instead of "command not found".
  const commands = (context.extension.packageJSON as { contributes?: { commands?: { command: string }[] } }).contributes?.commands ?? [];
  for (const { command } of commands) {
    context.subscriptions.push(
      vscode.commands.registerCommand(command, async () => {
        const pick = await vscode.window.showInformationMessage(`${RESTRICTED.title}. ${RESTRICTED.why}`, RESTRICTED.trust);
        if (pick) run('trust');
      }),
    );
  }
  // Trusted: start again with everything (VS Code restarts the extension host; open editors and terminals stay).
  context.subscriptions.push(vscode.workspace.onDidGrantWorkspaceTrust(() => void vscode.commands.executeCommand('workbench.action.restartExtensionHost')));
}
