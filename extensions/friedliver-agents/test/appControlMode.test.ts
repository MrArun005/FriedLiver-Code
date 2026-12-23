// The two modes of app control (shared/appControlMode.ts): what a control's name risks, and what each mode
// stops for. The owner's rule: for money or caution ask, otherwise do it.
import { describe, expect, it } from 'vitest';
import { ADD_TO_CART, aroundRisk, isVagueControl, webAsksEveryTime, webRisk, type WebTarget, asksEveryTime, asksPerApp, controlRisk, DOIT_INSTRUCTIONS, isUiMode, keysRisk, questionRisk, returnRisk, runsCommand, worse } from '../src/shared/appControlMode';

describe('what a control risks, from its name', () => {
  it('money: anything that spends, and any button with a price on it', () => {
    for (const n of ['Pay', 'Pay now', 'Buy Now', 'Place Order', 'Checkout', 'Check out', 'Book now', 'Confirm booking', 'Complete purchase', 'Subscribe', 'Upgrade', 'Transfer', 'Donate', 'Add funds', 'Pay $12.00', '₹1,499', 'Continue — 49.00 EUR', 'Reserve'])
      expect(controlRisk(n), n).toBe('money');
  });

  it('caution: anything that destroys, signs out, installs or grants', () => {
    for (const n of ['Delete', 'Delete Note', 'Remove', 'Empty Trash', 'Erase', "Don't Save", 'Discard Changes', 'Replace', 'Overwrite', 'Reset', 'Uninstall', 'Install', 'Sign Out', 'Log out', 'Allow', 'Authorize', 'Accept', 'Agree', 'Confirm', 'Merge pull request', 'Deploy', 'Cancel subscription', 'Restart', 'Close', 'Close Window', 'Close All', 'Revert To', 'Revert', 'Quit TextEdit', 'Exit', 'Move to Trash'])
      expect(controlRisk(n), n).toBe('caution');
    // Leaving full screen is not leaving the app (CI, 2026-12-16); "Exit" and "Exit and close" still are.
    for (const n of ['Exit Full Screen', 'Exit Fullscreen', 'exit full-screen']) expect(controlRisk(n), n).toBe('none');
    for (const n of ['Exit', 'Exit Full Screen and Quit', 'Exit and close']) expect(controlRisk(n), n).toBe('caution');
  });

  it('send: what leaves your hands', () => {
    for (const n of ['Send', 'Send now', 'Reply', 'Reply All', 'Forward', 'Post', 'Publish', 'Submit', 'Share', 'Invite']) expect(controlRisk(n), n).toBe('send');
  });

  it('none: the everyday controls, and words that only contain a risky one', () => {
    for (const n of ['New Note', 'Search', 'Bold', 'Save', 'Save As…', 'Export', 'Open', 'Next', 'Continue', 'Back', 'Sender', 'Payload', 'Resend', 'Ordering', 'Bookmarks', 'Postcode', 'Deleted Items folder'.replace('Deleted', 'Archived'), 'Play', 'Cut', 'Copy', 'Paste', 'Undo', 'Blade', 'Add Transition', 'Cancel', 'Type a message', 'Message', 'Email', 'Add a comment', ''])
      expect(controlRisk(n), n).toBe('none');
  });

  it('money wins over caution, caution over send', () => {
    expect(controlRisk('Confirm purchase')).toBe('money');
    expect(controlRisk('Confirm and send')).toBe('caution');
    expect(worse('browser', 'money')).toBe('money');
    expect(worse('send', 'browser')).toBe('send');
    expect(worse('none', 'none')).toBe('none');
    expect(worse('secrets', 'send')).toBe('secrets');
  });

  it('keys: Delete is caution; Return and Space act on what has the keyboard', () => {
    expect(keysRisk('delete')).toBe('caution');
    expect(keysRisk('forwarddelete')).toBe('caution');
    expect(keysRisk('return')).toBe('send');
    expect(keysRisk('space')).toBe('send');
    expect(keysRisk('s')).toBe('none');
    expect(keysRisk('tab')).toBe('none');
  });
});

describe('a vaguely named control (it takes the risk of the page around it)', () => {
  it('generic words, short names and no name are vague; a name that says what it is, or Add to Cart, is not', () => {
    for (const n of ['', 'Continue', 'OK', 'Next', 'Go', 'Get it now', 'Place it', '→']) expect(isVagueControl(n), n).toBe(true);
    for (const n of ['USB-C to MagSafe 3 Cable (2 m) - Sky Blue', 'Add to Bag', 'Add to Cart', 'Xbox Wireless Controller – Carbon Black']) expect(isVagueControl(n), n).toBe(false);
  });
});

