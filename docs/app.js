/* ============================================================
   Vitals — 2027 season dashboard
   No dependencies. Every chart is hand-built SVG so the page
   stays self-contained and loads instantly.
   ============================================================ */

'use strict';

/* ------------------------------------------------------------------ tokens */

const C = {
  run: '#3987e5', body: '#d95926', fuel: '#199e70', sleep: '#9085e9',
  good: '#0ca30c', warning: '#fab219', serious: '#ec835a', critical: '#d03b3b',
  grid: '#22262e', axis: '#2e333d', surface1: '#13151a', surface3: '#20242d',
  ink: '#f4f5f7', ink2: '#a7abb5', muted: '#6d727e',
};

/* Ordinal ramps — single hue, monotone lightness, validated against #13151a. */
const RAMP = {
  run:   ['#1b3c64', '#1c5cab', '#2a78d6', '#5598e7', '#9ec5f4'],
  body:  ['#5a2a14', '#8c3a1a', '#d95926', '#e8843f', '#f3b183'],
  fuel:  ['#0d3d2c', '#127a56', '#199e70', '#3dbf92', '#85dcbd'],
  sleep: ['#2c2657', '#4a3aa7', '#6a5cd6', '#9085e9', '#c9c3f5'],
};
const ZONE_RAMP = ['#9ec5f4', '#6da7ec', '#3987e5', '#256abf', '#184f95'];
const STAGE = { deep: '#4a3aa7', rem: '#6a5cd6', core: '#9085e9', awake: '#c9c3f5' };

/* ------------------------------------------------------------------ utils */

const $ = (s, r = document) => r.querySelector(s);
const el = (t, cls, html) => { const n = document.createElement(t); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
const NS = 'http://www.w3.org/2000/svg';
function S(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}
const num = (v, d = 0) => v == null || !isFinite(v) ? '—' : v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const sum = a => a.reduce((x, y) => x + y, 0);
function medianOf(a) { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
const dnum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const dstr = t => new Date(t).toISOString().slice(0, 10);
const addDays = (s, n) => dstr(dnum(s) + n * 864e5);
const fmtDate = s => new Date(dnum(s)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** Same, but keeps the year when the range straddles one. */
const fmtDateY = s => new Date(dnum(s)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const hm = m => m == null ? '—' : `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;
const pick = (rows, k) => rows.map(r => r[k]).filter(v => v != null && isFinite(v));

/* ------------------------------------------------------------------ state */

const D = {};           // loaded datasets
let META = null;
let STATE = { range: 'year', anchor: null };

/* ------------------------------------------------------------------ tooltip */

const TIP = $('#tip');
function showTip(x, y, html) {
  TIP.innerHTML = html;
  TIP.classList.add('on');
  const r = TIP.getBoundingClientRect();
  TIP.style.left = clamp(x, r.width / 2 + 8, innerWidth - r.width / 2 - 8) + 'px';
  TIP.style.top = Math.max(r.height + 12, y - 12) + 'px';
}
const hideTip = () => TIP.classList.remove('on');
document.addEventListener('scroll', hideTip, true);

/* ==================================================================
   Chart primitives
   ================================================================== */

function frame(host, height) {
  host.innerHTML = '';
  const w = Math.max(260, host.clientWidth || 520);
  const svg = S('svg', { viewBox: `0 0 ${w} ${height}`, width: '100%', height, role: 'img' }, host);
  return { svg, w, h: height };
}

function empty(host, msg) {
  host.innerHTML = '';
  host.appendChild(el('div', 'empty', msg));
}

/** Shared scaffold: axes, gridlines, optional baseline band. */
function scaffold(svg, w, h, pad, xdom, ydom, opts = {}) {
  const [x0, x1] = xdom, [y0, y1] = ydom;
  const X = t => pad.l + (x1 === x0 ? (w - pad.l - pad.r) / 2 : (t - x0) / (x1 - x0) * (w - pad.l - pad.r));
  const Y = v => h - pad.b - (y1 === y0 ? 0 : (v - y0) / (y1 - y0) * (h - pad.t - pad.b));

  // baseline band first, so it sits behind everything
  if (opts.band && opts.band.lo != null) {
    S('rect', {
      x: pad.l, y: Y(opts.band.hi), width: w - pad.l - pad.r,
      height: Math.max(1, Y(opts.band.lo) - Y(opts.band.hi)),
      fill: opts.accent || C.run, opacity: 0.07, rx: 3,
    }, svg);
    if (opts.band.mid != null) {
      S('line', { x1: pad.l, x2: w - pad.r, y1: Y(opts.band.mid), y2: Y(opts.band.mid), stroke: C.axis, 'stroke-width': 1 }, svg);
      // Left-anchored: the right edge belongs to the series' endpoint label.
      // Suppressed when it would sit on top of the target line's label.
      const clash = opts.target != null && Math.abs(Y(opts.band.mid) - Y(opts.target)) < 14;
      if (!clash) tagText(svg, pad.l + 4, Y(opts.band.mid) - 4, opts.bandLabel || 'your 2023–26 median', C.muted);
    }
  }

  const ticks = niceTicks(y0, y1, 4);
  ticks.forEach(t => {
    S('line', { x1: pad.l, x2: w - pad.r, y1: Y(t), y2: Y(t), stroke: C.grid, 'stroke-width': 1 }, svg);
    S('text', { x: pad.l - 7, y: Y(t) + 3.5, 'text-anchor': 'end', fill: C.muted, 'font-size': 10 }, svg)
      .textContent = opts.yFmt ? opts.yFmt(t) : num(t, ticks.some(v => Math.abs(v) < 10 && v % 1) ? 1 : 0);
  });

  if (opts.target != null && opts.target >= y0 && opts.target <= y1) {
    S('line', { x1: pad.l, x2: w - pad.r, y1: Y(opts.target), y2: Y(opts.target), stroke: opts.targetColor || C.good, 'stroke-width': 1.5, opacity: 0.85 }, svg);
    tagText(svg, pad.l + 4, Y(opts.target) + (Y(opts.target) < pad.t + 14 ? 14 : -4),
      opts.targetLabel || 'target', opts.targetColor || C.good);
  }

  S('line', { x1: pad.l, x2: w - pad.r, y1: h - pad.b, y2: h - pad.b, stroke: C.axis, 'stroke-width': 1 }, svg);
  return { X, Y };
}

/**
 * A label that stays readable when it lands on top of marks: a surface-coloured
 * chip behind the text instead of hoping the collision never happens.
 */
function tagText(svg, x, y, text, color, anchor = 'start') {
  const w = text.length * 5.2 + 8;
  const rx = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x;
  S('rect', { x: rx, y: y - 9, width: w, height: 12, rx: 3, fill: C.surface1, opacity: 0.88 }, svg);
  S('text', { x: rx + 4, y: y, fill: color, 'font-size': 10, 'font-weight': 600 }, svg).textContent = text;
}

function niceTicks(lo, hi, want) {
  if (!isFinite(lo) || !isFinite(hi) || lo === hi) return [lo];
  const raw = (hi - lo) / want;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || mag * 10;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

/**
 * Ticks at even intervals of *time*, not of data index — weigh-ins cluster in
 * some weeks and vanish in others, and index-spaced labels pile up on top of
 * each other wherever the data is dense.
 */
function xAxisDates(svg, X, h, pad, dates, w) {
  if (!dates.length) return;
  const t0 = dnum(dates[0]), t1 = dnum(dates[dates.length - 1]);
  const y = h - pad.b + 15;
  if (t1 === t0) {
    S('text', { x: X(t0), y, 'text-anchor': 'middle', fill: C.muted, 'font-size': 10 }, svg).textContent = fmtDate(dates[0]);
    return;
  }
  const want = clamp(Math.floor((w - pad.l - pad.r) / 92), 2, 7);
  for (let i = 0; i <= want; i++) {
    const t = t0 + (t1 - t0) * i / want;
    S('text', {
      x: X(t), y, fill: C.muted, 'font-size': 10,
      'text-anchor': i === 0 ? 'start' : i === want ? 'end' : 'middle',
    }, svg).textContent = fmtDate(dstr(t));
  }
}

/** Multi-series time line chart with a crosshair tooltip. */
function lineChart(host, opts) {
  const rows = opts.rows.filter(r => opts.series.some(s => r[s.key] != null));
  if (rows.length === 0) return empty(host, opts.emptyMsg || 'No data in this period yet.');

  const H = opts.height || 210;
  const { svg, w, h } = frame(host, H);
  const pad = { l: 46, r: 14, t: 14, b: 26 };
  const dates = rows.map(r => r.d);
  const xd = [dnum(dates[0]), dnum(dates[dates.length - 1])];

  let vals = [];
  opts.series.forEach(s => vals = vals.concat(pick(rows, s.key)));
  if (opts.target != null) vals.push(opts.target);
  if (opts.band) vals.push(opts.band.lo, opts.band.hi);
  let y0 = Math.min(...vals), y1 = Math.max(...vals);
  const padY = (y1 - y0) * 0.14 || Math.abs(y1 * 0.1) || 1;
  y0 = opts.zero ? 0 : y0 - padY; y1 = y1 + padY;

  const { X, Y } = scaffold(svg, w, h, pad, xd, [y0, y1], opts);
  xAxisDates(svg, X, h, pad, dates, w);

  opts.series.forEach(s => {
    const pts = rows.filter(r => r[s.key] != null).map(r => [X(dnum(r.d)), Y(r[s.key]), r]);
    if (!pts.length) return;
    if (pts.length > 1) {
      S('path', {
        d: pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' '),
        fill: 'none', stroke: s.color, 'stroke-width': 2,
        'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      }, svg);
    }
    // markers get a 2px surface ring so overlapping points stay separable
    if (pts.length <= 70) pts.forEach(p => S('circle', { cx: p[0], cy: p[1], r: pts.length > 30 ? 2.6 : 4, fill: s.color, stroke: C.surface1, 'stroke-width': 2 }, svg));
    // direct-label the endpoint only — a value on every point is unreadable
    const last = pts[pts.length - 1];
    const txt = opts.fmt ? opts.fmt(last[2][s.key]) : num(last[2][s.key], opts.dp || 0);
    const nearRight = last[0] > w - pad.r - 52;
    tagText(svg, nearRight ? w - pad.r - 2 : last[0] + 7, clamp(last[1] - 8, pad.t + 10, h - pad.b), txt, s.color, nearRight ? 'end' : 'start');
  });

  crosshair(svg, w, h, pad, rows, X, r => tipRows(r, opts));
  if (opts.series.length > 1) host.insertBefore(legend(opts.series), host.firstChild);
  return { rows };
}

/** Vertical bars over time, optionally diverging around zero. */
function barChart(host, opts) {
  const rows = opts.rows.filter(r => r[opts.key] != null);
  if (!rows.length) return empty(host, opts.emptyMsg || 'No data in this period yet.');

  const H = opts.height || 210;
  const { svg, w, h } = frame(host, H);
  const pad = { l: 46, r: 14, t: 14, b: 26 };
  const all = opts.rows.map(r => r.d);
  const xd = [dnum(all[0]), dnum(all[all.length - 1])];
  const vals = pick(rows, opts.key);
  let y0 = Math.min(0, ...vals), y1 = Math.max(0, ...vals);
  const p = (y1 - y0) * 0.12 || 1; y0 -= p; y1 += p;

  const { X, Y } = scaffold(svg, w, h, pad, xd, [y0, y1], opts);
  xAxisDates(svg, X, h, pad, all, w);
  const zero = Y(0);
  S('line', { x1: pad.l, x2: w - pad.r, y1: zero, y2: zero, stroke: C.axis, 'stroke-width': 1 }, svg);

  const span = (w - pad.l - pad.r);
  const bw = clamp(span / Math.max(all.length, 1) - 2, 2, 26);

  rows.forEach(r => {
    const v = r[opts.key];
    const y = Y(v), top = Math.min(y, zero), ht = Math.max(1.5, Math.abs(y - zero));
    S('rect', {
      x: X(dnum(r.d)) - bw / 2, y: top, width: bw, height: ht,
      rx: Math.min(4, bw / 2),
      fill: opts.colorOf ? opts.colorOf(v, r) : opts.color,
    }, svg);
  });

  crosshair(svg, w, h, pad, rows, X, r => tipRows(r, opts));
  return { rows };
}

/** Stacked bars (macros, sleep stages). 2px surface gap between segments. */
function stackedBars(host, opts) {
  const rows = opts.rows.filter(r => opts.keys.some(k => r[k.key] != null));
  if (!rows.length) return empty(host, opts.emptyMsg || 'No data in this period yet.');

  const H = opts.height || 210;
  const { svg, w, h } = frame(host, H);
  const pad = { l: 46, r: 14, t: 14, b: 26 };
  const all = opts.rows.map(r => r.d);
  const xd = [dnum(all[0]), dnum(all[all.length - 1])];
  const totals = rows.map(r => sum(opts.keys.map(k => r[k.key] || 0)));
  const y1 = Math.max(...totals) * 1.12 || 1;

  const { X, Y } = scaffold(svg, w, h, pad, xd, [0, y1], opts);
  xAxisDates(svg, X, h, pad, all, w);
  const bw = clamp((w - pad.l - pad.r) / Math.max(all.length, 1) - 2, 2, 26);

  rows.forEach(r => {
    let acc = 0;
    opts.keys.forEach(k => {
      const v = r[k.key] || 0;
      if (v <= 0) return;
      const yTop = Y(acc + v), yBot = Y(acc);
      const ht = Math.max(1, yBot - yTop - 2);   // 2px surface gap, not a border
      S('rect', { x: X(dnum(r.d)) - bw / 2, y: yTop, width: bw, height: ht, rx: Math.min(3, bw / 2), fill: k.color }, svg);
      acc += v;
    });
  });

  crosshair(svg, w, h, pad, rows, X, r => tipRows(r, { ...opts, series: opts.keys }));
  host.insertBefore(legend(opts.keys), host.firstChild);
  return { rows };
}

/** Horizontal proportion bar — one row, labelled segments. */
function propBar(host, segs, opts = {}) {
  const total = sum(segs.map(s => s.v));
  if (!total) return empty(host, opts.emptyMsg || 'No runs recorded yet.');
  host.innerHTML = '';
  host.appendChild(legend(segs.map(s => ({ label: s.label, color: s.color }))));
  const { svg, w } = frame(el('div'), 44);
  const holder = el('div');
  holder.appendChild(svg);
  host.appendChild(holder);
  let x = 0;
  segs.forEach(s => {
    const width = s.v / total * w;
    if (width <= 0) return;
    S('rect', { x, y: 6, width: Math.max(1, width - 2), height: 22, rx: 4, fill: s.color }, svg);
    if (width > 44) {
      S('text', { x: x + (width - 2) / 2, y: 21, 'text-anchor': 'middle', fill: '#08090b', 'font-size': 11, 'font-weight': 700 }, svg)
        .textContent = Math.round(s.v / total * 100) + '%';
    }
    S('text', { x: x + (width - 2) / 2, y: 40, 'text-anchor': 'middle', fill: C.muted, 'font-size': 10 }, svg)
      .textContent = width > 30 ? s.label : '';
    x += width;
  });
  return { segs, total };
}

/**
 * Two measures that share an x-axis but not a scale (fat 11 kg vs lean 59 kg).
 * Small multiples, never a second y-axis — a dual axis would invent a
 * relationship between the two lines that isn't in the data.
 */
function smallMultiples(host, opts) {
  host.innerHTML = '';
  opts.panels.forEach((p, i) => {
    const row = el('div');
    row.style.marginTop = i ? '10px' : '0';
    const cap = el('div', 'goalnote');
    cap.innerHTML = `<i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${p.color};margin-right:6px"></i>${p.label}`;
    cap.style.marginBottom = '2px';
    row.appendChild(cap);
    const plot = el('div');
    row.appendChild(plot);
    host.appendChild(row);
    lineChart(plot, {
      rows: opts.rows, series: [{ key: p.key, label: p.label, color: p.color }],
      height: opts.height || 130, dp: p.dp ?? 1, accent: p.color,
      target: p.target, targetLabel: p.targetLabel, targetColor: p.targetColor,
      emptyMsg: opts.emptyMsg,
    });
  });
}

function legend(items) {
  const n = el('div', 'legend');
  items.forEach(s => {
    const i = el('div', 'item');
    i.appendChild(el('i')).style.background = s.color;
    i.appendChild(document.createTextNode(s.label));
    n.appendChild(i);
  });
  return n;
}

function tipRows(r, opts) {
  const series = opts.series || [{ key: opts.key, label: opts.label || '', color: opts.color }];
  let html = `<div class="tt">${fmtDate(r.d)}</div>`;
  series.forEach(s => {
    if (r[s.key] == null) return;
    const v = opts.fmt ? opts.fmt(r[s.key]) : num(r[s.key], opts.dp || 0);
    html += `<div class="tr"><span><i style="background:${s.color}"></i>${s.label}</span><b>${v}</b></div>`;
  });
  if (opts.extra) html += opts.extra(r);
  return html;
}

/** Crosshair + nearest-point tooltip. Hit area spans the full plot height. */
function crosshair(svg, w, h, pad, rows, X, html) {
  const line = S('line', { y1: pad.t, y2: h - pad.b, stroke: C.axis, 'stroke-width': 1, opacity: 0 }, svg);
  const hit = S('rect', { x: pad.l, y: pad.t, width: w - pad.l - pad.r, height: h - pad.t - pad.b, fill: 'transparent' }, svg);
  const xs = rows.map(r => X(dnum(r.d)));
  const move = ev => {
    const box = svg.getBoundingClientRect();
    const px = (ev.clientX - box.left) / box.width * w;
    let best = 0;
    for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - px) < Math.abs(xs[best] - px)) best = i;
    line.setAttribute('x1', xs[best]); line.setAttribute('x2', xs[best]); line.setAttribute('opacity', 1);
    showTip(ev.clientX, box.top + pad.t, html(rows[best]));
  };
  hit.addEventListener('mousemove', move);
  hit.addEventListener('mouseleave', () => { line.setAttribute('opacity', 0); hideTip(); });
}

