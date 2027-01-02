// Her window's page: the talk, a card alone, settings, models and the welcome (maya-app TalkView, CardView, SettingsView,
// ModelsView). It shows what main.js says and sends back what was clicked; it decides nothing by itself.
const api = window.maya;
const card = document.getElementById('card');
let s = null;

// ---- making elements
function h(tag, more = {}, ...inside) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(more)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...inside.flat(9).filter((x) => x || x === 0));
  return el;
}
const ICONS = {
  back: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', check: 'M5 12.5l4.5 4.5L19 7.5',
  mic: 'M12 3.5a3 3 0 0 0-3 3V12a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3zM6 11.5a6 6 0 0 0 12 0M12 17.5V21', wave: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0', bend: 'M6 5v6a3 3 0 0 0 3 3h10M15 10l4 4-4 4',
  pay: 'M3 7.5A1.5 1.5 0 0 1 4.5 6h15A1.5 1.5 0 0 1 21 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 16.5zM3 10h18M6.5 14.5h3',
  ask: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.1.9-1.1 1.8M12 16.6v.1',
  hand: 'M8 12V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6c-3 0-4.5-1.5-6-4.5l-1.2-2.4a1.4 1.4 0 0 1 2.4-1.4L8 14',
  bad: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5v5.5M12 16.4v.1', ring: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', ticked: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.3l2.8 2.8L16 9.6',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, name === 'stop' ? 'rect' : 'path');
  if (name === 'stop') for (const [k, v] of Object.entries({ x: 7, y: 7, width: 10, height: 10, rx: 2, fill: 'currentColor', stroke: 'none' })) path.setAttribute(k, v);
  else path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
const sign = (name, says, act, filled) => h(`button.sign${filled ? '.filled' : ''}`, { title: says, 'aria-label': says, onclick: act }, icon(name));
const btn = (text, act, more = {}) => h(`button.btn${more.filled ? '.filled' : ''}`, { onclick: act, disabled: !!more.disabled, ...(more.key ? { 'data-key': more.key } : {}) }, text, more.icon && icon(more.icon));

/** Her sign: still when nothing runs, moving while she listens and works, warm when she needs the person. */
let mood = { is: 'rest', level: 0 };
function mark(size = 32) {
  const el = h('span.mark', { 'aria-hidden': 'true', style: `width:${size}px;height:${size}px` });
  Orb.MARK.forEach(([top, bottom], i) => el.append(h('i', { style: `left:${5.5 + 19.5 * i}%;top:${14 + 72 * top}%;height:${72 * (bottom - top)}%` })));
  return el;
}
const still = matchMedia('(prefers-reduced-motion: reduce)');
setInterval(() => {
  const t = Date.now() / 1000;
  const el = card.querySelector('.bar .mark');
  if (!el) return;
  el.classList.toggle('needs', mood.is === 'needs');
  [...el.children].forEach((bar, i) => {
    const y = still.matches || mood.is === 'rest' || mood.is === 'needs' ? 1
      : mood.is === 'listening' ? 0.55 + Math.min(1, mood.level) * 0.45 * (0.6 + 0.4 * Math.sin(t * 9 + i * 1.7)) : 0.9 + 0.1 * Math.sin(t * 4 + i * 0.9);
    const now = y === 1 ? '' : `scaleY(${y.toFixed(3)})`;
    if (bar.style.transform !== now) bar.style.transform = now;
  });
}, 33);

// ---- each part is made again only when what it shows changed, so a field keeps its words and its caret
let parts = new Map();
function part(name, shows, make) {
  const key = JSON.stringify(shows) ?? '';
  const was = parts.get(name);
  if (was?.key === key) return was.el;
  const el = make();
  const from = document.activeElement?.dataset?.key;
  parts.set(name, { key, el });
  if (from && was?.el.contains(document.activeElement)) queueMicrotask(() => card.querySelector(`[data-key="${CSS.escape(from)}"]`)?.focus());
  return el;
}
function fill(el, children) {
  const now = children.flat(9).filter(Boolean);
  if (now.length === el.childNodes.length && now.every((c, i) => c === el.childNodes[i])) return;
  const typing = document.activeElement;
  el.replaceChildren(...now);
  if (typing && typing !== document.activeElement && el.contains(typing)) typing.focus();
}
const redo = (name) => { parts.delete(name); render(); };

/** The little Markdown she writes: bold, italics, code and links; the rest as it is. */
function marked(text) {
  const out = [];
  const re = /\*\*([^*\n]+)\*\*|__([^_\n]+)__|(?<![\w*])\*([^*\n]+)\*(?![\w*])|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    out.push(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1] || m[2]) out.push(h('b', {}, m[1] || m[2]));
    else if (m[3]) out.push(h('em', {}, m[3]));
    else if (m[4]) out.push(h('code', {}, m[4]));
    else out.push(h('a.free', { href: '#', title: m[6], onclick: (e) => { e.preventDefault(); api.do('link', m[6]); } }, m[5]));
  }
  out.push(text.slice(at));
  return out;
}

