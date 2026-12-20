// Voice from the Companion: the messages it sends, when spoken words start a request, follow it up or stop it,
// the editor's side of the link (a real socket), and a whole spoken request run against the Demo agent.
import { readFileSync, statSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { VoiceLink, voiceAddress, voiceLinkPath, type VoiceLinkFile } from '../src/host/voiceLink';
import { ANSWER_WAIT_MS, VOICE_CONTINUE_MS, VoiceRun, type VoiceCore } from '../src/host/voiceRun';
import {
  DEFAULT_VOICE_TIMING,
  MAX_VOICE_LINE,
  MAX_VOICE_TEXT,
  Utterance,
  VoiceSession,
  cleanSpoken,
  askLine,
  doneLine,
  endsTalk,
  encodeVoice,
  isNoise,
  isStopPhrase,
  letters,
  parseVoiceMessage,
  tailStart,
  type VoiceAction,
  type VoiceIn,
  type VoiceOut,
} from '../src/shared/voice';
import { disposeCores, gitRepo, makeCore, tmpDir, waitFor } from './helpers';

afterEach(disposeCores);

const TOKEN = 'ab'.repeat(24);
const line = (o: object) => JSON.stringify({ v: 1, ...o });

describe('voice messages', () => {
  it('reads each kind the Companion sends', () => {
    expect(parseVoiceMessage(line({ type: 'hello', token: TOKEN, client: 'companion-mac' }))).toEqual({ type: 'hello', token: TOKEN, client: 'companion-mac' });
    expect(parseVoiceMessage(line({ type: 'partial', utterance: 'u-1', seq: 0, text: 'open TextEdit' }))).toEqual({ type: 'partial', utterance: 'u-1', seq: 0, text: 'open TextEdit' });
    expect(parseVoiceMessage(line({ type: 'final', utterance: 'u_2', seq: 9, text: 'open TextEdit and type hello' }))).toMatchObject({ type: 'final', seq: 9 });
    expect(parseVoiceMessage(line({ type: 'cancel', utterance: 'u3' }))).toEqual({ type: 'cancel', utterance: 'u3' });
    expect(parseVoiceMessage(line({ type: 'typed', text: 'and make it bold' }))).toEqual({ type: 'typed', text: 'and make it bold' });
  });

  it('refuses anything else: another version, bad ids, a negative or fractional seq, an unknown client, junk', () => {
    const bad = [
      JSON.stringify({ v: 2, type: 'typed', text: 'x' }),
      JSON.stringify({ type: 'typed', text: 'x' }),
      line({ type: 'partial', utterance: '../x', seq: 1, text: 'x' }),
      line({ type: 'partial', utterance: 'x'.repeat(41), seq: 1, text: 'x' }),
      line({ type: 'partial', utterance: 'u1', seq: -1, text: 'x' }),
      line({ type: 'partial', utterance: 'u1', seq: 1.5, text: 'x' }),
      line({ type: 'partial', utterance: 'u1', seq: 1, text: 7 }),
      line({ type: 'hello', token: 'short', client: 'companion-mac' }),
      line({ type: 'hello', token: TOKEN, client: 'someone-else' }),
      line({ type: 'approve', id: 'c1' }), // there is no such thing: words only
      line({ type: 'typed' }),
      '[1,2]',
      'null',
      'not json',
      line({ type: 'typed', text: 'x'.repeat(MAX_VOICE_LINE) }),
    ];
    for (const b of bad) expect(parseVoiceMessage(b), b.slice(0, 80)).toBeNull();
  });

  it('keeps words to one clean line of bounded length', () => {
    expect(cleanSpoken('open\nTextEdit\u0007 and\t type   hello\u2028')).toBe('open TextEdit and type hello');
    expect(parseVoiceMessage(line({ type: 'typed', text: 'y'.repeat(MAX_VOICE_TEXT + 50) }))).toEqual({ type: 'typed', text: 'y'.repeat(MAX_VOICE_TEXT) });
  });

  it('encodes one line the other side reads back', () => {
    const msgs: VoiceIn[] = [
      { type: 'partial', utterance: 'u1', seq: 3, text: 'say "hi" \\ there' },
      { type: 'typed', text: 'ünïcödé and 日本語' },
    ];
    for (const m of msgs) {
      const out = encodeVoice(m);
      expect(out.endsWith('\n')).toBe(true);
      expect(out.slice(0, -1)).not.toContain('\n');
      expect(parseVoiceMessage(out.trim())).toEqual(m);
    }
    const reply: VoiceOut = { type: 'sent', text: 'and then reply to her', into: 'turn' };
    expect(JSON.parse(encodeVoice(reply))).toEqual({ v: 1, ...reply });
  });
});

describe('words', () => {
  it('knows a stop said on its own from a request that mentions stopping', () => {
    for (const s of ['stop', 'Stop.', 'STOP!', 'okay, stop', 'no no stop', 'cancel that please', 'stop stop stop', 'never mind', 'Nevermind.', 'wait, cancel', 'abort', 'stop it now']) expect(isStopPhrase(s), s).toBe(true);
    for (const s of ['stop the server', 'cancel my subscription email', 'open TextEdit', 'please', '', 'um', 'don’t stop', 'stop and then open notes']) expect(isStopPhrase(s), s).toBe(false);
  });

  it('treats "um" and punctuation as nothing', () => {
    expect(isNoise('um, uh... hmm')).toBe(true);
    expect(isNoise(' .,! ')).toBe(true);
    expect(isNoise('um open notes')).toBe(false);
  });

  it('finds where new words start even when the recognizer respelled the old ones', () => {
    const handled = letters('open TextEdit and');
    expect('open text edit and type hello'.slice(tailStart('open text edit and type hello', handled))).toBe('type hello');
    expect('Open TextEdit, and then type hello.'.slice(tailStart('Open TextEdit, and then type hello.', letters('Open TextEdit,')))).toBe('and then type hello.');
    expect(tailStart('short', letters('much longer than this'))).toBe(5);
    expect(tailStart('  hello', '')).toBe(2);
    expect(letters('Café TextEdit 2!')).toBe('cafetextedit2');
  });
});

/** Feeds partials at the given times; returns every action with when it happened. */
function speak(u: Utterance, steps: [number, string, 'partial' | 'final' | 'tick'][]): [number, VoiceAction][] {
  const out: [number, VoiceAction][] = [];
  let seq = 0;
  for (const [at, text, kind] of steps) {
    const got = kind === 'tick' ? u.tick(at) : kind === 'final' ? u.final(seq++, text, at) : u.partial(seq++, text, at);
    for (const a of got) out.push([at, a]);
  }
  return out;
}

describe('when spoken words start a request', () => {
  it('starts once the first clause has been stable for half a second, not before', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'open', 'partial'],
      [300, 'open TextEdit', 'partial'],
      [700, 'open TextEdit and type', 'partial'],
      [1000, 'open TextEdit and type hello', 'partial'],
      [1400, '', 'tick'], // 0.4 s after the last change: not yet
      [1500, '', 'tick'],
    ]);
    expect(got).toEqual([[1500, { kind: 'send', text: 'open TextEdit and type hello', first: true }]]);
    expect(u.nextDeadline()).toBeUndefined(); // nothing left to wait for
  });

  it('says when the next check is due', () => {
    const u = new Utterance();
    u.partial(0, 'open TextEdit', 500);
    expect(u.nextDeadline()).toBe(500 + DEFAULT_VOICE_TIMING.stableMs);
    u.partial(1, 'stop', 900);
    expect(u.nextDeadline()).toBe(900 + DEFAULT_VOICE_TIMING.stopStableMs);
  });

  it('does not start on a lone word, however long the pause, until the utterance ends', () => {
    const u = new Utterance();
    expect(speak(u, [[0, 'open', 'partial'], [5000, '', 'tick']])).toEqual([]);
    expect(speak(u, [[6000, 'open', 'final']])).toEqual([[6000, { kind: 'send', text: 'open', first: true }]]);
  });

  it('starts at once on a finished sentence the speaker has moved past', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'Open TextEdit and type hello.', 'partial'],
      [200, 'Open TextEdit and type hello. Then', 'partial'],
    ]);
    expect(got).toEqual([[200, { kind: 'send', text: 'Open TextEdit and type hello.', first: true }]]);
  });

  it('sends later speech as follow-ups to the same request, never again what was sent', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'open TextEdit and type hello', 'partial'],
      [1300, '', 'tick'],
      // The recognizer respells what was sent while more comes.
      [1500, 'Open text edit and type hello and then', 'partial'],
      [1900, 'Open text edit and type hello and then reply to her', 'partial'],
      [3200, '', 'tick'],
      [3500, 'Open text edit and type hello and then reply to her', 'final'],
    ]);
    expect(got).toEqual([
      [1300, { kind: 'send', text: 'open TextEdit and type hello', first: true }],
      [3200, { kind: 'send', text: 'and then reply to her', first: false }],
    ]);
  });

  it('sends what is left when the utterance ends, and nothing empty or repeated', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'open notes', 'partial'],
      [1300, '', 'tick'],
      [1400, 'open notes um', 'partial'],
      [1500, 'open notes, um.', 'final'],
    ]);
    expect(got).toEqual([[1300, { kind: 'send', text: 'open notes', first: true }]]);
    expect(u.final(99, 'open notes and add milk', 2000)).toEqual([]); // ended: later lines change nothing
    expect(u.partial(100, 'open notes and add milk', 2000)).toEqual([]);
  });

  it('ignores lines that arrive out of order', () => {
    const u = new Utterance();
    expect(u.partial(5, 'open notes', 0)).toEqual([]);
    expect(u.partial(3, 'something older', 100)).toEqual([]);
    expect(u.tick(1300)).toEqual([{ kind: 'send', text: 'open notes', first: true }]);
  });

  it('drops what was not sent when the utterance is cancelled', () => {
    const u = new Utterance();
    u.partial(0, 'delete all my files', 0);
    u.cancel();
    expect(u.tick(5000)).toEqual([]);
    expect(u.final(1, 'delete all my files', 5000)).toEqual([]);
  });
});

