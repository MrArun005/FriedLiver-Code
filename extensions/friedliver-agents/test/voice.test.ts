// Voice from the Companion: the messages it sends, when spoken words start a request, follow it up or stop it,
// the editor's side of the link (a real socket), and a whole spoken request run against the Demo agent.
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VoiceLink, voiceAddress, voiceLinkPath, type VoiceLinkFile } from '../src/host/voiceLink';
import { ANSWER_WAIT_MS, VOICE_CONTINUE_MS, VoiceRun, wantsNewChat, type VoiceCore } from '../src/host/voiceRun';
import {
  DEFAULT_VOICE_TIMING,
  HOLD_MAX_MS,
  MAX_VOICE_LINE,
  MAX_VOICE_TEXT,
  UNFINISHED_WORDS,
  Utterance,
  VoiceSession,
  cleanSpoken,
  continuesThought,
  askLine,
  doneLine,
  leftUndone,
  isSpokenYes,
  endsTalk,
  encodeVoice,
  isNoise,
  isStopPhrase,
  isUnfinished,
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
    // An id to answer `got` with: kept when it is one; a bad one is left out and the words still go.
    expect(parseVoiceMessage(line({ type: 'typed', text: 'x', id: 't0a1b2' }))).toEqual({ type: 'typed', text: 'x', id: 't0a1b2' });
    expect(parseVoiceMessage(line({ type: 'typed', text: 'x', id: 'no id!' }))).toEqual({ type: 'typed', text: 'x' });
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
  // Before: a partial holding still for half a second was sent, so a one-second pause in "Hi, please open… YouTube…"
  // sent "Hi please open" on its own. Now words holding still in a pause wait for the utterance's final.
  it('does not start on words holding still in a pause, however long; the final starts it', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'open', 'partial'],
      [300, 'open TextEdit', 'partial'],
      [700, 'open TextEdit and type', 'partial'],
      [1000, 'open TextEdit and type hello', 'partial'],
      [1500, '', 'tick'],
      [4000, '', 'tick'],
    ]);
    expect(got).toEqual([]);
    expect(u.final(99, 'open TextEdit and type hello', 4200)).toEqual([{ kind: 'send', text: 'open TextEdit and type hello', first: true }]);
    expect(u.nextDeadline()).toBeUndefined(); // nothing left to wait for
  });

  it('says when the next check is due: only for a "stop" holding still', () => {
    const u = new Utterance();
    u.partial(0, 'open TextEdit', 500);
    expect(u.nextDeadline()).toBeUndefined();
    u.partial(1, 'stop', 900);
    expect(u.nextDeadline()).toBe(900 + DEFAULT_VOICE_TIMING.stopStableMs);
    u.partial(2, 'Open TextEdit. Stop', 1000);
    expect(u.nextDeadline()).toBe(1000 + DEFAULT_VOICE_TIMING.stopStableMs);
  });

  it('does not send a sentence that stops mid-thought, even when the speaker went on', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'Hi, please open.', 'partial'],
      [400, 'Hi, please open. YouTube.', 'partial'],
      [900, 'Hi, please open. YouTube. Sidemen channel.', 'partial'],
      [3000, '', 'tick'],
    ]);
    // "Hi, please open. YouTube." is a finished sentence moved past: it goes, with all before it.
    expect(got).toEqual([[900, { kind: 'send', text: 'Hi, please open. YouTube.', first: true }]]);
    expect(u.final(99, 'Hi, please open. YouTube. Sidemen channel, the most popular video.', 1500)).toEqual([{ kind: 'send', text: 'Sidemen channel, the most popular video.', first: false }]);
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
      [0, 'Open TextEdit and type hello.', 'partial'],
      [1300, '', 'tick'],
      // The speaker went on: the finished sentence goes. Then the recognizer respells what was sent while more comes.
      [1500, 'Open TextEdit and type hello. And then', 'partial'],
      [1900, 'Open text edit and type hello. And then reply to her', 'partial'],
      [3200, '', 'tick'],
      [3500, 'Open text edit and type hello. And then reply to her.', 'final'],
    ]);
    expect(got).toEqual([
      [1500, { kind: 'send', text: 'Open TextEdit and type hello.', first: true }],
      [3500, { kind: 'send', text: 'And then reply to her.', first: false }],
    ]);
  });

  it('sends what is left when the utterance ends, and nothing empty or repeated', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'Open notes.', 'partial'],
      [1300, '', 'tick'],
      [1400, 'Open notes. Um', 'partial'],
      [1500, 'Open notes. Um.', 'final'],
    ]);
    expect(got).toEqual([[1400, { kind: 'send', text: 'Open notes.', first: true }]]);
    expect(u.final(99, 'open notes and add milk', 2000)).toEqual([]); // ended: later lines change nothing
    expect(u.partial(100, 'open notes and add milk', 2000)).toEqual([]);
  });

  it('ignores lines that arrive out of order', () => {
    const u = new Utterance();
    expect(u.partial(5, 'open notes', 0)).toEqual([]);
    expect(u.partial(3, 'something older', 100)).toEqual([]);
    expect(u.final(4, 'older still', 200)).toEqual([]);
    expect(u.final(6, 'open notes', 1300)).toEqual([{ kind: 'send', text: 'open notes', first: true }]);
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
      [0, 'Open TextEdit and type hello.', 'partial'],
      [1300, '', 'tick'],
      [2000, 'Open TextEdit and type hello. Stop', 'partial'],
      [2300, '', 'tick'],
      [2550, '', 'tick'],
    ]);
    expect(got.map(([at, a]) => [at, a.kind])).toEqual([
      [2000, 'send'],
      [2550, 'stop'],
    ]);
  });

  it('stops on "stop" alone at once at the final, and half a second into a pause', () => {
    expect(speak(new Utterance(), [[0, 'Stop.', 'final']])).toEqual([[0, { kind: 'stop' }]]);
    expect(speak(new Utterance(), [[0, 'stop', 'partial'], [400, '', 'tick'], [500, '', 'tick']])).toEqual([[500, { kind: 'stop' }]]);
  });

  it('waits when "stop" turns out to begin a request', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'stop', 'partial'],
      [300, 'stop the dev server', 'partial'],
      [1600, '', 'tick'],
      [1800, 'stop the dev server', 'final'],
    ]);
    expect(got).toEqual([[1800, { kind: 'send', text: 'stop the dev server', first: true }]]);
  });

  it('drops an unsent request the speaker took back ("…, no, stop")', () => {
    const u = new Utterance();
    expect(speak(u, [[0, 'Delete the build folder, no, stop.', 'final']])).toEqual([[0, { kind: 'stop' }]]);
  });

  it('starts a new request after a stop, not a follow-up to the stopped one', () => {
    const u = new Utterance();
    const got = speak(u, [
      [0, 'Open Safari. And', 'partial'],
      [1500, 'Open Safari. Stop. Open Notes instead', 'final'],
    ]);
    expect(got).toEqual([
      [0, { kind: 'send', text: 'Open Safari.', first: true }],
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

/** No wait after a final: for tests about where words go, not about joining a request said with a pause. */
const AT_ONCE = { ...DEFAULT_VOICE_TIMING, unfinishedMs: 0, continueMs: 0 };

describe('a voice session', () => {
  it('keeps utterances apart and says what is still being spoken, and a request waiting for more', () => {
    const s = new VoiceSession();
    s.take({ type: 'partial', utterance: 'a', seq: 0, text: 'open notes' }, 0);
    expect(s.listening).toBe('open notes');
    expect(s.nextDeadline()).toBeUndefined();
    expect(s.tick(5000)).toEqual([]);
    // The final: it waits a moment in case the next words go on with it, and shows meanwhile.
    expect(s.take({ type: 'final', utterance: 'a', seq: 1, text: 'open notes' }, 5000)).toEqual([]);
    expect(s.listening).toBe('open notes');
    expect(s.nextDeadline()).toBe(5000 + DEFAULT_VOICE_TIMING.continueMs);
    expect(s.tick(6499)).toEqual([]);
    expect(s.tick(6500)).toEqual([{ kind: 'send', text: 'open notes', first: true }]);
    expect(s.listening).toBe('');
    expect(s.nextDeadline()).toBeUndefined();
    expect(s.take({ type: 'final', utterance: 'b', seq: 0, text: 'Add milk.' }, 8000)).toEqual([]);
    expect(s.tick(9500)).toEqual([{ kind: 'send', text: 'Add milk.', first: true }]);
    expect(s.take({ type: 'cancel', utterance: 'nope' }, 9500)).toEqual([]);
  });

  it('takes new words under a finished utterance\'s id as a new request; the same words again are not sent twice', () => {
    // CI's wake check named each utterance by the second ("wake-<seconds>"): two requests can share an id. The second
    // was taken for a late copy of the first and dropped without a reply, so the person's follow-up never arrived.
    const s = new VoiceSession(AT_ONCE);
    expect(s.take({ type: 'final', utterance: 'wake-1', seq: 0, text: 'open VS Code and make a game' }, 0)).toEqual([{ kind: 'send', text: 'open VS Code and make a game', first: true }]);
    expect(s.take({ type: 'final', utterance: 'wake-1', seq: 0, text: 'open VS Code and make a game' }, 100)).toEqual([]);
    expect(s.take({ type: 'final', utterance: 'wake-1', seq: 0, text: 'split the window' }, 200)).toEqual([{ kind: 'send', text: 'split the window', first: true }]);
    // A stop said after it is still a stop.
    expect(s.take({ type: 'final', utterance: 'wake-1', seq: 0, text: 'stop' }, 300)).toEqual([{ kind: 'stop' }]);
  });
});

describe('an unfinished thought', () => {
  it('is the same list of words the Companions read', () => {
    // companion-cross/src/unfinished.js reads exactly these (compared below); its test/run.js pins the same string.
    expect(UNFINISHED_WORDS.join(' ')).toBe(
      'a an the to of for on in at with by from into onto about and or but so then my your his her their our its this that these those some any is are was were be can could would will should please open search find play show type go get watch like um uh er hmm hi hey okay ok most more very just also',
    );
    const cross = createRequire(import.meta.url)('../../../companion-cross/src/unfinished.js') as { UNFINISHED_WORDS: string[]; isUnfinished(t: string): boolean; continuesThought(t: string): boolean };
    expect(cross.UNFINISHED_WORDS).toEqual(UNFINISHED_WORDS);
    for (const t of SAMPLES) {
      expect(cross.isUnfinished(t), t).toBe(isUnfinished(t));
      expect(cross.continuesThought(t), t).toBe(continuesThought(t));
    }
  });

  it('stops mid-thought: nothing, one word without its full stop, or a last word more must follow', () => {
    for (const t of ['', '  ', '...', 'YouTube', 'Hi, please open', 'Hi please open.', 'Hi, please open…', 'find the', 'Search for', 'go to the', 'open YouTube and', 'Play the most', 'Okay.', 'hmm', 'show me (the', 'I want to watch “the', 'In the South region, last quarter,']) {
      expect(isUnfinished(t), t).toBe(true);
    }
    for (const t of ['YouTube.', 'Open YouTube', 'Open YouTube.', 'the Sidemen channel', 'most popular video', 'Stop!', 'Which one?', 'open notes;', 'Open the file']) {
      expect(isUnfinished(t), t).toBe(false);
    }
  });

  it('goes on from what came before when it starts with a lowercase word from the list', () => {
    for (const t of ['and then play it', 'then the most popular', 'the Sidemen channel', 'most popular video', 'on YouTube', 'with subtitles']) expect(continuesThought(t), t).toBe(true);
    for (const t of ['And then play it', 'The Sidemen channel', 'Sidemen channel', 'youtube', 'stop', '', 'scroll down']) expect(continuesThought(t), t).toBe(false);
  });
});

const SAMPLES = ['', 'YouTube', 'YouTube.', 'Hi, please open', 'Hi please open.', 'Open YouTube.', 'and then', 'The most', 'most popular video', 'open notes;', 'find “the', 'Okay.', 'In the South region, last quarter,', 'last quarter,”'];

describe('a request said with pauses: one request', () => {
  const final = (utterance: string, text: string, extra: object = {}): VoiceIn => ({ type: 'final', utterance, seq: 99, text, ...extra });
  const partial = (utterance: string, seq: number, text: string): VoiceIn => ({ type: 'partial', utterance, seq, text });

  it('"Hi please open" … "YouTube Sidemen channel most popular video": joined, sent once', () => {
    const s = new VoiceSession();
    expect(s.take(final('u1', 'Hi please open'), 0)).toEqual([]);
    expect(s.listening).toBe('Hi please open');
    expect(s.nextDeadline()).toBe(DEFAULT_VOICE_TIMING.unfinishedMs);
    // The next words come 1.5 s later, in an utterance of their own.
    expect(s.take(partial('u2', 0, 'YouTube Sidemen'), 1500)).toEqual([]);
    expect(s.listening).toBe('Hi please open YouTube Sidemen');
    expect(s.take(final('u2', 'YouTube Sidemen channel most popular video'), 2500)).toEqual([]);
    // Joined and weighed again: finished, so only the short wait for words that go on from it.
    expect(s.listening).toBe('Hi please open YouTube Sidemen channel most popular video');
    expect(s.tick(2500 + DEFAULT_VOICE_TIMING.continueMs - 1)).toEqual([]);
    expect(s.tick(2500 + DEFAULT_VOICE_TIMING.continueMs)).toEqual([{ kind: 'send', text: 'Hi please open YouTube Sidemen channel most popular video', first: true }]);
    expect(s.listening).toBe('');
  });

  it('joins a recognizer\'s full stop away and weighs the whole again; an unfinished whole waits again', () => {
    const s = new VoiceSession();
    s.take(final('u1', 'Hi, please open.'), 0);
    expect(s.take(final('u2', 'YouTube and'), 2000)).toEqual([]);
    expect(s.listening).toBe('Hi, please open YouTube and');
    expect(s.nextDeadline()).toBe(2000 + DEFAULT_VOICE_TIMING.unfinishedMs);
    s.take(final('u3', 'the Sidemen channel.'), 3000);
    expect(s.tick(3000 + DEFAULT_VOICE_TIMING.continueMs)).toEqual([{ kind: 'send', text: 'Hi, please open YouTube and the Sidemen channel.', first: true }]);
  });

  it('"In the South region, last quarter," … "which product had the lowest margin?": a comma at the end waits for the rest', () => {
    // A Linux run: the speaker paused after "quarter," and the rest came as an utterance of its own.
    const s = new VoiceSession();
    expect(s.take(final('u1', 'In the South region, last quarter,'), 0)).toEqual([]);
    expect(s.nextDeadline()).toBe(DEFAULT_VOICE_TIMING.unfinishedMs);
    expect(s.take(final('u2', 'Which product had the lowest margin?'), 2000)).toEqual([]);
    expect(s.tick(2000 + DEFAULT_VOICE_TIMING.continueMs)).toEqual([{ kind: 'send', text: 'In the South region, last quarter Which product had the lowest margin?', first: true }]);
  });

  it('sends an unfinished request alone once nothing more comes in 2.5 s', () => {
    const s = new VoiceSession();
    expect(s.take(final('u1', 'open the'), 0)).toEqual([]);
    expect(s.tick(2499)).toEqual([]);
    expect(s.tick(2500)).toEqual([{ kind: 'send', text: 'open the', first: true }]);
  });

  it('joins words that go on from a finished request in 1.5 s; other words send it at once and wait their turn', () => {
    const s = new VoiceSession();
    s.take(final('u1', 'Open the Sidemen channel.'), 0);
    expect(s.take(final('u2', 'and play the most popular video.'), 1200)).toEqual([]);
    expect(s.tick(1200 + DEFAULT_VOICE_TIMING.continueMs)).toEqual([{ kind: 'send', text: 'Open the Sidemen channel. and play the most popular video.', first: true }]);

    s.take(final('u3', 'Open Notepad.'), 10_000);
    // A new request of its own: what was held goes now, before it.
    expect(s.take(partial('u4', 0, 'Make a game'), 10_400)).toEqual([{ kind: 'send', text: 'Open Notepad.', first: true }]);
    expect(s.listening).toBe('Make a game');
    expect(s.take(final('u4', 'Make a game.'), 11_000)).toEqual([]);
    expect(s.tick(12_500)).toEqual([{ kind: 'send', text: 'Make a game.', first: true }]);
  });

  it('waits for the rest while it is still being said, past the 2.5 s', () => {
    const s = new VoiceSession();
    s.take(final('u1', 'Hi, please open'), 0);
    s.take(partial('u2', 0, 'YouTube'), 2000);
    expect(s.tick(2600)).toEqual([]);
    s.take(partial('u2', 1, 'YouTube, the Sidemen channel'), 5000);
    expect(s.tick(8000)).toEqual([]);
    expect(s.take(final('u2', 'YouTube, the Sidemen channel, the most popular video.'), 9000)).toEqual([]);
    expect(s.tick(10_500)).toEqual([{ kind: 'send', text: 'Hi, please open YouTube, the Sidemen channel, the most popular video.', first: true }]);
    // However long the rest takes, not forever.
    s.take(final('u3', 'find the'), 20_000);
    s.take(partial('u4', 0, 'best'), 21_000);
    expect(s.tick(20_000 + HOLD_MAX_MS)).toEqual([{ kind: 'send', text: 'find the', first: true }]);
  });

  it('a stop drops what is held: spoken, typed, or the shortcut; nothing of it is sent later', () => {
    for (const stop of [final('u2', 'Stop.'), { type: 'typed', text: 'cancel' } as VoiceIn, { type: 'stop' } as VoiceIn]) {
      const s = new VoiceSession();
      s.take(final('u1', 'delete the'), 0);
      expect(s.take(stop, 1000)).toEqual([{ kind: 'stop' }]);
      expect(s.tick(60_000)).toEqual([]);
      expect(s.listening).toBe('');
    }
    // "stop" said as a partial: the held request waits for it, then is dropped.
    const s = new VoiceSession();
    s.take(final('u1', 'Delete the build folder.'), 0);
    expect(s.take(partial('u2', 0, 'stop'), 500)).toEqual([]);
    expect(s.tick(1000)).toEqual([{ kind: 'stop' }]);
    expect(s.tick(5000)).toEqual([]);
  });

  it('typed words send what is held first; words dropped by the Companion send it as it is', () => {
    const s = new VoiceSession();
    s.take(final('u1', 'Open Notes.'), 0);
    expect(s.take({ type: 'typed', text: 'and make it bold' }, 100)).toEqual([
      { kind: 'send', text: 'Open Notes.', first: true },
      { kind: 'send', text: 'and make it bold', first: true },
    ]);
    s.take(final('u2', 'please open'), 1000);
    s.take(partial('u3', 0, 'that no one'), 1500);
    expect(s.take({ type: 'cancel', utterance: 'u3' }, 1800)).toEqual([{ kind: 'send', text: 'please open', first: true }]);
  });

  it('keeps the first utterance\'s named agent and task for the joined request and what follows it', () => {
    const s = new VoiceSession();
    expect(s.takeFor(final('u1', 'Hey Pilot, work on the', { to: 'Pilot' }), 0)).toEqual([]);
    expect(s.takeFor(partial('u2', 0, 'API tests'), 500)).toEqual([]);
    // A finished sentence of the joined words, moved past while the second utterance goes on: it goes, as the first's.
    expect(s.takeFor(partial('u2', 1, 'API tests. And then'), 600)).toEqual([{ kind: 'send', text: 'Hey Pilot, work on the API tests.', first: true, utterance: 'u1', to: 'Pilot' }]);
    expect(s.takeFor(final('u2', 'API tests. And then run them.'), 900)).toEqual([]);
    // The rest goes where the first went (its named agent, its task), as a follow-up.
    expect(s.tickFor(900 + DEFAULT_VOICE_TIMING.continueMs)).toEqual([{ kind: 'send', text: 'And then run them.', first: false, utterance: 'u1' }]);
  });

  it('a finished request does not wait again for quiet the Companion already heard', () => {
    const s = new VoiceSession();
    // The last word 900 ms ago: 300 ms more; long ago: at once. Without `ago` (an older Companion): as before.
    expect(s.takeFor({ ...final('u1', 'Open the budget sheet.'), ago: 900 } as VoiceIn, 0)).toEqual([]);
    expect(s.tick(299)).toEqual([]);
    expect(s.tick(300)).toEqual([{ kind: 'send', text: 'Open the budget sheet.', first: true }]);
    expect(s.take({ ...final('u2', 'Add a total.'), ago: 1500 } as VoiceIn, 1000)).toEqual([{ kind: 'send', text: 'Add a total.', first: true }]);
    expect(s.take(final('u3', 'Make it bold.'), 2000)).toEqual([]);
    expect(s.tick(2000 + DEFAULT_VOICE_TIMING.continueMs - 1)).toEqual([]);
    // One that stops mid-thought waits as long as ever.
    const t = new VoiceSession();
    t.take({ ...final('u1', 'Hi, please open'), ago: 3200 } as VoiceIn, 0);
    expect(t.tick(DEFAULT_VOICE_TIMING.unfinishedMs - 1)).toEqual([]);
  });

  it('waits for the words of a person who has begun to speak on; not when they were for nobody', () => {
    const s = new VoiceSession();
    s.take({ ...final('u1', 'Open the budget sheet.'), ago: 900 } as VoiceIn, 0);
    expect(s.take({ type: 'speaking', utterance: 'u2' }, 200)).toEqual([]);
    expect(s.tick(3000)).toEqual([]);
    expect(s.take(final('u2', 'and then add a total'), 3500)).toEqual([]);
    expect(s.tick(3500 + DEFAULT_VOICE_TIMING.continueMs)).toEqual([{ kind: 'send', text: 'Open the budget sheet. and then add a total', first: true }]);
    s.take({ ...final('u3', 'Make it bold.'), ago: 900 } as VoiceIn, 10_000);
    s.take({ type: 'speaking', utterance: 'u4' }, 10_100);
    expect(s.take({ type: 'cancel', utterance: 'u4' }, 10_900)).toEqual([{ kind: 'send', text: 'Make it bold.', first: true }]);
    // Nothing waiting: it is nothing.
    expect(s.take({ type: 'speaking', utterance: 'u5' }, 11_000)).toEqual([]);
  });

  it('a reused utterance id does not lose what is held', () => {
    const s = new VoiceSession();
    s.take(final('wake-1', 'Open VS Code and make a game.'), 0);
    expect(s.take(final('wake-1', 'Split the window.'), 200)).toEqual([{ kind: 'send', text: 'Open VS Code and make a game.', first: true }]);
    expect(s.tick(1700)).toEqual([{ kind: 'send', text: 'Split the window.', first: true }]);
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
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: (id) => calls.push(`show ${id}`), reply: (m) => replies.push(m), now: () => now });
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
    expect(doneLine('Done.')).toBe('Done.');
    expect(doneLine('```ts\nconst x = 1;\n```')).toBe('Done.');
    expect(doneLine('Saved the file to `notes.md`. Anything else?')).toBe('Done. Saved the file to .');
    expect(doneLine('- **Opened** Spotify and started your playlist')).toBe('Done. Opened Spotify and started your playlist');
    const long = doneLine(`I ${'really '.repeat(40)}did it.`);
    expect(long.length).toBeLessThanOrEqual(167);
    expect(long.endsWith('…')).toBe(true);
  });

  it.each([
    ["I couldn't set the lamp. The page's swatches are plain divs.", "I couldn't set the lamp."],
    ['The bill is not paid. My last step did not work.', 'The bill is not paid.'],
    ["Understood. I won't try Save order again.", "I won't try Save order again."],
    ["The draft is saved with the invoice's details. I did not submit it.", "The draft is saved with the invoice's details. I did not submit it."],
    ["I've written it in the message box. It is in the Dan Reeves chat. I haven't pressed Send.", "I've written it in the message box. I haven't pressed Send."],
    ['FriedLiver stopped the last step.', 'FriedLiver stopped the last step.'],
    ['No he podido guardar la nota.', 'No he podido guardar la nota.'],
    ['Die Lampe konnte nicht eingeschaltet werden.', 'Die Lampe konnte nicht eingeschaltet werden.'],
    ['予約できませんでした。', '予約できませんでした。'],
  ])('what was not done is never said after "Done.": %s', (reply, said) => {
    expect(doneLine(reply)).toBe(said);
  });

  it('what was done still is', () => {
    for (const s of ['Saved the note as party.txt.', 'I moved three photos to Holiday.', 'La nota está guardada.', 'The total is 42.10.', 'Your home station is now Leeds.']) expect(doneLine(s)).toBe(`Done. ${s}`);
    expect(doneLine('Opened it. Want me to print it too?')).toBe('Done. Opened it.');
    // The Companion shows no "Done" of its own for these.
    for (const s of ["I couldn't set the lamp.", 'Ich konnte die Lampe nicht einstellen.', 'Which Dana do you mean?']) expect(leftUndone(s), s).toBe(true);
    for (const s of ['', 'Done.', 'Saved the note as party.txt.', 'Opened it. Want me to print it too?']) expect(leftUndone(s), s).toBe(false);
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
    expect(replies.find((r) => r.type === 'said')).toEqual({ type: 'said', agent: 'Claude', text: 'I found two Danas in Contacts. Which one: Dana Lee or Dana Park?', undone: true });
    // Six minutes later (within ANSWER_WAIT_MS): still the answer to that question.
    now += 6 * 60_000;
    reply = 'Sent the receipt to Dana Park.';
    await run.take({ type: 'typed', text: 'Dana Park' });
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.filter((c) => /^(create|send|followUp)/.test(c))).toEqual(['create claude "email Dana the receipt"', 'send chat-1 email Dana the receipt', 'followUp chat-1 Dana Park']);
    expect(replies.at(-2)).toEqual({ type: 'said', agent: 'Claude', text: 'Done. Sent the receipt to Dana Park.' });
    // Answered: a later request, the next day, starts a new chat again.
    now += VOICE_CONTINUE_MS * 2;
    chats.get('chat-1')!.busy = false;
    await run.take({ type: 'typed', text: 'open mail' });
    expect(calls.at(-2)).toBe('create claude "open mail"');
    run.dispose();
  });

  it('a request half an hour later goes on in the same chat', async () => {
    const { core, calls } = fakeCore();
    core.send = async (id, text) => void calls.push(`send ${id} ${text}`);
    let now = 0;
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: () => {}, now: () => now });
    await run.take({ type: 'typed', text: 'open notes' });
    now += 30 * 60_000;
    await run.take({ type: 'typed', text: 'open mail' });
    expect(calls.filter((c) => c.startsWith('create'))).toHaveLength(1);
    run.dispose();
  });

  it('the chat goes on after FriedLiver was closed and opened again, and is started before the words are all said', async () => {
    const { core, calls } = fakeCore();
    core.send = async (id, text) => void calls.push(`send ${id} ${text}`);
    core.prepare = (id) => void calls.push(`prepare ${id}`);
    let held: { chatId: string; at: number } | undefined;
    const kept = { get: () => held, set: (c: typeof held) => void (held = c) };
    const deps = { core, agent: () => 'claude' as const, show: () => {}, reply: () => {}, now: () => 1000, kept };
    const first = new VoiceRun(deps);
    await first.take({ type: 'typed', text: 'open notes' });
    first.dispose();
    const second = new VoiceRun(deps);
    core.chat('chat-1')!.busy = false;
    second.warm();
    expect(calls.at(-1)).toBe('prepare chat-1');
    await second.take({ type: 'typed', text: 'open mail' });
    expect(calls.at(-1)).toBe('followUp chat-1 open mail');
    await second.take({ type: 'typed', text: 'start a new chat' });
    expect(held).toBeUndefined();
    await second.take({ type: 'typed', text: 'open the calculator' });
    expect(calls.filter((c) => c.startsWith('create'))).toHaveLength(2);
    second.dispose();
  });

  it.each(['new chat', 'Start a new chat, please.', 'open a new conversation', 'start fresh'])('"%s" begins a new chat', (t) => expect(wantsNewChat(t)).toBe(true));
  it.each(['open a new chat with Dana on Teams', 'start', 'start the new chat app', 'new note', 'fresh coffee'])('"%s" is a request', (t) => expect(wantsNewChat(t)).toBe(false));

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
    // Past the question's wait, though the chat goes on all day: one more request in it, not an answer.
    now += ANSWER_WAIT_MS;
    await run.take({ type: 'typed', text: 'open notes' });
    expect(calls.at(-1)).toBe('followUp chat-1 open notes');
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

  it('starts a voice chat like a person while that is on, in every way voice starts one, and as before while it is off', async () => {
    const { core, chats } = fakeCore();
    const made: unknown[] = [];
    const create = core.createChat.bind(core);
    core.createChat = (agent, options) => (made.push(options?.likeAPerson), create(agent, options));
    let person = true;
    let now = 0;
    const run = new VoiceRun({ core, agent: () => 'claude', likeAPerson: () => person, show: () => {}, reply: () => {}, now: () => now });
    await run.take({ type: 'typed', text: 'open notes' });
    // A follow-up goes into the same chat: it keeps what it started with.
    await run.take({ type: 'typed', text: 'and make the font bigger' });
    person = false;
    chats.get('chat-1')!.busy = false;
    now += VOICE_CONTINUE_MS * 3;
    await run.take({ type: 'typed', text: 'open mail' });
    run.dispose();
    expect(made).toEqual([true, undefined]);
    // Separate tasks make their chats the same way.
    const separate = fakeCore();
    const tasks: unknown[] = [];
    const make = separate.core.createChat.bind(separate.core);
    separate.core.createChat = (agent, options) => (tasks.push(options?.likeAPerson), make(agent, options));
    const run2 = new VoiceRun({ core: separate.core, timing: AT_ONCE, agent: () => 'claude', separateTasks: () => true, likeAPerson: () => true, show: () => {}, reply: () => {}, now: () => 0 });
    await run2.take({ type: 'typed', text: 'open notes' });
    run2.dispose();
    expect(tasks).toEqual([true]);
    // Without the setting's answer (older hosts, tests): as typed chats work.
    const plain = fakeCore();
    const seen: unknown[] = [];
    const makePlain = plain.core.createChat.bind(plain.core);
    plain.core.createChat = (agent, options) => (seen.push(options?.likeAPerson), makePlain(agent, options));
    const run3 = new VoiceRun({ core: plain.core, agent: () => 'claude', show: () => {}, reply: () => {} });
    await run3.take({ type: 'typed', text: 'open notes' });
    run3.dispose();
    expect(seen).toEqual([undefined]);
  });

  it('passes the request\'s words to the model choice, so a build can start on the bigger model', async () => {
    const { core } = fakeCore();
    const asked: (string | undefined)[] = [];
    const run = new VoiceRun({ core, agent: () => 'claude', model: (_a, text) => (asked.push(text), undefined), show: () => {}, reply: () => {} });
    await run.take({ type: 'typed', text: 'make a tic-tac-toe game' });
    run.dispose();
    expect(asked).toEqual(['make a tic-tac-toe game']);
  });

  // Before: a partial holding still was sent by this timer while the person was still talking. Now the timer sends a
  // request whose final waited for more words that did not come.
  it('sends a request that waited for more words by its own timer; a partial alone never starts one', async () => {
    const { core, calls } = fakeCore();
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: () => {}, timing: { ...DEFAULT_VOICE_TIMING, continueMs: 40 } });
    await run.take({ type: 'partial', utterance: 'u1', seq: 0, text: 'open TextEdit and type hello' });
    await new Promise((r) => setTimeout(r, 150));
    expect(calls).toEqual([]);
    await run.take({ type: 'final', utterance: 'u1', seq: 1, text: 'open TextEdit and type hello' });
    expect(calls).toEqual([]);
    await waitFor(() => calls.length === 2, 2000);
    expect(calls).toEqual(['create claude "open TextEdit and type hello"', 'send chat-1 open TextEdit and type hello']);
    run.dispose();
  });

  it('takes an idle chat all day, then starts a new one', async () => {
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
    const run = new VoiceRun({ core: c, timing: AT_ONCE, agent: () => 'demo', show: () => {}, reply: (m) => replies.push(m) });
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

describe('a request said with pauses, in the editor (a fake clock)', () => {
  afterEach(() => void vi.useRealTimers());

  function setUp(extra: Partial<ConstructorParameters<typeof VoiceRun>[0]> = {}) {
    vi.useFakeTimers();
    const { core, calls } = fakeCore();
    const shown: string[] = [];
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m), listening: (t) => void shown.push(t), ...extra });
    return { core, calls, shown, replies, run };
  }
  const final = (utterance: string, text: string, front?: string): VoiceIn => ({ type: 'final', utterance, seq: 0, text, ...(front ? { front } : {}) });

  it("the owner's four pieces are one chat and one request, shown while they wait", async () => {
    const { calls, shown, run } = setUp();
    await run.take(final('u1', 'Hi, please open'));
    expect(shown.at(-1)).toBe('Hi, please open');
    await vi.advanceTimersByTimeAsync(1500);
    await run.take(final('u2', 'YouTube'));
    await vi.advanceTimersByTimeAsync(1000);
    await run.take(final('u3', 'the Sidemen channel,'));
    await vi.advanceTimersByTimeAsync(1000);
    await run.take(final('u4', 'most popular video.'));
    expect(calls).toEqual([]);
    expect(shown.at(-1)).toBe('Hi, please open YouTube the Sidemen channel most popular video.');
    await vi.advanceTimersByTimeAsync(DEFAULT_VOICE_TIMING.continueMs + 10);
    await run.idle();
    expect(calls).toEqual(['create claude "Hi, please open YouTube the Sidemen channel most popular video."', 'send chat-1 Hi, please open YouTube the Sidemen channel most popular video.']);
    expect(shown.at(-1)).toBe('');
    run.dispose();
  });

  it('sends what was held alone when nothing more comes; a stop drops it', async () => {
    const { calls, replies, run } = setUp();
    await run.take(final('u1', 'open the'));
    await vi.advanceTimersByTimeAsync(DEFAULT_VOICE_TIMING.unfinishedMs - 100);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    await run.idle();
    expect(calls).toEqual(['create claude "open the"', 'send chat-1 open the']);

    await run.take(final('u2', 'Delete the build folder.'));
    await run.take({ type: 'stop' });
    await vi.advanceTimersByTimeAsync(10_000);
    await run.idle();
    expect(calls.filter((c) => c.includes('Delete'))).toEqual([]);
    expect(replies.at(-1)).toEqual({ type: 'stopped' });
    run.dispose();
  });

  it('an instant command does not cut into a held request: its words are the request\'s, or go after it', async () => {
    const { core, calls, run } = setUp();
    core.bridgeCall = async (id, call) => (calls.push(`${id} ${JSON.stringify(call)}`), 'Done.');
    // "Hi, please" … "open YouTube": one request, not an instant "open YouTube".
    await run.take(final('u1', 'Hi, please'));
    await run.take(final('u2', 'open YouTube.'));
    await vi.advanceTimersByTimeAsync(DEFAULT_VOICE_TIMING.continueMs + 10);
    await run.idle();
    expect(calls).toEqual(['create claude "Hi, please open YouTube."', 'send chat-1 Hi, please open YouTube.']);
    // A finished request held, then "Scroll down.": the request goes first, then the command, at once.
    await run.take(final('u3', 'Make the button blue.'));
    await run.take(final('u4', 'Scroll down.', 'chrome'));
    await run.idle();
    expect(calls.slice(2)).toEqual(['followUp chat-1 Make the button blue.', 'chat-1 {"tool":"system_ui_keys","app":"chrome","keys":"pagedown"}']);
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
    expect(JSON.parse(c.lines[0])).toEqual({ v: 1, type: 'ready', workspace: 'shop', acks: true, holds: true });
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
    expect(replies).toEqual([{ type: 'ready', workspace: 'shop', acks: true, holds: true }]);
    link.reply({ type: 'sent', text: 'and make it bold', into: 'turn' });
    await waitFor(() => replies.length === 2, 3000);
    expect(replies[1]).toEqual({ type: 'sent', text: 'and make it bold', into: 'turn' });
    client.close();
  });

  it('answers got for a typed line with an id once it is taken, to the Companion that sent it, and not when taking it failed', async () => {
    const home = tmpDir('vl-');
    const got: VoiceIn[] = [];
    let fail = false;
    const link = new VoiceLink({ message: (m) => { if (fail) throw new Error('not taken'); got.push(m); }, workspace: () => 'shop', home, pid: process.pid });
    links.push(link);
    await link.start(true);
    type How = 'sent' | 'lost' | 'unanswered' | 'start' | 'stopped';
    type Client = { connect(): Promise<boolean>; newId(): string; deliverHow(t: string, id?: string): Promise<How>; close(): void };
    const req = createRequire(import.meta.url);
    const cross = req('../../../companion-cross/src/voice-link.js') as { VoiceLink: new (onReply: (r: unknown) => void, dir: string, o?: { ackMs?: number }) => Client };
    const wire = (req('../../../companion-cross/src/voice.js') as { wire: Record<string, (...a: unknown[]) => string> }).wire;
    const replies: unknown[] = [];
    const sender = new cross.VoiceLink((r) => replies.push(r), path.dirname(link.file), { ackMs: 2000 });
    // Another Companion connected after it: the got still goes to the one that sent the line.
    const other: unknown[] = [];
    const bystander = new cross.VoiceLink((r) => other.push(r), path.dirname(link.file), { ackMs: 2000 });
    expect(await sender.connect()).toBe(true);
    expect(await bystander.connect()).toBe(true);
    const id = sender.newId();
    expect(await sender.deliverHow(wire.typed('and make it bold', id), id)).toBe('sent');
    expect(got).toEqual([{ type: 'typed', text: 'and make it bold', id }]);
    // `got` settles the line; it is never passed on as a reply to show, and the other Companion hears nothing of it.
    expect(replies).toEqual([{ type: 'ready', workspace: 'shop', acks: true, holds: true }]);
    // The bystander's own ready may still be on its way (CI's Linux runner: checked before it came, run 50863490318).
    await waitFor(() => other.length > 0, 3000);
    expect(other).toEqual([{ type: 'ready', workspace: 'shop', acks: true, holds: true }]);
    // Taking it failed: no got, so the Companion keeps the draft and says FriedLiver did not answer.
    fail = true;
    const id2 = sender.newId();
    expect(await sender.deliverHow(wire.typed('and push', id2), id2)).toBe('unanswered');
    sender.close();
    bystander.close();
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
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', separateTasks: () => true, show: () => {}, reply: (m) => replies.push(m), now: () => now });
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
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', separateTasks: () => true, show: () => {}, reply: (m) => replies.push(m), now: () => 0 });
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
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', separateTasks: () => true, show: () => {}, reply: () => {}, now: () => 0 });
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
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', separateTasks: () => true, show: () => {}, reply: (m) => replies.push(m), now: () => 0 });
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
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', separateTasks: () => false, show: () => {}, reply: () => {}, now: () => now });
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
    const run = new VoiceRun({ core: c, timing: AT_ONCE, agent: () => 'claude', separateTasks: () => true, show: () => {}, reply: () => {}, now: () => now });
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
describe('one chat for what is said: the owner\'s rule (a Linux run)', () => {
  afterEach(() => void vi.useRealTimers());
  const partial = (utterance: string, seq: number, text: string): VoiceIn => ({ type: 'partial', utterance, seq, text, front: 'kate' });
  const final = (utterance: string, text: string): VoiceIn => ({ type: 'final', utterance, seq: 99, text, front: 'kate' });

  it('"Open Notes. Type hello." in one breath is one request in one chat, with or without instant commands', async () => {
    for (const instant of [false, true]) {
      for (const separate of [false, true]) {
        vi.useFakeTimers();
        const { core, calls } = fakeCore();
        if (instant) core.bridgeCall = async (id, call) => (calls.push(`${id} ${JSON.stringify(call)}`), 'Done.');
        const run = new VoiceRun({ core, agent: () => 'claude', separateTasks: () => separate, show: () => {}, reply: () => {} });
        // The speaker moved past "Open Notes." while still talking: with no voice chat yet, it waits for the rest.
        await run.take(partial('u1', 0, 'Open Notes'));
        await run.take(partial('u1', 1, 'Open Notes. Type'));
        await run.take(partial('u1', 2, 'Open Notes. Type hello'));
        expect(calls, `instant ${instant}, separate ${separate}`).toEqual([]);
        await run.take(final('u1', 'Open Notes. Type hello.'));
        await vi.advanceTimersByTimeAsync(DEFAULT_VOICE_TIMING.continueMs + 10);
        await run.idle();
        // Before: an instant "open" of an app named "Notes Type Hello", or "Open Notes." alone and "Type hello." after it.
        expect(calls, `instant ${instant}, separate ${separate}`).toEqual(['create claude "Open Notes. Type hello."', 'send chat-1 Open Notes. Type hello.']);
        run.dispose();
        vi.useRealTimers();
      }
    }
  });

  it('into a voice chat that is already there, a finished first sentence still goes early, into that chat', async () => {
    vi.useFakeTimers();
    const { core, calls } = fakeCore();
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: () => {} });
    await run.take({ type: 'typed', text: 'open the expense sheet' });
    await run.idle();
    await run.take(partial('u1', 0, 'Add a row. Then'));
    await run.idle();
    expect(calls.at(-1)).toBe('followUp chat-1 Add a row.');
    await run.take(final('u1', 'Add a row. Then save it.'));
    await vi.advanceTimersByTimeAsync(DEFAULT_VOICE_TIMING.continueMs + 10);
    await run.idle();
    expect(calls.filter((c) => c.startsWith('create'))).toHaveLength(1);
    expect(calls.at(-1)).toBe('followUp chat-1 Then save it.');
    run.dispose();
  });

  it('two requests said back to back while the first chat is still being made: one chat', async () => {
    const { core, calls } = fakeCore();
    const create = core.createChat.bind(core);
    // A slow start (an agent signing in): the second request is handled only after the first made its chat.
    core.createChat = async (agent, options) => (await new Promise((r) => setTimeout(r, 30)), create(agent, options));
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: () => {} });
    void run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Open Notes.' });
    void run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'Type hello.' });
    await run.idle();
    run.dispose();
    expect(calls).toEqual(['create claude "Open Notes."', 'send chat-1 Open Notes.', 'followUp chat-1 Type hello.']);
  });

  it('separate tasks: "Type hello." cut off from "Open Notes." by a pause is done there, not a task of its own', async () => {
    const { core, calls } = fakeCore();
    let now = 0;
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', separateTasks: () => true, show: () => {}, reply: () => {}, now: () => now });
    await run.take(final('u1', 'Open Notes.'));
    now = 2000;
    await run.take(final('u2', 'Type hello.'));
    // A job of its own is still its own task.
    now = 4000;
    await run.take(final('u3', 'Find me a flight to Delhi.'));
    run.dispose();
    expect(calls.filter((c) => !c.startsWith('show'))).toEqual([
      'create claude "Open Notes."',
      'send chat-1 Open Notes.',
      'followUp chat-1 Type hello.',
      'create claude "Find me a flight to Delhi."',
      'send chat-2 Find me a flight to Delhi.',
    ]);
  });

  it('one chat: a request that shares words with an older chat goes to the current one, or a new one; never back to the old', async () => {
    const { core, calls, chats } = fakeCore();
    let now = 0;
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: () => {}, now: () => now });
    await run.take({ type: 'typed', text: 'write hello world in Notes' });
    chats.get('chat-1')!.busy = false;
    now += VOICE_CONTINUE_MS + 1;
    await run.take({ type: 'typed', text: 'open the terminal' });
    // Words from the first chat's request, said while the second goes on: the second.
    await run.take({ type: 'typed', text: 'type hello world' });
    chats.get('chat-2')!.busy = false;
    now += VOICE_CONTINUE_MS + 1;
    // Later, the same words again: a new chat, not the first.
    await run.take({ type: 'typed', text: 'write hello world in Notes' });
    run.dispose();
    expect(calls.filter((c) => /^(create|followUp)/.test(c))).toEqual([
      'create claude "write hello world in Notes"',
      'create claude "open the terminal"',
      'followUp chat-2 type hello world',
      'create claude "write hello world in Notes"',
    ]);
  });
});

