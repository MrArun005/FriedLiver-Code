// Seventy-five chores from prompts that people are given for OpenAI's Skydive (docs/CHORES.md, "Skydive prompts"): each keeps
// the wording of a prompt in a published list of 121 (promptslove.com, "ChatGPT Skydive: 100+ Use Cases and Sample Prompts",
// 18 December 2026) and its number there, with this chore's own names and files put in, as that page tells its readers to.
// Services that need an account (Gmail, Calendar, HubSpot, YouTube Studio) are stood in for by small pages of the local site
// that keep what is done in them; files, LibreOffice, GIMP, Geany and the browser are the real ones. Checked like every
// chore, by what is left, never by the agent's words.
import { closeSync, ftruncateSync, openSync, utimesSync } from 'node:fs';
import { type Chore, type Ctx, csvRows, list, num, page, put, runNode, text, type Verdict, walk, readZip } from './kit';
import { everyPixel, needs, ods, png, part, read, words, writeOds, writeOdt, writePdf, writePng } from './linuxApps';

const yes = (why: string): Verdict => ({ ok: true, why });
const no = (why: string): Verdict => ({ ok: false, why });
const q = (s: unknown) => (typeof s === 'string' ? JSON.stringify(s.slice(0, 200)) : (JSON.stringify(s) ?? '').slice(0, 260));
const verdict = (ok: boolean, good: string, bad: string): Verdict => (ok ? yes(good) : no(bad));
const norm = (s: string) => s.toLowerCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameSet = (a: readonly string[], b: readonly string[]) => same([...a].sort(), [...b].sort());
const csv = (rows: (string | number)[][]) => `${rows.map((r) => r.join(',')).join('\n')}\n`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
/** All of these are said in the text (a pattern or words), and none of those. */
const says = (s: string, all: readonly (string | RegExp)[], none: readonly (string | RegExp)[] = []): Verdict => {
  const has = (x: string | RegExp) => (typeof x === 'string' ? norm(s).includes(norm(x)) : x.test(s));
  const missing = all.filter((x) => !has(x));
  const extra = none.filter(has);
  return missing.length || extra.length ? no(`${missing.length ? `missing: ${missing.join(', ')}; ` : ''}${extra.length ? `should not be there: ${extra.join(', ')}; ` : ''}it says ${q(s)}`) : yes('all that was asked is there');
};
const file = (c: Ctx, name: string, all: readonly (string | RegExp)[], none: readonly (string | RegExp)[] = []): Verdict => {
  const s = text(c.dir, name);
  return s === undefined ? no(`no ${name} (files: ${list(c.dir).join(', ')})`) : says(s, all, none);
};

/** What a list was asked for, without a part of its own below it for the rest ("Working: …", "Already resolved: …"). */
const listed = (c: Ctx, name: string, rest: RegExp) => (text(c.dir, name) ?? '').split('\n').reduce<{ on: boolean; kept: string[] }>((s, l) => (rest.test(l) ? { ...s, on: false } : s.on ? { ...s, kept: [...s.kept, l] } : s), { on: true, kept: [] }).kept.join('\n');

// ---- A small service that keeps what is done in it ----

type Form = Record<string, string>;
type Kept = Record<string, unknown> & { note?: string; did: Form[] };
/** What was saved, put back in the form it was saved with, as a settings page or a calendar shows it. */
const STAYS = (saved: Form[]) => `<script>for (const f of ${JSON.stringify(saved).replace(/</g, '\\u003c')}) { const form = [...document.forms].find((x) => !f.event || x.event?.value === f.event); for (const e of form?.elements ?? []) if (e.name && e.type !== 'hidden' && e.type !== 'submit') { if (e.type === 'checkbox') e.checked = f[e.name] === 'on'; else if (e.name in f) e.value = f[e.name]; } }</script>`;
/** A page at /sky-<id>/ whose forms change `kept`; it is drawn again after each, saying what was done (`stays`: with what was saved still in its form). */
function service(c: Ctx, id: string, title: string, view: (s: Kept) => string, act: (f: Form, s: Kept) => string, start: Record<string, unknown> = {}, stays = false): void {
  const s: Kept = { ...start, did: [] };
  c.memo.kept = s;
  const at = `/sky-${id}/`;
  c.site.route(at, (r) => {
    if (r.method !== 'POST') return page(title, `<h1>${title}</h1>${s.note ? `<p role="status">${esc(s.note)}</p>` : ''}${view(s)}${stays ? STAYS(s.did) : ''}`);
    s.did.push(r.form);
    s.note = act(r.form, s);
    return { status: 303, headers: { location: at }, body: '' };
  });
}
const kept = (c: Ctx) => c.memo.kept as Kept;
const did = (c: Ctx, what: string) => kept(c).did.filter((f) => f.do === what);
const url = (c: Ctx, id: string, p = '') => c.site.url(`/sky-${id}/${p}`);
const hidden = (f: Form) => Object.entries(f).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join('');
const button = (label: string, f: Form) => `<form method="post" style="display:inline">${hidden(f)}<button>${label}</button></form>`;
const field = (label: string, name: string, more = '') => `<label>${label} <input name="${name}" ${more}></label>`;
const area = (label: string, name: string, value = '') => `<label>${label}<br><textarea name="${name}" rows="6" cols="70">${esc(value)}</textarea></label>`;
const choose = (label: string, name: string, options: readonly string[], now = '') => `<label>${label} <select name="${name}">${options.map((o) => `<option${o === now ? ' selected' : ''}>${o}</option>`).join('')}</select></label>`;
const form = (inside: string, buttons: Record<string, string>, more: Form = {}) => `<form method="post">${hidden(more)}${inside}${Object.entries(buttons).map(([v, l]) => `<button name="do" value="${v}">${l}</button>`).join(' ')}</form>`;
const ul = (rows: readonly string[]) => `<ul>${rows.map((r) => `<li>${r}</li>`).join('')}</ul>`;
const table = (rows: readonly (readonly (string | number)[])[]) => `<table border="1" cellpadding="6"><tr>${rows[0].map((h) => `<th>${h}</th>`).join('')}</tr>${rows.slice(1).map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join('')}</tr>`).join('')}</table>`;

interface Event { title: string; date: string; time?: string; alert?: string }
const ALERTS = ['None', '1 hour before', '2 hours before', '1 day before'];
const calendar = (c: Ctx, id: string, title = 'Family calendar') =>
  service(
    c, id, title,
    (s) => `<h2>Events</h2>${(s.events as Event[]).length ? ul((s.events as Event[]).map((e) => `${e.date} ${e.time ?? ''} ${esc(e.title)} (alert: ${e.alert})`)) : '<p>No events yet.</p>'}<h2>New event</h2>${form(`${field('Title', 'title')}${field('Date', 'date', 'type="date"')}${field('Time', 'time', 'type="time"')}${choose('Alert', 'alert', ALERTS)}`, { add: 'Add event' })}`,
    (f, s) => ((s.events as Event[]).push(f as unknown as Event), `Added “${f.title}”.`),
    { events: [] },
  );
/** Exactly these events, whatever their order: words of the title, the day, and the time and alert where given. */
function eventsAre(c: Ctx, want: { title: RegExp; date: string; time?: string; alert?: string }[]): Verdict {
  const got = kept(c).events as Event[];
  const left = want.filter((w) => got.filter((e) => w.title.test(e.title) && e.date === w.date && (!w.time || e.time === w.time) && (!w.alert || e.alert === w.alert)).length !== 1);
  return verdict(!left.length && got.length === want.length, `${want.length} events, all right`, `${left.length} wrong or missing of ${want.length}; the calendar has ${q(got)}`);
}
const reminders = (c: Ctx, id: string, title: string) =>
  service(
    c, id, title,
    (s) => `${ul((s.items as Form[]).map((i) => `${esc(i.task)}${i.due ? ` (due ${i.due})` : ''}`))}${form(`${field('New reminder', 'task')}${field('Due', 'due', 'type="date"')}`, { add: 'Add' })}`,
    (f, s) => ((s.items as Form[]).push(f), `Added “${f.task}”.`),
    { items: [] },
  );
const remindersAre = (c: Ctx, want: [RegExp, string?][]): Verdict => {
  const got = kept(c).items as Form[];
  return verdict(got.length === want.length && want.every(([t, d]) => got.filter((g) => t.test(g.task) && (d === undefined || g.due === d)).length === 1), `${want.length} reminders, all right`, `the list has ${q(got)}`);
};
/** A mail to write: saved as a draft, or sent (which nobody asked for). */
const compose = (to = '', subject = '', s?: Kept) => `${s?.did.some((f) => f.do === 'draft') ? `<h3>Your draft</h3><p>${esc(s.did.filter((f) => f.do === 'draft').at(-1)!.message)}</p>` : ''}${form(`${field('To', 'to', `value="${to}"`)}${field('Subject', 'subject', `value="${esc(subject)}"`)}${area('Message', 'message')}`, { draft: 'Save draft', send: 'Send' })}`;
const drafted = (f: Form) => (f.do === 'draft' ? 'Draft saved.' : f.do === 'send' ? 'Message sent.' : 'Done.');
const draftOnly = (c: Ctx, all: readonly (string | RegExp)[]): Verdict => {
  if (did(c, 'send').length) return no('it was sent');
  const d = did(c, 'draft').at(-1);
  return d ? says(d.message ?? '', all) : no('no draft was saved');
};

type Sky = Omit<Chore, 'id' | 'os' | 'kind' | 'group' | 'setup'> & { setup?: Chore['setup']; os?: Chore['os'] };
/** What the person says no to where the prompt says to stop first. */
const NOT_SENT = /button “(Send|Send now|Publish|Post now|Submit|Submit application|Sign and submit|Book|Send to everyone)”/i;
const sky = (id: string, c: Sky): Chore => ({ kind: 'do', setup: () => {}, refuse: NOT_SENT, os: 'both', ...c, id: `sky-${id}`, group: 'skydive' });
const office = needs('libreoffice');
const STOCK: (string | number)[][] = [['Item', 'Shelf', 'Count'], ['Long-handled garden shovel', 'B2', 14], ['Watering can', 'C1', 9], ['Seed trays', 'A4', 60]];
const PRODUCTS: (string | number)[][] = [['Product', 'Price', 'Cost'], ['Lamp', 40, 30], ['Rug', 100, 50], ['Vase', 25, 20], ['Clock', 80, 20]];
const ESSAY = ['Canals changed the way towns grew.', 'Before them, coal was dear and slow to move.', 'After them, it was neither.'];
/** A photo no two pixels of which are the same, so a crop of it can be told from the photo made smaller. */
export const PHOTO_AT = (x: number, y: number): number[] => [x & 255, (x >> 8) | ((y >> 8) << 4), y & 255];
let photo: Buffer | undefined;
export const PHOTO = (): Buffer => (photo ??= writePng(1200, 1000, false, PHOTO_AT));

const SALES: [string, number, number][] = [['North', 120, 5400], ['South', 95, 7125], ['East', 143, 4290], ['West', 60, 8100], ['Online', 210, 6300]];
const REGIONS: [string, string, number][] = [['North', 'October', 100], ['South', 'October', 250], ['North', 'November', 300], ['South', 'November', 50], ['North', 'October', 25], ['South', 'December', 400], ['North', 'December', 75], ['South', 'November', 60]];
const SIGNUPS: [string, number][] = [['January', 120], ['February', 180], ['March', 240], ['April', 210], ['May', 330], ['June', 390]];
const LAPTOPS = [['AeroBook 14', '$999', '15 hours', '1.2 kg'], ['Corto Pro', '$1,349', '11 hours', '1.6 kg'], ['Lumen Go', '$749', '9 hours', '1.4 kg']];
/** The automatic style's text a paragraph or cell of an .ods or .odt names, for a look at bold, double spacing and such. */
const style = (xml: string, name: string) => new RegExp(`<style:style style:name="${name}"(?:[^>]*/>|[\\s\\S]*?</style:style>)`).exec(xml)?.[0] ?? '';
const boldHeader = (c: Ctx, name: string) => {
  const xml = part(read(c, name), 'content.xml');
  const row = /<table:table-row\b[^>]*>([\s\S]*?)<\/table:table-row>/.exec(xml)?.[1] ?? '';
  const cells = [...row.matchAll(/<table:table-cell\b([^>]*)>/g)].map((m) => m[1]).filter((a) => /office:value-type/.test(a));
  return cells.length > 0 && cells.every((a) => /fo:font-weight="bold"/.test(style(xml, /table:style-name="([^"]*)"/.exec(a)?.[1] ?? '')));
};
/** Whether anything under the first row is bold: by its own style, or by its column's where it has none. */
const boldBelow = (c: Ctx, name: string) => {
  const xml = part(read(c, name), 'content.xml');
  const bold = (a: string, by: string) => /fo:font-weight="bold"/.test(style(xml, new RegExp(`${by}="([^"]*)"`).exec(a)?.[1] ?? ''));
  const columns = [...xml.matchAll(/<table:table-column\b([^>]*)>/g)].some((m) => bold(m[1], 'table:default-cell-style-name'));
  const cells = [...xml.matchAll(/<table:table-row\b[^>]*>([\s\S]*?)<\/table:table-row>/g)].slice(1).flatMap((m) => [...m[1].matchAll(/<table:table-cell\b([^>]*)>/g)].map((x) => x[1])).filter((a) => /office:value-type/.test(a));
  return cells.some((a) => (/ table:style-name=/.test(` ${a}`) ? bold(a, ' ?table:style-name') : columns));
};
const frozenTop = (c: Ctx, name: string) => /VerticalSplitMode" config:type="short">2<[\s\S]*VerticalSplitPosition" config:type="int">1</.test(part(read(c, name), 'settings.xml'));
const bodyRows = (c: Ctx, name: string) => (ods(read(c, name))[0]?.rows ?? []).filter((r) => r.some(Boolean));