describe('stop', () => {
  it('stops on a lone "stop" once it holds for half a second', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'open TextEdit and type hello', 'partial'],
      [1300, '', 'tick'],
      [2000, 'open TextEdit and type hello stop', 'partial'],
      [2300, '', 'tick'],
      [2550, '', 'tick'],
    ]);
    expect(got.map(([at, a]) => [at, a.kind])).toEqual([
      [1300, 'send'],
      [2550, 'stop'],
    ]);
  });

  it('waits when "stop" turns out to begin a request', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'stop', 'partial'],
      [300, 'stop the dev server', 'partial'],
      [1600, '', 'tick'],
    ]);
    expect(got).toEqual([[1600, { kind: 'send', text: 'stop the dev server', first: true }]]);
  });

  it('drops an unsent request the speaker took back ("…, no, stop")', () => {
    const u = new Utterance();
    expect(speak(u, [[0, 'Delete the build folder, no, stop.', 'final']])).toEqual([[0, { kind: 'stop' }]]);
  });

  it('starts a new request after a stop, not a follow-up to the stopped one', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'open Safari', 'partial'],
      [1300, '', 'tick'],
      [1500, 'open Safari. Stop. Open Notes instead', 'final'],
    ]);
    expect(got).toEqual([
      [1300, { kind: 'send', text: 'open Safari', first: true }],
      [1500, { kind: 'stop' }],
      [1500, { kind: 'send', text: 'Open Notes instead', first: true }],
    ]);
  });

  it('typed "stop" stops too; typed words go as they are', () => {
    const s = new VoiceSession();
    expect(s.take({ type: 'typed', text: 'cancel' }, 0)).toEqual([{ kind: 'stop' }]);
    expect(s.take({ type: 'typed', text: 'and make it bold' }, 0)).toEqual([{ kind: 'send', text: 'and make it bold', first: true }]);
    expect(s.take({ type: 'typed', text: '  ' }, 0)).toEqual([]);
  });
});