describe('after a stop, the next request starts clean', () => {
  it('a request said in the same breath as the stop says "Done" when it is done (the same millisecond)', async () => {
    const { core } = fakeCore();
    const replies: VoiceOut[] = [];
    core.lastReplyOf = () => 'Opened Notes.';
    // The clock does not move: the stop and the request after it share a millisecond, as they do in one breath.
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m), now: () => 0 });
    await run.take({ type: 'typed', text: 'open Safari' });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Stop. Open Notes instead' });
    await new Promise((r) => setTimeout(r, 5));
    run.dispose();
    // Before: taken for stopped too, so neither "Done" nor `done` (the Companion went on thinking it worked).
    expect(replies.map((r) => r.type)).toEqual(['started', 'stopped', 'sent', 'said', 'done']);
    expect(replies[3]).toEqual({ type: 'said', agent: 'Claude', text: 'Done. Opened Notes.' });
  });

  it('what the stop halted is let go before the next request, once; not by a stop alone or a "yes"', async () => {
    const { core } = fakeCore();
    const seen: string[] = [];
    let now = 0;
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: () => {}, now: () => now });
    run.onStop({ voiceStop: () => void seen.push('stop'), voiceGo: (id) => void seen.push(`go ${id}`) });
    await run.take({ type: 'typed', text: 'open the expense sheet' });
    expect(seen).toEqual([]);
    await run.take({ type: 'typed', text: 'stop' });
    expect(seen).toEqual(['stop']);
    now += VOICE_CONTINUE_MS + 1;
    await run.take({ type: 'typed', text: 'open notes' });
    await run.take({ type: 'typed', text: 'and type hello' });
    run.dispose();
    expect(seen).toEqual(['stop', 'go undefined']);
  });

  it('an instant command after a stop is let go too', async () => {
    const { core, calls } = fakeCore();
    core.bridgeCall = async (id, call) => (calls.push(`${id} ${JSON.stringify(call)}`), 'Done.');
    const seen: string[] = [];
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: () => {}, now: () => 0 });
    run.onStop({ voiceStop: () => void seen.push('stop'), voiceGo: (id) => void seen.push(`go ${id}`) });
    await run.take({ type: 'typed', text: 'open the expense sheet' });
    await run.take({ type: 'typed', text: 'stop' });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Scroll down.', front: 'kate' });
    run.dispose();
    expect(seen).toEqual(['stop', 'go chat-1']);
    expect(calls.at(-1)).toBe('chat-1 {"tool":"system_ui_keys","app":"kate","keys":"pagedown"}');
  });
});

