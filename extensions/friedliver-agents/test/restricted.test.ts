// Restricted Mode (src/restricted.ts, shared/restricted.ts): in a folder VS Code doesn't trust, FriedLiver's views say
// why nothing starts and offer VS Code's own trust dialog; nothing else of FriedLiver runs there.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const calls: { kind: string; id: string }[] = [];
const views = new Map<string, { resolveWebviewView(v: unknown): void }>();
let granted: (() => void) | undefined;
vi.mock('vscode', () => ({
  env: { appName: 'FriedLiver' },
  Uri: { joinPath: (base: { path: string }, ...parts: string[]) => ({ path: [base.path, ...parts].join('/') }) },
  workspace: { workspaceFolders: [{ name: 'new-project' }], getConfiguration: () => ({ get: (_k: string, d: unknown) => d }), onDidGrantWorkspaceTrust: (fn: () => void) => ((granted = fn), { dispose() {} }) },
  window: {
    registerWebviewViewProvider: (id: string, p: { resolveWebviewView(v: unknown): void }) => (views.set(id, p), calls.push({ kind: 'view', id }), { dispose() {} }),
    registerTreeDataProvider: (id: string) => (calls.push({ kind: 'tree', id }), { dispose() {} }),
    showInformationMessage: async () => undefined,
  },
  commands: {
    registerCommand: (id: string) => (calls.push({ kind: 'command', id }), { dispose() {} }),
    executeCommand: async (id: string) => void calls.push({ kind: 'run', id }),
  },
}));

const root = path.join(__dirname, '..');
const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

describe('Restricted Mode', () => {
  it('the manifest: limited support, said plainly, and the Accounts view’s welcome offers the trust dialog', () => {
    expect(manifest.capabilities.untrustedWorkspaces.supported).toBe('limited');
    expect(manifest.capabilities.untrustedWorkspaces.description).toMatch(/no agent starts/);
    const welcome = manifest.contributes.viewsWelcome.find((w: { view: string; when?: string }) => w.view === 'friedliver.accounts' && w.when === '!isWorkspaceTrusted');
    expect(welcome.contents).toContain('[Trust this folder…](command:workbench.trust.manage)');
  });

  it('activate stops at Restricted Mode before anything else starts', () => {
    const src = readFileSync(path.join(root, 'src/extension.ts'), 'utf8');
    const body = src.slice(src.indexOf('export async function activate('));
    const first = body.split('\n').slice(1).find((l) => l.trim() && !l.trim().startsWith('//'));
    expect(first?.trim()).toBe('if (!vscode.workspace.isTrusted) return activateRestricted(context);');
  });

  it('the restricted module reaches nothing but the views: no agents, files, processes or network', () => {
    const imports = (file: string) => [...readFileSync(path.join(root, file), 'utf8').matchAll(/^import .* from '([^']+)';/gm)].map((m) => m[1]);
    expect(imports('src/restricted.ts').sort()).toEqual(['./host/webviews', './shared/restricted', 'vscode']);
    expect(imports('src/shared/restricted.ts')).toEqual([]);
    expect(imports('src/host/webviews.ts').filter((i) => !i.startsWith('../shared/'))).toEqual(['node:crypto', 'vscode']);
  });

  it('each view shows the trust page; only Trust and Open Folder do anything; trusted, FriedLiver starts in full', async () => {
    const { activateRestricted, RESTRICTED_VIEWS } = await import('../src/restricted');
    const subs: unknown[] = [];
    const state = new Map<string, unknown>();
    const workspaceState = { get: (k: string) => state.get(k), update: async (k: string, v: unknown) => void state.set(k, v) };
    activateRestricted({ subscriptions: subs, extensionUri: { path: '/ext' }, extension: { packageJSON: manifest }, workspaceState } as never);
    // A folder opened in Restricted Mode for the first time shows the Agents container (its trust page), not a blank bar.
    await vi.waitFor(() => expect(calls.filter((c) => c.kind === 'run').map((c) => c.id)).toEqual(['workbench.view.extension.friedliver']));
    expect(state.get('friedliver.revealed')).toBe(true);
    calls.splice(0, calls.length, ...calls.filter((c) => c.kind !== 'run'));
    expect(calls.filter((c) => c.kind === 'view').map((c) => c.id)).toEqual([...RESTRICTED_VIEWS]);
    expect(calls.filter((c) => c.kind === 'tree').map((c) => c.id)).toEqual(['friedliver.accounts']);
    // Every contributed command answers (with the same words), none does its work.
    expect(calls.filter((c) => c.kind === 'command').length).toBe(manifest.contributes.commands.length);
    let onMessage: ((m: unknown) => void) | undefined;
    const webview = { options: {}, html: '', cspSource: 'csp', asWebviewUri: (u: { path: string }) => ({ toString: () => `res:${u.path}` }), onDidReceiveMessage: (fn: (m: unknown) => void) => ((onMessage = fn), { dispose() {} }) };
    views.get('friedliver.agents')!.resolveWebviewView({ webview });
    expect(webview.html).toContain('data-surface="restricted"');
    expect(webview.html).toContain('dist/restricted.js');
    onMessage!({ type: 'openLink', url: 'https://evil.test' });
    onMessage!({ type: 'newChat', agent: 'claude' });
    onMessage!({ type: 'trust', command: 'rm -rf /' });
    onMessage!({ type: 'openFolder' });
    expect(calls.filter((c) => c.kind === 'run').map((c) => c.id)).toEqual(['workbench.trust.manage', 'workbench.action.files.openFolder']);
    granted!();
    // Once per folder: the next start in Restricted Mode leaves the side bar as the person left it.
    activateRestricted({ subscriptions: [], extensionUri: { path: '/ext' }, extension: { packageJSON: manifest }, workspaceState } as never);
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.filter((c) => c.kind === 'run' && c.id === 'workbench.view.extension.friedliver')).toEqual([]);
    expect(calls.filter((c) => c.kind === 'run').at(-1)?.id).toBe('workbench.action.restartExtensionHost');
  });
});
