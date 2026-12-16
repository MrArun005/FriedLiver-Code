// Text as a person reads it, before any risk word is looked for in it: a control's name, a page's words, typed text.
//
// Portions (the invisible characters, the lookalike letters, NFKC folding and reading an id's underscores as spaces)
// are adapted from Freefall, src/freefall/decide/local.py (normalize, readings, risky), under the MIT License:
//
//   MIT License
//
//   Copyright (c) 2026 Freefall contributors
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy
//   of this software and associated documentation files (the "Software"), to deal
//   in the Software without restriction, including without limitation the rights
//   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//   copies of the Software, and to permit persons to whom the Software is
//   furnished to do so, subject to the following conditions:
//
//   The above copyright notice and this permission notice shall be included in all
//   copies or substantial portions of the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
//   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
//   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
//   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
//   SOFTWARE.
//
// See THIRD-PARTY-NOTICES.md at the repository root.

/**
 * Characters an app or a page can put inside a word that draw nothing: zero-width space, joiners, word joiner, BOM,
 * soft hyphen, the bidi controls and isolates, variation selectors, Hangul fillers. "Pa\u200by" reads as Pay.
 */
// The class lists single code points on purpose (combining grapheme joiner and the variation selectors among them).
// eslint-disable-next-line no-misleading-character-class
const INVISIBLE = /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]/g;

/**
 * Cyrillic and Greek letters drawn like Latin ones ("Рау" in Cyrillic reads as Pay). Applied to a second reading only,
 * so words in those scripts still read as themselves.
 */
const LOOKALIKES: Record<string, string> = {
  а: 'a', в: 'b', е: 'e', ё: 'e', і: 'i', ї: 'i', ј: 'j', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', ѕ: 's', ԁ: 'd', ԛ: 'q', ԝ: 'w', һ: 'h', ӏ: 'l',
  А: 'A', В: 'B', Е: 'E', Ё: 'E', І: 'I', Ї: 'I', Ј: 'J', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X', Ѕ: 'S', Ԁ: 'D', Ԛ: 'Q', Ԝ: 'W', Һ: 'H', Ӏ: 'l',
  α: 'a', β: 'b', ε: 'e', η: 'n', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x', ϲ: 'c', ϳ: 'j',
  Α: 'A', Β: 'B', Ε: 'E', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X', Ζ: 'Z',
};
const LOOKALIKE = new RegExp(`[${Object.keys(LOOKALIKES).join('')}]`, 'g');

/** Suffixes an id gives a control: a PascalCase id ending in one is split into words (SendButton, PayNowBtn). */
const ID_SUFFIX = /(?:Btn|Button|Link|Icon|Cta|CTA|Action|Control|Ctrl|Input|Field)$/;

/**
 * An id or class name split into words: send_button, sendBtn, btn-pay, submitOrder2, PayNowButton. A camelCase token
 * (it starts in lower case) or a PascalCase one that ends like an id is split at its humps; a name like PayPal or
 * YouTube is left whole. Underscores read as spaces (a word boundary never found "send" in "send_button"), and so do
 * Latin letters running into digits ("pay2" is "pay 2").
 */
export function splitIds(text: string): string {
  return text
    .replace(/_+/g, ' ')
    .replace(/[\p{L}\p{N}]+/gu, (tok) => {
      if (!/[a-z][A-Z]/.test(tok) || !(/^[a-z]/.test(tok) || ID_SUFFIX.test(tok))) return tok;
      return tok.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
    })
    .replace(/([A-Za-z])(\d)|(\d)([A-Za-z])/g, (_m, a, b, c, d) => (a ? `${a} ${b}` : `${c} ${d}`));
}

/**
 * The text as a reader sees it: compatibility forms folded (full-width Ｐａｙ, math 𝐏𝐚𝐲 and ligatures read as Pay),
 * invisible characters dropped, ids split into words, runs of white space on a line as one space. Case is kept: the word lists
 * match case-insensitively.
 */
export function readable(text: string): string {
  return splitIds(text.normalize('NFKC').replace(INVISIBLE, '')).replace(/[^\S\n]+/g, ' ');
}

/** Only what draws nothing taken out, and compatibility forms folded: for text whose words stay as written (addresses, amounts). */
export const plainText = (text: string): string => text.normalize('NFKC').replace(INVISIBLE, '');

/** Cyrillic and Greek lookalike letters as the Latin ones they imitate. */
export const unLookalike = (text: string): string => text.replace(LOOKALIKE, (c) => LOOKALIKES[c] ?? c);

/** The ways a risk check reads a text: as a reader sees it, and again with lookalike letters taken as Latin. */
export function readings(text: string): string[] {
  const r = readable(text);
  const l = unLookalike(r);
  return l === r ? [r] : [r, l];
}

/** A line break by any name: LF, CR, NEL, the Unicode line and paragraph separators. Typed, each is Return. */
// eslint-disable-next-line no-control-regex
export const hasLineBreak = (text: string): boolean => /[\n\r\u0085\u2028\u2029\u000b\u000c]/.test(text);

/**
 * Buttons that back out of a dialog (after Freefall's BACKS_OUT): Cancel, Not now, Keep editing, Back, Dismiss, Never
 * mind, and the same in the other languages. Pressing one in "Delete draft?" deletes nothing, so the dialog's question
 * does not make it caution; a name that is itself risky ("Cancel subscription") still is. A bare "No" is not one: in
 * "Keep your changes?" it throws them away.
 */
const BACKS_OUT = /^(cancel|not now|keep( editing| draft| it| changes| file)?|back|go back|dismiss|never ?mind|cancelar|annuler|abbrechen|zurück|retour|volver|voltar|キャンセル|取消|إلغاء|الغاء|रद्द करें|रद्द)$/i;
export const backsOut = (label: string): boolean => BACKS_OUT.test(readable(label).trim().replace(/[.…!]+$/, ''));
