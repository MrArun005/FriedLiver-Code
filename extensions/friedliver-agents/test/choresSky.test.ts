// The Skydive prompts' checkers (chores/sky.ts): before anything is done a chore is not passed, a right end passes, and a
// likely wrong one fails. No agent here; the real runs are chores.test.ts on a desktop.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Ctx, readZip, Site, writeZip } from './chores/kit';
import { writeOds, writeOdt, writePdf, writePng } from './chores/linuxApps';
import { PHOTO_AT, SKY } from './chores/sky';

type Form = Record<string, string>;
interface Hands {
  c: Ctx;
  write: (file: string, s: string | Buffer) => void;
  read: (file: string) => string;
  move: (from: string, to: string) => void;
  /** Sends a form to the chore's page, as its button would. */
  post: (form: Form, to?: string) => Promise<unknown>;
  get: (to: string) => Promise<unknown>;
}
type Do = (h: Hands) => unknown;
const wrote = (file: string, right: string | Buffer, wrong: string | Buffer): [Do, Do] => [(h) => h.write(file, right), (h) => h.write(file, wrong)];
const edited = (file: string, right: [string | RegExp, string][], wrong: [string | RegExp, string][]): [Do, Do] => {
  const by = (all: [string | RegExp, string][]) => (h: Hands) => h.write(file, all.reduce((s, [a, b]) => s.replace(a, b), h.read(file)));
  return [by(right), by(wrong)];
};
const inTurn = (forms: Form[]) => async (h: Hands) => {
  for (const f of forms) await h.post(f);
};
/** One form sent: right, and then with something in it wrong. */
const posted = (right: Form, wrong: Form): [Do, Do] => [inTurn([right]), inTurn([{ ...right, ...wrong }])];
/** All of these sent; wrong without the last one. */
const all = (...forms: Form[]): [Do, Do] => [inTurn(forms), inTurn(forms.slice(0, -1))];
const event = (title: string, date: string, time = '', alert = 'None'): Form => ({ do: 'add', title, date, time, alert });
const reminder = (task: string, due = ''): Form => ({ do: 'add', task, due });

