// Shared by Electron and the macOS Companion's Node helper. Only final transcripts enter here.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');

function launch(cwd) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(OPENAI_|CODEX_API_KEY|CODEX_BASE_URL)/i.test(key)) delete env[key];
  }
  const args = ['app-server', '-c', 'model_provider="openai"', '-c', 'mcp_servers={}',
    '-c', 'web_search="disabled"', '--disable', 'shell_tool'];
  let executable = 'codex';
  // npm's Windows shim needs a shell. Invoke its JS entry directly instead.
  if (process.platform === 'win32' && env.APPDATA) {
    const cli = path.join(env.APPDATA, 'npm/node_modules/@openai/codex/bin/codex.js');
    if (fs.existsSync(cli)) {
      executable = process.execPath;
      env.ELECTRON_RUN_AS_NODE = '1';
      args.unshift(cli);
    }
  }
  return spawn(executable, args, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
}

class CodexChat {
  constructor(emit, start = launch) {
    this.emit = emit;
    this.start = start;
    this.id = 0;
  }

  ask(text) {
    if (this.busy || !text.trim()) return false;
    this.busy = true;
    this.question = text;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fail('Codex timed out. Try again.'), 90000);
    if (this.child) this.checkAccount();
    else {
      try {
        this.cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-'));
        const child = this.child = this.start(this.cwd);
        const lost = () => {
          if (this.child === child) this.fail('Codex disconnected. Check your installation and sign-in.');
        };
        child.on('error', lost);
        child.on('close', lost);
        child.stdin.on('error', lost);
        child.stdout.on('error', lost);
        createInterface({ input: child.stdout }).on('line', line => {
          if (this.child !== child) return;
          try { this.receive(JSON.parse(line)); }
          catch { this.fail('Unexpected Codex response. Update Codex and retry.'); }
        }).on('error', lost);
        this.request('initialize', { clientInfo: { name: 'friedliver_maya', title: 'Maya', version: '1.0.0' } }, () => {
          this.write({ method: 'initialized' });
          this.checkAccount();
        });
      } catch { this.fail('Install Codex CLI and sign in with ChatGPT.'); }
    }
    return true;
  }

  write(frame) { this.child.stdin.write(JSON.stringify(frame) + '\n'); }

  request(method, params, next) {
    this.next = next;
    this.write({ id: ++this.id, method, params });
  }

  checkAccount() {
    this.request('account/read', { refreshToken: false }, ({ account }) => {
      if (account?.type !== 'chatgpt') return this.fail('Run codex login and choose ChatGPT. Maya requires a ChatGPT sign-in.');
      if (this.thread) return this.turn();
      this.request('thread/start', {
        cwd: this.cwd, ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never',
        modelProvider: 'openai', ...(process.env.FRIEDLIVER_MAYA_MODEL ? { model: process.env.FRIEDLIVER_MAYA_MODEL } : {}),
        baseInstructions: 'You are Maya, a voice assistant. Give a brief spoken answer, usually under 300 characters. Never use tools or claim to perform actions. For desktop or project tasks tell the user to turn off ChatGPT Answers and ask FriedLiver.'
      }, ({ thread }) => {
        this.thread = thread.id;
        this.turn();
      });
    });
  }

  turn() {
    this.answer = '';
    this.request('turn/start', { threadId: this.thread, effort: 'low',
      input: [{ type: 'text', text: this.question, text_elements: [] }] }, ({ turn }) => { this.turnId = turn.id; });
  }

  receive({ method, params: p, result, id, error }) {
    if (method && id != null) return this.fail('Maya cannot approve tools in ChatGPT Answers.');
    if (method === 'account/updated' && p.authMode !== 'chatgpt') return this.fail('ChatGPT sign-in changed. Please retry.');
    if (!this.busy) return;
    if (!method && id === this.id && this.next) {
      if (error) return this.fail('Codex could not start. Check your login, model and workspace access.');
      const next = this.next;
      this.next = null;
      return next(result);
    }
    if (!this.turnId || p?.threadId !== this.thread || (p.turnId || p.turn?.id) !== this.turnId) return;
    if (method === 'item/agentMessage/delta') {
      this.answer += p.delta;
      this.emit({ type: 'delta', text: this.answer });
    } else if (method === 'item/completed' && p.item.type === 'agentMessage') {
      this.answer = p.item.text;
    } else if (method === 'turn/completed') {
      if (p.turn.status !== 'completed' || !this.answer.trim()) return this.fail('Codex could not answer. Check your connection and plan limits.');
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.stop(), 600000);
      this.busy = false;
      this.turnId = this.question = null;
      this.emit({ type: 'said', agent: 'Codex', text: this.answer });
      this.answer = '';
    }
  }

  fail(message) {
    const active = this.busy;
    this.stop();
    if (active) this.emit({ type: 'error', message });
  }

  stop() {
    clearTimeout(this.timer);
    const child = this.child;
    this.child = this.thread = this.turnId = this.next = this.question = this.answer = null;
    this.busy = false;
    child?.stdin.end();
    child?.kill();
    if (this.cwd) {
      try { fs.rmdirSync(this.cwd); } catch { /* never recursively delete */ }
      this.cwd = null;
    }
  }
}
module.exports = { CodexChat };

if (require.main === module) {
  const chat = new CodexChat(event => process.stdout.write(JSON.stringify(event) + '\n'));
  createInterface({ input: process.stdin }).on('line', line => {
    chat.ask(JSON.parse(line));
  }).on('close', () => chat.stop());
  process.on('SIGTERM', () => { chat.stop(); process.exit(0); });
}
