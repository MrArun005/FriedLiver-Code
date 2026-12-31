// Search (the side bar's, and FriedLiver: Search): one box over the tasks, the project's files and what to do with the words.
import path from 'node:path';
import * as vscode from 'vscode';
import type { ChatView } from '../shared/model';
import { searchRows, type SearchRow } from '../shared/searchEverything';

export interface SearchDeps {
  chats(): ChatView[];
  openChat(id: string): Promise<unknown>;
  start(text: string): Promise<unknown>;
}

type Item = vscode.QuickPickItem & { row?: SearchRow };
const ICON = { task: 'list-unordered', file: 'file', start: 'add' } as const;
/** Characters with a meaning in a file pattern: matched as any one character, never as a pattern. */
const PATTERN = /[[\]{}()*?!,\\/]/g;

export function searchEverything(deps: SearchDeps): Promise<void> {
  const pick = vscode.window.createQuickPick<Item>();
  pick.placeholder = 'Search tasks and files, or say what to do';
  // Groups stay in their order while you type, instead of one list by match.
  (pick as unknown as { sortByLabel: boolean }).sortByLabel = false;
  let turn = 0;
  let looking: vscode.CancellationTokenSource | undefined;
  const show = (files: string[]) => {
    const rows = searchRows(deps.chats(), files, pick.value, Date.now());
    let group = '';
    pick.items = rows.flatMap((row): Item[] => {
      const item: Item = { label: row.label, description: row.end, iconPath: new vscode.ThemeIcon(ICON[row.kind]), alwaysShow: true, row };
      if (row.group === group) return [item];
      group = row.group;
      return [{ label: group, kind: vscode.QuickPickItemKind.Separator }, item];
    });
  };
  const look = async () => {
    const mine = ++turn;
    looking?.cancel();
    looking?.dispose();
    looking = undefined;
    const words = pick.value.trim();
    show([]);
    if (words.length < 2) return;
    const cancel = (looking = new vscode.CancellationTokenSource());
    await new Promise((r) => setTimeout(r, 120));
    if (mine !== turn) return;
    const any = [...words.replace(PATTERN, '?')].map((c) => (/[a-z]/i.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : c)).join('');
    const found = await Promise.resolve(vscode.workspace.findFiles(`**/*${any}*`, undefined, 6, cancel.token)).catch(() => []);
    if (mine === turn) show(found.map((f) => vscode.workspace.asRelativePath(f)));
  };
  return new Promise((done) => {
    pick.onDidChangeValue(() => void look());
    pick.onDidAccept(async () => {
      const row = pick.activeItems[0]?.row;
      pick.hide();
      if (row?.kind === 'task') await deps.openChat(row.id);
      else if (row?.kind === 'start') await deps.start(row.id);
      else if (row?.kind === 'file') {
        const [file] = await vscode.workspace.findFiles(new vscode.RelativePattern(folderOf(row.id), pathIn(row.id)), undefined, 1);
        if (file) await vscode.commands.executeCommand('vscode.open', file);
      }
    });
    pick.onDidHide(() => {
      turn++;
      looking?.cancel();
      looking?.dispose();
      pick.dispose();
      done();
    });
    show([]);
    pick.show();
  });
}

const several = () => (vscode.workspace.workspaceFolders?.length ?? 0) > 1;
/** With several folders a relative path starts with its folder's name. */
const folderOf = (rel: string) => (several() && vscode.workspace.workspaceFolders!.find((f) => rel.startsWith(`${f.name}/`))) || vscode.workspace.workspaceFolders![0];
const pathIn = (rel: string) => (several() ? path.posix.relative(folderOf(rel).name, rel) : rel);
