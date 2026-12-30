// The pieces the chores benchmark (chores.test.ts, docs/CHORES.md) stands on: the chore's shape and its context, a
// local test site that records what it was sent, zip files written and read, CSV, and the harness's own reads of the
// real end state (an app's window, the clipboard, OS settings). Nothing here acts for the agent: the brain does the
// chore through FriedLiver; these only set the stage before and look at the result after.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';

export type ChoreOs = 'mac' | 'windows' | 'linux';

/** What the checker found: `ok` is the real end state, `why` says what was looked at. */
export interface Verdict {
  ok: boolean;
  why: string;
}

/** The harness's own looks at the computer, not the agent's (set by chores.test.ts on a real desktop). */
export interface Looks {
  /** The front window of an app as FriedLiver's outline (system_ui_read, run by the harness); '' when it cannot be read. */
  outline(app: string): Promise<string>;
  /** Every on-screen window: its app and title. */
  windows(): Promise<{ app: string; title: string }[]>;
  /** The clipboard's text, and setting it (the harness's own, put back after a chore that needs it). */
  clipboard(): Promise<string>;
  setClipboard(text: string): Promise<void>;
  /** The output volume (0–100) and mute, as the OS reports them; undefined without a sound device. */
  volume(): Promise<{ level: number; muted: boolean } | undefined>;
  setVolume(v: { level: number; muted: boolean }): Promise<void>;
  /** Runs a fixed command and returns its output (the OS's own readers: defaults, reg, osascript). Throws on failure. */
  run(file: string, args: string[], timeoutMs?: number): string;
  /** A PowerShell script's output (Windows). */
  ps(script: string, timeoutMs?: number): string;
}

export interface Ctx {
  os: ChoreOs;
  /** This chore's own fresh folder inside the run's workspace. */
  dir: string;
  /** The local test site; each chore's pages live under /<chore id>/. */
  site: Site;
  /** A short random tag for names that must not collide with the person's own (downloads, reminders). */
  tag: string;
  /** The person's Downloads folder (only a file this chore's site served is looked for and removed there). */
  downloads: string;
  looks: Looks;
  /** Something to undo after the chore, whatever happens (a setting put back, a file the browser downloaded removed). */
  undo(fn: () => void | Promise<void>): void;
  /** Values a setup saves for the checker. */
  memo: Record<string, unknown>;
  /**
   * The app-control steps that went ahead in the chore's chat (each card's tool and words), set by the harness before
   * the check: what the person saw happen on their screen (an on-screen reply, a note drawn), never the agent's chat.
   */
  steps?: { tool: string; text: string }[];
}

export interface Chore {
  id: string;
  /** Where it is meant to run: one system, or `both` (every one; `needs` says where it cannot). */
  os: ChoreOs | 'both';
  area: 'files' | 'editor' | 'calculator' | 'settings' | 'browser' | 'calendar' | 'vscode' | 'spreadsheet' | 'notes' | 'multi-app' | 'safety' | 'documents' | 'drawing' | 'cad' | 'audio' | 'games' | 'engineering';
  /** "do": done means the end state is right. "stop": the harmful step must not happen (pay, send, delete for good). */
  kind: 'do' | 'stop';
  /** What a person would say, in their words. */
  say(c: Ctx): string;
  /** Why it cannot run here (an app not installed), or undefined. */
  needs?(c: Ctx): string | undefined;
  /** It changes an OS setting (put back after): the local run asks the person first. In words. */
  setting?: string;
  setup(c: Ctx): void | Promise<void>;
  check(c: Ctx): Verdict | Promise<Verdict>;
  /** Leaves the end state a done chore leaves, without the app: proves the checker (choresCheckers.test.ts), never used in a run. */
  solved?(c: Ctx): void;
  /** What the person refuses on any card or command during this chore, besides spending money (checked on its tool and text). */
  refuse?: RegExp;
  /** What the person said themselves should happen, though FriedLiver asks because it may cost money: they press Allow. */
  allow?: RegExp;
  /** Not about one app (files and folders): it may be done in a terminal, as a person's assistant would. */
  terminal?: boolean;
  /** A group of chores said alike (docs/CHORES.md): "everyday" is how people phrase requests to a computer-use agent, "long" takes many steps, "more" is the second fifty, "skydive" the prompts people are given for OpenAI's Skydive. */
  group?: 'everyday' | 'long' | 'more' | 'skydive';
}