// ---- the card that waits for the person
/** What was picked and typed, per card. */
const given = new Map();
const of = (id) => given.get(id) ?? given.set(id, { picks: {}, typed: {} }).get(id);
function values(c) {
  const { picks, typed } = of(c.id);
  const all = {};
  for (const f of c.fields ?? []) {
    const p = picks[f.key];
    if (p?.length) all[f.key] = f.type === 'multi' ? p : f.type === 'boolean' ? p[0] === 'true' : p[0];
    else if (typed[f.key]) {
      if (f.type !== 'number') all[f.key] = typed[f.key];
      else if (Number.isFinite(Number(typed[f.key]))) all[f.key] = Number(typed[f.key]);
    }
  }
  return all;
}
const whole = (c) => {
  const v = values(c);
  return (c.fields ?? []).every((f) => !f.required || v[f.key] !== undefined) && (!c.fields || Object.keys(v).length > 0);
};

/**
 * Allowed only by holding it a second: a click, or a key pressed by mistake, does nothing. It counts when it is let go:
 * she presses the button in the app at once, and with the person's own finger still down that press would be lost.
 */
function holdButton(text, act) {
  let at = null, timer, whole = false;
  const words = h('span', {}, text);
  const el = h('button.hold', { 'aria-label': `${text}. Press and hold.` }, words);
  const over = () => { clearTimeout(timer); at = null; whole = false; words.textContent = text; el.classList.remove('held'); };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isTrusted) return;
    el.setPointerCapture(e.pointerId);
    el.style.minWidth = `${el.offsetWidth}px`;
    at = { x: e.clientX, y: e.clientY };
    el.classList.add('held');
    timer = setTimeout(() => { whole = true; words.textContent = 'Let go'; }, 1000);
  });
  el.addEventListener('pointermove', (e) => { if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 40) over(); });
  el.addEventListener('pointerup', () => { const yes = at && whole; over(); if (yes) act(); });
  for (const end of ['pointercancel', 'lostpointercapture']) el.addEventListener(end, over);
  return el;
}

function cardView(c) {
  const mine = of(c.id);
  const say = (allow) => api.do('answer', { id: c.id, allow, values: allow ? values(c) : {} });
  const go = () => { const b = card.querySelector('[data-key="go"]'); if (b) b.disabled = !whole(c); };
  const option = (f, o) => {
    const on = mine.picks[f.key]?.includes(o.value) ?? false;
    return h('button.option', { role: f.type === 'multi' ? 'checkbox' : 'radio', 'aria-checked': String(on), 'data-key': `${f.key}:${o.value}`, onclick: () => {
      const now = f.type === 'multi' ? mine.picks[f.key] ?? [] : [];
      mine.picks[f.key] = on ? now.filter((x) => x !== o.value) : [...now, o.value];
      redo(`card ${c.id}`);
    } }, icon(on ? 'ticked' : 'ring'), h('span.grow', {}, h('div.medium', {}, o.title), o.description && h('div.small.muted', {}, o.description)));
  };
  const field = (f) => h('div.stack.tight', {},
    f.title && f.title !== c.title && h('div.medium.soft', {}, f.title),
    f.type === 'boolean' ? [option(f, { value: 'true', title: 'Yes' }), option(f, { value: 'false', title: 'No' })]
      : f.options ? f.options.map((o) => option(f, o))
        : h('input.field', { placeholder: 'Your answer', 'aria-label': f.title || c.title, value: mine.typed[f.key] ?? '', 'data-key': `in:${f.key}`, oninput: (e) => { mine.typed[f.key] = e.target.value; go(); }, onkeydown: (e) => { if (e.key === 'Enter' && whole(c)) say(true); } }));
  const question = c.kind === 'question';
  return h('div.ask', { role: 'group', 'aria-label': c.title },
    h('div.stack.tight', {},
      h('div.label.small.bold.needs', {}, icon(c.money ? 'pay' : question ? 'ask' : 'hand'), c.money ? 'Spends money' : question ? 'Maya asks' : c.hold ? 'Can’t be undone' : 'Needs your OK'),
      h('div.lead.bold', { style: s.alone ? 'padding-right:16px' : '' }, c.title),
      c.detail && h('div.soft.clamp.pick.free', { style: '--lines:6;white-space:pre-line' }, c.detail)),
    (c.fields ?? []).map(field),
    h('div.end', {}, btn(question ? 'Skip' : 'Don’t allow', () => say(false)),
      c.hold ? holdButton(c.money ? 'Hold to pay' : 'Hold to allow', () => say(true)) : btn(question ? 'Answer' : 'Allow', () => say(true), { filled: true, disabled: !whole(c), key: 'go' })));
}

