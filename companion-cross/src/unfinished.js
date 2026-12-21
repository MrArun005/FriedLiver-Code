// An unfinished thought: words that stop where more must come ("Hi, please open…", "find the"). A pause after them is
// not the end of a request. The editor reads the same list (extensions/friedliver-agents/src/shared/voice.ts
// isUnfinished): keep them exactly the same (the editor's test/voice.test.ts compares them).
// No Electron here: tested by test/run.js.

/** Words a thought does not end on. */
const UNFINISHED_WORDS = Object.freeze((
  'a an the to of for on in at with by from into onto about and or but so then my your his her their our its this that '
  + 'these those some any is are was were be can could would will should please open search find play show type go get '
  + 'watch like um uh er hmm hi hey okay ok most more very just also'
).split(' '));
const UNFINISHED = new Set(UNFINISHED_WORDS);

/** The words as said (anything with a letter or digit), lowercased, without the marks around each. */
function bareWords(text) {
  return String(text == null ? '' : text).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w))
    .map((w) => w.toLowerCase().replace(/[‘’]/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''));
}

/**
 * Whether these words stop mid-thought, so more is coming after a pause: nothing; one word without a closing . ? !
 * ("YouTube"); a comma at the end (whisper writes one where the speaker paused mid-sentence: "In the South region, last
 * quarter,"); or a last word from UNFINISHED_WORDS ("Hi, please open", "Open the.", "most"). Ending in . ? ! is
 * finished otherwise ("Open YouTube.").
 */
function isUnfinished(text) {
  const all = bareWords(text);
  if (!all.length) return true;
  if (all.length === 1 && !/[.?!]["'”’)\]]*$/.test(String(text).trim())) return true;
  if (/,["'”’)\]]*$/.test(String(text).trim())) return true;
  return UNFINISHED.has(all[all.length - 1]);
}

/** Whether these words start by going on from what came before: a lowercase "and", "then", "the", "most"… */
function continuesThought(text) {
  const first = String(text == null ? '' : text).trim().split(/\s+/)[0] || '';
  return /^\p{Ll}/u.test(first) && UNFINISHED.has(bareWords(first)[0] || '');
}

module.exports = { UNFINISHED_WORDS, isUnfinished, continuesThought };
