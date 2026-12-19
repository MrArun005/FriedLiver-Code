/**
 * VS Code's notification has room for about three short buttons: more are cut to "All…", "D…", "Sh…" and can't be
 * told apart (a tester's -24 run, six buttons on a clipboard request). The deciding answers and Show come first; the
 * rest (Allow for this chat, Always allow, Manage) stay on the decision's own card in the chat, which Show opens.
 */
export const TOAST_MAX_BUTTONS = 3;

/** The buttons a notification keeps first, in this order of need. */
const FIRST: readonly string[] = ['Allow', 'Run', 'Deny', 'Show'];

/** At most `max` of the buttons, the most needed ones, in the order they were given. */
export function toastButtons<T extends { title: string }>(buttons: readonly T[], max = TOAST_MAX_BUTTONS): T[] {
  const rank = (b: T, i: number) => (FIRST.includes(b.title) ? FIRST.indexOf(b.title) : FIRST.length + i);
  const kept = new Set(
    buttons
      .map((b, i) => ({ b, r: rank(b, i) }))
      .sort((x, y) => x.r - y.r)
      .slice(0, Math.max(0, max))
      .map((x) => x.b),
  );
  return buttons.filter((b) => kept.has(b));
}