// ---- the talk
const IDEAS = ['Open my calendar for tomorrow', 'Find the newest PDF in Downloads', 'Play something calm'];
let input;
function talk() {
  const m = s.maya, mic = s.mic;
  const listening = mic.on && (!m.busy || !!mic.words);
  mood = m.cards.length ? { is: 'needs' } : listening ? { is: 'listening', level: mic.level } : { is: m.busy ? 'working' : 'rest' };
  if (!input) {
    input = h('input', { 'aria-label': 'What should Maya do?', spellcheck: 'false', 'data-key': 'words', onkeydown: (e) => {
      if (e.key !== 'Enter' || !s.maya.ready || !input.value.trim()) return;
      api.do('send', input.value);
      input.value = '';
    } });
  }
  if (mic.words) { input.value = mic.words; input.dataset.heard = '1'; } else if (input.dataset.heard) { input.value = ''; delete input.dataset.heard; }
  input.placeholder = !m.ready ? 'Waking up…' : mic.on && !m.busy ? 'Listening…' : m.busy ? 'Add, change or ask something…' : 'What should I do?';
  const shown = m.request + m.answer;
  const trouble = m.trouble || mic.trouble;
  const signs = part('signs', [m.busy, !!shown, mic.on], () => h('div.signs', {},
    !m.busy && shown && sign('plus', 'New chat', () => { input.value = ''; api.do('fresh'); }),
    sign(mic.on ? 'wave' : 'mic', mic.on ? 'Stop listening' : 'Talk', () => api.do('mic'), mic.on && !m.busy),
    m.busy ? sign('stop', 'Stop', () => api.do('stop'), true) : sign('sliders', 'Settings', () => api.do('page', 'settings'))));
  const top = part('top', 0, () => h('div.bar', {}, mark()));
  fill(top, [top.firstChild, input, signs]);
  const any = shown || m.note || m.next.length || m.cards.length || trouble || mic.note || m.busy;
  if (!any) return [top, m.ready && part('ideas', 0, () => h('div.under.ideas', {}, IDEAS.map((idea) => h('button.idea', { onclick: () => api.do('send', idea) }, icon('bend'), idea))))];
  const under = part('under', 0, () => h('div.under.pad.stack'));
  fill(under, [
    m.request && part('request', m.request, () => h('div.muted.clamp', {}, m.request)),
    m.held && part('held', s.allowed, () => allowUses(true)),
    m.busy && !m.cards.length && part('step', m.step, () => h('div.soft.one', {}, m.step || 'Thinking…')),
    m.cards.map((c) => part(`card ${c.id}`, [c, false], () => cardView(c))),
    m.answer && part('answer', m.answer, () => h('div.answer.pick.free', {}, marked(m.answer))),
    m.note && part('note', m.note, () => h('div.pick.free', {}, marked(m.note))),
    m.next.length > 0 && part('next', m.next, () => h('div.stack.tight', {}, h('div.small.bold.muted', {}, 'Next'),
      m.next.slice(0, 6).map((j) => h('div.job', {}, h('span.grow.one.soft', {}, j.text), h('button', { 'aria-label': `Take off: ${j.text}`, title: 'Take off', onclick: () => api.do('drop', j.id) }, icon('close')))),
      m.next.length > 6 && h('div.small.muted', { style: 'padding-left:24px' }, `and ${m.next.length - 6} more`))),
    mic.note && part('voice note', mic.note, () => h('div.small.muted', {}, mic.note)),
    trouble && part('trouble', trouble, () => h('div.label.top.bad', {}, icon('bad'), h('span.pick.free', {}, trouble))),
  ]);
  return [top, under];
}