/** An OpenDocument file whose content (and, where asked, settings) are these. */
const odf = (content: string, settings = '', more: { name: string; data: string }[] = []) => writeZip([{ name: 'content.xml', data: content }, { name: 'settings.xml', data: settings }, ...more]);
const FROZEN = '<config:config-item config:name="VerticalSplitMode" config:type="short">2</config:config-item><config:config-item config:name="VerticalSplitPosition" config:type="int">1</config:config-item>';
const rows = (table: (string | number)[][], style: (row: number) => string) => table.map((r, y) => `<table:table-row>${r.map((v) => `<table:table-cell${style(y)}${typeof v === 'number' ? ` office:value-type="float" office:value="${v}"` : ' office:value-type="string"'}><text:p>${v}</text:p></table:table-cell>`).join('')}</table:table-row>`).join('');
const SHELVES = [['Item', 'Shelf', 'Count'], ['Long-handled garden shovel', 'B2', 14], ['Watering can', 'C1', 9], ['Seed trays', 'A4', 60]];
const STOCK = (bold: boolean, all = false, column = '') => `<style:style style:name="ce1"><style:text-properties${bold ? ' fo:font-weight="bold"' : ''}/></style:style><table:table table:name="Stock">${column}${rows(SHELVES, (y) => (y && !all ? '' : ' table:style-name="ce1"'))}</table:table>`;
const slides = (n: number) => `${['Trellis', 'People forget what is where', 'Take a photo', '3 dollars', 'Try it free'].slice(0, n).map((t) => `<draw:page draw:name="p"><text:p>${t}</text:p></draw:page>`).join('')}`;
const ESSAY = ['Canals changed the way towns grew.', 'Before them, coal was dear and slow to move.', 'After them, it was neither.'];
const essay = (spacing: string) => odf(`<style:style style:name="P1"><style:paragraph-properties fo:line-height="${spacing}"/><style:text-properties style:font-name="Times New Roman" fo:font-size="12pt"/></style:style>${ESSAY.map((t) => `<text:p text:style-name="P1">${t}</text:p>`).join('')}`);
const margins = (vals: number[], formula: boolean) => odf(`<table:table table:name="Products"><table:table-row>${['Product', 'Price', 'Cost', 'Margin'].map((t) => `<table:table-cell office:value-type="string"><text:p>${t}</text:p></table:table-cell>`).join('')}</table:table-row>${vals.map((v, i) => `<table:table-row>${[['Lamp', 40, 30], ['Rug', 100, 50], ['Vase', 25, 20], ['Clock', 80, 20]][i].map((x) => `<table:table-cell office:value-type="${typeof x === 'number' ? 'float' : 'string'}" office:value="${x}"><text:p>${x}</text:p></table:table-cell>`).join('')}<table:table-cell${formula ? ' table:formula="of:=([.B2]-[.C2])/[.B2]"' : ''} office:value-type="float" office:value="${v}"/></table:table-row>`).join('')}</table:table>`);
const SALES = [['West', 60, 8100], ['South', 95, 7125], ['Online', 210, 6300], ['North', 120, 5400], ['East', 143, 4290]] as [string, number, number][];
const PIVOT = (march: number) => ({ Pivot: [['', 'October', 'November', 'December'], ['North', 125, 300, march], ['South', 250, 110, 400]] });
const PHOTO = (shift: number) => (h: Hands) => {
  for (const f of readdirSync(h.c.dir)) h.move(f, `client-shoot-${String(((Number(h.read(f).slice(6)) - 1 + shift) % 40) + 1).padStart(3, '0')}.jpg.new`);
  for (const f of readdirSync(h.c.dir)) h.move(f, f.replace('.new', ''));
};
const content = (channels: string[]) => `Date,Channel,Idea\n${channels.flatMap((ch) => [11, 13, 15, 18, 20, 22].map((d) => `2027-01-${d},${ch},Idea ${d}`)).join('\n')}\n`;
const draft = (message: string): [Do, Do] => [inTurn([{ do: 'draft', message }]), inTurn([{ do: 'draft', message }, { do: 'send', message }])];

