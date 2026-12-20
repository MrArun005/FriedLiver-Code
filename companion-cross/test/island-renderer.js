// Maya at the top, the page (src/island.html): its decisions, loaded from the page itself (the block between
// /* island-logic */ and /* /island-logic */), and checked here without a window: what shows, and what a hover, a key,
// a click or a reply does. Focus and click-through themselves are only seen in the running app. Required by test/run.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'island.html'), 'utf8');
const block = page.match(/\/\* island-logic \*\/([\s\S]*?)\/\* \/island-logic \*\//);
assert.ok(block, 'the page keeps its decisions in one block');
// Nothing of the page in it: it runs with no document and no window. Its answers are plain data, copied into this
// realm so assert's deep comparisons see ordinary arrays and objects.
const inPage = vm.runInNewContext(`${block[1]};IslandLogic`, {});
const L = Object.fromEntries(Object.entries(inPage).map(([k, v]) => [k, typeof v === 'function' ? (...a) => JSON.parse(JSON.stringify(v(...a))) : JSON.parse(JSON.stringify(v))]));
const fx = (r) => r.fx.map((f) => (typeof f === 'string' ? f : f.do));

// States as main.js islandState() sends them (island.view plus words and note).
const S = (mode, over = {}) => ({ mode, label: { ready: 'Say “Hey Maya”', hearing: 'Listening…', speaking: 'Maya is talking', working: 'Working on it', waiting: 'Claude needs you: Run npm test', paused: 'Paused · you took over', muted: 'Muted', off: 'Voice is not on this PC', done: 'Done' }[mode],
  level: 0, micLabel: 'Talk now', open: false, act: '', words: '', note: '', ...over });
const ready = S('ready');
const ui0 = L.fresh();

// ---- 1. Idle: only the waveform; the box on hover or keyboard focus; × on hover, focus or a session ----
{
  const v = L.look(ready, ui0);
  assert.strictEqual(v.text, '', 'idle and nothing to say: no chip (the old "ready" chip is gone)');
  assert.ok(!v.cls.includes('chip') && !v.cls.includes('boxed') && !v.cls.includes('xshow'), 'idle: the waveform alone');
  assert.strictEqual(v.orbLabel, 'Talk now');
  const hovered = L.hover(ui0, true);
  assert.deepStrictEqual(fx(hovered), ['hover:on'], 'its clicks are its own');
  assert.ok(L.look(ready, hovered.ui).box && L.look(ready, hovered.ui).cls.includes('xshow'), 'hover: the box and the ×');
  const focused = L.focus(ui0, true).ui;
  assert.ok(L.look(ready, focused).box && L.look(ready, focused).cls.includes('xshow'), 'keyboard focus: the box and the ×');
  assert.ok(L.look(S('working'), ui0).cls.includes('xshow'), 'a running session: the ×');
  // Leaving: clicks go through at once; the box stays LEAVE_MS (crossing the gap), then closes.
  const leaving = L.hover(hovered.ui, false);
  assert.deepStrictEqual(fx(leaving), ['hover:off', 'leave']);
  assert.ok(L.look(ready, leaving.ui).box, 'still open while the pointer crosses the gap');
  assert.ok(L.LEAVE_MS >= 150 && L.LEAVE_MS <= 200, 'the gap is crossed within 150–200 ms');
  assert.ok(!L.look(ready, L.left(leaving.ui).ui).box, 'then it closes');
  // Muted, off, a note and an acknowledgement still say themselves; nothing before the first state.
  assert.strictEqual(L.look(S('muted'), ui0).text, 'muted');
  assert.ok(L.look(S('muted'), ui0).cls.includes('dim'));
  assert.strictEqual(L.look(S('off'), ui0).text, 'Voice is not on this PC');
  assert.strictEqual(L.look(S('ready', { note: 'Got it' }), ui0).text, 'Got it');
  assert.strictEqual(L.look(null, ui0).box, false);
}
// The reveal: 180 ms, within 150–200; with reduced motion, none (the CSS).
assert.ok(/#box \{[^}]*transition: opacity \.18s ease-out, transform \.18s ease-out, visibility 0s linear \.18s;/.test(page), 'the box fades in in 180 ms');
assert.ok(/\.boxed #box \{[^}]*visibility: visible;[^}]*pointer-events: auto;[^}]*transition-delay: 0s;/.test(page), 'shown at once, hidden after its fade');
assert.ok(/#box \{[^}]*visibility: hidden;[^}]*pointer-events: none;/.test(page), 'hidden, it takes no clicks and no keyboard');
assert.ok(/#box::before \{ content: ""; position: absolute; inset: -6px 0 100%; \}/.test(page), 'the gap under the orb is bridged');
const reduced = page.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n {2}\}/);
assert.ok(reduced && /#box/.test(reduced[1]) && /#chip/.test(reduced[1]) && /\.bars i/.test(reduced[1]) && /transition: none/.test(reduced[1]) && /animation: none/.test(reduced[1]), 'reduced motion: no fade, no slide, no pulse');

// ---- 2. Voice and typing: click to listen, hover or focus to type, Enter to send, Escape, drafts ----
{
  assert.deepStrictEqual(fx(L.orb(ui0, ready)), ['listen'], 'click: she listens');
  assert.deepStrictEqual(fx(L.orb(ui0, null)), [], 'nothing before the first state');
  const typing = L.type(ui0);
  assert.deepStrictEqual(fx(typing), ['typing:on', 'focus:ask'], 'the field clicked: the window takes the keyboard');
  assert.deepStrictEqual(fx(L.type(typing.ui)), [], 'once');
  assert.deepStrictEqual(fx(L.orb(typing.ui, ready)), ['typing:off', 'listen'], 'from the box, the orb talks instead');
  assert.strictEqual(L.look(ready, typing.ui).orbLabel, 'Talk instead');
  // The drag itself is the page's: a press that moved is not a click.
  assert.ok(/if \(dragged\) \{ dragged = false; e\.preventDefault\(\); return; \}\r?\n\s*run\(L\.orb\(ui, s\)\);/.test(page), 'a drag never starts her');

  // Escape: the box closes even with the pointer on it, the draft stays; Escape again within ESC_MS stops her.
  let ui = L.input(L.hover(typing.ui, true).ui, 'open the rep').ui;
  const esc = L.key(ui, 'Escape', false, 1000);
  assert.deepStrictEqual(fx(esc), ['focus:orb', 'release'], 'the keyboard waits on the orb for a second Escape');
  assert.strictEqual(esc.ui.typing, false);
  assert.strictEqual(L.look(ready, esc.ui).box, false, 'closed, though the pointer is still over it');
  assert.strictEqual(esc.ui.draft, 'open the rep', 'the draft stays');
  assert.deepStrictEqual(fx(L.release(esc.ui)), ['typing:off'], 'then the keyboard goes back');
  assert.deepStrictEqual(fx(L.release(L.type(esc.ui).ui)), [], 'unless typing began again');
  assert.strictEqual(L.look(ready, L.focus(esc.ui, true).ui).box, false, 'the orb taking the keyboard does not reopen it');
  const twice = L.key(esc.ui, 'Escape', false, 1000 + L.ESC_MS);
  assert.deepStrictEqual(fx(twice), ['stop', 'clear', 'typing:off'], 'Escape twice: she stops, as ×');
  assert.strictEqual(twice.ui.draft, '', 'and the draft is dismissed');
  assert.deepStrictEqual(fx(L.key(esc.ui, 'Escape', false, 1000 + L.ESC_MS + 1)), [], 'too late for a second: not a stop');
  assert.ok(L.ESC_MS >= 300 && L.ESC_MS <= 800);
  // An input method's Escape (cancelling a composition) is its own.
  assert.deepStrictEqual(fx(L.key(ui, 'Escape', true, 1000)), []);
  assert.strictEqual(L.key(ui, 'Escape', true, 1000).ui.typing, true);
  assert.deepStrictEqual(fx(L.key(ui, 'Enter', false, 1000)), [], 'only Escape is a key of its own');
  // Back on it after leaving: open again, the draft in it.
  const back = L.hover(L.left(esc.ui).ui, true).ui;
  assert.ok(L.look(ready, back).box);
  assert.strictEqual(back.draft, 'open the rep');

  // Enter: sent once; not while composing; nothing for nothing.
  ui = L.input(typing.ui, ' open the repo ').ui;
  assert.deepStrictEqual(fx(L.submit(ui, ' open the repo ', true)), [], 'Enter that ends a composition sends nothing');
  assert.deepStrictEqual(fx(L.submit(ui, '   ', false)), []);
  const send = L.submit(ui, ' open the repo ', false);
  assert.deepStrictEqual(send.fx, [{ do: 'send', text: 'open the repo' }]);
  assert.ok(send.ui.sending && L.look(ready, send.ui).cls.includes('sending'));
  assert.strictEqual(L.look(ready, send.ui).sendLabel, 'Sending…');
  assert.deepStrictEqual(fx(L.submit(send.ui, ' open the repo ', false)), [], 'a second Enter while it is sent: not sent twice');
  const done = L.sent(send.ui, true);
  assert.deepStrictEqual(fx(done), ['clear', 'typing:off', 'blur'], 'taken: the draft goes, the box closes');
  assert.strictEqual(done.ui.draft, '');
  const failed = L.sent(send.ui, false);
  assert.deepStrictEqual(fx(failed), ['focus:ask'], 'not taken: the draft stays, to try again');
  assert.strictEqual(failed.ui.draft, ' open the repo ');
  assert.deepStrictEqual(fx(L.submit(failed.ui, ' open the repo ', false)), ['send'], 'and it can be sent again');
  // The page sends through submit only, and the field is read-only while it is sent.
  assert.ok(/\$\('box'\)\.addEventListener\('submit', \(e\) => \{ e\.preventDefault\(\); run\(L\.submit\(ui, \$\('ask'\)\.value, composing\)\); \}\);/.test(page));
  assert.ok(page.includes("$('ask').readOnly = ui.sending;"));
  assert.ok(/addEventListener\('compositionstart'[\s\S]*addEventListener\('compositionend'/.test(page), 'it knows when an input method composes');

  // Interruptions keep the draft: she starts hearing you, the window loses the keyboard, the see-through part is clicked.
  ui = L.input(typing.ui, 'half a thought').ui;
  const heard = L.state(ui, ready, S('hearing'));
  assert.deepStrictEqual(fx(heard), ['typing:off'], 'she hears you: the box closes');
  assert.strictEqual(heard.ui.draft, 'half a thought', 'the draft waits in it');
  assert.deepStrictEqual(fx(L.state(ui, S('hearing'), S('hearing'))), [], 'only when hearing begins');
  const away = L.away(ui);
  assert.deepStrictEqual(fx(away), ['typing:off']);
  assert.strictEqual(away.ui.draft, 'half a thought');
  assert.deepStrictEqual(fx(L.away(ui0)), [], 'not typing: nothing to close');
  // Dismissed: × clears it.
  const x = L.close(ui);
  assert.deepStrictEqual(fx(x), ['stop', 'clear', 'typing:off']);
  assert.strictEqual(x.ui.draft, '');
  assert.strictEqual(L.look(ready, { ...x.ui, over: true }).box, false, '× with the pointer on it: shut until it leaves');
  // The switch shortcut (voice to typing): what was heard goes after what was typed.
  const sw = L.typeWith(L.input(ui0, 'open').ui, 'the PDF');
  assert.strictEqual(sw.ui.draft, 'open the PDF');
  assert.deepStrictEqual(fx(sw), ['fill', 'typing:on', 'focus:ask']);
  assert.strictEqual(L.typeWith(ui0, '').ui.draft, '');
  assert.deepStrictEqual(fx(L.typeWith(typing.ui, 'x')), ['fill', 'focus:ask'], 'already typing: the window has the keyboard');
}

// ---- 3. Status: Stop, then a task that needs you, while a draft is open; live words; done ----
{
  // Stop from the orb leaves the box; a task asking for you then shows under it, and a click goes to it.
  const stopped = L.orb(L.hover(ui0, true).ui, S('working'));
  assert.deepStrictEqual(fx(stopped), ['stop', 'typing:on', 'focus:ask'], 'Stop: she stops, the box is ready');
  let ui = L.input(stopped.ui, 'actually use the').ui;
  const asking = S('waiting', { open: true, act: 'Answer' });
  assert.deepStrictEqual(fx(L.state(ui, ready, asking)), [], 'a task that needs you does not close the draft');
  const v = L.look(asking, ui);
  assert.ok(v.box && v.cls.includes('chip') && v.cls.includes('boxed'), 'the box and the request both show (the chip under the box)');
  assert.strictEqual(v.text, 'Claude needs you: Run npm test');
  assert.ok(v.cls.includes('waiting') && v.cls.includes('acts'), 'amber, with what a click does');
  assert.strictEqual(v.act, 'Answer');
  assert.strictEqual(v.chipLabel, 'Claude needs you: Run npm test. Answer in FriedLiver');
  assert.deepStrictEqual(fx(L.chip(ui, asking)), ['open'], 'a click on it brings the editor forward');
  assert.strictEqual(v.stops, false, 'the orb talks instead while the box is in use');
  assert.strictEqual(v.live, 'Claude needs you: Run npm test', 'a screen reader is told');
  assert.deepStrictEqual(fx(L.chip(ui, ready)), [], 'nothing to go to: the chip does nothing');
  // Busy and not typing: the orb stops her; a hover opens the box for a follow-up.
  ui = L.hover(ui0, true).ui;
  const w = L.look(S('working'), ui);
  assert.ok(w.stops && w.box && w.cls.includes('work'), 'mid-task: stop on the orb, the box for a correction');
  assert.strictEqual(w.placeholder, 'Add to it or correct it…');
  assert.strictEqual(L.look(S('paused', { open: true, act: 'Resume' }), ui).placeholder, 'Say how to go on…');
  assert.strictEqual(L.look(ready, ui).placeholder, 'Ask Maya…');
  // Hearing: the words as you say them in the chip, not for the screen reader each time; no box.
  const h = L.look(S('hearing', { words: 'open the', level: 0.6 }), ui);
  assert.strictEqual(h.text, '“open the”');
  assert.strictEqual(h.live, 'Listening…');
  assert.strictEqual(h.box, false);
  assert.strictEqual(h.level, 0.6, 'the bars follow the microphone');
  assert.ok(h.cls.includes('hearing') && h.cls.includes('stops'));
  assert.strictEqual(L.look(S('hearing', { level: 4 }), ui0).level, 1);
  assert.ok(/\.hearing \.bars i \{ scale: 1 calc\(\.4 \+ \.6 \* var\(--level, 0\) \* var\(--w, \.7\)\);/.test(page), 'each bar is scaled by the level');
  assert.ok(page.includes("$('orb').style.setProperty('--level', String(v.level));"));
  // Working, waiting and paused differ in colour and words; done is mint, then gone.
  assert.deepStrictEqual(['working', 'waiting', 'paused', 'done', 'hearing', 'ready'].map((m) => L.look(S(m), ui0).dot), ['#f4f4f5', '#f59e0b', '#a1a1aa', '#89efcf', '#3b82f6', '#8b8d93']);
  assert.strictEqual(L.look(S('done'), ui0).text, 'Done');
  assert.strictEqual(L.look(S('done', { note: 'Done. The PDF is open.' }), ui0).text, 'Done. The PDF is open.', 'her answer, when there is one');
  assert.strictEqual(L.look(S('working', { note: 'Got it' }), ui0).text, 'Working on it', 'busy: what she is doing wins');
  // One live region, for what she does; the chip itself is not read on every change.
  assert.ok(/<div id="say" role="status" aria-live="polite"><\/div>/.test(page));
  assert.ok(!/id="chip"[^>]*aria-live/.test(page));
}

// ---- 5. Labels and keys: every control is named; the chip is a button only when it does something ----
{
  for (const [id, label] of [['orb', 'Start Maya'], ['ask', 'Type to Maya'], ['send', 'Send'], ['x', 'Close: stop Maya now']]) {
    assert.ok(new RegExp(`id="${id}"[^>]*aria-label="${label}"`).test(page), `${id} has a name`);
  }
  assert.ok(page.includes("$('chip').tabIndex = v.opens ? 0 : -1;"), 'the chip takes the keyboard only when it opens something');
  assert.ok(/\$\('chip'\)\.addEventListener\('keydown', \(e\) => \{ if \(e\.key === 'Enter' \|\| e\.key === ' '\)/.test(page), 'Enter or Space on the chip');
  assert.ok(page.includes('.xshow #x, #x:focus-visible { opacity: 1; }'), 'the × shows when it has the keyboard');
  assert.ok(page.includes(':focus-visible { outline: 2px solid var(--blue-hi); outline-offset: 2px; }'));
}

// ---- Light and dark desktops: the text is read on dark glass over either (WCAG AA, 4.5:1 for small text) ----
{
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const over = (top, a, under) => top.map((c, i) => c * a + under[i] * (1 - a));
  const lum = (rgb) => { const [r, g, b] = rgb.map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // The values in the page, so a change of colour is a change here.
  for (const v of ['--glass: rgba(24, 25, 29, .78)', '--text: #f1f1f3', 'background: #1c1e23', '#ask::placeholder { color: #bec2ca; }', '.waiting #act { color: #ffca75; }', 'background: #89efcf; color: #132c24;']) assert.ok(page.includes(v), v);
  const act = page.match(/#act \{[^}]*\}/)[0];
  assert.ok(act.includes('color: #89efcf;') && !/background/.test(act), 'the act word sits on the glass itself (no fill of its own)');
  const glass = [24, 25, 29];
  for (const [name, desk] of [['white desktop', [255, 255, 255]], ['black desktop', [0, 0, 0]]]) {
    const chip = over(glass, 0.78, desk);
    for (const [what, fg, bg] of [['chip text', hex('#f1f1f3'), chip], ['act (mint)', hex('#89efcf'), chip], ['act (amber)', hex('#ffca75'), chip]]) {
      assert.ok(ratio(fg, bg) >= 4.5, `${what} on a ${name}: ${ratio(fg, bg).toFixed(2)}:1`);
    }
  }
  // The box and the send button are opaque: the desktop does not change them.
  assert.ok(ratio(hex('#ffffff'), hex('#1c1e23')) >= 4.5 && ratio(hex('#bec2ca'), hex('#1c1e23')) >= 4.5, 'typed text and the placeholder');
  assert.ok(ratio(hex('#132c24'), hex('#89efcf')) >= 4.5, 'the send arrow');
}

console.log('Maya at the top, the page: ok');
