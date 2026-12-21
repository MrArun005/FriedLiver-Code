// A demo support inbox. Everything comes from config.json; nothing is sent anywhere.
let cfg;
const $ = (id) => document.getElementById(id);
const state = { view: 'Open', open: null, tickets: [] };
const ago = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min ` : ''}ago` : `${m} min ago`);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function views() {
  const counts = Object.fromEntries(cfg.statuses.map((s) => [s, state.tickets.filter((t) => t.status === s).length]));
  const urgent = state.tickets.filter((t) => t.status !== 'Solved' && t.priority === 'Urgent').length;
  const list = [...cfg.statuses.map((s) => [s, counts[s]]), ['Urgent', urgent]];
  $('views').replaceChildren(...list.map(([name, n]) => {
    const b = document.createElement('button');
    b.className = `view${state.view === name ? ' on' : ''}`;
    b.innerHTML = `<span>${name}</span><b>${n}</b>`;
    b.addEventListener('click', () => { state.view = name; render(); });
    return b;
  }));
}

function shown() {
  if (state.view === 'Urgent') return state.tickets.filter((t) => t.status !== 'Solved' && t.priority === 'Urgent');
  return state.tickets.filter((t) => t.status === state.view);
}

function list() {
  $('listTitle').textContent = `${state.view} tickets`;
  $('tickets').replaceChildren(...shown().sort((a, b) => b.minutesAgo - a.minutesAgo).map((t) => {
    const b = document.createElement('button');
    b.className = `ticket${state.open === t.id ? ' on' : ''}`;
    b.setAttribute('role', 'listitem');
    b.setAttribute('aria-label', `Open ticket from ${t.customer}: ${t.subject}, ${t.priority}, ${t.minutesAgo} minutes old`);
    b.innerHTML = `<div class="row1"><b>${esc(t.customer)}</b><span class="age">${ago(t.minutesAgo)}</span></div>
      <div class="row2"><span>${esc(t.subject)}</span><em class="${t.priority.toLowerCase()}">${t.priority}</em></div>`;
    b.addEventListener('click', () => { state.open = t.id; render(); });
    return b;
  }));
}

function detail() {
  const t = state.tickets.find((x) => x.id === state.open);
  if (!t) { $('detail').innerHTML = '<p class="empty">Pick a ticket.</p>'; return; }
  $('detail').innerHTML = `
    <div class="head"><h1>${esc(t.subject)}</h1><em class="${t.priority.toLowerCase()}">${t.priority}</em><em class="state s-${t.status.toLowerCase()}">${t.status}</em></div>
    <div class="meta"><span>Customer: ${esc(t.customer)}</span>${t.order ? `<span>Order ${esc(t.order)}</span>` : ''}<span>Topic: ${esc(t.topic)}</span><span>${ago(t.minutesAgo)}</span></div>
    <div class="msg"><div class="who">${esc(t.customer)}</div><p>${esc(t.body)}</p></div>
    ${t.replies.map((r) => `<div class="msg mine"><div class="who">${esc(cfg.agentName)}</div><p>${esc(r)}</p></div>`).join('')}
    <label class="lbl" for="reply">Reply</label>
    <textarea id="reply" aria-label="Reply to ${esc(t.customer)}" rows="4" placeholder="Write a reply"></textarea>
    <div class="actions">
      <div class="status" role="group" aria-label="Status">${cfg.statuses.map((s) => `<button class="st${t.next === s ? ' on' : ''}" data-s="${s}" aria-label="Set status ${s}">${s}</button>`).join('')}</div>
      <button id="send" class="primary">Send reply</button>
    </div>`;
  // Only the buttons change, so what is typed in the reply stays.
  $('detail').querySelectorAll('.st').forEach((b) => b.addEventListener('click', () => {
    t.next = b.dataset.s;
    $('detail').querySelectorAll('.st').forEach((x) => x.classList.toggle('on', x.dataset.s === t.next));
  }));
  $('send').addEventListener('click', () => {
    const text = $('reply').value.trim();
    if (!text) return;
    t.replies.push(text);
    if (t.next) t.status = t.next;
    toast(`Reply sent to ${t.customer}${t.next ? ` · marked ${t.next}` : ''}`);
    render();
  });
}

function toast(text) {
  const el = $('toast'); el.textContent = text; el.className = 'show';
  setTimeout(() => { el.className = ''; }, 4500);
}

function render() {
  views(); list(); detail();
  const t = state.tickets.find((x) => x.id === state.open);
  document.title = `${t ? `${t.customer} - ` : ''}${state.view} - Support inbox`;
}

fetch('config.json').then((r) => r.json()).then((c) => {
  cfg = c;
  state.view = cfg.statuses[0];
  state.tickets = cfg.tickets.map((t) => ({ ...t, status: cfg.statuses[0], replies: [], next: null }));
  $('company').textContent = cfg.company; $('product').textContent = cfg.product;
  render();
});