describe('a stop, and what is said after it', () => {
  it('the next request waits for the stopped turn to end, so it is not queued behind it', async () => {
    const { core, calls, chats } = fakeCore();
    let ended = () => {};
    core.cancel = async (id) => void calls.push(`cancel ${id}`);
    core.whenIdle = () => new Promise((r) => (ended = r));
    core.followUp = async (id, text) => (calls.push(`followUp ${id} ${text} ${chats.get(id)!.busy ? 'queued' : 'sent'}`), { into: 'next', done: Promise.resolve() });
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: () => {}, now: () => 0 });
    await run.take({ type: 'typed', text: 'open the expense sheet' });
    await run.take({ type: 'typed', text: 'stop' });
    const next = run.take({ type: 'typed', text: 'open notes' });
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.some((c) => c.startsWith('followUp'))).toBe(false);
    chats.get('chat-1')!.busy = false;
    ended();
    await next;
    run.dispose();
    expect(calls.at(-1)).toBe('followUp chat-1 open notes sent');
  });

  it('an instant command waiting on its card: "yes" is told where to click at once, and "stop" ends the wait', async () => {
    const { core, calls } = fakeCore();
    core.bridgeCall = (_id, _call, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('Stopped.'))));
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core, timing: AT_ONCE, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m), waitingAsk: () => 'Wants to scroll', now: () => 0 });
    await run.take({ type: 'typed', text: 'open the expense sheet' });
    void run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Scroll down.', front: 'kate' });
    await new Promise((r) => setTimeout(r, 0));
    void run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'Yes.' });
    expect(replies.at(-1)).toMatchObject({ type: 'said', text: expect.stringContaining('It needs your click') });
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'Stop.' });
    run.dispose();
    expect(replies.at(-1)).toEqual({ type: 'stopped' });
    expect(calls.filter((c) => c.startsWith('followUp'))).toEqual([]);
  });
});

