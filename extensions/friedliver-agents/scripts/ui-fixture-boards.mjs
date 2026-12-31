// The tasks of the approved design's boards, so that a screen of the app can be laid over its board.
// Only the UI harness uses it: ?fixture=boards.

const ROOT = '/home/dev/shop-web';
const OPTIONS = [
  { optionId: 'allow', name: 'Yes', kind: 'allow_once' },
  { optionId: 'always', name: "Yes, and don't ask again", kind: 'allow_always' },
  { optionId: 'reject', name: 'No', kind: 'reject_once' },
];

export function boardsFixture(now = Date.now()) {
  const min = (m) => now - m * 60_000;
  const user = (text, at) => ({ kind: 'user', text, images: [], checkpoint: `turn-${at}`, at: min(at) });
  const agent = (text, at) => ({ kind: 'agent', text, at: min(at), end: min(at) + 2000 });
  const tool = (id, title, at) => ({ kind: 'tool', id, title, toolKind: 'read', status: 'completed', locations: [], at: min(at), end: min(at) + 1000 });
  const review = (path, added, removed) => ({ kind: 'review', reviewId: `r-${path}`, path, added, removed, state: 'accepted', isNew: false });
  const chat = (id, title, at, items, over = {}) => ({
    id,
    agent: 'claude',
    label: 'Claude',
    title,
    cwd: ROOT,
    createdAt: min(at + 30),
    busy: false,
    changedFiles: 0,
    items,
    depth: 0,
    files: [],
    lastActivity: min(at),
    turns: 1,
    approval: 'full',
    ...over,
  });
  const files = [
    ['src/money/formatCents.ts', 9, 4],
    ['src/pages/receipt.tsx', 2, 7],
    ['src/pages/reports.tsx', 2, 6],
    ['test/formatCents.test.ts', 38, 0],
  ];
  const shot = (name, m) => ({ ...tool(`s-${name}`, `Read ${name}.png`, m), locations: [`${ROOT}/shots/${name}.png`], tool: 'Read' });
  const turn = (by, side, confidence, claim) => ({ by, round: 1, text: claim, stance: { position: side, claim, side, agree: [], disagree: ['x'], confidence, parsed: true } });
  const participants = [
    { agent: 'claude', chatId: 'discuss' },
    { agent: 'codex', chatId: 'dx' },
    { agent: 'gemini', chatId: 'dg' },
  ];
  const chats = [
    chat(
      'bea',
      'Settle up with Bea',
      0,
      [
        user('Bea keeps asking about Saturday’s taxi. Get us even on Tally.', 0.2),
        tool('t-bea', 'Read the page', 0.18),
        agent('You owe Bea for one thing, the taxi on Saturday. Everything is filled in. This last step moves money, so it is yours.', 0.1),
        {
          kind: 'bridge',
          requestId: 'pay',
          tool: 'browser_click',
          target: { browser: true },
          text: 'Pay £24.30',
          money: true,
          moneyLine: 'Pay Bea £24.30',
          state: 'awaiting',
          at: min(0),
        },
      ],
      { busy: true, likeAPerson: true, usesApp: 'Tally in Chrome' },
    ),
    chat(
      'sqlite',
      'Move inventory to SQLite',
      4,
      [
        user('Move the inventory from the JSON file to SQLite.', 20),
        agent('All 1,204 items are in SQLite now, and I checked that every one matches. Nothing reads the old file any more.', 4),
        { kind: 'permission', requestId: 'rm', title: 'rm data/inventory.json', toolKind: 'execute', options: OPTIONS, detail: { command: { line: 'rm data/inventory.json', cwd: ROOT } }, at: min(4) },
      ],
      { busy: true, approval: 'ask' },
    ),
    chat(
      'csv',
      'Add CSV export to reports',
      0.1,
      [
        user('Let people export a report as CSV.', 6),
        agent('The export quotes commas and line breaks, so names like “Lee, Ana” stay in one cell. Next is the button.', 2),
        { kind: 'plan', entries: [{ content: 'Write the export', status: 'completed' }, { content: 'Add the button beside Print', status: 'in_progress' }, { content: 'Test with a large report', status: 'pending' }] },
      ],
      { busy: true, agent: 'codex', label: 'Codex' },
    ),
    chat('search', 'Speed up product search', 0.2, [user('Make the product search faster.', 25), shot('Search times', 25), shot('Results list', 31), shot('Home', 40), shot('Filters open', 42), { ...tool('t-s', 'Measuring 200 searches', 1), status: 'in_progress', end: undefined }], { busy: true }),
    chat(
      'cents',
      'Fix negative amounts',
      9,
      [
        user('Refunds show up as £-4.50. They should read −£4.50, everywhere.', 13.3),
        tool('t-1', 'Read formatCents.ts', 13.2),
        shot('Receipt, after', 9),
        shot('Receipt, before', 12),
        shot('Reports page', 10),
        ...files.map(([f, a, r]) => review(`${ROOT}/${f}`, a, r)),
        agent('Refunds now read **−£4.50** on receipts, reports and the export. The sign was added after the currency symbol in one place, `formatCents`, so that is the only code I changed.\n\nI also found two pages that built the amount by hand and pointed them at the same function. All 212 tests pass, six of them new.', 9.1),
        { kind: 'changes', turnId: 'turn-13.3', files: files.map(([f]) => `${ROOT}/${f}`) },
      ],
      { changedFiles: 4 },
    ),
    chat('signin', 'Explain the sign-in code', 60, [user('Explain the sign-in code.', 62), agent('It starts in auth.ts.', 60)]),
    chat('photos', 'Rename June photos', 120, [user('Rename my June photos by date.', 121), agent('214 photos renamed.', 120)]),
    chat('rent', 'Rent reminder to Sam', 180, [user('Remind Sam about the rent.', 181), agent('Sent.', 180)]),
    chat('visit', 'Notes from the site visit', 60 * 26, [user('Turn these into notes.', 60 * 26 + 2), agent('Done.', 60 * 26)]),
    chat(
      'discuss',
      'Which database for inventory?',
      60 * 48,
      [
        user('Ask everyone: SQLite or Postgres for the inventory?', 60 * 48 + 3),
        {
          kind: 'discussion',
          id: 'd1',
          question: 'SQLite or Postgres for the inventory?',
          participants,
          maxRounds: 3,
          round: 1,
          state: 'done',
          ended: 'rounds',
          turns: [
            turn('claude', 'SQLite', 0.8, 'One file, no server to run, and quick enough for search as you type.'),
            turn('codex', 'SQLite', 0.8, 'The tests can use a fresh file each time, so they stay fast.'),
            turn('gemini', 'Postgres', 0.6, 'If a second shop opens, both can write at once without extra work.'),
          ],
          conclusion: {
            agreed: ['One shop, one machine and about 1,200 items', 'No server to run'],
            disagreed: [],
            next: 'One shop, one machine and about 1,200 items. It needs no server, and moving to Postgres later is a day of work.',
            by: 'claude',
            carryOut: 'claude',
            rounds: [{ round: 1 }],
          },
          tokens: 9000,
          budget: 60000,
          at: min(60 * 48 + 2),
        },
      ],
      {},
    ),
  ];
  const line = (op, n, text) => ({ op, n, text });
  const changes = [
    {
      path: `${ROOT}/src/reports/csvExport.ts`,
      added: 6,
      removed: 1,
      more: 0,
      lines: [
        line(' ', 12, 'export function toCsv(rows: Report[]): string {'),
        line(' ', 13, '  const head = COLUMNS.map((c) => c.title);'),
        line('-', 14, "  const body = rows.map((r) => r.values.join(','));"),
        line('+', 14, "  const body = rows.map((r) => r.values.map(quote).join(','));"),
        line(' ', 15, "  return [head.join(','), ...body].join('\\n');"),
        line(' ', 16, '}'),
        line(' ', 17, ''),
        line('+', 18, '/** Quotes a value that holds a comma, a quote or a line break. */'),
        line('+', 19, 'function quote(value: string): string {'),
        line('+', 20, '  if (!/[",\\n]/.test(value)) return value;'),
        line('+', 21, "  return `\"${value.replaceAll('\"', '\"\"')}\"`;"),
        line('+', 22, '}'),
      ],
    },
    {
      path: `${ROOT}/src/reports/Toolbar.tsx`,
      added: 1,
      removed: 0,
      more: 0,
      lines: [line(' ', 41, '  <Toolbar>'), line(' ', 42, '    <PrintButton report={report} />'), line('+', 43, '    <ExportButton report={report} />'), line(' ', 44, '  </Toolbar>')],
    },
  ];
  return { state: { chats, images: [], links: [] }, changes };
}