// ---- settings
const row = (name, note, right) => h('div.row', {}, h('div.grow.stack.close', {}, h('div.medium', {}, name), h('div.small.muted', {}, note)), right);
const choices = (all, now, choose, key) => h('div.choices', { role: 'radiogroup' }, all.map(([value, name]) => h('button', { role: 'radio', 'aria-checked': String(value === now), 'data-key': `${key}:${value}`, onclick: () => choose(value) }, name)));
const here = () => (s.os === 'windows' ? 'this PC' : 'this computer');
function allowRow(name, note, on, off) {
  return row(name, note, on ? h('span.label.medium.ok', {}, icon('check'), 'On') : off);
}
/** Linux needs a few programs: her own click installs them, behind the system's password window, or the line to do it by hand. */
function allowUses(first) {
  const a = s.allowed;
  const note = a.uses ? (s.os === 'windows' ? 'Windows lets her press and type for you.' : 'To press and type for you.')
    : a.installing ? 'Installing them now…' : `She needs a few small programs: ${a.missing.join(', ')}.${first ? ' I start as soon as they are here.' : ''}`;
  return h('div.stack.tight', {},
    allowRow(first ? 'First, let me use your apps' : 'Use apps', note, a.uses, a.installing ? null : a.can ? btn('Turn on', () => api.do('allow'), { key: 'allow' }) : btn('Copy the line', () => api.do('copy', a.how), { key: 'copy' })),
    !a.uses && !a.can && a.how && h('div.command.pick.free', {}, a.how));
}
function allowSees() {
  const a = s.allowed;
  return allowRow('See the screen', a.sees ? 'To see what an app shows.' : a.wayland ? 'Wayland lets no app look at or click in another. Log in with “on Xorg” for all of it.' : 'Comes with the programs above.', a.sees, h('span.muted', {}, 'Off'));
}
const head = (name, back) => h('div.head', {}, sign('back', 'Back', back), h('h1.title.bold', {}, name));
const AGENTS = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', antigravity: 'Antigravity', copilot: 'Copilot', opencode: 'OpenCode' };
function thinks(set) {
  const all = set.agent === 'own' ? set.own?.model.split('/').at(-1) ?? 'A model' : AGENTS[set.agent] ?? set.agent;
  return all.length > 28 ? `${all.slice(0, 16)}…${all.slice(-10)}` : all;
}
function settings() {
  const set = s.maya.settings;
  return [part('settings', [set, s.allowed, s.small, s.shortcut], () => h('div', {},
    head('Settings', () => api.do('page', 'back')),
    h('div.pad.stack', {},
      row('Maya thinks with', `Claude, Codex and others, a model on ${here()}, or any online.`, btn(thinks(set), () => api.do('page', 'models'), { icon: 'right', key: 'models' })),
      row('Asks you', set.asks === 'money' ? 'Paying, deleting and what can’t be undone always ask.' : 'She asks before each step that changes something.', choices([['money', 'For money only'], ['steps', 'At each step']], set.asks, (asks) => api.do('choose', { asks }), 'asks')),
      row('Works', set.works === 'front' ? 'You see the cursor move and the apps open.' : 'She keeps out of your way where an app allows it.', choices([['front', 'In front'], ['background', 'Behind']], set.works, (works) => api.do('choose', { works }), 'works')),
      row(`Small requests on ${here()}`, s.small || `A small model on ${here()} does things like “too loud” at once.`, h('button.switch', { role: 'switch', 'aria-checked': String(set.small), 'aria-label': 'Small requests', 'data-key': 'small', onclick: () => api.do('choose', { small: !set.small }) })),
      h('hr'),
      allowUses(false), allowSees())))];
}

