'use strict';
/* ==========================================================
   Contabilizar — gastos diarios, suscripciones, presupuestos
   Todos los datos se guardan en este navegador (localStorage).
   ========================================================== */

const KEY = 'contabilizar.v1';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DEFAULT_CATS = [
  { id: 'super', name: 'Supermercado', icon: '🛒', type: 'gasto' },
  { id: 'rest', name: 'Restaurantes y bares', icon: '🍽️', type: 'gasto' },
  { id: 'trans', name: 'Transporte', icon: '🚗', type: 'gasto' },
  { id: 'casa', name: 'Vivienda', icon: '🏠', type: 'gasto' },
  { id: 'fact', name: 'Facturas (luz, agua…)', icon: '💡', type: 'gasto' },
  { id: 'subs', name: 'Suscripciones', icon: '🔁', type: 'gasto' },
  { id: 'ocio', name: 'Ocio', icon: '🎉', type: 'gasto' },
  { id: 'salud', name: 'Salud', icon: '💊', type: 'gasto' },
  { id: 'ropa', name: 'Ropa', icon: '👕', type: 'gasto' },
  { id: 'edu', name: 'Formación', icon: '📚', type: 'gasto' },
  { id: 'regalos', name: 'Regalos', icon: '🎁', type: 'gasto' },
  { id: 'otros', name: 'Otros gastos', icon: '📦', type: 'gasto' },
  { id: 'nomina', name: 'Nómina', icon: '💼', type: 'ingreso' },
  { id: 'extra', name: 'Trabajos extra', icon: '🧑‍💻', type: 'ingreso' },
  { id: 'ventas', name: 'Ventas', icon: '🏷️', type: 'ingreso' },
  { id: 'otrosing', name: 'Otros ingresos', icon: '💰', type: 'ingreso' },
];
const CYCLES = { semanal: 'Semanal', mensual: 'Mensual', trimestral: 'Trimestral', semestral: 'Semestral', anual: 'Anual' };
const CYCLE_MONTHS = { mensual: 1, trimestral: 3, semestral: 6, anual: 12 };

/* Colecciones de registros con id. Cada registro lleva `u` (última modificación, ms)
   y los borrados quedan en `deleted` para poder combinar datos entre dispositivos. */
const COLLS = ['movs', 'subs', 'goals', 'cats', 'recs', 'debts'];
const SECTIONS = ['budgets', 'settings'];

function defaultState() {
  return {
    version: 2,
    movs: [], subs: [], goals: [], recs: [], debts: [],
    budgets: { total: 0, cats: {} },
    cats: DEFAULT_CATS.map(c => ({ ...c })),
    settings: { currency: 'EUR', theme: 'auto' },
    deleted: {}, stamps: {},
  };
}
function normalize(d) {
  const base = defaultState();
  if (!d || typeof d !== 'object') return base;
  const out = { ...base, ...d, budgets: { ...base.budgets, ...(d.budgets || {}) }, settings: { ...base.settings, ...(d.settings || {}) } };
  for (const c of COLLS) if (!Array.isArray(out[c])) out[c] = base[c];
  out.deleted = { ...(d.deleted || {}) }; out.stamps = { ...(d.stamps || {}) };
  out.budgets.cats ||= {};
  return out;
}
function load() {
  try { return normalize(JSON.parse(localStorage.getItem(KEY))); } catch { return defaultState(); }
}
function snapshot(st) {
  const m = {};
  for (const c of COLLS) for (const r of st[c]) { const { u, ...rest } = r; m[c + ':' + r.id] = JSON.stringify(rest); }
  for (const s of SECTIONS) m['#' + s] = JSON.stringify(st[s]);
  return m;
}
let S = load();
let lastSnap = snapshot(S);
const persist = () => localStorage.setItem(KEY, JSON.stringify(S));
/* Guarda y marca automáticamente qué ha cambiado desde el último guardado */
function save() {
  const now = Date.now(), snap = {};
  for (const c of COLLS) for (const r of S[c]) {
    const { u, ...rest } = r, k = c + ':' + r.id, j = JSON.stringify(rest);
    snap[k] = j;
    if (lastSnap[k] !== j) r.u = now;
    if (k in S.deleted) delete S.deleted[k];
  }
  for (const s of SECTIONS) { const k = '#' + s; snap[k] = JSON.stringify(S[s]); if (lastSnap[k] !== snap[k]) S.stamps[s] = now; }
  for (const k in lastSnap) if (!(k in snap)) S.deleted[k] = now;
  lastSnap = snap;
  persist();
  if (typeof scheduleSync === 'function') scheduleSync();
}

/* ---------- Fechas ---------- */
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dim = (y, m) => new Date(y, m, 0).getDate(); // m 1-12
const mkOf = s => s.slice(0, 7);
function shiftMonth(mk, n) { const [y, m] = mk.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
function addCycle(s, cycle, anchor) {
  const d = parse(s);
  if (cycle === 'semanal') { d.setDate(d.getDate() + 7); return iso(d); }
  let y = d.getFullYear(), m = d.getMonth() + CYCLE_MONTHS[cycle];
  y += Math.floor(m / 12); m %= 12;
  return iso(new Date(y, m, Math.min(anchor || d.getDate(), dim(y, m + 1))));
}
const monthName = mk => { const [y, m] = mk.split('-').map(Number); const s = new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };
const monthShort = mk => { const [y, m] = mk.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'short' }).replace('.', ''); };
const dayLong = s => parse(s).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const dayShort = s => parse(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
function relDays(n) {
  if (n === 0) return 'hoy';
  if (n === 1) return 'mañana';
  if (n === -1) return 'ayer';
  return n > 0 ? `en ${n} días` : `hace ${-n} días`;
}

/* ---------- Dinero ---------- */
let fmtCache;
function money(v, opts = {}) {
  const key = S.settings.currency + (opts.round ? 'r' : '');
  if (!fmtCache || fmtCache.key !== key) {
    fmtCache = { key, f: new Intl.NumberFormat('es-ES', { style: 'currency', currency: S.settings.currency, maximumFractionDigits: opts.round ? 0 : 2, minimumFractionDigits: opts.round ? 0 : 2 }) };
  }
  return fmtCache.f.format(v || 0);
}
const moneyR = v => money(v, { round: true });
function short(v) {
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + 'M';
  if (a >= 1e4) return (v / 1e3).toLocaleString('es-ES', { maximumFractionDigits: 0 }) + 'k';
  return v.toLocaleString('es-ES', { maximumFractionDigits: 0 });
}
function parseAmount(s) {
  if (typeof s === 'number') return s;
  s = String(s || '').trim().replace(/\s|€|\$/g, '');
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const v = parseFloat(s);
  return isFinite(v) ? Math.round(v * 100) / 100 : NaN;
}
/* Importe que cuenta como gasto propio (en un gasto compartido, solo tu parte) */
const mine = m => m.share ?? m.amount;
const sum = arr => arr.reduce((a, m) => a + mine(m), 0);
const fmtInput = v => (v || v === 0) ? String(v).replace('.', ',') : '';

/* ---------- Helpers de datos ---------- */
const cat = id => S.cats.find(c => c.id === id) || { id, name: 'Sin categoría', icon: '❔', type: 'gasto' };
const catsOf = type => S.cats.filter(c => c.type === type);
const monthMovs = mk => S.movs.filter(m => m.date.startsWith(mk));
const gastos = arr => arr.filter(m => m.type === 'gasto');
const ingresos = arr => arr.filter(m => m.type === 'ingreso');
function monthlyEq(s) {
  if (s.cycle === 'semanal') return s.amount * 52 / 12;
  return s.amount / CYCLE_MONTHS[s.cycle];
}
const yearlyEq = s => monthlyEq(s) * 12;

/* Añade un movimiento generado automáticamente. El id es fijo (origen + fecha) para que
   dos dispositivos no lo dupliquen y para que no reaparezca si lo borraste. */
function addAutoMov(id, data) {
  if (S.movs.some(m => m.id === id) || S.deleted['movs:' + id]) return false;
  S.movs.push({ id, ...data });
  return true;
}
/* Registra automáticamente los cobros de suscripciones y los fijos vencidos */
function processSubs() {
  const t = today(); let n = 0, f = 0;
  for (const s of S.subs) {
    if (!s.active) continue;
    let guard = 0;
    while (s.next <= t && guard++ < 520) {
      if (s.autoLog && addAutoMov(`sub-${s.id}-${s.next}`, { type: 'gasto', amount: s.amount, cat: s.cat, date: s.next, note: s.name, method: s.method || 'Tarjeta', subId: s.id })) n++;
      s.next = addCycle(s.next, s.cycle, s.anchor);
    }
  }
  for (const r of S.recs) {
    if (!r.active || r.variable) continue; // los variables esperan a que confirmes el importe
    let guard = 0;
    while (r.next <= t && guard++ < 520) {
      if (addAutoMov(`rec-${r.id}-${r.next}`, { type: r.type, amount: r.amount, cat: r.cat, date: r.next, note: r.name, method: r.method || 'Transferencia', recId: r.id })) f++;
      r.next = addCycle(r.next, r.cycle, r.anchor);
    }
  }
  save();
  if (n) toast(`🔁 ${n} cobro${n > 1 ? 's' : ''} de suscripciones registrado${n > 1 ? 's' : ''} automáticamente`);
  if (f) setTimeout(() => toast(`📅 ${f} movimiento${f > 1 ? 's' : ''} fijo${f > 1 ? 's' : ''} registrado${f > 1 ? 's' : ''} automáticamente`), n ? 3400 : 0);
}
const pendingRecs = () => S.recs.filter(r => r.active && r.variable && r.next <= today()).sort((a, b) => a.next.localeCompare(b.next));
function confirmRec(r, amount) {
  addAutoMov(`rec-${r.id}-${r.next}`, { type: r.type, amount, cat: r.cat, date: r.next, note: r.name, method: r.method || 'Transferencia', recId: r.id });
  r.last = amount;
  r.next = addCycle(r.next, r.cycle, r.anchor);
}

/* ---------- UI state ---------- */
const UI = { view: 'resumen', month: mkOf(today()), filter: { q: '', type: '', cat: '' } };

function applyTheme() {
  const t = S.settings.theme;
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}

/* ---------- Toast & tooltip ---------- */
let toastT;
function toast(msg, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>`;
  el.classList.toggle('has-action', !!action);
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { el.classList.remove('show'); clearTimeout(toastT); action.fn(); };
    el.appendChild(b);
  }
  el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), action ? 7000 : 3200);
}
/* Ejecuta un cambio y ofrece "Deshacer" durante unos segundos */
function undoable(msg, fn) {
  const before = JSON.stringify(S);
  fn(); save(); render();
  toast(msg, { label: 'Deshacer', fn: () => { S = normalize(JSON.parse(before)); save(); fmtCache = null; applyTheme(); render(); toast('↩ Deshecho'); } });
}
const tip = $('#tip');
document.addEventListener('pointermove', e => {
  const t = e.target.closest('[data-tip]');
  if (!t) { tip.classList.remove('show'); return; }
  tip.innerHTML = t.dataset.tip;
  tip.classList.add('show');
  const r = tip.getBoundingClientRect();
  let x = e.clientX + 14, y = e.clientY - r.height - 10;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
  if (y < 8) y = e.clientY + 16;
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
});
document.addEventListener('scroll', () => tip.classList.remove('show'), true);

/* ---------- Gráfico de barras (SVG) ---------- */
function niceMax(v) {
  if (v <= 0) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}
function barPath(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  if (h <= 0) return '';
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
/* data: [{label, value, tip, dim}] */
function barChart(el, data, { height = 190, labelEvery = 1, avg = null, maxBar = 34 } = {}) {
  const W = Math.max(280, el.clientWidth || 600), H = height;
  const pl = 44, pr = 8, pt = 12, pb = 24;
  const iw = W - pl - pr, ih = H - pt - pb;
  const max = niceMax(Math.max(...data.map(d => d.value), avg || 0));
  const y = v => pt + ih - (v / max) * ih;
  const slot = iw / data.length;
  const gap = slot > 8 ? 2 : 1;
  const bw = Math.max(2, Math.min(maxBar, slot - gap * 2));
  let s = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img">`;
  for (const t of [0, 0.5, 1]) {
    const v = max * t, yy = y(v);
    s += `<line class="${t === 0 ? 'baseline' : 'gridline'}" x1="${pl}" x2="${W - pr}" y1="${yy}" y2="${yy}"/>`;
    s += `<text class="tick" x="${pl - 8}" y="${yy + 4}" text-anchor="end">${short(v)}</text>`;
  }
  data.forEach((d, i) => {
    const cx = pl + slot * i + slot / 2;
    const h = (d.value / max) * ih;
    s += `<g><rect class="hit" x="${pl + slot * i}" y="${pt}" width="${slot}" height="${ih}" data-tip="${esc(d.tip)}"/>`;
    if (d.value > 0) s += `<path class="bar${d.dim ? ' dim' : ''}" d="${barPath(cx - bw / 2, y(d.value), bw, Math.max(h, 1.5), 4)}" pointer-events="none"/>`;
    s += `</g>`;
    if (i % labelEvery === 0 || i === data.length - 1) s += `<text class="tick" x="${cx}" y="${H - 6}" text-anchor="middle">${esc(d.label)}</text>`;
  });
  if (avg) {
    const yy = y(avg);
    s += `<line class="avgline" x1="${pl}" x2="${W - pr}" y1="${yy}" y2="${yy}"/><text class="avglabel" x="${W - pr}" y="${yy - 5}" text-anchor="end">media ${short(avg)}</text>`;
  }
  el.innerHTML = s + '</svg>';
}

/* ==========================================================
   VISTAS
   ========================================================== */
const views = { resumen: renderResumen, movimientos: renderMovs, fijos: renderRecs, suscripciones: renderSubs, presupuestos: renderBudgets, metas: renderGoals, deudas: renderDebts, ajustes: renderSettings };
const NO_MONTH = ['fijos', 'suscripciones', 'metas', 'deudas', 'ajustes'];

function render() {
  $('#monthLabel').textContent = monthName(UI.month);
  $('#monthNav').style.visibility = NO_MONTH.includes(UI.view) ? 'hidden' : 'visible';
  $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === UI.view));
  views[UI.view]();
}

