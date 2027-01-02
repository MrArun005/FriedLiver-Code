// The button's page (orb.html): what the pointer and the keyboard do there, as OrbController does on the Mac. What she
// is doing comes from main.js; what shows is decided in orb.js.
const $ = (id) => document.getElementById(id);
const api = window.maya;
const orb = $('orb'), x = $('x'), mic = $('mic'), box = $('box'), ask = $('ask'), send = $('send'), chip = $('chip'), label = $('label');
document.documentElement.classList.toggle('linux', api.linux);
document.body.classList.toggle('alone', api.alone);

let s = { view: Orb.view({}), words: '', note: '', follows: false, mic: false };
let typing = api.alone;
let sending = false;
let over = false, onButton = false, shut = false;
let lastOn = null, pointer = null, pressed = null, dragging = false;
let escapedAt = null;
let said = '';

const inside = (r, at, pad = 1) => at.x >= r.left - pad && at.x <= r.right + pad && at.y >= r.top - pad && at.y <= r.bottom + pad;
/** On Linux what is typed goes into a window of its own (main.js): a button that never takes the keyboard cannot give it. */
const away = () => api.linux && !api.alone && typing;

[...$('bars').children].forEach((slot, i) => {
  slot.style.left = `${i * 4.5}px`;
  slot.firstChild.style.setProperty('--at', [0, 0.28, 0.12, 0.36, 0.18][i]);
});

function render() {
  const v = s.view;
  const b = Orb.button(v, { typing, onButton });
  const boxed = api.alone || Orb.typeBox(v, typing, over);
  const c = Orb.chip(v, { words: s.words, note: s.note, sending });

  orb.className = [b.amber && 'amber', b.progress && 'progress', b.dim && 'dim', b.live && 'live', (b.live || b.done) && 'mint', onButton && 'hot', pressed && 'pressed'].filter(Boolean).join(' ');
  // Her sign stays while she works: what a click does shows under the pointer.
  const sign = !onButton && b.face === 'stop';
  $('bars').hidden = b.face !== 'bars' && !sign;
  const scales = Orb.barScales(v);
  [...$('bars').children].forEach((slot, i) => {
    const [top, bottom] = b.live ? [(14 - [5, 10, 14, 9, 5][i]) / 28, (14 + [5, 10, 14, 9, 5][i]) / 28] : Orb.MARK[i];
    slot.style.transform = `scaleY(${scales[i]})`;
    Object.assign(slot.firstChild.style, { top: `${14 * top}px`, height: `${14 * (bottom - top)}px` });
  });
  $('play').toggleAttribute('hidden', b.face !== 'play'); // a drawing has no .hidden of its own
  $('square').hidden = b.face !== 'stop' || sign;
  $('track').hidden = !b.progress;
  orb.setAttribute('aria-label', Orb.buttonLabel(v, typing));

  x.hidden = !Orb.closeShown(v, typing, over);
  mic.className = s.mic ? 'open' : '';
  mic.title = s.mic ? 'Listening. Click to stop.' : 'Talk to Maya';
  mic.setAttribute('aria-label', mic.title);

  box.hidden = !boxed;
  box.style.visibility = away() ? 'hidden' : '';
  box.classList.toggle('typing', typing);
  document.body.classList.toggle('boxed', boxed);
  ask.placeholder = Orb.placeholder(v.mode);
  ask.readOnly = sending;
  send.classList.toggle('grey', !ask.value || sending);
  send.setAttribute('aria-label', sending ? 'Sending…' : 'Send');

  const leads = c.opens || (!Orb.isBusy(v.mode) && c.shown && c.text === s.note.trim() && s.follows);
  chip.classList.toggle('out', !c.shown);
  if (c.shown) {
    label.textContent = c.text;
    $('dot').style.background = c.dot;
    $('act').hidden = !c.act;
    $('act').textContent = c.act;
    $('act').className = v.mode === 'waiting' ? 'amber' : '';
    // Whole: on two lines where one is not enough, but under the open box there is room for one.
    chip.classList.remove('two');
    chip.classList.toggle('two', !boxed && label.scrollWidth > label.clientWidth);
  }
  chip.dataset.leads = leads ? '1' : '';
  chip.setAttribute('role', leads ? 'button' : 'note');
  chip.setAttribute('aria-label', c.opens ? `${c.text}. ${c.act || 'Open'} in Maya` : c.text);
  const now = Orb.spoken(v, c);
  if (now !== said) $('live').textContent = said = now;
  cut();
}

/** Linux: the window is only as large as what it shows; the rest belongs to the app below. */
let shape = '';
function cut() {
  if (!api.linux) return;
  const of = (el, r) => { const b = el.getBoundingClientRect(); return Orb.rounded({ x: b.left, y: b.top, width: b.width, height: b.height }, r); };
  const all = api.alone ? of(box, 17) : [
    ...of(orb, 10), ...(x.hidden ? [] : of(x, 8)), ...of(mic, 9), ...(box.hidden || away() ? [] : of(box, 17)),
    ...(chip.classList.contains('out') ? [] : of(chip, chip.classList.contains('two') ? 10 : 9.5)),
  ];
  const key = JSON.stringify(all);
  if (key !== shape) api.shape(all);
  shape = key;
}

