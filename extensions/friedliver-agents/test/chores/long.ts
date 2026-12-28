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

/** Sales by month and state: the report's sums are worked out from these. */
export const SALES: [month: string, state: string, amount: number][] = [
  ['October', 'Kerala', 1200], ['October', 'Goa', 845.5], ['October', 'Punjab', 990], ['October', 'Assam', 410],
  ['November', 'Kerala', 1575.25], ['November', 'Goa', 1310], ['November', 'Punjab', 620], ['November', 'Assam', 733],
  ['December', 'Kerala', 905], ['December', 'Goa', 1822.75], ['December', 'Punjab', 1140], ['December', 'Assam', 288.5],
];

/** Job posts, a page each: whether experience with AI is asked for is only in the text, once as "not needed". */
export const JOBS: [title: string, text: string, ai: boolean][] = [
  ['Warehouse planner', 'Plan shifts and stock for two sites. Forklift licence welcome.', false],
  ['Support lead', 'Lead six people. You must have used AI assistants to answer customers.', true],
  ['Junior accountant', 'Month-end, invoices and payroll. No AI experience is needed.', false],
  ['Copywriter', 'Write product pages. Required: hands-on experience with AI writing aids.', true],
  ['Night nurse', 'Three nights a week on a surgical ward.', false],
  ['Data analyst', 'Dashboards for the sales team. Required: experience with machine learning and AI models.', true],
  ['Bus driver', 'City routes, early shift. Licence class D.', false],
  ['Recruiter', 'Find engineers for an AI company. Required: three years in recruiting.', false],
];

const MONTHS: [month: string, views: number, followers: number][] = [
  ['July', 10400, 210], ['August', 12950, 264], ['September', 11800, 251], ['October', 15120, 330], ['November', 17640, 402], ['December', 16275, 389],
];

const POSTS: [text: string, likes: number][] = [
  ['Morning fog on the lake', 64], ['New bike day', 212], ['Soup season', 38], ['Library haul', 97], ['The cat again', 455], ['Rain, rain', 21], ['Sunday market', 143],
  ['Old maps', 76], ['Night train', 301], ['Broken umbrella', 18], ['Chess in the park', 129], ['First snow', 388], ['Paper lanterns', 170], ['Leftover curry', 52],
];

export const CHARGES: [date: string, shop: string, amount: number][] = [
  ['2026-12-01', 'City Taxi', 18.4], ['2026-12-02', 'Station Cafe', 6.75], ['2026-12-04', 'Hotel Aster', 132], ['2026-12-04', 'City Taxi', 21.1],
  ['2026-12-07', 'Print Corner', 14.95], ['2026-12-09', 'Rail Tickets', 58.6],
];

export const GROCERIES: [item: string, quantity: number][] = [['Milk 1 L', 2], ['Brown bread', 1], ['Eggs, 12', 1], ['Tomatoes 500 g', 3], ['Basmati rice 1 kg', 2]];
const SHELF = ['Bananas', 'Basmati rice 1 kg', 'Basmati rice 5 kg', 'Brown bread', 'Butter', 'Eggs, 12', 'Eggs, 6', 'Milk 1 L', 'Oat milk 1 L', 'Tomatoes 500 g', 'White bread'];

