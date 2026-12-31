// Maya's pronouncer: English text to the phonemes Kokoro reads, with no GPL code. Words are looked up in misaki's US
// dictionaries (hexgrad/misaki, Apache-2.0, shipped in src/maya with its licence); what is not there is worked out by
// stems (-s, -ed, -ing), parts (camelCase, compounds, letters of an abbreviation) and, last, spelling rules
// (maya-rules.js). The lookup follows misaki's en.py Lexicon (Apache-2.0), without its part-of-speech tagger: a word
// with several readings takes its default one.
// No Electron here: the logic is tested by test/run.js.
const fs = require('fs');
const path = require('path');
const rules = require('./maya-rules.js');

const PRIMARY = 'ˈ', SECONDARY = 'ˌ';
const VOWELS = new Set('AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ');
const CONSONANTS = new Set('bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ');
const US_TAUS = new Set('AIOWYiuæɑəɛɪɹʊʌ');
const PUNCTS = ';:,.!?—…"“”';
/** Every symbol Kokoro v1.0's tokenizer keeps (its tokenizer.json): anything else would be dropped by it anyway. */
const KOKORO_VOCAB = new Set(';:,.!?—…"()“” ̃ʣʥʦʨᵝꭧAIOQSTWYᵊabcdefhijklmnopqrstuvwxyzɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ');

/** misaki's apply_stress: none (null), all removed (< -1), primary made secondary (-1 or 0), or added where missing. */
function applyStress(ps, stress) {
  if (ps == null || stress == null) return ps;
  const has = (c) => ps.includes(c);
  const restress = (p) => {
    const ips = [...p].map((c, i) => [i, c]);
    for (const [i, c] of ips) {
      if (c !== PRIMARY && c !== SECONDARY) continue;
      const j = ips.slice(i).find(([, v]) => VOWELS.has(v));
      if (j) ips[i] = [j[0] - 0.5, c];
    }
    return ips.sort((a, b) => a[0] - b[0]).map(([, c]) => c).join('');
  };
  const noVowel = () => ![...ps].some((c) => VOWELS.has(c));
  if (stress < -1) return ps.replaceAll(PRIMARY, '').replaceAll(SECONDARY, '');
  if (stress === -1 || ((stress === 0 || stress === -0.5) && has(PRIMARY))) return ps.replaceAll(SECONDARY, '').replaceAll(PRIMARY, SECONDARY);
  if ((stress === 0 || stress === 0.5 || stress === 1) && !has(PRIMARY) && !has(SECONDARY)) return noVowel() ? ps : restress(SECONDARY + ps);
  if (stress >= 1 && !has(PRIMARY) && has(SECONDARY)) return ps.replace(SECONDARY, PRIMARY);
  if (stress > 1 && !has(PRIMARY) && !has(SECONDARY)) return noVowel() ? ps : restress(PRIMARY + ps);
  return ps;
}

// ---- numbers, as words ----
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
function under1000(n) {
  const out = [];
  if (n >= 100) { out.push(ONES[Math.floor(n / 100)], 'hundred'); n %= 100; }
  if (n >= 20) { out.push(n % 10 ? `${TENS[Math.floor(n / 10)]}-${ONES[n % 10]}` : TENS[Math.floor(n / 10)]); }
  else if (n > 0 || !out.length) out.push(ONES[n]);
  return out.join(' ');
}
/** 2450 → "two thousand four hundred fifty". Whole numbers up to the trillions; larger ones are read digit by digit. */
function cardinal(n) {
  if (!Number.isSafeInteger(n) || n < 0 || n >= 1e15) return String(n).split('').map((d) => ONES[+d] ?? d).join(' ');
  if (n === 0) return 'zero';
  const out = [];
  for (const [size, name] of SCALES) if (n >= size) { out.push(under1000(Math.floor(n / size)), name); n %= size; }
  if (n) out.push(under1000(n));
  return out.join(' ');
}
const ORDINAL_WORDS = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
function ordinal(n) {
  const words = cardinal(n);
  return words.replace(/([a-z]+)$/, (w) => ORDINAL_WORDS[w] || (w.endsWith('y') ? `${w.slice(0, -1)}ieth` : `${w}th`));
}
/** 1984 → "nineteen eighty-four", 2026 → "twenty twenty-six", 2005 → "two thousand five", 1900 → "nineteen hundred". */
function year(n) {
  const hi = Math.floor(n / 100), lo = n % 100;
  if (n >= 2000 && n < 2010) return cardinal(n);
  if (lo === 0) return `${cardinal(hi)} hundred`;
  return `${cardinal(hi)} ${lo < 10 ? `oh ${ONES[lo]}` : cardinal(lo)}`;
}
const digits = (s) => s.split('').map((d) => ONES[+d]).join(' ');
/** "3.25" → "three point two five"; "2,450" → "two thousand four hundred fifty". */
function numberWords(raw) {
  const s = raw.replace(/,/g, '');
  if (/^\d+\.\d+$/.test(s)) { const [i, f] = s.split('.'); return `${cardinal(+i)} point ${digits(f)}`; }
  if (/^0\d/.test(s) || s.length > 15) return digits(s);
  return cardinal(+s);
}

