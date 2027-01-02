// `--picture <page>-<dark|light>`: a page as it looks with something in it, for the checks (test/pictures.js), with the
// same pages and words as the Mac's own (App.swift picture). Nothing runs: no engine, no voice.
module.exports = ({ name, maya, talk, tell, set }) => {
  const [what, look] = name.split('-');
  const step = (id, title, state) => ({ id, title, state });
  const steps = [step('1', 'Open Calendar', 'done'), step('2', 'Go to Friday, 9 January', 'done'), step('3', 'New event “Dentist”, 10:00 to 10:30', 'running')];
  const dentist = 'Put a dentist visit in my calendar for Friday at 10';
  const coffee = { request: 'Order the same coffee as last week', busy: true, steps: [step('1', 'Open the shop in Chrome', 'done'), step('2', 'Add “House blend, 250 g”', 'done')],
    cards: [{ id: 'c', kind: 'bridge', title: 'Pay · ₹499 · Coffee shop', detail: 'Press “Place order” in Chrome', hold: true, money: true }] };
  const field = (key, title, type, more) => ({ key, title, type, required: true, ...more });
  const pages = {
    rest: {}, type: {}, busy: { steps, busy: true }, said: {}, idle: {}, settings: {}, welcome: {}, listening: {}, talking: {}, off: {}, acked: {}, sent: {},
    working: { request: dentist, steps, busy: true, next: [{ id: '1', text: 'Find a cheap flight to Delhi' }, { id: '2', text: 'Email Dana the report' }], note: 'An ounce is about 28 grams.' },
    done: { request: dentist, steps: steps.map((s) => ({ ...s, state: 'done' })), answer: 'Done. **Dentist** is in your calendar on Friday, 9 January, from 10:00 to 10:30.' },
    needs: coffee, pay: coffee,
    delete: { request: 'Empty the old folder', busy: true, cards: [{ id: 'c', kind: 'bridge', title: 'Delete 14 files', detail: 'Press “Delete permanently” in Files', hold: true, money: false }] },
    allow: { request: 'Write to Dana', busy: true, cards: [{ id: 'c', kind: 'bridge', title: 'Open Mail', detail: '', hold: false, money: false }] },
    question: { request: 'Message Dana that I’m late', busy: true, cards: [{ id: 'c', kind: 'question', title: 'Which Dana?', detail: '', hold: false, money: false, fields: [field('a', '', 'choice', { options: [{ value: '1', title: 'Dana Lee', description: 'Messages, yesterday' }, { value: '2', title: 'Dana Roy', description: 'WhatsApp' }] })] }] },
    form: { request: 'Book a table', busy: true, cards: [{ id: 'c', kind: 'question', title: 'A few things for the table', detail: '', hold: false, money: false,
      fields: [field('n', 'How many of you?', 'number'), field('o', 'Outside?', 'boolean'), field('w', 'What matters', 'multi', { options: [{ value: 'q', title: 'Quiet' }, { value: 'v', title: 'A view' }] })] }] },
    held: { request: 'Play something calm', held: 'Play something calm' },
    trouble: { request: dentist, trouble: 'Claude is not signed in. Open a terminal, type claude, and sign in once.' },
    models: { here: [{ name: 'Ollama', url: 'http://127.0.0.1:11434/v1', models: ['qwen3:8b', 'llama3.2:3b'] }] },
  };
  const page = pages[what];
  if (!page) throw new Error(`no such picture: ${what}`);
  maya.set({ ready: true, found: ['claude', 'codex'], settings: { ...maya.settings, asks: 'money' }, ...page });
  const voice = { listening: { mic: 'on', hearing: true, level: 0.6, words: 'open chrome and play the most viewed Sidemen video' }, talking: { mic: 'on', speaking: true }, off: { mic: 'denied' } }[what];
  if (voice) Object.defineProperty(talk, 'state', { value: { mic: 'off', hearing: false, speaking: false, level: 0, words: '', demo: false, ...voice } });
  set({ light: look === 'light', shortcut: 'Ctrl Alt Space' });
  if (what === 'said') tell('Done. The video is playing in Chrome.');
  if (what === 'sent') tell('I looked at all three shops. The blue kettle is cheapest at the second one, ₹1,299 with delivery by Monday, so I left it open for you there.');
  if (what === 'acked') setInterval(() => maya.emit('over'), 500);
  if (what === 'held') set({ may: { uses: false, sees: false, missing: ['xdotool', 'wmctrl'], can: true, how: 'sudo apt-get install xdotool wmctrl' } });
  const under = ['pay', 'delete', 'allow', 'question', 'form', 'held'].includes(what);
  const opens = { working: 'talk', idle: 'talk', done: 'talk', trouble: 'talk', settings: 'settings', models: 'models', welcome: 'welcome' }[what];
  setTimeout(() => {
    if (under) set({ asked: true });
    if (what === 'type') set({ type: true });
    if (opens) set({ page: opens, open: true });
  }, 700);
};