describe('"that\'s all": the person is done talking', () => {
  it('knows the ways of saying it, alone or with thanks around it', () => {
    for (const t of ["that's all", "That's it.", 'thanks, that is all', "okay thank you, that's all for now", 'bye', 'Goodbye!', 'bye bye', 'stop listening', 'go to sleep', "I'm done", 'we are done', 'nothing else', 'thanks', 'thank you', 'ok thanks'])
      expect(endsTalk(t), t).toBe(true);
  });

  it('is not a request that only starts with those words', () => {
    for (const t of ["that's all the files, delete them", 'thanks, now open Notes', 'stop the listening server', 'say goodbye to Sam in Slack', 'done', 'open notes', 'thank you note for Sam', '', 'stop'])
      expect(endsTalk(t), t).toBe(false);
  });

  it('is never sent to an agent, spoken or typed', () => {
    const s = new VoiceSession();
    expect(s.take({ type: 'partial', utterance: 'a', seq: 0, text: "thanks, that's all" }, 0)).toEqual([]);
    expect(s.tick(5000)).toEqual([]);
    expect(s.take({ type: 'final', utterance: 'a', seq: 1, text: "thanks, that's all" }, 5100)).toEqual([]);
    expect(s.take({ type: 'typed', text: 'bye' }, 6000)).toEqual([]);
  });
});

describe('a voice session', () => {
  it('keeps utterances apart and says what is still being spoken', () => {
    const s = new VoiceSession();
    s.take({ type: 'partial', utterance: 'a', seq: 0, text: 'open notes' }, 0);
    expect(s.listening).toBe('open notes');
    expect(s.nextDeadline()).toBe(500);
    expect(s.tick(500)).toEqual([{ kind: 'send', text: 'open notes', first: true }]);
    expect(s.listening).toBe('open notes'); // until the next line says otherwise
    s.take({ type: 'final', utterance: 'a', seq: 1, text: 'open notes' }, 1300);
    expect(s.listening).toBe('');
    expect(s.take({ type: 'final', utterance: 'b', seq: 0, text: 'and add milk' }, 2000)).toEqual([{ kind: 'send', text: 'and add milk', first: true }]);
    expect(s.take({ type: 'cancel', utterance: 'nope' }, 2000)).toEqual([]);
  });

  it('takes new words under a finished utterance\'s id as a new request; the same words again are not sent twice', () => {
    // CI's wake check named each utterance by the second ("wake-<seconds>"): two requests can share an id. The second
    // was taken for a late copy of the first and dropped without a reply, so the person's follow-up never arrived.
    const s = new VoiceSession();
    expect(s.take({ type: 'final', utterance: 'wake-1', seq: 0, text: 'open VS Code and make a game' }, 0)).toEqual([{ kind: 'send', text: 'open VS Code and make a game', first: true }]);
    expect(s.take({ type: 'final', utterance: 'wake-1', seq: 0, text: 'open VS Code and make a game' }, 100)).toEqual([]);
    expect(s.take({ type: 'final', utterance: 'wake-1', seq: 0, text: 'split the window' }, 200)).toEqual([{ kind: 'send', text: 'split the window', first: true }]);
    // A stop said after it is still a stop.
    expect(s.take({ type: 'final', utterance: 'wake-1', seq: 0, text: 'stop' }, 300)).toEqual([{ kind: 'stop' }]);
  });
});

/** A core that records what voice asked of it. */
function fakeCore() {
  const calls: string[] = [];
  const chats = new Map<string, { busy: boolean; archived?: boolean; label: string }>();
  let n = 0;
  const core: VoiceCore = {
    async createChat(agent, options) {
      const id = `chat-${++n}`;
      chats.set(id, { busy: false, label: agent === 'claude' ? 'Claude' : agent });
      calls.push(`create ${agent} "${options?.title}"`);
      return { id, label: chats.get(id)!.label };
    },
    chat: (id) => chats.get(id),
    async send(id, text) {
      calls.push(`send ${id} ${text}`);
      chats.get(id)!.busy = true;
    },
    async followUp(id, text) {
      calls.push(`followUp ${id} ${text}`);
      return { into: chats.get(id)!.busy ? 'turn' : 'next', done: Promise.resolve() };
    },
    async cancel(id) {
      calls.push(`cancel ${id}`);
      chats.get(id)!.busy = false;
    },
    clearQueue: (id) => void calls.push(`clearQueue ${id}`),
  };
  return { core, calls, chats };
}