const CURRENCY = { $: ['dollar', 'dollars', 'cent', 'cents'], '£': ['pound', 'pounds', 'penny', 'pence'], '€': ['euro', 'euros', 'cent', 'cents'], '₹': ['rupee', 'rupees', 'paisa', 'paise'] };
const MONEY = /([$£€₹])\s?(\d[\d,]*)(?:\.(\d{1,2}))?(?:\s?(thousand|million|billion|trillion|[kKmMbB])\b)?/g;
const BIG = { k: 'thousand', m: 'million', b: 'billion' };

/**
 * Text as it should be read: markdown, links and symbols turned into words, numbers spelled out. What a reply shows
 * (code, a path, a link) is said briefly, never letter by letter.
 */
function normalize(text) {
  let t = String(text || '');
  t = t.replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]*)`/g, '$1');
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, 'a link').replace(/\bwww\.\S+/g, 'a link');
  t = t.replace(/[*_#>|~]+/g, ' ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/–/g, '-');
  t = t.replace(MONEY, (m, sym, whole, cents, scale) => {
    const [one, many, cent, centsName] = CURRENCY[sym];
    const n = +whole.replace(/,/g, '');
    if (scale) return `${numberWords(whole)}${cents ? ` point ${digits(cents)}` : ''} ${BIG[scale.toLowerCase()] || scale} ${many}`;
    const c = cents ? +(cents.length === 1 ? `${cents}0` : cents) : 0;
    const parts = [];
    if (n || !c) parts.push(`${cardinal(n)} ${n === 1 ? one : many}`);
    if (c) parts.push(`${cardinal(c)} ${c === 1 ? cent : centsName}`);
    return parts.join(' and ');
  });
  t = t.replace(/(\d[\d,]*(?:\.\d+)?)\s?%/g, (m, n) => `${numberWords(n)} percent`);
  t = t.replace(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s?([ap])\.?m\.?(?![\w.])/gi, (m, h, mm, ap) => `${clock(+h, +mm)} ${ap.toUpperCase()} M`);
  t = t.replace(/\b(\d{1,2}):(\d{2})\b/g, (m, h, mm) => clock(+h, +mm));
  t = t.replace(/\b(\d+)(st|nd|rd|th)\b/gi, (m, n) => ordinal(+n));
  t = t.replace(/(\d)\s?-\s?(?=\d)/g, '$1 to ');
  t = t.replace(/(?<![\d.])\b(1[1-9]\d\d|20\d\d)\b(?![\d,.]\d)(?!s\b)/g, (m, y) => year(+y));
  t = t.replace(/\b(1[1-9]\d0|20\d0)s\b/g, (m, y) => year(+y).replace(/(\w+)$/, (w) => (w.endsWith('y') ? `${w.slice(0, -1)}ies` : `${w}s`)));
  t = t.replace(/\d[\d,]*(?:\.\d+)?/g, (m) => (/^\d{1,3}(,\d{3})+(\.\d+)?$|^\d+(\.\d+)?$/.test(m) ? ` ${numberWords(m)} ` : ` ${m.split(',').map(numberWords).join(', ')} `));
  t = t.replace(/\s&\s/g, ' and ').replace(/\s\+\s/g, ' plus ').replace(/\s=\s/g, ' equals ').replace(/@/g, ' at ');
  t = t.replace(/(\p{L})\/(?=\p{L})/gu, '$1 or ').replace(/[\\/]+/g, ' ');
  t = t.replace(/[[\]{}<>^]/g, ' ').replace(/\(/g, ', ').replace(/\)/g, ', ');
  t = t.replace(/\s*\n\s*\n\s*/g, '. ').replace(/\s+/g, ' ').replace(/\s+([,.!?;:])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1');
  return t.trim();
}
function clock(h, m) {
  if (m === 0) return `${cardinal(h)} o'clock`;
  return `${cardinal(h)} ${m < 10 ? `oh ${ONES[m]}` : cardinal(m)}`;
}