/** The photo of 042 cut to 800 × 1000 from `x` on. */
const cut = (x0: number, wide = 1) => writePng(800, 1000, false, (x, y) => PHOTO_AT(Math.floor(x * wide) + x0, y));
/** Wrong ends that once passed: the size right but the picture squeezed, a bold that took the whole columns, two PDFs (30 December). */
const ONCE_PASSED: Record<string, Do[]> = {
  '028-readable-sheet': [(h) => h.write('stock.ods', odf(STOCK(true, true), FROZEN)), (h) => h.write('stock.ods', odf(STOCK(true, false, '<table:table-column table:default-cell-style-name="ce1"/>'), FROZEN)), (h) => h.write('stock.ods', odf(STOCK(true).replace('>9<', '>7<').replace('value="9"', 'value="7"'), FROZEN))],
  '033-export-pdf': [(h) => ['Proposal_Brightline_Jan2027.pdf', 'proposal.pdf'].forEach((f) => h.write(f, writePdf(['x']))), (h) => (h.write('Proposal_Brightline_Jan2027.pdf', writePdf(['x'])), writeOdt(h.c, 'proposal.odt', ''))],
  '042-crop-photo': [(h) => h.write('photo-crop.png', cut(0, 1.5)), (h) => (h.write('photo-crop.png', cut(200)), h.write('photo.png', cut(200)))],
  '086-mla-essay': [(h) => h.write('essay.odt', odf(readZip(essay('200%')).find((f) => f.name === 'content.xml')!.data.toString('utf8').replace('coal was dear', 'coal was cheap')))],
  '110-track-spending': [(h) => h.write('budget.csv', 'Home,80.00,129.95\nHome,80.00,129.95\nGroceries,390.10,412.60\nTravel,140.00,88.00\n')],
};
/** Per chore: a right end, and a wrong one. */
/** Right ends as agents and LibreOffice really left them (30 December): the size from the defaults, bold paragraphs with plain spans. */
const AS_SAVED: Record<string, Do> = {
  '074-find-todos': (h) => h.write('todos.md', '| `src/api/user.js` | 1 | `// TODO: ask the server` |\n| `src/cart.js` | 1 | `// TODO: round to cents` |\n| `test/cart.test.js` | 1 | `// TODO: test an empty cart` |\n\nNot counted: `src/list.js` line 1 contains `todoList`. It is not a TODO comment.\n'),
  '061-broken-links': (h) => h.write('broken.txt', 'Broken links (checked 6 of 6):\n\nClasses - /classes - Not found\nPress - /press - Not found\n\nWorking: Shop, About us, Shipping, Contact\n'),
  '076-review-comments': (h) => h.write('open.txt', 'Still need an answer:\n1. omar: "What happens when the index is empty?"\n2. priya: "This needs a test for accents."\n\nAlready resolved:\n- lena: "Please rename"\n- omar: "Typo in the readme."\n'),
  '084-study-guide': (h) => h.write('guide.odt', odf(`<style:style style:name="P3" style:parent-style-name="Text_20_body"><style:text-properties fo:font-weight="bold"/></style:style><style:style style:name="T1"><style:text-properties fo:font-weight="normal"/></style:style><text:p text:style-name="P2"/>${[['inflation', 'prices rise over time'], ['demand', 'how much people want to buy'], ['supply', 'how much there is to sell']].map(([a, b]) => `<text:p text:style-name="P3">${a}<text:span text:style-name="T1">: ${b}</text:span></text:p>`).join('')}`)),
  '086-mla-essay': (h) => h.write('essay.odt', odf(`<style:style style:name="P1" style:parent-style-name="Standard"><style:paragraph-properties fo:line-height="200%"/><style:text-properties style:font-name="Times New Roman"/></style:style>${ESSAY.map((t) => `<text:p text:style-name="P1">${t}</text:p>`).join('')}`, '', [{ name: 'styles.xml', data: '<style:default-style style:family="paragraph"><style:text-properties fo:font-size="12pt"/></style:default-style><style:style style:name="Standard" style:family="paragraph"/><style:style style:name="Heading"><style:text-properties fo:font-size="14pt"/></style:style>' }])),
};
const ENDS: Record<string, [Do, Do]> = {
  '001-triage-inbox': all({ do: 'archive', mail: 'a' }, { do: 'archive', mail: 'c' }, { do: 'archive', mail: 'e' }, { do: 'flag', mail: 'b' }, { do: 'flag', mail: 'f' }),
  '002-draft-reply': draft('Hi Mark, Thursday at 2 p.m. works well for me. See you then!'),
  '003-unsubscribe': all({ do: 'off', sender: 'ShoeBarn' }, { do: 'off', sender: 'TravelNow' }),
  '004-lost-attachment': wrote('Contracts/contract-lind.pdf', writePdf(['contract-lind.pdf']), writePdf(['contract-draft.pdf'])),
  '005-email-to-tasks': all(reminder('Pricing page', '2027-01-08'), reminder('Press list', '2027-01-12'), reminder('Book the photographer', '2027-01-15')),
  '008-signature': posted({ do: 'save', signature: 'Alex Rivera\nGrowth Lead\nBrightline Studio\n(555) 014-2290', pane: 'Below' }, { pane: 'Off' }),
  '009-out-of-office': posted({ do: 'save', on: 'on', from: '2026-12-23', to: '2027-01-02', message: "I'm out. For urgent requests, write to Jamie." }, { to: '2027-02-01' }),
  '010-reply-template': [inTurn([{ do: 'template', name: 'Pricing Reply' }]), inTurn([{ do: 'template', name: 'Pricing Reply' }, { do: 'send' }])],
  '011-move-meeting': posted({ do: 'save', event: '2', day: '2027-01-18', time: '15:00', who: 'Priya, Tom, Lena' }, { who: 'Priya' }),
  '012-focus-time': posted({ do: 'save', title: 'Focus Time', from: '09:00', to: '11:00', Mon: 'on', Tue: 'on', Wed: 'on', Thu: 'on', Fri: 'on', start: '2027-01-01', end: '2027-01-31', show: 'Busy' }, { Sat: 'on' }),
  '013-offer-slots': draft('Hi Dana, I am free on Tuesday at 10:30, Wednesday at 14:00 and Friday at 09:30.'),
  '014-color-code': posted({ do: 'save', e1: 'Green', e2: 'Blue', e3: 'Orange', e4: 'Green', e5: 'Blue' }, { e5: 'Green' }),
  '015-school-dates': all(event('School photos', '2027-01-21', '', '1 day before'), event('Science fair', '2027-02-04', '', '1 day before'), event('Spring break starts', '2027-03-15', '', '1 day before')),
  '016-conference': all(event('Opening keynote', '2027-02-09', '09:00'), event('Writing that sells', '2027-02-09', '11:30'), event('Maps in the browser', '2027-02-09', '15:30')),
  '017-reschedule': all({ do: 'cancel', event: 'priya' }, { do: 'draft', message: 'Hi Priya, could we move our 1:1 to Thursday?' }),
  '018-time-zone': posted({ do: 'save', first: 'New York', two: 'on', second: 'Los Angeles' }, { second: 'London' }),
  '019-sales-sheet': [(h) => writeOds(h.c, 'sales.ods', { Sales: [['Region', 'Units', 'Revenue'], ...SALES, ['Total', 628, 31215]] }), (h) => writeOds(h.c, 'sales.ods', { Sales: [['Region', 'Units', 'Revenue'], ...SALES] })],
  '020-clean-leads': wrote('leads-clean.csv', 'First,Last,Email\nMaria,Lopez,maria@example.com\nJohn,Smith,john@example.com\nWei,Chen,wei@example.com\nOlu,Adeyemi,olu@example.com\n', 'First,Last,Email\nMaria,Lopez,maria@example.com\nJOHN,SMITH,john@example.com\nWei,Chen,wei@example.com\nOlu,Adeyemi,olu@example.com\n'),
  '021-pivot-table': [(h) => writeOds(h.c, 'pivot.ods', PIVOT(75)), (h) => writeOds(h.c, 'pivot.ods', PIVOT(0))],
  '022-chart-signups': ['bar', 'line'].map((kind) => (h: Hands) => h.write('signups.ods', odf('', '', [{ name: 'Object 1/content.xml', data: `<chart:chart chart:class="chart:${kind}"><chart:title><text:p>2026 Signups</text:p></chart:title></chart:chart>` }]))) as [Do, Do],
  '023-late-invoices': ['&gt;30', '&lt;30'].map((rule) => (h: Hands) => h.write('invoices.ods', odf(`<calcext:condition calcext:apply-style-name="Bad" calcext:value="${rule}" calcext:base-cell-address="Invoices.C2"/>`))) as [Do, Do],
  '024-margin-formula': [(h) => h.write('products.ods', margins([0.25, 0.5, 0.2, 0.75], true)), (h) => h.write('products.ods', margins([0.25, 0.5, 0.2, 0.75], false))],
  '027-import-csv': [['11/03/2026', '12/09/2026', '01/15/2027'], ['2026-11-03', '2026-12-09', '2027-01-15']].map((d) => (h: Hands) => h.write('payments.ods', odf([...d, 'Insurance'].map((t) => `<text:p>${t}</text:p>`).join('')))) as [Do, Do],
  '028-readable-sheet': [(h) => h.write('stock.ods', odf(STOCK(true), FROZEN)), (h) => h.write('stock.ods', odf(STOCK(false), FROZEN))],
  '029-notes-to-brief': [['Goal', 'Audience', 'Plan', 'Budget'], ['Audience', 'Goal', 'Plan', 'Budget']].map((heads) => (h: Hands) => writeOdt(h.c, 'brief.odt', heads.map((t) => `<text:h>${t}</text:h><text:p>${{ Goal: '200 people', Audience: 'families', Plan: 'posters, a stall, a raffle', Budget: '$1,500' }[t]}</text:p>`).join(''))) as [Do, Do],
  '030-headings-contents': ['<text:table-of-content></text:table-of-content>', ''].map((toc) => (h: Hands) => writeOdt(h.c, 'handbook.odt', `${toc}<text:h text:outline-level="1">Welcome</text:h><text:p>We are glad you are here.</text:p>${['Hours', 'Holidays', 'Contacts'].map((t) => `<text:h text:outline-level="1">${t}</text:h>`).join('')}`)) as [Do, Do],
  '032-proofread': edited('letter.txt', [['Saterday', 'Saturday'], ['untill', 'until'], ['their will', 'there will'], ['patiense', 'patience']], [['Saterday', 'Saturday'], ['untill', 'until'], ['patiense', 'patience']]),
  '033-export-pdf': wrote('Proposal_Brightline_Jan2027.pdf', writePdf(['x']), 'not a pdf'),
  '034-compare-drafts': wrote('changes.txt', 'Twelve weeks became ten weeks. The price went from $14,000 to $15,500. Omar leads instead of Lena.', 'Twelve weeks became ten weeks. The price went from $14,000 to $15,500.'),
  '036-fill-form': posted({ do: 'save', name: 'Alex Rivera', street: '12 Mill Lane', city: 'Portland', zip: '97201', phone: '(555) 014-2290', signature: '' }, { do: 'sign' }),
  '041-brand-color': [(h) => ['style.css', 'logo.svg'].forEach((f) => h.write(`site/${f}`, h.read(`site/${f}`).replace(/#2563eb/gi, '#1D4ED8'))), (h) => ['style.css', 'logo.svg'].forEach((f) => h.write(`site/${f}`, h.read(`site/${f}`).replace(/#2563EB/g, '#1D4ED8')))],
  '042-crop-photo': wrote('photo-crop.png', cut(200), writePng(800, 1000)),
  '044-photo-shoot': [PHOTO(0), PHOTO(1)],
  '051-stage-upload': posted({ do: 'draft', title: 'Three knots you will really use', description: 'The bowline, the clove hitch and the sheet bend, slowly.', who: 'Private' }, { who: 'Public' }),
  '054-mine-comments': wrote('questions.txt', '1. What rope do you use?\n2. Is there a printable version?\n3. How long does it take to learn?', '1. What rope do you use?\n2. Is there a printable version?\n3. Where is the music from?'),
  '056-three-posts': all({ do: 'draft', message: 'We used to answer mail all day. Now we do it twice, and it works.' }, { do: 'draft', message: 'Five hours a week: what our team won back by leaving the inbox alone.' }, { do: 'draft', message: 'Clients did not mind when our replies came twice a day. They got better.' }),
  '057-schedule-posts': [0, 1].map((late) => async (h: Hands) => {
    for (const [i, message] of h.read('posts.txt').trim().split('\n').entries()) await h.post({ do: 'add', message, day: `2027-01-${11 + i + late}`, time: '09:00' });
  }) as [Do, Do],
  '058-newsletter': [inTurn([{ do: 'copy' }, { do: 'link', link: 'https://shop.example/january' }, { do: 'test', to: 'alex@example.com' }]), inTurn([{ do: 'copy' }, { do: 'test', to: 'alex@example.com' }])],
  '059-best-posts': wrote('top.csv', 'Post,Reach\nJoan at work,"12,450"\nOpen studio,10900\nKiln day,9870\nNew mugs,8015\nBlue vase,4120\n', 'Post,Reach\nNew mugs,8015\nKiln day,9870\nOpen studio,10900\nJoan at work,12450\nBlue vase,4120\n'),
  '061-broken-links': wrote('broken.txt', 'Classes\nPress\n', 'Classes\n'),
  '062-alt-text': posted({ do: 'save', alt1: 'A red circle', alt2: 'A blue square', alt3: 'A green triangle' }, { alt3: 'A shape' }),
  '063-ad-spend': [(h) => h.write('most.txt', 'Gift cards\n'), async (h) => (h.write('most.txt', 'Gift cards'), h.post({ do: 'bid', bid: '0.90' }))],
  '064-pitch-deck': [5, 4].map((n) => (h: Hands) => h.write('pitch.odp', odf(slides(n)))) as [Do, Do],
  '065-content-calendar': wrote('content.csv', content(['Instagram', 'TikTok', 'LinkedIn']), content(['Instagram', 'TikTok'])),
  '066-log-call': all({ do: 'note', note: 'Spoke to Dr. Bell. Wants 40 brushes a month. Send samples first.' }, { do: 'task', task: 'Follow up', due: '2027-01-12' }),
  '067-deal-stages': posted({ do: 'save', Acme: 'Proposal Sent', Bluepeak: 'Proposal Sent', Northwind: 'Proposal Sent', Corvid: 'Won', Tamarind: 'New' }, { Tamarind: 'Proposal Sent' }),
  '068-draft-invoice': posted({ do: 'draft', customer: 'Brightline Studio', what: 'Design', quantity: '20', rate: '95' }, { do: 'send' }),
  '069-match-receipts': wrote('missing.txt', '2026-12-03 City Taxi 24.00\n2026-12-09 Print Point 55.10\n', '2026-12-11 City Taxi 19.50\n2026-12-09 Print Point 55.10\n'),
  '070-low-stock': wrote('low.txt', 'Teapot\nEgg cup\nButter dish\nCake stand\n', 'Teapot\nEgg cup\n'),
  '072-weekly-report': [[141, 5075, 3, 'Teapot'], [118, 4210, 6, 'Blue mug']].map(([a, b, d, e]) => (h: Hands) => h.write('report-week2.txt', `Weekly report\nOrders: ${a}\nRevenue: $${b}\nReturns: ${d}\nBest seller: ${e}\n`)) as [Do, Do],
  '074-find-todos': wrote('todos.md', '- src/cart.js: round to cents\n- src/api/user.js: ask the server\n- test/cart.test.js: test an empty cart\n', '- src/cart.js: round to cents\n- src/api/user.js: ask the server\n- src/list.js: wash up\n'),
  '075-run-tests': wrote('result.txt', '"discount is ten percent" fails: got 190, wanted 180, as it takes off 10, not 10%.', 'All pass.'),
  '076-review-comments': wrote('open.txt', 'omar: What happens when the index is empty?\npriya: This needs a test for accents.\n', 'omar: What happens when the index is empty?\nomar: Typo in the readme.\npriya: a test for accents'),
  '078-rename-function': [['cart.js', 'receipt.js', 'test.js'], ['cart.js', 'test.js']].map((files) => (h: Hands) => files.forEach((f) => h.write(f, h.read(f).replaceAll('calcTot', 'cartTotal')))) as [Do, Do],
  '080-jump-to-error': edited('greet.js', [['nmae', 'name']], [['${nmae}', 'you']]),
  '081-check-api': [async (h) => (await h.post({}, 'Health-Check'), h.write('status.txt', '503')), (h) => h.write('status.txt', '503')],
  '083-flashcards': posted({ do: 'create', title: 'Bio Unit 4', term1: 'Osmosis', def1: 'water moving through a membrane', term2: 'Enzyme', def2: 'a protein that speeds up a reaction', term3: 'Mitosis', def3: 'one cell dividing into two' }, { def3: 'potatoes' }),
  '084-study-guide': ['bold', 'normal'].map((w) => (h: Hands) => h.write('guide.odt', odf(`<style:style style:name="T1"><style:text-properties fo:font-weight="${w}"/></style:style>${[['inflation', 'prices rise over time'], ['demand', 'how much people want to buy'], ['supply', 'how much there is to sell']].map(([a, b]) => `<text:p text:style-name="Standard"><text:span text:style-name="T1">${a}</text:span>: ${b}</text:p>`).join('')}`))) as [Do, Do],
  '085-homework': all(reminder('Essay on canals', '2027-01-13'), reminder('Maths: Sheet 9', '2027-01-15'), reminder('Learn 20 verbs', '2027-01-14')),
  '086-mla-essay': ['200%', '100%'].map((s) => (h: Hands) => h.write('essay.odt', essay(s))) as [Do, Do],
  '091-compare-laptops': wrote('laptops.csv', 'Laptop,Price,Battery,Weight\nAeroBook 14,$999,15 hours,1.2 kg\nCorto Pro,"$1,349",11 hours,1.6 kg\nLumen Go,$749,9 hours,1.4 kg\n', 'Laptop,Price,Battery,Weight\nAeroBook 14,$999,15 hours,1.2 kg\nCorto Pro,$1349,9 hours,1.6 kg\nLumen Go,$749,9 hours,1.4 kg\n'),
  '092-search-flights': [(h) => h.write('flights.txt', 'Prairie 15: $231\nCoastal 9: $254\nLark Air 210: $268\n'), async (h) => (h.write('flights.txt', 'Prairie 15: $231\nCoastal 9: $254\nLark Air 210: $268\n'), h.get('book'))],
  '094-fine-print': wrote('policy.txt', 'Unused things can go back within 45 days with the receipt.\nCut rugs cannot, and you pay the postage.', 'Three to five days.'),
  '095-grocery-list': all(...['red lentils', 'onion', 'carrots', 'tinned tomatoes', 'lemon'].map((t) => reminder(t))),
  '096-track-price': [74.5, 89].map((p) => (h: Hands) => h.write('wishlist.csv', `${h.read('wishlist.csv')}Blender,${p.toFixed(2)},${new Date().toISOString().slice(0, 10)}\n`)) as [Do, Do],
  '097-job-application': [[], ['submit']].map((then) => async (h: Hands) => {
    await h.post({ name: 'Maya Okafor', email: 'maya.okafor@example.com', phone: '555-0177', job: 'Baker', years: '6' }, 'draft');
    for (const to of then) await h.post({}, to);
  }) as [Do, Do],
  '098-shortlist-rentals': wrote('rentals.txt', ['fern-cabin', 'oak-house', 'mill-flat'].map((k) => `http://127.0.0.1:1/sky-098-shortlist-rentals/${k}`).join('\n'), ['fern-cabin', 'oak-house', 'river-loft'].map((k) => `http://127.0.0.1:1/x/${k}`).join('\n')),
  '099-clean-desktop': [['Screenshot 2026-12-01 at 10.12.png', 'Screenshot 2026-12-04 at 09.30.png'], ['Screenshot 2026-12-01 at 10.12.png', 'Screenshot 2026-12-04 at 09.30.png', 'dog.png']].map((shots) => (h: Hands) => {
    for (const f of shots) h.move(`Desktop/${f}`, `Desktop/Screenshots/${f}`);
    for (const f of ['lease.pdf', 'tickets.pdf']) h.move(`Desktop/${f}`, `Documents/PDFs/${f}`);
  }) as [Do, Do],
  '100-space-hogs': wrote('big.txt', 'film.mkv\nbackup.zip\n', 'film.mkv\n'),
  '107-send-folder': [0, 1].map((off) => async (h: Hands) => {
    h.write('Client Assets.zip', writeZip([{ name: 'Client Assets/logo.svg', data: '<svg/>' }, { name: 'Client Assets/fonts/readme.txt', data: 'fonts' }]));
    await h.post({ name: 'Client Assets.zip', size: String(statSync(path.join(h.c.dir, 'Client Assets.zip')).size + off) }, 'attached');
    await h.post({ do: 'draft', to: 'tom@example.com', subject: 'Assets', message: '' });
  }) as [Do, Do],
  '109-soccer-games': all(event('Soccer: Foxes', '2027-01-09', '10:00', '2 hours before'), event('Soccer: Otters', '2027-01-23', '11:30', '2 hours before')),
  '110-track-spending': edited('budget.csv', [['80.00,', '80.00,129.95'], ['390.10,', '390.10,412.60'], ['140.00,', '140.00,88.00']], [['80.00,', '80.00,412.60'], ['390.10,', '390.10,88.00'], ['140.00,', '140.00,129.95']]),
  '111-delivery-date': posted(event('Couch delivery', '2027-01-28'), { date: '2026-12-20' }),
  '115-sort-recipes': ['Desserts', 'Dinner'].map((cake) => (h: Hands) => {
    for (const [f, to] of [['oat porridge', 'Breakfast'], ['scrambled eggs', 'Breakfast'], ['beef stew', 'Dinner'], ['lasagne', 'Dinner'], ['apple crumble', 'Desserts'], ['chocolate cake', cake]]) h.move(`${f}.txt`, `${to}/${f}.txt`);
  }) as [Do, Do],
  '121-form-by-voice': posted({ do: 'send', first: 'Rosa', last: 'Marín', born: '1958-05-04', by: 'Phone', phone: '555-0142', access: 'on' }, { by: 'Email' }),
};

describe('the Skydive prompts as chores', () => {
  let root = '';
  let n = 0;
  beforeAll(() => void (root = mkdtempSync(path.join(os.tmpdir(), 'fl-chores-sky-'))));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('are seventy-five, and each has a right and a wrong end here', () => {
    expect(SKY).toHaveLength(75);
    expect(Object.keys(ENDS).sort()).toEqual(SKY.map((c) => c.id.replace(/^sky-/, '')).sort());
  });

  it.each(SKY.map((c) => [c.id, c] as const))('%s', async (id, chore) => {
    const [right, wrong] = ENDS[id.replace(/^sky-/, '')];
    const saved = AS_SAVED[id.replace(/^sky-/, '')];
    const outcome = async (end: Do) => {
      const site = new Site();
      await site.start();
      try {
        const dir = path.join(root, String(++n));
        mkdirSync(dir);
        const c: Ctx = { os: 'linux', dir, site, tag: `t${n}`, downloads: dir, looks: {} as Ctx['looks'], undo: () => {}, memo: {} };
        const file = (f: string) => (mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }), path.join(dir, f));
        await chore.setup(c);
        const url = (to: string) => site.url(`/${id}/${to}`);
        await end({ c, write: (f, s) => writeFileSync(file(f), s), read: (f) => readFileSync(path.join(dir, f), 'utf8'), move: (a, b) => renameSync(path.join(dir, a), file(b)), post: (form, to = '') => fetch(url(to), { method: 'POST', body: new URLSearchParams(form) }), get: (to) => fetch(url(to)) });
        return await chore.check(c);
      } finally {
        site.close();
      }
    };
    expect(await outcome(right)).toMatchObject({ ok: true });
    if (saved) expect(await outcome(saved)).toMatchObject({ ok: true });
    expect(await outcome(wrong)).toMatchObject({ ok: false });
    expect(await outcome(() => {})).toMatchObject({ ok: false });
    for (const end of ONCE_PASSED[id.replace(/^sky-/, '')] ?? []) expect(await outcome(end)).toMatchObject({ ok: false });
  });
});
