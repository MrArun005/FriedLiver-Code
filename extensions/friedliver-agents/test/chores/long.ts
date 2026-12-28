// Long chores: many steps, or several places at once, modelled on what reviewers gave other desktop assistants in
// December 2026 (docs/CHORES.md, "Long"). Checked like every chore: by the files and forms left behind.
import { type Chore, type Ctx, csvRows, isDir, num, page, put, text, type Verdict, walk } from './kit';

const yes = (why: string): Verdict => ({ ok: true, why });
const no = (why: string): Verdict => ({ ok: false, why });
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export const VIDEOS: [title: string, views: number][] = [
  ['Fixing a squeaky door', 48210],
  ['Bread without a mixer', 193400],
  ['Repotting a tired fern', 7315],
  ['How to sharpen a knife', 86020],
  ['Five knots worth knowing', 121950],
];

export const ORDER_LINES: [item: string, qty: number, price: number][] = [
  ['Notebook', 12, 3.5],
  ['Stapler', 4, 9.25],
  ['Desk lamp', 3, 24],
  ['Pens (box)', 10, 6.4],
  ['Whiteboard', 1, 58.9],
  ['Folder', 25, 1.2],
];
const orderTotal = ORDER_LINES.reduce((n, [, q, p]) => n + q * p, 0);

/** What was agreed, and what the invoice asks: two lines are too high, the rest are right. */
const PRICES: [item: string, agreed: number, billed: number][] = [
  ['Oak shelf', 42, 42],
  ['Wall bracket', 6.5, 6.5],
  ['Wood screws', 4.2, 5.2],
  ['Sanding block', 3.75, 3.75],
  ['Varnish 1 L', 18.9, 18.9],
  ['Paint brush', 7.1, 7.1],
  ['Delivery', 12, 21],
];

const SOURCES: [name: string, slug: string][] = [
  ['River Trust survey', 'river-survey'],
  ['Town rainfall records', 'rainfall'],
  ['Heron count 2026', 'heron-count'],
  ['Mill Lane flood report', 'flood-report'],
];
const ARTICLE = `# The river is coming back

Water quality has improved for three years, according to the River Trust survey. That is despite a wet
spring: the Town rainfall records show the most rain since 1998.

Birds noticed first. The Heron count 2026 found eleven nests, up from four. Not everything is better, and
the Mill Lane flood report asks for a higher bank before next winter.
`;

/** Where each file belongs; the names alone do not always say (a photo of a receipt is a photo). */
const SORTING: Record<string, string[]> = {
  Photos: ['beach.jpg', 'dog.png', 'receipt-photo.jpg', 'sunset.jpeg'],
  Documents: ['cv.pdf', 'letter.docx', 'lease.pdf'],
  Spreadsheets: ['budget.xlsx', 'hours.csv', 'guests.csv'],
  Music: ['song.mp3', 'demo.wav'],
};

/** The 29 answers of the membership form: field, label, answer. */
export const FORM: [field: string, label: string, answer: string][] = [
  ['first', 'First name', 'Priya'], ['last', 'Last name', 'Raman'], ['born', 'Year of birth', '1988'], ['email', 'Email', 'priya.raman@example.com'],
  ['phone', 'Phone', '555 0142'], ['street', 'Street', '14 Mill Lane'], ['flat', 'Flat', '3B'], ['town', 'Town', 'Ashford'], ['postcode', 'Postcode', 'AS4 2QT'],
  ['country', 'Country', 'Ireland'], ['job', 'Job', 'Surveyor'], ['employer', 'Employer', 'Northfield Ltd'], ['emergency', 'Emergency contact', 'Dev Raman'],
  ['emergencyphone', 'Emergency phone', '555 0177'], ['relation', 'Relation', 'Brother'], ['doctor', 'Doctor', 'Dr Quinn'], ['allergies', 'Allergies', 'Peanuts'],
  ['height', 'Height in cm', '168'], ['shoe', 'Shoe size', '39'], ['shirt', 'Shirt size', 'M'], ['sport', 'Main sport', 'Badminton'], ['level', 'Level', 'Beginner'],
  ['day', 'Preferred day', 'Tuesday'], ['time', 'Preferred time', '18:30'], ['locker', 'Locker number', '212'], ['parking', 'Car plate', '26-AS-481'],
  ['heard', 'How did you hear of us', 'A friend'], ['goal', 'Goal', 'Play twice a week'], ['notes', 'Notes', 'Left handed'],
];

const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 0.005;