describe('a card waiting in a chat that is not in front', () => {
  it('"yes" brings the card to the front and says where to click; it is never sent, and never approves', async () => {
    const { core, calls } = fakeCore();
    const replies: VoiceOut[] = [];
    const shown: string[] = [];
    let waiting: string | undefined;
    const run = new VoiceRun({
      core,
      timing: AT_ONCE,
      agent: () => 'claude',
      show: () => {},
      reply: (m) => replies.push(m),
      waitingAsk: (id) => (id === 'chat-1' ? waiting : undefined),
      showWaiting: (id) => void shown.push(id),
    });
    await run.take({ type: 'typed', text: 'open notes and type hello' });
    waiting = 'Wants to type in an app';
    for (const [i, yes] of ['Yes.', 'allow it', 'Okay, go ahead.'].entries()) await run.take({ type: 'final', utterance: `y${i}`, seq: 0, text: yes });
    expect(calls.filter((c) => c.startsWith('followUp'))).toEqual([]);
    expect(shown).toEqual(['chat-1', 'chat-1', 'chat-1']);
    expect(replies.at(-1)).toEqual({ type: 'said', agent: 'Claude', text: "It needs your click in FriedLiver: Wants to type in an app. Click Allow there; a spoken yes can't allow it." });
    // Other words still go to the chat; with no card waiting, "yes" does too.
    await run.take({ type: 'typed', text: 'and make it bold' });
    waiting = undefined;
    await run.take({ type: 'typed', text: 'yes' });
    run.dispose();
    expect(calls.filter((c) => c.startsWith('followUp'))).toEqual(['followUp chat-1 and make it bold', 'followUp chat-1 yes']);
  });

  it('knows a spoken yes, and nothing more', () => {
    for (const t of ['yes', 'Yes please.', 'yeah', 'OK.', 'allow it', 'go ahead', 'Approve it.', 'do it', 'yes, do it', 'okay go ahead']) expect(isSpokenYes(t), t).toBe(true);
    for (const t of ['yes open the file', 'allow notifications in settings', 'do it again tomorrow', '', 'no', 'stop']) expect(isSpokenYes(t), t).toBe(false);
  });
});

