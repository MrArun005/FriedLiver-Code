// Maya's last resort for a word no dictionary holds (a new name, a brand): English spelling rules, written for this
// app, that turn letters into misaki's phonemes, then a stress on the syllable English most often stresses. They are
// measured against the dictionary in test/run.js, so a change that makes them worse is seen.
// No Electron here.

const VOWEL_LETTERS = 'aeiouy';
const isV = (c) => c !== undefined && VOWEL_LETTERS.includes(c);
const isC = (c) => c !== undefined && /[a-z]/.test(c) && !isV(c);
const FRONT = 'eiy';

/**
 * Context classes, as in the classic letter-to-sound rule notation:
 *   ' ' the edge of the word   '#' one or more vowels   ':' zero or more consonants   '^' one consonant
 *   '+' e, i or y   '%' a suffix (-e, -es, -ed, -er, -ing, -ely)   '.' a voiced consonant   '@' a consonant of the
 *   "long u" kind (t s r d l z n j th ch sh)
 * A rule is [left, letters, right, phonemes]; the first that matches at a position wins, longer letters first.
 */
const SUFFIXES = new Set(['ely', 'ing', 'es', 'ed', 'er', 'e', 's']);
/** Letters that each one-letter class takes. */
const ONE = { '^': (c) => isC(c), '+': (c) => c !== undefined && FRONT.includes(c), '.': (c) => c !== undefined && 'bdvgjlmnrwz'.includes(c), '@': (c) => c !== undefined && 'tsrdlzjn'.includes(c) };

/**
 * Whether the letters on one side of position at match a context pattern: step +1 reads to the right (starting at at),
 * -1 to the left (starting at at - 1, the pattern read from its end).
 */
function matches(word, at, pat, step) {
  let j = step > 0 ? at : at - 1;
  const order = step > 0 ? [...pat] : [...pat].reverse();
  for (const p of order) {
    if (p === ' ') {
      if (j >= 0 && j < word.length) return false;
    } else if (p === '#') {
      if (!isV(word[j])) return false;
      while (isV(word[j])) j += step;
    } else if (p === ':') {
      while (isC(word[j])) j += step;
    } else if (p === '%') {
      if (step < 0 || !SUFFIXES.has(word.slice(j))) return false;
      j = word.length;
    } else if (ONE[p]) {
      if (!ONE[p](word[j])) return false;
      j += step;
    } else {
      if (word[j] !== p) return false;
      j += step;
    }
  }
  return true;
}