/* ---------- Resumen ---------- */
function monthStats(mk) {
  const t = today(), [y, m] = mk.split('-').map(Number), days = dim(y, m);
  const mv = monthMovs(mk), g = gastos(mv), inc = ingresos(mv);
  const spent = sum(g), income = sum(inc);
  const isCur = mk === mkOf(t), isPast = mk < mkOf(t);
  const elapsed = isCur ? parse(t).getDate() : isPast ? days : 0;
  const avg = elapsed ? spent / elapsed : 0;
  // proyección: lo gastado + ritmo diario "normal" de los últimos 30 días (sin gastos
  // excepcionales como el alquiler ni suscripciones) + suscripciones que faltan por cobrar este mes
  let projection = null;
  if (isCur) {
    const subsPending = S.subs.filter(s => s.active && s.next > t && s.next.startsWith(mk))
      .reduce((a, s) => a + s.amount, 0)
      + S.recs.filter(r => r.active && r.type === 'gasto' && (r.next.startsWith(mk) && (r.next > t || r.variable)))
        .reduce((a, r) => a + (r.variable ? (r.last || r.amount) : r.amount), 0);
    const from = (() => { const d = parse(t); d.setDate(d.getDate() - 30); return iso(d); })();
    const recent = S.movs.filter(x => x.type === 'gasto' && !x.subId && !x.recId && x.date > from && x.date <= t);
    const firstDate = S.movs.reduce((a, x) => x.date < a ? x.date : a, t);
    const histDays = Math.min(30, daysBetween(firstDate, t) + 1);
    let rate;
    if (recent.length >= 5 && histDays >= 7) {
      const sorted = recent.map(x => x.amount).sort((a, b) => a - b);
      const limit = sorted[Math.floor(sorted.length / 2)] * 5;
      rate = sum(recent.filter(x => x.amount <= limit)) / histDays;
    } else {
      rate = sum(g.filter(x => !x.subId && !x.recId)) / elapsed;
    }
    projection = spent + rate * (days - elapsed) + subsPending;
  }
  return { mv, g, inc, spent, income, days, isCur, isPast, elapsed, avg, projection };
}

function renderResumen() {
  const mk = UI.month, st = monthStats(mk), t = today();
  const prev = monthStats(shiftMonth(mk, -1));
  // comparación con el mes anterior hasta el mismo día
  let cmp = '';
  if (st.isCur) {
    const dayN = parse(t).getDate();
    const prevTo = sum(prev.g.filter(x => parse(x.date).getDate() <= dayN));
    if (prevTo > 0) {
      const d = (st.spent - prevTo) / prevTo * 100;
      cmp = `${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(0)}% vs. mismo día del mes pasado`;
    }
  } else if (prev.spent > 0) {
    const d = (st.spent - prev.spent) / prev.spent * 100;
    cmp = `${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(0)}% vs. mes anterior`;
  }
  const todaySpent = sum(gastos(S.movs.filter(m => m.date === t)));
  const subsMonthly = S.subs.filter(s => s.active).reduce((a, s) => a + monthlyEq(s), 0);
  const balance = st.income - st.spent;
  const budget = S.budgets.total;

  // Alertas
  const alerts = [];
  for (const s of S.subs.filter(s => s.active)) {
    const n = daysBetween(t, s.next);
    if (n >= 0 && n <= 3) alerts.push({ cls: 'warn', ico: '🔔', html: `<b>${esc(s.name)}</b> te cobrará ${money(s.amount)} ${relDays(n)}` });
    if (s.trialEnd) {
      const k = daysBetween(t, s.trialEnd);
      if (k >= 0 && k <= 7) alerts.push({ cls: 'crit', ico: '⏳', html: `La prueba de <b>${esc(s.name)}</b> termina ${relDays(k)}. ¿Quieres cancelarla?` });
    }
  }
  for (const r of S.recs.filter(r => r.active && !r.variable)) {
    const n = daysBetween(t, r.next);
    if (n >= 0 && n <= 3) alerts.push({ cls: r.type === 'ingreso' ? 'good' : 'warn', ico: '📅', html: `<b>${esc(r.name)}</b>: ${r.type === 'ingreso' ? 'cobrarás' : 'pagarás'} ${money(r.amount)} ${relDays(n)}` });
  }
  const owed = debtTotals();
  if (owed.meDeben > 0) alerts.push({ cls: 'good', ico: '🤝', html: `Te deben <b>${money(owed.meDeben)}</b> en total <button class="link" data-goto="deudas">Ver deudas</button>` });
  if (st.isCur && budget > 0) {
    if (st.spent > budget) alerts.push({ cls: 'crit', ico: '⚠️', html: `Has superado tu presupuesto mensual en <b>${money(st.spent - budget)}</b>` });
    else if (st.projection > budget) alerts.push({ cls: 'warn', ico: '📈', html: `A este ritmo terminarás el mes en ${moneyR(st.projection)}, por encima de tu presupuesto (${moneyR(budget)})` });
  }
  if (st.isCur) {
    for (const [cid, b] of Object.entries(S.budgets.cats)) {
      if (!b) continue;
      const sp = sum(st.g.filter(x => x.cat === cid));
      if (sp > b) alerts.push({ cls: 'crit', ico: cat(cid).icon, html: `<b>${esc(cat(cid).name)}</b>: llevas ${money(sp)} de ${money(b)} presupuestados` });
    }
  }

  // Categorías
  const byCat = {};
  st.g.forEach(x => byCat[x.cat] = (byCat[x.cat] || 0) + mine(x));
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const maxCat = Math.max(...cats.map(c => Math.max(c[1], S.budgets.cats[c[0]] || 0)), 1);

  // Próximos cobros (suscripciones + gastos fijos)
  const upcoming = [
    ...S.subs.filter(s => s.active).map(s => ({ ...s, kind: 'sub' })),
    ...S.recs.filter(r => r.active && r.type === 'gasto' && r.next > t).map(r => ({ ...r, kind: 'rec' })),
  ].sort((a, b) => a.next.localeCompare(b.next)).slice(0, 6);
  const pend = pendingRecs();
  const recent = [...S.movs].sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0)).slice(0, 6);

  const topCat = cats[0];
  const app = $('#app');
  app.innerHTML = `
    ${pend.length ? `<section class="card pending"><div class="card-head"><h2>✍️ Confirma estos importes</h2><span class="muted" style="font-size:.82rem">Movimientos fijos de importe variable</span></div>
      ${pend.map(r => `<div class="pend-row"><span class="ic">${cat(r.cat).icon}</span>
        <div style="min-width:0"><b>${esc(r.name)}</b><div class="muted" style="font-size:.8rem">${dayShort(r.next)} · ${r.type === 'ingreso' ? 'ingreso' : 'gasto'}${r.last ? ` · la última vez ${money(r.last)}` : ''}</div></div>
        <input class="field num" inputmode="decimal" id="recamt-${r.id}" value="${fmtInput(r.last || r.amount)}" aria-label="Importe de ${esc(r.name)}">
        <button class="btn small primary" data-rec-confirm="${r.id}">Anotar</button>
        <button class="btn small ghost" data-rec-skip="${r.id}" title="Este periodo no hubo cargo">Saltar</button></div>`).join('')}
    </section>` : ''}
    ${alerts.length ? `<div class="alerts">${alerts.map(a => `<div class="alert ${a.cls}"><span>${a.ico}</span><span>${a.html}</span></div>`).join('')}</div>` : ''}
    <div class="kpis">
      <div class="kpi hero"><div class="label">Gastado en ${esc(monthName(mk).split(' ')[0].toLowerCase())}</div><div class="value num">${money(st.spent)}</div><div class="sub">${cmp || (budget ? `Presupuesto: ${moneyR(budget)}` : `${st.g.length} gastos`)}</div></div>
      <div class="kpi"><div class="label">Ingresos</div><div class="value num">${money(st.income)}</div><div class="sub">Balance: <span class="${balance >= 0 ? 'pos' : 'neg'}">${balance >= 0 ? '+' : ''}${money(balance)}</span>${st.income > 0 ? ` · ahorro ${Math.max(0, balance / st.income * 100).toFixed(0)}%` : ''}</div></div>
      ${st.isCur ? `<div class="kpi"><div class="label">Hoy</div><div class="value num">${money(todaySpent)}</div><div class="sub">Media diaria: ${money(st.avg)}</div></div>` : `<div class="kpi"><div class="label">Media diaria</div><div class="value num">${money(st.avg)}</div><div class="sub">${st.days} días</div></div>`}
      ${st.isCur ? `<div class="kpi"><div class="label">Proyección fin de mes</div><div class="value num">${moneyR(st.projection)}</div><div class="sub">${budget ? (st.projection <= budget ? `✔ ${moneyR(budget - st.projection)} bajo presupuesto` : `✖ ${moneyR(st.projection - budget)} sobre presupuesto`) : 'Según tu ritmo habitual + cobros fijos'}</div></div>` : ''}
      <div class="kpi"><div class="label">Suscripciones</div><div class="value num">${money(subsMonthly)}<span class="muted" style="font-size:.9rem;font-weight:500">/mes</span></div><div class="sub">${moneyR(subsMonthly * 12)} al año · ${S.subs.filter(s => s.active).length} activas</div></div>
    </div>

    <div class="grid g3">
      <section class="card">
        <div class="card-head"><h2>Gasto diario</h2><span class="muted" style="font-size:.82rem">${topCat ? `Mayor categoría: ${cat(topCat[0]).icon} ${esc(cat(topCat[0]).name)}` : ''}</span></div>
        <div class="chart" id="dailyChart"></div>
        <details><summary>Ver como tabla</summary><div id="dailyTable"></div></details>
      </section>
      <section class="card">
        <div class="card-head"><h2>Próximos pagos</h2><button class="link" data-goto="fijos">Ver fijos</button></div>
        ${upcoming.length ? `<div class="list">${upcoming.map(s => {
          const n = daysBetween(t, s.next);
          return `<div class="item" data-edit-${s.kind}="${s.id}"><div class="ic">${cat(s.cat).icon}</div><div><div class="t">${esc(s.name)}</div><div class="s"><span class="when ${n <= 3 ? 'soon' : ''}">${relDays(n)}</span> · ${dayShort(s.next)}</div></div><div class="a">${s.kind === 'rec' && s.variable ? '~' : ''}${money(s.kind === 'rec' && s.variable ? (s.last || s.amount) : s.amount)}</div></div>`;
        }).join('')}</div>` : `<div class="empty"><div class="big">📅</div>Sin pagos fijos ni suscripciones todavía.<br><button class="btn small" style="margin-top:10px" data-new-rec>Añadir gasto fijo</button> <button class="btn small" style="margin-top:10px" data-new-sub>Añadir suscripción</button></div>`}
      </section>
    </div>

    <div class="grid g2">
      <section class="card">
        <div class="card-head"><h2>Por categoría</h2><span class="muted" style="font-size:.8rem">▏= presupuesto</span></div>
        ${cats.length ? `<div class="catbars">${cats.map(([cid, v]) => {
          const b = S.budgets.cats[cid];
          const pct = st.spent ? v / st.spent * 100 : 0;
          const over = b && v > b;
          return `<div class="catbar" data-tip="${esc(`${cat(cid).name}: ${money(v)} · ${pct.toFixed(1)}%${b ? ` · presupuesto ${money(b)}` : ''}`)}">
            <span class="ico">${cat(cid).icon}</span><span class="name">${esc(cat(cid).name)}</span>
            <div class="track"><div class="fill ${over ? 'crit' : ''}" style="width:${v / maxCat * 100}%"></div>${b ? `<div class="marker" style="left:calc(${b / maxCat * 100}% - 1px)"></div>` : ''}</div>
            <span class="amt">${money(v)} <span class="muted">${pct.toFixed(0)}%</span>${over ? ' <span class="neg">⚠</span>' : ''}</span></div>`;
        }).join('')}</div>` : emptyBox('📭', 'No hay gastos este mes')}
      </section>
      <section class="card">
        <div class="card-head"><h2>Últimos 6 meses</h2><span class="muted" style="font-size:.82rem">Gastos totales</span></div>
        <div class="chart" id="trendChart"></div>
      </section>
    </div>

    <section class="card">
      <div class="card-head"><h2>Últimos movimientos</h2><button class="link" data-goto="movimientos">Ver todos</button></div>
      ${recent.length ? `<div class="list">${recent.map(movItem).join('')}</div>` : emptyBox('✍️', 'Empieza añadiendo tu primer gasto con el botón “+ Añadir gasto” (o pulsa la tecla N).<br><br><button class="btn small" data-demo>Cargar datos de ejemplo</button>')}
    </section>`;

  // Gráfico diario
  const [y, m] = mk.split('-').map(Number);
  const daily = Array.from({ length: st.days }, (_, i) => {
    const ds = `${mk}-${pad(i + 1)}`;
    const v = sum(st.g.filter(x => x.date === ds));
    return { label: String(i + 1), value: v, tip: `${dayShort(ds)}: <b>${money(v)}</b>`, dim: st.isCur && ds > t };
  });
  barChart($('#dailyChart'), daily, { labelEvery: innerWidth < 600 ? 5 : 3, avg: st.avg || null });
  $('#dailyTable').innerHTML = `<table class="data"><tr><th>Día</th><th class="r">Gasto</th></tr>${daily.filter(d => d.value).map(d => `<tr><td>${d.label}/${m}</td><td class="r">${money(d.value)}</td></tr>`).join('')}</table>`;

  const trend = Array.from({ length: 6 }, (_, i) => {
    const k = shiftMonth(mk, i - 5), mv = monthMovs(k), sp = sum(gastos(mv)), inc = sum(ingresos(mv));
    return { label: monthShort(k), value: sp, tip: `${monthName(k)}<br>Gastos: <b>${money(sp)}</b><br>Ingresos: ${money(inc)}`, dim: k !== mk };
  });
  barChart($('#trendChart'), trend, { height: 200, maxBar: 46 });
}

