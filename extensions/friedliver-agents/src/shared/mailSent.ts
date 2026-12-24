// Whether a mail that was asked to be sent was submitted. "Asked to send, not confirmed" is always a safe answer, so only two
// things say more: the app's own notice ("Message sent", marked as one or with its Undo) right after the step, in the window that
// sent it and never seen there before; or a new row in Sent with exactly its subject and the time, where Sent had been looked at
// before the send. A closed window, a mail's words, an old row and the Outbox say nothing. That it was delivered is never
// known here. Pure: bridgeRequests.ts gives what it read, and looks once more at most; it never sends again to find out.
import { controlRisk, isMail, sendsByKey } from './appControlMode';
import type { Deed } from './deeds';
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
  /** What the step was, as deeds.ts has it, and the window it was in. */
  what?: string;
  window?: string;
  subject?: string;
  at: number;
  /** asked: nothing shows more than that. */
  state: 'asked' | 'submitted';
}

const SUBJECT = /^\W*(subject|betreff|objet|asunto|oggetto|assunto|onderwerp|ämne|emne|temat|тема|件名|主题|主旨|विषय)\b|^\W*(件名|主题|主旨|विषय|тема)/iu;
/** A mail site, by its window's title or address. */
const MAIL_SITE = /\b(gmail|outlook|webmail|(proton|yahoo|icloud|zoho|gmx) ?mail|roundcube|zimbra|fastmail|horde)\b|\/\/(web)?mail\./i;
const EDITS = /^(text field|text area|combo box|search field|document|editor|entry|stepper)$/;
const plainly = (t: string): string => t.normalize('NFKC').replace(/\s+/g, ' ').trim();

export const isSubject = (n: { role: string; name: string } | undefined): boolean => !!n && EDITS.test(n.role) && SUBJECT.test(readable(n.name));
/**
 * Which of the steps that went through send a mail: a control whose name sends (appControlMode.ts), by any means, or the keys
 * for it, in a mail app or on a mail site. "Reply" opens a mail where none is being written and nobody was asked about it.
 */