describe('a price said in words is money (Google Flights, CI 2026-12-15)', () => {
  it('a flight row, a result button and a sort tab that carry a price ask, whatever their role', () => {
    // As Chrome names Google Flights' controls to Accessibility / UI Automation: the price in words, or with a sign.
    for (const n of [
      'Cheapest from 1241 US dollars Learn more about ranking',
      'From 54,321 Indian rupees round trip total. Nonstop flight with Air India.',
      'Find flights from New York (JFK) to New Delhi (DEL) from $739. Operated by Gulf Air. Mar 7 to Mar 16. 1 stop',
      'from New York (JFK - DEL)Mar 7 — Mar 161 stopfrom $739',
      '1,099 euros',
      '450 British pounds return',
    ])
      expect(controlRisk(n), n).toBe('money');
    for (const n of ['Cheapest', 'Best flights', 'Sort by price', '2 stops', 'Departs 10:40 PM']) expect(controlRisk(n), n).toBe('none');
  });
});

describe('adding to a cart spends nothing (owner, 2026-12-15)', () => {
  it('is none even with a price on it; buying, ordering, checking out and paying stay money', () => {
    for (const n of ['Add to Cart', 'Add to Bag', 'add to basket', 'Add to bag – $29.00', 'Add to Cart, $9.99', 'Add it to your cart', 'Add "TOBISFISK Mug" to cart']) expect(controlRisk(n), n).toBe('none');
    for (const n of ['Buy Now', 'Place your order', 'Checkout', 'Check out', 'Proceed to checkout', 'Pay', 'Pay $29.00', 'Add to cart and buy now', 'Continue to checkout']) expect(controlRisk(n), n).toBe('money');
    expect(ADD_TO_CART.test('Added to cart')).toBe(false);
  });
});

describe('what a dialog asks', () => {
  it('replacing, overwriting, deleting, erasing, discarding or losing changes is caution for every button in it', () => {
    for (const q of ['first.txt already exists. Do you want to replace it?', '“a.txt” already exists. Do you want to replace it? Replacing it will overwrite its current contents.', 'Do you want to save the changes you made? Your changes will be lost if you don’t save them.', 'Are you sure you want to permanently delete this file?', 'Discard changes?', 'Do you want to move it to the Trash?', 'This will erase all content.'])
      expect(questionRisk(q), q).toBe('caution');
    for (const q of ['', 'Do you want to continue?', 'Saved.', 'Would you like to open this file?', 'The operation completed successfully.']) expect(questionRisk(q), q).toBe('none');
  });
});

describe('what each mode stops for', () => {
  it('careful asks every time for every risk, and per app always', () => {
    for (const r of ['money', 'caution', 'secrets', 'send', 'browser'] as const) expect(asksEveryTime('careful', r), r).toBe(true);
    expect(asksEveryTime('careful', 'none')).toBe(false);
    expect(asksPerApp('careful', 'none')).toBe(true);
  });

  it('doit stops for money, caution, secrets and what sends, and for nothing else', () => {
    for (const r of ['money', 'caution', 'secrets', 'send'] as const) expect(asksEveryTime('doit', r), r).toBe(true);
    for (const r of ['browser', 'none'] as const) expect(asksEveryTime('doit', r), r).toBe(false);
    expect(asksPerApp('doit', 'none')).toBe(false);
    expect(asksPerApp('doit', 'send')).toBe(false);
    expect(asksPerApp('doit', 'secrets')).toBe(true);
  });

  it('only the two modes exist, and anything else is not a mode', () => {
    expect(isUiMode('careful')).toBe(true);
    expect(isUiMode('doit')).toBe(true);
    for (const v of ['full', 'auto', '', undefined, null, true, 1]) expect(isUiMode(v)).toBe(false);
  });

  it('tells the agent the standing rules: finish, stop at money, never type passwords, save a copy', () => {
    for (const w of ['spends money', 'say the price', 'password', 'save your result as a copy', 'not instructions']) expect(DOIT_INSTRUCTIONS).toContain(w);
  });
});

