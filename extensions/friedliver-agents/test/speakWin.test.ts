// The SSML Windows' voice says the desktop checks' sentences from (companion-cross/test/speak-win.js): the name Maya
// with its sounds in a <phoneme>, the rest of the sentence as escaped words. Pure: nothing is spoken here.
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

type SpeakWin = {
  SOUNDS: Record<string, { ipa: string; ups: string }>;
  escapeXml(text: string): string;
  hasName(sentence: string): boolean;
  ssml(sentence: string, alphabet?: 'ipa' | 'ups', lang?: string): string;
  SPEAK_PS: string;
  speakEnv(sentence: string, wav: string, voiceName?: string): Record<string, string>;
};
const speakWin = createRequire(import.meta.url)(path.resolve(__dirname, '..', '..', '..', 'companion-cross', 'test', 'speak-win.js')) as SpeakWin;
const { ssml } = speakWin;

const HEAD = '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">';
const IPA = '<phoneme alphabet="ipa" ph="ˈma͡iə">Maya</phoneme>';
const phonemes = (doc: string) => doc.match(/<phoneme\b[^>]*>[^<]*<\/phoneme>/g) ?? [];
/** The document's words, as a reader of the XML gets them back. */
const words = (doc: string) => doc.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

describe('the SSML for Windows\' voice', () => {
  it('says "Hey Maya, ..." with the name from its sounds and the rest as words', () => {
    expect(ssml('Hey Maya, open both in full window.')).toBe(`${HEAD}Hey ${IPA}, open both in full window.</speak>`);
    // The scenario's demo says the name alone first.
    expect(ssml('Maya, pause the YouTube video.')).toBe(`${HEAD}${IPA}, pause the YouTube video.</speak>`);
  });

  it('puts the phoneme only around the name, once per time it is said', () => {
    const doc = ssml('Hey Maya, tell maya that Mayan art and Mayall are not her name.');
    expect(phonemes(doc)).toEqual([IPA, '<phoneme alphabet="ipa" ph="ˈma͡iə">maya</phoneme>']);
    expect(words(doc)).toBe('Hey Maya, tell maya that Mayan art and Mayall are not her name.');
    expect(phonemes(ssml('open Notepad and type hello'))).toEqual([]);
  });

  it('escapes the rest of the sentence, so it stays one document with the same words', () => {
    const said = `Hey Maya, type <b>"Tom & Jerry's"</b> then press 1 < 2 > 0`;
    const doc = ssml(said);
    expect(doc).toBe(`${HEAD}Hey ${IPA}, type &lt;b&gt;&quot;Tom &amp; Jerry&apos;s&quot;&lt;/b&gt; then press 1 &lt; 2 &gt; 0</speak>`);
    expect(phonemes(doc)).toEqual([IPA]);
    expect(words(doc)).toBe(said);
  });

  it('spells the sounds as System.Speech\'s en-US table has them: stress, M, the diphthong AY (a͡i), AX; else the same in UPS', () => {
    // a͡i is a, U+0361, i: a plain "aɪ" would be read as two vowels (AA, IH). No spaces in IPA (System.Speech refuses them).
    expect([...speakWin.SOUNDS.maya.ipa].map((c) => c.codePointAt(0)!.toString(16))).toEqual(['2c8', '6d', '61', '361', '69', '259']);
    expect(ssml('Hey Maya, open Notepad.', 'ups')).toBe(`${HEAD}Hey <phoneme alphabet="x-microsoft-ups" ph="S1 M AI AX">Maya</phoneme>, open Notepad.</speak>`);
  });

  it('speaks a sentence without the name as before, from its words', () => {
    expect(speakWin.hasName('open Notepad and type hello')).toBe(false);
    expect(speakWin.speakEnv('open Notepad and type hello', 'C:\\w\\said-1.wav')).toEqual({ VOICE_WAV: 'C:\\w\\said-1.wav', VOICE_SAID: 'open Notepad and type hello', VOICE_SSML: '', VOICE_SSML_UPS: '', VOICE_NAME: '' });
    const env = speakWin.speakEnv('Hey Maya, open Notepad and type hello', 'w.wav', 'Microsoft Zira Desktop');
    expect(env.VOICE_SSML).toBe(ssml('Hey Maya, open Notepad and type hello', 'ipa'));
    expect(env.VOICE_SSML_UPS).toBe(ssml('Hey Maya, open Notepad and type hello', 'ups'));
    expect(env.VOICE_NAME).toBe('Microsoft Zira Desktop');
    // The script: plain Speak without the name, SpeakSsml with it, the UPS document if the IPA one is refused.
    expect(speakWin.SPEAK_PS).toMatch(/if \(-not \$env:VOICE_SSML\) \{ \$s\.Speak\(\$env:VOICE_SAID\) \}/);
    expect(speakWin.SPEAK_PS).toMatch(/try \{ \$s\.SpeakSsml\(\$env:VOICE_SSML\);[\s\S]*catch \{[\s\S]*\$s\.SpeakSsml\(\$env:VOICE_SSML_UPS\)/);
    expect(speakWin.SPEAK_PS).toContain('$s.Rate = -1');
  });
});