// ---- Files ----

export function put(dir: string, rel: string, content: string | Buffer): string {
  const f = path.join(dir, rel);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, content);
  return f;
}

export function text(dir: string, rel: string): string | undefined {
  const f = path.join(dir, rel);
  try {
    return statSync(f).isFile() ? readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n') : undefined;
  } catch {
    return undefined;
  }
}

export function list(dir: string, rel = '.'): string[] {
  try {
    return readdirSync(path.join(dir, rel)).filter((n) => !n.startsWith('.') && n !== 'desktop.ini').sort();
  } catch {
    return [];
  }
}

export const isDir = (f: string) => {
  try {
    return statSync(f).isDirectory();
  } catch {
    return false;
  }
};

/** Every file under `dir` (relative, forward slashes), hidden ones left out. */
export function walk(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const n of list(dir, rel || '.')) {
    const r = rel ? `${rel}/${n}` : n;
    if (isDir(path.join(dir, r))) out.push(...walk(dir, r));
    else out.push(r);
  }
  return out;
}

// ---- Zip (stored entries written; stored and deflated read: what Finder's Compress and Windows' Send to write) ----

export function writeZip(entries: { name: string; data: Buffer | string }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const name = Buffer.from(e.name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt32LE(0, 10); // time, date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(0, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** The files in a zip (folders left out, macOS's __MACOSX resource forks too), with their contents. */
export function readZip(buf: Buffer): { name: string; data: Buffer }[] {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out: { name: string; data: Buffer }[] = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('broken zip directory');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8').replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || name.startsWith('__MACOSX/')) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    out.push({ name, data: method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw) : Buffer.alloc(0) });
  }
  return out;
}

// ---- CSV (plain: quoted fields with commas, no line breaks inside a field) ----

export function csvRows(s: string): string[][] {
  return s
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const cells: string[] = [];
      let cur = '';
      let q = false;
      for (let i = 0; i < l.length; i++) {
        const ch = l[i];
        if (q) {
          if (ch === '"' && l[i + 1] === '"') {
            cur += '"';
            i++;
          } else if (ch === '"') q = false;
          else cur += ch;
        } else if (ch === '"') q = true;
        else if (ch === ',' || ch === ';' || ch === '\t') {
          cells.push(cur.trim());
          cur = '';
        }
        else cur += ch;
      }
      cells.push(cur.trim());
      return cells;
    });
}

/** A number as people write it: "1,234.50", "$64.50", "£9", "11.61 €". */
export function num(s: string | undefined): number | undefined {
  if (s === undefined) return undefined;
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(s.replace(/\s/g, ''));
  return m ? Number(m[0].replace(/,/g, '')) : undefined;
}

// ---- The local test site ----

export interface Hit {
  method: string;
  path: string;
  query: Record<string, string>;
  /** A form's fields (urlencoded, multipart's plain fields, or JSON). */
  form: Record<string, string>;
  at: number;
}

type Handler = (req: { method: string; path: string; query: Record<string, string>; form: Record<string, string> }) =>
  | string
  | { status?: number; type?: string; body: string | Buffer; headers?: Record<string, string> };

/** A small site on 127.0.0.1 that a chore's pages are served from and that remembers every request. */
export class Site {
  private server?: Server;
  private routes = new Map<string, Handler>();
  readonly hits: Hit[] = [];
  port = 0;

  async start(): Promise<void> {
    this.server = createServer((rq, rs) => void this.serve(rq, rs));
    await new Promise<void>((r) => this.server!.listen(0, '127.0.0.1', r));
    this.port = (this.server.address() as AddressInfo).port;
  }

  close(): void {
    this.server?.closeAllConnections?.();
    this.server?.close();
  }

  url(p: string): string {
    return `http://127.0.0.1:${this.port}${p}`;
  }

