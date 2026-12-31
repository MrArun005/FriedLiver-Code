// Maya at the top, the page (src/island.html): its decisions, loaded from the page itself (the block between
// /* island-logic */ and /* /island-logic */), and checked here without a window: what shows, and what a hover, a key,
// a click or a reply does. Focus and click-through themselves are only seen in the running app. Required by test/run.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'island.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'look.css'), 'utf8'); // the shared look, colours included
assert.ok(page.includes('<link rel="stylesheet" href="look.css">'));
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

// ---- 1. Idle: only the waveform; the box on hover or the keyboard on the orb; × on hover, focus or a session ----
{
  const v = L.look(ready, ui0);
  assert.strictEqual(v.text, '', 'idle and nothing to say: no chip (the old "ready" chip is gone)');
  assert.ok(!v.cls.includes('chip') && !v.cls.includes('boxed') && !v.cls.includes('xshow'), 'idle: the waveform alone');
  assert.strictEqual(v.orbLabel, 'Talk now');
  assert.strictEqual(v.orbTitle, 'Say “Hey Maya”', 'ready: the tooltip on the orb says how to start her');
  assert.strictEqual(L.look(ready, L.type(ui0).ui).orbTitle, '', 'not while typing');
  assert.strictEqual(L.look(S('working'), ui0).orbTitle, '', 'nor while she is busy');
  assert.strictEqual(L.look(null, ui0).orbTitle, '');
  assert.ok(page.includes("$('orb').title = v.orbTitle;"));
  const hovered = L.hover(ui0, true);
  assert.deepStrictEqual(fx(hovered), ['hover:on'], 'its clicks are its own');
  assert.ok(L.look(ready, hovered.ui).box && L.look(ready, hovered.ui).cls.includes('xshow'), 'hover: the box and the ×');
  const focused = L.focus(ui0, true).ui;
  assert.ok(L.look(ready, focused).box && L.look(ready, focused).cls.includes('xshow'), 'keyboard focus: the box and the ×');
  assert.strictEqual(L.look(S('working'), focused).box, false, 'the keyboard on the orb while she is busy: no box (Stop opens it)');
  // Only the keyboard on the orb as a keyboard user sees it (Tab, not a click that focuses it) opens the box.
  assert.ok(page.includes("$('orb').addEventListener('focus', () => run(L.focus(ui, $('orb').matches(':focus-visible'))));"));
  assert.ok(page.includes("$('orb').addEventListener('blur', () => run(L.focus(ui, false)));"));
  assert.ok(!page.includes("focusin"), 'the keyboard elsewhere in the control does not open it by itself');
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
// The reveal: 180 ms, within 150–200; collapsed at once; with reduced motion, none (the CSS).
assert.ok(/\.boxed #box \{ display: flex; animation: reveal \.18s ease-out; \}/.test(page), 'the box fades in in 180 ms');
assert.ok(/@keyframes reveal \{ from \{ opacity: 0; transform: translate\(-50%, -4px\); \} \}/.test(page), 'from clear, a little above');
assert.ok(/#box \{[^}]*display: none;/.test(page), 'hidden, it is not laid out: no clicks, no keyboard, and it collapses at once');
assert.ok(!/#box \{[^}]*transition/.test(page), 'no fade out: Escape, × and a send collapse it at once');
assert.ok(/#box::before \{ content: ""; position: absolute; inset: -6px 0 100%; \}/.test(page), 'the gap under the orb is bridged');
const reduced = page.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n {2}\}/);
assert.ok(reduced && /#box/.test(reduced[1]) && /#chip/.test(reduced[1]) && /\.bars i/.test(reduced[1]) && /transition: none/.test(reduced[1]) && /animation: none/.test(reduced[1]), 'reduced motion: no fade, no slide, no pulse');
assert.ok(reduced && /#box, [^{]*\{ animation: none !important; \}/.test(reduced[1]), 'reduced motion: the box shows at once');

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

  // Escape: the box collapses even with the pointer on it and the draft is discarded; Escape again within ESC_MS stops her.
  let ui = L.input(L.hover(typing.ui, true).ui, 'open the rep').ui;
  const esc = L.key(ui, 'Escape', false, 1000);
  assert.deepStrictEqual(fx(esc), ['clear', 'focus:orb', 'release'], 'the draft goes; the keyboard waits on the orb for a second Escape');
  assert.strictEqual(esc.ui.typing, false);
  assert.strictEqual(L.look(ready, esc.ui).box, false, 'closed, though the pointer is still over it');
  assert.strictEqual(esc.ui.draft, '', 'the draft is discarded');
  const hovering = L.key(L.hover(ui0, true).ui, 'Escape', false, 1000);
  assert.deepStrictEqual(fx(hovering), ['clear'], 'opened by hover only: Escape collapses it too (the window has no keyboard to give back)');
  assert.strictEqual(L.look(ready, hovering.ui).box, false);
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
  // A fresh move on the orb, coming back onto it, or leaving and coming back: open again, empty.
  const moved = L.move(esc.ui);
  assert.ok(L.look(ready, moved.ui).box, 'a fresh move on the orb opens it again');
  assert.deepStrictEqual(fx(moved), [], 'the pointer never left: the window already takes its clicks');
  assert.deepStrictEqual(fx(L.move(L.left(esc.ui).ui)), ['hover:on'], 'a move after it was let go: its clicks are its own again');
  assert.deepStrictEqual(L.move(moved.ui), { ui: moved.ui, fx: [] }, 'moves while it is open change nothing');
  assert.ok(L.look(ready, L.hover(esc.ui, true).ui).box, 'coming back onto the orb or the box');
  assert.strictEqual(L.look(ready, L.hover(esc.ui, true, false).ui).box, false, 'onto the chip: it stays collapsed');
  const back = L.hover(L.left(esc.ui).ui, true).ui;
  assert.ok(L.look(ready, back).box);
  assert.strictEqual(back.draft, '');
  assert.ok(page.includes("$('orb').addEventListener('mousemove', () => { if (drag) return; const r = L.move(ui); if (r.ui !== ui) run(r); });"));
  assert.ok(page.includes("run(L.hover(ui, true, !$('chip').contains(document.elementFromPoint(e.clientX, e.clientY))));"), 'the chip does not reopen it');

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
  assert.strictEqual(L.look(ready, { ...done.ui, over: true }).box, false, 'collapsed even with the pointer on it');
  assert.ok(L.look(ready, L.move(done.ui).ui).box, 'until a fresh move on the orb');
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
  assert.strictEqual(L.look(ready, { ...x.ui, over: true }).box, false, '× with the pointer on it: shut until the pointer comes back or moves on the orb');
  assert.ok(L.look(ready, L.move({ ...x.ui, over: true }).ui).box);
  // The switch shortcut (voice to typing): main.js sends the one draft, what was typed then what was heard
  // (voice.switchDraft), and the box shows it as it is: the typed words are not added a second time.
  const sw = L.typeWith(L.input(ui0, 'open').ui, 'open the PDF');
  assert.strictEqual(sw.ui.draft, 'open the PDF');
  assert.deepStrictEqual(fx(sw), ['fill', 'typing:on', 'focus:ask']);
  assert.strictEqual(L.typeWith(ui0, '').ui.draft, '');
  assert.deepStrictEqual(fx(L.typeWith(typing.ui, 'x')), ['fill', 'focus:ask'], 'already typing: the window has the keyboard');
  // The one draft changed elsewhere (typed in the voice panel, sent, carried by a spoken request, discarded there):
  // the box shows it, without opening or closing.
  const fromPanel = L.shared(ui0, 'write to Sam');
  assert.deepStrictEqual(fx(fromPanel), ['fill']);
  assert.strictEqual(fromPanel.ui.draft, 'write to Sam');
  assert.strictEqual(L.look(ready, fromPanel.ui).box, false, 'it does not open the box');
  assert.deepStrictEqual(fx(L.shared(fromPanel.ui, 'write to Sam')), [], 'the same: nothing to do');
  const gone = L.shared({ ...typing.ui, draft: 'open the' }, '');
  assert.strictEqual(gone.ui.draft, '');
  assert.strictEqual(gone.ui.typing, true, 'it does not close the box either');
}
// ---- 2b. One draft with main.js: the box's changes go out, main's come in, and nothing echoes back ----
{
  assert.ok(page.includes("if (ui.draft !== known) { known = ui.draft; window.island.draft(ui.draft); }"), 'typing, Escape, × and a send tell main.js');
  assert.ok(page.includes('window.island.onType((draft) => { known = draft; run(L.typeWith(ui, draft)); });'));
  assert.ok(page.includes('window.island.onDraft((draft) => { known = draft; run(L.shared(ui, draft)); });'), 'what main.js says is not sent back');
  // What reaches main.js, in order, for: type, talk instead, the spoken request carries it (main empties it), type
  // again, Escape. A stop or a click elsewhere sends nothing: the draft stays.
  const toMain = [];
  let known = '', u = L.fresh();
  const step = (r) => { u = r.ui; if (u.draft !== known) { known = u.draft; toMain.push(u.draft); } };
  step(L.type(u)); step(L.input(u, 'open the')); step(L.orb(u, ready));
  assert.strictEqual(u.draft, 'open the', 'talk instead: the draft stays in the box');
  step(L.state(u, ready, S('hearing')));
  step(L.away(u));
  known = ''; step(L.shared(u, ''));
  step(L.type(u)); step(L.input(u, 'scroll down')); step(L.key(u, 'Escape', false, 1000));
  assert.deepStrictEqual(toMain, ['open the', 'scroll down', ''], 'only the box\'s own changes');
}

// ---- 3. Status: Stop, then a task that needs you, while a draft is open; live words; done ----
{
  // Stop from the orb leaves the box; a task asking for you then takes its place in the chip, and a click goes to it.
  const stopped = L.orb(L.hover(ui0, true).ui, S('working'));
  assert.deepStrictEqual(fx(stopped), ['stop', 'typing:on', 'focus:ask'], 'Stop: she stops, the box is ready');
  let ui = L.input(stopped.ui, 'actually use the').ui;
  // The stopped task still reporting: late progress of the same mode leaves the follow-up open.
  assert.deepStrictEqual(fx(L.state(ui, S('working'), S('working', { label: 'Still working' }))), [], 'late progress does not close the follow-up');
  assert.ok(L.look(S('working', { label: 'Still working' }), ui).box);
  // A new request that needs you: the box collapses and the request shows in the chip; the draft waits in it.
  const asking = S('waiting', { open: true, act: 'Answer' });
  const interrupted = L.state(ui, S('working'), asking);
  assert.deepStrictEqual(fx(interrupted), ['typing:off'], 'a task that needs you takes priority over the draft');
  assert.strictEqual(interrupted.ui.draft, 'actually use the', 'the draft waits in it');
  assert.strictEqual(L.look(asking, { ...interrupted.ui, over: true }).box, false, 'collapsed, though the pointer is on it');
  const v = L.look(asking, interrupted.ui);
  assert.ok(!v.box && v.cls.includes('chip') && !v.cls.includes('boxed'), 'the request shows in the chip, where the box was');
  // Another question while one waits is new too; the same question again is not.
  const typingAgain = L.type(interrupted.ui).ui;
  assert.deepStrictEqual(fx(L.state(typingAgain, asking, S('waiting', { label: 'Claude needs you: Delete dist?', open: true }))), ['typing:off'], 'a new question closes it');
  assert.deepStrictEqual(fx(L.state(typingAgain, asking, { ...asking })), [], 'the same question again does not');
  assert.deepStrictEqual(fx(L.state(typingAgain, asking, ready)), [], 'back to ready: nothing new began');
  assert.deepStrictEqual(fx(L.state(typingAgain, ready, S('working'))), ['typing:off'], 'work starts from idle');
  assert.deepStrictEqual(fx(L.state(typingAgain, ready, S('paused'))), ['typing:off']);
  assert.deepStrictEqual(fx(L.state(typingAgain, S('working'), S('paused'))), [], 'busy to less busy: not new');
  assert.deepStrictEqual(fx(L.state(typingAgain, S('working'), S('speaking'))), [], 'a spoken reply ("Stopped.") does not close it');
  assert.deepStrictEqual(fx(L.state(typingAgain, ready, S('speaking'))), [], 'nor does talking from idle');
  // Back on it later: open again, the draft still there.
  assert.ok(L.look(ready, L.hover(interrupted.ui, true).ui).box && L.hover(interrupted.ui, true).ui.draft === 'actually use the');
  assert.strictEqual(v.text, 'Claude needs you: Run npm test');
  assert.ok(v.cls.includes('waiting') && v.cls.includes('acts'), 'amber, with what a click does');
  assert.strictEqual(v.act, 'Answer');
  assert.strictEqual(v.chipLabel, 'Claude needs you: Run npm test. Answer in FriedLiver');
  assert.deepStrictEqual(fx(L.chip(interrupted.ui, asking)), ['open'], 'a click on it brings the editor forward');
  assert.strictEqual(v.stops, true, 'the box collapsed: the orb stops her again');
  assert.strictEqual(L.look(asking, typingAgain).stops, false, 'the orb talks instead while the box is in use');
  assert.strictEqual(v.live, 'Claude needs you: Run npm test', 'a screen reader is told');
  assert.deepStrictEqual(fx(L.chip(ui, ready)), [], 'nothing to go to: the chip does nothing');
  // Stop while she hears you and a task still works: the next state is working (then her "Stopped."), and the
  // follow-up box Stop opened stays open through both.
  const hearingStop = L.orb(L.hover(ui0, true).ui, S('hearing'));
  assert.deepStrictEqual(fx(hearingStop), ['stop', 'typing:on', 'focus:ask'], 'Stop while hearing: the box is ready');
  const afterStop = L.input(hearingStop.ui, 'no, the other file').ui;
  assert.deepStrictEqual(fx(L.state(afterStop, S('hearing'), S('working'))), [], 'hearing to a task still working: the box stays');
  assert.deepStrictEqual(fx(L.state(afterStop, S('working'), S('speaking', { label: 'Stopped.' }))), [], 'her "Stopped.": the box stays');
  assert.ok(L.look(S('working'), afterStop).box && L.look(S('speaking'), afterStop).box, 'and shows');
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
  assert.ok(page.includes("$('lead').style.setProperty('--level', String(v.level));"));
  // Working, waiting and paused each have a mark and words of their own; done says so, then is gone.
  assert.deepStrictEqual(['working', 'waiting', 'paused'].map((m) => ['work', 'waiting', 'paused'].filter((c) => L.look(S(m), ui0).cls.includes(c)).join()), ['work', 'waiting', 'paused']);
  for (const mark of ['.work #spin { display: block;', '.waiting #who { display: flex;', '.paused #lead::after {']) assert.ok(page.includes(mark), mark);
  assert.ok(/#who::before \{[^}]*var\(--needs\)/.test(page), 'ember is for what needs you');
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
  assert.ok(css.includes(':focus-visible { outline: 2px solid var(--dim); outline-offset: 1px; }'));
}

// ---- Light and dark desktops: the text is read on the bar over either, in both looks (WCAG AA, 4.5:1 for small text) ----
{
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const over = (top, a, under) => top.map((c, i) => c * a + under[i] * (1 - a));
  const lum = (rgb) => { const [r, g, b] = rgb.map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // The values of the shared look itself; the page has no colour of its own.
  assert.ok(!/#[0-9a-f]{3,8}\b(?=[^{}]*;)|rgba?\(/i.test(page.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/\/\*[\s\S]*?\*\//g, '')), 'colours live in look.css');
  const [light, dark] = [css.slice(0, css.indexOf('@media (prefers-color-scheme: dark)')), css.slice(css.indexOf('@media (prefers-color-scheme: dark)'))];
  for (const [look, values] of [['light', light], ['dark', dark]]) {
    const v = (name) => hex(values.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))[1]);
    const [, r, g, b, a] = values.match(/--bar: rgba\((\d+), (\d+), (\d+), ([\d.]+)\);/).map(Number);
    const pairs = [['white desktop', [255, 255, 255]], ['black desktop', [0, 0, 0]]].flatMap(([name, desk]) => {
      const bar = over([r, g, b], a, desk);
      return [[`text on a ${name}`, v('text'), bar], [`who asks on a ${name}`, v('dim'), bar]];
    });
    // The box, the act's button and the send button are opaque: the desktop does not change them.
    pairs.push(['typed text', v('text'), v('card')], ['the placeholder', v('faint'), v('card')], ['small grey text', v('faint'), v('page')], ['a quiet button', v('text'), v('fill')], ['the primary button', v('on-ink'), v('ink')], ['an error', v('bad'), v('card')]);
    for (const [what, fg, bg] of pairs) assert.ok(ratio(fg, bg) >= 4.5, `${look}: ${what}: ${ratio(fg, bg).toFixed(2)}:1`);
    assert.ok(ratio(v('needs'), v('card')) >= 3, 'the dot, as a graphic');
  }
}

console.log('Maya at the top, the page: ok');