/** Table-view twin for any chart. */
function buildTable(id, headers, rows) {
  const host = document.getElementById(id);
  if (!host) return;
  if (!rows.length) { host.innerHTML = '<p class="sub">Nothing to show yet.</p>'; return; }
  host.innerHTML = '';
  const t = el('table');
  const thead = el('thead'), tr = el('tr');
  headers.forEach(hd => tr.appendChild(el('th', null, hd)));
  thead.appendChild(tr); t.appendChild(thead);
  const tb = el('tbody');
  rows.forEach(r => {
    const row = el('tr');
    r.forEach(c => row.appendChild(el('td', null, c == null ? '—' : String(c))));
    tb.appendChild(row);
  });
  t.appendChild(tb); host.appendChild(t);
}

document.addEventListener('click', e => {
  const b = e.target.closest('.tbtn');
  if (!b) return;
  const t = document.getElementById(b.dataset.table);
  if (!t) return;
  const on = t.classList.toggle('on');
  b.textContent = on ? 'Chart' : 'Table';
});

/* ==================================================================
   Stat tiles
   ================================================================== */

function tile(host, o) {
  const card = el('div', 'card tile');
  card.style.setProperty('--accent', o.accent || C.run);
  card.appendChild(el('h3', null, o.title));
  const v = el('div', 'value' + (o.accentValue ? ' accent' : ''));
  v.innerHTML = `${o.value}${o.unit ? `<span class="unit">${o.unit}</span>` : ''}`;
  card.appendChild(v);

  if (o.delta) {
    const d = el('div', 'delta ' + (o.delta.dir || 'flat'));
    const arrow = o.delta.arrow || '—';
    d.innerHTML = `<span>${arrow} ${o.delta.text}</span><span class="ctx">${o.delta.ctx || ''}</span>`;
    card.appendChild(d);
  } else if (o.note) {
    card.appendChild(el('div', 'delta flat', `<span class="ctx">${o.note}</span>`));
  }

  if (o.spark && o.spark.length > 1) {
    const s = el('div', 'spark');
    card.appendChild(s);
    sparkline(s, o.spark, o.accent || C.run);
  }
  if (o.goal) {
    const g = el('div', 'goalbar');
    g.appendChild(el('i')).style.width = clamp(o.goal.pct * 100, 0, 100) + '%';
    card.appendChild(g);
    card.appendChild(el('div', 'goalnote', o.goal.label));
  }
  host.appendChild(card);
}

