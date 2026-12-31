import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { numberedChanges, type FileChanges } from '../shared/diff';
import { chatRef } from '../shared/names';
import * as vscode from 'vscode';
import * as git from '@friedliver/main/workspace/git';
import type { AgentCore } from './core';

/** Read-only documents with a file's content from before a chat changed it. */
export const BEFORE_SCHEME = 'friedliver-before';

function beforeUri(chatId: string, file: string): vscode.Uri {
  return vscode.Uri.from({ scheme: BEFORE_SCHEME, path: `/${chatId}/${path.basename(file)}`, query: new URLSearchParams({ file }).toString() });
}

/** Serves the "before" side of a chat's diffs from its turn log. */
export function registerBeforeProvider(core: () => AgentCore): vscode.Disposable {
  return vscode.workspace.registerTextDocumentContentProvider(BEFORE_SCHEME, {
    async provideTextDocumentContent(uri) {
      const chatId = uri.path.split('/')[1];
      const file = new URLSearchParams(uri.query).get('file');
      if (!chatId || !file || !core().chat(chatId)) return '';
      // Only files the chat touched, so this can't be used to read anything else.
      if (!core().touchedFiles(chatId).includes(file)) return '';
      return (await core().beforeChat(chatId, file)) ?? '';
    },
  });
}

/** What a chat changed, to read beside it: each file with its changed lines. Empty when there is no record of before. */
export async function chatChanges(core: AgentCore, chatId: string): Promise<FileChanges[]> {
  const wt = core.worktree(chatId);
  const pairs: { file: string; before: () => Promise<string | null | undefined> }[] = wt
    ? (await git.worktreeChanges(wt.repo, wt)).map((f) => ({ file: path.join(wt.path, f.path), before: () => text(path.join(wt.repo, f.path)) }))
    : core.touchedFiles(chatId).map((file) => ({ file, before: () => core.beforeChat(chatId, file) }));
  const read = await Promise.all(pairs.slice(0, MOST_FILES).map(async (p) => ({ file: p.file, before: await p.before(), after: await text(p.file) })));
  return read
    .filter((f) => f.before !== undefined)
    .map((f) => numberedChanges(f.file, f.before, f.after))
    .filter((c) => c.lines.length > 0);
}

/** Files shown beside a chat; past them the editor's own view of the changes serves better. */
const MOST_FILES = 60;

/** A file's text, or null when it isn't there or is no text to read. */
async function text(file: string): Promise<string | null> {
  const bytes = await readFile(file).catch(() => null);
  return bytes && bytes.length < 2_000_000 && !bytes.includes(0) ? bytes.toString('utf8') : null;
}

/**
 * What a chat changed, in VS Code's multi-file diff: a task's worktree
 * against the main checkout, or the files a chat touched against how they
 * were before it. Falls back to a list of the files when there is no record
 * of before (a chat restored from an earlier window).
 */
export async function viewChanges(core: AgentCore, chatId: string): Promise<void> {
  const chat = core.chat(chatId);
  if (!chat) return;
  const wt = core.worktree(chatId);
  if (wt) {
    const files = await git.worktreeChanges(wt.repo, wt);
    if (!files.length) {
      void vscode.window.showInformationMessage('Nothing has changed in this task’s worktree yet.');
      return;
    }
    const list = files.map((f) => {
      const main = vscode.Uri.file(path.join(wt.repo, f.path));
      const task = vscode.Uri.file(path.join(wt.path, f.path));
      return [task, f.status === 'A' ? undefined : main, f.status === 'D' ? undefined : task];
    });
    await vscode.commands.executeCommand('vscode.changes', `${chatRef(chat)}: ${wt.branch} vs the main checkout`, list);
    return;
  }

  const touched = core.touchedFiles(chatId);
  if (!touched.length) {
    void vscode.window.showInformationMessage(`${chatRef(chat)} hasn’t changed any files.`);
    return;
  }
  const before = await Promise.all(touched.map((f) => core.beforeChat(chatId, f)));
  const known = touched.filter((_, n) => before[n] !== undefined);
  if (known.length) {
    const list = known.map((f) => [vscode.Uri.file(f), before[touched.indexOf(f)] === null ? undefined : beforeUri(chatId, f), vscode.Uri.file(f)]);
    await vscode.commands.executeCommand('vscode.changes', `${chatRef(chat)}: changes since the chat started`, list);
    return;
  }
  const picked = await vscode.window.showQuickPick(
    touched.map((f) => ({ label: path.basename(f), description: vscode.workspace.asRelativePath(f), file: f })),
    { title: `Files changed in ${chatRef(chat)}`, placeHolder: 'Open a file' },
  );
  if (picked) await vscode.window.showTextDocument(vscode.Uri.file(picked.file), { preview: true });
}
