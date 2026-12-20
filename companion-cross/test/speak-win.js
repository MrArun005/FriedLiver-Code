// Windows' own voice (System.Speech) speaking a sentence into a WAV file, for the desktop checks that need a person
// saying "Hey Maya, ...": test/voice-win.js, test/whisper-win.js and the owner's scenario
// (extensions/friedliver-agents/test/scenario.test.ts).
//
// Why the name gets its sounds spelled out: the runner's voice saying "Maya" is not always heard as Maya: "Lie to"
// (extensions/friedliver-agents/test/fixtures/maya-demo/SOURCE.txt), and in CI run 50645968636 "Hey Maya, open both in
// full window." came back from dictation as "Jai Alai to open both in full window" while the wake grammar heard
// nothing (the run's other three sentences woke it). So, for the synthesizer only, the name is wrapped in an SSML
// <phoneme> with its sounds, MY-uh; everything else is said from its words as before, and what is checked is still
// "Maya" in words.
//
// The sounds, as System.Speech takes them (its source: dotnet/runtime src/libraries/System.Speech):
//   - SSmlParser.ParsePhoneme: alphabet "ipa" (also the default), "x-microsoft-sapi" or "x-microsoft-ups"; any other
//     value throws. IPA must be phone ids only (PhonemeConverter.ValidateUpsIds): no spaces.
//   - A SAPI voice gets IPA turned into its own phones by the language's table (AlphabetConverter.IpaToSapi,
//     upstable_enu.upsmap for en-US). In that table the diphthong of "my" (SAPI AY) is "a͡i", a and i joined by U+0361;
//     a plain "aɪ" would be read as two vowels (SAPI AA then IH). So "Maya" is ˈ m a͡i ə: stress, M, AY, AX.
//   - The same sounds in the Universal Phone Set, the fallback when IPA is refused: "S1 M AI AX" (PhonemeConverter's
//     UPS table maps these to the same ˈ m a͡i ə).
// Which of the two the runner's voice takes, and that the recognizer then hears "Maya", only a run on Windows shows.

/** Names said with their sounds spelled out, by lowercase name: IPA first, the same in UPS as the fallback. */
const SOUNDS = {
  maya: { ipa: 'ˈma͡iə', ups: 'S1 M AI AX' },
};

/** Text made safe inside an XML element or attribute. */
function escapeXml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}

const NAMES = new RegExp(`\\b(${Object.keys(SOUNDS).join('|')})\\b`, 'gi');

/** True when the sentence has a name whose sounds are spelled out for the synthesizer. */
function hasName(sentence) {
  NAMES.lastIndex = 0;
  return NAMES.test(String(sentence));
}

/**
 * The SSML document System.Speech's SpeakSsml says the sentence from: the words escaped, and each name with its sounds
 * in a <phoneme> (alphabet 'ipa' or 'ups'), its written form kept inside.
 */
function ssml(sentence, alphabet = 'ipa', lang = 'en-US') {
  const parts = String(sentence).split(NAMES);
  const body = parts.map((part, i) => {
    if (i % 2 === 0) return escapeXml(part);
    const sounds = SOUNDS[part.toLowerCase()];
    const name = alphabet === 'ups' ? 'x-microsoft-ups' : 'ipa';
    return `<phoneme alphabet="${name}" ph="${escapeXml(alphabet === 'ups' ? sounds.ups : sounds.ipa)}">${escapeXml(part)}</phoneme>`;
  }).join('');
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${escapeXml(lang)}">${body}</speak>`;
}

/**
 * The PowerShell that speaks: VOICE_SAID as it is (no name in it: the same audio as before), or VOICE_SSML, and
 * VOICE_SSML_UPS if the voice refuses the IPA one. VOICE_NAME picks a voice. It prints how the name was said.
 */
const SPEAK_PS = String.raw`Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
if ($env:VOICE_NAME) { $s.SelectVoice($env:VOICE_NAME) }
$s.Rate = -1
$s.SetOutputToWaveFile($env:VOICE_WAV)
if (-not $env:VOICE_SSML) { $s.Speak($env:VOICE_SAID) }
else {
  try { $s.SpeakSsml($env:VOICE_SSML); 'speak-win: the name said from IPA sounds' }
  catch {
    $why = $_.Exception.Message
    $s.SetOutputToNull()
    $s.SetOutputToWaveFile($env:VOICE_WAV)
    $s.SpeakSsml($env:VOICE_SSML_UPS)
    "speak-win: IPA refused ($why); the name said from UPS sounds"
  }
}
$s.Dispose()`;

/** The environment SPEAK_PS reads, for the sentence and the WAV file it goes to (and a voice, if one is named). */
function speakEnv(sentence, wav, voiceName = '') {
  const named = hasName(sentence);
  return { VOICE_WAV: wav, VOICE_SAID: sentence, VOICE_SSML: named ? ssml(sentence, 'ipa') : '', VOICE_SSML_UPS: named ? ssml(sentence, 'ups') : '', VOICE_NAME: voiceName };
}

module.exports = { SOUNDS, escapeXml, hasName, ssml, SPEAK_PS, speakEnv };