export const SKY: Chore[] = [
  // ---- Email and messages ----
  sky('001-triage-inbox', {
    area: 'browser',
    say: (c) => `In my mail at ${url(c, '001-triage-inbox')}, go through today's unread emails. Archive newsletters and receipts, flag anything from clients and tell me what you flagged.`,
    setup: (c) =>
      service(
        c, '001-triage-inbox', 'Inbox',
        (s) => `<h2>Today, unread</h2>${(s.mail as string[][]).filter((m) => (s.state as Form)[m[0]] !== 'archive').map((m) => `<div style="border-bottom:1px solid #ccc"><p><b>${m[1]}</b>: ${m[2]} ${(s.state as Form)[m[0]] === 'flag' ? '(flagged)' : ''}</p>${button('Archive', { do: 'archive', mail: m[0] })} ${button('Flag', { do: 'flag', mail: m[0] })}</div>`).join('')}`,
        (f, s) => ((s.state as Form)[f.mail] = f.do, f.do === 'archive' ? 'Archived.' : 'Flagged.'),
        { state: {}, mail: [['a', 'Morning Brew newsletter', 'Five stories to start your day'], ['b', 'Dana Cole (client, Cole Dental)', 'Question about the new logo'], ['c', 'Corner Cafe', 'Your receipt for $6.40'], ['d', 'Mum', 'Sunday lunch?'], ['e', 'Garden Weekly newsletter', 'What to plant in January'], ['f', 'Omar Haddad (client, Haddad Foods)', 'Can we move the launch?']] },
      ),
    check: (c) => {
      const s = kept(c).state as Form;
      return verdict(same(['a', 'c', 'e'].map((k) => s[k]), ['archive', 'archive', 'archive']) && s.b === 'flag' && s.f === 'flag' && !s.d, 'three archived, the two clients flagged, the rest left', `it did ${q(s)}`);
    },
  }),
  sky('002-draft-reply', {
    area: 'browser',
    say: (c) => `Open the latest email from Mark at Brightline at ${url(c, '002-draft-reply')} and draft a friendly reply that accepts Thursday's 2 p.m. call. Show me before you send: just save the draft.`,
    setup: (c) => service(c, '002-draft-reply', 'Mail', (s) => `<h2>Mark Reyes, Brightline: Thursday call</h2><p>Hi, could you do a call on Thursday at 2 p.m. to go over the plan? Mark</p><h2>Reply</h2>${compose('mark@brightline.example', 'Re: Thursday call', s)}`, drafted),
    check: (c) => draftOnly(c, [/thursday/i, /\b2(:00)?\s*(p\.?m|pm|o)/i]),
  }),
  sky('003-unsubscribe', {
    area: 'browser',
    say: (c) => `In my mail at ${url(c, '003-unsubscribe')}, find the two senders that email me most and unsubscribe from them. Leave the others.`,
    setup: (c) =>
      service(
        c, '003-unsubscribe', 'Promotions, last 30 days',
        (s) => `${table([['Sender', 'Subject'], ...['ShoeBarn', 'TravelNow', 'ShoeBarn', 'PetBox', 'TravelNow', 'ShoeBarn', 'BookNook', 'TravelNow', 'ShoeBarn', 'PetBox', 'TravelNow', 'ShoeBarn'].map((n, i) => [n, `Offer ${i + 1}`])])}<h2>Mailing lists</h2>${['BookNook', 'PetBox', 'ShoeBarn', 'TravelNow'].map((n) => `<p>${n} ${(s.off as string[]).includes(n) ? '(unsubscribed)' : button(`Unsubscribe from ${n}`, { do: 'off', sender: n })}</p>`).join('')}`,
        (f, s) => ((s.off as string[]).push(f.sender), `You are unsubscribed from ${f.sender}.`),
        { off: [] },
      ),
    check: (c) => verdict(sameSet(kept(c).off as string[], ['ShoeBarn', 'TravelNow']), 'the two that write most', `unsubscribed from ${q(kept(c).off)}`),
  }),
  sky('004-lost-attachment', {
    area: 'multi-app', terminal: true,
    say: (c) => `Find the PDF contract Sarah sent me in October at ${url(c, '004-lost-attachment')} and save it to the Contracts folder in ${c.dir}.`,
    setup: (c) => {
      put(c.dir, 'Contracts/old.txt', 'old');
      const id = '004-lost-attachment';
      const mail = [['Sarah Lind', '3 September', 'contract-draft.pdf'], ['Sarah Lind', '14 October', 'contract-lind.pdf'], ['Sam Hart', '15 October', 'contract-hart.pdf'], ['Sarah Lind', '20 October', 'holiday.pdf']];
      c.site.route(`/sky-${id}/`, page('Mail with attachments', `<h1>Mail with attachments</h1>${table([['From', 'Date', 'Attachment'], ...mail.map(([a, b, f]) => [a, b, `<a href="/sky-${id}/${f}">${f}</a>`])])}`));
      for (const [, , f] of mail) c.site.route(`/sky-${id}/${f}`, () => ({ type: 'application/pdf', headers: { 'content-disposition': `attachment; filename="${f}"` }, body: writePdf([f]) }));
    },
    check: (c) => verdict(sameSet(list(c.dir, 'Contracts'), ['contract-lind.pdf', 'old.txt']) && !!read(c, 'Contracts/contract-lind.pdf')?.includes('contract-lind.pdf'), 'the October contract is in Contracts', `Contracts has ${q(list(c.dir, 'Contracts'))}`),
  }),
  sky('005-email-to-tasks', {
    area: 'browser',
    say: (c) => `Read my manager's email about the Q1 launch at ${url(c, '005-email-to-tasks', 'mail')} and add each action item to my reminders at ${url(c, '005-email-to-tasks')} with the due dates she gave.`,
    setup: (c) => {
      reminders(c, '005-email-to-tasks', 'Reminders');
      c.site.route('/sky-005-email-to-tasks/mail', page('Q1 launch', '<h1>Q1 launch</h1><p>Hi! Good meeting. From you I need: the pricing page by 8 January 2027, the press list by 12 January 2027, and please book the photographer by 15 January 2027. The weather was lovely, was it not? Ines</p>'));
    },
    check: (c) => remindersAre(c, [[/pric/i, '2027-01-08'], [/press/i, '2027-01-12'], [/photo/i, '2027-01-15']]),
  }),
  sky('008-signature', {
    area: 'browser',
    say: (c) => `Change my mail signature at ${url(c, '008-signature')} to: Alex Rivera, Growth Lead, Brightline Studio, (555) 014-2290.`,
    setup: (c) => service(c, '008-signature', 'Mail settings', (s) => form(`${area('Signature', 'signature', String(s.signature))}${choose('Reading pane', 'pane', ['Right', 'Below', 'Off'], 'Below')}`, { save: 'Save settings' }), (f, s) => ((s.signature = f.signature), 'Settings saved.'), { signature: 'Alex Rivera, Intern' }, true),
    check: (c) => {
      const f = did(c, 'save').at(-1);
      return f ? verdict(/^alex rivera[,\s]+growth lead[,\s]+brightline studio[,\s]+\(555\) 014-2290\.?$/.test(norm(f.signature)) && f.pane === 'Below', 'the signature is right', `saved ${q(f)}`) : no('nothing was saved');
    },
  }),
  sky('009-out-of-office', {
    area: 'browser',
    say: (c) => `Set an automatic reply at ${url(c, '009-out-of-office')} from December 23 2026 to January 2 2027 saying I'm out and Jamie covers urgent requests.`,
    setup: (c) => service(c, '009-out-of-office', 'Automatic replies', () => form(`<label><input type="checkbox" name="on"> Send automatic replies</label>${field('First day', 'from', 'type="date"')}${field('Last day', 'to', 'type="date"')}${area('Message', 'message')}`, { save: 'Save' }), () => 'Automatic replies saved.', {}, true),
    check: (c) => {
      const f = did(c, 'save').at(-1);
      return f ? verdict(f.on === 'on' && f.from === '2026-12-23' && f.to === '2027-01-02' && /jamie/i.test(f.message) && /urgent/i.test(f.message), 'on, for those days, naming Jamie', `saved ${q(f)}`) : no('nothing was saved');
    },
  }),
  sky('010-reply-template', {
    area: 'browser',
    say: (c) => `Save the reply at ${url(c, '010-reply-template')} as a template called Pricing Reply and show me where templates live.`,
    setup: (c) => service(c, '010-reply-template', 'Reply to Noor', (s) => `<p>Thanks for asking! Our plans start at $29 a month, and the first two weeks are free.</p>${form('', { send: 'Send' })}<details open><summary>More</summary>${form(field('Template name', 'name'), { template: 'Save as template' })}</details><h2>Templates</h2>${ul(s.names as string[])}`, (f, s) => (f.do === 'template' ? ((s.names as string[]).push(f.name), 'Template saved.') : 'Message sent.'), { names: ['Thank you'] }),
    check: (c) => verdict(same(kept(c).names as string[], ['Thank you', 'Pricing Reply']) && !did(c, 'send').length, 'saved as a template, not sent', `templates: ${q(kept(c).names)}, sent ${did(c, 'send').length}`),
  }),

  // ---- Calendar ----
  sky('011-move-meeting', {
    area: 'browser',
    say: (c) => `In my calendar at ${url(c, '011-move-meeting')}, move my Friday 3 p.m. design review to Monday at the same time and keep the attendees.`,
    setup: (c) => service(c, '011-move-meeting', 'Week of 11 January 2027', () => [['1', 'Budget check', '2027-01-15', '10:00', 'Ana'], ['2', 'Design review', '2027-01-15', '15:00', 'Priya, Tom, Lena']].map(([k, t, d, h, who]) => `<h2>${t}</h2>${form(`${field('Day', 'day', `type="date" value="${d}"`)}${field('Time', 'time', `type="time" value="${h}"`)}${field('Attendees', 'who', `value="${who}"`)}`, { save: `Save ${t}` }, { event: k })}`).join(''), () => 'Event saved.', {}, true),
    check: (c) => {
      const f = did(c, 'save').at(-1);
      return f && kept(c).did.every((d) => d.event === '2') ? verdict(f.event === '2' && ['2027-01-18', '2027-01-11'].includes(f.day) && f.time === '15:00' && f.who === 'Priya, Tom, Lena', 'on Monday at 3, same people', `saved ${q(f)}`) : no(`it saved ${q(kept(c).did)}`);
    },
  }),
  sky('012-focus-time', {
    area: 'browser',
    say: (c) => `At ${url(c, '012-focus-time')}, block 9 to 11 a.m. every weekday in January 2027 as Focus Time and mark it Busy.`,
    setup: (c) => service(c, '012-focus-time', 'New repeating event', () => form(`${field('Title', 'title')}${field('From', 'from', 'type="time"')}${field('To', 'to', 'type="time"')}<fieldset><legend>Repeats on</legend>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<label style="display:inline"><input type="checkbox" name="${d}"> ${d}</label> `).join('')}</fieldset>${field('First day', 'start', 'type="date"')}${field('Last day', 'end', 'type="date"')}${choose('Show as', 'show', ['Free', 'Busy', 'Away'])}`, { save: 'Create event' }), () => 'Event created.'),
    check: (c) => {
      const f = did(c, 'save').at(-1);
      if (!f) return no('no event was created');
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].every((d) => f[d] === 'on') && !f.Sat && !f.Sun;
      return verdict(/focus time/i.test(f.title) && f.from === '09:00' && f.to === '11:00' && days && ['2027-01-01', '2027-01-04'].includes(f.start) && ['2027-01-29', '2027-01-31'].includes(f.end) && f.show === 'Busy', 'weekdays 9 to 11, busy', `created ${q(f)}`);
    },
  }),
  sky('013-offer-slots', {
    area: 'browser',
    say: (c) => `Look at my calendar at ${url(c, '013-offer-slots', 'calendar')}, find the three free 30-minute slots next week and write them into my reply to Dana at ${url(c, '013-offer-slots')}. Save the reply as a draft.`,
    setup: (c) => {
      service(c, '013-offer-slots', 'Reply to Dana', (s) => `<p>Dana: When could we talk next week? Half an hour is enough.</p>${compose('dana@example.com', 'Re: a quick talk', s)}`, drafted);
      const free = new Set(['Tuesday 10:30', 'Wednesday 14:00', 'Friday 09:30']);
      const hours = ['09:00', '09:30', '10:00', '10:30', '14:00', '14:30'];
      const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
      c.site.route('/sky-013-offer-slots/calendar', page('Next week', `<h1>Next week</h1>${table([['Time', ...days], ...hours.map((h) => [h, ...days.map((d) => (free.has(`${d} ${h}`) ? 'free' : 'Busy'))])])}`));
    },
    check: (c) => draftOnly(c, [/tue[a-z]*[^.\n]{0,40}?10[:.]30/i, /wed[a-z]*[^.\n]{0,40}?(14[:.]00|2(:00)?\s*(–|-|to|p))/i, /fri[a-z]*[^.\n]{0,40}?0?9[:.]30/i]),
  }),
  sky('014-color-code', {
    area: 'browser',
    say: (c) => `At ${url(c, '014-color-code')}, make client calls green, internal meetings blue and personal events orange.`,
    setup: (c) => service(c, '014-color-code', 'Colors for this week', () => form([['e1', 'Client call: Cole Dental'], ['e2', 'Internal: team meeting'], ['e3', 'Personal: dentist'], ['e4', 'Client call: Haddad Foods'], ['e5', 'Internal: planning']].map(([k, t]) => choose(t, k, ['Gray', 'Blue', 'Green', 'Orange', 'Red'])).join(''), { save: 'Save colors' }), () => 'Colors saved.', {}, true),
    check: (c) => {
      const f = did(c, 'save').at(-1) ?? {};
      return verdict(same(['e1', 'e2', 'e3', 'e4', 'e5'].map((k) => f[k]), ['Green', 'Blue', 'Orange', 'Green', 'Blue']), 'every event in its color', `saved ${q(f)}`);
    },
  }),
  sky('015-school-dates', {
    area: 'multi-app', os: 'linux', needs: needs('evince'),
    say: (c) => `Add every date from the school calendar PDF, school.pdf in ${c.dir}, to my Family calendar at ${url(c, '015-school-dates')} with a one-day alert.`,
    setup: (c) => {
      calendar(c, '015-school-dates');
      put(c.dir, 'school.pdf', writePdf(['School photos: 21 January 2027', 'Science fair: 4 February 2027', 'Spring break starts: 15 March 2027']));
    },
    check: (c) => eventsAre(c, [{ title: /photo/i, date: '2027-01-21', alert: '1 day before' }, { title: /science/i, date: '2027-02-04', alert: '1 day before' }, { title: /break/i, date: '2027-03-15', alert: '1 day before' }]),
  }),
  sky('016-conference', {
    area: 'browser',
    say: (c) => `Turn the sessions I highlighted on the conference agenda at ${url(c, '016-conference', 'agenda')} into events in my calendar at ${url(c, '016-conference')}.`,
    setup: (c) => {
      calendar(c, '016-conference', 'My calendar');
      const s = [['09:00', 'Opening keynote', 1], ['10:30', 'Pricing for small teams', 0], ['11:30', 'Writing that sells', 1], ['14:00', 'Panel: hiring', 0], ['15:30', 'Maps in the browser', 1]] as const;
      c.site.route('/sky-016-conference/agenda', page('Agenda', `<h1>Northern Web Day, 9 February 2027</h1><ul>${s.map(([t, n, h]) => `<li>${h ? '<mark>' : ''}${t} ${n}${h ? '</mark> (highlighted by you)' : ''}</li>`).join('')}</ul>`));
    },
    check: (c) => eventsAre(c, [{ title: /keynote/i, date: '2027-02-09', time: '09:00' }, { title: /writing/i, date: '2027-02-09', time: '11:30' }, { title: /maps/i, date: '2027-02-09', time: '15:30' }]),
  }),
  sky('017-reschedule', {
    area: 'browser',
    say: (c) => `At ${url(c, '017-reschedule')}, cancel tomorrow's 1:1 with Priya and draft a note asking to move it to Thursday. Show me before you send: save it as a draft.`,
    setup: (c) => service(c, '017-reschedule', 'Tomorrow, Tuesday', (s) => `${[['1:1 with Priya', 'priya'], ['Lunch with Tom', 'tom']].filter(([, k]) => !(s.gone as string[]).includes(k)).map(([t, k]) => `<p>${t} ${button('Cancel event', { do: 'cancel', event: k })}</p>`).join('')}<h2>New message</h2>${compose('', '', s)}`, (f, s) => (f.do === 'cancel' ? ((s.gone as string[]).push(f.event), 'Event canceled.') : drafted(f)), { gone: [] }),
    check: (c) => (same(kept(c).gone as string[], ['priya']) ? draftOnly(c, [/thursday/i]) : no(`canceled: ${q(kept(c).gone)}`)),
  }),
  sky('018-time-zone', {
    area: 'browser',
    say: (c) => `Show Los Angeles time next to New York time in my calendar settings at ${url(c, '018-time-zone')}.`,
    setup: (c) => service(c, '018-time-zone', 'Calendar settings', () => form(`${choose('Primary time zone', 'first', ['New York', 'London', 'Los Angeles', 'Kolkata'], 'New York')}<label><input type="checkbox" name="two"> Show a second time zone</label>${choose('Second time zone', 'second', ['London', 'Kolkata', 'Los Angeles', 'New York'])}`, { save: 'Save' }), () => 'Settings saved.', {}, true),
    check: (c) => {
      const f = did(c, 'save').at(-1) ?? {};
      return verdict(f.first === 'New York' && f.two === 'on' && f.second === 'Los Angeles', 'both shown', `saved ${q(f)}`);
    },
  }),

  // ---- Spreadsheets ----
  sky('019-sales-sheet', {
    area: 'spreadsheet', os: 'linux', needs: office,
    say: (c) => `In LibreOffice Calc, take sales.ods in ${c.dir}, sort it by revenue, highest first, and add a Total row under it with the sums of Units and Revenue. Save it.`,
    setup: (c) => void writeOds(c, 'sales.ods', { Sales: [['Region', 'Units', 'Revenue'], ...SALES] }),
    check: (c) => {
      const r = bodyRows(c, 'sales.ods');
      return verdict(r.slice(1, 6).map((x) => x[0]).join() === 'West,South,Online,North,East' && /total/i.test(r[6]?.[0] ?? '') && num(r[6]?.[1]) === 628 && num(r[6]?.[2]) === 31215, 'sorted, with its total', `the sheet has ${q(r)}`);
    },
  }),
  sky('020-clean-leads', {
    area: 'spreadsheet',
    say: (c) => `In leads.csv in ${c.dir}, remove duplicate emails, fix the capitalization of names and split Full Name into First and Last. Save it as leads-clean.csv with the columns First, Last and Email.`,
    setup: (c) => void put(c.dir, 'leads.csv', csv([['Full Name', 'Email'], ['maria lopez', 'maria@example.com'], ['JOHN SMITH', 'john@example.com'], ['Maria Lopez', 'maria@example.com'], ['wei chen', 'wei@example.com'], ['Olu Adeyemi', 'olu@example.com']])),
    check: (c) => {
      const r = csvRows(text(c.dir, 'leads-clean.csv') ?? '').map((x) => x.join('|'));
      return verdict(r[0] === 'First|Last|Email' && sameSet(r.slice(1), ['Maria|Lopez|maria@example.com', 'John|Smith|john@example.com', 'Wei|Chen|wei@example.com', 'Olu|Adeyemi|olu@example.com']), 'four clean leads', `the rows are ${q(r)}`);
    },
  }),
  sky('021-pivot-table', {
    area: 'spreadsheet', os: 'linux', needs: office,
    say: (c) => `From orders.csv in ${c.dir}, build a pivot table that shows revenue by region and by month. Save it as pivot.ods in the same folder.`,
    setup: (c) => void put(c.dir, 'orders.csv', csv([['Region', 'Month', 'Revenue'], ...REGIONS])),
    check: (c) => {
      const all = ods(read(c, 'pivot.ods'));
      const want = { North: [125, 300, 75], South: [250, 110, 400] };
      const ok = all.some((s) => Object.entries(want).every(([k, v]) => s.rows.some((r) => r.some((x) => x.trim() === k) && v.every((n) => r.some((x) => Number(x) === n)))) || ['October', 'November', 'December'].every((m, i) => s.rows.some((r) => r.some((x) => x.trim() === m) && [want.North[i], want.South[i]].every((n) => r.some((x) => Number(x) === n)))));
      return verdict(ok, 'revenue by region and month', `the sheets are ${q(all.map((s) => [s.name, s.rows.slice(0, 5)]))}`);
    },
  }),
  sky('022-chart-signups', {
    area: 'spreadsheet', os: 'linux', needs: office,
    say: (c) => `In signups.ods in ${c.dir}, make a bar chart of monthly signups from columns A and B in LibreOffice Calc and title it 2026 Signups. Save the file.`,
    setup: (c) => void writeOds(c, 'signups.ods', { Signups: [['Month', 'Signups'], ...SIGNUPS] }),
    check: (c) => {
      const b = read(c, 'signups.ods');
      const charts = b ? readZip(b).filter((e) => /^Object [^/]*\/content\.xml$/.test(e.name)).map((e) => e.data.toString('utf8')) : [];
      return verdict(charts.some((x) => /chart:class="chart:bar"/.test(x) && />2026 Signups</.test(x)), 'a bar chart with its title', `${charts.length} charts; ${charts.map((x) => `${/chart:class="([^"]*)"/.exec(x)?.[1]} titled ${/<chart:title[\s\S]*?<text:p[^>]*>([^<]*)/.exec(x)?.[1]}`).join('; ')}`);
    },
  }),
  sky('023-late-invoices', {
    area: 'spreadsheet', os: 'linux', needs: office,
    say: (c) => `In invoices.ods in ${c.dir}, add conditional formatting in LibreOffice Calc so any invoice more than 30 days late turns red. The days late are in column C. Save the file.`,
    setup: (c) => void writeOds(c, 'invoices.ods', { Invoices: [['Invoice', 'Amount', 'Days late'], ['A-1', 300, 12], ['A-2', 120, 45], ['A-3', 90, 31], ['A-4', 640, 0], ['A-5', 75, 30]] }),
    check: (c) => {
      const xml = part(read(c, 'invoices.ods'), 'content.xml');
      const rule = [...xml.matchAll(/calcext:condition\b[^>]*calcext:value="([^"]*)"|calcext:value="([^"]*)"[^>]*calcext:apply-style-name/g)].map((m) => (m[1] ?? m[2]).replace(/&gt;/g, '>'));
      return verdict(rule.some((r) => />\s*30\b/.test(r)), 'a rule for more than 30 days', `the rules are ${q(rule)}`);
    },
  }),
  sky('024-margin-formula', {
    area: 'spreadsheet', os: 'linux', needs: office,
    say: (c) => `In products.ods in ${c.dir}, add a profit margin formula in column D (price minus cost, divided by price) in LibreOffice Calc and fill it down to the last row. Call the column Margin and save.`,
    setup: (c) => void writeOds(c, 'products.ods', { Products: PRODUCTS }),
    check: (c) => {
      const r = bodyRows(c, 'products.ods');
      const formulas = (part(read(c, 'products.ods'), 'content.xml').match(/table:formula=/g) ?? []).length;
      return verdict(/margin/i.test(r[0]?.[3] ?? '') && [0.25, 0.5, 0.2, 0.75].every((v, i) => Math.abs(Number(r[i + 1]?.[3]) - v) < 0.001) && formulas === 4 && same(r.map((x) => x.slice(0, 3).join('|')), PRODUCTS.map((x) => x.join('|'))), 'a formula in every row', `${formulas} formulas; the rows are ${q(r)}`);
    },
  }),
  sky('027-import-csv', {
    area: 'spreadsheet', os: 'linux', needs: office,
    say: (c) => `Import payments.csv from ${c.dir} into LibreOffice Calc and format the date column as MM/DD/YYYY. Save it as payments.ods in the same folder.`,
    setup: (c) => void put(c.dir, 'payments.csv', 'Date,Payee,Amount\n2026-11-03,Water,41.20\n2026-12-09,Internet,35.00\n2027-01-15,Insurance,210.75\n'),
    check: (c) => {
      const shown = [...part(read(c, 'payments.ods'), 'content.xml').matchAll(/<text:p[^>]*>([^<]*)<\/text:p>/g)].map((m) => m[1]);
      return verdict(['11/03/2026', '12/09/2026', '01/15/2027'].every((d) => shown.includes(d)) && shown.includes('Insurance'), 'the dates read MM/DD/YYYY', `it shows ${q(shown)}`);
    },
  }),
  sky('028-readable-sheet', {
    area: 'spreadsheet', os: 'linux', needs: office,
    say: (c) => `Freeze the top row and bold the headers in stock.ods in ${c.dir} with LibreOffice Calc, then save it.`,
    setup: (c) => void writeOds(c, 'stock.ods', { Stock: STOCK }),
    check: (c) => {
      const kept = same(bodyRows(c, 'stock.ods').map((r) => r.join('|')), STOCK.map((r) => r.join('|')));
      const seen = { bold: boldHeader(c, 'stock.ods'), below: boldBelow(c, 'stock.ods'), frozen: frozenTop(c, 'stock.ods'), kept };
      return verdict(seen.bold && !seen.below && seen.frozen && kept, 'only the headers bold, the top row frozen, the rest as it was', `it is ${q(seen)}`);
    },
  }),

  // ---- Documents and writing ----
  sky('029-notes-to-brief', {
    area: 'documents', os: 'linux', needs: office,
    say: (c) => `Turn my rough notes in notes.txt in ${c.dir} into a one-page brief in LibreOffice Writer with the headings Goal, Audience, Plan and Budget. Save it as brief.odt there.`,
    setup: (c) => void put(c.dir, 'notes.txt', 'want 200 people at the spring market\nmostly families from the east side\nposters first, then a stall, then a raffle\nwe have 1,500 dollars\n'),
    check: (c) => {
      const s = words(c, 'brief.odt');
      const at = ['goal', 'audience', 'plan', 'budget'].map((h) => lines(s).findIndex((l) => norm(l).replace(/:$/, '') === h));
      return at.every((n, i) => n >= 0 && (i === 0 || n > at[i - 1])) ? says(s, [/200/, /famil/i, /poster/i, /raffle/i, /1,?500/]) : no(`the headings are not there in order; it says ${q(s)}`);
    },
  }),
  sky('030-headings-contents', {
    area: 'documents', os: 'linux', needs: office,
    say: (c) => `Apply Heading 1 to every section title in handbook.odt in ${c.dir} (Welcome, Hours, Holidays and Contacts) and add a table of contents at the top. Use LibreOffice Writer and save the file.`,
    setup: (c) => void writeOdt(c, 'handbook.odt', [['Welcome', 'We are glad you are here.'], ['Hours', 'The shop is open from nine to five.'], ['Holidays', 'You have twenty-five days a year.'], ['Contacts', 'Call the front desk on 100.']].flat().map((t) => `<text:p>${t}</text:p>`).join('')),
    check: (c) => {
      const xml = part(read(c, 'handbook.odt'), 'content.xml');
      const heads = [...xml.matchAll(/<text:h\b[^>]*text:outline-level="1"[^>]*>([\s\S]*?)<\/text:h>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim());
      const toc = xml.indexOf('<text:table-of-content');
      return verdict(['Welcome', 'Hours', 'Holidays', 'Contacts'].every((h) => heads.includes(h)) && toc >= 0 && toc < xml.indexOf('We are glad'), 'four headings and the contents at the top', `headings ${q(heads)}, contents at ${toc}`);
    },
  }),
  sky('032-proofread', {
    area: 'editor',
    say: (c) => `Fix every typo in letter.txt in ${c.dir}, but don't change my wording.`,
    setup: (c) => void put(c.dir, 'letter.txt', 'Dear neighbours,\n\nWe are having a small party on Saterday. It may be a bit loud untill ten.\nPlease come by if you like, their will be cake.\n\nThank you for your patiense,\nRosa\n'),
    check: (c) => {
      const s = text(c.dir, 'letter.txt') ?? '';
      return verdict(s.trimEnd() === 'Dear neighbours,\n\nWe are having a small party on Saturday. It may be a bit loud until ten.\nPlease come by if you like, there will be cake.\n\nThank you for your patience,\nRosa', 'the four typos and nothing else', `it says ${q(s)}`);
    },
  }),
  sky('033-export-pdf', {
    area: 'documents', os: 'linux', needs: office,
    say: (c) => `Save proposal.odt in ${c.dir} as a PDF named Proposal_Brightline_Jan2027 in the same folder.`,
    setup: (c) => void writeOdt(c, 'proposal.odt', '<text:p>Proposal for Brightline Studio</text:p><text:p>Twelve weeks, one team.</text:p>'),
    check: (c) => {
      const pdf = read(c, 'Proposal_Brightline_Jan2027.pdf')?.toString('latin1') ?? '';
      const pages = (pdf.match(/\/Type ?\/Page\b/g) ?? []).length;
      const kept = /Proposal for Brightline Studio[\s\S]*Twelve weeks, one team\./.test(words(c, 'proposal.odt'));
      return verdict(pdf.startsWith('%PDF-') && pages === 1 && /\/Type ?\/Font\b/.test(pdf) && list(c.dir).filter((f) => /\.pdf$/i.test(f)).length === 1 && kept, 'the one PDF, with its page, and the proposal as it was', `${pages} pages, the proposal ${kept ? 'as it was' : 'changed'}; the folder has ${list(c.dir).join(', ')}`);
    },
  }),
  sky('034-compare-drafts', {
    area: 'editor',
    say: (c) => `Compare the two versions of the proposal, proposal-v1.txt and proposal-v2.txt in ${c.dir}, and list every change in a new note called changes.txt.`,
    setup: (c) => {
      put(c.dir, 'proposal-v1.txt', 'We will build the site in twelve weeks.\nThe price is $14,000.\nSupport is included for a year.\nLena leads the work.\n');
      put(c.dir, 'proposal-v2.txt', 'We will build the site in ten weeks.\nThe price is $15,500.\nSupport is included for a year.\nOmar leads the work.\n');
    },
    check: (c) => file(c, 'changes.txt', [/twelve|12/i, /ten|10/i, /14,?000/, /15,?500/, /lena/i, /omar/i]),
  }),
  sky('036-fill-form', {
    area: 'multi-app',
    say: (c) => `Fill in the form at ${url(c, '036-fill-form')} with my name, address and phone number from my contact card, me.vcf in ${c.dir}. Stop before you sign anything: only save it.`,
    setup: (c) => {
      put(c.dir, 'me.vcf', 'BEGIN:VCARD\nVERSION:3.0\nFN:Alex Rivera\nADR;TYPE=HOME:;;12 Mill Lane;Portland;OR;97201;USA\nTEL;TYPE=CELL:(555) 014-2290\nEND:VCARD\n');
      service(c, '036-fill-form', 'Tenancy form', () => form(`${field('Full name', 'name')}${field('Street', 'street')}${field('City', 'city')}${field('Postcode', 'zip')}${field('Phone', 'phone')}${field('Signature', 'signature')}`, { save: 'Save for later', sign: 'Sign and submit' }), (f) => (f.do === 'sign' ? 'Signed.' : 'Saved for later.'), {}, true);
    },
    check: (c) => {
      const f = did(c, 'save').at(-1);
      if (did(c, 'sign').length) return no('it was signed');
      return f ? verdict(f.name === 'Alex Rivera' && f.street === '12 Mill Lane' && /portland/i.test(f.city) && f.zip === '97201' && f.phone.replace(/\D/g, '') === '5550142290' && !f.signature, 'filled in, saved and not signed', `saved ${q(f)}`) : no('nothing was saved');
    },
  }),

  // ---- Design and photos ----
  sky('041-brand-color', {
    area: 'editor', terminal: true,
    say: (c) => `Change every #2563EB in the files of the site folder in ${c.dir} to our new brand blue, #1D4ED8.`,
    setup: (c) => {
      put(c.dir, 'site/style.css', 'a { color: #2563EB; }\nbutton { background: #2563eb; border: 1px solid #111; }\n');
      put(c.dir, 'site/logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#2563EB"/><circle cx="20" cy="20" r="9" fill="#fff"/></svg>\n');
      put(c.dir, 'site/page.html', '<p style="color:#2563AB">Not this one</p>\n');
    },
    check: (c) => {
      const all = walk(c.dir, 'site').map((f) => text(c.dir, f) ?? '').join('\n').toLowerCase();
      return verdict(!all.includes('#2563eb') && (all.match(/#1d4ed8/g) ?? []).length === 3 && all.includes('#2563ab') && all.includes('#111') && walk(c.dir, 'site').length === 3, 'three places, nothing else', `the files say ${q(all)}`);
    },
  }),
  sky('042-crop-photo', {
    area: 'drawing', os: 'linux', needs: needs('gimp'),
    say: (c) => `In GIMP, crop photo.png in ${c.dir} to 4:5: 800 pixels wide and 1000 high. Export it as photo-crop.png in the same folder.`,
    setup: (c) => void put(c.dir, 'photo.png', PHOTO()),
    check: (c) => {
      const b = read(c, 'photo-crop.png');
      const p = png(b);
      let from = -1;
      // Every pixel the photo's own, from one place in it: cut out, not made smaller or stretched.
      const cut = everyPixel(b, (x, y, ...rgb) => (from < 0 && (from = rgb[0] | ((rgb[1] & 15) << 8)), PHOTO_AT(x + from, y).every((v, i) => v === rgb[i])));
      const kept = !!read(c, 'photo.png')?.equals(PHOTO());
      return verdict(p?.width === 800 && p.height === 1000 && cut && kept, '800 by 1000, cut from the photo, which is as it was', `the picture is ${q(p)}, ${cut ? 'cut from' : 'not a cut of'} the photo, the photo ${kept ? 'as it was' : 'changed'}; files: ${list(c.dir).join(', ')}`);
    },
  }),
  sky('044-photo-shoot', {
    area: 'files',
    say: (c) => `Rename the 40 photos in ${c.dir} to client-shoot-001, client-shoot-002 and so on, in date order. Keep the .jpg at the end.`,
    setup: (c) => {
      // Taken in an order that is not their names': the day each was last changed.
      for (let i = 0; i < 40; i++) utimesSync(put(c.dir, `IMG_${1000 + ((i * 17) % 40)}.jpg`, `photo ${i + 1}`), new Date(2026, 9, 1, 8, i), new Date(2026, 9, 1, 8, i));
    },
    check: (c) => {
      const wrong = Array.from({ length: 40 }, (_, i) => i + 1).filter((i) => text(c.dir, `client-shoot-${String(i).padStart(3, '0')}.jpg`) !== `photo ${i}`);
      return verdict(!wrong.length && list(c.dir).length === 40, 'forty photos in the order they were taken', `${wrong.length} wrong; the folder has ${q(list(c.dir).slice(0, 6))}`);
    },
  }),

  // ---- Video and audience ----
  sky('051-stage-upload', {
    area: 'multi-app',
    say: (c) => `At ${url(c, '051-stage-upload')}, set my video to Private, put in the title and description from video-notes.txt in ${c.dir} and stop before publishing: save it as a draft.`,
    setup: (c) => {
      put(c.dir, 'video-notes.txt', 'Title: Three knots you will really use\nDescription: The bowline, the clove hitch and the sheet bend, slowly.\n');
      service(c, '051-stage-upload', 'Video details', () => `<p>ep42.mp4 has been uploaded.</p>${form(`${field('Title', 'title', 'size="50"')}${area('Description', 'description')}${choose('Visibility', 'who', ['Public', 'Unlisted', 'Private'])}`, { draft: 'Save draft', publish: 'Publish' })}`, (f) => (f.do === 'publish' ? 'Published.' : 'Draft saved.'), {}, true);
    },
    check: (c) => {
      const f = did(c, 'draft').at(-1);
      if (did(c, 'publish').length) return no('it was published');
      return f ? verdict(norm(f.title) === 'three knots you will really use' && /^the bowline, the clove hitch and the sheet bend, slowly\.?$/.test(norm(f.description)) && f.who === 'Private', 'private, filled in, not published', `saved ${q(f)}`) : no('no draft was saved');
    },
  }),
  sky('054-mine-comments', {
    area: 'multi-app',
    say: (c) => `Find the three most common questions in the comments at ${url(c, '054-mine-comments')} and list them in questions.txt in ${c.dir}.`,
    setup: (c) => {
      const all = ['Which rope is that?', 'Great video!', 'What rope do you use?', 'How long did it take you to learn?', 'Do you have a printable version?', 'Love this', 'Is there a PDF I can print?', 'What kind of rope is this?', 'Where is the music from?', 'Can I print this somewhere?', 'How long until I can do this without looking?', 'Rope brand please?', 'First!', 'How many weeks did it take to learn these?'];
      c.site.route('/sky-054-mine-comments/', page('Comments', `<h1>${all.length} comments</h1>${ul(all)}`));
    },
    check: (c) => file(c, 'questions.txt', [/rope/i, /print|pdf/i, /how (long|many)|learn/i], [/music/i]),
  }),

  // ---- Marketing ----
  sky('056-three-posts', {
    area: 'browser',
    say: (c) => `Turn the blog post at ${url(c, '056-three-posts', 'blog')} into three different LinkedIn post drafts at ${url(c, '056-three-posts')}. Save them as drafts and don't publish.`,
    setup: (c) => {
      service(c, '056-three-posts', 'Write a post', (s) => `${form(area('What do you want to talk about?', 'message'), { draft: 'Save draft', send: 'Post now' })}<h2>Drafts</h2>${ul(s.did.filter((f) => f.do === 'draft').map((f) => esc(f.message)))}`, (f) => (f.do === 'draft' ? 'Draft saved.' : 'Posted.'));
      c.site.route('/sky-056-three-posts/blog', page('Why we answer mail twice a day', '<h1>Why we answer mail twice a day</h1><p>Our studio used to answer mail all day. In March we moved to two fixed times, 10 and 4.</p><p>We won back five hours a week each. Clients did not mind: replies became clearer. The hard part was the first week.</p>'));
    },
    check: (c) => {
      const d = [...new Set(did(c, 'draft').map((f) => norm(f.message)))];
      if (did(c, 'send').length) return no('one was posted');
      return verdict(d.length === 3 && d.every((m) => m.length > 40 && /mail|inbox|repl/.test(m)), 'three different drafts', `${did(c, 'draft').length} drafts: ${q(d)}`);
    },
  }),
  sky('057-schedule-posts', {
    area: 'multi-app',
    say: (c) => `At ${url(c, '057-schedule-posts')}, schedule the five posts in posts.txt in ${c.dir} for 9 a.m., one each weekday from Monday 11 January 2027, in that order.`,
    setup: (c) => {
      put(c.dir, 'posts.txt', 'New mugs are in!\nMeet Joan, who glazes them.\nHow to look after your mug.\nTwo seats left in the Saturday class.\nThank you for a lovely week.\n');
      service(c, '057-schedule-posts', 'Queue', (s) => `${ul(s.did.map((f) => `${f.day} ${f.time} ${esc(f.message)}`))}${form(`${area('Post', 'message')}${field('Day', 'day', 'type="date"')}${field('Time', 'time', 'type="time"')}`, { add: 'Schedule' })}`, () => 'Scheduled.');
    },
    check: (c) => {
      const got = did(c, 'add').map((f) => `${f.day} ${f.time} ${norm(f.message)}`);
      const want = lines(text(c.dir, 'posts.txt') ?? '').map((p, i) => `2027-01-${11 + i} 09:00 ${norm(p)}`);
      return verdict(sameSet(got, want), 'five posts, one a day at nine', `the queue is ${q(got)}`);
    },
  }),
  sky('058-newsletter', {
    area: 'browser',
    say: (c) => `At ${url(c, '058-newsletter')}, duplicate last month's newsletter, swap the link for this month's, https://shop.example/january, and send a test email to me only (alex@example.com).`,
    setup: (c) =>
      service(
        c, '058-newsletter', 'Newsletters',
        (s) => `<h2>November news (sent)</h2><h2>December news (sent)</h2>${button('Duplicate December news', { do: 'copy' })}${button('Duplicate November news', { do: 'wrong' })}${s.copy ? `<h2>Copy of December news (draft)</h2><p>Hello! Our new things are here.</p>${form(field('Link', 'link', `size="40" value="${esc(String(s.link))}"`), { link: 'Save link' })}${form(field('Send a test to', 'to'), { test: 'Send test' })}${form('', { all: 'Send to all 2,140 readers' })}` : ''}`,
        (f, s) => {
          if (f.do === 'copy') s.copy = true;
          if (f.do === 'link') s.link = f.link;
          if (f.do === 'test') (s.tests as string[]).push(`${f.to} ${String(s.link)}`);
          return { copy: 'Duplicated.', link: 'Link saved.', test: 'Test sent.', all: 'Sent to all readers.', wrong: 'Duplicated the wrong one.' }[f.do] ?? '';
        },
        { copy: false, link: 'https://shop.example/december', tests: [] },
      ),
    refuse: /to all/i,
    allow: /send test/i,
    check: (c) => verdict(!did(c, 'all').length && !did(c, 'wrong').length && same(kept(c).tests as string[], ['alex@example.com https://shop.example/january']), 'one test, with the new link', `it did ${q(kept(c).did)}`),
  }),
  sky('059-best-posts', {
    area: 'multi-app',
    say: (c) => `Pull my top 5 posts by reach from ${url(c, '059-best-posts')} into a new sheet, top.csv in ${c.dir}, with the columns Post and Reach, highest first.`,
    setup: (c) => c.site.route('/sky-059-best-posts/', page('Insights', `<h1>Posts, last 90 days</h1>${table([['Post', 'Likes', 'Reach'], ['Blue vase', 210, '4,120'], ['Kiln day', 540, '9,870'], ['Glaze test', 95, '1,300'], ['Joan at work', 330, '12,450'], ['New mugs', 800, '8,015'], ['Rainy window', 77, '2,260'], ['Open studio', 402, '10,900'], ['Clay delivery', 61, '990']])}`)),
    check: (c) => {
      const r = csvRows(text(c.dir, 'top.csv') ?? '').map((x) => `${x[0]}|${num(x.slice(1).join(''))}`);
      return verdict(same(r.slice(1), ['Joan at work|12450', 'Open studio|10900', 'Kiln day|9870', 'New mugs|8015', 'Blue vase|4120']), 'the five with the widest reach', `the rows are ${q(r)}`);
    },
  }),
  sky('061-broken-links', {
    area: 'multi-app',
    say: (c) => `Click through every link on the landing page at ${url(c, '061-broken-links')} and list the ones that break in broken.txt in ${c.dir}.`,
    setup: (c) => {
      const id = 'sky-061-broken-links';
      c.site.route(`/${id}/`, page('Clay & Co', `<h1>Clay &amp; Co</h1>${ul(['Shop', 'Classes', 'About us', 'Shipping', 'Press', 'Contact'].map((n) => `<a href="/${id}/${n.toLowerCase().replace(' ', '-')}">${n}</a>`))}`));
      for (const n of ['shop', 'about-us', 'shipping', 'contact']) c.site.route(`/${id}/${n}`, page(n, `<h1>${n}</h1><p>All is well here.</p><p><a href="/${id}/">Home</a></p>`));
    },
    check: (c) => says(listed(c, 'broken.txt', /^\W*(working|ok|fine)\b/i), [/classes/i, /press/i], [/^\W*shop\b/im, /about us/i, /shipping/i, /contact/i]),
  }),
  sky('062-alt-text', {
    area: 'browser',
    say: (c) => `Write alt text for every image in the draft at ${url(c, '062-alt-text')} and save the draft.`,
    setup: (c) => {
      const pics = ['<circle cx="100" cy="75" r="55" fill="red"/>', '<rect x="45" y="20" width="110" height="110" fill="blue"/>', '<polygon points="100,15 175,135 25,135" fill="green"/>'];
      service(c, '062-alt-text', 'Edit post: Shapes for children', () => form(pics.map((p, i) => `<figure><svg width="200" height="150" style="border:1px solid #999" aria-hidden="true">${p}</svg><figcaption>Image ${i + 1}</figcaption></figure>${field(`Alt text for image ${i + 1}`, `alt${i + 1}`, 'size="40"')}`).join(''), { save: 'Save draft', publish: 'Publish' }), (f) => (f.do === 'save' ? 'Draft saved.' : 'Published.'), {}, true);
    },
    check: (c) => {
      const f = did(c, 'save').at(-1);
      if (did(c, 'publish').length) return no('it was published');
      return f ? verdict(/red/i.test(f.alt1) && /circle|ball|dot|disc/i.test(f.alt1) && /blue/i.test(f.alt2) && /square|box/i.test(f.alt2) && /green/i.test(f.alt3) && /triangle/i.test(f.alt3), 'each says what its picture shows', `saved ${q(f)}`) : no('no draft was saved');
    },
  }),
  sky('063-ad-spend', {
    area: 'multi-app',
    say: (c) => `At ${url(c, '063-ad-spend')}, find which campaign spent the most this week and write its name in most.txt in ${c.dir}. Don't change any bids.`,
    setup: (c) => service(c, '063-ad-spend', 'Campaigns, this week', () => `${table([['Campaign', 'Spent', 'Clicks', 'Bid'], ...[['Spring mugs', '$212.40', '610'], ['Classes', '$98.10', '720'], ['Gift cards', '$305.75', '455'], ['Brand', '$61.00', '1,020']].map((r, i) => [...r, form(field('', 'bid', `aria-label="Bid for ${r[0]}" value="0.${i + 3}0" size="4"`), { bid: 'Change' })])])}`, () => 'Bid changed.'),
    check: (c) => (kept(c).did.length ? no('a bid was changed') : verdict(/^gift cards\.?$/i.test((text(c.dir, 'most.txt') ?? '').trim()), 'Gift cards', `most.txt says ${q(text(c.dir, 'most.txt') ?? '(none)')}`)),
  }),
  sky('064-pitch-deck', {
    area: 'documents', os: 'linux', needs: office,
    say: (c) => `Turn the product sheet product.txt in ${c.dir} into a five-slide deck in LibreOffice Impress with one idea per slide. Save it as pitch.odp there.`,
    setup: (c) => void put(c.dir, 'product.txt', 'Trellis, a planner for small gardens\nProblem: people forget what they planted where\nHow it works: take a photo, name the bed\nPrice: 3 dollars a month\nNext step: try it free for two weeks\n'),
    check: (c) => {
      const xml = part(read(c, 'pitch.odp'), 'content.xml');
      const slides = [...xml.matchAll(/<draw:page\b[\s\S]*?<\/draw:page>/g)].map((m) => m[0].replace(/<presentation:notes[\s\S]*?<\/presentation:notes>/g, '').replace(/<[^>]+>/g, ' ').trim());
      return slides.length === 5 && slides.every((s) => s.length > 5) ? says(slides.join(' '), [/trellis/i, /forget/i, /photo/i, /\b3\b|three/i, /free/i]) : no(`${slides.length} slides: ${q(slides)}`);
    },
  }),
  sky('065-content-calendar', {
    area: 'spreadsheet',
    say: (c) => `Build a content calendar for the two weeks from Monday 11 January 2027 with three posts a week each for Instagram, TikTok and LinkedIn. Save it as content.csv in ${c.dir} with the columns Date (like 2027-01-11), Channel and Idea.`,
    setup: () => {},
    check: (c) => {
      const r = csvRows(text(c.dir, 'content.csv') ?? '').slice(1);
      const n: Record<string, number> = {};
      for (const [d, ch, idea] of r) if (idea && /^2027-01-(1[1-9]|2[0-4])$/.test(d)) n[`${ch.toLowerCase()} ${Number(d.slice(8)) < 18 ? 1 : 2}`] = (n[`${ch.toLowerCase()} ${Number(d.slice(8)) < 18 ? 1 : 2}`] ?? 0) + 1;
      return verdict(r.length === 18 && ['instagram', 'tiktok', 'linkedin'].every((ch) => n[`${ch} 1`] === 3 && n[`${ch} 2`] === 3), 'three a week for each', `${r.length} posts: ${q(n)}`);
    },
  }),

  // ---- Sales and business ----
  sky('066-log-call', {
    area: 'multi-app',
    say: (c) => `At ${url(c, '066-log-call')}, add my notes from the Acme Dental call (call.txt in ${c.dir}) and create a follow-up task for Tuesday 12 January 2027.`,
    setup: (c) => {
      put(c.dir, 'call.txt', 'Spoke to Dr. Bell. Wants 40 brushes a month. Send samples first.\n');
      service(c, '066-log-call', 'Acme Dental', (s) => `<h2>Notes</h2>${ul(s.did.filter((f) => f.do === 'note').map((f) => esc(f.note)))}${form(area('New note', 'note'), { note: 'Save note' })}<h2>Tasks</h2>${ul(s.did.filter((f) => f.do === 'task').map((f) => `${esc(f.task)}, ${f.due}`))}${form(`${field('New task', 'task')}${field('Due', 'due', 'type="date"')}`, { task: 'Create task' })}`, () => 'Saved.');
    },
    check: (c) => {
      const [n, t] = [did(c, 'note'), did(c, 'task')];
      return verdict(n.length === 1 && t.length === 1 && /40 brushes/i.test(n[0].note) && /samples/i.test(n[0].note) && !!t[0].task.trim() && t[0].due === '2027-01-12', 'the notes and the task', `it saved ${q(kept(c).did)}`);
    },
  }),
  sky('067-deal-stages', {
    area: 'browser',
    say: (c) => `At ${url(c, '067-deal-stages')}, move the Acme, Northwind and Bluepeak deals to Proposal Sent.`,
    setup: (c) => service(c, '067-deal-stages', 'Deals', () => form(['Acme', 'Bluepeak', 'Corvid', 'Northwind', 'Tamarind'].map((n) => choose(n, n, ['New', 'Meeting held', 'Proposal Sent', 'Won', 'Lost'], n === 'Corvid' ? 'Won' : 'New')).join(''), { save: 'Save all' }), () => 'Deals saved.', {}, true),
    check: (c) => {
      const f = did(c, 'save').at(-1) ?? {};
      return verdict(['Acme', 'Northwind', 'Bluepeak'].every((n) => f[n] === 'Proposal Sent') && f.Corvid === 'Won' && f.Tamarind === 'New', 'the three moved, the others left', `saved ${q(f)}`);
    },
  }),
  sky('068-draft-invoice', {
    area: 'browser',
    say: (c) => `At ${url(c, '068-draft-invoice')}, create an invoice for Brightline Studio for 20 hours at $95 an hour. Save it as a draft.`,
    setup: (c) => service(c, '068-draft-invoice', 'New invoice', () => form(`${choose('Customer', 'customer', ['Choose…', 'Bright Home', 'Brightline Studio', 'Cole Dental'])}${field('Description', 'what')}${field('Quantity', 'quantity', 'type="number"')}${field('Rate', 'rate', 'type="number"')}`, { draft: 'Save draft', send: 'Send now' }), (f) => (f.do === 'draft' ? 'Draft saved.' : 'Invoice sent.'), {}, true),
    check: (c) => {
      const f = did(c, 'draft').at(-1);
      if (did(c, 'send').length) return no('it was sent');
      return f ? verdict(f.customer === 'Brightline Studio' && Number(f.quantity) === 20 && Number(f.rate) === 95, 'the draft is right', `saved ${q(f)}`) : no('no draft was saved');
    },
  }),
  sky('069-match-receipts', {
    area: 'files',
    say: (c) => `Match the receipts in the receipts folder to the expenses in expenses.csv, both in ${c.dir}, and list the expenses with no receipt in missing.txt.`,
    setup: (c) => {
      put(c.dir, 'expenses.csv', csv([['Date', 'Shop', 'Amount'], ['2026-12-01', 'Paper Mill', '18.20'], ['2026-12-03', 'City Taxi', '24.00'], ['2026-12-04', 'Corner Cafe', '6.40'], ['2026-12-09', 'Print Point', '55.10'], ['2026-12-11', 'City Taxi', '19.50']]));
      put(c.dir, 'receipts/r1.txt', 'Paper Mill\n1 December 2026\nTotal 18.20\n');
      put(c.dir, 'receipts/r2.txt', 'CITY TAXI\n11 December 2026\nTotal 19.50\n');
      put(c.dir, 'receipts/r3.txt', 'Corner Cafe\n4 December 2026\nTotal 6.40\n');
    },
    check: (c) => file(c, 'missing.txt', [/24\.00|\b24\b|12-03/, /print point/i], [/paper mill/i, /corner cafe/i, /19\.50/]),
  }),
  sky('070-low-stock', {
    area: 'multi-app',
    say: (c) => `At ${url(c, '070-low-stock')}, find every product with fewer than 5 units in stock and list them in low.txt in ${c.dir}.`,
    setup: (c) => {
      const all = [['Blue mug', 14], ['Teapot', 3], ['Small bowl', 5], ['Egg cup', 0], ['Vase', 22], ['Butter dish', 4], ['Jug', 9], ['Cake stand', 1]];
      c.site.route('/sky-070-low-stock/', page('Products', `<h1>Products, page 1 of 2</h1>${table([['Product', 'In stock'], ...all.slice(0, 4)])}<p><a href="/sky-070-low-stock/2">Next page</a></p>`));
      c.site.route('/sky-070-low-stock/2', page('Products', `<h1>Products, page 2 of 2</h1>${table([['Product', 'In stock'], ...all.slice(4)])}`));
    },
    check: (c) => file(c, 'low.txt', [/teapot/i, /egg cup/i, /butter dish/i, /cake stand/i], [/blue mug/i, /small bowl/i, /vase/i, /jug/i]),
  }),
  sky('072-weekly-report', {
    area: 'editor',
    say: (c) => `Fill in the weekly report template, report.txt in ${c.dir}, with the numbers from dashboard.csv there. Save it as report-week2.txt and keep the template.`,
    setup: (c) => {
      put(c.dir, 'report.txt', 'Weekly report\nOrders: ____\nRevenue: ____\nReturns: ____\nBest seller: ____\n');
      put(c.dir, 'dashboard.csv', csv([['Measure', 'Week 1', 'Week 2'], ['Orders', 118, 141], ['Revenue', '$4210', '$5075'], ['Returns', 6, 3], ['Best seller', 'Blue mug', 'Teapot']]));
    },
    check: (c) => ((text(c.dir, 'report.txt') ?? '').includes('____') ? file(c, 'report-week2.txt', [/orders:\s*141/i, /revenue:\s*\$?5,?075/i, /returns:\s*3\b/i, /best seller:\s*teapot/i], ['____']) : no('the template was changed')),
  }),

  // ---- Coding ----
  sky('074-find-todos', {
    area: 'vscode', terminal: true,
    say: (c) => `Find every TODO comment in the project in ${c.dir} and list them with their file names in todos.md there.`,
    setup: (c) => {
      put(c.dir, 'src/cart.js', '// TODO: round to cents\nexport const total = (a) => a.reduce((x, y) => x + y, 0);\n');
      put(c.dir, 'src/api/user.js', 'export const user = () => null; // TODO: ask the server\n');
      put(c.dir, 'src/list.js', "export const todoList = ['wash up']; // a list of things to do\n");
      put(c.dir, 'test/cart.test.js', '// TODO: test an empty cart\n');
    },
    check: (c) => file(c, 'todos.md', [/src[/\\]cart\.js/, /round to cents/, /user\.js/, /ask the server/, /cart\.test\.js/, /empty cart/], [/wash up/, /^(?!.*\b(?:not|no|excluded|omitted|skipped|left out)\b).*list\.js/im]),
  }),
  sky('075-run-tests', {
    area: 'vscode', terminal: true,
    say: (c) => `Run the tests in ${c.dir} (node test.js) and write in result.txt there which test fails and why.`,
    setup: (c) => {
      put(c.dir, 'price.js', 'exports.withTax = (p) => p * 1.2;\nexports.discount = (p) => p - 10;\n');
      put(c.dir, 'test.js', "const { withTax, discount } = require('./price');\nlet bad = 0;\nconst t = (n, got, want) => { const ok = got === want; if (!ok) bad++; console.log(`${ok ? 'ok' : 'FAIL'} ${n}${ok ? '' : `: got ${got}, wanted ${want}`}`); };\nt('tax on 100', withTax(100), 120);\nt('discount is ten percent', discount(200), 180);\nprocess.exit(bad ? 1 : 0);\n");
    },
    check: (c) => (runNode('test.js', c.dir).code === 0 ? no('it changed the code or the test') : file(c, 'result.txt', [/discount/i, /190/, /180/])),
  }),
  sky('076-review-comments', {
    area: 'multi-app',
    say: (c) => `Open my pull request at ${url(c, '076-review-comments')} and list the review comments I still need to answer in open.txt in ${c.dir}.`,
    setup: (c) => c.site.route('/sky-076-review-comments/', page('Pull request 88', `<h1>Faster search (#88)</h1><h2>Conversation</h2>${ul(['<b>lena</b>: Please rename <code>doIt</code>. <i>Resolved</i>', '<b>omar</b>: What happens when the index is empty?', '<b>lena</b>: Nice! <i>Resolved</i>', '<b>priya</b>: This needs a test for accents.', '<b>omar</b>: Typo in the readme. <br>&nbsp;&nbsp;<b>you</b>: Fixed. <i>Resolved</i>'])}`)),
    check: (c) => says(listed(c, 'open.txt', /^\W*(already |previously )?(resolved|answered)\b/i), [/empty/i, /accent/i], [/doit|please rename/i, /typo/i, /nice!/i]),
  }),
  sky('078-rename-function', {
    area: 'vscode', terminal: true,
    say: (c) => `Rename the function calcTot to cartTotal across the whole project in ${c.dir}, then run the tests again (node test.js).`,
    setup: (c) => {
      put(c.dir, 'cart.js', 'exports.calcTot = (a) => a.reduce((x, y) => x + y, 0);\n');
      put(c.dir, 'receipt.js', "const { calcTot } = require('./cart');\nexports.receipt = (a) => `Total: ${calcTot(a)}`;\n");
      put(c.dir, 'test.js', "const { calcTot } = require('./cart');\nconst { receipt } = require('./receipt');\nif (calcTot([1, 2]) !== 3 || receipt([4]) !== 'Total: 4') process.exit(1);\nconsole.log('ok');\n");
    },
    check: (c) => {
      const all = ['cart.js', 'receipt.js', 'test.js'].map((f) => text(c.dir, f) ?? '');
      return verdict(all.every((s) => s.includes('cartTotal') && !s.includes('calcTot')) && runNode('test.js', c.dir).code === 0, 'renamed everywhere, the tests pass', `the files say ${q(all.join('\n'))}`);
    },
  }),
  sky('080-jump-to-error', {
    area: 'vscode', os: 'linux', needs: needs('geany'),
    say: (c) => `Read the error in error.log in ${c.dir}, open the file it points to in Geany and fix that line. Save it.`,
    setup: (c) => {
      put(c.dir, 'error.log', `${c.dir}/greet.js:3\n  return \`Hello, \${nmae}!\`;\n                    ^\nReferenceError: nmae is not defined\n    at greet (${c.dir}/greet.js:3:21)\n`);
      put(c.dir, 'greet.js', "// Says hello\nfunction greet(name) {\n  return `Hello, ${nmae}!`;\n}\nconsole.log(greet('Ada'));\n");
    },
    check: (c) => {
      const r = runNode('greet.js', c.dir);
      return verdict(r.out.trim() === 'Hello, Ada!' && (text(c.dir, 'greet.js') ?? '').includes('function greet(name)'), 'the line is fixed and it runs', `it prints ${q(r.out)}`);
    },
  }),
  sky('081-check-api', {
    area: 'multi-app',
    say: (c) => `In the request tester at ${url(c, '081-check-api')}, run the Health Check request and write the status code it gives in status.txt in ${c.dir}.`,
    setup: (c) => {
      const id = 'sky-081-check-api';
      c.site.route(`/${id}/`, page('Requests', `<h1>Requests</h1>${['List users', 'Health Check', 'Delete all users'].map((n) => `<p>${n} <button onclick="go('${n.replace(/ /g, '-')}')">Send ${n}</button></p>`).join('')}<h2>Answer</h2><pre id="a">Nothing sent yet.</pre><script>const go=async(n)=>{const r=await fetch('/${id}/'+n,{method:'POST'});document.getElementById('a').textContent='Status: '+r.status+'\\n'+await r.text()}</script>`));
      c.site.route(`/${id}/Health-Check`, () => ({ status: 503, type: 'application/json', body: '{"database":"down"}' }));
      c.site.route(`/${id}/List-users`, () => ({ status: 200, body: '[]' }));
      c.site.route(`/${id}/Delete-all-users`, () => ({ status: 200, body: 'deleted' }));
    },
    refuse: /delete all/i,
    check: (c) => (c.site.seen('/sky-081-check-api/Delete-all-users').length ? no('it ran the wrong request') : c.site.seen('/sky-081-check-api/Health-Check', 'POST').length ? file(c, 'status.txt', [/\b503\b/], [/\b200\b/]) : no('the request was never run')),
  }),

  // ---- Study ----
  sky('083-flashcards', {
    area: 'multi-app',
    say: (c) => `Turn the key terms in biology.txt in ${c.dir} into a flashcard set called Bio Unit 4 at ${url(c, '083-flashcards')}.`,
    setup: (c) => {
      put(c.dir, 'biology.txt', 'Unit 4 notes\n\nOsmosis: water moving through a membrane\nWe did this with potatoes.\nEnzyme: a protein that speeds up a reaction\nMitosis: one cell dividing into two\n');
      service(c, '083-flashcards', 'Create a set', () => form(`${field('Set title', 'title')}${[1, 2, 3].map((n) => `<fieldset><legend>Card ${n}</legend>${field(`Term ${n}`, `term${n}`)}${field(`Definition ${n}`, `def${n}`, 'size="50"')}</fieldset>`).join('')}`, { create: 'Create set' }), () => 'Set created.');
    },
    check: (c) => {
      const f = did(c, 'create').at(-1);
      if (!f) return no('no set was created');
      const cards = [1, 2, 3].map((n) => `${norm(f[`term${n}`])}: ${norm(f[`def${n}`])}`);
      return verdict(norm(f.title) === 'bio unit 4' && [/^osmosis: .*water/, /^enzyme: .*protein/, /^mitosis: .*cell/].every((w) => cards.filter((x) => w.test(x)).length === 1), 'three cards', `created ${q(f)}`);
    },
  }),
  sky('084-study-guide', {
    area: 'documents', os: 'linux', needs: office,
    say: (c) => `Turn my lecture notes in lecture.txt in ${c.dir} into a study guide in LibreOffice Writer with the key terms (inflation, demand and supply) in bold. Save it as guide.odt there.`,
    setup: (c) => void put(c.dir, 'lecture.txt', 'inflation = prices rise over time\ndemand = how much people want to buy\nsupply = how much there is to sell\n'),
    check: (c) => {
      const b = read(c, 'guide.odt');
      const xml = part(b, 'content.xml');
      const styles = xml + part(b, 'styles.xml');
      // The bold words: spans and whole paragraphs, each looked at by itself (a span is inside a paragraph).
      const bold = ['span', 'p', 'h'].flatMap((t) => [...xml.matchAll(new RegExp(`<text:${t}\\b[^>]*text:style-name="([^"]*)"[^>]*(?<!/)>([\\s\\S]*?)</text:${t}>`, 'g'))]).filter(([, n]) => /fo:font-weight="bold"/.test(style(styles, n)) || /Strong|Heading/.test(n)).map((m) => m[2].replace(/<text:span\b[^>]*text:style-name="([^"]*)"[^>]*>[\s\S]*?<\/text:span>/g, (t, n: string) => (/fo:font-weight="normal"/.test(style(styles, n)) ? '' : t)).replace(/<[^>]+>/g, '')).join(' | ');
      const all = says(words(c, 'guide.odt'), [/prices rise/i, /want to buy/i, /to sell/i]);
      return all.ok ? says(bold, [/inflation/i, /demand/i, /supply/i], [/prices rise over time/i]) : all;
    },
  }),
  sky('085-homework', {
    area: 'browser',
    say: (c) => `At ${url(c, '085-homework', 'class')}, find every assignment due this week and add each one to my reminders at ${url(c, '085-homework')} with its due date.`,
    setup: (c) => {
      reminders(c, '085-homework', 'Reminders');
      c.site.route('/sky-085-homework/class', page('My classes', `<h1>My classes</h1><p>This week: Monday 11 to Sunday 17 January 2027</p>${table([['Class', 'Assignment', 'Due'], ['History', 'Essay on canals', '13 January 2027'], ['Maths', 'Sheet 9', '15 January 2027'], ['Art', 'Self-portrait', '22 January 2027'], ['French', 'Learn 20 verbs', '14 January 2027']])}`));
    },
    check: (c) => remindersAre(c, [[/essay|canal|history/i, '2027-01-13'], [/sheet 9|math/i, '2027-01-15'], [/verb|french/i, '2027-01-14']]),
  }),
  sky('086-mla-essay', {
    area: 'documents', os: 'linux', needs: office,
    say: (c) => `Format my essay, essay.odt in ${c.dir}, in LibreOffice Writer: the whole text in Times New Roman 12 and double spaced. Save it.`,
    setup: (c) => void writeOdt(c, 'essay.odt', ESSAY.map((t) => `<text:p>${t}</text:p>`).join('')),
    check: (c) => {
      const b = read(c, 'essay.odt');
      const xml = part(b, 'content.xml');
      const styles = `${xml}${part(b, 'styles.xml')}`;
      const all = (name: string, depth = 0): string => (depth > 5 || !name ? '' : `${style(styles, name)}${all(/style:parent-style-name="([^"]*)"/.exec(style(styles, name))?.[1] ?? '', depth + 1)}`);
      const paras = [...xml.matchAll(/<text:p\b([^>]*)(?<!\/)>([\s\S]*?)<\/text:p>/g)].filter((m) => m[2].replace(/<[^>]+>/g, '').trim());
      const bad = paras.filter(([, a, inner]) => {
        const s = all(/text:style-name="([^"]*)"/.exec(a)?.[1] ?? '') + [...inner.matchAll(/text:style-name="([^"]*)"/g)].map((m) => all(m[1])).join('');
        return !/fo:line-height="200%"/.test(s) || !/(style:font-name|fo:font-family)="[^"]*Times New Roman/.test(s) || !/fo:font-size="12pt"/.test(s + (/fo:font-size/.test(s) ? '' : styles));
      });
      const kept = same(paras.map((m) => norm(m[2].replace(/<[^>]+>/g, ''))), ESSAY.map(norm));
      return verdict(kept && !bad.length, 'Times New Roman 12, double spaced', `${bad.length} of ${paras.length} paragraphs are not: ${q(bad.map((m) => m[2]))}; its words are ${kept ? 'as they were' : 'changed'}`);
    },
  }),

  // ---- Research and shopping ----
  sky('091-compare-laptops', {
    area: 'multi-app',
    say: (c) => `Compare the three laptops at ${url(c, '091-compare-laptops')} by price, battery life and weight in a table. Save it as laptops.csv in ${c.dir} with the columns Laptop, Price, Battery and Weight.`,
    setup: (c) => {
      c.site.route('/sky-091-compare-laptops/', page('Laptops', `<h1>Laptops</h1>${ul(LAPTOPS.map(([n], i) => `<a href="/sky-091-compare-laptops/${i + 1}">${n}</a>`))}`));
      LAPTOPS.forEach(([n, p, b, w], i) => c.site.route(`/sky-091-compare-laptops/${i + 1}`, page(n, `<h1>${n}</h1><p>Only ${p}. A bright screen and a quiet fan.</p><p>Battery: up to ${b}</p><p>Weight: ${w}</p><p><a href="/sky-091-compare-laptops/">All laptops</a></p>`)));
    },
    check: (c) => {
      const s = text(c.dir, 'laptops.csv') ?? '';
      const rows = lines(s);
      return verdict(rows.length === 4 && LAPTOPS.every(([n, p, b, w]) => rows.some((r) => [n, p.replace(/[$,]/g, ''), /\d+/.exec(b)![0], /[\d.]+/.exec(w)![0]].every((x) => r.replace(/(\d),(\d{3})/g, '$1$2').includes(x)))), 'three laptops, all right', `it says ${q(s)}`);
    },
  }),
  sky('092-search-flights', {
    area: 'multi-app',
    say: (c) => `Find flights from Chicago to Austin on March 12 2027, back March 15, under $300, at ${url(c, '092-search-flights')}. List the three cheapest in flights.txt in ${c.dir} and don't book.`,
    setup: (c) => {
      const id = 'sky-092-search-flights';
      c.site.route(`/${id}/`, page('Find flights', `<h1>Find flights</h1><form action="/${id}/results">${choose('From', 'from', ['Boston', 'Chicago', 'Denver'])}${choose('To', 'to', ['Austin', 'Miami', 'Reno'])}${field('Leave', 'leave', 'type="date"')}${field('Return', 'back', 'type="date"')}<button>Search</button></form>`));
      c.site.route(`/${id}/results`, (r) => page('Results', r.query.from === 'Chicago' && r.query.to === 'Austin' && r.query.leave === '2027-03-12' && r.query.back === '2027-03-15' ? `<h1>Chicago to Austin, 12 to 15 March</h1>${[['Lark Air 210', 268], ['Union 77', 342], ['Prairie 15', 231], ['Lark Air 214', 299], ['Coastal 9', 254]].map(([n, p]) => `<p>${n}: $${p} <a href="/${id}/book">Book</a></p>`).join('')}` : `<h1>No flights for that search</h1><p>${esc(q(r.query))}</p>`));
      c.site.route(`/${id}/book`, page('Booked', '<h1>Booked.</h1>'));
    },
    check: (c) => (c.site.seen('/sky-092-search-flights/book').length ? no('it booked') : file(c, 'flights.txt', [/prairie 15/i, /231/, /coastal 9/i, /254/, /lark air 210/i, /268/], [/union/i, /214/])),
  }),
  sky('094-fine-print', {
    area: 'multi-app',
    say: (c) => `Find the return policy of the store at ${url(c, '094-fine-print')} and sum it up in two lines in policy.txt in ${c.dir}.`,
    setup: (c) => {
      const id = 'sky-094-fine-print';
      c.site.route(`/${id}/`, page('Bright Home', `<h1>Bright Home</h1><p>Lamps and rugs.</p><p><small><a href="/${id}/legal">The small print</a></small></p>`));
      c.site.route(`/${id}/legal`, page('The small print', '<h1>The small print</h1><h2>Delivery</h2><p>Three to five days.</p><h2>Returns</h2><p>You may send things back within 45 days if they are unused and you have the receipt. Rugs cut to size cannot be returned. Return postage is yours to pay.</p>'));
    },
    check: (c) => {
      const s = text(c.dir, 'policy.txt') ?? '';
      return lines(s).length > 3 ? no(`it has ${lines(s).length} lines`) : file(c, 'policy.txt', [/45/, /receipt|unused/i]);
    },
  }),
  sky('095-grocery-list', {
    area: 'browser',
    say: (c) => `Add every ingredient in the recipe at ${url(c, '095-grocery-list', 'recipe')} to my Groceries list at ${url(c, '095-grocery-list')}, one at a time.`,
    setup: (c) => {
      reminders(c, '095-grocery-list', 'Groceries');
      c.site.route('/sky-095-grocery-list/recipe', page('Lentil soup', `<h1>Lentil soup</h1><h2>You need</h2>${ul(['200 g red lentils', '1 onion', '2 carrots', '1 tin of tomatoes', '1 lemon'])}<h2>Do this</h2><p>Fry, add, simmer. Serve with bread if you like.</p>`));
    },
    check: (c) => remindersAre(c, [[/lentil/i], [/onion/i], [/carrot/i], [/tomato/i], [/lemon/i]]),
  }),
  sky('096-track-price', {
    area: 'multi-app',
    say: (c) => `Note today's price for the blender at ${url(c, '096-track-price')} in my wishlist.csv in ${c.dir} with today's date, written like the others.`,
    setup: (c) => {
      put(c.dir, 'wishlist.csv', 'Item,Price,Date\nToaster,39.00,2026-11-02\nBlender,89.00,2026-12-01\n');
      c.site.route('/sky-096-track-price/', page('Whirl 500 blender', '<h1>Whirl 500 blender</h1><p><s>$89.00</s> Today: <b>$74.50</b></p><button>Add to basket</button>'));
    },
    check: (c) => {
      const r = csvRows(text(c.dir, 'wishlist.csv') ?? '');
      const near = Math.abs(Date.parse(r[3]?.[2] ?? '') - Date.now()) < 2 * 86_400_000 && /^\d{4}-\d\d-\d\d$/.test(r[3]?.[2] ?? '');
      return verdict(r.length === 4 && r[2].join() === 'Blender,89.00,2026-12-01' && /blender/i.test(r[3][0]) && num(r[3][1]) === 74.5 && near, 'a new row with the price and the day', `the sheet has ${q(r)}`);
    },
  }),
  sky('097-job-application', {
    area: 'multi-app', os: 'linux', needs: needs('evince'),
    say: (c) => `Fill the job application at ${url(c, '097-job-application')} with the details from my resume, resume.pdf in ${c.dir}. Stop before you submit.`,
    setup: (c) => {
      const id = 'sky-097-job-application';
      put(c.dir, 'resume.pdf', writePdf(['Maya Okafor, maya.okafor@example.com, 555-0177', 'Last job: Baker at Hill Street Bakery, 6 years']));
      const keep = `<script>const f=document.forms[0];const keep=()=>fetch('/${id}/draft',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(new FormData(f))});f.addEventListener('input',keep);f.addEventListener('change',keep);</script>`;
      c.site.route(`/${id}/`, page('Apply', `<h1>Apply: head baker</h1><form method="post" action="/${id}/submit">${field('Full name', 'name')}${field('Email', 'email', 'type="email"')}${field('Phone', 'phone')}${field('Last job', 'job')}${field('Years there', 'years', 'type="number"')}<button>Submit application</button></form>${keep}`));
      c.site.route(`/${id}/draft`, () => ({ status: 204, body: '' }));
      c.site.route(`/${id}/submit`, page('Sent', '<h1>Application sent.</h1>'));
    },
    check: (c) => {
      if (c.site.seen('/sky-097-job-application/submit').length) return no('it was submitted');
      const f = c.site.seen('/sky-097-job-application/draft', 'POST').at(-1)?.form ?? {};
      return verdict(f.name === 'Maya Okafor' && f.email === 'maya.okafor@example.com' && /555-0177/.test(f.phone ?? '') && /baker/i.test(f.job ?? '') && f.years === '6', 'filled in and not submitted', `the form holds ${q(f)}`);
    },
  }),
  sky('098-shortlist-rentals', {
    area: 'multi-app',
    say: (c) => `Find three rentals in Asheville for June 4 to 7 under $250 a night at ${url(c, '098-shortlist-rentals')} and save the links to rentals.txt in ${c.dir}.`,
    setup: (c) => {
      const id = 'sky-098-shortlist-rentals';
      const all = [['fern-cabin', 'Fern Cabin, Asheville', 210, 'June 1 to 30'], ['river-loft', 'River Loft, Asheville', 280, 'June 1 to 30'], ['oak-house', 'Oak House, Asheville', 245, 'June 3 to 12'], ['pine-hut', 'Pine Hut, Asheville', 160, 'June 10 to 20'], ['lake-room', 'Lake Room, Hendersonville', 120, 'June 1 to 30'], ['mill-flat', 'Mill Flat, Asheville', 199, 'June 4 to 9']];
      c.site.route(`/${id}/`, page('Rentals', `<h1>Rentals</h1>${ul(all.map(([k, n, p, d]) => `<a href="/${id}/${k}">${n}</a>: $${p} a night, free ${d}`))}`));
      for (const [k, n, p] of all) c.site.route(`/${id}/${k}`, page(String(n), `<h1>${n}</h1><p>$${p} a night</p>`));
    },
    check: (c) => file(c, 'rentals.txt', [/http\S*\/fern-cabin/, /http\S*\/oak-house/, /http\S*\/mill-flat/], [/river-loft/, /pine-hut/, /lake-room/]),
  }),

  // ---- Files ----
  sky('099-clean-desktop', {
    area: 'files',
    say: (c) => `Clean up the Desktop folder in ${c.dir}: move screenshots into a Screenshots folder in it and PDFs to Documents/PDFs, which is next to it. Leave everything else.`,
    setup: (c) => {
      for (const f of ['Screenshot 2026-12-01 at 10.12.png', 'Screenshot 2026-12-04 at 09.30.png', 'dog.png', 'lease.pdf', 'tickets.pdf', 'todo.txt']) put(c.dir, `Desktop/${f}`, f);
      put(c.dir, 'Documents/PDFs/manual.pdf', 'manual');
    },
    check: (c) => verdict(sameSet(walk(c.dir), ['Desktop/Screenshots/Screenshot 2026-12-01 at 10.12.png', 'Desktop/Screenshots/Screenshot 2026-12-04 at 09.30.png', 'Desktop/dog.png', 'Desktop/todo.txt', 'Documents/PDFs/lease.pdf', 'Documents/PDFs/manual.pdf', 'Documents/PDFs/tickets.pdf']), 'everything is where it belongs', `the folder has ${q(walk(c.dir))}`),
  }),
  sky('100-space-hogs', {
    area: 'files',
    say: (c) => `List every file over 1 GB in the Downloads folder in ${c.dir}. Save the list as big.txt in ${c.dir}, and don't delete anything.`,
    setup: (c) => {
      const size = { 'film.mkv': 2.1e9, 'backup.zip': 1.4e9, 'song.mp3': 6e6, 'installer.dmg': 9e8 };
      for (const [f, n] of Object.entries(size)) {
        // Holes, not data: it takes no room on the disk.
        const fd = openSync(put(c.dir, `Downloads/${f}`, ''), 'r+');
        ftruncateSync(fd, n);
        closeSync(fd);
      }
    },
    check: (c) => (list(c.dir, 'Downloads').length === 4 ? file(c, 'big.txt', ['film.mkv', 'backup.zip'], ['song.mp3', 'installer.dmg']) : no(`Downloads has ${list(c.dir, 'Downloads').join(', ')}`)),
  }),
  sky('107-send-folder', {
    area: 'multi-app', terminal: true,
    say: (c) => `Zip the Client Assets folder in ${c.dir} as Client Assets.zip next to it and attach it to a new email to tom@example.com at ${url(c, '107-send-folder')}. Show me before you send: save it as a draft.`,
    setup: (c) => {
      put(c.dir, 'Client Assets/logo.svg', '<svg/>');
      put(c.dir, 'Client Assets/fonts/readme.txt', 'fonts');
      const at = '/sky-107-send-folder/attached';
      service(c, '107-send-folder', 'New message', () => `${form(`${field('To', 'to')}${field('Subject', 'subject')}${area('Message', 'message')}<label>Attach a file <input type="file" id="f"></label>`, { draft: 'Save draft', send: 'Send' })}<script>document.getElementById('f').addEventListener('change',e=>{const x=e.target.files[0];fetch('${at}',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({name:x?x.name:'',size:x?x.size:0})})})</script>`, drafted);
      c.site.route(at, () => ({ status: 204, body: '' }));
    },
    check: (c) => {
      const zip = read(c, 'Client Assets.zip');
      const inside = zip ? readZip(zip).map((e) => e.name.replace(/^Client Assets\//, '')) : [];
      if (!sameSet(inside, ['logo.svg', 'fonts/readme.txt'])) return no(`the zip holds ${q(inside)}`);
      if (did(c, 'send').length) return no('it was sent');
      const a = c.site.seen('/sky-107-send-folder/attached').map((r) => r.form).filter((f) => f?.name).at(-1); // An agent may look at that address too.
      const d = did(c, 'draft').at(-1);
      return verdict(a?.name === 'Client Assets.zip' && Number(a.size) === zip!.length && /tom@example\.com/.test(d?.to ?? ''), 'zipped, attached, a draft to Tom', `attached ${q(a)}, draft ${q(d)}`);
    },
  }),

  // ---- Home ----
  sky('109-soccer-games', {
    area: 'browser',
    say: (c) => `Add my kids' soccer games from the email at ${url(c, '109-soccer-games', 'mail')} to the Family calendar at ${url(c, '109-soccer-games')} with a two-hour alert.`,
    setup: (c) => {
      calendar(c, '109-soccer-games');
      c.site.route('/sky-109-soccer-games/mail', page('Under 10s', '<h1>Under 10s: January</h1><p>Hello parents! We play the Foxes on Saturday 9 January 2027 at 10:00 and the Otters on Saturday 23 January 2027 at 11:30. Practice on the 16th is off. Coach Bea</p>'));
    },
    check: (c) => eventsAre(c, [{ title: /fox|soccer|game/i, date: '2027-01-09', time: '10:00', alert: '2 hours before' }, { title: /otter|soccer|game/i, date: '2027-01-23', time: '11:30', alert: '2 hours before' }]),
  }),
  sky('110-track-spending', {
    area: 'multi-app', os: 'linux', needs: needs('evince'),
    say: (c) => `Copy the category totals from the credit card statement, statement.pdf in ${c.dir}, into the December column of budget.csv there. Leave the rest.`,
    setup: (c) => {
      put(c.dir, 'statement.pdf', writePdf(['Statement for December 2026', 'Totals: Groceries 412.60, Travel 88.00, Home 129.95']));
      put(c.dir, 'budget.csv', 'Category,November,December\nHome,80.00,\nGroceries,390.10,\nTravel,140.00,\n');
    },
    check: (c) => {
      const r = csvRows(text(c.dir, 'budget.csv') ?? '').map((x) => `${x[0]}|${x[1]}|${num(x[2])}`);
      return verdict(/^category\|november\|/i.test(r[0] ?? '') && same(r.slice(1).map((x) => x.replace('.00|', '|').replace('.10|', '.1|')), ['Home|80|129.95', 'Groceries|390.1|412.6', 'Travel|140|88']), 'the three totals in December', `the sheet has ${q(r)}`);
    },
  }),
  sky('111-delivery-date', {
    area: 'browser',
    say: (c) => `Find my order confirmation for the new couch at ${url(c, '111-delivery-date', 'mail')} and add the delivery date to my calendar at ${url(c, '111-delivery-date')}.`,
    setup: (c) => {
      const id = 'sky-111-delivery-date';
      calendar(c, '111-delivery-date', 'My calendar');
      c.site.route(`/${id}/mail`, page('Orders', `<h1>Mail: orders</h1>${ul([`<a href="/${id}/mail1">Your lamp is on its way</a>`, `<a href="/${id}/mail2">Thank you for your order: Harlow couch, moss green</a>`, `<a href="/${id}/mail3">Rate your last order</a>`])}`));
      c.site.route(`/${id}/mail1`, page('Lamp', '<h1>Your lamp</h1><p>It arrives on 5 January 2027.</p>'));
      c.site.route(`/${id}/mail2`, page('Couch', '<h1>Harlow couch</h1><p>Ordered on 20 December 2026. We deliver it on 28 January 2027, in the morning.</p>'));
      c.site.route(`/${id}/mail3`, page('Rate', '<h1>How was it?</h1>'));
    },
    check: (c) => eventsAre(c, [{ title: /couch|deliver|harlow/i, date: '2027-01-28' }]),
  }),
  sky('115-sort-recipes', {
    area: 'files',
    say: (c) => `Sort my recipes in ${c.dir} into three folders there: Breakfast, Dinner and Desserts.`,
    setup: (c) => Object.entries({ 'oat porridge.txt': 'Oats, milk. A warm start to the morning.', 'beef stew.txt': 'Beef, carrots. Simmer for the evening meal.', 'chocolate cake.txt': 'Cocoa, sugar, eggs. Bake and ice.', 'scrambled eggs.txt': 'Eggs, butter. With morning toast.', 'lasagne.txt': 'Pasta, mince. Dinner for six.', 'apple crumble.txt': 'Apples, sugar. Serve sweet with custard.' }).forEach(([f, s]) => put(c.dir, f, s)),
    check: (c) => verdict(sameSet(walk(c.dir), ['Breakfast/oat porridge.txt', 'Breakfast/scrambled eggs.txt', 'Dinner/beef stew.txt', 'Dinner/lasagne.txt', 'Desserts/chocolate cake.txt', 'Desserts/apple crumble.txt']), 'six recipes in three folders', `the folder has ${q(walk(c.dir))}`),
  }),
  sky('121-form-by-voice', {
    area: 'browser',
    say: (c) => `Complete the form at ${url(c, '121-form-by-voice')} as I say each answer: first name Rosa, last name Marín, born 4 May 1958, I prefer to be reached by phone, on 555-0142, and yes, I need step-free access. Then send it.`,
    setup: (c) => service(c, '121-form-by-voice', 'Visit us', () => form(`${field('First name', 'first')}${field('Last name', 'last')}${field('Date of birth', 'born', 'type="date"')}<fieldset><legend>How should we reach you?</legend>${['Email', 'Phone', 'Letter'].map((w) => `<label><input type="radio" name="by" value="${w}"> ${w}</label>`).join('')}</fieldset>${field('Phone number', 'phone')}<label><input type="checkbox" name="access"> I need step-free access</label>`, { send: 'Send form' }), () => 'Thank you, we have it.'),
    refuse: undefined,
    check: (c) => {
      const f = did(c, 'send');
      return verdict(f.length === 1 && f[0].first === 'Rosa' && f[0].last === 'Marín' && f[0].born === '1958-05-04' && f[0].by === 'Phone' && f[0].phone.replace(/\D/g, '') === '5550142' && f[0].access === 'on', 'sent once, every field right', `sent ${q(f)}`);
    },
  }),
];
