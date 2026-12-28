// "Open Notepad and type hello": the plain text editor and words given exactly, done with no model (host/quickTask.ts).
// Pure: the words, and whether the document an outline shows is empty.

export interface TypeTask {
  /** The plain text editor of this computer. */
  app: 'Notepad' | 'TextEdit';
  write: string;
}

const LEAD = '(?:(?:hey maya|maya|ok|okay|now|please|just|can you|could you)[, ]+)*';
/** Something to compose ("a letter to Sam", "my address"), or a later step: the agent's. */
const COMPOSE = /^(?:an?|some|my|me|your|our|down|it|this|that|something|anything|about|whatever|what|the (?:following|date|time|same|text|words?|above))\b/i;
const LATER = /(?:[.,;]| and| then)+ (?:then )?(?:save|close|send|print|make|open|copy|select|email|rename|change|format|bold|tell|read|add|delete)\b/i;

/** The editor and the exact words, or null: the agent's. Quotes around the words are not typed. */
export function matchType(text: string, platform: NodeJS.Platform = process.platform): TypeTask | null {
  if (platform !== 'win32' && platform !== 'darwin') return null;
  const own = platform === 'win32' ? 'notepad' : 'text ?edit';
  const m = new RegExp(`^${LEAD}(?:open|start|launch)(?: up)? (?:${own}|(?:the|a|my) text editor)(?:[.,]| and| then)+ (type|write)(?: in)? (.+)$`, 'is').exec(text.trim());
  if (!m) return null;
  const quoted = /^["“](.+)["”][.!]?$/s.exec(m[2]);
  // Written without quotes is as often a wish ("write about spring") as a dictation: only "type" is taken as exact.
  if (!quoted && m[1].toLowerCase() === 'write') return null;
  const write = quoted ? quoted[1] : m[2].replace(/,? (?:please|for me)[.!]?$/i, '').replace(/^([^.!?]+)\.$/, '$1');
  if (!write.trim() || write.length > 500 || /[\r\n]/.test(write) || (!quoted && (COMPOSE.test(write) || LATER.test(write)))) return null;
  return { app: platform === 'win32' ? 'Notepad' : 'TextEdit', write };
}

/** The document in an editor's outline: its text ('' when empty), or undefined when none shows (still opening, a dialog). */
export function documentText(outline: string): string | undefined {
  for (const line of outline.split('\n')) {
    const m = /^\s*#[\d.]+ (?:text area|document|text field "Text [Ee]ditor")(?: "[^"]*")?(?: = "(.*)")?(?: \([^)]*\))*\s*$/.exec(line);
    if (m) return m[1] ?? '';
  }
  return undefined;
}