it('keeps test repairs together, reports a pending permission and suppresses stopped progress', async () => {
  vi.useFakeTimers();
  const { core, calls, chats } = fakeCore();
  const replies: VoiceOut[] = [];
  const run = new VoiceRun({ core, agent: () => 'codex', show: () => {}, reply: m => replies.push(m),
    waitingAsk: () => 'Run tests', separateTasks: () => true });
  const { testTask } = createRequire(import.meta.url)('../../../companion-cross/src/test-tasks.js') as { testTask(text: string): string };
  const text = testTask('Run tests and fix failures');
  core.send = async (id, prompt) => {
    calls.push('suite ' + prompt);
    chats.get(id)!.busy = true;
    await new Promise<void>(() => {});
  };
  try {
    await run.take({ type: 'typed', text });
    expect(calls.filter(c => c.startsWith('suite '))).toEqual(['suite ' + text]);
    await vi.advanceTimersByTimeAsync(15000);
    expect(replies.at(-1)).toMatchObject({ type: 'said', text: expect.stringContaining('permission') });
    await run.take({ type: 'stop' });
    await run.take({ type: 'typed', text });
    await run.take({ type: 'stop' });
    await vi.advanceTimersByTimeAsync(20000);
    expect(replies.at(-1)).toEqual({ type: 'stopped' });
  } finally {
    run.dispose();
    vi.useRealTimers();
  }
});