// The pointer: over the button, its two signs, the box (with the gap up to the button) or a line that leads somewhere.
function track(at) {
  if (api.alone) return;
  const was = pointer;
  pointer = at;
  const on = (el) => !el.hidden && inside(el.getBoundingClientRect(), at);
  const gap = () => { const b = box.getBoundingClientRect(); return inside({ left: b.left, right: b.right, top: orb.getBoundingClientRect().bottom, bottom: b.bottom }, at); };
  const onChip = !!at && !!chip.dataset.leads && !chip.classList.contains('out') && on(chip);
  // On the line alone the box stays shut: it would open right under the pointer and push away what is about to be clicked.
  const onHer = dragging || (!!at && (on(orb) || on(x) || on(mic) || (!box.hidden && (gap() || onChip))));
  const onIt = dragging || (!!at && on(orb));
  shut = Orb.stillShut(shut, { over: onHer, onButton: onIt, moved: !!at && !!was && (at.x !== was.x || at.y !== was.y) });
  const now = Date.now();
  if (onHer && !shut) lastOn = now;
  const isOver = !shut && Orb.stillOver(onHer, lastOn, now);
  if (isOver && !onHer) setTimeout(() => track(pointer), Orb.LEAVE_MS + 10);
  api.hover(onHer || onChip || typing);
  if (isOver !== over || onIt !== onButton) {
    over = isOver;
    onButton = onIt;
    render();
  }
}
addEventListener('mousemove', (e) => track({ x: e.clientX, y: e.clientY }));
document.documentElement.addEventListener('mouseleave', () => track(null));
api.onLeft(() => { if (pointer) track(null); });

// A press that moves drags her; one that does not is a click.
orb.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  orb.setPointerCapture(e.pointerId);
  pressed = { x: e.screenX, y: e.screenY };
  render();
});
orb.addEventListener('pointermove', (e) => {
  if (!pressed) return;
  const dx = e.screenX - pressed.x, dy = e.screenY - pressed.y;
  if (!dragging && Orb.isDrag(dx, dy)) dragging = true;
  if (dragging) api.drag(dx, dy);
});
orb.addEventListener('pointerup', () => {
  if (!pressed) return;
  const was = dragging;
  pressed = null;
  dragging = false;
  if (was) api.dragEnd();
  else clicked();
  render();
});
api.onDropped(() => { pressed = null; dragging = false; render(); });
orb.addEventListener('pointercancel', () => { pressed = null; if (dragging) api.dragEnd(); dragging = false; render(); });
orb.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clicked(); } });
addEventListener('contextmenu', (e) => { e.preventDefault(); if (!api.alone) api.menu(); });

function clicked() {
  if (typing) {
    setTyping(false);
    api.listen();
  } else if (Orb.isBusy(s.view.mode)) {
    api.stop();
    setTyping(true);
  } else if (s.view.mode === 'off') api.setUp();
  else api.listen();
}
mic.addEventListener('click', () => api.mic());
x.addEventListener('click', stopNow);
chip.addEventListener('click', () => {
  if (!chip.dataset.leads) return;
  if (s.view.open) api.open();
  else api.follow();
});

// Typing: only then does her window have the keyboard.
function setTyping(on) {
  if (on === typing) return;
  typing = on;
  if (on) {
    shut = false;
    escapedAt = null;
  }
  api.typing(on, ask.value);
  render();
  if (on && !api.linux) { ask.focus(); ask.setSelectionRange(ask.value.length, ask.value.length); } else if (!on) ask.blur();
}
function dismiss(discard) {
  if (discard) ask.value = '';
  shut = true;
  over = false;
  lastOn = null;
  setTyping(false);
  render();
}
function stopNow() {
  escapedAt = null;
  api.stop();
  dismiss(true);
}
ask.addEventListener('mousedown', () => { if (!api.alone) setTyping(true); });
ask.addEventListener('input', render);

/** The window of the box alone says how it ended, and the button's page goes on from there. */
function leave(why) { api.done({ draft: ask.value, why }); }
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.repeat) return;
  e.preventDefault();
  if (Orb.secondEscape(escapedAt, Date.now())) return api.alone ? leave('stop') : stopNow();
  escapedAt = Date.now();
  // The keyboard stays a moment, for a second Escape (main.js gives it back then).
  if (!api.alone) return dismiss(true);
  ask.value = '';
  leave('escape');
});

box.addEventListener('submit', submit);
send.addEventListener('click', submit);
async function submit(e) {
  e.preventDefault();
  const draft = ask.value;
  const text = draft.trim();
  if (!text || sending) return;
  sending = true;
  render();
  const ok = await api.send(text).catch(() => false);
  sending = false;
  const left = Orb.afterSend(ask.value, draft, ok);
  if (left !== null) ask.value = left;
  if (api.alone) leave('sent');
  else if (left === null) render();
  else dismiss(false);
}

api.onState((next) => {
  const closes = Orb.closesTypeBox(s.view, next.view);
  s = next;
  if (typing && closes) return api.alone ? leave('closed') : dismiss(false);
  render();
});
// The shortcut, or the stop square: the box, with these words in it.
api.onType((draft) => {
  if (typeof draft === 'string') ask.value = draft;
  if (api.alone) {
    escapedAt = null;
    // main.js cut the window to nothing when it was closed.
    shape = '';
    render();
    ask.focus();
    ask.setSelectionRange(ask.value.length, ask.value.length);
  } else setTyping(true);
});
api.onTyped(({ draft, why }) => {
  ask.value = draft;
  typing = false;
  if (why === 'stop') stopNow();
  else dismiss(false);
});

api.state().then((now) => { if (now) s = now; render(); document.fonts.ready.then(render); });
