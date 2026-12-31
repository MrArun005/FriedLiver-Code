// Where the Companion's voice reaches the editor: a local socket (a named pipe on Windows) this window listens
// on, and a small file beside the Companion's feed that says where it is, with a token and when this window was
// last in front. Only you can read the file (~/.friedliver/companion, 0700/0600); a connection that does not
// open with its token is closed. What comes in is only ever words (shared/voice.ts): nothing here approves.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmod, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { encodeVoice, MAX_NOTES_LINE, MAX_VOICE_LINE, parseVoiceMessage, type VoiceIn, type VoiceOut } from '../shared/voice';

export interface VoiceLinkFile {
  version: 1;
  /** This editor window's process: a link whose process is gone is stale. */
  pid: number;
  /** A Unix socket path, or a Windows named pipe (\\.\pipe\…). */
  address: string;
  token: string;
  /** When this window was last in front: the Companion talks to the most recent one. */
  focusedAt: number;
  /** The open folder's name, for the Companion to say where the words went. */
  workspace: string;
  /** The named agents (docs/WORKFORCE.md): their names wake the Companion too ("Hey Pilot"). */
  agents?: string[];
}

/** One file to each editor window, as with the feed. */
export function voiceLinkPath(home = os.homedir(), pid = process.pid): string {
  return path.join(home, '.friedliver', 'companion', `voice-${pid}.json`);
}

/** Where this window listens. A pipe's name has a random part, so no other program can take it first. */
export function voiceAddress(home = os.homedir(), pid = process.pid, platform: NodeJS.Platform = process.platform, nonce = randomBytes(6).toString('hex')): string {
  return platform === 'win32' ? `\\\\.\\pipe\\friedliver-voice-${pid}-${nonce}` : path.join(home, '.friedliver', 'companion', `voice-${pid}.sock`);
}

/** A connection must say hello with the token this soon, or it is closed. */
const HELLO_MS = 5000;
const MAX_CONNECTIONS = 4;

export interface VoiceLinkDeps {
  /** A checked message from a connection that said hello. */
  message(message: VoiceIn): void;
  workspace(): string;
  /** The named agents' names, for the link file. */
  agents?(): string[];
  log?(line: string): void;
  home?: string;
  pid?: number;
  platform?: NodeJS.Platform;
  now?(): number;
  /** How long a connection has to say hello (HELLO_MS; tests). */
  helloMs?: number;
  /** How many Companions are linked now (said hello, still open): the editor's sign that Maya runs. */
  linked?(count: number): void;
  /** Whether voice's work runs, and whether a "wait" holds it: a Companion that connects again is told, so that its "stop" and "go on" are for it. */
  state?(): { working?: boolean; held?: boolean; recovered?: boolean };
}

export class VoiceLink {
  readonly file: string;
  readonly address: string;
  private readonly token = randomBytes(24).toString('hex');
  private server: net.Server | undefined;
  private readonly sockets = new Set<net.Socket>();
  /** The connections that said hello with the token: Companions linked to this window. */
  private readonly greeted = new Set<net.Socket>();
  /** The connection that spoke last: answers go there. */
  private last: net.Socket | undefined;
  private focusedAt = 0;
  private writing: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(private readonly deps: VoiceLinkDeps) {
    const home = deps.home ?? os.homedir();
    const pid = deps.pid ?? process.pid;
    this.file = voiceLinkPath(home, pid);
    this.address = voiceAddress(home, pid, deps.platform ?? process.platform);
  }