function emptyBox(ico, html) { return `<div class="empty"><div class="big">${ico}</div>${html}</div>`; }

function movItem(x) {
  const c = cat(x.cat);
  const shared = x.share != null && x.people?.length;
  const sub = [x.note ? esc(c.name) : '', esc(x.method || ''), dayShort(x.date), shared ? `pagaste ${money(x.amount)} · con ${esc(x.people.join(', '))}` : ''].filter(Boolean).join(' · ');
  return `<div class="item" data-edit-mov="${x.id}"><div class="ic">${c.icon}</div>
    <div style="min-width:0"><div class="t">${esc(x.note || c.name)}${x.subId ? '<span class="badge blue">suscripción</span>' : ''}${x.recId ? '<span class="badge blue">fijo</span>' : ''}${shared ? '<span class="badge warn">compartido</span>' : ''}</div><div class="s">${sub}</div></div>
    <div class="a ${x.type === 'ingreso' ? 'pos' : ''}">${x.type === 'ingreso' ? '+' : '−'}${money(mine(x))}</div></div>`;
}

/* ---------- Fijos (gastos e ingresos recurrentes) ---------- */
function renderRecs() {
  const t = today();
  const recs = [...S.recs].sort((a, b) => (b.active - a.active) || a.next.localeCompare(b.next));
  const act = recs.filter(r => r.active);
  const est = r => r.variable ? (r.last || r.amount) : r.amount;
  const mEq = r => monthlyEq({ ...r, amount: est(r) });
  const gasF = act.filter(r => r.type === 'gasto').reduce((a, r) => a + mEq(r), 0);
  const ingF = act.filter(r => r.type === 'ingreso').reduce((a, r) => a + mEq(r), 0);
  const subsM = S.subs.filter(s => s.active).reduce((a, s) => a + monthlyEq(s), 0);
  const margin = ingF - gasF - subsM;
  const card = r => {
    const n = daysBetween(t, r.next);
    return `<div class="subcard ${r.active ? '' : 'paused'}">
      <div class="top"><div><div class="nm">${cat(r.cat).icon} ${esc(r.name)}</div>
        <div style="margin-top:4px"><span class="badge ${r.type === 'ingreso' ? 'blue' : ''}">${r.type === 'ingreso' ? 'Ingreso' : 'Gasto'}</span>${r.variable ? '<span class="badge warn">importe variable</span>' : '<span class="badge blue">auto</span>'}${!r.active ? '<span class="badge">Pausado</span>' : ''}</div></div>
        <div class="price ${r.type === 'ingreso' ? 'pos' : ''}">${r.variable ? '~' : ''}${money(est(r))}<div class="muted" style="font-size:.75rem;font-weight:500">${CYCLES[r.cycle].toLowerCase()}</div></div></div>
      <div class="meta">
        ${r.active ? `<span>Próximo: <span class="when ${n <= 3 && r.type === 'gasto' ? 'soon' : ''}">${n < 0 ? 'pendiente de confirmar' : relDays(n)}</span> (${dayShort(r.next)})</span>` : ''}
        <span>${r.variable ? 'Te pediré el importe cada vez' : 'Se anota solo cuando llega la fecha'}</span>
      </div>
      <div class="btns"><button class="btn small" data-edit-rec="${r.id}">Editar</button><button class="btn small" data-toggle-rec="${r.id}">${r.active ? 'Pausar' : 'Reactivar'}</button></div>
    </div>`;
  };
  $('#app').innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="label">Ingresos fijos</div><div class="value num pos">${money(ingF)}</div><div class="sub">al mes</div></div>
      <div class="kpi"><div class="label">Gastos fijos</div><div class="value num">${money(gasF)}</div><div class="sub">al mes (sin suscripciones)</div></div>
      <div class="kpi"><div class="label">Suscripciones</div><div class="value num">${money(subsM)}</div><div class="sub">al mes</div></div>
      <div class="kpi hero"><div class="label">Te queda para el día a día</div><div class="value num">${money(margin)}</div><div class="sub">ingresos fijos − gastos fijos − suscripciones</div></div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <div><h2>Gastos e ingresos fijos</h2><div class="muted" style="font-size:.85rem">Alquiler, nómina, luz, seguros, cuotas… se repiten solos.</div></div>
      <button class="btn primary" data-new-rec>+ Nuevo fijo</button>
    </div>
    ${recs.length ? `<div class="subs">${recs.map(card).join('')}</div>` : `<section class="card">${emptyBox('📅', 'Añade lo que pagas o cobras cada mes (alquiler, nómina, luz, seguro del coche…). Si el importe cambia, como la luz, márcalo como variable y te preguntaré cuánto ha sido cada vez.<br><br><button class="btn small" data-new-rec>+ Añadir el primero</button>')}</section>`}`;
}

/* ---------- Deudas y gastos compartidos ---------- */
function debtTotals() {
  let meDeben = 0, debo = 0;
  for (const d of S.debts) if (!d.settled) d.dir === 'debo' ? debo += d.amount : meDeben += d.amount;
  return { meDeben, debo };
}
function renderDebts() {
  const open = S.debts.filter(d => !d.settled);
  const people = {};
  for (const d of open) {
    const p = people[d.person.toLowerCase()] ||= { name: d.person, net: 0, items: [] };
    p.net += d.dir === 'debo' ? -d.amount : d.amount;
    p.items.push(d);
  }
  const list = Object.values(people).sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  const tot = debtTotals();
  const settled = S.debts.filter(d => d.settled).sort((a, b) => (b.settledAt || '').localeCompare(a.settledAt || '')).slice(0, 20);
  $('#app').innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="label">Te deben</div><div class="value num pos">${money(tot.meDeben)}</div><div class="sub">${list.filter(p => p.net > 0).length} personas</div></div>
      <div class="kpi"><div class="label">Debes</div><div class="value num">${money(tot.debo)}</div><div class="sub">${list.filter(p => p.net < 0).length} personas</div></div>
      <div class="kpi hero"><div class="label">Balance</div><div class="value num">${tot.meDeben - tot.debo >= 0 ? '+' : ''}${money(tot.meDeben - tot.debo)}</div><div class="sub">${tot.meDeben - tot.debo >= 0 ? 'a tu favor' : 'en tu contra'}</div></div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <div><h2>Cuentas pendientes</h2><div class="muted" style="font-size:.85rem">Al añadir un gasto marca «Gasto compartido» y aquí se apunta lo que te deben.</div></div>
      <button class="btn primary" data-new-debt>+ Añadir deuda</button>
    </div>
    ${list.length ? `<div class="grid g2">${list.map(p => `
      <section class="card">
        <div class="card-head"><h3>👤 ${esc(p.name)}</h3><span class="num ${p.net >= 0 ? 'pos' : 'neg'}" style="font-weight:650">${p.net >= 0 ? `te debe ${money(p.net)}` : `le debes ${money(-p.net)}`}</span></div>
        <div class="list">${p.items.sort((a, b) => b.date.localeCompare(a.date)).map(d => `
          <div class="item" data-edit-debt="${d.id}"><div class="ic">${d.dir === 'debo' ? '↗️' : '↙️'}</div>
            <div style="min-width:0"><div class="t">${esc(d.note || (d.dir === 'debo' ? 'Me prestó / pagó por mí' : 'Pagué yo'))}</div><div class="s">${dayShort(d.date)}${d.movId ? ' · gasto compartido' : ''}</div></div>
            <div class="a ${d.dir === 'debo' ? 'neg' : 'pos'}">${d.dir === 'debo' ? '−' : '+'}${money(d.amount)}</div></div>`).join('')}</div>
        <div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="btn small primary" data-settle="${esc(p.name)}">✔ Saldar cuentas con ${esc(p.name)}</button></div>
      </section>`).join('')}</div>` : `<section class="card">${emptyBox('🤝', 'No tienes cuentas pendientes con nadie.')}</section>`}
    ${settled.length ? `<section class="card"><details><summary>Historial de saldadas (${settled.length})</summary>
      <table class="data" style="margin-top:8px"><tr><th>Fecha</th><th>Persona</th><th>Concepto</th><th class="r">Importe</th></tr>
      ${settled.map(d => `<tr><td>${dayShort(d.date)}</td><td>${esc(d.person)}</td><td>${esc(d.note || '')}</td><td class="r">${d.dir === 'debo' ? '−' : '+'}${money(d.amount)}</td></tr>`).join('')}</table></details></section>` : ''}`;
}

