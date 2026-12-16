// Word checks read a name, a page and typed text as a person sees them (src/shared/readText.ts): hidden characters,
// lookalike letters, full-width forms and ids do not hide a risk word, and words that only name a record do not raise one.
import { describe, expect, it } from 'vitest';
import { aroundRisk, backsOut, controlRisk, dialogRisk, isVagueControl, pageQuestions, questionRisk, returnRisk, webRisk, withoutRecords } from '../src/shared/appControlMode';
import { hasLineBreak, readable, readings, splitIds, unLookalike } from '../src/shared/readText';
import { isSecretName } from '../src/shared/riskWords';
import { ruleCheck } from '../src/shared/secondCheck';

const ZWSP = '​';

describe('hidden characters', () => {
  it('a zero-width space, joiner, word joiner, BOM, soft hyphen or bidi mark inside a word hides nothing', () => {
    expect(controlRisk(`Pa${ZWSP}y`)).toBe('money');
    expect(controlRisk('Pa‌y now')).toBe('money');
    expect(controlRisk('Pl‍ace order')).toBe('money');
    expect(controlRisk('Se⁠nd')).toBe('send');
    expect(controlRisk('﻿Delete')).toBe('caution');
    expect(controlRisk('De­lete')).toBe('caution');
    expect(controlRisk('⁦Pay⁩')).toBe('money');
    expect(controlRisk('‎Pay‏')).toBe('money');
    expect(controlRisk('Sub͏mit')).toBe('send');
    expect(readable(`Pa${ZWSP}y`)).toBe('Pay');
  });

  it('on a page and in a dialog too', () => {
    expect(aroundRisk(`Pla${ZWSP}ce or⁠der`)).toBe('money');
    expect(questionRisk(`De${ZWSP}lete this draft?`)).toBe('caution');
    expect(pageQuestions(`Your cart.\nDe${ZWSP}lete it perma­nently?`)).toBe('Delete it permanently?');
    // A vaguely named button stays vague with a hidden character in it.
    expect(isVagueControl(`Con${ZWSP}tinue`)).toBe(true);
  });

  it('in a password field name', () => {
    expect(isSecretName(`Pass${ZWSP}word`)).toBe(true);
    expect(isSecretName('Pass­word:')).toBe(true);
  });
});

describe('lookalike letters and compatibility forms', () => {
  it('Cyrillic and Greek letters drawn like Latin ones read as Latin', () => {
    expect(controlRisk('Рау')).toBe('money'); // Cyrillic Р, а, у
    expect(controlRisk('Ѕеnd')).toBe('send'); // Cyrillic Ѕ, е
    expect(controlRisk('Dеlеtе')).toBe('caution'); // Cyrillic е
    expect(controlRisk('Ρay now')).toBe('money'); // Greek Ρ
    expect(controlRisk('Вuу now')).toBe('money');
    expect(isSecretName('Раssword')).toBe(true);
    expect(unLookalike('Рау')).toBe('Pay');
  });

  it('words really in those scripts still read as themselves', () => {
    expect(readings('Привет')[0]).toBe('Привет');
    expect(controlRisk('Привет')).toBe('none');
    expect(controlRisk('Ελληνικά')).toBe('none');
  });

  it('full-width, mathematical and other compatibility forms fold (NFKC)', () => {
    expect(controlRisk('Ｐａｙ')).toBe('money');
    expect(controlRisk('ＳＥＮＤ')).toBe('send');
    expect(controlRisk('𝐁𝐮𝐲 𝐧𝐨𝐰')).toBe('money');
    expect(controlRisk('Pay ＄１２')).toBe('money');
    expect(aroundRisk('Order total ＄４９.００')).toBe('money');
  });
});