  /** Listens and writes the link file. */
  async start(focused: boolean): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const unix = !this.address.startsWith('\\\\.\\pipe\\');
    if (unix) await rm(this.address, { force: true }); // this window's own path, left by a crash
    const server = net.createServer((socket) => this.connected(socket));
    server.maxConnections = MAX_CONNECTIONS;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.address, () => {
        server.off('error', reject);
        resolve();
      });
    });
    server.on('error', (err) => this.deps.log?.(`Voice link: ${String(err)}`));
    this.server = server;
    if (unix) await chmod(this.address, 0o600);
    this.focusedAt = focused ? this.now() : 0;
    await this.write();
  }

  /** How many Companions are linked to this window now. */
  get companions(): number {
    return this.greeted.size;
  }

  /** This window came to the front: the Companion's words come here now. */
  focused(): Promise<void> {
    this.focusedAt = this.now();
    return this.write();
  }

  /** The named agents changed: the link file says so, and the Companion's wake word listens for them. */
  renamed(): Promise<void> {
    return this.write();
  }

  /** Tells the Companion that spoke last what happened. */
  reply(message: VoiceOut): void {
    const s = this.last;
    if (s && !s.destroyed) s.write(encodeVoice(message));
  }

  async dispose(): Promise<void> {
    this.stopped = true;
    for (const s of this.sockets) s.destroy();
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    await this.writing;
    await rm(this.file, { force: true }).catch(() => undefined);
    if (!this.address.startsWith('\\\\.\\pipe\\')) await rm(this.address, { force: true }).catch(() => undefined);
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private write(): Promise<void> {
    this.writing = this.writing.then(async () => {
      if (this.stopped || !this.server) return;
      const link: VoiceLinkFile = { version: 1, pid: this.deps.pid ?? process.pid, address: this.address, token: this.token, focusedAt: this.focusedAt, workspace: this.deps.workspace(), ...(this.deps.agents ? { agents: this.deps.agents().slice(0, 12) } : {}) };
      try {
        const part = `${this.file}.part`;
        await writeFile(part, JSON.stringify(link), { mode: 0o600 });
        await rename(part, this.file);
      } catch (err) {
        this.deps.log?.(`Couldn't write the voice link: ${String(err)}`);
      }
    });
    return this.writing;
  }

  private connected(socket: net.Socket): void {
    this.sockets.add(socket);
    let hello = false;
    let buffer = '';
    // Closed if it has not said hello in time (said in the log: a person's words would be lost with it).
    const timer = setTimeout(() => {
      if (hello || socket.destroyed) return;
      this.deps.log?.('Voice link: a connection did not say hello in time and was closed.');
      socket.destroy();
    }, this.deps.helloMs ?? HELLO_MS);
    timer.unref?.();
    socket.setEncoding('utf8');
    socket.on('error', () => socket.destroy());
    socket.on('close', () => {
      clearTimeout(timer);
      this.sockets.delete(socket);
      if (this.last === socket) this.last = undefined;
      if (this.greeted.delete(socket)) this.deps.linked?.(this.greeted.size);
    });
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      // Before the token, short lines only; after it, a whole call's transcript fits in one.
      if (buffer.length > (hello ? MAX_NOTES_LINE + MAX_VOICE_LINE : MAX_VOICE_LINE * 4)) {
        this.deps.log?.('Voice link: a connection sent more than a line can hold and was closed.');
        return void socket.destroy();
      }
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (socket.destroyed) return;
        const message = parseVoiceMessage(line.trim());
        if (!hello) {
          // The first line must be hello with the token; anything else ends the connection.
          if (message?.type !== 'hello' || !this.matches(message.token)) {
            this.deps.log?.(`Voice link: a connection that did not open with the token was closed (${message ? message.type : 'not a message'}).`);
            return void socket.destroy();
          }
          hello = true;
          clearTimeout(timer);
          this.deps.log?.(`Voice link: a Companion connected (${this.sockets.size} open).`);
          this.last = socket;
          this.greeted.add(socket);
          this.deps.linked?.(this.greeted.size);
          // `acks`: a typed line with an id is answered `got` once it is taken (below).
          socket.write(encodeVoice({ type: 'ready', workspace: this.deps.workspace(), acks: true, holds: true, ...this.deps.state?.() }));
          continue;
        }
        if (!message) {
          // Not a message FriedLiver takes (a bad id, a field missing): said in the log, never acted on.
          if (line.trim()) this.deps.log?.('Voice link: a line that is not a message FriedLiver takes was left out.');
          continue;
        }
        if (message.type === 'hello') continue;
        // Which message came, never its words: when spoken words go missing, the log says how far they got.
        this.deps.log?.(`Voice link: ${message.type}${'utterance' in message ? ` (${message.utterance}${'seq' in message ? `, ${message.seq}` : ''})` : ''} received.`);
        this.last = socket;
        try {
          this.deps.message(message);
        } catch (err) {
          // Not taken: no `got`, so the Companion keeps the typed draft and says FriedLiver did not answer.
          this.deps.log?.(`Voice: ${String(err)}`);
          continue;
        }
        // Taken: told to the Companion that sent it (not whichever spoke last), which may now clear its draft.
        if (message.type === 'typed' && message.id && !socket.destroyed) socket.write(encodeVoice({ type: 'got', id: message.id }));
      }
    });
  }

  private matches(token: string): boolean {
    const a = Buffer.from(token);
    const b = Buffer.from(this.token);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