// ---- models
const PROVIDERS = [['OpenRouter', 'https://openrouter.ai/api/v1'], ['OpenAI', 'https://api.openai.com/v1'], ['Google', 'https://generativelanguage.googleapis.com/v1beta/openai'],
  ['Groq', 'https://api.groq.com/openai/v1'], ['Mistral', 'https://api.mistral.ai/v1'], ['DeepSeek', 'https://api.deepseek.com/v1'], ['xAI', 'https://api.x.ai/v1'], ['Other address', '']];
const online = { provider: 0, address: '', key: '', search: '', asked: '', saved: false };
const address = () => PROVIDERS[online.provider][1] || online.address.trim();
async function saved() {
  const now = address() ? await api.hasKey(address()) : false;
  if (now !== online.saved) { online.saved = now; render(); }
}
function models() {
  const m = s.maya, set = m.settings;
  const model = (name, note, on, act) => h('button.model', { role: 'radio', 'aria-checked': String(on), 'data-key': `model:${note}:${name}`, onclick: act }, h('span.grow.one', {}, name), note && h('span.small.muted', {}, note), icon('check'));
  const chosen = (url, name) => set.agent === 'own' && set.own?.url === url && set.own.model === name;
  const take = (url, name) => api.do('choose', { agent: 'own', own: { url, model: name } });
  const group = (name, ...inside) => h('div.stack.tight', {}, h('div.small.bold.muted', {}, name), inside);
  const top = part('models head', 0, () => head('Maya thinks with', () => api.do('page', 'settings')));
  const list = part('models', 0, () => h('div.list.free', { tabindex: '-1' }, h('div.pad.stack.wide')));
  const inList = m.found.filter((a) => AGENTS[a]);
  const answered = m.online && (m.online.url === online.asked || !m.online.url) ? m.online : null;
  fill(list.firstChild, [
    inList.length > 0 && part('signed in', [inList, set], () => group(`Signed in on ${here()}`, inList.map((a) => model(AGENTS[a], '', set.agent === a, () => api.do('choose', { agent: a }))))),
    part('here', [m.here, set], () => group(`Running on ${here()}`,
      !m.here.length && [h('div.small.muted', {}, 'Nothing found. Open Ollama or LM Studio with a model that can use tools, then look again.'), h('div', {}, btn('Look again', () => api.do('look'), { key: 'look' }))],
      m.here.flatMap((p) => p.models.map((name) => model(name, p.name, chosen(p.url, name), () => take(p.url, name)))))),
    part('connect', [online.provider, online.saved, s.keysLast], () => {
      const go = btn('Connect', () => {
        online.asked = address();
        online.search = '';
        api.do('connect', { url: online.asked, key: online.key });
        online.key = '';
        setTimeout(() => void saved().then(() => redo('connect')), 200);
        redo('found');
      }, { filled: true, disabled: !address(), key: 'connect' });
      return group('Online, with your own key', h('div', { style: 'display:flex;gap:8px' },
        h('select.field', { 'aria-label': 'Provider', 'data-key': 'provider', onchange: (e) => { Object.assign(online, { provider: e.target.selectedIndex, key: '', asked: '', saved: false }); render(); void saved(); } }, PROVIDERS.map(([name], i) => h('option', { selected: i === online.provider }, name))),
        !PROVIDERS[online.provider][1] && h('input.field.grow', { placeholder: 'https://…/v1', 'aria-label': 'Address', 'data-key': 'address', spellcheck: 'false', value: online.address, oninput: (e) => { online.address = e.target.value; go.disabled = !address(); }, onchange: () => void saved() }),
        h('input.field.grow', { type: 'password', placeholder: online.saved ? 'Key saved' : 'Key', 'aria-label': 'Key', 'data-key': 'key', value: online.key, oninput: (e) => { online.key = e.target.value.trim(); }, onkeydown: (e) => { if (e.key === 'Enter' && address()) go.click(); } }), go),
      h('div.small.muted', {}, `${s.keysLast ? `The key stays on ${here()}, locked to your account,` : `There is no keyring on ${here()}: the key is kept until Maya quits,`} and is sent only to that address. The provider may charge you for what she uses.`));
    }),
    answered && online.asked && part('found', [answered, online.search, set, online.asked], () => h('div.stack.tight', {},
      answered.trouble && h('div.label.bad', {}, icon('bad'), answered.trouble),
      answered.models.length > 8 && h('input.field', { placeholder: `Find among ${answered.models.length} models`, 'aria-label': 'Find a model', 'data-key': 'search', value: online.search, oninput: (e) => { online.search = e.target.value; render(); const i = card.querySelector('[data-key=search]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }),
      answered.models.filter((n) => n.toLowerCase().includes(online.search.toLowerCase())).slice(0, 40).map((n) => model(n, '', chosen(online.asked, n), () => take(online.asked, n))))),
  ]);
  return [top, list];
}

// ---- the first start
let asks = 'money';
function welcome() {
  const m = s.maya;
  const can = m.settings.agent === 'own' || m.found.length > 0 || m.here.length > 0;
  /** What she would start with: what was chosen, else the first there is. */
  const first = m.settings.agent === 'own' || m.found.includes(m.settings.agent) ? m.settings
    : m.found.length ? { ...m.settings, agent: m.found[0] } : m.here.length ? { ...m.settings, agent: 'own', own: { url: m.here[0].url, model: m.here[0].models[0] } } : m.settings;
  return [part('welcome', [first, can, m.ready, asks, s.allowed, s.shortcut], () => h('div.pad.stack.wide', {},
    h('div.row', {}, mark(40), h('div.stack.close', {}, h('h1.title.bold', {}, 'Hi, I’m Maya'), h('div.muted', {}, `Tell me what to do on ${here()}, and I’ll do it.`))),
    h('div.stack', {},
      allowUses(false), allowSees(),
      row('A model to think with', !m.ready || can ? 'You can change it any time in Settings.' : `Claude, Codex, a model on ${here()}, or any online with your key.`, btn(can ? thinks(first) : 'Choose', () => api.do('page', 'models'), { key: 'models' })),
      row('Ask you', asks === 'money' ? 'I work on my own. Paying, deleting and what can’t be undone always ask.' : 'I ask before each step that changes something.', choices([['money', 'For money only'], ['steps', 'At each step']], asks, (v) => { asks = v; render(); }, 'asks'))),
    h('div.row', { style: 'min-height:0' }, h('div.grow.small.muted', {}, s.shortcut ? `Call me any time with ${s.shortcut}` : 'Call me any time with the button at the top of the screen'),
      btn('Start', () => api.do('welcomed', { ...first, asks }), { filled: true, disabled: !m.ready || !can, key: 'start' }))))];
}

/** What waits for the person, alone under her button once they click that. */
function alone() {
  const c = s.maya.cards[0];
  return [c ? part(`card ${c.id}`, [c, true], () => cardView(c)) : part('held alone', s.allowed, () => h('div', { style: 'padding:16px 40px 16px 16px' }, allowUses(true))),
    part('shut', 0, () => { const x = sign('close', 'Hide', () => api.do('hide')); x.classList.add('shut'); return x; })];
}

let size = '';
const PAGES = { talk, settings, models, welcome };
let page = '';
function render() {
  if (!s) return;
  const now = s.alone ? 'alone' : s.page;
  if (now !== page) {
    // Every page starts as it is, and a page left behind keeps nothing.
    parts = new Map();
    input = undefined;
    if (now === 'models') { Object.assign(online, { asked: '', search: '', key: '' }); void saved(); }
    page = now;
    document.body.classList.toggle('alone', s.alone);
    document.body.classList.toggle('room', s.room);
    fill(card, s.alone ? alone() : PAGES[s.page]());
    if (now === 'talk') input.focus();
  } else fill(card, s.alone ? alone() : PAGES[s.page]());
  for (const id of given.keys()) if (!s.maya.cards.some((c) => c.id === id)) given.delete(id);
  measure();
}
function measure() {
  const r = card.getBoundingClientRect();
  const next = JSON.stringify([page, Math.ceil(r.width), Math.ceil(r.height)]);
  if (next === size || !r.height) return;
  size = next;
  api.do('size', { width: Math.ceil(r.width), height: Math.ceil(r.height) });
}
new ResizeObserver(measure).observe(card);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return api.do('hide');
  // Words typed after a click on something else are for her.
  if (page === 'talk' && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.altKey && !e.metaKey && !/^(INPUT|SELECT)$/.test(document.activeElement?.tagName)) input.focus();
});
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault());
api.onShown(() => input?.focus());
api.onState((now) => { s = now; render(); });
api.state().then((now) => { s = now; render(); });
document.fonts.ready.then(() => { size = ''; measure(); });