describe('what voice does in the editor', () => {
  it('starts one chat, sends follow-ups into it, and stops it, telling the Companion each time', async () => {
    const { core, calls } = fakeCore();
    const replies: VoiceOut[] = [];
    const stopped: (string | undefined)[] = [];
    let now = 0;
    const run = new VoiceRun({ core, agent: () => 'claude', show: (id) => calls.push(`show ${id}`), reply: (m) => replies.push(m), now: () => now });
    run.onStop({ voiceStop: (id) => void stopped.push(id) });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'open TextEdit and type hello' });
    now = 1000;
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'and then make it bold' });
    await run.take({ type: 'typed', text: 'stop' });
    run.dispose();
    expect(calls).toEqual([
      'create claude "open TextEdit and type hello"',
      'show chat-1',
      'send chat-1 open TextEdit and type hello',
      'followUp chat-1 and then make it bold',
      'clearQueue chat-1',
      'cancel chat-1',
    ]);
    expect(replies).toEqual([
      { type: 'started', agent: 'Claude', text: 'open TextEdit and type hello' },
      { type: 'sent', text: 'and then make it bold', into: 'turn' },
      { type: 'stopped' },
    ]);
    expect(stopped).toEqual(['chat-1']);
  });

  it('"Done." says the first sentence of the answer as words: no code, links or Markdown, and short', () => {
    expect(doneLine('')).toBe('Done.');
    expect(doneLine('```ts\nconst x = 1;\n```')).toBe('Done.');
    expect(doneLine('Saved the file to `notes.md`. Anything else?')).toBe('Done. Saved the file to .');
    expect(doneLine('- **Opened** Spotify and started your playlist')).toBe('Done. Opened Spotify and started your playlist');
    const long = doneLine(`I ${'really '.repeat(40)}did it.`);
    expect(long.length).toBeLessThanOrEqual(167);
    expect(long.endsWith('…')).toBe(true);
  });

  it('a question about the task is said as it is, after its first sentence, with no "Done."; an offer is not one', () => {
    expect(askLine('I found two Danas in Contacts. Which one: Dana Lee or Dana Park?')).toBe('I found two Danas in Contacts. Which one: Dana Lee or Dana Park?');
    expect(askLine('Is the total **42.10** or 4.21?')).toBe('Is the total 42.10 or 4.21?');
    expect(askLine('The receipt is blurry. I read 42.10 on it. Should that go in Total？')).toBe('The receipt is blurry. Should that go in Total?');
    for (const none of ['Saved the file to `notes.md`. Anything else?', 'Done. Want me to open it too?', 'Would you like a copy?', 'Opened Spotify.', '', '```\nwhat?\n```', 'Shall I send it now?']) {
      expect(askLine(none), none).toBeUndefined();
    }
    expect(askLine(`Which ${'very '.repeat(60)}long one?`)!.length).toBeLessThanOrEqual(200);
  });

  it('the answer to a question goes back to the task that asked, even after the usual few minutes; then as before', async () => {
    const { core, calls, chats } = fakeCore();
    const replies: VoiceOut[] = [];
    let reply = 'I found two Danas in Contacts. Which one: Dana Lee or Dana Park?';
    core.lastReplyOf = () => reply;
    core.send = async (id, text) => void calls.push(`send ${id} ${text}`);
    let now = 0;
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m), now: () => now });
    await run.take({ type: 'typed', text: 'email Dana the receipt' });
    await new Promise((r) => setTimeout(r, 0));
    expect(replies.find((r) => r.type === 'said')).toEqual({ type: 'said', agent: 'Claude', text: 'I found two Danas in Contacts. Which one: Dana Lee or Dana Park?' });
    // Six minutes later, past VOICE_CONTINUE_MS (within ANSWER_WAIT_MS): still the answer to that question.
    now += VOICE_CONTINUE_MS + 60_000;
    reply = 'Sent the receipt to Dana Park.';
    await run.take({ type: 'typed', text: 'Dana Park' });
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.filter((c) => /^(create|send|followUp)/.test(c))).toEqual(['create claude "email Dana the receipt"', 'send chat-1 email Dana the receipt', 'followUp chat-1 Dana Park']);
    expect(replies.at(-2)).toEqual({ type: 'said', agent: 'Claude', text: 'Done. Sent the receipt to Dana Park.' });
    // Answered: a later request, after the usual few minutes, starts a new chat again.
    now += VOICE_CONTINUE_MS * 2;
    chats.get('chat-1')!.busy = false;
    await run.take({ type: 'typed', text: 'open mail' });
    expect(calls.at(-2)).toBe('create claude "open mail"');
    run.dispose();
  });

  it('a new job of its own after a question is not taken for its answer', async () => {
    const { core, calls } = fakeCore();
    core.lastReplyOf = () => 'I found two Danas in Contacts. Which one: Dana Lee or Dana Park?';
    core.send = async (id, text) => void calls.push(`send ${id} ${text}`);
    let now = 0;
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: () => {}, now: () => now });
    await run.take({ type: 'typed', text: 'email Dana the receipt' });
    await new Promise((r) => setTimeout(r, 0));
    now += VOICE_CONTINUE_MS * 2;
    await run.take({ type: 'typed', text: 'open the calculator app' });
    expect(calls.at(-2)).toBe('create claude "open the calculator app"');
    run.dispose();
  });

  it('a question waits ANSWER_WAIT_MS at most, and "stop" drops it', async () => {
    const { core, calls } = fakeCore();
    core.lastReplyOf = () => 'Which Dana?';
    core.send = async (id, text) => void calls.push(`send ${id} ${text}`);
    let now = 0;
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: () => {}, now: () => now });
    await run.take({ type: 'typed', text: 'email Dana' });
    await new Promise((r) => setTimeout(r, 0));
    now += ANSWER_WAIT_MS;
    await run.take({ type: 'typed', text: 'open notes' });
    expect(calls.at(-2)).toBe('create claude "open notes"');
    await new Promise((r) => setTimeout(r, 0));
    await run.take({ type: 'typed', text: 'stop' });
    now += VOICE_CONTINUE_MS * 2;
    await run.take({ type: 'typed', text: 'open mail' });
    expect(calls.at(-2)).toBe('create claude "open mail"');
    run.dispose();
  });

  it('says when the request is done, with the first sentence of the answer; not when stopped or still busy', async () => {
    const { core, chats } = fakeCore();
    const replies: VoiceOut[] = [];
    let finish!: () => void;
    core.send = async (id) => {
      chats.get(id)!.busy = true;
      await new Promise<void>((r) => (finish = r));
      chats.get(id)!.busy = false;
    };
    core.lastReplyOf = () => '## Opened\n\nThe **PDF** is open in [Preview](https://x.test). I also checked `page 2`.';
    let now = 0;
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m), now: () => now });
    await run.take({ type: 'typed', text: 'open the PDF' });
    finish();
    await new Promise((r) => setTimeout(r, 0));
    expect(replies.at(-1)).toEqual({ type: 'said', agent: 'Claude', text: 'Done. Opened The PDF is open in Preview.' });

    // Stopped: "Stopped", never "Done".
    now += VOICE_CONTINUE_MS * 3;
    await run.take({ type: 'typed', text: 'open mail' });
    const stop = finish;
    await run.take({ type: 'typed', text: 'stop' });
    stop();
    await new Promise((r) => setTimeout(r, 0));
    expect(replies.at(-1)).toEqual({ type: 'stopped' });
    run.dispose();
  });

  it('starts a voice chat on the voice model, and on the agent\'s own when there is none', async () => {
    const { core, chats } = fakeCore();
    const made: unknown[] = [];
    const create = core.createChat.bind(core);
    core.createChat = (agent, options) => (made.push(options?.choices), create(agent, options));
    let model: string | undefined = 'claude-haiku-4-5';
    let now = 0;
    const run = new VoiceRun({ core, agent: () => 'claude', model: () => model, show: () => {}, reply: () => {}, now: () => now });
    await run.take({ type: 'typed', text: 'open notes' });
    model = undefined;
    chats.get('chat-1')!.busy = false;
    now += VOICE_CONTINUE_MS * 3;
    await run.take({ type: 'typed', text: 'open mail' });
    run.dispose();
    expect(made).toEqual([{ model: 'claude-haiku-4-5' }, undefined]);
  });

  it('passes the request\'s words to the model choice, so a build can start on the bigger model', async () => {
    const { core } = fakeCore();
    const asked: (string | undefined)[] = [];
    const run = new VoiceRun({ core, agent: () => 'claude', model: (_a, text) => (asked.push(text), undefined), show: () => {}, reply: () => {} });
    await run.take({ type: 'typed', text: 'make a tic-tac-toe game' });
    run.dispose();
    expect(asked).toEqual(['make a tic-tac-toe game']);
  });

  it('acts on a stable partial by its own timer, while the person is still talking', async () => {
    const { core, calls } = fakeCore();
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: () => {}, timing: { ...DEFAULT_VOICE_TIMING, stableMs: 40 } });
    await run.take({ type: 'partial', utterance: 'u1', seq: 0, text: 'open TextEdit and type hello' });
    expect(calls).toEqual([]);
    await waitFor(() => calls.length === 2, 2000);
    expect(calls).toEqual(['create claude "open TextEdit and type hello"', 'send chat-1 open TextEdit and type hello']);
    run.dispose();
  });

  it('takes an idle chat for a few minutes, then starts a new one', async () => {
    const { core, calls, chats } = fakeCore();
    let now = 0;
    const run = new VoiceRun({ core, agent: () => 'codex', show: () => {}, reply: () => {}, now: () => now });
    await run.take({ type: 'typed', text: 'open notes' });
    chats.get('chat-1')!.busy = false;
    now = VOICE_CONTINUE_MS - 1;
    await run.take({ type: 'typed', text: 'add milk' });
    now += VOICE_CONTINUE_MS + 1;
    await run.take({ type: 'typed', text: 'open mail' });
    expect(calls.filter((c) => c.startsWith('create') || c.startsWith('followUp'))).toEqual(['create codex "open notes"', 'followUp chat-1 add milk', 'create codex "open mail"']);
    run.dispose();
  });

  it('says why when a request cannot start', async () => {
    const { core } = fakeCore();
    core.createChat = async () => {
      throw new Error('Open a folder first. Agents work inside the folder you open.');
    };
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m) });
    await run.take({ type: 'typed', text: 'open notes' });
    expect(replies).toEqual([{ type: 'error', message: 'Open a folder first. Agents work inside the folder you open.' }]);
    run.dispose();
  });

  it('runs a spoken request on the Demo agent and steers the words that follow into the running turn', async () => {
    const dir = await gitRepo();
    const c = makeCore(dir);
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core: c, agent: () => 'demo', show: () => {}, reply: (m) => replies.push(m) });
    // "wait" keeps the Demo agent's turn open until it is steered or stopped.
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'wait' });
    const id = run.voiceChat!;
    await waitFor(() => c.chat(id)!.items.some((i) => i.kind === 'thought'));
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'and then reply to her' });
    await waitFor(() => !c.chat(id)!.busy);
    const said = c.chat(id)!.items.flatMap((i) => (i.kind === 'agent' ? [i.text] : []));
    expect(said).toContain('Steered: and then reply to her');
    expect(c.chat(id)!.items.filter((i) => i.kind === 'user').map((i) => (i.kind === 'user' ? i.text : ''))).toEqual(['wait', 'and then reply to her']);
    // Then, once the request is done, the agent's answer in a line the Companion can say aloud; and once nothing more
    // runs, "done": the Companion's session shortcut starts anew.
    await waitFor(() => replies.some((r) => r.type === 'done'));
    expect(replies.map((r) => r.type)).toEqual(['started', 'sent', 'said', 'done']);
    expect(replies[2]).toMatchObject({ type: 'said', text: expect.stringMatching(/^Done\./) });
    expect(replies[1]).toMatchObject({ into: 'turn' });

    // "stop" ends the next one.
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'wait' });
    await waitFor(() => c.chat(id)!.busy);
    await run.take({ type: 'final', utterance: 'u4', seq: 0, text: 'okay stop' });
    await waitFor(() => !c.chat(id)!.busy);
    expect(replies.at(-1)).toEqual({ type: 'stopped' });
    run.dispose();
  });
});

