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

function defaultState() {
  return {
    version: 1,
    movs: [], subs: [], goals: [],
    budgets: { total: 0, cats: {} },
    cats: DEFAULT_CATS.map(c => ({ ...c })),
    settings: { currency: 'EUR', theme: 'auto' },
  };
}
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    const d = JSON.parse(raw);
    const base = defaultState();
    return { ...base, ...d, budgets: { ...base.budgets, ...(d.budgets || {}) }, settings: { ...base.settings, ...(d.settings || {}) } };
  } catch { return defaultState(); }
}
let S = load();
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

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
const sum = arr => arr.reduce((a, m) => a + m.amount, 0);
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

/* Registra automáticamente los cobros de suscripciones vencidos */
function processSubs() {
  const t = today(); let n = 0;
  for (const s of S.subs) {
    if (!s.active) continue;
    let guard = 0;
    while (s.next <= t && guard++ < 520) {
      if (s.autoLog) {
        S.movs.push({ id: uid(), type: 'gasto', amount: s.amount, cat: s.cat, date: s.next, note: s.name, method: s.method || 'Tarjeta', subId: s.id });
        n++;
      }
      s.next = addCycle(s.next, s.cycle, s.anchor);
    }
  }
  save();
  if (n) toast(`🔁 ${n} cobro${n > 1 ? 's' : ''} de suscripciones registrado${n > 1 ? 's' : ''} automáticamente`);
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
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 3200);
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
const views = { resumen: renderResumen, movimientos: renderMovs, suscripciones: renderSubs, presupuestos: renderBudgets, metas: renderGoals, ajustes: renderSettings };