describe('ids and class names', () => {
  it('are split into words', () => {
    expect(splitIds('send_button')).toBe('send button');
    expect(splitIds('sendBtn')).toBe('send Btn');
    expect(splitIds('PayNowButton')).toBe('Pay Now Button');
    expect(splitIds('submitOrder2')).toBe('submit Order 2');
    // A brand or a word in PascalCase stays whole.
    expect(splitIds('PayPal')).toBe('PayPal');
    expect(splitIds('YouTube')).toBe('YouTube');
  });

  it('a control known only by its id carries the risk of its words', () => {
    expect(controlRisk('send_button')).toBe('send');
    expect(controlRisk('sendBtn')).toBe('send');
    expect(controlRisk('btn-pay')).toBe('money');
    expect(controlRisk('btn_pay')).toBe('money');
    expect(controlRisk('payNow')).toBe('money');
    expect(controlRisk('PayNowButton')).toBe('money');
    expect(controlRisk('deleteIcon')).toBe('caution');
    expect(controlRisk('compose-send')).toBe('send');
    expect(controlRisk('checkout_btn')).toBe('money');
    expect(isSecretName('password_input')).toBe(true);
    expect(isSecretName('otpField')).toBe(true);
  });
});

describe('false alarms', () => {
  it('words that name a record, a list or a folder are not an action', () => {
    for (const n of ['Payment history', 'Sent items', 'Sent', 'Deleted Items', 'Order history', 'Order details', 'Track order', 'View order', 'Transfer history', 'Payment methods', 'Booking reference', 'Subscription settings', 'Report status', 'Past orders', 'Your orders', 'Paid', 'Bookmarks', 'Postcode'])
      expect(controlRisk(n), n).toBe('none');
    expect(withoutRecords('Order history').trim()).toBe('');
  });

  it('the action itself still asks, whatever record is named beside it', () => {
    expect(controlRisk('Pay now · Order summary')).toBe('money');
    expect(controlRisk('Place order')).toBe('money');
    expect(controlRisk('Order now')).toBe('money');
    expect(controlRisk('Cancel order')).toBe('money');
    expect(controlRisk('Delete history')).toBe('caution');
    expect(controlRisk('Clear payment history')).toBe('none'); // "clear" is not a caution word on its own
    expect(controlRisk('Delete payment history')).toBe('caution');
    expect(controlRisk('Send items')).toBe('send');
  });

  it('a page that lists records around a vaguely named button is not money; a total on it is', () => {
    expect(aroundRisk('Your account\nOrder history\nPayment history\nSent items\nHelp')).toBe('none');
    expect(aroundRisk('Order total ₹2,499\nDelivery Friday')).toBe('money');
    const at = (around: string) => webRisk('browser_click', { label: 'Continue', around });
    expect(at('Order history · Order details · Track order')).toBe('none');
    expect(at('Order total ₹2,499')).toBe('money');
  });

  it('“Delete draft?”: Cancel or Keep editing backs out; Delete deletes; a bare No is not trusted', () => {
    expect(dialogRisk('Cancel', 'Delete draft?')).toBe('none');
    expect(dialogRisk('Keep editing', 'Delete draft?')).toBe('none');
    expect(dialogRisk('Not now', 'Delete draft?')).toBe('none');
    expect(dialogRisk(`Can${ZWSP}cel`, 'Delete draft?')).toBe('none');
    expect(dialogRisk('Delete', 'Delete draft?')).toBe('caution');
    expect(dialogRisk('OK', 'Delete draft?')).toBe('caution');
    expect(dialogRisk('No', 'Keep your unsaved changes?')).toBe('caution');
    expect(backsOut('Cancel subscription')).toBe(false);
    expect(controlRisk('Cancel subscription')).toBe('caution');
  });
});

describe('typed text', () => {
  it('every line break counts as Return', () => {
    for (const t of ['a\nb', 'a\rb', 'a b', 'a b', 'a\u0085b']) expect(hasLineBreak(t), JSON.stringify(t)).toBe(true);
    expect(hasLineBreak('one line')).toBe(false);
  });

  it('a composer named with hidden characters or an id still sends on Return', () => {
    expect(returnRisk('Code', 'text area', `Type a mes${ZWSP}sage`)).toBe('send');
    expect(returnRisk('Code', 'text area', 'messageComposer')).toBe('send');
  });

  it('the second check reads full-width amounts and hidden characters as plain', () => {
    const step = { risk: 'money' as const, text: 'Press button “Pay”', values: [], context: ['Total ＄５００'] };
    expect(ruleCheck('pay the $500 invoice', step)).toBeUndefined();
    expect(ruleCheck('pay the $50 invoice', step)).toMatch(/didn't ask/);
    expect(ruleCheck(`se${ZWSP}nd it to sam@example.com`, { risk: 'send', text: 'Press button “Send”', values: [], context: ['To: sam@example.com'] })).toBeUndefined();
  });
});