/* ---------- Movimientos ---------- */
function renderMovs() {
  const f = UI.filter, q = f.q.toLowerCase();
  let list = monthMovs(UI.month).filter(x =>
    (!f.type || x.type === f.type) && (!f.cat || x.cat === f.cat) &&
    (!q || (x.note || '').toLowerCase().includes(q) || cat(x.cat).name.toLowerCase().includes(q) || String(x.amount).includes(q)));
  list.sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0));
  const g = sum(gastos(list)), inc = sum(ingresos(list));
  const byDay = {};
  list.forEach(x => (byDay[x.date] ||= []).push(x));

  $('#app').innerHTML = `
    <section class="card">
      <div class="filters">
        <input type="search" id="fq" placeholder="🔎 Buscar por nota, categoría o importe" value="${esc(f.q)}">
        <select id="ftype"><option value="">Todo</option><option value="gasto" ${f.type === 'gasto' ? 'selected' : ''}>Gastos</option><option value="ingreso" ${f.type === 'ingreso' ? 'selected' : ''}>Ingresos</option></select>
        <select id="fcat"><option value="">Todas las categorías</option>${S.cats.map(c => `<option value="${c.id}" ${f.cat === c.id ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select>
        <button class="btn" id="exportMonth">⬇ CSV del mes</button>
      </div>
      <div style="display:flex;gap:18px;margin-top:12px;font-size:.9rem" class="ink2">
        <span>${list.length} movimientos</span><span>Gastos: <b class="num">${money(g)}</b></span><span>Ingresos: <b class="num pos">${money(inc)}</b></span>
      </div>
      <div class="list">
        ${Object.keys(byDay).length ? Object.entries(byDay).map(([d, xs]) => `
          <div class="day-head"><span>${dayLong(d)}</span><span class="num">${sum(gastos(xs)) ? '−' + money(sum(gastos(xs))) : ''}</span></div>
          ${xs.map(movItem).join('')}`).join('') : emptyBox('🧾', 'No hay movimientos que coincidan')}
      </div>
    </section>`;
  const fq = $('#fq');
  fq.addEventListener('input', () => { f.q = fq.value; const pos = fq.selectionStart; renderMovs(); const n = $('#fq'); n.focus(); n.setSelectionRange(pos, pos); });
  $('#ftype').onchange = e => { f.type = e.target.value; renderMovs(); };
  $('#fcat').onchange = e => { f.cat = e.target.value; renderMovs(); };
  $('#exportMonth').onclick = () => exportCSV(list, `movimientos-${UI.month}.csv`);
}

/* ---------- Suscripciones ---------- */
function renderSubs() {
  const t = today();
  const subs = [...S.subs].sort((a, b) => (b.active - a.active) || a.next.localeCompare(b.next));
  const act = subs.filter(s => s.active);
  const monthly = act.reduce((a, s) => a + monthlyEq(s), 0);
  const in30 = act.filter(s => daysBetween(t, s.next) <= 30).reduce((a, s) => a + s.amount, 0);
  const paidTotal = id => sum(S.movs.filter(m => m.subId === id));
  const priciest = [...act].sort((a, b) => monthlyEq(b) - monthlyEq(a))[0];

  $('#app').innerHTML = `
    <div class="kpis">
      <div class="kpi hero"><div class="label">Coste mensual</div><div class="value num">${money(monthly)}</div><div class="sub">${act.length} suscripciones activas</div></div>
      <div class="kpi"><div class="label">Coste anual</div><div class="value num">${moneyR(monthly * 12)}</div><div class="sub">${monthly > 0 ? `≈ ${money(monthly * 12 / 365)} al día` : '—'}</div></div>
      <div class="kpi"><div class="label">Próximos 30 días</div><div class="value num">${money(in30)}</div><div class="sub">en cobros previstos</div></div>
      <div class="kpi"><div class="label">La más cara</div><div class="value" style="font-size:1.15rem;margin-top:6px">${priciest ? esc(priciest.name) : '—'}</div><div class="sub">${priciest ? `${moneyR(yearlyEq(priciest))} al año` : ''}</div></div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center">
      <h2>Tus suscripciones</h2><button class="btn primary" data-new-sub>+ Nueva suscripción</button>
    </div>
    ${subs.length ? `<div class="subs">${subs.map(s => {
      const n = daysBetween(t, s.next);
      const tr = s.trialEnd ? daysBetween(t, s.trialEnd) : null;
      return `<div class="subcard ${s.active ? '' : 'paused'}">
        <div class="top"><div><div class="nm">${cat(s.cat).icon} ${esc(s.name)}</div>
          <div style="margin-top:4px">${!s.active ? '<span class="badge">Pausada</span>' : ''}${s.autoLog ? '<span class="badge blue" title="Se registra como gasto automáticamente">auto</span>' : ''}${tr !== null && tr >= 0 ? `<span class="badge ${tr <= 7 ? 'crit' : 'warn'}">prueba: ${relDays(tr)}</span>` : ''}</div></div>
          <div class="price">${money(s.amount)}<div class="muted" style="font-size:.75rem;font-weight:500">${CYCLES[s.cycle].toLowerCase()}</div></div></div>
        <div class="meta">
          ${s.active ? `<span>Próximo cobro: <span class="when ${n <= 3 ? 'soon' : ''}">${relDays(n)}</span> (${dayShort(s.next)})</span>` : ''}
          <span>${money(monthlyEq(s))}/mes · ${moneyR(yearlyEq(s))}/año</span>
          ${paidTotal(s.id) ? `<span>Pagado hasta ahora: ${money(paidTotal(s.id))}</span>` : ''}
          ${s.notes ? `<span class="muted">${esc(s.notes)}</span>` : ''}
        </div>
        <div class="btns">
          <button class="btn small" data-edit-sub="${s.id}">Editar</button>
          <button class="btn small" data-toggle-sub="${s.id}">${s.active ? 'Pausar' : 'Reactivar'}</button>
          ${s.url ? `<a class="btn small" href="${esc(s.url)}" target="_blank" rel="noopener" style="text-decoration:none">Gestionar ↗</a>` : ''}
        </div></div>`;
    }).join('')}</div>` : `<section class="card">${emptyBox('🔁', 'Añade tus suscripciones (streaming, música, gimnasio, nube…) para saber cuánto pagas al mes y al año, y recibir avisos antes de cada cobro.')}</section>`}
    ${act.length ? `<section class="card"><div class="card-head"><h2>Calendario de cobros (próximos 12 meses)</h2></div><div class="chart" id="subsChart"></div></section>` : ''}`;

  if (act.length) {
    const start = mkOf(t);
    const months = Array.from({ length: 12 }, (_, i) => shiftMonth(start, i));
    const totals = Object.fromEntries(months.map(k => [k, { v: 0, names: [] }]));
    for (const s of act) {
      let d = s.next, g = 0;
      while (mkOf(d) <= months[11] && g++ < 60) {
        const k = mkOf(d);
        if (totals[k]) { totals[k].v += s.amount; totals[k].names.push(s.name); }
        d = addCycle(d, s.cycle, s.anchor);
      }
    }
    barChart($('#subsChart'), months.map(k => ({
      label: monthShort(k), value: totals[k].v,
      tip: `${monthName(k)}: <b>${money(totals[k].v)}</b>${totals[k].names.length ? '<br>' + [...new Set(totals[k].names)].slice(0, 6).map(esc).join(', ') : ''}`,
    })), { height: 180, maxBar: 40 });
  }
}

/* ---------- Presupuestos ---------- */
function statusOf(sp, b) {
  const p = sp / b;
  if (p > 1) return { cls: 'crit', txt: '✖ Excedido' };
  if (p >= 0.8) return { cls: 'warn', txt: '▲ Cerca del límite' };
  return { cls: 'good', txt: '✔ Bien' };
}
function renderBudgets() {
  const st = monthStats(UI.month);
  const left = st.isCur ? st.days - st.elapsed + 1 : 0;
  const tb = S.budgets.total;
  const row = (ico, name, key, sp, b) => {
    const s = b ? statusOf(sp, b) : null;
    return `<div class="budget-row">
      <span style="text-align:center;font-size:1.1rem">${ico}</span>
      <span><b>${esc(name)}</b><div class="muted num" style="font-size:.8rem">${money(sp)}${b ? ` de ${money(b)}` : ''}</div></div>
      <div class="track">${b ? `<div class="fill ${s.cls}" style="width:${Math.min(100, sp / b * 100)}%"></div>` : ''}</div>
      <input class="num" inputmode="decimal" placeholder="Sin límite" data-budget="${key}" value="${fmtInput(b || '')}" aria-label="Presupuesto ${esc(name)}">
      <span class="status">${b ? `${s.txt}${st.isCur && b > sp ? `<div class="muted">${money((b - sp) / left)}/día disponible</div>` : ''}` : '<span class="muted">—</span>'}</span>
    </div>`;
  };
  const byCat = {};
  st.g.forEach(x => byCat[x.cat] = (byCat[x.cat] || 0) + mine(x));
  $('#app').innerHTML = `
    <section class="card">
      <div class="card-head"><h2>Presupuesto de ${esc(monthName(UI.month))}</h2><span class="muted" style="font-size:.82rem">Los límites se aplican a todos los meses</span></div>
      ${row('💶', 'Total mensual', 'total', st.spent, tb)}
    </section>
    <section class="card">
      <div class="card-head"><h2>Por categoría</h2></div>
      ${catsOf('gasto').map(c => row(c.icon, c.name, c.id, byCat[c.id] || 0, S.budgets.cats[c.id])).join('')}
    </section>
    <section class="card">
      <div class="card-head"><h2>💡 Regla 50/30/20</h2></div>
      ${st.income > 0 ? `<p class="ink2" style="margin:0">Con tus ingresos de este mes (${money(st.income)}), una referencia sana sería:
        <b>${money(st.income * .5)}</b> para necesidades, <b>${money(st.income * .3)}</b> para caprichos y <b>${money(st.income * .2)}</b> para ahorro.</p>`
      : `<p class="muted" style="margin:0">Registra tus ingresos del mes para ver una recomendación de reparto (50% necesidades, 30% caprichos, 20% ahorro).</p>`}
    </section>`;
  $$('[data-budget]').forEach(inp => inp.addEventListener('change', () => {
    const v = parseAmount(inp.value), k = inp.dataset.budget;
    const val = isNaN(v) || v <= 0 ? 0 : v;
    if (k === 'total') S.budgets.total = val; else if (val) S.budgets.cats[k] = val; else delete S.budgets.cats[k];
    save(); renderBudgets(); toast('Presupuesto guardado');
  }));
}

/* ---------- Metas de ahorro ---------- */
function renderGoals() {
  const t = today();
  const totalSaved = S.goals.reduce((a, g) => a + g.saved, 0);
  $('#app').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center">
      <div><h2>Metas de ahorro</h2><div class="muted" style="font-size:.85rem">Llevas ahorrado ${money(totalSaved)} en total</div></div>
      <button class="btn primary" data-new-goal>+ Nueva meta</button>
    </div>
    ${S.goals.length ? `<div class="grid g2">${S.goals.map(g => {
      const p = g.target ? Math.min(100, g.saved / g.target * 100) : 0;
      const rest = Math.max(0, g.target - g.saved);
      let hint = '';
      if (rest === 0) hint = '🎉 ¡Meta conseguida!';
      else if (g.deadline) {
        const days = daysBetween(t, g.deadline);
        const months = Math.max(1, days / 30.44);
        hint = days < 0 ? `La fecha límite pasó hace ${-days} días` : `Necesitas ahorrar ${money(rest / months)}/mes (${relDays(days)})`;
      }
      return `<section class="card goal">
        <div class="card-head" style="margin:0"><h3>🐷 ${esc(g.name)}</h3><button class="link" data-edit-goal="${g.id}">Editar</button></div>
        <div style="display:flex;justify-content:space-between" class="num"><b>${money(g.saved)}</b><span class="muted">de ${money(g.target)}</span></div>
        <div class="track"><div class="fill ${rest === 0 ? 'good' : ''}" style="width:${p}%"></div></div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:.85rem">
          <span class="ink2">${p.toFixed(0)}% · ${hint}</span>
          <span style="display:flex;gap:6px"><button class="btn small" data-goal-add="${g.id}" data-sign="-1">−</button><button class="btn small" data-goal-add="${g.id}" data-sign="1">+ Aportar</button></span>
        </div></section>`;
    }).join('')}</div>` : `<section class="card">${emptyBox('🐷', 'Crea una meta (viaje, fondo de emergencia, un capricho…) y ve sumando aportaciones.')}</section>`}`;
}