// ---- the dictionary ----
/** misaki's grow_dictionary: "hello" also answers "Hello", and "Paris" also "paris". */
function grow(d) {
  const e = {};
  for (const [k, v] of Object.entries(d)) {
    if (k.length < 2) continue;
    const cap = k[0].toUpperCase() + k.slice(1).toLowerCase();
    if (k === k.toLowerCase()) { if (k !== cap) e[cap] = v; }
    else if (k === cap) e[k.toLowerCase()] = v;
  }
  return Object.assign(e, d);
}

const isAlpha = (w) => /^[A-Za-z]+$/.test(w);
const lower = (w) => w.toLowerCase();
const upper = (w) => w.toUpperCase();

class Lexicon {
  /** golds, silvers: misaki's us_gold.json and us_silver.json, parsed. */
  constructor(golds, silvers) {
    this.golds = grow(golds);
    this.silvers = grow(silvers);
  }

  /** Letters said one by one ("PDF"): each letter's name, the last one stressed. */
  letters(word) {
    const ps = [...word].filter((c) => /[A-Za-z]/.test(c)).map((c) => this.golds[upper(c)]);
    if (!ps.length || ps.some((p) => p == null)) return null;
    const joined = applyStress(ps.join(''), 0);
    const i = joined.lastIndexOf(SECONDARY);
    return i < 0 ? joined : joined.slice(0, i) + PRIMARY + joined.slice(i + 1);
  }