export function mailSteps(app: string, sent: readonly Deed[], seen: { web?: boolean; title?: string; nodes: readonly Shown[]; gated?: boolean; nameOf?(id: string): string | undefined }): Deed[] {
  if (!isMail(app) && !((seen.web || isBrowserApp(app)) && (seen.nodes.some(isSubject) || MAIL_SITE.test(seen.title ?? '')))) return [];
  const writing = seen.gated || !seen.nodes.length || seen.nodes.some((n) => /^(text area|document|editor)$/.test(n.role) || isSubject(n));
  return sent.filter((d) => {
    if (d.kind === 'press') {
      const name = /^press: ?(.*)$/s.exec(d.what)?.[1] || (seen.nameOf?.(/#([\d.]+)\)/.exec(d.say)?.[1] ?? '') ?? '');
      // A step of a plan on a control nobody can name, where the plan was asked about: it may be the one that sends.
      return writing && (name ? controlRisk(readable(name)) === 'send' : !!seen.gated);
    }
    const k = d.kind === 'keys' ? parseKeys(d.what) : null;
    return !!k && ((k.key === 'return' && k.mods.length === 1 && /^(ctrl|cmd)$/.test(k.mods[0])) || sendsByKey(k, app));
  });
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
    .map((r) => `^(?:${r})[.!。]?$`)
    .join('|'),
  'iu',
);
const above = (id: string): string => (id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : '');
const WORDS = /^(text|group|static text|label|heading|cell|status|alert)$/;
/** In a list, or in what a mail's text stands in: any document in a mail app; on a page, a document inside the page. */
const inMail = (id: string, roles: ReadonlyMap<string, string>, app: string): boolean => {
  let documents = 0;
  for (let at = above(id); at; at = above(at)) {
    const role = roles.get(at) ?? '';
    if (/^(row|cell|list|list item|table|outline|grid)$/.test(role)) return true;
    if (/^(web page|document|article|text area)$/.test(role)) documents++;
  }
  return documents > (isMail(app) ? 0 : 1);
};
/** What stands beside such a notice, and beside no mail. */
const BESIDE = /^(undo|view message|dismiss|rückgängig( machen)?|nachricht anzeigen|annuler|afficher le message|deshacer|ver mensaje|annulla|desfazer|ver mensagem|ongedaan maken|元に戻す|撤销)$/iu;
/**
 * How often a window says that a mail was sent, in so many words and as the app's own: marked as a status or an alert, or with
 * an Undo or the like beside it, and no other words. Without one of those it may be what a mail says.
 */
export function sentNotices(nodes: readonly Shown[], app = ''): number {
  const said = nodes.filter((n) => n.id && WORDS.test(n.role) && SAYS_SENT.test(plainly(n.name)));
  if (!said.length) return 0;
  const roles = new Map(nodes.filter((n) => n.id).map((n) => [n.id!, n.role]));
  const pressed = (id: string): boolean => /^(button|link)$/.test(roles.get(id) ?? '') || (id.includes('.') && pressed(above(id)));
  const alone = said.filter((n) => {
    if (inMail(n.id!, roles, app)) return false;
    // As far out as it holds these words only.
    for (let at = n.id!; at; at = above(at)) {
      const inside = nodes.filter((o) => o.id?.startsWith(`${at}.`) && o.name.trim() && o.name !== n.name);
      if (inside.some((o) => !pressed(o.id!))) return false;
      if (/^(status|alert|notification)$/.test(roles.get(at) ?? '') || inside.some((o) => BESIDE.test(plainly(o.name)))) return true;
    }
    return false;
  });
  // A name and the text in it are one notice.
  return new Set(alone.map((n) => (alone.some((o) => o.id === above(n.id!)) ? above(n.id!) : n.id))).size;
}

const partsOf = (title: string): string[] => title.split(/\s+[-–—|·•]\s+/).map(plainly);
/** Two titles of one site in a browser, by a part they share beside the browser's own name: another tab may be in front by now. */
export const sameSite = (a: string, b: string): boolean => a === b || partsOf(a).some((p) => p.length > 2 && !isBrowserApp(p.replace(/ for testing$/i, '')) && partsOf(b).includes(p));

const SENT_FOLDER = /^(sent( mail| items| messages)?|gesendet(e (elemente|objekte|nachrichten))?|(messages |éléments )?envoyés|enviados|elementos enviados|posta inviata|itens enviados|verzonden( items)?|送信済み(トレイ)?|已发送(邮件)?)$/iu;
export const isSentFolder = (title: string): boolean => partsOf(title).some((p) => SENT_FOLDER.test(p.replace(/\s*[([][\d,. /]*[)\]]\s*$/, '').trim()));
/** The lines of a list with a text that is exactly that subject: what first holds other words around it. */
export function rowsOf(subject: string, nodes: readonly Shown[]): string[] {
  const lines = new Set<string>();
  for (const n of nodes) {
    if (!n.id || EDITS.test(n.role) || plainly(n.name) !== plainly(subject)) continue;
    let id = above(n.id);
    while (id && !nodes.some((o) => o.id?.startsWith(`${id}.`) && o.name.trim() && o.name !== n.name)) id = above(id);
    if (id) lines.add(id);
  }
  return [...lines].map((id) => plainly(nodes.filter((o) => o.id === id || o.id?.startsWith(`${id}.`)).map((o) => o.name).join(' ')));
}
/** One time of day, no earlier than the sending and no later than now, by the minute. */
function sentThen(row: string, at: number, now: number): boolean {
  const times = [...new Set([...row.matchAll(/(?<![\d:.])\d{1,2}[:.]\d{2}(?![\d:.])(?:\s*[ap]\.?m)?/gi)].map(String))];
  const [, h, m, half] = times.length === 1 ? /^(\d+)[:.](\d+)\s*([ap])?/i.exec(times[0])! : [];
  if (h === undefined || Number(m) > 59) return false;
  const t = new Date(now);
  t.setHours((Number(h) % (half ? 12 : 24)) + (half?.toLowerCase() === 'p' ? 12 : 0), Number(m), 0, 0);
  return t.getTime() >= at - (at % 60_000) && t.getTime() <= now;
}
/**
 * What the Sent folder shows of the mails this chat sent since it last looked there (`before`; undefined when it had not, and
 * then nothing is known). One new row is one mail: of two with the same subject, both are there or neither is known to be.
 */
export function settleSent(sends: readonly MailSend[], nodes: readonly Shown[], before: readonly Shown[] | undefined, now: number): void {
  if (!before) return;
  for (const subject of new Set(sends.map((s) => s.subject).filter((t): t is string => !!t && plainly(t).length >= 3))) {
    const mine = sends.filter((s) => s.subject === subject);
    const [had, has] = [rowsOf(subject, before), rowsOf(subject, nodes)];
    const fresh = has.filter((r) => !had.includes(r) && sentThen(r, Math.min(...mine.map((s) => s.at)), now)).length;
    if (Math.min(fresh, has.length - had.length) >= mine.length) for (const s of mine) s.state = 'submitted';
  }
}

/** For the agent, with the answer of the step that sent. */
export const SEND_WORDS: Record<MailSend['state'], string> = {
  asked:
    'The mail was asked to be sent, and nothing FriedLiver saw shows yet that it was submitted: a window that closed is no sign of it. Do not send it again to find out. Look for it once in Sent, by its subject and time; if it is not there, say that it was asked to send and that this is not confirmed.',
  submitted: 'The app shows that the mail was submitted. Whether it was delivered cannot be known here: do not say that it was.',
};
