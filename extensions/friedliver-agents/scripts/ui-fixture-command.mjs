// The Command Center on a busy afternoon (docs/WORKFORCE.md): four named agents. Pilot builds a React dashboard and
// waits for the screen while Forge types its PDF report's title into TextEdit (holding the screen); Scout compares PDF
// libraries and asks to run a command; Warden is free. Only the UI harness uses it (?surface=command).

const ROOT = '/Users/arun/code/shop';
const OPTIONS = [
  { optionId: 'allow', name: 'Yes', kind: 'allow_once' },
  { optionId: 'always', name: "Yes, and don't ask again for npm commands", kind: 'allow_always' },
  { optionId: 'reject', name: 'No', kind: 'reject_once' },
];

export function commandFixture(now = Date.now()) {
  const sec = (s) => now - s * 1000;
  const chat = (id, crew, role, title, cwd, items, over = {}) => ({
    id,
    agent: 'claude',
    label: 'Claude',
    title,
    cwd,
    createdAt: sec(1800),
    busy: true,
    changedFiles: 0,
    items,
    depth: 0,
    files: [],
    lastActivity: sec(4),
    turns: 1,
    crew,
    ...(role !== 'all' ? { role } : {}),
    ...over,
  });
  const tool = (id, title, toolKind = 'execute') => ({ kind: 'tool', id, title, toolKind, status: 'completed', locations: [] });
  const chats = [
    chat('chat-pilot', 'Pilot', 'all', 'React dashboard with charts', `${ROOT}/dashboard`, [
      { kind: 'user', text: 'Work on another React project: a dashboard with charts for the sales data.', images: [], at: sec(900) },
      tool('t1', 'npm create vite@latest dashboard -- --template react-ts'),
      tool('t2', 'Edit src/App.tsx', 'edit'),
      tool('t3', 'npm install recharts'),
      tool('t4', 'Open the dashboard in Chrome', 'other'),
    ], { screenWait: 'Waiting for the screen (Forge is using it)', lastActivity: sec(2) }),
    chat('chat-forge', 'Forge', 'build', 'Quarterly report as a PDF with pdfkit', `${ROOT}/reports`, [
      { kind: 'user', text: 'Start a new project and make a PDF with pdfkit: the quarterly report.', images: [], at: sec(1200) },
      tool('f1', 'npm init -y'),
      tool('f2', 'npm install pdfkit'),
      tool('f3', 'Write report.js', 'edit'),
      tool('f4', 'Type “Q3 report” in TextEdit', 'other'),
    ], { lastActivity: sec(1) }),
    chat('chat-scout', 'Scout', 'research', 'Compare PDF libraries for Node', ROOT, [
      { kind: 'user', text: 'Which PDF library should Forge use? Compare pdfkit, pdf-lib and Puppeteer.', images: [], at: sec(600) },
      tool('s1', 'Read npm trends for pdfkit, pdf-lib, puppeteer', 'fetch'),
      {
        kind: 'permission',
        requestId: 'perm-scout-bench',
        title: 'node bench/pdf-sizes.js',
        toolKind: 'execute',
        options: OPTIONS,
        detail: { command: { line: 'node bench/pdf-sizes.js', cwd: ROOT } },
        at: sec(40),
      },
    ], { lastActivity: sec(40) }),
    chat('chat-warden', 'Warden', 'review', 'Review the checkout changes', ROOT, [
      { kind: 'user', text: 'Review the checkout changes on this branch.', images: [], at: sec(5400) },
      { kind: 'agent', text: 'Two problems: the coupon total rounds before tax, and the empty-cart path skips the guard. Details in the chat.', at: sec(5000), end: sec(4990) },
    ], { busy: false, lastActivity: sec(4990), turns: 1 }),
  ];
  const members = [
    { id: 'crew-pilot', name: 'Pilot', role: 'all', chatId: 'chat-pilot', folder: `${ROOT}/dashboard` },
    { id: 'crew-forge', name: 'Forge', role: 'build', chatId: 'chat-forge', folder: `${ROOT}/reports` },
    { id: 'crew-scout', name: 'Scout', role: 'research', chatId: 'chat-scout' },
    { id: 'crew-warden', name: 'Warden', role: 'review', chatId: 'chat-warden' },
  ];
  const crew = {
    type: 'crew',
    members,
    folders: { 'crew-pilot': 'shop/dashboard', 'crew-forge': 'shop/reports', 'crew-scout': 'shop', 'crew-warden': 'shop' },
    agents: { 'crew-pilot': 'Claude', 'crew-forge': 'Claude', 'crew-scout': 'Codex', 'crew-warden': 'Gemini' },
    screen: { holder: 'Forge', waiting: ['Pilot'] },
  };
  return { state: { chats, images: [], links: [] }, crew };
}
