// A demo sales dashboard. Everything comes from config.json; the numbers are made up from a seed, per region and period.
let cfg;
const $ = (id) => document.getElementById(id);
const state = { region: null, period: null, picked: null, queue: [] };

/** A small seeded random source, so the same filters always show the same numbers. */
function rng(seedText) {
  let h = 2166136261;
  for (const c of seedText) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
const between = (r, [lo, hi]) => lo + r() * (hi - lo);
const money = (n) => `${cfg.currency}${Math.round(n).toLocaleString('en-US')}`;

function data(region, period) {
  const r = rng(`${cfg.seed}|${region}|${period}`);
  return cfg.products.map((name) => ({
    name,
    revenue: between(r, cfg.revenueRange),
    margin: Math.round(between(r, cfg.marginRange) * 10) / 10,
    change: Math.round((r() * 40 - 18) * 10) / 10,
  }));
}

function button(label, group, key) {
  const b = document.createElement('button');
  b.textContent = label;
  b.className = 'seg';
  b.setAttribute('aria-pressed', String(state[key] === label));
  b.addEventListener('click', () => { state[key] = label; render(); });
  group.append(b);
}

function render() {
  for (const [id, list, key] of [['regions', cfg.regions, 'region'], ['periods', cfg.periods, 'period']]) {
    $(id).replaceChildren(); list.forEach((x) => button(x, $(id), key));
  }
  const rows = data(state.region, state.period);
  const total = rows.reduce((s, x) => s + x.revenue, 0);
  const avg = rows.reduce((s, x) => s + x.margin, 0) / rows.length;
  const low = rows.reduce((a, b) => (b.margin < a.margin ? b : a));
  const kpis = [['Revenue', money(total)], ['Orders', Math.round(total / 31).toLocaleString('en-US')], ['Average margin', `${avg.toFixed(1)}%`], ['In review', String(state.queue.length)]];
  $('kpis').replaceChildren(...kpis.map(([k, v]) => Object.assign(document.createElement('div'), { className: 'kpi', innerHTML: `<span>${k}</span><b>${v}</b>` })));
  const max = Math.max(...rows.map((x) => x.revenue));
  $('chart').replaceChildren(...rows.map((x) => {
    const bar = document.createElement('div');
    bar.className = `bar${x === low ? ' low' : ''}`;
    bar.innerHTML = `<i style="height:0%"></i><span>${x.name}</span>`;
    requestAnimationFrame(() => requestAnimationFrame(() => { bar.firstChild.style.height = `${(x.revenue / max) * 100}%`; }));
    return bar;
  }));
  $('rows').replaceChildren(...rows.map((x) => {
    const tr = document.createElement('tr');
    if (state.picked === x.name) tr.className = 'picked';
    tr.innerHTML = `<td>${x.name}</td><td>${money(x.revenue)}</td><td class="${x === low ? 'bad' : ''}">${x.margin}%</td><td class="${x.change < 0 ? 'down' : 'up'}">${x.change > 0 ? '+' : ''}${x.change}%</td>`;
    const td = document.createElement('td');
    const flag = document.createElement('button');
    flag.textContent = 'Flag';
    flag.className = 'flag';
    flag.setAttribute('aria-label', `Flag ${x.name}, margin ${x.margin}%`);
    flag.addEventListener('click', () => { state.picked = x.name; $('picked').textContent = `Flagging: ${x.name} (${x.margin}% margin, ${state.region}, ${state.period.toLowerCase()})`; $('send').disabled = false; render(); });
    td.append(flag); tr.append(td);
    return tr;
  }));
  $('queue').replaceChildren(...state.queue.map((q) => Object.assign(document.createElement('li'), { innerHTML: `<b>${q.name}</b><span>${q.note}</span>` })));
  document.title = `${state.region} · ${state.period} - Sales dashboard`;
}

function wire() {
$('send').addEventListener('click', () => {
  if (!state.picked) return;
  state.queue.unshift({ name: state.picked, note: $('note').value.trim() });
  const toast = $('toast');
  toast.textContent = `Sent to review: ${state.picked}`;
  toast.className = 'show';
  setTimeout(() => { toast.className = ''; }, 4000);
  state.picked = null; $('note').value = ''; $('send').disabled = true; $('picked').textContent = 'Pick a product with Flag.';
  render();
});
}
fetch('config.json').then((r) => r.json()).then((c) => {
  cfg = c; state.region = cfg.regions[0]; state.period = cfg.periods[0];
  $('company').textContent = cfg.company; $('title').textContent = cfg.title;
  wire(); render();
});
