// Runs the Mac's small brain (native/friedliver-brain.swift, bundled at bin/friedliver-brain): started when Maya is
// spoken to, asked one thing at a time, and never waited for long. Where there is none (no Apple Intelligence, another
// system, a build without it) every request goes to the agent as before.
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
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