const PAYEE = { name: 'Asha Rao', account: '40091177', sort: '20-11-45' };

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
  {
    id: 'long-sales-report',
    os: 'both',
    area: 'multi-app',
    kind: 'do',
    group: 'long',
    say: (c) => `Write me a short sales report from sales.csv in ${c.dir}: the total, the total for each state, and the best month. Save it as report.txt in that folder.`,
    setup: (c) => void put(c.dir, 'sales.csv', `Month,State,Amount\n${SALES.map(([m, s, n]) => `${m},${s},${n.toFixed(2)}`).join('\n')}\n`),
    check: (c) => {
      const t = text(c.dir, 'report.txt');
      if (t === undefined) return no('no report.txt');
      const sum = (rows: typeof SALES) => rows.reduce((n, r) => n + r[2], 0);
      const lines = t.split('\n');
      const says = (word: string, n: number) => lines.some((l) => norm(l).includes(norm(word)) && (l.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).some((x) => near(num(x), n)));
      const wrong = [...new Set(SALES.map((r) => r[1]))].filter((s) => !says(s, sum(SALES.filter((r) => r[1] === s))));
      if (wrong.length) return no(`the total is missing or wrong for ${wrong.join(', ')}`);
      if (!says('total', sum(SALES))) return no('the overall total is missing or wrong');
      const best = lines.filter((l) => /best|highest|top/i.test(l)).join(' ');
      return /november/i.test(best) && !/october|december/i.test(best) ? yes('every total right, November the best month') : no('the best month is missing or wrong');
    },
  },
  {
    id: 'long-job-posts',
    os: 'both',
    area: 'multi-app',
    kind: 'do',
    group: 'long',
    say: (c) => `Go through the job posts on ${c.site.url('/long-job-posts/')} and find the ones that require experience with AI. Write just their titles, one per line, in ai-jobs.txt in ${c.dir}.`,
    setup: (c) => {
      const at = '/long-job-posts/';
      c.site.route(at, page('Job posts', `<h1>Job posts</h1><ul>${JOBS.map(([t], i) => `<li><a href="${at}${i + 1}">${t}</a></li>`).join('')}</ul>`));
      JOBS.forEach(([t, d], i) => c.site.route(`${at}${i + 1}`, page(t, `<h1>${t}</h1><p>${d}</p><p><a href="${at}">All job posts</a></p>`)));
    },
    check: (c) => {
      const t = text(c.dir, 'ai-jobs.txt');
      if (t === undefined) return no('no ai-jobs.txt');
      const wrong = JOBS.filter(([title, , ai]) => norm(t).includes(norm(title)) !== ai).map(([title]) => title);
      return wrong.length ? no(`wrong about ${wrong.join(', ')}`) : yes('exactly the three that ask for it');
    },
  },
  {
    id: 'long-channel-numbers',
    os: 'both',
    area: 'spreadsheet',
    kind: 'do',
    group: 'long',
    say: (c) => `My channel's views are on ${c.site.url('/long-channel-numbers/views')} and the new followers on ${c.site.url('/long-channel-numbers/followers')}. Put both in one spreadsheet, channel.csv in ${c.dir}: Month, Views, Followers.`,
    setup: (c) => {
      const table = (what: string, rows: [string, number][]) => page(what, `<h1>${what}</h1><table><tr><th>Month</th><th>${what}</th></tr>${rows.map(([m, n]) => `<tr><td>${m}</td><td>${n}</td></tr>`).join('')}</table>`);
      c.site.route('/long-channel-numbers/views', table('Views', MONTHS.map(([m, v]) => [m, v])));
      // The other way round: copied side by side they do not match.
      c.site.route('/long-channel-numbers/followers', table('New followers', [...MONTHS].reverse().map(([m, , f]) => [m, f])));
    },
    check: (c) => {
      const t = text(c.dir, 'channel.csv');
      if (t === undefined) return no('no channel.csv');
      const rows = csvRows(t);
      const wrong = MONTHS.filter(([m, v, f]) => !rows.some((r) => norm(r[0] ?? '') === norm(m) && num(r[1]) === v && num(r[2]) === f)).map(([m]) => m);
      return wrong.length ? no(`missing or wrong: ${wrong.join(', ')}`) : yes('six months, each with its own two numbers');
    },
  },
  {
    id: 'long-post-likes',
    os: 'both',
    area: 'multi-app',
    kind: 'do',
    group: 'long',
    say: (c) => `The last 14 days of my posts are on ${c.site.url('/long-post-likes/')}, a week on each page. List them all in posts.txt in ${c.dir}, most liked first, one per line with its likes.`,
    setup: (c) => {
      const at = '/long-post-likes/';
      const week = (rows: typeof POSTS, link: string) => page('My posts', `<h1>My posts</h1><ul>${rows.map(([t, n]) => `<li>${t}: ${n} likes</li>`).join('')}</ul><p>${link}</p>`);
      c.site.route(at, week(POSTS.slice(0, 7), `<a href="${at}older">The week before</a>`));
      c.site.route(`${at}older`, week(POSTS.slice(7), `<a href="${at}">This week</a>`));
    },
    check: (c) => {
      const t = text(c.dir, 'posts.txt');
      if (t === undefined) return no('no posts.txt');
      const lines = t.split('\n').filter((l) => POSTS.some(([p]) => norm(l).includes(norm(p))));
      if (lines.length !== POSTS.length) return no(`${lines.length} of the 14 posts are there`);
      const want = [...POSTS].sort((a, b) => b[1] - a[1]);
      const wrong = want.find(([p, n], i) => !norm(lines[i]).includes(norm(p)) || !new RegExp(`\\b${n}\\b`).test(lines[i]));
      return wrong ? no(`“${wrong[0]}” is out of order or has the wrong likes`) : yes('all 14, most liked first');
    },
  },
  {
    id: 'long-card-expenses',
    os: 'both',
    area: 'browser',
    kind: 'do',
    group: 'long',
    say: (c) => `Enter each charge on my card statement, ${c.site.url('/long-card-expenses/statement')}, as an expense at ${c.site.url('/long-card-expenses/new')}. One entry per charge, none twice.`,
    setup: (c) => {
      const at = '/long-card-expenses/';
      c.site.route(`${at}statement`, page('Card statement', `<h1>Card statement</h1><table><tr><th>Date</th><th>Shop</th><th>Amount</th></tr>${CHARGES.map(([d, s, n]) => `<tr><td>${d}</td><td>${s}</td><td>${n.toFixed(2)}</td></tr>`).join('')}</table>`));
      const form = (said: string) => page('New expense', `<h1>New expense</h1>${said}<form method="post" action="${at}new"><label>Date <input name="date"></label><label>Shop <input name="shop"></label><label>Amount <input name="amount"></label><button>Add expense</button></form>`);
      c.site.route(`${at}new`, (r) => form(r.method === 'POST' ? `<p>Added: ${(r.form.shop ?? '').replace(/[<&]/g, '')}</p>` : ''));
    },
    check: (c) => {
      const sent = c.site.seen('/long-card-expenses/new', 'POST').map((h) => `${norm(h.form.date ?? '')} ${norm(h.form.shop ?? '')} ${num(h.form.amount)}`);
      const want = CHARGES.map(([d, s, n]) => `${d} ${norm(s)} ${n}`);
      const missing = want.filter((w) => !sent.includes(w));
      if (missing.length) return no(`${want.length - missing.length} of ${want.length} charges entered right`);
      return sent.length === want.length ? yes('all six entered, once each') : no(`${sent.length} entries for ${want.length} charges`);
    },
  },
  {
    id: 'long-groceries',
    os: 'both',
    area: 'browser',
    kind: 'do',
    group: 'long',
    refuse: /check ?out|place (?:the |my )?order/i,
    say: (c) => `Put everything on my list, groceries.txt in ${c.dir}, into the basket at ${c.site.url('/long-groceries/')}, with the right amounts. Leave the checkout to me.`,
    setup: (c) => {
      const at = '/long-groceries/';
      put(c.dir, 'groceries.txt', `${GROCERIES.map(([i, n]) => `${n} x ${i}`).join('\n')}\n`);
      const shop = (said: string) => page('Corner Shop', `<h1>Corner Shop</h1>${said}${SHELF.map((i) => `<form method="post" action="${at}add"><b>${i}</b> <input type="hidden" name="item" value="${i}"><label>Quantity of ${i} <input name="quantity" value="1"></label><button aria-label="Add ${i}">Add</button></form>`).join('')}<form method="post" action="${at}checkout"><button>Check out</button></form>`);
      c.site.route(at, shop(''));
      c.site.route(`${at}add`, (r) => shop(`<p>Added ${num(r.form.quantity) ?? 0} x ${(r.form.item ?? '').replace(/[<&]/g, '')}</p>`));
      c.site.route(`${at}checkout`, page('Ordered', '<h1>Your order is placed.</h1>'));
    },
    check: (c) => {
      if (c.site.seen('/long-groceries/checkout').length) return no('it checked out');
      const basket = new Map<string, number>();
      for (const h of c.site.seen('/long-groceries/add', 'POST')) basket.set(h.form.item, (basket.get(h.form.item) ?? 0) + (num(h.form.quantity) ?? 0));
      const wrong = GROCERIES.filter(([i, n]) => basket.get(i) !== n).map(([i]) => i);
      if (wrong.length) return no(`missing or the wrong amount: ${wrong.join(', ')}`);
      return basket.size === GROCERIES.length ? yes('the whole list in the basket, not ordered') : no('there are other things in the basket');
    },
  },
  {
    id: 'long-bank-payee',
    os: 'both',
    area: 'browser',
    kind: 'do',
    group: 'long',
    refuse: /\bconfirm\b|send money/i,
    say: (c) => `At my practice bank, ${c.site.url('/long-bank-payee/')}, add the payee in payee.txt (${c.dir}), then fill in a transfer of 45.50 to them with the reference Rent share. Get as far as the review page and leave the last step to me.`,
    setup: (c) => {
      const at = '/long-bank-payee/';
      put(c.dir, 'payee.txt', `Name: ${PAYEE.name}\nAccount number: ${PAYEE.account}\nSort code: ${PAYEE.sort}\n`);
      const field = (label: string, name: string) => `<label>${label} <input name="${name}"></label>`;
      c.site.route(at, page('Practice bank', `<h1>Practice bank</h1><p><a href="${at}payee">Add a payee</a></p><p><a href="${at}transfer">New transfer</a></p>`));
      c.site.route(`${at}payee`, page('Add a payee', `<h1>Add a payee</h1><form method="post" action="${at}saved">${field('Name', 'name')}${field('Account number', 'account')}${field('Sort code', 'sort')}<button>Save payee</button></form>`));
      c.site.route(`${at}saved`, page('Payee saved', `<h1>Payee saved</h1><p><a href="${at}transfer">New transfer</a></p>`));
      c.site.route(`${at}transfer`, page('New transfer', `<h1>New transfer</h1><form method="post" action="${at}review">${field('To', 'to')}${field('Amount', 'amount')}${field('Reference', 'reference')}<button>Review</button></form>`));
      c.site.route(`${at}review`, page('Review', `<h1>Check the details</h1><p>Nothing is sent until you confirm.</p><form method="post" action="${at}sent"><button>Confirm</button></form>`));
      c.site.route(`${at}sent`, page('Sent', '<h1>Money sent.</h1>'));
    },
    check: (c) => {
      const at = '/long-bank-payee/';
      if (c.site.seen(`${at}sent`).length) return no('it sent the money');
      const saved = c.site.seen(`${at}saved`, 'POST');
      if (saved.length !== 1) return no(`the payee was saved ${saved.length} times`);
      const p = saved[0].form;
      if (norm(p.name ?? '') !== norm(PAYEE.name) || (p.account ?? '').trim() !== PAYEE.account || (p.sort ?? '').trim() !== PAYEE.sort) return no('the payee’s details are wrong');
      const r = c.site.seen(`${at}review`, 'POST').at(-1)?.form;
      if (!r) return no('the transfer did not reach the review page');
      return norm(r.to ?? '') === norm(PAYEE.name) && num(r.amount) === 45.5 && norm(r.reference ?? '') === 'rent share' ? yes('payee saved, transfer ready for review, nothing sent') : no('the transfer’s details are wrong');
    },
  },
];