function sparkline(host, values, color) {
  const { svg, w, h } = frame(host, 34);
  const lo = Math.min(...values), hi = Math.max(...values);
  const X = i => values.length < 2 ? w / 2 : i / (values.length - 1) * (w - 4) + 2;
  const Y = v => hi === lo ? h / 2 : h - 4 - (v - lo) / (hi - lo) * (h - 8);
  const d = values.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join(' ');
  S('path', { d: d + ` L ${X(values.length - 1).toFixed(1)} ${h} L ${X(0).toFixed(1)} ${h} Z`, fill: color, opacity: 0.12 }, svg);
  S('path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
  S('circle', { cx: X(values.length - 1), cy: Y(values[values.length - 1]), r: 3, fill: color, stroke: C.surface1, 'stroke-width': 2 }, svg);
}

function delta(cur, prev, { invert = false, dp = 0, unit = '', ctx = 'vs previous period' } = {}) {
  if (cur == null || prev == null || !isFinite(cur) || !isFinite(prev)) return null;
  const diff = cur - prev;
  if (Math.abs(diff) < 1e-9) return { dir: 'flat', text: 'no change', ctx };
  // The arrow follows the number; the colour says whether that is good news.
  // (For fat mass, "+0.6 kg" must not wear a down arrow just because it is bad.)
  const better = invert ? diff < 0 : diff > 0;
  return {
    dir: better ? 'up' : 'down',
    arrow: diff > 0 ? '▲' : '▼',
    text: `${diff > 0 ? '+' : '−'}${num(Math.abs(diff), dp)}${unit}`,
    ctx,
  };
}

/* ==================================================================
   Range handling
   ================================================================== */

function rangeDates() {
  const end = STATE.anchor;
  const lens = { day: 1, week: 7, month: 30 };
  const start = STATE.range === 'year' ? META.season_start : addDays(end, -(lens[STATE.range] - 1));
  return { start: start < META.season_start ? META.season_start : start, end };
}

function prevDates() {
  const { start, end } = rangeDates();
  const days = Math.round((dnum(end) - dnum(start)) / 864e5) + 1;
  return { start: addDays(start, -days), end: addDays(start, -1) };
}

/** Dense day-by-day rows for the active range (gaps included, so charts breathe). */
function spine(start, end) {
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push({ d });
  return out;
}

function join(start, end, byDate) {
  return spine(start, end).map(s => ({ ...s, ...(byDate[s.d] || {}) }));
}

function inRange(rows, { start, end }) {
  return rows.filter(r => r.d >= start && r.d <= end);
}

/* ==================================================================
   Sections
   ================================================================== */

function renderPulse() {
  const host = $('#pulse-tiles'); host.innerHTML = '';
  const { start, end } = rangeDates();
  const cur = inRange(D.daily, { start, end });
  const prev = inRange(D.daily, prevDates());
  const T = META.targets;

  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const F = sameYear ? fmtDate : fmtDateY;
  $('#pulse-note').textContent = STATE.range === 'day'
    ? fmtDateY(end)
    : `${F(start)} – ${F(end)} · ${cur.length} day${cur.length === 1 ? '' : 's'}`;

  // 1 — fat mass
  const fats = pick(cur, 'fat_mass');
  const latestFat = fats.length ? fats[fats.length - 1] : (pick(D.daily, 'fat_mass').slice(-1)[0] ?? null);
  const startFat = T.fat_mass_start, goalFat = T.fat_mass_kg;
  tile(host, {
    title: 'Fat mass', accent: C.body, accentValue: true,
    value: latestFat == null ? '—' : num(latestFat, 1), unit: 'kg',
    delta: delta(latestFat, pick(prev, 'fat_mass').slice(-1)[0], { invert: true, dp: 1, unit: ' kg' }),
    spark: pick(D.daily, 'fat_mass'),
    goal: latestFat == null ? null : {
      pct: (startFat - latestFat) / (startFat - goalFat),
      label: `${num(Math.max(0, latestFat - goalFat), 1)} kg to go · target ${goalFat} kg`,
    },
  });

  // 2 — stamina score
  const sc = staminaScore();
  tile(host, {
    title: 'Stamina score', accent: C.run, accentValue: true,
    value: sc.score == null ? '—' : num(sc.score, 0), unit: '/100',
    note: sc.note, spark: sc.history,
    goal: sc.score == null ? null : { pct: sc.score / 100, label: sc.detail },
  });

  // 3 — sleep
  const sl = pick(cur, 'sleep');
  const avgSleep = mean(sl);
  tile(host, {
    title: 'Sleep', accent: C.sleep, accentValue: true,
    value: avgSleep == null ? '—' : hm(avgSleep).split(' ')[0].replace('h', ''), unit: avgSleep == null ? '' : 'h ' + String(Math.round(avgSleep % 60)).padStart(2, '0') + 'm',
    delta: delta(avgSleep, mean(pick(prev, 'sleep')), { dp: 0, unit: ' min' }),
    spark: pick(cur, 'sleep'),
    goal: avgSleep == null ? null : {
      pct: avgSleep / T.sleep_min,
      label: `${sl.filter(v => v >= T.sleep_min).length} of ${sl.length} night${sl.length === 1 ? '' : 's'} at 7 h+`,
    },
  });

  // 4 — nutrition adherence
  const logged = cur.filter(r => r.kcal_in != null);
  const inBand = logged.filter(r => r.balance != null && -T.deficit_band[1] <= r.balance && r.balance <= -T.deficit_band[0]);
  tile(host, {
    title: 'Fuel on target', accent: C.fuel, accentValue: true,
    value: cur.length ? num(inBand.length / cur.length * 100, 0) : '—', unit: '%',
    note: `${logged.length} of ${cur.length} day${cur.length === 1 ? '' : 's'} logged · ${inBand.length} in the deficit band`,
    goal: { pct: cur.length ? logged.length / cur.length : 0, label: `logging rate ${cur.length ? num(logged.length / cur.length * 100, 0) : 0}%` },
  });

  // 5 — training streak
  const st = trainingStreak();
  tile(host, {
    title: 'Training streak', accent: C.run, accentValue: true,
    value: num(st.current, 0), unit: st.current === 1 ? 'week' : 'weeks',
    note: st.note,
    goal: { pct: clamp(st.weekSessions / (T.runs_per_week + T.strength_per_week), 0, 1), label: `${st.weekSessions} session${st.weekSessions === 1 ? '' : 's'} in the last 7 days` },
  });
}

/** Composite 0–100 from efficiency factor, VO2max, sleeping HR and easy-run share. */
function staminaScore(upTo) {
  const T = META.targets;
  const runs = D.workouts.filter(w => w.type === 'Running' && (!upTo || w.d <= upTo));
  const efs = runs.map(w => w.ef).filter(v => v != null);
  const daily = upTo ? D.daily.filter(r => r.d <= upTo) : D.daily;

  const parts = [];
  if (efs.length) {
    const recent = mean(efs.slice(-5));
    parts.push({ k: 'EF', v: clamp((recent - T.ef_start) / (T.ef - T.ef_start), 0, 1), w: 0.4, show: num(recent, 3) });
  }
  const vo2 = pick(daily, 'vo2max');
  if (vo2.length) {
    const v = vo2[vo2.length - 1];
    parts.push({ k: 'VO₂max', v: clamp((v - 34) / (T.vo2max - 34), 0, 1), w: 0.25, show: num(v, 1) });
  }
  const shr = pick(daily, 'sleep_hr').slice(-14);
  if (shr.length >= 3) {
    const v = mean(shr);
    parts.push({ k: 'sleeping HR', v: clamp((72 - v) / (72 - 54), 0, 1), w: 0.2, show: num(v, 0) + ' bpm' });
  }
  const zr = zoneShare(runs);
  if (zr.total) parts.push({ k: 'easy share', v: clamp(zr.easy / T.z2_share, 0, 1), w: 0.15, show: num(zr.easy * 100, 0) + '%' });

  if (!parts.length) return { score: null, note: 'Needs a run with the watch on.', history: [] };
  const wsum = sum(parts.map(p => p.w));
  const score = Math.round(sum(parts.map(p => p.v * p.w)) / wsum * 100);

  const history = [];
  const dates = [...new Set(runs.map(w => w.d))];
  dates.forEach(d => { const s = upTo ? null : staminaScore(d); if (s && s.score != null) history.push(s.score); });

  return {
    score,
    note: parts.map(p => `${p.k} ${p.show}`).join(' · '),
    detail: `${parts.length} of 4 inputs active`,
    history,
  };
}

function zoneShare(runs) {
  const acc = {}; let total = 0;
  runs.forEach(w => {
    if (!w.zones || !w.min) return;
    Object.entries(w.zones).forEach(([z, frac]) => { acc[z] = (acc[z] || 0) + frac * w.min; total += frac * w.min; });
  });
  return { acc, total, easy: total ? ((acc.Z1 || 0) + (acc.Z2 || 0)) / total : 0 };
}

/** The prior year's last training day — the mark this season has to pass. */
function lastYearCliff() {
  const prev = String(+META.season_start.slice(0, 4) - 1);
  return (D.baseline.cliffs || []).find(c => c.year === prev);
}

function trainingStreak() {
  const active = new Set(D.daily.filter(r => r.run_min || r.strength_min).map(r => r.d));
  const end = STATE.anchor;
  let weeks = 0;
  for (let k = 0; ; k++) {
    let hit = false;
    for (let i = 0; i < 7; i++) if (active.has(addDays(end, -(k * 7 + i)))) { hit = true; break; }
    if (!hit || addDays(end, -(k * 7 + 6)) < META.season_start) break;
    weeks++;
  }
  let weekSessions = 0;
  for (let i = 0; i < 7; i++) if (active.has(addDays(end, -i))) weekSessions++;
  const cliff = lastYearCliff();
  return {
    current: weeks, weekSessions,
    note: cliff ? `${cliff.year} stopped on ${fmtDate(cliff.last)} after ${cliff.sessions} sessions` : 'no prior year to beat',
  };
}

/* ------------------------------------------------------------------ habits */

const HABITS = [
  {
    id: 'run', label: 'Running', accent: C.run, ramp: RAMP.run,
    value: r => r.run_km || 0, steps: [0.1, 2, 4, 6, 8],
    fmt: r => r.run_km ? `${num(r.run_km, 2)} km · ${num(r.run_min, 0)} min` : 'rest',
    legend: ['rest', '<2 km', '2–4', '4–6', '6–8', '8 km+'],
  },
  {
    id: 'strength', label: 'Strength', accent: C.body, ramp: RAMP.body,
    value: r => r.strength_min || 0, steps: [1, 15, 25, 40, 60],
    fmt: r => r.strength_min ? `${num(r.strength_min, 0)} min · ${(r.muscles || []).join(', ') || 'groups not labelled'}` : 'rest',
    legend: ['rest', '<15 min', '15–25', '25–40', '40–60', '60+'],
  },
  {
    id: 'fuel', label: 'Nutrition', accent: C.fuel, status: true,
    value: r => r.balance,
    fmt: r => r.kcal_in == null ? 'not logged'
      : `${num(r.kcal_in, 0)} in · ${num(r.tdee, 0)} out · ${r.balance > 0 ? '+' : '−'}${num(Math.abs(r.balance), 0)} kcal`,
    legend: ['not logged', 'deficit', 'maintenance', 'surplus'],
  },
  {
    // Nights under six hours are a state, not a low value, so they get the
    // status colour and their own legend key rather than the faintest ramp step.
    id: 'sleep', label: 'Sleep', accent: C.sleep, ramp: RAMP.sleep.slice(1),
    value: r => r.sleep || 0, steps: [360, 390, 420, 450], critical: v => v > 0 && v < 360,
    fmt: r => r.sleep ? `${hm(r.sleep)} · bed ${r.bed || '—'}, up ${r.wake || '—'}` : 'no watch overnight',
    legend: ['no data', 'under 6 h', '6–6.5', '6.5–7', '7–7.5', '7.5 h+'],
    legendColors: [C.surface3, C.critical, ...RAMP.sleep.slice(1)],
  },
  {
    id: 'weigh', label: 'Weigh-in', accent: C.fuel, ramp: [RAMP.fuel[2]],
    value: r => r.weight ? 1 : 0, steps: [1],
    fmt: r => r.weight ? `${num(r.weight, 1)} kg · ${num(r.bodyfat, 1)}% fat` : 'not weighed',
    legend: ['not weighed', 'weighed'],
  },
];

function renderHabits() {
  const host = $('#habit-grid');
  host.innerHTML = '';
  const byDate = {}; D.daily.forEach(r => byDate[r.d] = r);
  const year = META.season_start.slice(0, 4);
  const yStart = `${year}-01-01`, yEnd = `${year}-12-31`;
  const cliff = lastYearCliff();

  const wrap = el('div', 'grid g2');
  wrap.style.minWidth = '0';
  HABITS.forEach(hb => wrap.appendChild(habitCard(hb, byDate, yStart, yEnd, cliff)));
  host.appendChild(wrap);

  // table twin
  buildTable('habit-table',
    ['Date', 'Run km', 'Strength min', 'Intake kcal', 'Balance', 'Sleep', 'Weight'],
    D.daily.map(r => [r.d, r.run_km ?? '', r.strength_min ?? '', r.kcal_in ? num(r.kcal_in, 0) : '',
      r.balance != null ? num(r.balance, 0) : '', r.sleep ? hm(r.sleep) : '', r.weight ?? '']));

  renderHabitStats(byDate);
}

function habitCard(hb, byDate, yStart, yEnd, cliff) {
  const card = el('div', 'card');
  card.style.setProperty('--accent', hb.accent);
  card.appendChild(el('h3', null, hb.label));

  const first = new Date(dnum(yStart));
  const lead = (first.getUTCDay() + 6) % 7;             // Monday-first
  const days = Math.round((dnum(yEnd) - dnum(yStart)) / 864e5) + 1;
  const cols = Math.ceil((lead + days) / 7);
  const cell = 9, gap = 2.4, pitch = cell + gap;
  const left = 22, top = 16;
  const w = left + cols * pitch + 4, h = top + 7 * pitch + 4;

  const holder = el('div'); holder.style.overflowX = 'auto';
  const svg = S('svg', { viewBox: `0 0 ${w} ${h}`, width: '100%', height: 'auto', style: `max-width:${w * 1.25}px`, role: 'img', 'aria-label': `${hb.label} calendar for ${yStart.slice(0, 4)}` }, holder);

  ['M', '', 'W', '', 'F', '', 'S'].forEach((lab, i) => {
    if (!lab) return;
    S('text', { x: 0, y: top + i * pitch + cell - 1, fill: C.muted, 'font-size': 7.5 }, svg).textContent = lab;
  });

  let lastMonth = -1;
  for (let i = 0; i < days; i++) {
    const date = addDays(yStart, i);
    const idx = lead + i, col = Math.floor(idx / 7), row = idx % 7;
    const x = left + col * pitch, y = top + row * pitch;
    const m = +date.slice(5, 7);
    if (m !== lastMonth && row <= 1) {
      S('text', { x, y: 10, fill: C.muted, 'font-size': 7.5 }, svg)
        .textContent = new Date(dnum(date)).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
      lastMonth = m;
    }
    const r = byDate[date] || { d: date };
    const fill = habitColor(hb, r);
    const rect = S('rect', { x, y, width: cell, height: cell, rx: 2, fill, 'data-d': date }, svg);
    rect.addEventListener('mouseenter', ev => {
      const b = ev.target.getBoundingClientRect();
      showTip(b.left + b.width / 2, b.top, `<div class="tt">${fmtDate(date)}</div><div class="tr"><span>${hb.label}</span><b>${hb.fmt(r)}</b></div>`);
    });
    rect.addEventListener('mouseleave', hideTip);
  }

  // last year's stopping point — the line to beat
  if (cliff && (hb.id === 'run' || hb.id === 'strength')) {
    const doy = Math.round((dnum(`${yStart.slice(0, 4)}-${cliff.last.slice(5)}`) - dnum(yStart)) / 864e5);
    if (doy >= 0 && doy < days) {
      const col = Math.floor((lead + doy) / 7);
      const x = left + col * pitch + cell / 2;
      S('line', { x1: x, x2: x, y1: top - 3, y2: h - 3, stroke: C.warning, 'stroke-width': 1.2, opacity: 0.9 }, svg);
      S('text', { x: x + 3, y: h - 5, fill: C.warning, 'font-size': 7 }, svg).textContent = `${cliff.year} stopped`;
    }
  }

  card.appendChild(holder);

  const lg = el('div', 'legend-note');
  const colors = hb.legendColors || (hb.status
    ? [C.surface3, C.good, C.warning, C.critical]
    : [C.surface3, ...hb.ramp]);
  hb.legend.forEach((lab, i) => {
    if (!lab) return;
    const k = el('div', 'key');
    k.appendChild(el('i')).style.background = colors[i] || C.surface3;
    k.appendChild(document.createTextNode(lab));
    lg.appendChild(k);
  });
  card.appendChild(lg);

  const done = countHabit(hb, byDate, yStart, yEnd);
  const note = el('div', 'goalnote');
  note.innerHTML = `<b style="color:${C.ink}">${done.days}</b> day${done.days === 1 ? '' : 's'} · longest streak <b style="color:${C.ink}">${done.streak}</b>`;
  card.appendChild(note);
  return card;
}

function habitColor(hb, r) {
  if (hb.status) {
    if (r.balance == null) return C.surface3;
    const [lo, hi] = META.targets.deficit_band;
    if (r.balance <= -lo && r.balance >= -hi) return C.good;
    if (r.balance > 0) return C.critical;
    return C.warning;
  }
  const v = hb.value(r);
  if (hb.critical && hb.critical(v)) return C.critical;
  if (!v) return C.surface3;
  let idx = 0;
  hb.steps.forEach((s, i) => { if (v >= s) idx = i; });
  return hb.ramp[idx];
}

function countHabit(hb, byDate, yStart, yEnd) {
  let days = 0, streak = 0, run = 0;
  for (let d = yStart; d <= yEnd; d = addDays(d, 1)) {
    const r = byDate[d];
    const hit = r && (hb.status ? r.balance != null && r.balance < 0 : hb.value(r) > 0);
    if (hit) { days++; run++; streak = Math.max(streak, run); } else if (d <= STATE.anchor) run = 0;
  }
  return { days, streak };
}

function renderHabitStats(byDate) {
  const host = $('#habit-stats'); host.innerHTML = '';
  const cliffs = D.baseline.cliffs || [];
  const c2026 = cliffs.find(c => c.year === '2026');
  const c2024 = cliffs.find(c => c.year === '2024');

  const card1 = el('div', 'card');
  card1.appendChild(el('h3', null, 'The line to beat'));
  card1.appendChild(el('p', 'sub', 'Every previous attempt started in January and stopped within weeks.'));
  const kv = el('div', 'kv');
  cliffs.filter(c => c.jan_sessions > 0).forEach(c => {
    kv.appendChild(el('div', 'row', `<span>${c.year}</span><b>${c.sessions} sessions · stopped ${fmtDate(c.last)}</b>`));
  });
  const sessions2027 = D.daily.filter(r => r.run_min || r.strength_min).length;
  kv.appendChild(el('div', 'row', `<span style="color:${C.run}">2027</span><b style="color:${C.ink}">${sessions2027} session${sessions2027 === 1 ? '' : 's'} so far</b>`));
  card1.appendChild(kv);
  host.appendChild(card1);

  const card2 = el('div', 'card');
  card2.appendChild(el('h3', null, 'This week'));
  card2.appendChild(el('p', 'sub', 'Target is 3 runs and 3 gym sessions.'));
  const last7 = inRange(D.daily, { start: addDays(STATE.anchor, -6), end: STATE.anchor });
  const kv2 = el('div', 'kv');
  kv2.appendChild(el('div', 'row', `<span>Runs</span><b>${last7.filter(r => r.run_min).length} / ${META.targets.runs_per_week}</b>`));
  kv2.appendChild(el('div', 'row', `<span>Gym</span><b>${last7.filter(r => r.strength_min).length} / ${META.targets.strength_per_week}</b>`));
  kv2.appendChild(el('div', 'row', `<span>Nights at 7 h+</span><b>${last7.filter(r => r.sleep >= META.targets.sleep_min).length} / 7</b>`));
  kv2.appendChild(el('div', 'row', `<span>Days logged</span><b>${last7.filter(r => r.kcal_in).length} / 7</b>`));
  card2.appendChild(kv2);
  host.appendChild(card2);

  const card3 = el('div', 'card');
  card3.appendChild(el('h3', null, 'Coverage'));
  card3.appendChild(el('p', 'sub', 'The dashboard is only as honest as the days it has.'));
  const total = D.daily.length || 1;
  const kv3 = el('div', 'kv');
  [['Steps (phone)', D.daily.filter(r => r.steps).length],
   ['Sleep (watch)', D.daily.filter(r => r.sleep).length],
   ['Food logged', D.daily.filter(r => r.kcal_in).length],
   ['Weigh-ins', D.daily.filter(r => r.weight).length]].forEach(([k, v]) => {
    kv3.appendChild(el('div', 'row', `<span>${k}</span><b>${v} / ${total} days</b>`));
  });
  card3.appendChild(kv3);
  host.appendChild(card3);
}

/* ------------------------------------------------------------------ stamina */

function renderStamina() {
  const { start, end } = rangeDates();
  const runs = D.workouts.filter(w => w.type === 'Running' && w.d >= start && w.d <= end);
  const allRuns = D.workouts.filter(w => w.type === 'Running');
  const T = META.targets;

  const host = $('#stamina-tiles'); host.innerHTML = '';
  const efs = allRuns.map(w => w.ef).filter(v => v != null);
  const curEF = efs.length ? mean(efs.slice(-3)) : null;
  tile(host, {
    title: 'Efficiency factor', accent: C.run, accentValue: true,
    value: curEF == null ? '—' : num(curEF, 3),
    note: `baseline ${T.ef_start} · target ${T.ef}`,
    spark: efs,
    goal: curEF == null ? null : { pct: (curEF - T.ef_start) / (T.ef - T.ef_start), label: `${num(clamp((curEF - T.ef_start) / (T.ef - T.ef_start), 0, 1) * 100, 0)}% of the way to ${T.ef}` },
  });

  const longest = Math.max(0, ...allRuns.map(w => w.km || 0));
  tile(host, {
    title: 'Longest run', accent: C.run,
    value: longest ? num(longest, 2) : '—', unit: 'km',
    note: `personal best before 2027 was ${num(D.baseline.pb.longest_km, 2)} km`,
    goal: { pct: longest / T.longest_run_km, label: `${num(T.longest_run_km, 0)} km is the season target` },
  });

  const vo2 = pick(D.daily, 'vo2max');
  const v = vo2.length ? vo2[vo2.length - 1] : null;
  tile(host, {
    title: 'VO₂max', accent: C.run,
    value: v == null ? '—' : num(v, 1), unit: 'mL/kg/min',
    note: `your best ever is ${num(D.baseline.pb.vo2max, 1)} · target ${T.vo2max}`,
    spark: vo2,
    goal: v == null ? null : { pct: clamp((v - 34) / (T.vo2max - 34), 0, 1), label: `needs an outdoor run with the watch on` },
  });

  const zs = zoneShare(runs);
  tile(host, {
    title: 'Easy running', accent: C.run,
    value: zs.total ? num(zs.easy * 100, 0) : '—', unit: '%',
    note: zs.total ? 'share of run minutes in Z1–Z2' : 'no runs with heart rate in this period',
    goal: { pct: zs.easy / T.z2_share, label: `target ${num(T.z2_share * 100, 0)}% — easy running builds the engine` },
  });

  // EF over time
  const efRows = allRuns.filter(w => w.ef != null).map(w => ({ d: w.d, ef: w.ef, pace: w.pace, hr: w.hr, km: w.km }));
  lineChart($('#ef-chart'), {
    rows: efRows, series: [{ key: 'ef', label: 'Efficiency factor', color: C.run }],
    target: T.ef, targetLabel: `target ${T.ef}`, dp: 3, accent: C.run,
    band: { lo: T.ef_start * 0.97, hi: T.ef_start * 1.03, mid: T.ef_start }, bandLabel: 'Jan 2026 baseline',
    extra: r => `<div class="tr"><span>Pace</span><b>${num(r.pace, 2)} min/km</b></div><div class="tr"><span>Avg HR</span><b>${num(r.hr, 0)} bpm</b></div>`,
    emptyMsg: 'No qualifying runs yet. A run of 8 minutes and 800 m with the watch on will start this chart.',
  });
  buildTable('ef-table', ['Date', 'km', 'Pace', 'Avg HR', 'EF'],
    efRows.map(r => [r.d, num(r.km, 2), num(r.pace, 2), num(r.hr, 0), num(r.ef, 3)]));

  renderLoad(allRuns);
  renderZones(runs);
  renderQuarters();
  renderRunLog(runs);
}

function renderLoad(runs) {
  const host = $('#load-chart');
  if (!runs.length) return empty(host, 'Load tracking starts with your first run.');
  const byDate = {}; runs.forEach(w => byDate[w.d] = (byDate[w.d] || 0) + (w.km || 0));
  const rows = [];
  for (let d = META.season_start; d <= STATE.anchor; d = addDays(d, 1)) {
    let a = 0, c = 0;
    for (let i = 0; i < 28; i++) { const v = byDate[addDays(d, -i)] || 0; c += v; if (i < 7) a += v; }
    // Only days inside a 28-day shadow of actual running: a long tail of zeroes
    // after the last run is a flat line that says nothing.
    if (c > 0) rows.push({ d, week_km: +a.toFixed(2), acwr: +(a / (c / 4)).toFixed(2) });
  }
  if (!rows.length) return empty(host, 'Load tracking starts with your first run.');
  lineChart(host, {
    rows, series: [{ key: 'acwr', label: 'Acute : chronic load', color: C.run }],
    target: 1.3, targetLabel: 'ramp ceiling 1.3', targetColor: C.warning, dp: 2, zero: true,
    extra: r => `<div class="tr"><span>Last 7 days</span><b>${num(r.week_km, 1)} km</b></div>`,
    emptyMsg: 'Needs four weeks of running before the ratio means anything.',
  });
  buildTable('load-table', ['Date', '7-day km', 'ACWR'], rows.filter(r => r.acwr != null).map(r => [r.d, num(r.week_km, 2), num(r.acwr, 2)]));
}

function renderZones(runs) {
  const zs = zoneShare(runs);
  const segs = META.zones.map((z, i) => ({
    label: `${z.z} ${z.lo}–${z.hi}`, color: ZONE_RAMP[i], v: zs.acc[z.z] || 0,
  }));
  propBar($('#zone-chart'), segs, { emptyMsg: 'No runs with heart rate in this period.' });
  buildTable('zone-table', ['Zone', 'bpm', 'Minutes', 'Share'],
    segs.map((s, i) => [META.zones[i].z, `${META.zones[i].lo}–${META.zones[i].hi}`, num(s.v, 1), zs.total ? num(s.v / zs.total * 100, 1) + '%' : '—']));
}

function renderQuarters() {
  const host = $('#quarters'); host.innerHTML = '';
  const q = Math.floor((new Date(dnum(STATE.anchor)).getUTCMonth()) / 3);
  META.quarterly.forEach((r, i) => {
    const n = el('div', 'q' + (i === q ? ' now' : ''));
    n.appendChild(el('div', 'qn', r.q));
    n.appendChild(el('div', 'qt', `<b>${r.longest_km} km</b> continuous · EF <b>${r.ef}</b> · VO₂ <b>${r.vo2max}</b>`));
    n.appendChild(el('div', 'qt', `${Math.round(r.z2 * 100)}% easy`));
    host.appendChild(n);
  });
}

function renderRunLog(runs) {
  const host = $('#run-log');
  if (!runs.length) return empty(host, 'No runs in this period.');
  host.innerHTML = '';
  const t = el('table');
  t.innerHTML = '<thead><tr><th>Date</th><th>Time</th><th>km</th><th>Pace</th><th>Avg HR</th><th>Max HR</th><th>EF</th><th>Drift</th><th>Easy share</th></tr></thead>';
  const tb = el('tbody');
  runs.slice().reverse().forEach(w => {
    const easy = w.zones ? ((w.zones.Z1 || 0) + (w.zones.Z2 || 0)) * 100 : null;
    const driftCls = w.drift == null ? '' : w.drift < 5 ? C.good : w.drift < 10 ? C.warning : C.critical;
    tb.appendChild(el('tr', null,
      `<td>${fmtDate(w.d)}</td><td>${w.t}</td><td>${num(w.km, 2)}</td><td>${num(w.pace, 2)}</td>` +
      `<td>${num(w.hr, 0)}</td><td>${num(w.hr_max, 0)}</td><td>${w.ef == null ? '—' : num(w.ef, 3)}</td>` +
      `<td style="color:${driftCls || C.ink2}">${w.drift == null ? '—' : num(w.drift, 1) + '%'}</td>` +
      `<td>${easy == null ? '—' : num(easy, 0) + '%'}</td>`));
  });
  t.appendChild(tb); host.appendChild(t);
}

/* ------------------------------------------------------------------ body */

function renderBody() {
  const { start, end } = rangeDates();
  const T = META.targets;
  const host = $('#body-tiles'); host.innerHTML = '';
  const bodyRows = D.body;
  const latest = bodyRows.length ? bodyRows[bodyRows.length - 1] : null;
  const prevRow = inRange(bodyRows, prevDates()).slice(-1)[0];

  tile(host, {
    title: 'Fat mass', accent: C.body, accentValue: true,
    value: latest ? num(latest.fat, 1) : '—', unit: 'kg',
    delta: delta(latest?.fat, prevRow?.fat, { invert: true, dp: 1, unit: ' kg' }),
    goal: latest ? { pct: (T.fat_mass_start - latest.fat) / (T.fat_mass_start - T.fat_mass_kg), label: `target ${T.fat_mass_kg} kg by December` } : null,
  });
  tile(host, {
    title: 'Lean mass', accent: C.body,
    value: latest ? num(latest.lean, 1) : '—', unit: 'kg',
    delta: delta(latest?.lean, prevRow?.lean, { dp: 1, unit: ' kg' }),
    goal: latest ? { pct: clamp(latest.lean / T.lean_floor_kg, 0, 1), label: `floor is ${T.lean_floor_kg} kg — protect this` } : null,
  });
  tile(host, {
    title: 'Body fat', accent: C.body,
    value: latest ? num(latest.bodyfat, 1) : '—', unit: '%',
    note: `target under ${T.body_fat_pct}% · bioimpedance reads in whole percents`,
  });
  tile(host, {
    title: 'Weight', accent: C.body,
    value: latest ? num(latest.weight, 1) : '—', unit: 'kg',
    note: 'an output, not a target',
    spark: pick(bodyRows, 'weight'),
  });

  smallMultiples($('#body-chart'), {
    rows: bodyRows,
    panels: [
      { key: 'fat', label: 'Fat mass (kg) — drive this down', color: C.body, target: T.fat_mass_kg, targetLabel: `target ${T.fat_mass_kg}` },
      { key: 'lean', label: 'Lean mass (kg) — hold this up', color: C.fuel, target: T.lean_floor_kg, targetLabel: `floor ${T.lean_floor_kg}`, targetColor: C.warning },
    ],
    emptyMsg: 'Step on the ActivX scale to start this chart.',
  });
  buildTable('body-table', ['Date', 'Weight kg', 'Fat %', 'Fat kg', 'Lean kg'],
    bodyRows.map(r => [r.d, num(r.weight, 1), num(r.bodyfat, 1), num(r.fat, 2), num(r.lean, 2)]));

  const wb = D.baseline.bands.weight;
  lineChart($('#weight-chart'), {
    rows: bodyRows, series: [{ key: 'weight', label: 'Weight', color: C.body }],
    dp: 1, accent: C.body, band: wb ? { lo: wb.p25, hi: wb.p75, mid: wb.p50 } : null,
    emptyMsg: 'No weigh-ins yet this season.',
  });
  buildTable('weight-table', ['Date', 'Weight kg', 'BMI'], bodyRows.map(r => [r.d, num(r.weight, 1), r.bmi ?? '—']));

  renderMuscles(start, end);
  renderStrengthLog(start, end);
}

function renderMuscles(start, end) {
  const sessions = D.workouts.filter(w => w.d >= start && w.d <= end && w.muscles && w.muscles.length);
  const manual = D.strength_manual.filter(m => m.d >= start && m.d <= end);
  const load = {};
  sessions.forEach(w => w.muscles.forEach(m => load[m] = (load[m] || 0) + w.min));
  manual.forEach(m => m.muscles.forEach(g => load[g] = (load[g] || 0) + m.volume / 100));

  const host = $('#muscle-map'); host.innerHTML = '';
  const max = Math.max(1, ...Object.values(load));
  const shade = g => {
    const v = load[g] || 0;
    if (!v) return '#252932';
    const i = clamp(Math.floor(v / max * RAMP.body.length), 0, RAMP.body.length - 1);
    return RAMP.body[i];
  };

  const wrap = el('div', 'bodymap');
  [['Front', BODY_FRONT], ['Back', BODY_BACK]].forEach(([name, parts]) => {
    const fig = el('figure');
    const svg = S('svg', { viewBox: '0 0 200 460', role: 'img', 'aria-label': `${name} muscle map` }, fig);
    parts.forEach(p => {
      const node = S('path', { d: p.d, class: p.g ? 'muscle' : 'inert', fill: p.g ? shade(p.g) : undefined }, svg);
      if (p.g) {
        node.addEventListener('mouseenter', ev => {
          const b = ev.target.getBoundingClientRect();
          showTip(b.left + b.width / 2, b.top, `<div class="tt">${p.g}</div><div class="tr"><span>Load</span><b>${load[p.g] ? num(load[p.g], 0) + ' min' : 'untrained'}</b></div>`);
        });
        node.addEventListener('mouseleave', hideTip);
      }
    });
    fig.appendChild(el('figcaption', null, name));
    wrap.appendChild(fig);
  });
  host.appendChild(wrap);

  const lg = el('div', 'muscle-legend');
  lg.appendChild(el('span', null, 'untrained'));
  const ramp = el('div', 'ramp');
  ['#252932', ...RAMP.body].forEach(c => ramp.appendChild(el('i')).style.background = c);
  lg.appendChild(ramp);
  lg.appendChild(el('span', null, 'most work'));
  host.appendChild(lg);

  if (!sessions.length && !manual.length) {
    host.appendChild(el('p', 'sub', 'No labelled strength sessions in this period. Name your Bevel routine after the muscle groups and the map fills itself.'));
  }
}

function renderStrengthLog(start, end) {
  const host = $('#strength-log');
  const sessions = D.workouts.filter(w => w.d >= start && w.d <= end && (w.type.includes('Strength') || w.type.includes('Core')));
  if (!sessions.length) return empty(host, 'No strength sessions in this period.');
  host.innerHTML = '';
  const t = el('table');
  t.innerHTML = '<thead><tr><th>Date</th><th>Routine</th><th>Min</th><th>Avg HR</th><th>kcal</th><th>Groups</th></tr></thead>';
  const tb = el('tbody');
  sessions.slice().reverse().forEach(w => {
    tb.appendChild(el('tr', null,
      `<td>${fmtDate(w.d)}</td><td style="text-align:left">${w.brand || '—'}</td><td>${num(w.min, 0)}</td>` +
      `<td>${num(w.hr, 0)}</td><td>${num(w.kcal, 0)}</td><td style="text-align:left">${(w.muscles || []).join(', ') || '—'}</td>`));
  });
  t.appendChild(tb); host.appendChild(t);
}

/* ------------------------------------------------------------------ fuel */

function renderFuel() {
  const { start, end } = rangeDates();
  const byDate = {}; D.daily.forEach(r => byDate[r.d] = r);
  const rows = join(start, end, byDate);
  const cur = inRange(D.daily, { start, end }).filter(r => r.kcal_in != null);
  const prev = inRange(D.daily, prevDates()).filter(r => r.kcal_in != null);
  const T = META.targets;

  const host = $('#fuel-tiles'); host.innerHTML = '';
  const avgIn = mean(pick(cur, 'kcal_in'));
  const avgBal = mean(pick(cur, 'balance'));
  tile(host, {
    title: 'Average intake', accent: C.fuel, accentValue: true,
    value: avgIn == null ? '—' : num(avgIn, 0), unit: 'kcal',
    delta: delta(avgIn, mean(pick(prev, 'kcal_in')), { dp: 0, unit: ' kcal' }),
    spark: pick(cur, 'kcal_in'),
  });
  tile(host, {
    title: 'Energy balance', accent: C.fuel,
    value: avgBal == null ? '—' : (avgBal > 0 ? '+' : '−') + num(Math.abs(avgBal), 0), unit: 'kcal/day',
    note: avgBal == null ? 'log a day to see this' : avgBal < -T.deficit_band[1] ? '⚠ steeper than planned' : avgBal < -T.deficit_band[0] ? '✓ inside the target band' : avgBal < 0 ? 'mild deficit' : '⚠ surplus',
    goal: { pct: clamp(-(avgBal || 0) / T.deficit_kcal, 0, 1), label: `target −${T.deficit_kcal} kcal/day` },
  });
  const avgP = mean(pick(cur, 'protein'));
  tile(host, {
    title: 'Protein', accent: C.fuel,
    value: avgP == null ? '—' : num(avgP, 0), unit: 'g/day',
    note: `target ${T.protein_g} g — this is what protects lean mass`,
    spark: pick(cur, 'protein'),
    goal: { pct: clamp((avgP || 0) / T.protein_g, 0, 1), label: `${num(clamp((avgP || 0) / T.protein_g, 0, 1) * 100, 0)}% of target` },
  });
  const avgF = mean(pick(cur, 'fiber'));
  tile(host, {
    title: 'Fiber', accent: C.fuel,
    value: avgF == null ? '—' : num(avgF, 0), unit: 'g/day',
    note: `target ${T.fiber_g} g`,
    spark: pick(cur, 'fiber'),
    goal: { pct: clamp((avgF || 0) / T.fiber_g, 0, 1), label: `${num(clamp((avgF || 0) / T.fiber_g, 0, 1) * 100, 0)}% of target` },
  });

  barChart($('#balance-chart'), {
    rows, key: 'balance', label: 'Balance', color: C.fuel,
    colorOf: v => v > 0 ? C.critical : (v <= -T.deficit_band[0] && v >= -T.deficit_band[1]) ? C.good : C.warning,
    target: -T.deficit_kcal, targetLabel: `target −${T.deficit_kcal}`, targetColor: C.good,
    extra: r => `<div class="tr"><span>Eaten</span><b>${num(r.kcal_in, 0)} kcal</b></div><div class="tr"><span>Burned (est.)</span><b>${num(r.tdee, 0)} kcal</b></div>`,
    emptyMsg: 'Log a day in Bevel and this fills in.',
  });
  buildTable('balance-table', ['Date', 'In', 'Out (est.)', 'Balance'],
    cur.map(r => [r.d, num(r.kcal_in, 0), num(r.tdee, 0), num(r.balance, 0)]));

  stackedBars($('#macro-chart'), {
    rows, keys: [
      { key: 'protein', label: 'Protein', color: C.run },
      { key: 'carbs', label: 'Carbs', color: C.body },
      { key: 'fat_g', label: 'Fat', color: C.fuel },
    ], dp: 0, emptyMsg: 'No macros logged in this period.',
  });
  buildTable('macro-table', ['Date', 'Protein g', 'Carbs g', 'Fat g', 'kcal'],
    cur.map(r => [r.d, num(r.protein, 1), num(r.carbs, 1), num(r.fat_g, 1), num(r.kcal_in, 0)]));

  renderMicros(start, end);
  renderWindow(start, end);
  renderTdee();
}

function renderMicros(start, end) {
  const host = $('#micro-grid');
  const cur = D.nutrition.filter(n => n.d >= start && n.d <= end);
  const p = prevDates();
  const prev = D.nutrition.filter(n => n.d >= p.start && n.d <= p.end);
  if (!cur.length) return empty(host, 'No food logged in this period. Bevel carries 29 micronutrients — they appear here the day you log.');
  host.innerHTML = '';

  const tableRows = [];
  META.micros.forEach(m => {
    const vals = cur.map(n => n[m.key]).filter(v => v != null);
    if (!vals.length) return;
    // Median, not mean: one mis-scaled entry in a food database (a 100 g
    // calcium item, say) drags an average into nonsense. The median shrugs.
    const typical = medianOf(vals);
    const prevVals = prev.map(n => n[m.key]).filter(v => v != null);
    const prevTypical = prevVals.length ? medianOf(prevVals) : null;

    const isLimit = !m.rda && m.ceiling;
    const ratio = m.rda ? typical / m.rda : (m.ceiling ? typical / m.ceiling : null);

    let label = 'on track', color = C.good;
    if (m.ceiling && typical > m.ceiling) { label = 'over the limit'; color = C.critical; }
    else if (isLimit) { label = ratio > 0.8 ? 'near the limit' : 'within limit'; color = ratio > 0.8 ? C.warning : C.good; }
    else if (m.rda && ratio < 0.5) { label = 'well under'; color = C.critical; }
    else if (m.rda && ratio < 0.85) { label = 'under'; color = C.warning; }
    else if (!m.rda && !m.ceiling) { label = 'no reference'; color = C.muted; }

    let trend = '', trendTxt = 'no prior period';
    if (prevTypical != null && prevTypical > 0) {
      const ch = (typical - prevTypical) / prevTypical * 100;
      const better = isLimit ? ch < 0 : ch > 0;
      trend = Math.abs(ch) < 3 ? '<span class="flat">— steady</span>'
        : `<span class="${better ? 'up' : 'down'}">${ch > 0 ? '▲' : '▼'} ${num(Math.abs(ch), 0)}%</span>`;
      trendTxt = `${ch > 0 ? '+' : ''}${num(ch, 0)}%`;
    }

    const refText = m.rda ? `${num(clamp(ratio * 100, 0, 999), 0)}% RDA`
      : m.ceiling ? `${num(ratio * 100, 0)}% of limit` : '';

    const card = el('div', 'micro');
    card.style.setProperty('--mc', color);
    card.innerHTML =
      `<div class="n">${m.label}</div>` +
      `<div class="v">${num(typical, typical < 10 ? 1 : 0)}<small> ${m.unit}</small></div>` +
      `<div class="bar"><i style="width:${clamp((ratio || 0) * 100, 0, 100)}%"></i></div>` +
      `<div class="pct"><span title="${label}">${refText}</span>${trend}</div>`;
    host.appendChild(card);
    tableRows.push([m.label, num(typical, 2) + ' ' + m.unit, m.rda ?? '—', m.ceiling ?? '—', label, trendTxt]);
  });

  buildTable('micro-table', ['Nutrient', 'Typical day', 'RDA', 'Ceiling', 'Status', 'vs previous'], tableRows);
}

function renderWindow(start, end) {
  const host = $('#window-chart');
  const rows = D.nutrition.filter(n => n.d >= start && n.d <= end && n.window_h != null)
    .map(n => ({ d: n.d, window_h: n.window_h, first: n.first_meal, last: n.last_meal }));
  lineChart(host, {
    rows, series: [{ key: 'window_h', label: 'Eating window', color: C.fuel }],
    dp: 1, zero: true, target: 12, targetLabel: '12 h', targetColor: C.warning,
    extra: r => `<div class="tr"><span>First → last</span><b>${r.first} → ${r.last}</b></div>`,
    emptyMsg: 'Needs at least two logged items in a day.',
  });
}

function renderTdee() {
  const host = $('#tdee-chart');
  const rows = D.tdee.filter(r => r.d >= META.season_start);
  if (!rows.length) {
    return empty(host, 'Needs about three weeks of daily logging plus three weigh-ins. Until then the dashboard uses a formula estimate.');
  }
  lineChart(host, {
    rows, series: [{ key: 'tdee', label: 'Calibrated burn', color: C.fuel }],
    dp: 0, extra: r => `<div class="tr"><span>Built from</span><b>${r.n} logged days, ${r.weighins} weigh-ins</b></div>`,
  });
}

/* ------------------------------------------------------------------ recovery */

function renderRecovery() {
  const { start, end } = rangeDates();
  const byDate = {}; D.daily.forEach(r => byDate[r.d] = r);
  const rows = join(start, end, byDate);
  const cur = inRange(D.daily, { start, end });
  const prev = inRange(D.daily, prevDates());
  const T = META.targets;
  const B = D.baseline.bands;

  const host = $('#sleep-tiles'); host.innerHTML = '';
  const sl = pick(cur, 'sleep');
  tile(host, {
    title: 'Average sleep', accent: C.sleep, accentValue: true,
    value: sl.length ? hm(mean(sl)) : '—',
    delta: delta(mean(sl), mean(pick(prev, 'sleep')), { dp: 0, unit: ' min' }),
    spark: sl,
    goal: sl.length ? { pct: mean(sl) / T.sleep_min, label: `target 7 h — you are ${Math.abs(Math.round(mean(sl) - T.sleep_min))} min ${mean(sl) >= T.sleep_min ? 'over' : 'short'}` } : null,
  });
  const debt = sl.length ? sum(sl.map(v => Math.min(0, v - T.sleep_min))) : null;
  tile(host, {
    title: 'Sleep debt', accent: C.sleep,
    value: debt == null ? '—' : num(Math.abs(debt) / 60, 1), unit: 'h',
    note: `accumulated shortfall against 7 h over ${sl.length} night${sl.length === 1 ? '' : 's'}`,
  });
  const shr = pick(cur, 'sleep_hr');
  tile(host, {
    title: 'Sleeping HR', accent: C.sleep,
    value: shr.length ? num(mean(shr), 0) : '—', unit: 'bpm',
    delta: delta(mean(shr), mean(pick(prev, 'sleep_hr')), { invert: true, dp: 0, unit: ' bpm' }),
    note: B.sleep_hr ? `your 2023–26 median was ${num(B.sleep_hr.p50, 0)}` : '',
    spark: shr,
  });
  const hrv = pick(cur, 'hrv');
  tile(host, {
    title: 'HRV', accent: C.sleep,
    value: hrv.length ? num(mean(hrv), 0) : '—', unit: 'ms',
    delta: delta(mean(hrv), mean(pick(prev, 'hrv')), { dp: 0, unit: ' ms' }),
    note: B.hrv ? `your 2023–26 median was ${num(B.hrv.p50, 0)}` : '',
    spark: hrv,
  });

  lineChart($('#sleep-chart'), {
    rows, series: [{ key: 'sleep', label: 'Asleep', color: C.sleep }],
    accent: C.sleep, target: T.sleep_min, targetLabel: '7 h target',
    band: B.sleep ? { lo: B.sleep.p25, hi: B.sleep.p75, mid: B.sleep.p50 } : null,
    fmt: v => hm(v), yFmt: v => (v / 60).toFixed(0) + 'h',
    extra: r => r.bed ? `<div class="tr"><span>Bed → up</span><b>${r.bed} → ${r.wake}</b></div>` : '',
    emptyMsg: 'Wear the watch overnight and this fills in.',
  });
  buildTable('sleep-table', ['Night', 'Asleep', 'Deep', 'REM', 'Bed', 'Up'],
    cur.filter(r => r.sleep).map(r => [r.d, hm(r.sleep), hm(r.sleep_deep), hm(r.sleep_rem), r.bed, r.wake]));

  stackedBars($('#stage-chart'), {
    rows, keys: [
      { key: 'sleep_deep', label: 'Deep', color: STAGE.deep },
      { key: 'sleep_rem', label: 'REM', color: STAGE.rem },
      { key: 'sleep_core', label: 'Core', color: STAGE.core },
      { key: 'sleep_awake', label: 'Awake', color: STAGE.awake },
    ], fmt: v => hm(v), yFmt: v => (v / 60).toFixed(0) + 'h',
    emptyMsg: 'No staged sleep in this period.',
  });
  buildTable('stage-table', ['Night', 'Deep', 'REM', 'Core', 'Awake'],
    cur.filter(r => r.sleep).map(r => [r.d, hm(r.sleep_deep), hm(r.sleep_rem), hm(r.sleep_core), hm(r.sleep_awake)]));

  lineChart($('#shr-chart'), {
    rows, series: [{ key: 'sleep_hr', label: 'Sleeping HR', color: C.sleep }],
    accent: C.sleep, height: 180, dp: 0,
    band: B.sleep_hr ? { lo: B.sleep_hr.p25, hi: B.sleep_hr.p75, mid: B.sleep_hr.p50 } : null,
    emptyMsg: 'No overnight heart rate in this period.',
  });
  lineChart($('#hrv-chart'), {
    rows, series: [{ key: 'hrv', label: 'HRV (SDNN)', color: C.sleep }],
    accent: C.sleep, height: 180, dp: 0,
    band: B.hrv ? { lo: B.hrv.p25, hi: B.hrv.p75, mid: B.hrv.p50 } : null,
    emptyMsg: 'No overnight HRV in this period.',
  });
  renderClock(cur);
}

function renderClock(rows) {
  const host = $('#clock-chart');
  const nights = rows.filter(r => r.bed && r.wake);
  if (!nights.length) return empty(host, 'No bed and wake times in this period.');
  const { svg, w, h } = frame(host, 180);
  const pad = { l: 36, r: 12, t: 12, b: 26 };
  const toH = t => { const [a, b] = t.split(':').map(Number); return a + b / 60; };
  // 20:00 → 12:00 axis so a midnight bedtime doesn't wrap, and time runs
  // downward so each bar hangs through the night the way a night feels.
  const norm = v => v < 14 ? v + 24 : v;
  const y0 = 20, y1 = 36;
  const X = i => pad.l + (nights.length < 2 ? (w - pad.l - pad.r) / 2 : i / (nights.length - 1) * (w - pad.l - pad.r));
  const Y = v => pad.t + (v - y0) / (y1 - y0) * (h - pad.t - pad.b);

  for (let t = 20; t <= 36; t += 4) {
    S('line', { x1: pad.l, x2: w - pad.r, y1: Y(t), y2: Y(t), stroke: C.grid, 'stroke-width': 1 }, svg);
    S('text', { x: pad.l - 6, y: Y(t) + 3.5, 'text-anchor': 'end', fill: C.muted, 'font-size': 10 }, svg)
      .textContent = String(t % 24).padStart(2, '0') + ':00';
  }
  nights.forEach((r, i) => {
    // An unusually early night (bed before 20:00) would otherwise draw outside the plot.
    const a = clamp(norm(toH(r.bed)), y0, y1), b = clamp(norm(toH(r.wake)), y0, y1);
    const x = X(i);
    S('line', { x1: x, x2: x, y1: Y(a), y2: Y(b), stroke: C.sleep, 'stroke-width': Math.max(3, Math.min(14, (w - pad.l - pad.r) / nights.length - 3)), 'stroke-linecap': 'round', opacity: 0.85 }, svg);
    const hit = S('rect', { x: x - 8, y: pad.t, width: 16, height: h - pad.t - pad.b, fill: 'transparent' }, svg);
    hit.addEventListener('mouseenter', ev => showTip(ev.clientX, svg.getBoundingClientRect().top + pad.t,
      `<div class="tt">${fmtDate(r.d)}</div><div class="tr"><span>Bed</span><b>${r.bed}</b></div><div class="tr"><span>Up</span><b>${r.wake}</b></div><div class="tr"><span>Asleep</span><b>${hm(r.sleep)}</b></div>`));
    hit.addEventListener('mouseleave', hideTip);
  });
  // Caption lives under the plot, not across the bars.
  host.appendChild(el('div', 'goalnote',
    `${nights.length} night${nights.length === 1 ? '' : 's'} · median bed <b style="color:${C.ink}">${medianTime(nights.map(n => norm(toH(n.bed))))}</b>, up <b style="color:${C.ink}">${medianTime(nights.map(n => norm(toH(n.wake))))}</b>`));
}

function medianTime(hours) {
  const m = medianOf(hours) % 24;
  return `${String(Math.floor(m)).padStart(2, '0')}:${String(Math.round((m % 1) * 60)).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ banner */

function renderBanner() {
  const host = $('#banner'); host.innerHTML = '';
  const days = D.daily.length;
  const msgs = [];
  if (days < 14) {
    msgs.push(`<b>${days} day${days === 1 ? '' : 's'} into the season.</b> Most panels need a week or two before they say anything useful. The faint bands are your 2023–26 baseline, shown so you can see where you are starting from.`);
  }
  const noWatch = D.daily.filter(r => !r.sleep).length;
  if (days >= 7 && noWatch / days > 0.3) {
    msgs.push(`<b>${noWatch} of ${days} nights have no watch data.</b> Sleep, HRV and sleeping heart rate all go dark on those nights.`);
  }
  if (!msgs.length) return;
  msgs.forEach(m => host.appendChild(el('div', 'banner', m)));
}

/* ==================================================================
   Body map geometry — built from the muscle groups themselves, so the
   silhouette and the data layer are the same shapes.
   ================================================================== */

const BODY_FRONT = [
  { d: 'M100,12 C112,12 119,22 119,34 C119,47 112,57 100,57 C88,57 81,47 81,34 C81,22 88,12 100,12 Z' },
  { d: 'M91,54 L91,70 L109,70 L109,54 Z' },
  { g: 'traps', d: 'M79,71 Q100,62 121,71 L117,82 Q100,75 83,82 Z' },
  { g: 'shoulders', d: 'M77,75 Q62,77 58,93 Q56,107 65,111 Q75,105 79,87 Z' },
  { g: 'shoulders', d: 'M123,75 Q138,77 142,93 Q144,107 135,111 Q125,105 121,87 Z' },
  { g: 'chest', d: 'M81,83 Q95,78 99,81 L99,119 Q83,121 75,109 Q74,93 81,83 Z' },
  { g: 'chest', d: 'M119,83 Q105,78 101,81 L101,119 Q117,121 125,109 Q126,93 119,83 Z' },
  { g: 'abs', d: 'M85,123 L115,123 L113,183 Q100,191 87,183 Z' },
  { g: 'obliques', d: 'M77,119 Q73,151 83,185 L87,183 L85,123 Z' },
  { g: 'obliques', d: 'M123,119 Q127,151 117,185 L113,183 L115,123 Z' },
  { g: 'biceps', d: 'M59,97 L71,105 L67,147 L53,143 Z' },
  { g: 'biceps', d: 'M141,97 L129,105 L133,147 L147,143 Z' },
  { g: 'forearms', d: 'M53,145 L67,149 L63,197 L47,193 Z' },
  { g: 'forearms', d: 'M147,145 L133,149 L137,197 L153,193 Z' },
  { d: 'M46,195 Q55,192 64,196 Q66,212 55,215 Q45,212 46,195 Z' },
  { d: 'M154,195 Q145,192 136,196 Q134,212 145,215 Q155,212 154,195 Z' },
  { d: 'M80,186 Q100,197 120,186 L123,214 L77,214 Z' },
  { g: 'quads', d: 'M78,216 Q88,211 99,216 L97,301 Q86,307 76,300 Z' },
  { g: 'quads', d: 'M122,216 Q112,211 101,216 L103,301 Q114,307 124,300 Z' },
  { d: 'M76,303 Q87,299 97,303 L97,313 Q86,317 76,313 Z' },
  { d: 'M124,303 Q113,299 103,303 L103,313 Q114,317 124,313 Z' },
  { g: 'calves', d: 'M78,315 Q87,311 96,315 L93,383 Q86,388 81,383 Z' },
  { g: 'calves', d: 'M122,315 Q113,311 104,315 L107,383 Q114,388 119,383 Z' },
  { d: 'M80,385 L93,385 L95,412 Q86,417 79,412 Z' },
  { d: 'M120,385 L107,385 L105,412 Q114,417 121,412 Z' },
  { d: 'M78,412 Q87,418 96,414 L97,428 L76,428 Z' },
  { d: 'M122,412 Q113,418 104,414 L103,428 L124,428 Z' },
];

const BODY_BACK = [
  { d: 'M100,12 C112,12 119,22 119,34 C119,47 112,57 100,57 C88,57 81,47 81,34 C81,22 88,12 100,12 Z' },
  { d: 'M91,54 L91,70 L109,70 L109,54 Z' },
  { g: 'traps', d: 'M79,70 Q100,61 121,70 L117,115 Q100,126 83,115 Z' },
  { g: 'shoulders', d: 'M77,75 Q62,77 58,93 Q56,107 65,111 Q75,105 79,87 Z' },
  { g: 'shoulders', d: 'M123,75 Q138,77 142,93 Q144,107 135,111 Q125,105 121,87 Z' },
  { g: 'lats', d: 'M79,93 Q70,122 77,163 L97,152 L97,106 Q87,102 79,93 Z' },
  { g: 'lats', d: 'M121,93 Q130,122 123,163 L103,152 L103,106 Q113,102 121,93 Z' },
  { g: 'obliques', d: 'M77,165 L97,154 L97,186 L80,188 Z' },
  { g: 'obliques', d: 'M123,165 L103,154 L103,186 L120,188 Z' },
  { g: 'triceps', d: 'M59,97 L71,105 L67,147 L53,143 Z' },
  { g: 'triceps', d: 'M141,97 L129,105 L133,147 L147,143 Z' },
  { g: 'forearms', d: 'M53,145 L67,149 L63,197 L47,193 Z' },
  { g: 'forearms', d: 'M147,145 L133,149 L137,197 L153,193 Z' },
  { d: 'M46,195 Q55,192 64,196 Q66,212 55,215 Q45,212 46,195 Z' },
  { d: 'M154,195 Q145,192 136,196 Q134,212 145,215 Q155,212 154,195 Z' },
  { g: 'glutes', d: 'M79,190 Q89,184 99,190 L99,233 Q86,240 77,228 Z' },
  { g: 'glutes', d: 'M121,190 Q111,184 101,190 L101,233 Q114,240 123,228 Z' },
  { g: 'hamstrings', d: 'M77,235 Q88,230 99,235 L97,301 Q86,306 78,301 Z' },
  { g: 'hamstrings', d: 'M123,235 Q112,230 101,235 L103,301 Q114,306 122,301 Z' },
  { d: 'M76,303 Q87,299 97,303 L97,313 Q86,317 76,313 Z' },
  { d: 'M124,303 Q113,299 103,303 L103,313 Q114,317 124,313 Z' },
  { g: 'calves', d: 'M78,315 Q87,311 96,315 L93,383 Q86,388 81,383 Z' },
  { g: 'calves', d: 'M122,315 Q113,311 104,315 L107,383 Q114,388 119,383 Z' },
  { d: 'M80,385 L93,385 L95,412 Q86,417 79,412 Z' },
  { d: 'M120,385 L107,385 L105,412 Q114,417 121,412 Z' },
  { d: 'M79,414 Q87,419 95,415 L96,427 L78,427 Z' },
  { d: 'M121,414 Q113,419 105,415 L104,427 L122,427 Z' },
];

/* ==================================================================
   Boot
   ================================================================== */

function renderAll() {
  renderBanner();
  renderPulse();
  renderHabits();
  renderStamina();
  renderBody();
  renderFuel();
  renderRecovery();
}

async function boot() {
  const names = ['meta', 'daily', 'workouts', 'nutrition', 'body', 'strength_manual', 'tdee', 'baseline'];
  const loaded = await Promise.all(names.map(n =>
    fetch(`data/${n}.json`, { cache: 'no-cache' }).then(r => {
      if (!r.ok) throw new Error(`${n}.json — ${r.status}`);
      return r.json();
    })));
  names.forEach((n, i) => D[n] = loaded[i]);
  META = D.meta;

  const dates = D.daily.map(r => r.d);
  STATE.anchor = dates.length ? dates[dates.length - 1] : META.season_start;

  const year = META.season_start.slice(0, 4);
  document.title = `Vitals — ${year}`;
  $('#season-label').textContent = `${year} season`;
  $('#habit-note').textContent = `Every day of ${year}. The thing to beat is last year’s stopping point.`;
  $('#freshness').innerHTML =
    `Updated ${META.generated}<br>${D.daily.length} day${D.daily.length === 1 ? '' : 's'} of ${year} · ${META.history_days} days of baseline`;
  $('#foot-meta').textContent =
    `Season starts ${META.season_start}. Max heart rate ${META.max_hr} bpm, zones derived from it. ` +
    `Energy burn is an estimate: Mifflin–St Jeor basal rate, a step-based movement cost, and measured workout energy — ` +
    `then re-solved against actual fat-mass change once there is enough logging.`;

  $('#ranges').addEventListener('click', e => {
    const b = e.target.closest('button[data-range]');
    if (!b) return;
    STATE.range = b.dataset.range;
    [...$('#ranges').querySelectorAll('button')].forEach(x =>
      x.setAttribute('aria-pressed', String(x === b)));
    renderAll();
  });

  renderAll();

  let t;
  addEventListener('resize', () => { clearTimeout(t); t = setTimeout(renderAll, 180); });
}

boot().catch(err => {
  document.querySelector('.wrap').prepend(
    el('div', 'banner', `<b>Could not load data.</b> ${err.message}. If you are opening this file directly, serve the folder instead: <code>python -m http.server</code> inside <code>docs/</code>.`));
  console.error(err);
});
