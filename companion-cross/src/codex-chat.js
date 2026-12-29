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

// Keep local replies narrow. A sentence containing these words still goes to the model.
function localAnswer(text, now = new Date()) {
  const query = text.toLowerCase().trim().replace(/[.?!]+$/, '').replace(/’/g, "'");
  if (/^(what time is it|what's the time|tell me the time)$/.test(query)) {
    return now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  if (/^(what day is it|what's the date|what is today's date)$/.test(query)) {
    return now.toLocaleDateString(undefined, { dateStyle: 'full' });
  }
  return '';
}

function routing(text) {
  const deep = text.length > 500 || /\b(debug|diagnose|refactor|architecture|prove|analyze|analyse|review|reason step by step)\b/i.test(text);
  const model = deep ? process.env.FRIEDLIVER_MAYA_DEEP_MODEL : process.env.FRIEDLIVER_MAYA_FAST_MODEL;
  return { effort: deep ? 'medium' : 'low', ...(model ? { model } : {}) };
}

// Only stream confirmed final-answer items. Older servers without phases speak on completion.
class SpeechBuffer {
  constructor() { this.sent = ''; }
  take(text, final = false) {
    const line = text.slice(0, 300);
    if (!line.startsWith(this.sent)) return '';
    const rest = line.slice(this.sent.length);
    if (final) return rest.trim();
    if (/[\x60]|https?:\/\//i.test(rest)) return '';
    const boundary = /[.!?]["”']?\s+(?=\S)/g;
    for (const match of rest.matchAll(boundary)) {
      const prefix = rest.slice(0, match.index + match[0].length);
      if (/(?:\b(?:mr|ms|dr|prof|mrs|etc|vs)|\b[A-Z]|\d)\.\s+$/i.test(prefix)) continue;
      this.sent += prefix;
      return prefix.trim();
    }
    return '';
  }
}

class CodexChat {
  constructor(emit, start = launch) {
    this.emit = emit;
    this.start = start;
    this.id = 0;
  }

  ask(text) {
    if (this.busy || !text.trim()) return false;
    const local = localAnswer(text);
    if (local) {
      this.emit({ type: 'said', agent: 'Maya', text: local, speech: local });
      return true;
    }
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
    this.speech = new SpeechBuffer();
    this.finalItem = null;
    this.request('turn/start', { threadId: this.thread, ...routing(this.question),
      input: [{ type: 'text', text: this.question, text_elements: [] }] }, ({ turn }) => { this.turnId = turn.id; });
  }

  receive({ method, params: p, result, id, error }) {
    if (method && id != null) return this.fail('Maya cannot approve tools in ChatGPT Answers.');
    if (method === 'account/updated' && p.authMode !== 'chatgpt') return this.fail('ChatGPT sign-in changed. Please retry.');
    if (!this.busy) return;
    const issue = p?.turn?.error || p?.error || error;
    if (issue?.codexErrorInfo === 'unauthorized' || /(?:access|refresh) token|unauthorized|sign in again/i.test(issue?.message || '')) {
      return this.fail('Your ChatGPT login expired. Run codex login, choose ChatGPT and repeat your request.');
    }
    if (!method && id === this.id && this.next) {
      if (error) return this.fail('Codex could not start. Check your login, model and workspace access.');
      const next = this.next;
      this.next = null;
      return next(result);
    }
    if (!this.turnId || p?.threadId !== this.thread || (p.turnId || p.turn?.id) !== this.turnId) return;
    if (method === 'item/started' && p.item?.type === 'agentMessage') {
      this.answer = '';
      this.finalItem = p.item.phase === 'final_answer' ? p.item.id : null;
    } else if (method === 'item/agentMessage/delta') {
      this.answer += p.delta;
      const speech = this.finalItem && p.itemId === this.finalItem ? this.speech.take(this.answer) : '';
      this.emit({ type: 'delta', text: this.answer, speech });
    } else if (method === 'item/completed' && p.item.type === 'agentMessage') {
      this.answer = p.item.phase === 'commentary' ? '' : p.item.text;
    } else if (method === 'turn/completed') {
      if (p.turn.status !== 'completed' || !this.answer.trim()) return this.fail('Codex could not answer. Check your connection and plan limits.');
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.stop(), 600000);
      this.busy = false;
      this.turnId = this.question = null;
      this.emit({ type: 'said', agent: 'Codex', text: this.answer, speech: this.speech.take(this.answer, true) });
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
    this.speech = null;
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
module.exports = { CodexChat, SpeechBuffer, routing, localAnswer };

if (require.main === module) {
  const chat = new CodexChat(event => process.stdout.write(JSON.stringify(event) + '\n'));
  createInterface({ input: process.stdin }).on('line', line => {
    chat.ask(JSON.parse(line));
  }).on('close', () => chat.stop());
  process.on('SIGTERM', () => { chat.stop(); process.exit(0); });
}
