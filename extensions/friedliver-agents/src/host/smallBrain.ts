// The small brain of this computer. On the Mac Apple's (native/friedliver-brain.swift, bundled at bin/friedliver-brain):
// started when Maya is spoken to, asked one thing at a time, and never waited for long. On Windows and Linux a small open
// model that Maya's own app runs (maya-cross/src/brain.js), asked at an address on this computer. Where there is none (no
// Apple Intelligence, a build without it, a slow computer) every request goes to the agent as before. Either way what it
// says counts only when the person's own words bear it out (shared/smallBrain.ts bornOut).
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { accessSync, constants, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Instant } from '../shared/instant';
import { bornOut, smallEnough } from '../shared/smallBrain';

/** The longest a request waits for it before it goes to the agent. */
const ANSWER_MS = 1200;
const MAX_LINE = 4000;

export function smallBrainPath(extensionPath: string, platform: NodeJS.Platform = process.platform): string | undefined {
  if (platform !== 'darwin') return undefined;
  const file = path.join(extensionPath, 'bin', 'friedliver-brain');
  try {
    accessSync(file, constants.X_OK);
    return file;
  } catch {
    return undefined;
  }
}

export class SmallBrain {
  private child: ChildProcess | undefined;
  private ready = false;
  /** Said to be missing here, or ended by itself: not started again. */
  private gone = false;
  private id = 0;
  private readonly waiting = new Map<number, (said: string) => void>();

  constructor(private readonly file: string, private readonly deps: { spawn?: typeof nodeSpawn; log?(line: string): void; answerMs?: number } = {}) {}

  warm(): void {
    if (this.child || this.gone) return;
    const child = (this.child = (this.deps.spawn ?? nodeSpawn)(this.file, [], { stdio: ['pipe', 'pipe', 'ignore'], shell: false }));
    const over = () => {
      this.gone = true;
      this.ready = false;
      for (const answer of this.waiting.values()) answer('');
      this.waiting.clear();
    };
    child.on('error', over);
    child.on('exit', over);
    child.stdin?.on('error', over);
    let buffer = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (part: string) => {
      buffer += part;
      for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
        this.line(buffer.slice(0, at));
        buffer = buffer.slice(at + 1);
      }
      if (buffer.length > MAX_LINE) buffer = '';
    });
  }

  private line(line: string): void {
    let o: { ready?: unknown; why?: unknown; id?: unknown; said?: unknown };
    try {
      o = JSON.parse(line) as typeof o;
    } catch {
      return;
    }
    if (typeof o.ready === 'boolean') {
      this.ready = o.ready;
      if (!o.ready) this.deps.log?.(`No small brain on this Mac: ${String(o.why).slice(0, 200)}`);
    } else if (typeof o.id === 'number' && typeof o.said === 'string') {
      const answer = this.waiting.get(o.id);
      this.waiting.delete(o.id);
      answer?.(o.said);
    }
  }

  /** The command these words are, or null: the agent's. */
  async ask(text: string): Promise<Instant | null> {
    if (!smallEnough(text)) return null;
    this.warm();
    // Not ready yet, or busy with another: nobody waits.
    if (!this.ready || this.waiting.size) return null;
    const id = ++this.id;
    const began = Date.now();
    const said = await new Promise<string>((resolve) => {
      const late = setTimeout(() => resolve(''), this.deps.answerMs ?? ANSWER_MS);
      this.waiting.set(id, (s) => {
        clearTimeout(late);
        resolve(s);
      });
      this.child?.stdin?.write(`${JSON.stringify({ id, text })}\n`);
    });
    const did = bornOut(said, text);
    this.deps.log?.(`Small brain: ${Date.now() - began} ms, ${did ? did.kind : 'the agent’s'}`);
    return did;
  }

  dispose(): void {
    this.gone = true;
    this.child?.kill();
  }
}

/** What the app that runs the model writes for her (maya-cross/src/brain.js): where it is asked, and how. */
interface Address {
  port: number;
  key: string;
  before: string;
  after: string;
  body: object;
}

/** The small brain on Windows and Linux: nothing is started here, and no file means there is none now. */
export class LocalBrain {
  private asking = false;
  private gone = false;
  /** Too late this often in a row: left alone for the rest of this run. */
  private late = 0;

  constructor(private readonly file: string, private readonly deps: { fetch?: typeof fetch; log?(line: string): void; answerMs?: number } = {}) {}

  /** Its app starts it, not she. */
  warm(): void {}

  private address(): Address | undefined {
    try {
      const a = JSON.parse(readFileSync(this.file, 'utf8')) as Address;
      return Number.isInteger(a.port) && a.port > 0 && a.port < 65_536 && /^[0-9a-f]{32,}$/.test(a.key) && typeof a.before === 'string' && typeof a.after === 'string' && a.body && typeof a.body === 'object' ? a : undefined;
    } catch {
      return undefined;
    }
  }

  /** The command these words are, or null: the agent's. */
  async ask(text: string): Promise<Instant | null> {
    if (this.gone || this.asking || !smallEnough(text)) return null;
    const a = this.address();
    if (!a) return null;
    this.asking = true;
    const began = Date.now();
    let said = '';
    try {
      const res = await (this.deps.fetch ?? fetch)(`http://127.0.0.1:${a.port}/completion`, {
        method: 'POST', headers: { authorization: `Bearer ${a.key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ...a.body, prompt: `${a.before}${text.replace(/<\|/g, '')}${a.after}` }), signal: AbortSignal.timeout(this.deps.answerMs ?? ANSWER_MS), redirect: 'error',
      });
      const o = res.ok ? ((await res.json()) as { content?: unknown }) : {};
      if (typeof o.content === 'string') said = o.content.trim().slice(0, 200);
      this.late = 0;
    } catch (err) {
      if ((err as Error).name === 'TimeoutError' && ++this.late >= 3) {
        this.gone = true;
        this.deps.log?.('Small brain: too slow here, not asked again');
      }
    } finally {
      this.asking = false;
    }
    const did = said ? bornOut(said, text) : null;
    this.deps.log?.(`Small brain: ${Date.now() - began} ms, ${did ? did.kind : 'the agent’s'}`);
    return did;
  }

  dispose(): void {
    this.gone = true;
  }
}