/* ---------- Ajustes ---------- */
function renderSettings() {
  const curr = ['EUR', 'USD', 'GBP', 'MXN', 'ARS', 'COP', 'CLP', 'PEN', 'CHF'];
  $('#app').innerHTML = `
    ${syncSection()}
    ${installSection()}
    <section class="card settings">
      <h2>Preferencias</h2>
      <div class="setting"><span>Moneda</span><select class="field" id="setCurr">${curr.map(c => `<option ${c === S.settings.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div class="setting"><span>Tema</span><select class="field" id="setTheme">
        <option value="auto" ${S.settings.theme === 'auto' ? 'selected' : ''}>Automático</option>
        <option value="light" ${S.settings.theme === 'light' ? 'selected' : ''}>Claro</option>
        <option value="dark" ${S.settings.theme === 'dark' ? 'selected' : ''}>Oscuro</option></select></div>
    </section>
    <section class="card settings">
      <h2>Categorías</h2>
      ${['gasto', 'ingreso'].map(tp => `<div><div class="ink2" style="font-size:.85rem;margin-bottom:6px">${tp === 'gasto' ? 'Gastos' : 'Ingresos'}</div>
        <div class="cat-list">${catsOf(tp).map(c => `<span class="cat-pill">${c.icon} ${esc(c.name)}<button title="Eliminar" data-del-cat="${c.id}">×</button></span>`).join('')}</div></div>`).join('')}
      <form id="catForm" class="filters">
        <input name="icon" placeholder="🙂" maxlength="4" style="width:60px;text-align:center">
        <input name="name" placeholder="Nombre de la categoría" required style="flex:1;min-width:160px">
        <select name="type"><option value="gasto">Gasto</option><option value="ingreso">Ingreso</option></select>
        <button class="btn">Añadir</button>
      </form>
    </section>
    <section class="card settings">
      <h2>Tus datos</h2>
      <p class="muted" style="margin:0;font-size:.88rem">${Sync.cfg.connected ? 'Tus datos se guardan en este dispositivo y se sincronizan con Google Drive.' : 'Todo se guarda solo en este navegador. Activa la sincronización con Google Drive o descarga una copia de seguridad de vez en cuando.'}</p>
      <div class="filters">
        <button class="btn" id="backup">💾 Descargar copia (JSON)</button>
        <button class="btn" id="restore">📂 Restaurar copia</button>
        <button class="btn" id="csvAll">⬇ Exportar todo a CSV</button>
        <input type="file" id="restoreFile" accept=".json,application/json" hidden>
      </div>
      <div class="filters">
        <button class="btn" data-demo>🧪 Cargar datos de ejemplo</button>
        <button class="btn danger" id="wipe">🗑 Borrar todos los datos</button>
      </div>
      <p class="muted" style="margin:0;font-size:.8rem">${S.movs.length} movimientos · ${S.recs.length} fijos · ${S.subs.length} suscripciones · ${S.goals.length} metas · ${S.debts.length} deudas</p>
    </section>
    <section class="card"><h2>⌨️ Atajos</h2><p class="ink2" style="margin:8px 0 0;font-size:.9rem"><b>N</b> nuevo gasto · <b>I</b> nuevo ingreso · <b>←/→</b> cambiar de mes</p></section>`;

  $('[data-install]')?.addEventListener('click', installApp);
  bindSyncSection();
  $('#setCurr').onchange =e => { S.settings.currency = e.target.value; fmtCache = null; save(); toast('Moneda actualizada'); };
  $('#setTheme').onchange = e => { S.settings.theme = e.target.value; save(); applyTheme(); };
  $('#catForm').onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const name = fd.get('name').trim(); if (!name) return;
    S.cats.push({ id: uid(), name, icon: fd.get('icon').trim() || '🏷️', type: fd.get('type') });
    save(); renderSettings(); toast('Categoría añadida');
  };
  $$('[data-del-cat]').forEach(b => b.onclick = () => {
    const id = b.dataset.delCat, c = cat(id);
    const fallback = c.type === 'gasto' ? 'otros' : 'otrosing';
    if (id === fallback) return toast('Esta categoría no se puede eliminar');
    const used = [...S.movs, ...S.subs, ...S.recs].filter(x => x.cat === id).length;
    undoable(used ? `Categoría “${c.name}” eliminada (${used} registros pasan a “${cat(fallback).name}”)` : `Categoría “${c.name}” eliminada`, () => {
      [...S.movs, ...S.subs, ...S.recs].forEach(x => { if (x.cat === id) x.cat = fallback; });
      delete S.budgets.cats[id];
      S.cats = S.cats.filter(x => x.id !== id);
    });
  });
  $('#backup').onclick = () => download(`contabilizar-copia-${today()}.json`, JSON.stringify(S, null, 2), 'application/json');
  $('#restore').onclick = () => $('#restoreFile').click();
  $('#restoreFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!Array.isArray(d.movs)) throw new Error('Formato no válido');
      if (!confirm('Esto reemplazará tus datos actuales por los de la copia' + (Sync.cfg.connected ? ' (también en Google Drive)' : '') + '. ¿Continuar?')) return;
      const restored = normalize(d);
      undoable('Copia restaurada ✔', () => { S = restored; fmtCache = null; applyTheme(); });
    } catch (err) { alert('No se pudo leer el archivo: ' + err.message); }
  };
  $('#csvAll').onclick = () => exportCSV([...S.movs].sort((a, b) => a.date.localeCompare(b.date)), `movimientos-todos-${today()}.csv`);
  $('#wipe').onclick = () => {
    if (!confirm('¿Borrar TODOS los datos' + (Sync.cfg.connected ? ' de este dispositivo y de Google Drive' : '') + '? Tendrás unos segundos para deshacerlo; después no se podrá recuperar (descarga antes una copia si la quieres).')) return;
    undoable('Datos borrados', () => { const keep = { deleted: S.deleted, stamps: S.stamps }; S = { ...defaultState(), ...keep }; fmtCache = null; applyTheme(); });
  };
}

/* ---------- Exportar ---------- */
function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function exportCSV(list, name) {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const n = v => v.toFixed(2).replace('.', ',');
  const rows = [['Fecha', 'Tipo', 'Categoría', 'Nota', 'Método', 'Importe (tu parte)', 'Pagado total', 'Compartido con'].join(';')];
  list.forEach(x => rows.push([x.date, x.type, q(cat(x.cat).name), q(x.note), q(x.method), n(x.type === 'gasto' ? -mine(x) : mine(x)), n(x.type === 'gasto' ? -x.amount : x.amount), q((x.people || []).join(', '))].join(';')));
  download(name, '﻿' + rows.join('\r\n'), 'text/csv;charset=utf-8');
}

/* ==========================================================
   DIÁLOGOS
   ========================================================== */
const movDlg = $('#movDialog'), movForm = $('#movForm');
let editingMov = null, movType = 'gasto';

function fillCatSelect(sel, type, value) {
  sel.innerHTML = catsOf(type).map(c => `<option value="${c.id}">${c.icon} ${esc(c.name)}</option>`).join('');
  if (value) sel.value = value;
}
function setMovType(type, keepCat) {
  movType = type;
  $$('#movType button').forEach(b => b.classList.toggle('active', b.dataset.type === type));
  $('#sharedWrap').hidden = type !== 'gasto';
  if (type !== 'gasto') { movForm.shared.checked = false; $('#sharedBox').hidden = true; }
  const sel = movForm.cat;
  fillCatSelect(sel, type, keepCat);
  // chips con las categorías más usadas
  const freq = {};
  S.movs.filter(m => m.type === type).forEach(m => freq[m.cat] = (freq[m.cat] || 0) + 1);
  const top = catsOf(type).sort((a, b) => (freq[b.id] || 0) - (freq[a.id] || 0)).slice(0, 6);
  $('#catChips').innerHTML = top.map(c => `<button type="button" data-chip="${c.id}" class="${sel.value === c.id ? 'active' : ''}">${c.icon} ${esc(c.name)}</button>`).join('');
  // sugerencias de notas
  const notes = [...new Set(S.movs.filter(m => m.type === type && m.note).sort((a, b) => b.date.localeCompare(a.date)).map(m => m.note))].slice(0, 30);
  $('#noteSuggestions').innerHTML = notes.map(n => `<option value="${esc(n)}">`).join('');
}
$('#movType').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setMovType(b.dataset.type); });
$('#catChips').addEventListener('click', e => {
  const b = e.target.closest('[data-chip]'); if (!b) return;
  movForm.cat.value = b.dataset.chip;
  $$('#catChips button').forEach(x => x.classList.toggle('active', x === b));
});
movForm.cat.addEventListener('change', () => $$('#catChips button').forEach(x => x.classList.toggle('active', x.dataset.chip === movForm.cat.value)));
// Al elegir una nota ya usada, propone su categoría
movForm.note.addEventListener('change', () => {
  if (editingMov) return;
  const prev = [...S.movs].reverse().find(m => m.type === movType && m.note && m.note.toLowerCase() === movForm.note.value.trim().toLowerCase());
  if (prev) { movForm.cat.value = prev.cat; movForm.cat.dispatchEvent(new Event('change')); }
});

function openMov(id, type = 'gasto') {
  editingMov = id ? S.movs.find(m => m.id === id) : null;
  const m = editingMov;
  $('#movTitle').textContent = m ? 'Editar movimiento' : 'Nuevo movimiento';
  setMovType(m ? m.type : type, m?.cat);
  movForm.amount.value = m ? fmtInput(m.amount) : '';
  const t = today();
  movForm.date.value = m ? m.date : (UI.month === mkOf(t) ? t : `${UI.month}-01`);
  movForm.method.value = m?.method || localStorage.getItem(KEY + '.lastMethod') || 'Tarjeta';
  movForm.note.value = m?.note || '';
  // gasto compartido
  const isShared = !!(m && m.share != null && m.people?.length);
  movForm.shared.checked = isShared;
  $('#sharedBox').hidden = !isShared;
  movForm.people.value = isShared ? m.people.join(', ') : '';
  movForm.share.value = isShared ? fmtInput(m.share) : '';
  shareTouched = isShared;
  updateShareHint();
  $('#peopleList').innerHTML = knownPeople().map(p => `<option value="${esc(p)}">`).join('');
  $('#movDelete').hidden = !m;
  movDlg.showModal();
  movForm.amount.focus();
}
/* ---- Gasto compartido ---- */
let shareTouched = false;
const knownPeople = () => [...new Set(S.debts.map(d => d.person.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
const parsePeople = s => [...new Set(String(s || '').split(/[,;]+/).map(x => x.trim()).filter(Boolean))];
function updateShareHint() {
  if (!movForm.shared.checked) return;
  const amount = parseAmount(movForm.amount.value), people = parsePeople(movForm.people.value);
  if (!shareTouched && amount > 0 && people.length) movForm.share.value = fmtInput(Math.round(amount / (people.length + 1) * 100) / 100);
  const share = parseAmount(movForm.share.value);
  const each = people.length && amount > 0 && share >= 0 ? (amount - share) / people.length : 0;
  $('#shareHint').textContent = people.length && amount > 0
    ? (share > amount ? 'Tu parte no puede ser mayor que el total' : `${people.length === 1 ? people[0] + ' te debe' : 'Cada uno te debe'} ${money(each)}`)
    : 'Escribe con quién lo compartes (separado por comas)';
}
movForm.shared.addEventListener('change', () => { $('#sharedBox').hidden = !movForm.shared.checked; if (movForm.shared.checked) { movForm.people.focus(); updateShareHint(); } });
movForm.amount.addEventListener('input', updateShareHint);
movForm.people.addEventListener('input', updateShareHint);
movForm.share.addEventListener('input', () => { shareTouched = movForm.share.value.trim() !== ''; updateShareHint(); });

movForm.addEventListener('submit', e => {
  e.preventDefault();
  const amount = parseAmount(movForm.amount.value);
  if (!(amount > 0)) { movForm.amount.setCustomValidity('Introduce un importe mayor que 0'); movForm.amount.reportValidity(); return; }
  const data = { type: movType, amount, date: movForm.date.value, cat: movForm.cat.value, note: movForm.note.value.trim(), method: movForm.method.value };
  let people = [], share = null;
  if (movType === 'gasto' && movForm.shared.checked) {
    people = parsePeople(movForm.people.value);
    share = parseAmount(movForm.share.value);
    if (!people.length) { movForm.people.setCustomValidity('Indica con quién lo compartes'); movForm.people.reportValidity(); return; }
    if (!(share >= 0 && share <= amount)) { movForm.share.setCustomValidity('Tu parte debe estar entre 0 y el total'); movForm.share.reportValidity(); return; }
  }
  const wasEditing = !!editingMov;
  const mov = editingMov || { id: uid(), ts: Date.now() };
  Object.assign(mov, data);
  if (people.length) { mov.people = people; mov.share = share; } else { delete mov.people; delete mov.share; }
  if (!wasEditing) S.movs.push(mov);
  // regenera las deudas pendientes de este gasto (las ya saldadas se respetan)
  S.debts = S.debts.filter(d => !(d.movId === mov.id && !d.settled));
  if (people.length && amount > share) {
    const each = Math.round((amount - share) / people.length * 100) / 100;
    for (const p of people) S.debts.push({ id: uid(), person: p, amount: each, dir: 'meDeben', note: data.note || cat(data.cat).name, date: data.date, movId: mov.id, settled: false });
  }
  localStorage.setItem(KEY + '.lastMethod', data.method);
  save(); movDlg.close(); render();
  toast(wasEditing ? 'Movimiento actualizado' : `${data.type === 'gasto' ? 'Gasto' : 'Ingreso'} de ${money(mine(mov))} guardado ✔${people.length ? ' · deudas anotadas' : ''}`);
});
movForm.amount.addEventListener('input', () => movForm.amount.setCustomValidity(''));
movForm.people.addEventListener('input', () => movForm.people.setCustomValidity(''));
movForm.share.addEventListener('input', () => movForm.share.setCustomValidity(''));
$('#movDelete').onclick = () => {
  const removed = editingMov;
  movDlg.close();
  undoable('Movimiento eliminado', () => {
    S.movs = S.movs.filter(m => m !== removed);
    S.debts = S.debts.filter(d => !(d.movId === removed.id && !d.settled));
  });
};

/* Suscripción */
const subDlg = $('#subDialog'), subForm = $('#subForm');
let editingSub = null;
function openSub(id) {
  editingSub = id ? S.subs.find(s => s.id === id) : null;
  const s = editingSub;
  $('#subTitle').textContent = s ? 'Editar suscripción' : 'Nueva suscripción';
  fillCatSelect(subForm.cat, 'gasto', s?.cat || 'subs');
  subForm.name.value = s?.name || '';
  subForm.amount.value = s ? fmtInput(s.amount) : '';
  subForm.cycle.value = s?.cycle || 'mensual';
  subForm.next.value = s?.next || today();
  subForm.method.value = s?.method || 'Tarjeta';
  subForm.trialEnd.value = s?.trialEnd || '';
  subForm.url.value = s?.url || '';
  subForm.notes.value = s?.notes || '';
  subForm.autoLog.checked = s ? !!s.autoLog : true;
  subForm.active.checked = s ? !!s.active : true;
  $('#subDelete').hidden = !s;
  subDlg.showModal();
  subForm.name.focus();
}
subForm.addEventListener('submit', e => {
  e.preventDefault();
  const amount = parseAmount(subForm.amount.value);
  if (!(amount > 0)) { subForm.amount.setCustomValidity('Introduce un importe mayor que 0'); subForm.amount.reportValidity(); return; }
  const data = {
    name: subForm.name.value.trim(), amount, cycle: subForm.cycle.value, next: subForm.next.value,
    anchor: parse(subForm.next.value).getDate(), cat: subForm.cat.value, method: subForm.method.value,
    trialEnd: subForm.trialEnd.value || null, url: subForm.url.value.trim(), notes: subForm.notes.value.trim(),
    autoLog: subForm.autoLog.checked, active: subForm.active.checked,
  };
  if (editingSub) Object.assign(editingSub, data); else S.subs.push({ id: uid(), ...data });
  save(); subDlg.close(); processSubs(); render(); toast('Suscripción guardada ✔');
});
subForm.amount.addEventListener('input', () => subForm.amount.setCustomValidity(''));
$('#subDelete').onclick = () => {
  const removed = editingSub;
  subDlg.close();
  undoable('Suscripción eliminada (sus gastos ya anotados se conservan)', () => { S.subs = S.subs.filter(s => s !== removed); });
};

/* Meta */
const goalDlg = $('#goalDialog'), goalForm = $('#goalForm');
let editingGoal = null;
function openGoal(id) {
  editingGoal = id ? S.goals.find(g => g.id === id) : null;
  const g = editingGoal;
  $('#goalTitle').textContent = g ? 'Editar meta' : 'Nueva meta de ahorro';
  goalForm.name.value = g?.name || '';
  goalForm.target.value = g ? fmtInput(g.target) : '';
  goalForm.saved.value = g ? fmtInput(g.saved) : '';
  goalForm.deadline.value = g?.deadline || '';
  $('#goalDelete').hidden = !g;
  goalDlg.showModal();
}
goalForm.addEventListener('submit', e => {
  e.preventDefault();
  const target = parseAmount(goalForm.target.value);
  if (!(target > 0)) { goalForm.target.setCustomValidity('Introduce un objetivo mayor que 0'); goalForm.target.reportValidity(); return; }
  const data = { name: goalForm.name.value.trim(), target, saved: Math.max(0, parseAmount(goalForm.saved.value) || 0), deadline: goalForm.deadline.value || null };
  if (editingGoal) Object.assign(editingGoal, data); else S.goals.push({ id: uid(), ...data });
  save(); goalDlg.close(); render();
});
goalForm.target.addEventListener('input', () => goalForm.target.setCustomValidity(''));
$('#goalDelete').onclick = () => {
  const removed = editingGoal;
  goalDlg.close();
  undoable('Meta eliminada', () => { S.goals = S.goals.filter(g => g !== removed); });
};

/* Fijo (gasto o ingreso recurrente) */
const recDlg = $('#recDialog'), recForm = $('#recForm');
let editingRec = null, recType = 'gasto';
function setRecType(type, keepCat) {
  recType = type;
  $$('#recType button').forEach(b => b.classList.toggle('active', b.dataset.type === type));
  fillCatSelect(recForm.cat, type, keepCat || (type === 'gasto' ? 'casa' : 'nomina'));
}
$('#recType').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setRecType(b.dataset.type); });
function openRec(id, preset) {
  editingRec = id ? S.recs.find(r => r.id === id) : null;
  const r = editingRec || preset || null;
  $('#recTitle').textContent = editingRec ? 'Editar fijo' : 'Nuevo gasto o ingreso fijo';
  setRecType(r?.type || 'gasto', r?.cat);
  recForm.name.value = r?.name || '';
  recForm.amount.value = r ? fmtInput(r.variable ? (r.last || r.amount) : r.amount) : '';
  recForm.cycle.value = r?.cycle || 'mensual';
  recForm.next.value = r?.next || today();
  recForm.method.value = r?.method || 'Transferencia';
  recForm.variable.checked = !!r?.variable;
  recForm.active.checked = r ? r.active !== false : true;
  $('#recDelete').hidden = !editingRec;
  recDlg.showModal();
  recForm.name.focus();
}
recForm.addEventListener('submit', e => {
  e.preventDefault();
  const amount = parseAmount(recForm.amount.value);
  if (!(amount > 0)) { recForm.amount.setCustomValidity('Introduce un importe mayor que 0 (aproximado si es variable)'); recForm.amount.reportValidity(); return; }
  const data = {
    type: recType, name: recForm.name.value.trim(), amount, cycle: recForm.cycle.value, next: recForm.next.value,
    anchor: parse(recForm.next.value).getDate(), cat: recForm.cat.value, method: recForm.method.value,
    variable: recForm.variable.checked, active: recForm.active.checked,
  };
  if (editingRec) Object.assign(editingRec, data); else S.recs.push({ id: uid(), ...data });
  save(); recDlg.close(); processSubs(); render(); toast('Fijo guardado ✔');
});
recForm.amount.addEventListener('input', () => recForm.amount.setCustomValidity(''));
$('#recDelete').onclick = () => {
  const removed = editingRec;
  recDlg.close();
  undoable('Fijo eliminado (sus movimientos ya anotados se conservan)', () => { S.recs = S.recs.filter(r => r !== removed); });
};

/* Deuda manual */
const debtDlg = $('#debtDialog'), debtForm = $('#debtForm');
let editingDebt = null, debtDir = 'meDeben';
function setDebtDir(dir) {
  debtDir = dir;
  $$('#debtDir button').forEach(b => b.classList.toggle('active', b.dataset.dir === dir));
  $('#debtAsExpense').hidden = dir !== 'debo' || !!editingDebt;
}
$('#debtDir').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setDebtDir(b.dataset.dir); });
function openDebt(id) {
  editingDebt = id ? S.debts.find(d => d.id === id) : null;
  const d = editingDebt;
  $('#debtTitle').textContent = d ? 'Editar deuda' : 'Nueva deuda';
  setDebtDir(d?.dir || 'meDeben');
  debtForm.person.value = d?.person || '';
  debtForm.amount.value = d ? fmtInput(d.amount) : '';
  debtForm.note.value = d?.note || '';
  debtForm.date.value = d?.date || today();
  debtForm.asExpense.checked = false;
  $('#debtCatWrap').hidden = true;
  fillCatSelect(debtForm.cat, 'gasto', 'otros');
  $('#debtPeople').innerHTML = knownPeople().map(p => `<option value="${esc(p)}">`).join('');
  $('#debtDelete').hidden = !d;
  $('#debtSettle').hidden = !d || d.settled;
  debtDlg.showModal();
  debtForm.person.focus();
}
debtForm.addEventListener('submit', e => {
  e.preventDefault();
  const amount = parseAmount(debtForm.amount.value);
  if (!(amount > 0)) { debtForm.amount.setCustomValidity('Introduce un importe mayor que 0'); debtForm.amount.reportValidity(); return; }
  const data = { person: debtForm.person.value.trim(), amount, dir: debtDir, note: debtForm.note.value.trim(), date: debtForm.date.value };
  if (editingDebt) Object.assign(editingDebt, data);
  else {
    S.debts.push({ id: uid(), settled: false, ...data });
    if (debtDir === 'debo' && debtForm.asExpense.checked)
      S.movs.push({ id: uid(), ts: Date.now(), type: 'gasto', amount, cat: debtForm.cat.value, date: data.date, note: data.note || `Pagó ${data.person}`, method: 'Otro' });
  }
  save(); debtDlg.close(); render(); toast('Deuda guardada ✔');
});
debtForm.amount.addEventListener('input', () => debtForm.amount.setCustomValidity(''));
debtForm.asExpense.addEventListener('change', () => { $('#debtCatWrap').hidden = !debtForm.asExpense.checked; });
$('#debtDelete').onclick = () => {
  const removed = editingDebt;
  debtDlg.close();
  undoable('Deuda eliminada', () => { S.debts = S.debts.filter(d => d !== removed); });
};
$('#debtSettle').onclick = () => {
  const d = editingDebt;
  debtDlg.close();
  undoable('Deuda saldada', () => { d.settled = true; d.settledAt = today(); });
};

$$('dialog [data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

/* ==========================================================
   EVENTOS GLOBALES
   ========================================================== */
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-view]'); if (!b) return;
  UI.view = b.dataset.view; render(); scrollTo({ top: 0 });
});
$('#prevMonth').onclick = () => { UI.month = shiftMonth(UI.month, -1); render(); };
$('#nextMonth').onclick = () => { UI.month = shiftMonth(UI.month, 1); render(); };
$('#monthLabel').onclick = () => { UI.month = mkOf(today()); render(); };
$('#addBtn').onclick = () => openMov();
$('#fab').onclick = () => openMov();

$('#app').addEventListener('click', e => {
  const el = e.target.closest('[data-edit-mov],[data-edit-sub],[data-toggle-sub],[data-new-sub],[data-goto],[data-demo],[data-new-goal],[data-edit-goal],[data-goal-add],[data-new-rec],[data-edit-rec],[data-toggle-rec],[data-rec-confirm],[data-rec-skip],[data-new-debt],[data-edit-debt],[data-settle]');
  if (!el) return;
  const d = el.dataset;
  if (d.editMov) openMov(d.editMov);
  else if (d.editSub) openSub(d.editSub);
  else if ('newRec' in d) openRec();
  else if (d.editRec) openRec(d.editRec);
  else if (d.toggleRec) {
    const r = S.recs.find(x => x.id === d.toggleRec); r.active = !r.active;
    if (r.active) while (r.next < today()) r.next = addCycle(r.next, r.cycle, r.anchor);
    save(); render(); toast(r.active ? 'Fijo reactivado' : 'Fijo pausado');
  }
  else if (d.recConfirm) {
    const r = S.recs.find(x => x.id === d.recConfirm), inp = $('#recamt-' + r.id);
    const v = parseAmount(inp.value);
    if (!(v > 0)) { inp.focus(); return toast('Escribe el importe'); }
    undoable(`${r.name}: ${money(v)} anotado ✔`, () => confirmRec(r, v));
  }
  else if (d.recSkip) {
    const r = S.recs.find(x => x.id === d.recSkip);
    undoable(`${r.name}: periodo saltado`, () => { r.next = addCycle(r.next, r.cycle, r.anchor); });
  }
  else if ('newDebt' in d) openDebt();
  else if (d.editDebt) openDebt(d.editDebt);
  else if (d.settle) {
    const name = d.settle.toLowerCase();
    undoable(`Cuentas con ${d.settle} saldadas ✔`, () => S.debts.forEach(x => { if (!x.settled && x.person.toLowerCase() === name) { x.settled = true; x.settledAt = today(); } }));
  }
  else if (d.toggleSub) {
    const s = S.subs.find(x => x.id === d.toggleSub); s.active = !s.active;
    if (s.active && s.next < today()) { // al reactivar, el próximo cobro pasa a ser futuro sin registrar los pasados
      while (s.next < today()) s.next = addCycle(s.next, s.cycle, s.anchor);
    }
    save(); render(); toast(s.active ? 'Suscripción reactivada' : 'Suscripción pausada');
  }
  else if ('newSub' in d) openSub();
  else if (d.goto) { UI.view = d.goto; render(); }
  else if ('demo' in d) loadDemo();
  else if ('newGoal' in d) openGoal();
  else if (d.editGoal) openGoal(d.editGoal);
  else if (d.goalAdd) {
    const g = S.goals.find(x => x.id === d.goalAdd), sign = Number(d.sign);
    const v = parseAmount(prompt(sign > 0 ? `¿Cuánto aportas a “${g.name}”?` : `¿Cuánto retiras de “${g.name}”?`, ''));
    if (!(v > 0)) return;
    g.saved = Math.max(0, Math.round((g.saved + sign * v) * 100) / 100); save(); render();
    if (g.saved >= g.target && sign > 0) toast('🎉 ¡Meta conseguida!');
  }
});

document.addEventListener('keydown', e => {
  if ($('dialog[open]') || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openMov(null, 'gasto'); }
  else if (e.key === 'i' || e.key === 'I') { e.preventDefault(); openMov(null, 'ingreso'); }
  else if (e.key === 'ArrowLeft' && !NO_MONTH.includes(UI.view)) $('#prevMonth').click();
  else if (e.key === 'ArrowRight' && !NO_MONTH.includes(UI.view)) $('#nextMonth').click();
});

let rT;
addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { if (['resumen', 'suscripciones'].includes(UI.view)) render(); }, 150); });

/* ---------- Datos de ejemplo ---------- */
function loadDemo() {
  if (S.movs.length && !confirm('Se añadirán datos de ejemplo a los que ya tienes. ¿Continuar?')) return;
  const rnd = (a, b) => Math.round((a + Math.random() * (b - a)) * 100) / 100;
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const t = parse(today());
  const items = [
    ['super', ['Mercadona', 'Lidl', 'Frutería', 'Carnicería'], 8, 75, .5],
    ['rest', ['Café', 'Menú del día', 'Cena con amigos', 'Cañas'], 2, 40, .45],
    ['trans', ['Gasolina', 'Metro', 'Parking', 'Taxi'], 2, 60, .25],
    ['ocio', ['Cine', 'Concierto', 'Libro', 'Videojuego'], 8, 45, .12],
    ['salud', ['Farmacia'], 5, 25, .05],
    ['ropa', ['Zapatillas', 'Camiseta'], 15, 70, .04],
  ];
  for (let back = 95; back >= 0; back--) {
    const d = new Date(t); d.setDate(d.getDate() - back); const ds = iso(d);
    for (const [c, notes, a, b, p] of items) if (Math.random() < p) S.movs.push({ id: uid(), ts: 0, type: 'gasto', amount: rnd(a, b), cat: c, date: ds, note: pick(notes), method: pick(['Tarjeta', 'Tarjeta', 'Efectivo', 'Bizum']) });
    if (d.getDate() === 1) {
      S.movs.push({ id: uid(), type: 'ingreso', amount: 1850, cat: 'nomina', date: ds, note: 'Nómina', method: 'Transferencia' });
      S.movs.push({ id: uid(), type: 'gasto', amount: 650, cat: 'casa', date: ds, note: 'Alquiler', method: 'Transferencia' });
    }
    if (d.getDate() === 10) S.movs.push({ id: uid(), type: 'gasto', amount: rnd(45, 90), cat: 'fact', date: ds, note: 'Luz', method: 'Domiciliación' });
  }
  const nextDay = n => { const d = new Date(t); d.setDate(d.getDate() + n); return iso(d); };
  const demoSubs = [
    ['Streaming de series', 12.99, 'mensual', 2], ['Música', 10.99, 'mensual', 9], ['Gimnasio', 35, 'mensual', 15],
    ['Almacenamiento en la nube', 2.99, 'mensual', 21], ['Antivirus', 39.99, 'anual', 120], ['App de idiomas', 7.99, 'mensual', 5, 4],
  ];
  for (const [name, amount, cycle, inDays, trial] of demoSubs) {
    const next = nextDay(inDays);
    S.subs.push({ id: uid(), name, amount, cycle, next, anchor: parse(next).getDate(), cat: 'subs', method: 'Tarjeta', autoLog: true, active: true, trialEnd: trial ? nextDay(trial) : null, url: '', notes: '' });
  }
  const firstNext = (() => { const d = new Date(t.getFullYear(), t.getMonth() + 1, 1); return iso(d); })();
  const luzNext = (() => { const d = new Date(t.getFullYear(), t.getMonth() + (t.getDate() >= 10 ? 1 : 0), 10); return iso(d); })();
  S.recs.push(
    { id: uid(), type: 'ingreso', name: 'Nómina', amount: 1850, cycle: 'mensual', next: firstNext, anchor: 1, cat: 'nomina', method: 'Transferencia', variable: false, active: true },
    { id: uid(), type: 'gasto', name: 'Alquiler', amount: 650, cycle: 'mensual', next: firstNext, anchor: 1, cat: 'casa', method: 'Transferencia', variable: false, active: true },
    { id: uid(), type: 'gasto', name: 'Luz', amount: 65, last: 72.4, cycle: 'mensual', next: luzNext, anchor: 10, cat: 'fact', method: 'Domiciliación', variable: true, active: true },
    { id: uid(), type: 'gasto', name: 'Agua', amount: 28, cycle: 'mensual', next: iso(t), anchor: t.getDate(), cat: 'fact', method: 'Domiciliación', variable: true, active: true },
  );
  const dinner = { id: uid(), ts: 1, type: 'gasto', amount: 84, share: 28, people: ['Ana', 'Luis'], cat: 'rest', date: iso(t), note: 'Cena de cumpleaños', method: 'Tarjeta' };
  S.movs.push(dinner);
  S.debts.push(
    { id: uid(), person: 'Ana', amount: 28, dir: 'meDeben', note: dinner.note, date: dinner.date, movId: dinner.id, settled: false },
    { id: uid(), person: 'Luis', amount: 28, dir: 'meDeben', note: dinner.note, date: dinner.date, movId: dinner.id, settled: false },
    { id: uid(), person: 'Luis', amount: 15, dir: 'debo', note: 'Entradas del cine', date: nextDay(-3), settled: false },
  );
  if (!S.budgets.total) S.budgets = { total: 1600, cats: { super: 300, rest: 150, ocio: 80 } };
  if (!S.goals.length) S.goals.push({ id: uid(), name: 'Vacaciones de verano', target: 1500, saved: 420, deadline: `${t.getFullYear() + 1}-07-01` }, { id: uid(), name: 'Fondo de emergencia', target: 5000, saved: 2300, deadline: null });
  save(); render(); toast('Datos de ejemplo cargados 🧪 (puedes borrarlos en Ajustes)');
}

/* ==========================================================
   SINCRONIZACIÓN CON GOOGLE DRIVE
   La app guarda un archivo "contabilizar-datos.json" en el Google Drive de la
   cuenta que elijas. Cada dispositivo combina sus cambios con los de ese archivo.
   ========================================================== */
const SYNC_KEY = KEY + '.sync';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DRIVE_FILE = 'contabilizar-datos.json';
const Sync = { cfg: {}, token: null, exp: 0, busy: false, dirty: false, state: 'off', error: '', timer: null, gis: null };
try { Sync.cfg = JSON.parse(localStorage.getItem(SYNC_KEY) || '{}'); } catch { Sync.cfg = {}; }
try {
  const tk = JSON.parse(sessionStorage.getItem(SYNC_KEY + '.tok') || 'null');
  if (tk && tk.exp > Date.now() + 60000) { Sync.token = tk.token; Sync.exp = tk.exp; }
} catch { /* sin token guardado */ }
const clientId = () => (window.CONTABILIZAR_CONFIG?.googleClientId || localStorage.getItem(KEY + '.clientId') || '').trim();
const saveSyncCfg = () => localStorage.setItem(SYNC_KEY, JSON.stringify(Sync.cfg));
const hasToken = () => !!Sync.token && Sync.exp > Date.now() + 60000;

function loadGIS() {
  return Sync.gis ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = res;
    s.onerror = () => { Sync.gis = null; rej(new Error('No se pudo conectar con Google. ¿Tienes conexión?')); };
    document.head.appendChild(s);
  });
}
function getToken({ interactive = false, chooseAccount = false } = {}) {
  if (!chooseAccount && hasToken()) return Promise.resolve(Sync.token);
  if (!interactive) return Promise.reject(new Error('NEEDS_AUTH'));
  if (!clientId()) return Promise.reject(new Error('Falta el ID de cliente de Google (ver Ajustes)'));
  return loadGIS().then(() => new Promise((res, rej) => {
    const tc = google.accounts.oauth2.initTokenClient({
      client_id: clientId(), scope: DRIVE_SCOPE,
      callback: r => {
        if (r.error) return rej(new Error(r.error_description || r.error));
        Sync.token = r.access_token; Sync.exp = Date.now() + (Number(r.expires_in) || 3600) * 1000;
        sessionStorage.setItem(SYNC_KEY + '.tok', JSON.stringify({ token: Sync.token, exp: Sync.exp }));
        res(Sync.token);
      },
      error_callback: err => rej(new Error(err?.type === 'popup_closed' ? 'Has cerrado la ventana de Google' : err?.type === 'popup_failed_to_open' ? 'El navegador bloqueó la ventana de Google' : (err?.message || 'No se pudo iniciar sesión'))),
    });
    tc.requestAccessToken(chooseAccount ? { prompt: 'select_account consent' } : { prompt: '', login_hint: Sync.cfg.email || undefined });
  }));
}
async function gfetch(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + Sync.token } });
  if (r.status === 401) { Sync.token = null; sessionStorage.removeItem(SYNC_KEY + '.tok'); throw new Error('NEEDS_AUTH'); }
  if (!r.ok) { const txt = await r.text().catch(() => ''); const err = new Error(`Google Drive respondió ${r.status}`); err.status = r.status; err.detail = txt; throw err; }
  return r;
}
async function findDriveFile() {
  if (Sync.cfg.fileId) {
    try {
      const f = await (await gfetch(`https://www.googleapis.com/drive/v3/files/${Sync.cfg.fileId}?fields=id,trashed`)).json();
      if (!f.trashed) return f.id;
    } catch (e) { if (e.message === 'NEEDS_AUTH') throw e; }
  }
  const q = encodeURIComponent(`name='${DRIVE_FILE}' and trashed=false`);
  const j = await (await gfetch(`https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&fields=files(id)&spaces=drive`)).json();
  return j.files?.[0]?.id || null;
}
async function uploadDrive(id, content) {
  if (id) {
    await gfetch(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: content });
    return id;
  }
  const b = 'contabilizar' + Date.now();
  const meta = { name: DRIVE_FILE, mimeType: 'application/json', description: 'Datos de la app Contabilizar. No lo edites a mano.' };
  const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${b}--`;
  const r = await gfetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body });
  return (await r.json()).id;
}
/* Combina dos estados: gana la versión más reciente de cada registro y se respetan los borrados */
function mergeStates(a, b) {
  b = normalize(b);
  const out = { ...a, deleted: { ...b.deleted }, stamps: { ...a.stamps } };
  for (const [k, v] of Object.entries(a.deleted)) out.deleted[k] = Math.max(v, out.deleted[k] || 0);
  for (const c of COLLS) {
    const m = new Map();
    for (const r of b[c]) m.set(r.id, r);
    for (const r of a[c]) { const o = m.get(r.id); if (!o || (r.u || 0) >= (o.u || 0)) m.set(r.id, r); }
    out[c] = [...m.values()].filter(r => !((out.deleted[c + ':' + r.id] || -1) >= (r.u || 0)));
  }
  for (const s of SECTIONS) {
    const ta = a.stamps[s] || 0, tb = b.stamps[s] || 0;
    if (tb > ta) { out[s] = b[s]; out.stamps[s] = tb; }
  }
  return out;
}
function setSyncState(state, error = '') {
  Sync.state = state; Sync.error = error;
  const btn = $('#syncBtn');
  btn.hidden = !Sync.cfg.connected;
  const map = { ok: ['☁️ ✓', 'Sincronizado'], busy: ['☁️ …', 'Sincronizando…'], auth: ['☁️ Sincronizar', 'Pulsa para sincronizar con Google Drive'], error: ['☁️ ⚠', 'Error al sincronizar: ' + error], off: ['☁️', ''] };
  const [txt, title] = map[state] || map.off;
  btn.textContent = txt; btn.title = title;
  btn.classList.toggle('attn', state === 'auth' || state === 'error');
  const st = $('#syncStatus');
  if (st) st.innerHTML = syncStatusText();
}
function syncStatusText() {
  const last = Sync.cfg.lastSync ? new Date(Sync.cfg.lastSync).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';
  if (Sync.state === 'busy') return 'Sincronizando…';
  if (Sync.state === 'error') return `<span class="neg">⚠ ${esc(Sync.error)}</span> · última vez: ${last}`;
  if (Sync.state === 'auth') return `Pulsa «Sincronizar ahora» para volver a conectar · última vez: ${last}`;
  return `✔ Última sincronización: ${last}`;
}
function scheduleSync(delay = 3000) {
  if (!Sync.cfg.connected) return;
  Sync.dirty = true;
  if (!hasToken()) { if (Sync.state !== 'busy') setSyncState('auth'); return; }
  clearTimeout(Sync.timer);
  Sync.timer = setTimeout(() => syncNow(), delay);
}
async function syncNow({ interactive = false } = {}) {
  if (!Sync.cfg.connected || Sync.busy) return;
  if (!navigator.onLine) { setSyncState('error', 'Sin conexión'); return; }
  if ($('dialog[open]')) { clearTimeout(Sync.timer); Sync.timer = setTimeout(() => syncNow(), 4000); return; } // no tocar datos con un formulario abierto
  Sync.busy = true; setSyncState('busy');
  try {
    await getToken({ interactive });
    let id = await findDriveFile();
    if (id) {
      const remote = await (await gfetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`)).json();
      if ($('dialog[open]')) throw new Error('RETRY');
      const before = JSON.stringify(S);
      S = mergeStates(S, remote);
      lastSnap = snapshot(S);
      persist();
      if (JSON.stringify(S) !== before) { fmtCache = null; applyTheme(); processSubs(); if (!['ajustes'].includes(UI.view) || !document.activeElement?.matches('input,select')) render(); }
    }
    Sync.dirty = false;
    id = await uploadDrive(id, JSON.stringify(S));
    Sync.cfg.fileId = id; Sync.cfg.lastSync = Date.now(); saveSyncCfg();
    setSyncState('ok');
    if (interactive) toast('☁️ Sincronizado con Google Drive');
  } catch (e) {
    if (e.message === 'RETRY') { Sync.dirty = true; }
    else if (e.message === 'NEEDS_AUTH') setSyncState('auth');
    else { setSyncState('error', e.message); if (interactive) toast('⚠ ' + e.message); console.warn('Sync:', e, e.detail || ''); }
  } finally {
    Sync.busy = false;
    if (Sync.state === 'busy') setSyncState('ok');
    if (Sync.dirty && hasToken()) { clearTimeout(Sync.timer); Sync.timer = setTimeout(() => syncNow(), 3000); }
  }
}
async function connectDrive() {
  try {
    await getToken({ interactive: true, chooseAccount: true });
    const about = await (await gfetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)')).json();
    Sync.cfg = { connected: true, email: about.user?.emailAddress || '', name: about.user?.displayName || '' };
    saveSyncCfg();
    await syncNow({ interactive: true });
    render();
  } catch (e) {
    toast('⚠ ' + (e.message === 'NEEDS_AUTH' ? 'No se pudo iniciar sesión' : e.message));
  }
}
function disconnectDrive() {
  if (!confirm('¿Dejar de sincronizar este dispositivo? Tus datos se quedan aquí y en Google Drive.')) return;
  try { if (Sync.token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(Sync.token, () => {}); } catch { /* da igual */ }
  Sync.cfg = {}; Sync.token = null; saveSyncCfg(); sessionStorage.removeItem(SYNC_KEY + '.tok');
  setSyncState('off'); render(); toast('Sincronización desactivada en este dispositivo');
}
function syncSection() {
  const origin = location.origin;
  let body;
  if (!clientId()) {
    body = `<p class="ink2" style="margin:0">Guarda tus datos en <b>Google Drive</b> (en la cuenta que tú elijas) y tenlos iguales en el móvil y en el ordenador.</p>
      <p class="muted" style="margin:0;font-size:.85rem">Para activarlo falta configurar un <b>ID de cliente de Google</b> (es gratis y se hace una sola vez). Los pasos están en el archivo <a href="https://github.com/sergiocag7/contabilizar/blob/main/SINCRONIZACION.md" target="_blank" rel="noopener">SINCRONIZACION.md</a>. Origen a autorizar: <code>${esc(origin)}</code></p>
      <form id="clientIdForm" class="filters"><input name="cid" placeholder="xxxxxxxx.apps.googleusercontent.com" style="flex:1;min-width:220px" autocomplete="off"><button class="btn">Guardar ID</button></form>`;
  } else if (!Sync.cfg.connected) {
    body = `<p class="ink2" style="margin:0">Guarda tus datos en <b>Google Drive</b> y tenlos iguales en todos tus dispositivos. Podrás elegir <b>cualquier cuenta de Google</b>. Si esa cuenta ya tiene datos de Contabilizar, se combinarán con los de este dispositivo.</p>
      <div><button class="btn primary" id="syncConnect">☁️ Conectar con Google Drive</button></div>
      <p class="muted" style="margin:0;font-size:.8rem">La app solo puede ver el archivo que ella misma crea en tu Drive (<code>${DRIVE_FILE}</code>), nada más.</p>`;
  } else {
    body = `<div class="setting"><span>Conectado a <b>${esc(Sync.cfg.email || 'Google Drive')}</b></span>
        <span style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn primary small" id="syncNowBtn">↻ Sincronizar ahora</button><button class="btn small" id="syncOff">Desconectar</button></span></div>
      <p class="muted" style="margin:0;font-size:.85rem" id="syncStatus">${syncStatusText()}</p>
      <p class="muted" style="margin:0;font-size:.8rem">Se sincroniza sola al hacer cambios. Por seguridad, Google pide volver a confirmar la sesión cada cierto tiempo: si ves «☁️ Sincronizar» arriba, púlsalo.</p>`;
  }
  return `<section class="card settings" id="syncCard"><h2>☁️ Sincronización con Google Drive</h2>${body}</section>`;
}
function bindSyncSection() {
  $('#clientIdForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const v = e.target.cid.value.trim();
    if (!/\.apps\.googleusercontent\.com$/.test(v)) return toast('Ese no parece un ID de cliente de Google');
    localStorage.setItem(KEY + '.clientId', v); render(); toast('ID guardado. Ya puedes conectar tu Google Drive');
  });
  $('#syncConnect')?.addEventListener('click', connectDrive);
  $('#syncNowBtn')?.addEventListener('click', () => syncNow({ interactive: true }));
  $('#syncOff')?.addEventListener('click', disconnectDrive);
  if (clientId() && !Sync.cfg.connected) loadGIS().catch(() => {}); // precarga para que no se bloquee la ventana
}
$('#syncBtn').onclick = () => syncNow({ interactive: true });
addEventListener('online', () => scheduleSync(500));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Sync.cfg.connected && hasToken()) syncNow(); });

