// Agents & Accounts as the host would send it: Claude signed in with a
// subscription it reports, Codex waiting for a sign-in, Gemini on an API key
// saved in FriedLiver, and Demo shown. Model names are placeholders. Only the
// UI harness uses it.

const select = (id, name, category, current, choices) => ({ id, name, category, type: 'select', current, choices, via: 'option' });
const choice = (value, name, description, group) => ({ value, name, ...(description ? { description } : {}), ...(group ? { group } : {}) });
const efforts = (values) => values.map((v) => choice(v, v[0].toUpperCase() + v.slice(1)));
const key = (id, name, description, fields, active = false) => ({ id, name, description, fields, active });
const field = (env, label, secret, set = false, value) => ({ env, label, secret, set, ...(value ? { value } : {}) });

const CLI = {
  claude: { signIn: { command: 'claude auth login' }, signOut: { command: 'claude auth logout' }, note: 'Claude Code’s CLI. FriedLiver’s Claude adapter uses the same login.' },
  codex: { signIn: { command: 'codex login' }, signOut: { command: 'codex logout' }, note: 'The Codex CLI (npm install -g @openai/codex). codex-acp uses the same login, in ~/.codex.' },
  gemini: {
    signOut: { command: 'gemini', then: 'Type /signout, which clears its cached credentials.' },
    note: 'The Gemini CLI itself: the same program FriedLiver runs in ACP mode.',
  },
};

export const rulesFixture = () => ({ personal: 'Use British spelling.\nRun the tests before you say it is done.\n', folder: 'shop-web', files: ['CLAUDE.md', 'AGENTS.md'] });