function render() {
  $('#monthLabel').textContent = monthName(UI.month);
  $('#monthNav').style.visibility = ['suscripciones', 'metas', 'ajustes'].includes(UI.view) ? 'hidden' : 'visible';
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
      .reduce((a, s) => a + s.amount, 0);
    const from = (() => { const d = parse(t); d.setDate(d.getDate() - 30); return iso(d); })();
    const recent = S.movs.filter(x => x.type === 'gasto' && !x.subId && x.date > from && x.date <= t);
    const firstDate = S.movs.reduce((a, x) => x.date < a ? x.date : a, t);
    const histDays = Math.min(30, daysBetween(firstDate, t) + 1);
    let rate;
    if (recent.length >= 5 && histDays >= 7) {
      const sorted = recent.map(x => x.amount).sort((a, b) => a - b);
      const limit = sorted[Math.floor(sorted.length / 2)] * 5;
      rate = sum(recent.filter(x => x.amount <= limit)) / histDays;
    } else {
      rate = sum(g.filter(x => !x.subId)) / elapsed;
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
  st.g.forEach(x => byCat[x.cat] = (byCat[x.cat] || 0) + x.amount);
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const maxCat = Math.max(...cats.map(c => Math.max(c[1], S.budgets.cats[c[0]] || 0)), 1);

  // Próximos cobros
  const upcoming = S.subs.filter(s => s.active).sort((a, b) => a.next.localeCompare(b.next)).slice(0, 5);
  const recent = [...S.movs].sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0)).slice(0, 6);

  const topCat = cats[0];
  const app = $('#app');
  app.innerHTML = `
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
        <div class="card-head"><h2>Próximos cobros</h2><button class="link" data-goto="suscripciones">Ver todas</button></div>
        ${upcoming.length ? `<div class="list">${upcoming.map(s => {
          const n = daysBetween(t, s.next);
          return `<div class="item" data-edit-sub="${s.id}"><div class="ic">${cat(s.cat).icon}</div><div><div class="t">${esc(s.name)}</div><div class="s"><span class="when ${n <= 3 ? 'soon' : ''}">${relDays(n)}</span> · ${dayShort(s.next)}</div></div><div class="a">${money(s.amount)}</div></div>`;
        }).join('')}</div>` : `<div class="empty"><div class="big">🔁</div>Sin suscripciones todavía.<br><button class="btn small" style="margin-top:10px" data-new-sub>Añadir suscripción</button></div>`}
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
  const sub = [x.note ? esc(c.name) : '', esc(x.method || ''), dayShort(x.date)].filter(Boolean).join(' · ');
  return `<div class="item" data-edit-mov="${x.id}"><div class="ic">${c.icon}</div>
    <div style="min-width:0"><div class="t">${esc(x.note || c.name)}${x.subId ? '<span class="badge blue">suscripción</span>' : ''}</div><div class="s">${sub}</div></div>
    <div class="a ${x.type === 'ingreso' ? 'pos' : ''}">${x.type === 'ingreso' ? '+' : '−'}${money(x.amount)}</div></div>`;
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
  st.g.forEach(x => byCat[x.cat] = (byCat[x.cat] || 0) + x.amount);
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
      <p class="muted" style="margin:0;font-size:.88rem">Todo se guarda solo en este navegador. Descarga una copia de seguridad de vez en cuando, o úsala para pasar tus datos a otro dispositivo.</p>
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
      <p class="muted" style="margin:0;font-size:.8rem">${S.movs.length} movimientos · ${S.subs.length} suscripciones · ${S.goals.length} metas</p>
    </section>
    <section class="card"><h2>⌨️ Atajos</h2><p class="ink2" style="margin:8px 0 0;font-size:.9rem"><b>N</b> nuevo gasto · <b>I</b> nuevo ingreso · <b>←/→</b> cambiar de mes</p></section>`;

  $('[data-install]')?.addEventListener('click', installApp);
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
    const used = S.movs.filter(m => m.cat === id).length + S.subs.filter(s => s.cat === id).length;
    const fallback = c.type === 'gasto' ? 'otros' : 'otrosing';
    if (id === fallback) return toast('Esta categoría no se puede eliminar');
    if (!confirm(used ? `“${c.name}” tiene ${used} registros. Se moverán a “${cat(fallback).name}”. ¿Eliminar?` : `¿Eliminar “${c.name}”?`)) return;
    S.movs.forEach(m => { if (m.cat === id) m.cat = fallback; });
    S.subs.forEach(s => { if (s.cat === id) s.cat = fallback; });
    delete S.budgets.cats[id];
    S.cats = S.cats.filter(x => x.id !== id);
    save(); renderSettings();
  });
  $('#backup').onclick = () => download(`contabilizar-copia-${today()}.json`, JSON.stringify(S, null, 2), 'application/json');
  $('#restore').onclick = () => $('#restoreFile').click();
  $('#restoreFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!Array.isArray(d.movs)) throw new Error('Formato no válido');
      if (!confirm('Esto reemplazará tus datos actuales por los de la copia. ¿Continuar?')) return;
      localStorage.setItem(KEY, JSON.stringify(d)); S = load(); fmtCache = null; applyTheme(); render(); toast('Copia restaurada ✔');
    } catch (err) { alert('No se pudo leer el archivo: ' + err.message); }
  };
  $('#csvAll').onclick = () => exportCSV([...S.movs].sort((a, b) => a.date.localeCompare(b.date)), `movimientos-todos-${today()}.csv`);
  $('#wipe').onclick = () => {
    if (!confirm('¿Borrar TODOS los datos? Esta acción no se puede deshacer (descarga antes una copia si la quieres).')) return;
    S = defaultState(); save(); fmtCache = null; applyTheme(); render(); toast('Datos borrados');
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
  const rows = [['Fecha', 'Tipo', 'Categoría', 'Nota', 'Método', 'Importe'].join(';')];
  list.forEach(x => rows.push([x.date, x.type, q(cat(x.cat).name), q(x.note), q(x.method), (x.type === 'gasto' ? -x.amount : x.amount).toFixed(2).replace('.', ',')].join(';')));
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
  $('#movDelete').hidden = !m;
  movDlg.showModal();
  movForm.amount.focus();
}
movForm.addEventListener('submit', e => {
  e.preventDefault();
  const amount = parseAmount(movForm.amount.value);
  if (!(amount > 0)) { movForm.amount.setCustomValidity('Introduce un importe mayor que 0'); movForm.amount.reportValidity(); return; }
  const data = { type: movType, amount, date: movForm.date.value, cat: movForm.cat.value, note: movForm.note.value.trim(), method: movForm.method.value };
  if (editingMov) Object.assign(editingMov, data);
  else S.movs.push({ id: uid(), ts: Date.now(), ...data });
  localStorage.setItem(KEY + '.lastMethod', data.method);
  save(); movDlg.close(); render();
  toast(editingMov ? 'Movimiento actualizado' : `${data.type === 'gasto' ? 'Gasto' : 'Ingreso'} de ${money(amount)} guardado ✔`);
});
movForm.amount.addEventListener('input', () => movForm.amount.setCustomValidity(''));
$('#movDelete').onclick = () => {
  if (!confirm('¿Eliminar este movimiento?')) return;
  const removed = editingMov;
  S.movs = S.movs.filter(m => m !== removed); save(); movDlg.close(); render(); toast('Movimiento eliminado');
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
  if (!confirm('¿Eliminar esta suscripción? Los gastos ya registrados se conservan.')) return;
  const removed = editingSub;
  S.subs = S.subs.filter(s => s !== removed); save(); subDlg.close(); render(); toast('Suscripción eliminada');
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
  if (!confirm('¿Eliminar esta meta?')) return;
  const removed = editingGoal;
  S.goals = S.goals.filter(g => g !== removed); save(); goalDlg.close(); render();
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
  const el = e.target.closest('[data-edit-mov],[data-edit-sub],[data-toggle-sub],[data-new-sub],[data-goto],[data-demo],[data-new-goal],[data-edit-goal],[data-goal-add]');
  if (!el) return;
  const d = el.dataset;
  if (d.editMov) openMov(d.editMov);
  else if (d.editSub) openSub(d.editSub);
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
  else if (e.key === 'ArrowLeft' && !['suscripciones', 'metas', 'ajustes'].includes(UI.view)) $('#prevMonth').click();
  else if (e.key === 'ArrowRight' && !['suscripciones', 'metas', 'ajustes'].includes(UI.view)) $('#nextMonth').click();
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
  if (!S.budgets.total) S.budgets = { total: 1600, cats: { super: 300, rest: 150, ocio: 80 } };
  if (!S.goals.length) S.goals.push({ id: uid(), name: 'Vacaciones de verano', target: 1500, saved: 420, deadline: `${t.getFullYear() + 1}-07-01` }, { id: uid(), name: 'Fondo de emergencia', target: 5000, saved: 2300, deadline: null });
  save(); render(); toast('Datos de ejemplo cargados 🧪 (puedes borrarlos en Ajustes)');
}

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
// Pide al navegador que no borre los datos por falta de espacio
navigator.storage?.persist?.().catch(() => {});