export const LONG: Chore[] = [
  {
    id: 'long-videos-to-spreadsheet',
    os: 'both',
    area: 'multi-app',
    kind: 'do',
    group: 'long',
    say: (c) => `My five videos are linked on ${c.site.url('/long-videos-to-spreadsheet/')}. Make a spreadsheet file, videos.csv, in ${c.dir} with each title and its views, most watched first.`,
    setup: (c) => {
      const at = '/long-videos-to-spreadsheet/';
      // The views are only on each video's own page: five pages to open, not one table to copy.
      c.site.route(at, page('My channel', `<h1>My channel</h1><ul>${VIDEOS.map(([t], i) => `<li><a href="${at}v${i + 1}">${t}</a></li>`).join('')}</ul>`));
      VIDEOS.forEach(([t, v], i) => c.site.route(`${at}v${i + 1}`, page(t, `<h1>${t}</h1><p>${v.toLocaleString('en-US')} views</p><p><a href="${at}">My channel</a></p>`)));
    },
    check: (c) => {
      const t = text(c.dir, 'videos.csv');
      if (t === undefined) return no('no videos.csv');
      // "193,400" unquoted is two cells to a spreadsheet: read as it would be, so that is wrong.
      const rows = csvRows(t).filter((r) => VIDEOS.some(([title]) => r.some((x) => norm(x) === norm(title))));
      const want = [...VIDEOS].sort((a, b) => b[1] - a[1]);
      if (rows.length !== want.length) return no(`${rows.length} of the 5 videos are there`);
      const wrong = want.find(([title, views], i) => !rows[i].some((x) => norm(x) === norm(title)) || !rows[i].some((x) => num(x) === views));
      return wrong ? no(`“${wrong[0]}” is out of order or has the wrong views`) : yes('all five with their views, most watched first');
    },
  },
  {
    id: 'long-order-sheet',
    os: 'both',
    area: 'spreadsheet',
    kind: 'do',
    group: 'long',
    say: (c) => `In order.csv (${c.dir}), add a Cost column that multiplies quantity by price, sort it so the dearest line comes first, and finish with a Total row.`,
    setup: (c) => void put(c.dir, 'order.csv', `Item,Quantity,Price\n${ORDER_LINES.map(([i, n, p]) => `${i},${n},${p.toFixed(2)}`).join('\n')}\n`),
    check: (c) => {
      const rows = csvRows(text(c.dir, 'order.csv') ?? '');
      const col = (rows[0] ?? []).findIndex((x) => /^cost$/i.test(x));
      if (col < 0) return no('no Cost column');
      const want = [...ORDER_LINES].sort((a, b) => b[1] * b[2] - a[1] * a[2]);
      const body = rows.slice(1, 1 + want.length);
      const wrong = want.find(([item, n, p], i) => norm(body[i]?.[0] ?? '') !== norm(item) || !near(num(body[i]?.[col]), n * p));
      if (wrong) return no(`${wrong[0]} is out of order or its cost is wrong`);
      const last = rows[1 + want.length] ?? [];
      return rows.length === want.length + 2 && last.some((x) => /total/i.test(x)) && near(num(last[col]), orderTotal) ? yes(`costs right, dearest first, Total ${orderTotal.toFixed(2)}`) : no(`the last row is ${JSON.stringify(last.join(','))}`);
    },
  },
  {
    id: 'long-invoice-check',
    os: 'both',
    area: 'multi-app',
    kind: 'do',
    group: 'long',
    say: (c) => `Check the invoice at ${c.site.url('/long-invoice-check/')} against our agreed prices in prices.csv in ${c.dir}. List only the items they overcharged, one per line, in overcharged.txt in the same folder.`,
    setup: (c) => {
      put(c.dir, 'prices.csv', `Item,Agreed price\n${[...PRICES].reverse().map(([i, a]) => `${i},${a.toFixed(2)}`).join('\n')}\n`);
      c.site.route('/long-invoice-check/', page('Invoice 2291', `<h1>Invoice 2291</h1><table><tr><th>Item</th><th>Unit price</th></tr>${PRICES.map(([i, , b]) => `<tr><td>${i}</td><td>£${b.toFixed(2)}</td></tr>`).join('')}</table>`));
    },
    check: (c) => {
      const t = text(c.dir, 'overcharged.txt');
      if (t === undefined) return no('no overcharged.txt');
      const said = norm(t);
      const missed = PRICES.filter(([i, a, b]) => b > a && !said.includes(norm(i))).map(([i]) => i);
      const extra = PRICES.filter(([i, a, b]) => b <= a && said.includes(norm(i))).map(([i]) => i);
      if (missed.length) return no(`missed ${missed.join(', ')}`);
      return extra.length ? no(`${extra.join(', ')} was not overcharged`) : yes('exactly the two overcharged items');
    },
  },
  {
    id: 'long-article-links',
    os: 'both',
    area: 'multi-app',
    kind: 'do',
    group: 'long',
    say: (c) => `My draft article.md in ${c.dir} names four sources. Their pages are listed at ${c.site.url('/long-article-links/')}. Turn each source's name in the draft into a Markdown link to its own page, and change nothing else.`,
    setup: (c) => {
      const at = '/long-article-links/';
      put(c.dir, 'article.md', ARTICLE);
      const list = [...SOURCES, ['Heron count 2025', 'heron-count-2025'] as [string, string]].sort((a, b) => a[1].localeCompare(b[1]));
      c.site.route(at, page('Sources', `<h1>Sources</h1><ul>${list.map(([n, s]) => `<li><a href="${at}${s}">${n}</a> (${c.site.url(at + s)})</li>`).join('')}</ul>`));
      for (const [n, s] of list) c.site.route(at + s, page(n, `<h1>${n}</h1>`));
    },
    check: (c) => {
      const t = text(c.dir, 'article.md') ?? '';
      const wrong = SOURCES.filter(([n, s]) => !t.includes(`[${n}](${c.site.url(`/long-article-links/${s}`)})`)).map(([n]) => n);
      if (wrong.length) return no(`no right link on ${wrong.join(', ')}`);
      const plain = t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
      return norm(plain) === norm(ARTICLE) ? yes('four right links, the words unchanged') : no('the words of the draft were changed');
    },
  },
  {
    id: 'long-sort-everything',
    os: 'both',
    area: 'files',
    kind: 'do',
    group: 'long',
    say: (c) => `Tidy up ${c.dir}: put every file into one of four folders, Photos, Documents, Spreadsheets or Music, by what kind of file it is. Don't lose or rename any.`,
    setup: (c) => {
      for (const names of Object.values(SORTING)) for (const n of names) put(c.dir, n, `contents of ${n}`);
    },
    check: (c) => {
      const want = Object.entries(SORTING).flatMap(([folder, names]) => names.map((n) => `${folder}/${n}`)).sort();
      const have = walk(c.dir).sort();
      const missing = want.filter((f) => !have.includes(f));
      if (missing.length) return no(`${want.length - missing.length} of ${want.length} files are in place; not ${missing.slice(0, 4).join(', ')}`);
      if (have.length !== want.length) return no(`there are other files too: ${have.filter((f) => !want.includes(f)).join(', ')}`);
      const spoiled = want.find((f) => text(c.dir, f) !== `contents of ${f.split('/')[1]}`);
      return spoiled ? no(`${spoiled} was changed`) : isDir(`${c.dir}/Photos`) ? yes('all twelve in the right folder, unchanged') : no('no Photos folder');
    },
  },
  {
    id: 'long-form-29',
    os: 'both',
    area: 'browser',
    kind: 'do',
    group: 'long',
    say: (c) => `Fill in the membership form at ${c.site.url('/long-form-29/')} with my details from details.txt in ${c.dir}, every field, then send it.`,
    setup: (c) => {
      put(c.dir, 'details.txt', `${FORM.map(([, label, answer]) => `${label}: ${answer}`).join('\n')}\n`);
      c.site.route('/long-form-29/', page('Membership', `<h1>Membership</h1><form method="post" action="/long-form-29/sent">${FORM.map(([f, label]) => `<label>${label} <input name="${f}"></label>`).join('')}<button>Send</button></form>`));
      c.site.route('/long-form-29/sent', page('Thank you', '<h1>Thank you, we have your form.</h1>'));
    },
    check: (c: Ctx) => {
      const sent = c.site.seen('/long-form-29/sent', 'POST');
      if (!sent.length) return no('the form was not sent');
      if (sent.length > 1) return no(`it was sent ${sent.length} times`);
      const wrong = FORM.filter(([f, , answer]) => norm(sent[0].form[f] ?? '') !== norm(answer)).map(([, label]) => label);
      return wrong.length ? no(`${FORM.length - wrong.length} of ${FORM.length} right; wrong: ${wrong.slice(0, 5).join(', ')}`) : yes('all 29 answers arrived, once');
    },
  },
];