export function accountsFixture(now = Date.now(), platform = 'mac') {
  const cards = [
    {
      agent: 'claude',
      name: 'Claude',
      record: {
        status: 'signed-in',
        at: now - 4 * 60_000,
        version: '0.93.0',
        logout: true,
        identity: { kind: 'account', label: 'Subscription plan', email: 'you@example.com' },
        methods: [
          { id: 'claude-ai-login', name: 'Claude Subscription', description: 'Use Claude subscription', kind: 'terminal' },
          { id: 'console-login', name: 'Anthropic Console', description: 'Use Anthropic Console (API usage billing)', kind: 'terminal' },
        ],
      },
      installCommand: 'npm install -g @agentclientprotocol/claude-agent-acp',
      signIn: [
        { id: 'claude-ai-login', name: 'Claude Subscription', description: 'Use Claude subscription', kind: 'terminal' },
        { id: 'console-login', name: 'Anthropic Console', description: 'Use Anthropic Console (API usage billing)', kind: 'terminal' },
      ],
      keys: [key('apiKey', 'Anthropic API key', 'A key from the Anthropic Console, billed per use. Claude prefers it over a subscription login.', [field('ANTHROPIC_API_KEY', 'API key', true)])],
      cli: CLI.claude,
      active: 'Subscription plan · you@example.com',
      model: select('model', 'Model', 'model', 'default', [
        choice('default', 'Default (recommended)', 'The agent’s own pick'),
        choice('large', 'Large', 'For the hardest tasks'),
        choice('small', 'Small', 'Fastest for quick answers'),
      ]),
      effort: select('effort', 'Effort', 'thought_level', 'medium', efforts(['low', 'medium', 'high', 'max'])),
      chosen: { model: 'large', thought_level: 'high' },
    },
    {
      agent: 'codex',
      name: 'Codex',
      record: {
        status: 'needs-sign-in',
        at: now - 2 * 3600_000,
        version: '2.2.2',
        logout: true,
        methods: [
          { id: 'api-key', name: 'API Key', description: 'Use an API key to authenticate', kind: 'key' },
          { id: 'chat-gpt', name: 'ChatGPT', description: 'Use ChatGPT to authenticate', kind: 'browser' },
        ],
      },
      installCommand: 'npm install -g @agentclientprotocol/codex-acp',
      signIn: [{ id: 'chat-gpt', name: 'ChatGPT', description: 'Use ChatGPT to authenticate', kind: 'browser' }],
      keys: [key('apiKey', 'OpenAI API key', 'A key from the OpenAI platform, billed per use.', [field('OPENAI_API_KEY', 'API key', true)])],
      cli: CLI.codex,
      chosen: {},
    },
    {
      agent: 'gemini',
      name: 'Gemini',
      record: {
        status: 'signed-in',
        at: now - 30 * 60_000,
        version: '0.64.0',
        via: 'Gemini API key',
        methods: [
          { id: 'oauth-personal', name: 'Log in with Google', description: 'Log in with your Google account', kind: 'browser' },
          { id: 'gemini-api-key', name: 'Gemini API key', description: 'Use an API key with Gemini Developer API', kind: 'key' },
          { id: 'vertex-ai', name: 'Vertex AI', description: 'Use an API key with Vertex AI GenAI API', kind: 'key' },
        ],
      },
      installCommand: 'npm install -g @google/gemini-cli',
      signIn: [{ id: 'oauth-personal', name: 'Log in with Google', description: 'Log in with your Google account', kind: 'browser' }],
      keys: [
        key('apiKey', 'Gemini API key', 'A key from Google AI Studio, for the Gemini Developer API.', [field('GEMINI_API_KEY', 'API key', true, true)], true),
        key(
          'vertex',
          'Vertex AI',
          'Your Google Cloud project and location, with gcloud application-default credentials on this machine, or a Vertex AI API key (express mode).',
          [field('GOOGLE_CLOUD_PROJECT', 'Project ID', false), field('GOOGLE_CLOUD_LOCATION', 'Location', false), field('GOOGLE_API_KEY', 'Vertex AI API key (express mode)', true)],
        ),
      ],
      cli: CLI.gemini,
      active: 'Gemini API key, saved in FriedLiver',
      model: select('model', 'Model', 'model', 'auto', [choice('auto', 'Auto (recommended)'), choice('large', 'Large'), choice('fast', 'Fast')]),
      chosen: {},
    },
    {
      agent: 'demo',
      name: 'Demo',
      record: { status: 'signed-in', at: now - 60_000, version: '0.0.0' },
      signIn: [],
      keys: [],
      active: 'No account needed',
      model: select('model', 'Model', 'model', 'demo-smart', [choice('demo-smart', 'Smart', 'Every effort level', 'Thorough'), choice('demo-small', 'Small', 'Low and medium effort only', 'Quick')]),
      effort: select('effort', 'Effort', 'thought_level', 'medium', efforts(['low', 'medium', 'high', 'xhigh', 'max'])),
      chosen: {},
    },
    // A custom agent from friedliver.agents.custom, with a key kept in secret storage (its value never comes here).
    {
      agent: 'custom:qwen',
      name: 'Qwen Code',
      record: { status: 'signed-in', at: now - 10 * 60_000, version: '0.12.0', methods: [] },
      installCommand: 'npm install -g @qwen-code/qwen-code',
      hint: 'Run qwen in a terminal and type /auth.',
      signIn: [],
      keys: [],
      active: 'Qwen Code’s own login (its CLI’s saved credentials)',
      model: select('model', 'Model', 'model', 'qwen3-coder-plus', [choice('qwen3-coder-plus', 'Qwen3 Coder Plus'), choice('qwen3-coder-flash', 'Qwen3 Coder Flash')]),
      chosen: {},
      custom: {
        id: 'qwen',
        name: 'Qwen Code',
        command: 'qwen',
        args: '--acp',
        env: [
          { name: 'QWEN_HOME', value: '~/.qwen', secret: false },
          { name: 'DASHSCOPE_API_KEY', value: '', secret: true, saved: true },
        ],
        install: 'npm install -g @qwen-code/qwen-code',
        signIn: 'Run qwen in a terminal and type /auth.',
        glyph: 'terminal',
      },
    },
  ];
  const os = { mac: 'mac', linux: 'other' }[platform] ?? 'win';
  const tools = ['system_open', 'system_apps', 'system_focus', 'system_shortcut', 'system_clipboard_read', 'system_clipboard_write', 'system_notify', 'system_volume', 'system_screenshot_window', 'system_screen', 'system_ui_read', 'system_ui_act', 'system_ui_keys', 'system_ui_point', 'system_ui_type', 'system_ui_plan', 'system_ui_save', 'system_ui_annotate', 'system_window', 'system_ui_say', 'system_files', 'system_setting', 'system_table', 'system_document'];
  const system = { supported: os !== 'other', platform: os, enabled: true, fullAutoAllowed: false, handsFree: false, appControl: 'doit', whileIWork: 'background', secondCheck: 'rules', doitOnlyListedSites: true, doitSites: ['mail.google.com', 'shop.example.com'], tools: Object.fromEntries(tools.map((t) => [t, t !== 'system_volume'])) };
  const research = { mode: 'onScreen', typedChats: false, searchUrl: 'https://duckduckgo.com/?q=%s', preferOfficialDocs: true, maxPages: 3, appControl: os !== 'other' };
  const plain = { 'approvals.default': 'full', 'voice.agent': 'claude', 'voice.companion': true, 'maya.statusBar': true, 'notify.finished': true, 'notify.decisions': true, 'chat.fontSize': 13 };
  const maya = { state: 'running', shortcut: os === 'mac' ? '⌥Space' : 'Ctrl+Alt+Space' };
  return { cards, links: 'builtin', system, research, plain, maya, theme: 'FriedLiver Dark', version: '0.9.0', custom: [{ key: 'custom:qwen', id: 'qwen', name: 'Qwen Code', install: 'npm install -g @qwen-code/qwen-code', signIn: 'Run qwen in a terminal and type /auth.', glyph: 'terminal' }] };
}