const R = {
  a: [
    [' ', 'a', ' ', 'ə'], ['', 'are', ' ', 'ɑɹ'], ['', 'ar', 'o', 'əɹ'], ['', 'ar', '#', 'ɛɹ'], ['^', 'as', '#', 'As'],
    ['', 'a', 'wa', 'ə'], ['', 'aw', '', 'ɔ'], ['', 'any', '', 'ɛni'], ['', 'a', '^+#', 'A'], ['#:', 'ally', '', 'əli'],
    [' ', 'al', '#', 'əl'], ['', 'again', '', 'əɡɛn'], ['#:', 'ag', 'e', 'ɪʤ'], ['', 'a', '^+:#', 'æ'], [' :', 'a', '^+ ', 'A'],
    ['', 'a', '^%', 'A'], [' ', 'arr', '', 'əɹ'], ['', 'arr', '', 'æɹ'], [' :', 'ar', ' ', 'ɑɹ'], ['', 'ar', ' ', 'əɹ'],
    ['', 'ar', '', 'ɑɹ'], ['', 'air', '', 'ɛɹ'], ['', 'ai', '', 'A'], ['', 'ay', '', 'A'], ['', 'au', '', 'ɔ'],
    ['#:', 'al', ' ', 'əl'], ['#:', 'als', ' ', 'əlz'], ['', 'alk', '', 'ɔk'], ['', 'al', '^', 'ɔl'], [' :', 'able', '', 'Abəl'],
    ['', 'able', '', 'əbəl'], ['', 'ang', '+', 'Anʤ'], ['', 'a', '', 'æ'],
  ],
  b: [[' ', 'be', '^#', 'bɪ'], ['', 'being', '', 'biɪŋ'], [' ', 'both', ' ', 'bOθ'], [' ', 'bus', '#', 'bɪz'], ['', 'buil', '', 'bɪl'], ['', 'bb', '', 'b'], ['', 'b', '', 'b']],
  c: [
    [' ', 'ch', '^', 'k'], ['^e', 'ch', '', 'k'], ['', 'ch', '', 'ʧ'], [' s', 'ci', '#', 'sI'], ['', 'ci', 'a', 'ʃ'], ['', 'ci', 'o', 'ʃ'],
    ['', 'ci', 'en', 'ʃ'], ['', 'c', '+', 's'], ['', 'ck', '', 'k'], ['', 'com', '%', 'kʌm'], ['', 'cc', '+', 'ks'], ['', 'cc', '', 'k'], ['', 'c', '', 'k'],
  ],
  d: [
    ['#:', 'ded', ' ', 'dᵻd'], ['.e', 'd', ' ', 'd'], ['#:^e', 'd', ' ', 't'], [' ', 'de', '^#', 'dɪ'], [' ', 'do', ' ', 'du'],
    [' ', 'does', '', 'dʌz'], [' ', 'doing', '', 'duɪŋ'], [' ', 'dow', '', 'dW'], ['', 'du', 'a', 'ʤu'], ['', 'dd', '', 'd'], ['', 'd', '', 'd'],
  ],
  e: [
    ['#:', 'e', ' ', ''], ["':^", 'e', ' ', ''], [' :', 'e', ' ', 'i'], ['#', 'ed', ' ', 'd'], ['#:', 'e', 'd ', ''], ['', 'ev', 'er', 'ɛv'],
    ['', 'e', '^%', 'i'], ['', 'eri', '#', 'iɹi'], ['', 'eri', '', 'ɛɹɪ'], ['#:', 'er', '#', 'əɹ'], ['', 'er', '#', 'ɛɹ'], ['', 'er', '', 'ɜɹ'],
    [' ', 'even', '', 'ivən'], ['#:', 'e', 'w', ''], ['@', 'ew', '', 'u'], ['', 'ew', '', 'ju'], ['', 'e', 'o', 'i'], ['#:s', 'es', ' ', 'ᵻz'],
    ['#:c', 'es', ' ', 'ᵻz'], ['#:g', 'es', ' ', 'ᵻz'], ['#:z', 'es', ' ', 'ᵻz'], ['#:x', 'es', ' ', 'ᵻz'], ['#:', 'e', 's ', ''], ['#:', 'ely', ' ', 'li'],
    ['#:', 'ement', '', 'mənt'], ['', 'eful', '', 'fʊl'], ['', 'ee', '', 'i'], ['', 'earn', '', 'ɜɹn'], [' ', 'ear', '^', 'ɜɹ'], ['', 'ead', '', 'ɛd'],
    ['#:', 'ea', ' ', 'iə'], ['', 'ea', 'su', 'ɛ'], ['', 'ea', '', 'i'], ['', 'eigh', '', 'A'], ['', 'ei', '', 'i'], [' ', 'eye', '', 'I'],
    ['', 'ey', '', 'i'], ['', 'eu', '', 'ju'], ['', 'e', '', 'ɛ'],
  ],
  f: [['', 'ful', '', 'fʊl'], ['', 'ff', '', 'f'], ['', 'f', '', 'f']],
  g: [
    ['', 'giv', '', 'ɡɪv'], [' ', 'g', 'i^', 'ɡ'], ['', 'ge', 't', 'ɡɛ'], ['su', 'gges', '', 'ɡʤɛs'], ['', 'gg', '', 'ɡ'], [' b#', 'g', '', 'ɡ'],
    ['', 'g', '+', 'ʤ'], ['', 'great', '', 'ɡɹAt'], ['#', 'gh', '', ''], ['', 'gh', '', 'ɡ'], ['', 'g', '', 'ɡ'],
  ],
  h: [[' ', 'hav', '', 'hæv'], [' ', 'here', '', 'hiɹ'], [' ', 'hour', '', 'Wəɹ'], ['', 'how', '', 'hW'], ['', 'h', '#', 'h'], ['', 'h', '', '']],
  i: [
    [' ', 'in', '', 'ɪn'], [' ', 'i', ' ', 'I'], ['', 'in', 'd', 'In'], ['', 'ier', '', 'iəɹ'], ['#:r', 'ied', '', 'id'], ['', 'ied', ' ', 'Id'],
    ['', 'ien', '', 'iɛn'], ['', 'ie', 't', 'Iɛ'], [' :', 'i', '%', 'I'], ['', 'i', '%', 'i'], ['', 'ie', '', 'i'], ['', 'i', '^+:#', 'ɪ'],
    ['', 'ir', '#', 'Iɹ'], ['', 'iz', '%', 'Iz'], ['', 'is', '%', 'Iz'], ['', 'i', 'd%', 'I'], ['+^', 'i', '^+', 'ɪ'], ['', 'i', 't%', 'I'],
    ['#:^', 'i', '^+', 'ɪ'], ['', 'i', '^+', 'I'], ['', 'ir', '', 'ɜɹ'], ['', 'igh', '', 'I'], ['', 'ild', '', 'Ild'], ['', 'ign', ' ', 'In'],
    ['', 'ign', '^', 'In'], ['', 'ign', '%', 'In'], ['', 'ique', '', 'ik'], ['', 'ia', '', 'iə'], ['', 'io', '', 'iO'], ['', 'i', '', 'ɪ'],
  ],
  j: [['', 'j', '', 'ʤ']],
  k: [[' ', 'k', 'n', ''], ['', 'k', '', 'k']],
  l: [['', 'lo', 'c#', 'lO'], ['l', 'l', '', ''], ['#:^', 'l', '%', 'əl'], ['', 'lead', '', 'lid'], ['', 'l', '', 'l']],
  m: [['', 'mov', '', 'muv'], ['', 'mm', '', 'm'], ['', 'm', '', 'm']],
  n: [['e', 'ng', '+', 'nʤ'], ['', 'ng', 'r', 'ŋɡ'], ['', 'ng', '#', 'ŋɡ'], ['', 'ngl', '%', 'ŋɡəl'], ['', 'ng', '', 'ŋ'], ['', 'nk', '', 'ŋk'], [' ', 'now', ' ', 'nW'], ['', 'nn', '', 'n'], ['', 'n', '', 'n']],
  o: [
    ['', 'of', ' ', 'əv'], ['', 'orough', '', 'ɜɹO'], ['#:', 'or', ' ', 'əɹ'], ['#:', 'ors', ' ', 'əɹz'], ['', 'or', '', 'ɔɹ'], [' ', 'one', '', 'wʌn'],
    ['', 'ow', '', 'O'], [' ', 'over', '', 'Ovəɹ'], ['', 'ov', '', 'ʌv'], ['', 'o', '^%', 'O'], ['', 'o', '^en', 'O'], ['', 'o', '^i#', 'O'],
    ['', 'ol', 'd', 'Ol'], ['', 'ought', '', 'ɔt'], ['', 'ough', '', 'ʌf'], [' ', 'ou', '', 'W'], ['h', 'ou', 's#', 'W'], ['', 'ous', '', 'əs'],
    ['', 'our', '', 'ɔɹ'], ['', 'ould', '', 'ʊd'], ['^', 'ou', '^l', 'ʌ'], ['', 'oup', '', 'up'], ['', 'ou', '', 'W'], ['', 'oy', '', 'Y'],
    ['', 'oing', '', 'Oɪŋ'], ['', 'oi', '', 'Y'], ['', 'oor', '', 'ɔɹ'], ['', 'ook', '', 'ʊk'], ['', 'ood', '', 'ʊd'], ['', 'oo', '', 'u'],
    ['', 'o', 'e', 'O'], ['', 'o', ' ', 'O'], ['', 'oa', '', 'O'], [' ', 'only', '', 'Onli'], [' ', 'once', '', 'wʌns'], ['', "on't", '', 'Ont'],
    ['c', 'o', 'n', 'ɑ'], ['', 'o', 'ng', 'ɔ'], [' :^', 'o', 'n', 'ʌ'], ['i', 'on', '', 'ən'], ['#:', 'on', ' ', 'ən'], ['#^', 'on', '', 'ən'],
    ['', 'o', 'st ', 'O'], ['', 'of', '^', 'ɔf'], ['', 'other', '', 'ʌðəɹ'], ['', 'oss', ' ', 'ɔs'], ['#:^', 'om', '', 'ʌm'], ['', 'o', '', 'ɑ'],
  ],
  p: [['', 'ph', '', 'f'], ['', 'peop', '', 'pip'], ['', 'pow', '', 'pW'], ['', 'put', ' ', 'pʊt'], ['', 'pp', '', 'p'], ['', 'p', '', 'p']],
  q: [['', 'quar', '', 'kwɔɹ'], ['', 'qu', '', 'kw'], ['', 'q', '', 'k']],
  r: [[' ', 're', '^#', 'ɹi'], ['', 'rr', '', 'ɹ'], ['', 'r', '', 'ɹ']],
  s: [
    ['', 'sh', '', 'ʃ'], ['#', 'sion', '', 'ʒən'], ['', 'some', '', 'sʌm'], ['#', 'sur', '#', 'ʒəɹ'], ['', 'sur', '#', 'ʃəɹ'], ['#', 'su', '#', 'ʒu'],
    ['#', 'ssu', '#', 'ʃu'], ['#', 'sed', ' ', 'zd'], ['#', 's', '#', 'z'], ['', 'said', '', 'sɛd'], ['^', 'sion', '', 'ʃən'], ['', 's', 's', ''],
    ['.', 's', ' ', 'z'], ['#:.e', 's', ' ', 'z'], ['#:^##', 's', ' ', 'z'], ['#:^#', 's', ' ', 's'], ['u', 's', ' ', 's'], [' :#', 's', ' ', 'z'],
    [' ', 'sch', '', 'sk'], ['', 's', 'c+', ''], ['#', 'sm', '', 'zm'], ['#', 'sn', "'", 'zᵊn'], ['', 's', '', 's'],
  ],
  t: [
    [' ', 'the', ' ', 'ðə'], ['', 'to', ' ', 'tu'], ['', 'that', ' ', 'ðæt'], [' ', 'this', ' ', 'ðɪs'], [' ', 'they', '', 'ðA'], [' ', 'there', '', 'ðɛɹ'],
    ['', 'ther', '', 'ðəɹ'], ['', 'their', '', 'ðɛɹ'], [' ', 'than', ' ', 'ðæn'], [' ', 'them', ' ', 'ðɛm'], ['', 'these', ' ', 'ðiz'], [' ', 'then', '', 'ðɛn'],
    ['', 'through', '', 'θɹu'], ['', 'those', '', 'ðOz'], ['', 'though', ' ', 'ðO'], [' ', 'thus', '', 'ðʌs'], ['', 'th', '', 'θ'], ['#:', 'ted', ' ', 'ᵻd'],
    ['s', 'ti', '#n', 'ʧ'], ['', 'ti', 'o', 'ʃ'], ['', 'ti', 'a', 'ʃ'], ['', 'tien', '', 'ʃən'], ['', 'tur', '#', 'ʧəɹ'], ['', 'tu', 'a', 'ʧu'],
    [' ', 'two', '', 'tu'], ['', 'tt', '', 't'], ['', 't', '', 't'],
  ],
  u: [
    [' ', 'un', 'i', 'jun'], [' ', 'un', '', 'ʌn'], [' ', 'upon', '', 'əpɔn'], ['@', 'ur', '#', 'ʊɹ'], ['', 'ur', '#', 'jʊɹ'], ['', 'ur', '', 'ɜɹ'],
    ['', 'u', '^ ', 'ʌ'], ['', 'u', '^^', 'ʌ'], ['', 'uy', '', 'I'], [' g', 'u', '#', ''], ['g', 'u', '%', ''], ['g', 'u', '#', 'w'], ['#n', 'u', '', 'ju'],
    ['@', 'u', '', 'u'], ['', 'u', '', 'ju'],
  ],
  v: [['', 'view', '', 'vju'], ['', 'v', '', 'v']],
  w: [
    [' ', 'were', '', 'wɜɹ'], ['', 'wa', 's', 'wɑ'], ['', 'wa', 't', 'wɑ'], ['', 'where', '', 'wɛɹ'], ['', 'what', '', 'wʌt'], ['', 'whol', '', 'hOl'],
    ['', 'who', '', 'hu'], ['', 'wh', '', 'w'], ['', 'war', '', 'wɔɹ'], ['', 'wor', '^', 'wɜɹ'], ['', 'wr', '', 'ɹ'], ['', 'w', '', 'w'],
  ],
  x: [[' ', 'x', '', 'z'], ['', 'x', '', 'ks']],
  y: [
    ['', 'young', '', 'jʌŋ'], [' ', 'you', '', 'ju'], [' ', 'yes', '', 'jɛs'], [' ', 'y', '', 'j'], ['#:^', 'y', ' ', 'i'], ['#:^', 'y', 'i', 'i'],
    [' :', 'y', ' ', 'I'], [' :', 'y', '#', 'I'], [' :', 'y', '^+:#', 'ɪ'], [' :', 'y', '^#', 'I'], ['', 'y', '', 'ɪ'],
  ],
  z: [['', 'zz', '', 'z'], ['', 'z', '', 'z']],
};
for (const k of Object.keys(R)) R[k].sort((a, b) => b[1].length - a[1].length);