/* ---------- App instalable (PWA) ---------- */
const PWA = { prompt: null };
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW:', err)));
}
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  PWA.prompt = e;
  $('#installBtn').hidden = false;
  if (UI.view === 'ajustes') render();
});
addEventListener('appinstalled', () => {
  PWA.prompt = null; $('#installBtn').hidden = true;
  toast('📲 ¡App instalada! Ya la tienes en tu pantalla de inicio');
});
async function installApp() {
  if (PWA.prompt) {
    PWA.prompt.prompt();
    await PWA.prompt.userChoice;
    PWA.prompt = null; $('#installBtn').hidden = true;
  } else {
    UI.view = 'ajustes'; render();
    $('#installCard')?.scrollIntoView({ behavior: 'smooth' });
  }
}
$('#installBtn').onclick = installApp;
// En iPhone no existe el aviso automático: mostramos el botón con instrucciones
if (isIOS() && !isStandalone()) $('#installBtn').hidden = false;

function installSection() {
  let body;
  if (isStandalone()) body = `<p class="ink2" style="margin:0">✔ Estás usando la app instalada.</p>`;
  else if (location.protocol === 'file:') body = `<p class="ink2" style="margin:0">Para poder instalarla, la app tiene que abrirse desde una dirección web (https), no como archivo. Súbela a un hosting gratuito (GitHub Pages, Netlify…) y ábrela desde ahí en el móvil.</p>`;
  else if (PWA.prompt) body = `<div class="setting"><span class="ink2">Instálala para abrirla como una app normal, a pantalla completa y sin conexión.</span><button class="btn primary" data-install>📲 Instalar app</button></div>`;
  else if (isIOS()) body = `<p class="ink2" style="margin:0">En iPhone / iPad (desde Safari):</p><ol class="install-steps"><li>Pulsa el botón <b>Compartir</b> (el cuadrado con la flecha ↑).</li><li>Elige <b>Añadir a pantalla de inicio</b>.</li><li>Pulsa <b>Añadir</b>.</li></ol>`;
  else body = `<p class="ink2" style="margin:0">En Android (Chrome): menú <b>⋮</b> → <b>Instalar aplicación</b> o <b>Añadir a pantalla de inicio</b>.<br>En ordenador (Chrome / Edge): icono de instalar en la barra de direcciones.</p>`;
  return `<section class="card settings" id="installCard"><h2>📲 Instalar la app</h2>${body}</section>`;
}

/* ---------- Inicio ---------- */
applyTheme();
processSubs();
{
  const p = new URLSearchParams(location.search);
  if (views[p.get('view')]) UI.view = p.get('view');
  render();
  if (p.get('add') === 'gasto' || p.get('add') === 'ingreso') openMov(null, p.get('add'));
  if (p.has('add') || p.has('view')) history.replaceState(null, '', location.pathname);
}
// Sincronización: al abrir, si la sesión de Google sigue válida, sincroniza
if (Sync.cfg.connected) {
  setSyncState(hasToken() ? 'ok' : 'auth');
  if (clientId()) loadGIS().catch(() => {});
  if (hasToken()) syncNow();
}
// Pide al navegador que no borre los datos por falta de espacio
navigator.storage?.persist?.().catch(() => {});
