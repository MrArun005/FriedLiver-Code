// The same task on several agents, side by side: how far each got, what it said, what it changed, and keep the best.
// Opened from a task's row on All tasks and from its tile on Agents.
import { lastReply, type ChatView } from '../shared/model';
import { agentName, ago, excerpt, fanoutGroups, keepPlan, statusOf, turnsText } from '../shared/view';
import { chatTip } from '../shared/names';
import { Dot, send } from './common';
import { Button, Dialog } from './ui';

/** "1 of 3" for a chat of a fan-out. */
export function ofGroup(chats: ChatView[], chat: ChatView): string | undefined {
  const group = chat.group && fanoutGroups({ chats }).find((g) => g.id === chat.group);
  return group ? `${group.chats.findIndex((c) => c.id === chat.id) + 1} of ${group.chats.length}` : undefined;
}

export function Compare({ chats, id, now, onClose }: { chats: ChatView[]; id: string; now: number; onClose(): void }) {
  const group = fanoutGroups({ chats }).find((g) => g.id === id);
  if (!group) return null;
  const keep = (chatId: string) => {
    const plan = keepPlan(group, chatId);
    if (plan.merge) send({ type: 'merge', chatId: plan.merge });
    for (const other of plan.archive) send({ type: 'archive', chatId: other, archived: true });
    onClose();
  };
  return (
    <Dialog wide dismissable title={group.title} sub={`${group.chats.length} agents did the same task. Keep one; the others go to the archive.`} onClose={onClose}>
      <div className="compare">
        {group.chats.map((c) => (
          <article key={c.id} aria-label={agentName(c.agent)}>
            <header>
              <Dot state={statusOf(c)} />
              <Button variant="text" title={chatTip(c)} onClick={() => send({ type: 'openChat', chatId: c.id })}>
                {agentName(c.agent)}
              </Button>
              <span className="pr-quiet">
                {turnsText(c)} · {c.files.length} file
                {c.files.length === 1 ? '' : 's'} · {ago(c.lastActivity, now)}
              </span>
            </header>
            <p>{excerpt(lastReply(c), 320) || 'No reply yet.'}</p>
            <footer>
              <Button disabled={c.busy} title={c.busy ? 'Still working' : c.branch ? 'Merge this one, archive the others' : 'Archive the others'} onClick={() => keep(c.id)}>
                Keep this one
              </Button>
              <Button variant="quiet" onClick={() => send({ type: 'viewChanges', chatId: c.id })}>
                Changes
              </Button>
            </footer>
          </article>
        ))}
      </div>
    </Dialog>
  );
}