const PHONE_VOWELS = new Set('AIOWYiuæɑɔəɛɜɪʊʌᵻ');
const REDUCED = new Set('æʌɑ');
/** Unstressed starts: the stress goes on the next syllable ("become", "remove", "connect"). */
const UNSTRESSED_PREFIX = /^(a|be|de|re|con|com|ex|pro|per|pre|for|mis|un)(?=[a-z]{3})/;

/** A word's letters as phonemes, before the stress is placed. */
function sounds(word) {
  let out = '';
  for (let i = 0; i < word.length;) {
    const list = R[word[i]];
    if (!list) { i++; continue; }
    let hit = null;
    for (const r of list) {
      const [left, letters, right] = r;
      if (word.startsWith(letters, i) && matches(word, i, left, -1) && matches(word, i + letters.length, right, 1)) { hit = r; break; }
    }
    if (!hit) { i++; continue; }
    out += hit[3];
    i += hit[1].length;
  }
  return out;
}

/** The stress, on one vowel: the first, or the second after an unstressed prefix or before -tion/-ic endings. */
function stress(word, ps) {
  const vowels = [];
  [...ps].forEach((c, i) => { if (PHONE_VOWELS.has(c) && c !== 'ə' && c !== 'ᵻ') vowels.push(i); });
  if (!vowels.length) return ps;
  let k = 0;
  if (vowels.length > 1 && UNSTRESSED_PREFIX.test(word)) k = 1;
  if (/(tion|sion|ic|ical|ity|ian)$/.test(word) && vowels.length > 1) k = vowels.length - (/(ity|ical)$/.test(word) ? 3 : 2);
  k = Math.max(0, Math.min(vowels.length - 1, k));
  // English weakens the short vowels it does not stress ("about", "lemon"): those become a schwa.
  const chars = [...ps].map((c, i) => (i !== vowels[k] && REDUCED.has(c) ? 'ə' : c));
  // misaki writes the stress mark just before the stressed vowel ("həlˈO").
  const at = vowels[k];
  return chars.slice(0, at).join('') + 'ˈ' + chars.slice(at).join('');
}

/** A lowercase word to misaki's phonemes, by the rules. '' for nothing to say. */
function spell(word) {
  const w = String(word || '').toLowerCase().replace(/[^a-z']/g, '');
  if (!w) return '';
  return stress(w, sounds(w));
}

module.exports = { spell, sounds };
