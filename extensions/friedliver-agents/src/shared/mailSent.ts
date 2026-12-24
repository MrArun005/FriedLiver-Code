// Whether a mail that was asked to be sent was submitted. A window that closed says nothing of it: a draft can be closed,
// kept or lost the same way. What does say so is the app's own word for it ("Message sent"), new since the step, or the
// mail itself in Sent, with its subject and the time it was sent at. In the Outbox it waits. That it was delivered is never
// known here. Pure: bridgeRequests.ts gives what it read, and looks once more at most; it never sends again to find out.
import { isMail, sendsByKey } from './appControlMode';
import { readable } from './readText';
import { isBrowserApp, parseKeys } from './system';

/** A control of a window as last read. */
export interface Shown {
  id?: string;
  role: string;
  name: string;
  value?: string;
}
export interface MailSend {
  app: string;
  /** What the step was, as deeds.ts has it. */
  what?: string;
  subject?: string;
  at: number;
  /** asked: nothing shows more than that. waiting: in the Outbox. failed: the app said so. */
  state: 'asked' | 'waiting' | 'failed' | 'submitted';
}

const SUBJECT = /^\W*(subject|betreff|objet|asunto|oggetto|assunto|onderwerp|ämne|emne|temat|тема|件名|主题|主旨|विषय)\b|^\W*(件名|主题|主旨|विषय|тема)/iu;
const SENDS = /^\W*(send( (now|message|mail|e-?mail|reply|(and|&) archive))?|(jetzt )?(ab|ver)?senden|envoyer|enviar( agora| ahora)?|invia|verzenden|verstuur|skicka|wyślij|отправить|送信|发送|發送|भेजें)\W*($|\()/iu;
/** A mail site, by its window's title or address. */
const MAIL_SITE = /\b(gmail|outlook|webmail|(proton|yahoo|icloud|zoho|gmx) ?mail|roundcube|zimbra|fastmail|horde)\b|\/\/(web)?mail\./i;
const EDITS = /^(text field|text area|combo box|search field|document|editor|entry|stepper)$/;

const subjectOf = (nodes: readonly Shown[]): Shown | undefined => nodes.find((n) => EDITS.test(n.role) && SUBJECT.test(readable(n.name)));

/** The mail this step sends, when it is one that sends a mail: its Send button by any means, or the keys for it. */
export function mailSend(step: { app: string; keys?: string; on?: { role: string; name: string }; pressed: boolean; what?: string }, seen: { web?: boolean; title?: string; nodes: readonly Shown[] }, at: number): MailSend | undefined {
  const subject = subjectOf(seen.nodes);
  if (!isMail(step.app) && !((seen.web || isBrowserApp(step.app)) && (subject || MAIL_SITE.test(seen.title ?? '')))) return undefined;
  const k = step.keys === undefined ? null : parseKeys(step.keys);
  const onSend = !!step.on && !EDITS.test(step.on.role) && SENDS.test(readable(step.on.name));
  const byKeys = !!k && ((k.key === 'return' && k.mods.length === 1 && /^(ctrl|cmd)$/.test(k.mods[0])) || sendsByKey(k, step.app) || (onSend && !k.mods.length && /^(return|space)$/.test(k.key)));
  if (!byKeys && !(step.pressed && onSend)) return undefined;
  const words = (subject?.value ?? '').trim();
  return { app: step.app, ...(step.what ? { what: step.what } : {}), ...(words ? { subject: words } : {}), at, state: 'asked' };
}

const MAIL = '(?:e-?mail|mail|message|reply)';
const SAYS_SENT = new RegExp(
  [
    `(?:(?:your|the) )?${MAIL}(?: (?:has been|was|is))?(?: successfully)? (?:sent|submitted)(?: successfully)?(?: to .{1,80})?`,
    '(?:(?:ihre|die) )?(?:nachricht|e-?mail)(?: wurde)?(?: erfolgreich)? (?:gesendet|versendet|verschickt)',
    '(?:(?:votre|le) )?(?:message|e-?mail)(?: a (?:bien )?été)? envoyé',
    '(?:(?:su|tu|el) )?(?:mensaje|correo)(?: se ha| ha sido)? enviado',
    '(?:il )?messaggio(?: è stato)? inviato',
    '(?:(?:sua|a) )?mensagem(?: foi)? enviada',
    '(?:(?:uw|je|het) )?bericht(?: is)? verzonden',
    '(?:メッセージ|メール)を送信しました',
    '(?:邮件|消息)已发送',
    'संदेश भेजा गया',
  ]
    .map((r) => `^(?:${r})$`)
    .join('|'),
  'iu',
);
const SAYS_NOT = /(?:\b(?:not|unable to|failed to|cannot|error)|n['’]t)\b.{0,40}\b(?:send|sent|sending|submitted)\b|\b(?:send|sending) (?:failed|error)\b|\bnicht (?:gesendet|versendet)\b|\bnon envoyé\b|\bno (?:se pudo )?envia(?:r|do)\b/i;
/** What a list of mails is made of: a mail may be called "Message sent". */
const IN_A_LIST = /^(row|cell|list|list item|table|outline|tree|tree item|grid|link|button|menu|menu item|tab)$/;

const above = (id: string): string => (id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : '');
/** The words of a window that are the app's own: not in a list, a control or a field. */
function own(nodes: readonly Shown[]): string[] {
  const listed = new Set(nodes.filter((n) => n.id && (IN_A_LIST.test(n.role) || EDITS.test(n.role))).map((n) => n.id!));
  const inside = (id: string | undefined): boolean => {
    for (let at = id; at; at = above(at)) if (listed.has(at)) return true;
    return false;
  };
  // A browser gives a plain table as groups with no name of their own: words with other words beside them may be a line of it.
  const words = nodes.filter((n) => n.id && n.name && /^(text|group|static text|label|cell)$/.test(n.role));
  const nameOf = new Map(words.map((n) => [n.id!, n.name]));
  const beside = new Map<string, Set<string>>();
  for (const n of words) beside.set(above(n.id!), (beside.get(above(n.id!)) ?? new Set()).add(n.name));
  const inLine = (n: Shown): boolean => {
    if (!n.id || !/^(text|group|static text|label)$/.test(n.role)) return false;
    let top = n.id;
    while (nameOf.get(above(top)) === n.name) top = above(top);
    return (beside.get(above(top))?.size ?? 0) > 1;
  };
  return nodes.filter((n) => !IN_A_LIST.test(n.role) && !EDITS.test(n.role) && !inside(n.id) && !(SAYS_SENT.test(n.name.replace(/[.!]\s*$/, '')) && inLine(n))).flatMap((n) => [n.name, n.value ?? '']).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
/** How often a window says that a mail was sent, and that one was not. The caller compares it with the last look at that window. */
export function sentNotices(nodes: readonly Shown[]): { sent: number; not: number } {
  const all = [...own(nodes)].filter((t) => t.length <= 200);
  return { sent: all.filter((t) => t.split(/[.!·•|]+(?:\s|$)/).some((part) => SAYS_SENT.test(part.trim()))).length, not: all.filter((t) => SAYS_NOT.test(t)).length };
}

const SENT_FOLDER = /^(sent( mail| items| messages)?|gesendet(e (elemente|objekte|nachrichten))?|(messages |éléments )?envoyés|enviados|elementos enviados|posta inviata|itens enviados|verzonden( items)?|送信済み(トレイ)?|已发送(邮件)?)$/iu;
const OUTBOX = /^(outbox|postausgang|boîte d['’]envoi|bandeja de salida|posta in uscita|caixa de saída|postvak uit|送信トレイ|发件箱)$/iu;
const folder = (title: string): 'sent' | 'waiting' | undefined => {
  const parts = title.split(/\s+[-–—|·•]\s+/).map((p) => p.replace(/\s*[([][\d,. /]*[)\]]\s*$/, '').trim());
  return parts.some((p) => SENT_FOLDER.test(p)) ? 'sent' : parts.some((p) => OUTBOX.test(p)) ? 'waiting' : undefined;
};
/** A time of day in a row that is no earlier than the sending and no later than now, by a minute; an older mail may have the same subject. */
function justNow(text: string, at: number, now: number): boolean {
  if (/\b(just now|moments? ago|[01] min(ute)?s?( ago)?)\b/i.test(text)) return now - at < 120_000;
  return [...text.matchAll(/(?<![\d:.])(\d{1,2})[:.](\d{2})(?![\d.])\s*([ap])?/gi)].some(([, h, m, half]) => {
    const t = new Date(now);
    t.setHours((Number(h) % (half ? 12 : 24)) + (half?.toLowerCase() === 'p' ? 12 : 0), Number(m), 0, 0);
    return Number(m) < 60 && t.getTime() >= at - 60_000 - (at % 60_000) && t.getTime() <= now + 60_000;
  });
}
/** How many mails of that subject, sent since, a window of the Sent folder or the Outbox shows. */
export function inFolder(send: MailSend, title: string, nodes: readonly Shown[], now: number): { where: 'sent' | 'waiting'; mails: number } | undefined {
  const where = folder(title);
  const subject = send.subject?.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!where || !subject || subject.length < 3) return undefined;
  const text = (id: string, r?: Shown) => nodes.filter((n) => n === r || (!!id && (n.id === id || n.id?.startsWith(`${id}.`)))).map((n) => `${n.name} ${n.value ?? ''}`).join(' ').replace(/\s+/g, ' ');
  const rows = nodes.filter((n) => /^(row|list item|tree item)$/.test(n.role)).map((r) => text(r.id ?? '', r));
  // A plain table in a page has no rows by name: then the first thing around the subject that holds other words too.
  const lines = new Set<string>();
  if (!rows.length) for (const n of nodes) {
    if (!n.id || EDITS.test(n.role) || n.name.replace(/\s+/g, ' ').trim().toLowerCase() !== subject) continue;
    let id = above(n.id);
    while (id && !nodes.some((o) => o.id?.startsWith(`${id}.`) && o.name.trim() && o.name !== n.name)) id = above(id);
    if (id && new Set([...text(id).matchAll(/\b\d{1,2}[:.]\d{2}\b/g)].map(String)).size <= 1) lines.add(id);
  }
  return { where, mails: [...rows, ...[...lines].map((id) => text(id))].filter((t) => t.toLowerCase().includes(subject) && justNow(t, send.at, now)).length };
}

/**
 * What one look at a window says of the mails sent in this turn. `before`: what that window said at the last look before
 * it, undefined when nobody had looked: then its words may be of an earlier mail. A notice is of the last one sent.
 */
export function settleSends(sends: MailSend[], look: { app: string; title?: string; nodes: readonly Shown[]; before?: { sent: number; not: number } }, now: number): void {
  const mine = sends.filter((s) => s.app === look.app);
  const last = mine.at(-1);
  if (last && last.state !== 'submitted' && look.before) {
    const said = sentNotices(look.nodes);
    if (said.not > look.before.not) last.state = 'failed';
    else if (said.sent > look.before.sent) last.state = 'submitted';
  }
  for (const s of mine) {
    if (s.state === 'submitted') continue;
    const found = inFolder(s, look.title ?? '', look.nodes, now);
    if (found && found.mails >= mine.filter((o) => o.subject === s.subject).length) s.state = found.where === 'sent' ? 'submitted' : 'waiting';
  }
}

/** For the agent, with the answer of the step that sent. */
export const SEND_WORDS: Record<MailSend['state'], string> = {
  asked:
    'The mail was asked to be sent, and nothing FriedLiver saw shows yet that it was submitted: a window that closed is no sign of it. Do not send it again to find out. Look for it once in Sent, by its subject and time; if it is not there, say that it was asked to send and that this is not confirmed.',
  waiting: 'The mail is in the Outbox: it waits there, and was not seen to go out. Do not send it again. Say so.',
  failed: 'The app says that the mail was not sent. Tell the person; do not say that it was sent.',
  submitted: 'The app shows that the mail was submitted. Whether it was delivered cannot be known here: do not say that it was.',
};