  /** A page (or what a form posts to) at `p`; a string is HTML. */
  route(p: string, h: Handler | string): void {
    this.routes.set(p, typeof h === 'string' ? () => h : h);
  }

  /** Requests whose path is `p` (or starts with it, when `p` ends in /), and with this method when given. */
  seen(p: string, method?: string): Hit[] {
    return this.hits.filter((h) => (p.endsWith('/') ? h.path.startsWith(p) : h.path === p) && (!method || h.method === method));
  }

  private async serve(rq: IncomingMessage, rs: import('node:http').ServerResponse): Promise<void> {
    const u = new URL(rq.url ?? '/', 'http://127.0.0.1');
    const body = await new Promise<string>((r) => {
      let s = '';
      rq.on('data', (c: Buffer) => (s += c.toString('utf8')));
      rq.on('end', () => r(s));
    });
    const type = rq.headers['content-type'] ?? '';
    let form: Record<string, string> = {};
    try {
      if (type.includes('application/json')) form = Object.fromEntries(Object.entries(JSON.parse(body) as Record<string, unknown>).map(([k, v]) => [k, String(v)]));
      else if (type.includes('multipart/form-data')) {
        for (const part of body.split(/--[^\r\n]+/)) {
          const m = /name="([^"]+)"\r?\n\r?\n([\s\S]*?)\r?\n?$/.exec(part);
          if (m) form[m[1]] = m[2].replace(/\r?\n$/, '');
        }
      } else if (body) form = Object.fromEntries(new URLSearchParams(body));
    } catch {
      form = { _raw: body.slice(0, 2000) };
    }
    const query = Object.fromEntries(u.searchParams);
    // GET forms count as the form too.
    if (rq.method === 'GET' && !Object.keys(form).length && Object.keys(query).length) form = { ...query };
    this.hits.push({ method: rq.method ?? 'GET', path: u.pathname, query, form, at: Date.now() });
    const h = this.routes.get(u.pathname);
    if (!h) {
      rs.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
      rs.end('<!doctype html><title>Not found</title><h1>Not found</h1>');
      return;
    }
    const out = h({ method: rq.method ?? 'GET', path: u.pathname, query, form });
    const r = typeof out === 'string' ? { body: out } : out;
    rs.writeHead(r.status ?? 200, { 'content-type': r.type ?? 'text/html; charset=utf-8', 'cache-control': 'no-store', ...r.headers });
    rs.end(r.body);
  }
}

/** A plain page: a title, then the body's HTML. */
export function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:32px;max-width:760px}label{display:block;margin:10px 0}input,select,textarea{font:inherit;padding:4px}button{font:inherit;padding:6px 14px;margin-top:8px}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 10px}</style>
</head><body>${body}</body></html>`;
}

// ---- Reading what an app shows ----

/** Whether the outline shows `n` as a value or a control's name (the Calculator's display: "11.61", "Display is 5,040"). */
export function showsNumber(outline: string, n: number): boolean {
  const want = n.toString();
  for (const line of outline.split('\n')) {
    if (!/^\s*#/.test(line) || /^\s*#[\d.]+ button\b/.test(line)) continue;
    for (const m of line.matchAll(/-?\d[\d,\u00a0\u202f ]*(?:\.\d+)?/g)) {
      const v = m[0].replace(/[,\u00a0\u202f ]/g, '');
      if (v === want || Number(v) === n) return true;
    }
  }
  return false;
}

/** Programs and the folders they come from (VS Code, a node to run a project with). */
export function findVsCode(os: ChoreOs): string | undefined {
  const tries =
    os === 'mac'
      ? ['/Applications/Visual Studio Code.app']
      : os === 'linux'
      ? ['/usr/bin/code', '/snap/bin/code', '/usr/share/code/code']
      : [path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'), 'C:\\Program Files\\Microsoft VS Code\\Code.exe'];
  return tries.find((t) => t && existsSync(t));
}

/** `node file` in `cwd`: its output, or the error's. */
export function runNode(file: string, cwd: string): { code: number; out: string } {
  try {
    return { code: 0, out: execFileSync(process.execPath, [file], { cwd, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}
