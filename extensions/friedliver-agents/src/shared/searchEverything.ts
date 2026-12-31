// What Search shows for the words typed: tasks, files, then what to do with them. No VS Code API here.
import { age, type ChatView } from './model';
import { filterChats, openChats, sortChats, statusOf } from './view';

export interface SearchRow {
  kind: 'task' | 'file' | 'start';
  group: 'Tasks' | 'Files' | 'Do';
  /** A chat's id, a file's path in the project, or the words of a new task. */
  id: string;
  label: string;
  /** At the row's end: how a task stands or when it last did something, a file's folder, the key. */
  end: string;
}

const STANDS = { 'needs-you': 'Needs you', working: 'Working', error: 'Problem' } as Record<string, string | undefined>;

export function searchRows(chats: ChatView[], files: string[], query: string, now: number): SearchRow[] {
  const words = query.trim();
  const tasks = sortChats(filterChats(openChats(chats), words), { key: 'activity', dir: 'asc' }).slice(0, words ? 5 : 8);
  return [
    ...tasks.map((c): SearchRow => ({ kind: 'task', group: 'Tasks', id: c.id, label: c.title, end: STANDS[statusOf(c)] ?? age(c.lastActivity, now) })),
    ...files.map((f): SearchRow => {
      const at = f.lastIndexOf('/');
      return { kind: 'file', group: 'Files', id: f, label: f.slice(at + 1), end: at < 0 ? '' : f.slice(0, at) };
    }),
    ...(words ? [{ kind: 'start', group: 'Do', id: words, label: `Start a task: ${words}`, end: tasks.length || files.length ? '' : 'Return' } as SearchRow] : []),
  ];
}