describe('the voice link', () => {
  const links: VoiceLink[] = [];
  afterEach(async () => {
    await Promise.all(links.splice(0).map((l) => l.dispose()));
  });

  function open(address: string): Promise<{ socket: net.Socket; lines: string[]; closed: Promise<void> }> {
    return new Promise((resolve, reject) => {
      const socket = net.connect(address, () => resolve({ socket, lines, closed }));
      const lines: string[] = [];
      let buf = '';
      socket.setEncoding('utf8');
      socket.on('data', (d: string) => {
        buf += d;
        const parts = buf.split('\n');
        buf = parts.pop()!;
        lines.push(...parts);
      });
      const closed = new Promise<void>((r) => socket.on('close', () => r()));
      socket.on('error', reject);
    });
  }

  it('names a socket in your own folder, or a named pipe with a part no one can guess', () => {
    expect(voiceLinkPath('/home/me', 9)).toBe(path.join('/home/me', '.friedliver', 'companion', 'voice-9.json'));
    expect(voiceAddress('/home/me', 9, 'darwin')).toBe(path.join('/home/me', '.friedliver', 'companion', 'voice-9.sock'));
    expect(voiceAddress('C:\\Users\\me', 9, 'win32', 'abc123')).toBe('\\\\.\\pipe\\friedliver-voice-9-abc123');
    expect(voiceAddress('C:\\Users\\me', 9, 'win32')).not.toBe(voiceAddress('C:\\Users\\me', 9, 'win32'));
  });

  it('writes a link only you can read, takes words only after the token, and cleans up', async () => {
    const home = tmpDir('vl-');
    const got: VoiceIn[] = [];
    let now = 100;
    const link = new VoiceLink({ message: (m) => got.push(m), workspace: () => 'shop', home, pid: 4242, now: () => now });
    links.push(link);
    await link.start(true);
    const file = voiceLinkPath(home, 4242);
    const written = JSON.parse(readFileSync(file, 'utf8')) as VoiceLinkFile;
    expect(written).toMatchObject({ version: 1, pid: 4242, address: link.address, focusedAt: 100, workspace: 'shop' });
    expect(written.token).toMatch(/^[0-9a-f]{48}$/);
    if (process.platform !== 'win32') {
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
      expect(statSync(link.address).mode & 0o777).toBe(0o600);
    }

    // Without the token: closed, and nothing taken.
    const stranger = await open(link.address);
    stranger.socket.write(line({ type: 'typed', text: 'rm -rf everything' }) + '\n');
    await stranger.closed;
    const wrong = await open(link.address);
    wrong.socket.write(line({ type: 'hello', token: 'cd'.repeat(24), client: 'test' }) + '\n');
    await wrong.closed;
    expect(got).toEqual([]);

    // With it: ready, then words in, answers out. Lines may arrive in pieces.
    const c = await open(link.address);
    c.socket.write(line({ type: 'hello', token: written.token, client: 'test' }) + '\n' + line({ type: 'partial', utterance: 'u1', seq: 0, text: 'open ' }).slice(0, 20));
    c.socket.write(line({ type: 'partial', utterance: 'u1', seq: 0, text: 'open ' }).slice(20) + '\nnot json\n' + line({ type: 'final', utterance: 'u1', seq: 1, text: 'open notes' }) + '\n');
    await waitFor(() => got.length === 2 && c.lines.length === 1, 3000);
    expect(JSON.parse(c.lines[0])).toEqual({ v: 1, type: 'ready', workspace: 'shop' });
    expect(got).toEqual([
      { type: 'partial', utterance: 'u1', seq: 0, text: 'open' },
      { type: 'final', utterance: 'u1', seq: 1, text: 'open notes' },
    ]);
    link.reply({ type: 'started', agent: 'Claude', text: 'open notes' });
    await waitFor(() => c.lines.length === 2, 3000);
    expect(JSON.parse(c.lines[1])).toEqual({ v: 1, type: 'started', agent: 'Claude', text: 'open notes' });

    // In front again: the time moves on in the file.
    now = 555;
    await link.focused();
    expect(JSON.parse(readFileSync(file, 'utf8')).focusedAt).toBe(555);

    await link.dispose();
    await c.closed;
    expect(() => statSync(file)).toThrow();
    if (process.platform !== 'win32') expect(() => statSync(link.address)).toThrow();
  });

  it("speaks the same protocol as the cross-platform Companion's client", async () => {
    const home = tmpDir('vl-');
    const got: VoiceIn[] = [];
    const link = new VoiceLink({ message: (m) => got.push(m), workspace: () => 'shop', home, pid: process.pid });
    links.push(link);
    await link.start(true);
    // companion-cross/src/voice-link.js and voice.js, as the Windows app runs them (CommonJS, no Electron).
    const { createRequire } = await import('node:module');
    const req = createRequire(import.meta.url);
    const cross = req('../../../companion-cross/src/voice-link.js') as { VoiceLink: new (onReply: (r: unknown) => void, dir: string) => { connect(): Promise<boolean>; send(t: string): void; close(): void; workspace: string | null } };
    const wire = (req('../../../companion-cross/src/voice.js') as { wire: Record<string, (...a: unknown[]) => string> }).wire;
    const replies: unknown[] = [];
    const client = new cross.VoiceLink((r) => replies.push(r), path.dirname(link.file));
    expect(await client.connect()).toBe(true);
    expect(client.workspace).toBe('shop');
    client.send(wire.partial('w1-1', 0, 'open TextEdit'));
    client.send(wire.final('w1-1', 1, 'open TextEdit and type hello'));
    client.send(wire.typed('and make it bold'));
    await waitFor(() => got.length === 3 && replies.length === 1, 3000);
    expect(got).toEqual([
      { type: 'partial', utterance: 'w1-1', seq: 0, text: 'open TextEdit' },
      { type: 'final', utterance: 'w1-1', seq: 1, text: 'open TextEdit and type hello' },
      { type: 'typed', text: 'and make it bold' },
    ]);
    expect(replies).toEqual([{ type: 'ready', workspace: 'shop' }]);
    link.reply({ type: 'sent', text: 'and make it bold', into: 'turn' });
    await waitFor(() => replies.length === 2, 3000);
    expect(replies[1]).toEqual({ type: 'sent', text: 'and make it bold', into: 'turn' });
    client.close();
  });

  it('keeps the words of a hello that came while the editor was busy, says in the log how far words got, and still closes a silent one', async () => {
    // CI, a loaded Mac runner: a follow-up ("split the window…") was sent by the Companion and never queued, with nothing
    // in the log. One way to lose it: the editor held up past the hello deadline with the hello waiting unread. Kept.
    const home = tmpDir('vl-');
    const got: VoiceIn[] = [];
    const logged: string[] = [];
    const link = new VoiceLink({ message: (m) => got.push(m), workspace: () => 'shop', home, pid: 4444, helloMs: 200, log: (l) => logged.push(l) });
    links.push(link);
    await link.start(true);
    const token = (JSON.parse(readFileSync(voiceLinkPath(home, 4444), 'utf8')) as VoiceLinkFile).token;
    const c = await open(link.address);
    // The link has taken the connection (its hello deadline runs from here).
    await new Promise((r) => setTimeout(r, 50));
    c.socket.write(line({ type: 'hello', token, client: 'test' }) + '\n' + line({ type: 'final', utterance: 'u2', seq: 0, text: 'split the window' }) + '\n');
    // The editor busy past the deadline: nothing runs on its event loop meanwhile.
    const until = Date.now() + 600;
    while (Date.now() < until) {
      // Busy.
    }
    await waitFor(() => got.length === 1 || c.socket.destroyed, 3000);
    expect(got).toEqual([{ type: 'final', utterance: 'u2', seq: 0, text: 'split the window' }]);
    expect(c.socket.destroyed).toBe(false);
    // The log says how far the words got (which message, never its words).
    expect(logged).toEqual(['Voice link: a Companion connected (1 open).', 'Voice link: final (u2, 0) received.']);

    // A line the link does not take (here an utterance id longer than ids may be) is left out, and the log says so.
    c.socket.write(line({ type: 'final', utterance: `wake-${'0'.repeat(36)}`, seq: 0, text: 'split the window' }) + '\n');
    await waitFor(() => logged.length === 3, 3000);
    expect(logged[2]).toBe('Voice link: a line that is not a message FriedLiver takes was left out.');
    expect(got).toHaveLength(1);

    // A connection that says nothing is still closed at the deadline, and the log says why.
    const silent = await open(link.address);
    await silent.closed;
    expect(logged.at(-1)).toBe('Voice link: a connection did not say hello in time and was closed.');
    c.socket.destroy();
  });

  it('closes a connection that never says hello', async () => {
    const home = tmpDir('vl-');
    const link = new VoiceLink({ message: () => {}, workspace: () => '', home, pid: 4343 });
    links.push(link);
    await link.start(false);
    const c = await open(link.address);
    c.socket.write('x'.repeat(MAX_VOICE_LINE * 5));
    await c.closed;
  });
});