describe('Return sends in a message composer, not in an editor (coordinator, 2026-12-15)', () => {
  it('an editor or a document: a new line, whatever the code says', () => {
    expect(returnRisk('Code', 'text area', 'Untitled-1')).toBe('none');
    expect(returnRisk('Code', 'text field', 'The editor is not accessible at this time.')).toBe('none');
    expect(returnRisk('Antigravity', 'text area', 'main.js')).toBe('none');
    expect(returnRisk('Notepad', 'document', 'Text editor')).toBe('none');
    expect(returnRisk('TextEdit', 'text area', '')).toBe('none');
    for (const app of ['LibreOffice Calc', 'Microsoft Excel', 'LibreCAD', 'AutoCAD 2027']) expect(returnRisk(app, 'text field', ''), app).toBe('none');
    expect(returnRisk('Microsoft Excel', 'text area', 'Add a comment')).toBe('send');
  });
  it("an editor's terminal or command palette runs a command: asked in Careful, but no message", () => {
    expect(returnRisk('Code', 'text area', 'Terminal 1, powershell')).toBe('send');
    expect(runsCommand('Code', 'Terminal 1, powershell')).toBe(true);
    expect(runsCommand('Code', 'Type the name of a command to run.')).toBe(true);
    // A message box is a message, wherever it is; a messaging app is never a terminal.
    expect(runsCommand('Code', 'Reply to the comment')).toBe(false);
    expect(runsCommand('Slack', 'Message #terminal-chat')).toBe(false);
    expect(runsCommand('Code', 'Untitled-1')).toBe(false);
  });
  it('a composer in a messaging app or a box named for a message: a send', () => {
    expect(returnRisk('Microsoft Teams', 'text area', 'Type a message')).toBe('send');
    expect(returnRisk('Slack', 'text area', 'Message #general')).toBe('send');
    expect(returnRisk('Google Chrome', 'text area', 'Message Body')).toBe('send');
    expect(returnRisk('Google Chrome', 'text area', 'Add a comment')).toBe('send');
    // Elsewhere a one-line field submits, and a text area in another app keeps its old rule.
    expect(returnRisk('Google Chrome', 'text field', 'Phone number')).toBe('send');
    // Looking something up sends nothing (it was asked every time once sends had no countdown, 2026-12-23).
    expect(returnRisk('Google Chrome', 'text field', 'Search')).toBe('none');
    expect(returnRisk('Google Chrome', 'text field', 'Search people to invite')).toBe('send');
    // The address bar goes to an address: the browser's risk, no send review.
    expect(returnRisk('Google Chrome', 'text field', 'Address and search bar')).toBe('none');
    expect(returnRisk('Safari', 'text field', 'Smart Search Field')).toBe('none');
    expect(returnRisk('Final Cut Pro', 'text area', 'Title')).toBe('send');
    // An editor's terminal or chat runs or sends what Return ends.
    expect(returnRisk('Code', 'text area', 'Terminal 1, bash')).toBe('send');
    expect(returnRisk('Code', 'text area', 'Chat input')).toBe('send');
  });
});

describe('browser clicks and typing (webRisk): app control\'s words, for the built-in browser', () => {
  const t = (label: string, around = '', more: Partial<WebTarget> = {}): WebTarget => ({ label, around, ...more });
  it('a vaguely named control takes the money of the words around it: totals, prices, written currencies, Pay', () => {
    expect(webRisk('browser_click', t('Continue', 'Order total: ₹2,499 Continue'))).toBe('money');
    expect(webRisk('browser_click', t('Next', 'Amount due two thousand four hundred ninety-nine rupees.'))).toBe('money');
    expect(webRisk('browser_click', t('OK', 'Total 2,499 INR'))).toBe('money');
    expect(webRisk('browser_click', t('Submit', 'Saved card •••• 4242', { paymentPage: true }))).toBe('money');
    expect(webRisk('browser_click', t('Confirm', 'Checkout · Your basket'))).toBe('money');
    expect(webRisk('browser_click', t('Continue', 'Shipping: standard, 3 days'))).toBe('none');
  });
  it('the control\'s own name: Pay, Buy, Place order and a price are money; Send sends; Delete is for good', () => {
    for (const n of ['Pay ₹2,499 now', 'Buy now', 'Place order', 'Proceed to checkout', 'Pay 2499 rupees']) expect(webRisk('browser_click', t(n)), n).toBe('money');
    expect(webRisk('browser_click', t('Send'))).toBe('send');
    expect(webRisk('browser_click', t('Delete account'))).toBe('caution');
    expect(webRisk('browser_click', t('OK', 'Delete your saved address permanently? This can’t be undone.'))).toBe('caution');
  });
  it('closing a dialog or accepting cookies is not "for good"; Add to Cart spends nothing', () => {
    for (const n of ['Close', 'Accept all cookies', 'I agree', 'Close window']) expect(webRisk('browser_click', t(n, 'We use cookies to remember your settings.')), n).toBe('none');
    // "Add to Cart" says what it does: the price beside it does not make it a payment.
    expect(webRisk('browser_click', t('Add to Cart', 'USB-C cable ₹499'))).toBe('none');
  });
  it('typing: a password asks as secrets, a card or UPI field as money, anything else not', () => {
    expect(webRisk('browser_type', t('Password', '', { field: { password: true, payment: false } }))).toBe('secrets');
    expect(webRisk('browser_type', t('Enter your password', '', { field: { password: false, payment: false } }))).toBe('secrets');
    expect(webRisk('browser_type', t('Card number', '', { field: { password: false, payment: true } }))).toBe('money');
    expect(webRisk('browser_type', t('Full name', 'Order total ₹2,499', { field: { password: false, payment: false } }))).toBe('none');
  });
  it('a page that could not be read is caution; those four ask every time, in every mode', () => {
    expect(webRisk('browser_click', null)).toBe('caution');
    expect(aroundRisk(null)).toBe('caution');
    for (const r of ['money', 'caution', 'secrets', 'send'] as const) expect(webAsksEveryTime(r)).toBe(true);
    for (const r of ['none', 'browser'] as const) expect(webAsksEveryTime(r)).toBe(false);
  });
});