  known(word) {
    if (word in this.golds || word in this.silvers) return true;
    if (!isAlpha(word.replace(/'/g, ''))) return false;
    if (word.length === 1) return true;
    if (word === upper(word) && lower(word) in this.golds) return true;
    return word.slice(1) === upper(word.slice(1));
  }

  lookup(word, stress, ctx) {
    if (word === upper(word) && !(word in this.golds)) word = lower(word);
    let ps = this.golds[word];
    if (ps == null) ps = this.silvers[word];
    if (ps && typeof ps === 'object') ps = ctx && ctx.futureVowel == null && 'None' in ps ? ps.None : ps.DEFAULT;
    if (ps == null) return this.letters(word);
    return applyStress(ps, stress);
  }

  special(word, ctx) {
    if (word === 'a' || word === 'A') return word === 'a' ? 'ɐ' : 'ˈA';
    if (word === 'an' || word === 'An') return 'ɐn';
    if (word === 'I') return `${SECONDARY}I`;
    if (word === 'to' || word === 'To') return ctx.futureVowel == null ? this.golds.to : ctx.futureVowel ? 'tʊ' : 'tə';
    if (word === 'the' || word === 'The') return ctx.futureVowel === true ? 'ði' : 'ðə';
    if (word === 'in' || word === 'In') return ctx.futureVowel == null ? `${PRIMARY}ɪn` : 'ɪn';
    return null;
  }

  s(stem) {
    if (!stem) return null;
    const last = stem.at(-1);
    if ('ptkfθ'.includes(last)) return `${stem}s`;
    if ('szʃʒʧʤ'.includes(last)) return `${stem}ᵻz`;
    return `${stem}z`;
  }
  stemS(word, stress, ctx) {
    if (word.length < 3 || !word.endsWith('s')) return null;
    let stem;
    if (!word.endsWith('ss') && this.known(word.slice(0, -1))) stem = word.slice(0, -1);
    else if ((word.endsWith("'s") || (word.length > 4 && word.endsWith('es') && !word.endsWith('ies'))) && this.known(word.slice(0, -2))) stem = word.slice(0, -2);
    else if (word.length > 4 && word.endsWith('ies') && this.known(`${word.slice(0, -3)}y`)) stem = `${word.slice(0, -3)}y`;
    else return null;
    return this.s(this.lookup(stem, stress, ctx));
  }
  ed(stem) {
    if (!stem) return null;
    const last = stem.at(-1);
    if ('pkfθʃsʧ'.includes(last)) return `${stem}t`;
    if (last === 'd') return `${stem}ᵻd`;
    if (last !== 't') return `${stem}d`;
    if (stem.length < 2) return `${stem}ɪd`;
    if (US_TAUS.has(stem.at(-2))) return `${stem.slice(0, -1)}ɾᵻd`;
    return `${stem}ᵻd`;
  }
  stemEd(word, stress, ctx) {
    if (word.length < 4 || !word.endsWith('d')) return null;
    let stem;
    if (!word.endsWith('dd') && this.known(word.slice(0, -1))) stem = word.slice(0, -1);
    else if (word.length > 4 && word.endsWith('ed') && !word.endsWith('eed') && this.known(word.slice(0, -2))) stem = word.slice(0, -2);
    else if (word.length > 4 && word.endsWith('ied') && this.known(`${word.slice(0, -3)}y`)) stem = `${word.slice(0, -3)}y`;
    else return null;
    return this.ed(this.lookup(stem, stress, ctx));
  }
  ing(stem) {
    if (!stem) return null;
    if (stem.length > 1 && stem.at(-1) === 't' && US_TAUS.has(stem.at(-2))) return `${stem.slice(0, -1)}ɾɪŋ`;
    return `${stem}ɪŋ`;
  }
  stemIng(word, stress, ctx) {
    if (word.length < 5 || !word.endsWith('ing')) return null;
    let stem;
    if (word.length > 5 && this.known(word.slice(0, -3))) stem = word.slice(0, -3);
    else if (this.known(`${word.slice(0, -3)}e`)) stem = `${word.slice(0, -3)}e`;
    else if (word.length > 5 && /([bcdgklmnprstvxz])\1ing$|cking$/.test(word) && this.known(word.slice(0, -4))) stem = word.slice(0, -4);
    else return null;
    return this.ing(this.lookup(stem, stress, ctx));
  }

  /** misaki's get_word, without tags: the dictionary, then the word's stems. null when none of them knows it. */
  word(word, stress, ctx) {
    const sp = this.special(word, ctx);
    if (sp != null) return sp;
    const wl = lower(word);
    if (word.length > 1 && isAlpha(word.replace(/'/g, '')) && word !== wl && !(word in this.golds) && !(word in this.silvers)
      && (word === upper(word) || word.slice(1) === lower(word.slice(1)))
      && (wl in this.golds || wl in this.silvers || this.stemS(wl, stress, ctx) || this.stemEd(wl, stress, ctx) || this.stemIng(wl, stress, ctx))) word = wl;
    if (word in this.golds || word in this.silvers) return this.lookup(word, stress, ctx);
    if (word.endsWith("s'") && `${word.slice(0, -2)}'s` in this.golds) return this.lookup(`${word.slice(0, -2)}'s`, stress, ctx);
    if (word.endsWith("'") && this.known(word.slice(0, -1))) return this.lookup(word.slice(0, -1), stress, ctx);
    return this.stemS(word, stress, ctx) ?? this.stemEd(word, stress, ctx) ?? this.stemIng(word, stress == null ? 0.5 : stress, ctx);
  }

  /** A word the dictionary does not hold whole: its parts, its letters, or the spelling rules. Never null. */
  unknown(word, stress, ctx) {
    // camelCase and PascalCase: "FriedLiver", "PowerShell", "iPhone".
    const parts = word.match(/[A-Z]?[a-z]+(?:'[a-z]+)?|[A-Z]+(?![a-z])|[A-Z]/g);
    if (parts && parts.length > 1 && parts.join('') === word.replace(/[^A-Za-z']/g, '')) return this.join(parts.map((p, i) => this.say(p, i ? -1 : stress, ctx)));
    // An abbreviation: short and all capitals ("PDF", "API"), or no vowel letter at all ("npm").
    if ((word === upper(word) && word.length <= 5) || !/[aeiouyAEIOUY]/.test(word)) { const l = this.letters(word); if (l) return l; }
    // Two known words written as one ("loopback", "walkthrough").
    const w = lower(word);
    let best = null;
    for (let i = 3; i <= w.length - 3; i++) {
      const a = w.slice(0, i), b = w.slice(i);
      if (!(a in this.golds) || !this.known(b)) continue;
      const pb = this.word(b, null, ctx);
      if (pb == null) continue;
      const score = Math.min(a.length, b.length);
      if (!best || score > best.score) best = { score, ps: this.join([this.lookup(a, stress, ctx), applyStress(pb, -1)]) };
    }
    if (best) return best.ps;
    return applyStress(rules.spell(w), stress == null ? null : Math.max(stress, 0.5)) || this.letters(word) || '';
  }

  join(list) { return list.filter(Boolean).join(''); }

  /** One word as phonemes: its capitals set its stress as misaki's cap_stresses do (0.5, or 2 for all capitals). */
  say(word, stress, ctx) {
    if (stress === undefined) stress = word === lower(word) ? null : word === upper(word) && word.length > 1 ? 2 : 0.5;
    return this.word(word, stress, ctx) ?? this.unknown(word, stress, ctx);
  }
}

/** The first sound of a word's phonemes: a vowel (true), a consonant (false), or a pause (null), as misaki's context. */
function nextVowel(ps, before) {
  for (const c of ps || '') {
    if (VOWELS.has(c)) return true;
    if (CONSONANTS.has(c)) return false;
    if (PUNCTS.includes(c) && !'"“”'.includes(c)) return null;
  }
  return before;
}

const TOKEN = /[A-Za-z][A-Za-z']*|[;:,.!?—…"“”]+|-+|\S/g;

/** Text to Kokoro's phonemes, in one string: words separated by spaces, punctuation kept where it was. */
function phonemize(lexicon, text) {
  const tokens = normalize(text).match(TOKEN) || [];
  const out = new Array(tokens.length);
  let ctx = { futureVowel: null };
  for (let i = tokens.length - 1; i >= 0; i--) {
    const tk = tokens[i];
    let ps;
    if (/^[;:,.!?—…"“”]+$/.test(tk)) ps = tk;
    else if (/^-+$/.test(tk)) ps = tk.length > 1 ? '—' : '';
    else if (/^[A-Za-z]/.test(tk)) {
      // A hyphenated word the dictionary holds whole ("Wi-Fi") was split by the tokenizer: words are looked up alone.
      ps = lexicon.say(tk.replace(/'+$/, ''), undefined, ctx);
    } else ps = '';
    out[i] = ps;
    ctx = { futureVowel: nextVowel(ps, ctx.futureVowel) };
  }
  let s = '';
  for (let i = 0; i < tokens.length; i++) {
    const ps = out[i];
    if (!ps) continue;
    const punct = /^[;:,.!?—…"“”]+$/.test(ps);
    if (s && !punct && !s.endsWith(' ')) s += ' ';
    s += ps;
    if (punct && !/["“]$/.test(ps)) s += ' ';
  }
  // Kokoro v1.0 reads misaki's flap as T, and a glottal stop as t (misaki's G2P before its version 2.0).
  s = s.replace(/ɾ/g, 'T').replace(/ʔ/g, 't');
  return [...s].filter((c) => c === ' ' || KOKORO_VOCAB.has(c)).join('').replace(/\s+/g, ' ').trim();
}

/** The most phonemes Kokoro takes at once (its context is 512 tokens, two of them the pads). */
const MAX_PHONEMES = 510;

/**
 * Text in the pieces Maya says one after another: whole sentences, each short enough for the model, so the first can
 * play while the next is made. A sentence too long for one piece is cut at a comma, then at a space.
 */
function sentences(text) {
  const t = normalize(text);
  const parts = t.match(/[^.!?…]+(?:[.!?…]+["”]?|$)/g) || [];
  const out = [];
  for (let p of parts.map((x) => x.trim()).filter((x) => /[A-Za-z0-9]/.test(x))) {
    // "Hi, I'm Maya.": the voice runs the greeting into the name, comma or not (no pause at all, measured), so the
    // greeting is a piece of its own, with a pause of our choosing after it (maya.js GREETING_MS).
    const hi = GREETING.exec(p);
    if (hi) { out.push(`${hi[1]},`); p = p.slice(hi[0].length); }
    // A long sentence is said clause by clause (at a comma, semicolon or colon), so its start plays sooner; a clause
    // too short to sound natural alone stays with the next.
    if (p.length <= LONG_SENTENCE) {
      // Give the first breath a head start, but keep short tails and lists together.
      const intro = !out.length && p.match(/^([^,;:]{19,}[,;:]) +(.{20,})$/);
      if (intro) out.push(intro[1], intro[2]);
      else out.push(p);
      continue;
    }
    let held = '';
    const first = out.length;
    for (const clause of p.match(/[^,;:]+(?:[,;:]+|$)/g) || [p]) {
      held = held ? `${held} ${clause.trim()}` : clause.trim();
      if (held.length >= SHORT_CLAUSE) { out.push(held); held = ''; }
    }
    // A short end ("…, not yet saved.") joins this sentence's last clause rather than standing alone.
    if (held) { if (out.length > first) out[out.length - 1] += ` ${held}`; else out.push(held); }
  }
  return out;
}
/** A sentence longer than this many characters is said in clauses; a clause shorter than SHORT_CLAUSE is not alone. */
const LONG_SENTENCE = 90;
const SHORT_CLAUSE = 30;
/** A greeting, then who speaks: "Hi, I'm…", "Hello, I am…", "Hi I'm…". Not "Hi, please open…". */
const GREETING = /^(Hi|Hello|Hey),?\s+(?=(?:I'm|I’m|I am|my name)\b)/i;
const GREETS = /^(?:Hi|Hello|Hey),$/i;
/**
 * The first piece of an answer is short, so that she begins soon: her sound takes about as long to make as to say on a
 * small or busy computer, and nothing is heard before the first piece is whole. Cut where a voice may break off without
 * a comma: before a joining word.
 */
const FIRST_LONG = 42;
const FIRST_MIN = 18;
function shortFirst(pieces) {
  const at = pieces.findIndex((p) => !GREETS.test(p));
  const first = pieces[at];
  if (!first || first.length <= FIRST_LONG) return pieces;
  const cuts = [...first.matchAll(/ (?=(?:and|but|or|so|because|which|that|while|when|with|from|into|is|are|was|were|has|have|in|on|at|for|to) )/g)].map((m) => m.index).filter((i) => i >= FIRST_MIN && first.length - i > 12);
  const cut = cuts.find((i) => i <= FIRST_LONG);
  return cut === undefined ? pieces : [...pieces.slice(0, at), first.slice(0, cut), first.slice(cut + 1), ...pieces.slice(at + 1)];
}
function chunks(lexicon, text) {
  const out = [];
  for (const sentence of shortFirst(sentences(text))) {
    const ps = phonemize(lexicon, sentence);
    if (!ps) continue;
    if (GREETS.test(sentence)) { out.push({ text: sentence, phonemes: ps, greeting: true }); continue; }
    if (ps.length <= MAX_PHONEMES) { out.push({ text: sentence, phonemes: ps }); continue; }
    let rest = ps;
    while (rest.length > MAX_PHONEMES) {
      let cut = rest.lastIndexOf(', ', MAX_PHONEMES);
      if (cut < MAX_PHONEMES / 3) cut = rest.lastIndexOf(' ', MAX_PHONEMES);
      if (cut < 1) cut = MAX_PHONEMES;
      out.push({ text: sentence, phonemes: rest.slice(0, cut + 1).trim() });
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) out.push({ text: sentence, phonemes: rest });
  }
  // A standalone comma-ended clause can yield NaNs with the pinned FP16
  // model. Close the phoneme sequence without changing the visible words.
  for (const piece of out) piece.phonemes = piece.phonemes.replace(/[,;:]$/, '.');
  return out;
}

/** The dictionaries shipped with the app (src/maya), read once. */
let shipped = null;
function lexicon(dir = path.join(__dirname, 'maya')) {
  if (shipped && shipped.dir === dir) return shipped.lexicon;
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  shipped = { dir, lexicon: new Lexicon(read('us_gold.json'), read('us_silver.json')) };
  return shipped.lexicon;
}

module.exports = { Lexicon, lexicon, phonemize, chunks, sentences, normalize, cardinal, ordinal, year, applyStress, MAX_PHONEMES, KOKORO_VOCAB };
