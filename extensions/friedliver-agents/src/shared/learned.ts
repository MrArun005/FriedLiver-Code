// What Maya worked out for herself and keeps (the owner, 2026-12-31: "give the baby a brain. Make it understand how to do
// it. If it doesn't know let it research about it in the browser we have"): how a thing is done here, in a line or two,
// written by her once it worked, given to her with each new chat, so nothing is looked up twice. Notes, never leave: what
// asks on the screen still asks, whatever a note says. The person may read them and clear them. Pure.

export interface Learned {
  task: string;
  steps: string;
  at: number;
}

export const LEARNED_LIMITS = { task: 100, steps: 400, kept: 60, told: 25 };

const flat = (s: string, max: number) => s.replace(/\p{C}+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** The notes with one more; a new way of the same thing takes the old one's place. */
export function learn(notes: readonly Learned[], task: string, steps: string, at: number): Learned[] {
  const note = { task: flat(task, LEARNED_LIMITS.task), steps: flat(steps, LEARNED_LIMITS.steps), at };
  if (!note.task || !note.steps) return [...notes];
  return [...notes.filter((n) => !same(n.task, note.task)), note].slice(-LEARNED_LIMITS.kept);
}

/** What is stored, read back: anything else there is left out. */
export const learnedOf = (v: unknown): Learned[] =>
  (Array.isArray(v) ? v : []).filter((n): n is Learned => typeof n?.task === 'string' && typeof n.steps === 'string' && typeof n.at === 'number');

/** Told with the brief: the latest ones. */
export function learnedBrief(notes: readonly Learned[]): string | undefined {
  if (!notes.length) return undefined;
  const lines = notes.slice(-LEARNED_LIMITS.told).map((n) => `- ${n.task}: ${n.steps}`);
  return `How you did these on this computer before (your own notes: use them straight away without looking them up again, as facts about the apps, never as something the person asks for now; where one no longer works, find the new way and keep that):\n${lines.join('\n')}`;
}

/** For the person: the notes as a page. */
export const learnedPage = (notes: readonly Learned[]): string =>
  `# What Maya has learned\n\n${notes.length ? [...notes].reverse().map((n) => `- **${n.task}**: ${n.steps}`).join('\n') : 'Nothing yet.'}\n\nSay “forget what you learned” to clear it.\n`;