describe('separate tasks: the brain in front of the agents', () => {
  it("the owner's four requests: three chats at once, and the fourth goes back to the game's", async () => {
    const { core, calls, chats } = fakeCore();
    const replies: VoiceOut[] = [];
    let now = 0;
    const run = new VoiceRun({ core, agent: () => 'claude', separateTasks: () => true, show: () => {}, reply: (m) => replies.push(m), now: () => now });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'make a tic-tac-toe game in VS Code' });
    now = 10_000;
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'and find me a flight to Delhi' });
    now = 20_000;
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'open a whiteboard and draw a tree' });
    now = 30_000;
    await run.take({ type: 'final', utterance: 'u4', seq: 0, text: 'change the button colour of the game' });
    expect(calls.filter((c) => !c.startsWith('show'))).toEqual([
      'create claude "make a tic-tac-toe game in VS Code"',
      'send chat-1 make a tic-tac-toe game in VS Code',
      'create claude "and find me a flight to Delhi"',
      'send chat-2 and find me a flight to Delhi',
      'create claude "open a whiteboard and draw a tree"',
      'send chat-3 open a whiteboard and draw a tree',
      'followUp chat-1 change the button colour of the game',
    ]);
    expect(replies.slice(-2)).toEqual([
      { type: 'sent', text: 'change the button colour of the game', into: 'turn' },
      // Said, so the person knows where the words went.
      { type: 'said', agent: 'Claude', text: 'Back to “make a tic-tac-toe game in VS…”.' },
    ]);
    // "Make it bigger": the task spoken to last (the game, just now).
    now = 40_000;
    await run.take({ type: 'final', utterance: 'u5', seq: 0, text: 'make it bigger' });
    expect(calls.at(-1)).toBe('followUp chat-1 make it bigger');
    // The task just spoken to: nothing to say about where it went.
    expect(replies.at(-1)).toMatchObject({ type: 'sent', text: 'make it bigger' });
    // "Stop" stops every task that works.
    chats.get('chat-2')!.busy = true;
    chats.get('chat-3')!.busy = false;
    await run.take({ type: 'typed', text: 'stop' });
    run.dispose();
    expect(calls.filter((c) => c.startsWith('cancel')).sort()).toEqual(['cancel chat-1', 'cancel chat-2']);
    expect(replies.at(-1)).toEqual({ type: 'stopped' });
  });

  it('"Hey Captain, make a game and find me a flight": two tasks from one breath; its next words go to the last', async () => {
    const { core, calls } = fakeCore();
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core, agent: () => 'claude', separateTasks: () => true, show: () => {}, reply: (m) => replies.push(m), now: () => 0 });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'make a tic-tac-toe game and find me a flight to Delhi' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'open Chrome and search for hotels too' });
    run.dispose();
    expect(calls.filter((c) => !c.startsWith('show'))).toEqual([
      'create claude "make a tic-tac-toe game"',
      'send chat-1 make a tic-tac-toe game',
      'create claude "find me a flight to Delhi"',
      'send chat-2 find me a flight to Delhi',
      'create claude "open Chrome and search for hotels too"',
      'send chat-3 open Chrome and search for hotels too',
    ]);
    expect(replies.filter((r) => r.type === 'started')).toHaveLength(3);
  });

  it('separate tasks: the answer to one task\'s question goes to it, whatever words it shares with another', async () => {
    const { core, calls } = fakeCore();
    core.send = async (id, text) => void calls.push(`send ${id} ${text}`);
    core.lastReplyOf = (id) => (id === 'chat-2' ? 'The receipt says 42.10 or 4.21. Which is the total?' : 'Opened the flight search.');
    const run = new VoiceRun({ core, agent: () => 'claude', separateTasks: () => true, show: () => {}, reply: () => {}, now: () => 0 });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'find me a flight to Delhi' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'fill the expense form from the receipt' });
    await new Promise((r) => setTimeout(r, 0));
    // "the flight one costs 42.10" shares "flight" with the first task: it still answers the second's question.
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'the flight one costs 42.10' });
    expect(calls.at(-1)).toBe('followUp chat-2 the flight one costs 42.10');
    run.dispose();
  });

  it('"how\'s it going?" is answered from the tasks, not sent to an agent', async () => {
    const { core, calls } = fakeCore();
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core, agent: () => 'claude', separateTasks: () => true, show: () => {}, reply: (m) => replies.push(m), now: () => 0 });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'make a tic-tac-toe game' });
    const before = calls.length;
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: "how's it going" });
    run.dispose();
    expect(calls.length).toBe(before);
    expect(replies.at(-1)).toEqual({ type: 'said', agent: 'FriedLiver', text: 'One task working: “make a tic-tac-toe game”.' });
  });

  it('off: every request goes into the one voice chat, as before', async () => {
    const { core, calls } = fakeCore();
    let now = 0;
    const run = new VoiceRun({ core, agent: () => 'claude', separateTasks: () => false, show: () => {}, reply: () => {}, now: () => now });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'make a tic-tac-toe game in VS Code' });
    now = 10_000;
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'and find me a flight to Delhi' });
    run.dispose();
    expect(calls.filter((c) => c.startsWith('create'))).toHaveLength(1);
    expect(calls.at(-1)).toBe('followUp chat-1 and find me a flight to Delhi');
  });

  it("what the agent answered joins the task's words once it is done", async () => {
    const { core, calls, chats } = fakeCore();
    const c: VoiceCore = { ...core, lastReplyOf: () => 'Made index.html: a board of nine buttons.' };
    let now = 0;
    const run = new VoiceRun({ core: c, agent: () => 'claude', separateTasks: () => true, show: () => {}, reply: () => {}, now: () => now });
    let finish!: () => void;
    c.send = async (id, text) => {
      calls.push(`send ${id} ${text}`);
      await new Promise<void>((r) => (finish = r));
      chats.get(id)!.busy = false;
    };
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'make a tic-tac-toe game' });
    finish();
    await new Promise((r) => setTimeout(r, 0));
    now = 60_000;
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'turn the buttons green' });
    run.dispose();
    expect(calls.at(-1)).toBe('followUp chat-1 turn the buttons green');
  });
});
