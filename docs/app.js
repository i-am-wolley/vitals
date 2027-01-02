/* ============================================================
   Vitals — season dashboard
   No dependencies. Every chart is hand-built SVG so the pages
   stay self-contained and load instantly.

   Five pages share this file; each <body> carries a data-page
   attribute and only that page's renderers run.
   ============================================================ */

'use strict';

/* ------------------------------------------------------------------ tokens */

const C = {
  run: '#2a78d6', body: '#eb6834', fuel: '#1baf7a', sleep: '#4a3aa7',
  good: '#0ca30c', warning: '#fab219', serious: '#ec835a', critical: '#d03b3b',
  grid: '#e1e0d9', axis: '#c3c2b7', surface1: '#ffffff', surface3: '#eceae4',
  empty: '#e8e7e2', untrained: '#cfccc4', ink: '#0b0b0b', ink2: '#52514e', muted: '#898781',
};

/* Ordinal ramps — single hue, monotone lightness, each validated against
   the white chart surface (light end clears 2:1). */
const RAMP = {
  run:   ['#86b6ef', '#5598e7', '#2a78d6', '#1c5cab', '#104281'],
  body:  ['#f0a076', '#ea7b45', '#d9551f', '#a93f15'],
  fuel:  ['#5cc298', '#2aa478', '#15845c', '#0b5c3f'],
  sleep: ['#b0a6e6', '#8b7ddb', '#6355c4', '#4a3aa7'],
};
const ZONE_RAMP = RAMP.run;
const STAGE = { deep: '#4a3aa7', rem: '#6355c4', core: '#8b7ddb', awake: '#b0a6e6' };

/** A single day is never drawn wider than this, so sparse charts start at the
    left and fill rightward instead of stretching. */
const MAX_DAY_PX = 34;

const PAGES = [
  { id: 'home', href: 'index.html', label: 'Home', dot: C.run, blurb: 'Pulse and habits' },
  { id: 'stamina', href: 'stamina.html', label: 'Stamina', dot: C.run, blurb: 'Jogs, runs, engine' },
  { id: 'body', href: 'body.html', label: 'Body', dot: C.body, blurb: 'Fat, lean, muscle' },
  { id: 'fuel', href: 'fuel.html', label: 'Fuel', dot: C.fuel, blurb: 'Deficit and nutrients' },
  { id: 'recovery', href: 'recovery.html', label: 'Recovery', dot: C.sleep, blurb: 'Sleep and HRV' },
];

const RANGES = [
  { id: 'day', label: 'Today', days: 1 },
  { id: 'week', label: '7 days', days: 7 },
  { id: 'month', label: 'Month', days: 30 },
  { id: 'year', label: 'Year', days: null },
];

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
const fmtDateY = s => new Date(dnum(s)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const hm = m => m == null ? '—' : `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;
const pick = (rows, k) => rows.map(r => r[k]).filter(v => v != null && isFinite(v));
/** Axis label for a minutes value. Keeps the minutes when the tick step is not
    a whole hour, so 50-minute steps can't print "8h" twice in a row. */
const hAxis = m => {
  const h = Math.floor(m / 60), r = Math.round(m % 60);
  return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`;
};
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ------------------------------------------------------------------ state */

const D = {};
let META = null;
const PAGE = document.body.dataset.page;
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

/**
 * A label that stays readable when it lands on top of marks: a surface-coloured
 * chip behind the text instead of hoping the collision never happens.
 */
function tagText(svg, x, y, text, color, anchor = 'start') {
  const w = text.length * 5.2 + 8;
  const rx = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x;
  const g = S('g', null, svg);
  S('rect', { x: rx, y: y - 9, width: w, height: 12, rx: 3, fill: C.surface1, opacity: 0.9 }, g);
  S('text', { x: rx + 4, y: y, fill: color, 'font-size': 10, 'font-weight': 620 }, g).textContent = text;
  return g;
}

function scaffold(svg, w, h, pad, xdom, ydom, opts = {}) {
  const [x0, x1] = xdom, [y0, y1] = ydom;
  // xInset keeps the first and last marks clear of the axis: a wide bar plotted
  // at the domain's edge otherwise spilled half its width over the y labels.
  const ins = opts.xInset || 0;
  const overlays = [];   // target and baseline marks, re-stacked above the data
  const span = w - pad.l - pad.r - 2 * ins;
  // A day is never drawn wider than MAX_DAY_PX, so a season two days old puts
  // two marks side by side at the left and grows rightward as days accumulate,
  // instead of stretching two points across the whole card.
  const days = Math.max(1, Math.round((x1 - x0) / 864e5));
  const dayPx = Math.min(MAX_DAY_PX, span / days);
  const X = t => pad.l + ins + (x1 === x0 ? 0 : (t - x0) / 864e5 * dayPx);
  const Y = v => h - pad.b - (y1 === y0 ? 0 : (v - y0) / (y1 - y0) * (h - pad.t - pad.b));

  if (opts.band && opts.band.lo != null) {
    S('rect', {
      x: pad.l, y: Y(opts.band.hi), width: w - pad.l - pad.r,
      height: Math.max(1, Y(opts.band.lo) - Y(opts.band.hi)),
      fill: opts.accent || C.run, opacity: 0.09, rx: 3,
    }, svg);
    if (opts.band.mid != null) {
      S('line', { x1: pad.l, x2: w - pad.r, y1: Y(opts.band.mid), y2: Y(opts.band.mid), stroke: C.axis, 'stroke-width': 1 }, svg);
      const clash = opts.target != null && Math.abs(Y(opts.band.mid) - Y(opts.target)) < 14;
      if (!clash) overlays.push(tagText(svg, pad.l + 4, Y(opts.band.mid) - 4, opts.bandLabel || 'your 2023–26 median', C.muted));
    }
  }

  const ticks = niceTicks(y0, y1, 4);
  // Decimals come from the tick step, not the magnitude. Judging by magnitude
  // rounded a 0.5-wide step to whole numbers and printed "16, 16" twice.
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  const dp = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  ticks.forEach(t => {
    S('line', { x1: pad.l, x2: w - pad.r, y1: Y(t), y2: Y(t), stroke: C.grid, 'stroke-width': 1 }, svg);
    S('text', { x: pad.l - 7, y: Y(t) + 3.5, 'text-anchor': 'end', fill: C.muted, 'font-size': 10 }, svg)
      .textContent = opts.yFmt ? opts.yFmt(t) : num(t, dp);
  });

  if (opts.target != null && opts.target >= y0 && opts.target <= y1) {
    overlays.push(S('line', { x1: pad.l, x2: w - pad.r, y1: Y(opts.target), y2: Y(opts.target), stroke: opts.targetColor || C.good, 'stroke-width': 1.5, opacity: 0.85 }, svg));
    overlays.push(tagText(svg, pad.l + 4, Y(opts.target) + (Y(opts.target) < pad.t + 14 ? 14 : -4),
      opts.targetLabel || 'target', opts.targetColor || C.good));
  }

  S('line', { x1: pad.l, x2: w - pad.r, y1: h - pad.b, y2: h - pad.b, stroke: C.axis, 'stroke-width': 1 }, svg);
  return { X, Y, raise: () => overlays.forEach(n => svg.appendChild(n)) };
}

/** Bar width for n marks, matching the day pitch and leaving a 2px gap. */
function barWidth(w, pad, n) {
  const perDay = Math.min(MAX_DAY_PX, (w - pad.l - pad.r) / Math.max(n, 1));
  return clamp(perDay - 2, 2, 26);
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
 * Ticks at even intervals of time, not of data index — sparse readings cluster.
 *
 * Ticks land on whole days and never exceed the number of days in the domain.
 * Spacing them as fractions of the span printed the same date several times
 * over once the span was shorter than the tick count: two days of data with
 * room for seven ticks gave "1 Jan, 1 Jan, 1 Jan, 2 Jan".
 */
function xAxisDates(svg, X, h, pad, dates, w) {
  if (!dates.length) return;
  const t0 = dnum(dates[0]), t1 = dnum(dates[dates.length - 1]);
  const y = h - pad.b + 15;
  const label = (t, anchor) =>
    S('text', { x: X(t), y, 'text-anchor': anchor, fill: C.muted, 'font-size': 10 }, svg)
      .textContent = fmtDate(dstr(t));

  const spanDays = Math.round((t1 - t0) / 864e5);
  // Tick density follows the width the series actually occupies, not the card.
  // A two-day chart is 34px wide and fits exactly one date.
  const usedW = X(t1) - X(t0);
  if (spanDays <= 0 || usedW < 70) return label(t0, 'start');

  const steps = Math.min(clamp(Math.floor(usedW / 92), 1, 7), spanDays);
  for (let i = 0; i <= steps; i++) {
    const t = t0 + Math.round(i * spanDays / steps) * 864e5;
    label(t, i === 0 ? 'start' : i === steps ? 'end' : 'middle');
  }
}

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

  const { X, Y, raise } = scaffold(svg, w, h, pad, xd, [y0, y1], { ...opts, xInset: 7 });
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
    if (pts.length <= 70) pts.forEach(p => S('circle', { cx: p[0], cy: p[1], r: pts.length > 30 ? 2.6 : 4, fill: s.color, stroke: C.surface1, 'stroke-width': 2 }, svg));
    const last = pts[pts.length - 1];
    const txt = opts.fmt ? opts.fmt(last[2][s.key]) : num(last[2][s.key], opts.dp || 0);
    const nearRight = last[0] > w - pad.r - 52;
    tagText(svg, nearRight ? w - pad.r - 2 : last[0] + 7, clamp(last[1] - 8, pad.t + 10, h - pad.b), txt, s.color, nearRight ? 'end' : 'start');
  });

  raise();
  crosshair(svg, w, h, pad, rows, X, r => tipRows(r, opts));
  if (opts.series.length > 1) host.insertBefore(legend(opts.series), host.firstChild);
  return { rows };
}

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

  const bw = barWidth(w, pad, all.length);
  const { X, Y, raise } = scaffold(svg, w, h, pad, xd, [y0, y1], { ...opts, xInset: bw / 2 + 1 });
  xAxisDates(svg, X, h, pad, all, w);
  const zero = Y(0);
  S('line', { x1: pad.l, x2: w - pad.r, y1: zero, y2: zero, stroke: C.axis, 'stroke-width': 1 }, svg);
  rows.forEach(r => {
    const v = r[opts.key];
    const y = Y(v), top = Math.min(y, zero), ht = Math.max(1.5, Math.abs(y - zero));
    S('rect', {
      x: X(dnum(r.d)) - bw / 2, y: top, width: bw, height: ht,
      rx: Math.min(4, bw / 2), fill: opts.colorOf ? opts.colorOf(v, r) : opts.color,
    }, svg);
  });

  raise();
  crosshair(svg, w, h, pad, rows, X, r => tipRows(r, opts));
  return { rows };
}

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

  const bw = barWidth(w, pad, all.length);
  const { X, Y, raise } = scaffold(svg, w, h, pad, xd, [0, y1], { ...opts, xInset: bw / 2 + 1 });
  xAxisDates(svg, X, h, pad, all, w);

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

  raise();
  crosshair(svg, w, h, pad, rows, X, r => tipRows(r, { ...opts, series: opts.keys }));
  host.insertBefore(legend(opts.keys), host.firstChild);
  return { rows };
}

function propBar(host, segs, opts = {}) {
  const total = sum(segs.map(s => s.v));
  if (!total) return empty(host, opts.emptyMsg || 'Nothing recorded in this period.');
  host.innerHTML = '';
  host.appendChild(legend(segs.map(s => ({ label: s.label, color: s.color }))));
  const holder = el('div');
  host.appendChild(holder);
  const { svg, w } = frame(holder, 44);
  let x = 0;
  segs.forEach(s => {
    const width = s.v / total * w;
    if (width <= 0) return;
    S('rect', { x, y: 6, width: Math.max(1, width - 2), height: 22, rx: 4, fill: s.color }, svg);
    if (width > 44) {
      S('text', { x: x + (width - 2) / 2, y: 21, 'text-anchor': 'middle', fill: '#ffffff', 'font-size': 11, 'font-weight': 700 }, svg)
        .textContent = Math.round(s.v / total * 100) + '%';
    }
    S('text', { x: x + (width - 2) / 2, y: 40, 'text-anchor': 'middle', fill: C.muted, 'font-size': 10 }, svg)
      .textContent = width > 30 ? s.label : '';
    x += width;
  });
  return { segs, total };
}

/**
 * Two measures that share an x-axis but not a scale. Small multiples, never a
 * second y-axis — a dual axis invents a relationship that isn't in the data.
 */
function smallMultiples(host, opts) {
  host.innerHTML = '';
  opts.panels.forEach((p, i) => {
    const row = el('div');
    row.style.marginTop = i ? '12px' : '0';
    const cap = el('div', 'panel-cap');
    cap.innerHTML = `<i style="background:${p.color}"></i><b>${p.label}</b>` + (p.note ? `<span>${p.note}</span>` : '');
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
  b.textContent = t.classList.toggle('on') ? (b.dataset.on || 'Chart') : (b.dataset.off || 'Table');
});

/* ------------------------------------------------------------------ export */

/** Flatten a list of objects to CSV, union of keys, header row first. */
function toCSV(rows) {
  if (!rows.length) return '';
  const keys = [...rows.reduce((s, r) => { Object.keys(r).forEach(k => s.add(k)); return s; }, new Set())];
  const cell = v => {
    if (v == null) return '';
    const s = Array.isArray(v) ? v.join(' | ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [keys.join(','), ...rows.map(r => keys.map(k => cell(r[k])).join(','))].join('\n');
}

function downloadCSV(name, rows) {
  const blob = new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' });
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = `vitals-${name}-${META.season_start.slice(0, 4)}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

function buildExports(host) {
  if (!host) return;
  host.innerHTML = '';
  const sets = [
    ['daily', 'Daily', () => D.daily],
    ['sessions', 'Sessions', () => D.workouts],
    ['nutrition', 'Nutrition', () => D.nutrition],
    ['body', 'Body', () => D.body],
  ];
  sets.forEach(([key, label, get]) => {
    const b = el('button', 'tbtn-inline', `${label} CSV`);
    b.addEventListener('click', () => downloadCSV(key, get()));
    host.appendChild(b);
  });
}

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

  // The context line is always emitted, even when empty, so the bars and
  // captions below it line up across every tile in the row.
  if (o.delta) {
    const d = el('div', 'delta ' + (o.delta.dir || 'flat'));
    d.innerHTML = `<span>${o.delta.arrow || '—'} ${o.delta.text}</span><span class="ctx">${o.delta.ctx || ''}</span>`;
    card.appendChild(d);
  } else {
    card.appendChild(el('div', 'delta flat', `<span class="ctx">${o.note || '&nbsp;'}</span>`));
  }

  if (o.spark && o.spark.length > 1) {
    const s = el('div', 'spark');
    card.appendChild(s);
    sparkline(s, o.spark, o.accent || C.run);
  }
  if (o.goal) {
    const wrap = el('div', 'tile-goal');
    const g = el('div', 'goalbar');
    g.appendChild(el('i')).style.width = clamp(o.goal.pct * 100, 0, 100) + '%';
    wrap.appendChild(g);
    wrap.appendChild(el('div', 'goalnote', o.goal.label));
    card.appendChild(wrap);
  }
  host.appendChild(card);
}

function sparkline(host, values, color) {
  const { svg, w, h } = frame(host, 34);
  const lo = Math.min(...values), hi = Math.max(...values);
  const X = i => values.length < 2 ? w / 2 : i / (values.length - 1) * (w - 4) + 2;
  const Y = v => hi === lo ? h / 2 : h - 4 - (v - lo) / (hi - lo) * (h - 8);
  const d = values.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join(' ');
  S('path', { d: d + ` L ${X(values.length - 1).toFixed(1)} ${h} L ${X(0).toFixed(1)} ${h} Z`, fill: color, opacity: 0.13 }, svg);
  S('path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
  S('circle', { cx: X(values.length - 1), cy: Y(values[values.length - 1]), r: 3, fill: color, stroke: C.surface1, 'stroke-width': 2 }, svg);
}

/** The arrow follows the number; the colour says whether that is good news. */
function delta(cur, prev, { invert = false, dp = 0, unit = '', ctx = 'vs previous period' } = {}) {
  if (cur == null || prev == null || !isFinite(cur) || !isFinite(prev)) return null;
  const diff = cur - prev;
  if (Math.abs(diff) < 1e-9) return { dir: 'flat', arrow: '—', text: 'no change', ctx };
  const better = invert ? diff < 0 : diff > 0;
  return {
    dir: better ? 'up' : 'down',
    arrow: diff > 0 ? '▲' : '▼',
    text: `${diff > 0 ? '+' : '−'}${num(Math.abs(diff), dp)}${unit}`,
    ctx,
  };
}

/* ==================================================================
   Range handling — one control, shared by every page via the URL
   ================================================================== */

function rangeDates() {
  const end = STATE.anchor;
  const r = RANGES.find(x => x.id === STATE.range);
  const start = r.days == null ? META.season_start : addDays(end, -(r.days - 1));
  return { start: start < META.season_start ? META.season_start : start, end };
}

function prevDates() {
  const { start, end } = rangeDates();
  const days = Math.round((dnum(end) - dnum(start)) / 864e5) + 1;
  return { start: addDays(start, -days), end: addDays(start, -1) };
}

function spine(start, end) {
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push({ d });
  return out;
}
const join = (start, end, byDate) => spine(start, end).map(s => ({ ...s, ...(byDate[s.d] || {}) }));
const inRange = (rows, { start, end }) => rows.filter(r => r.d >= start && r.d <= end);

function rangeLabel() {
  const { start, end } = rangeDates();
  const n = Math.round((dnum(end) - dnum(start)) / 864e5) + 1;
  if (STATE.range === 'day') return fmtDateY(end);
  const F = start.slice(0, 4) === end.slice(0, 4) ? fmtDate : fmtDateY;
  return `${F(start)} – ${F(end)} · ${plural(n, 'day')}`;
}

/* ==================================================================
   Header
   ================================================================== */

function buildHeader() {
  const host = $('#top');
  const inner = el('div', 'top-inner');

  const brand = el('a', 'brand');
  brand.href = withRange('index.html');
  brand.innerHTML = `<h1>Vitals</h1><span class="season">${META.season_start.slice(0, 4)}</span>`;
  inner.appendChild(brand);

  const nav = el('nav', 'pages');
  PAGES.forEach(p => {
    const a = el('a', null, `<i></i>${p.label}`);
    a.href = withRange(p.href);
    a.style.setProperty('--dot', p.dot);
    if (p.id === PAGE) a.setAttribute('aria-current', 'page');
    nav.appendChild(a);
  });
  inner.appendChild(nav);
  inner.appendChild(el('div', 'spacer'));

  const ranges = el('div', 'ranges');
  ranges.setAttribute('role', 'group');
  ranges.setAttribute('aria-label', 'Time range');
  RANGES.forEach(r => {
    const b = el('button', null, r.label);
    b.dataset.range = r.id;
    b.setAttribute('aria-pressed', String(r.id === STATE.range));
    ranges.appendChild(b);
  });
  ranges.addEventListener('click', e => {
    const b = e.target.closest('button[data-range]');
    if (!b || b.dataset.range === STATE.range) return;
    setRange(b.dataset.range);
    [...ranges.querySelectorAll('button')].forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    [...nav.querySelectorAll('a')].forEach(a => { a.href = withRange(a.href.split('/').pop().split('?')[0]); });
    brand.href = withRange('index.html');
    renderPage();
  });
  inner.appendChild(ranges);

  const fresh = el('div', 'freshness');
  fresh.innerHTML = `Updated ${META.generated}<br>${plural(D.daily.length, 'day')} of ${META.season_start.slice(0, 4)} · ${META.history_days} days of baseline`;
  inner.appendChild(fresh);

  host.innerHTML = '';
  host.appendChild(inner);
}

const withRange = href => `${href}?r=${STATE.range}`;

function setRange(id) {
  STATE.range = id;
  try { localStorage.setItem('vitals.range', id); } catch (e) { /* private mode */ }
  history.replaceState(null, '', `?r=${id}`);
}

function initRange() {
  const fromUrl = new URLSearchParams(location.search).get('r');
  let stored = null;
  try { stored = localStorage.getItem('vitals.range'); } catch (e) { /* ignore */ }
  const id = [fromUrl, stored].find(v => RANGES.some(r => r.id === v));
  STATE.range = id || 'year';
}

function buildOnward() {
  const host = $('#onward');
  if (!host) return;
  host.innerHTML = '';
  PAGES.filter(p => p.id !== PAGE).forEach(p => {
    const a = el('a', null, `<i></i>${p.label} <span>${p.blurb}</span>`);
    a.href = withRange(p.href);
    a.style.setProperty('--dot', p.dot);
    host.appendChild(a);
  });
}

/* ==================================================================
   Shared derivations
   ================================================================== */

/** Composite 0–100 from efficiency factor, VO2max, sleeping HR and easy share. */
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

  if (!parts.length) return { score: null, note: 'Needs a jog with the watch on.', history: [] };
  const wsum = sum(parts.map(p => p.w));
  const score = Math.round(sum(parts.map(p => p.v * p.w)) / wsum * 100);

  const history = [];
  if (!upTo) {
    [...new Set(runs.map(w => w.d))].forEach(d => {
      const s = staminaScore(d);
      if (s.score != null) history.push(s.score);
    });
  }
  return { score, note: parts.map(p => `${p.k} ${p.show}`).join(' · '), detail: `${parts.length} of 4 inputs active`, history };
}

function zoneShare(runs) {
  const acc = {}; let total = 0;
  runs.forEach(w => {
    if (!w.zones || !w.min) return;
    Object.entries(w.zones).forEach(([z, frac]) => { acc[z] = (acc[z] || 0) + frac * w.min; total += frac * w.min; });
  });
  return { acc, total, easy: total ? ((acc.Z1 || 0) + (acc.Z2 || 0)) / total : 0 };
}

/** Consecutive days, ending at the anchor, with a jog/run or a gym session. */
function trainingStreak() {
  const active = new Set(D.daily.filter(r => r.run_min || r.strength_min).map(r => r.d));
  let current = 0;
  for (let d = STATE.anchor; active.has(d) && d >= META.season_start; d = addDays(d, -1)) current++;

  let longest = 0, run = 0;
  for (let d = META.season_start; d <= STATE.anchor; d = addDays(d, 1)) {
    run = active.has(d) ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  let last30 = 0;
  for (let i = 0; i < 30; i++) if (active.has(addDays(STATE.anchor, -i))) last30++;
  const all = [...active].sort();
  return { current, longest, last30, last: all[all.length - 1] || null, total: active.size };
}

/* Body composition reference points. The season's first weigh-in is the
   baseline for every change figure, so nothing is hard-coded to a stale number. */
const bodyStart = () => D.body.length ? D.body[0] : null;
const bodyNow = () => D.body.length ? D.body[D.body.length - 1] : null;

/** Fat mass implied by holding today's lean mass at the target percentage. */
const targetFatKg = lean => lean * META.targets.body_fat_pct / (100 - META.targets.body_fat_pct);

/** Kilos of fat between here and the target, at unchanged lean mass. */
function fatToLose(row) {
  if (!row || row.fat == null || row.lean == null) return null;
  return Math.max(0, row.fat - targetFatKg(row.lean));
}

function lastYearCliff() {
  const prev = String(+META.season_start.slice(0, 4) - 1);
  return (D.baseline.cliffs || []).find(c => c.year === prev);
}

/* ==================================================================
   Home — pulse
   ================================================================== */

function renderPulse() {
  const host = $('#pulse-tiles'); host.innerHTML = '';
  const { start, end } = rangeDates();
  const cur = inRange(D.daily, { start, end });
  const prev = inRange(D.daily, prevDates());
  const T = META.targets;
  $('#pulse-note').textContent = rangeLabel();

  // 1 — body fat percentage
  const latest = bodyNow();
  const startBf = bodyStart()?.bodyfat ?? T.body_fat_start;
  const toLose = fatToLose(latest);
  tile(host, {
    title: 'Body fat', accent: C.body, accentValue: true,
    value: latest ? num(latest.bodyfat, 1) : '—', unit: '%',
    delta: delta(latest?.bodyfat, inRange(D.body, prevDates()).slice(-1)[0]?.bodyfat, { invert: true, dp: 1, unit: '%' }),
    spark: pick(D.body, 'bodyfat'),
    goal: latest ? {
      pct: (startBf - latest.bodyfat) / (startBf - T.body_fat_pct),
      label: `under ${T.body_fat_pct}% · ${num(toLose, 1)} kg of fat to lose`,
    } : null,
  });

  // 2 — stamina score
  const sc = staminaScore();
  tile(host, {
    title: 'Stamina score', accent: C.run, accentValue: true,
    value: sc.score == null ? '—' : num(sc.score, 0), unit: '/100',
    note: sc.note, spark: sc.history,
    goal: sc.score == null ? null : { pct: sc.score / 100, label: sc.detail },
  });

  // 3 — sleep: a single night reads as a duration, a period reads as hit rate
  const sl = pick(cur, 'sleep');
  const onTarget = sl.filter(v => v >= T.sleep_min).length;
  const debt = sl.length ? sum(sl.map(v => Math.min(0, v - T.sleep_min))) : null;
  if (STATE.range === 'day') {
    tile(host, {
      title: 'Sleep', accent: C.sleep, accentValue: true,
      value: sl.length ? hm(sl[0]).split(' ')[0].replace('h', '') : '—',
      unit: sl.length ? `h ${String(Math.round(sl[0] % 60)).padStart(2, '0')}m` : '',
      delta: delta(sl[0], pick(prev, 'sleep')[0], { dp: 0, unit: ' min' }),
      goal: sl.length ? { pct: sl[0] / T.sleep_min, label: `7 h target · ${sl[0] >= T.sleep_min ? 'met' : `${Math.round(T.sleep_min - sl[0])} min short`}` } : null,
    });
  } else {
    const prevSl = pick(prev, 'sleep');
    tile(host, {
      title: 'Nights at 7 h+', accent: C.sleep, accentValue: true,
      value: sl.length ? num(onTarget, 0) : '—', unit: sl.length ? `of ${sl.length}` : '',
      delta: delta(sl.length ? onTarget / sl.length : null,
        prevSl.length ? prevSl.filter(v => v >= T.sleep_min).length / prevSl.length : null,
        { dp: 0, unit: ' pp', ctx: 'hit rate vs previous' }),
      note: sl.length ? `averaging ${hm(mean(sl))} · ${num(Math.abs(debt) / 60, 1)} h of debt` : 'no nights with the watch on',
      goal: sl.length ? { pct: onTarget / sl.length, label: `${num(onTarget / sl.length * 100, 0)}% of nights on target` } : null,
    });
  }

  // 4 — deficit against target, not logging rate
  const logged = cur.filter(r => r.balance != null);
  const avgBal = mean(pick(logged, 'balance'));
  const state = balanceState(avgBal);
  tile(host, {
    title: 'Daily deficit', accent: C.fuel, accentValue: true,
    value: avgBal == null ? '—' : (avgBal > 0 ? '+' : '−') + num(Math.abs(avgBal), 0), unit: 'kcal',
    note: avgBal == null ? 'no days logged in this period'
      : `${state.label} · target −${T.deficit_kcal}${logged.length < cur.length ? ` · ${plural(logged.length, 'day')} logged` : ''}`,
    goal: { pct: clamp(-(avgBal || 0) / T.deficit_kcal, 0, 1), label: `−${T.deficit_kcal} kcal/day keeps fat falling ~0.9 kg a month` },
  });

  // 5 — training streak, in days
  const st = trainingStreak();
  const cliff = lastYearCliff();
  tile(host, {
    title: 'Training streak', accent: C.run, accentValue: true,
    value: num(st.current, 0), unit: st.current === 1 ? 'day' : 'days',
    note: st.current ? `longest this season ${plural(st.longest, 'day')}`
      : st.last ? `last session ${fmtDate(st.last)}` : cliff ? `${cliff.year} managed ${cliff.sessions} sessions` : 'nothing logged yet',
    goal: { pct: clamp(st.last30 / 24, 0, 1), label: `${plural(st.last30, 'session')} in the last 30 days` },
  });
}

/* ------------------------------------------------------------------ habits */

const HABITS = [
  {
    // Training is either kind of session — a jog/run or a gym session.
    id: 'train', label: 'Training', accent: C.run,
    binary: true, on: r => !!(r.run_min || r.strength_min),
    fmt: r => {
      const bits = [];
      if (r.run_min) bits.push(`${r.run_kind || 'session'} ${num(r.run_min, 0)} min${r.run_km ? ` · ${num(r.run_km, 2)} km` : ''}`);
      if (r.strength_min) bits.push(`gym ${num(r.strength_min, 0)} min${(r.muscles || []).length ? ` · ${r.muscles.join(', ')}` : ''}`);
      return bits.join(' + ') || 'rest';
    },
    legend: ['rest', 'trained'],
  },
  {
    id: 'fuel', label: 'Nutrition', accent: C.fuel, status: true,
    on: r => r.balance != null && r.balance < 0,
    fmt: r => {
      if (r.kcal_in == null) return 'not logged';
      const s = balanceState(r.balance);
      return `${num(r.kcal_in, 0)} in · ${num(r.tdee, 0)} out · ` +
        `${r.balance > 0 ? '+' : '−'}${num(Math.abs(r.balance), 0)} kcal — ${s.label}`;
    },
    legend: ['not logged', 'on target', 'deeper than planned', 'maintenance — no fat lost', 'surplus'],
    legendColors: [C.empty, C.good, C.serious, C.warning, C.critical],
  },
  {
    id: 'sleep', label: 'Sleep', accent: C.sleep,
    ramp: RAMP.sleep, value: r => r.sleep || 0, steps: [360, 390, 420, 450],
    critical: v => v > 0 && v < 360, on: r => (r.sleep || 0) >= 420,
    fmt: r => r.sleep ? `${hm(r.sleep)} · bed ${r.bed || '—'}, up ${r.wake || '—'}` : 'no watch overnight',
    legend: ['no data', 'under 6 h', '6–6.5', '6.5–7', '7–7.5', '7.5 h+'],
    legendColors: [C.empty, C.critical, ...RAMP.sleep],
  },
];

function renderHabits() {
  const host = $('#habit-grid');
  host.innerHTML = '';
  const byDate = {}; D.daily.forEach(r => byDate[r.d] = r);
  const year = META.season_start.slice(0, 4);
  const yStart = `${year}-01-01`, yEnd = `${year}-12-31`;
  const cliff = lastYearCliff();

  $('#habit-note').textContent = `Every day of ${year}. Always the full year — a calendar of one day is just a square.`;
  HABITS.forEach(hb => host.appendChild(habitCard(hb, byDate, yStart, yEnd, cliff)));

  buildTable('habit-table', ['Date', 'Jog/run min', 'Gym min', 'Intake kcal', 'Balance', 'Sleep'],
    D.daily.map(r => [r.d, r.run_min ?? '', r.strength_min ?? '', r.kcal_in ? num(r.kcal_in, 0) : '',
      r.balance != null ? num(r.balance, 0) : '', r.sleep ? hm(r.sleep) : '']));

  renderHabitStats();
}

function habitCard(hb, byDate, yStart, yEnd, cliff) {
  const card = el('div', 'card');
  card.style.setProperty('--accent', hb.accent);
  const head = el('div', 'habit-head');
  head.appendChild(el('h3', null, hb.label));
  card.appendChild(head);

  const first = new Date(dnum(yStart));
  const lead = (first.getUTCDay() + 6) % 7;             // Monday-first
  const days = Math.round((dnum(yEnd) - dnum(yStart)) / 864e5) + 1;
  const cols = Math.ceil((lead + days) / 7);
  const cell = 9, gap = 2.4, pitch = cell + gap;
  const left = 22, top = 16;
  const w = left + cols * pitch + 4, h = top + 7 * pitch + 6;

  const holder = el('div', 'habit-cal');
  const svg = S('svg', {
    viewBox: `0 0 ${w} ${h}`, width: '100%', height: 'auto', role: 'img',
    'aria-label': `${hb.label} calendar for ${yStart.slice(0, 4)}`,
  }, holder);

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
    const rect = S('rect', { x, y, width: cell, height: cell, rx: 2, fill: habitColor(hb, r) }, svg);
    rect.addEventListener('mouseenter', ev => {
      const b = ev.target.getBoundingClientRect();
      showTip(b.left + b.width / 2, b.top, `<div class="tt">${fmtDate(date)}</div><div class="tr"><span>${hb.label}</span><b>${hb.fmt(r)}</b></div>`);
    });
    rect.addEventListener('mouseleave', hideTip);
  }

  if (cliff && hb.id === 'train') {
    const doy = Math.round((dnum(`${yStart.slice(0, 4)}-${cliff.last.slice(5)}`) - dnum(yStart)) / 864e5);
    if (doy >= 0 && doy < days) {
      const x = left + Math.floor((lead + doy) / 7) * pitch + cell / 2;
      const late = x > w * 0.7;   // flip the label inward so it can't be clipped
      S('line', { x1: x, x2: x, y1: top - 3, y2: h - 5, stroke: C.warning, 'stroke-width': 1.2 }, svg);
      S('text', { x: late ? x - 3 : x + 3, y: h - 1, fill: '#a9730a', 'font-size': 7, 'text-anchor': late ? 'end' : 'start' }, svg)
        .textContent = `${cliff.year} stopped`;
    }
  }

  const done = countHabit(hb, byDate, yStart, yEnd);
  head.appendChild(el('div', 'habit-count',
    `<b>${done.days}</b> ${done.days === 1 ? 'day' : 'days'} · best run <b>${done.streak}</b>`));
  card.appendChild(holder);

  const lg = el('div', 'legend-note');
  const colors = hb.legendColors || (hb.status ? [C.empty, C.good, C.warning, C.critical]
    : hb.binary ? [C.empty, hb.accent] : [C.empty, ...hb.ramp]);
  hb.legend.forEach((lab, i) => {
    if (!lab) return;
    const k = el('div', 'key');
    k.appendChild(el('i')).style.background = colors[i] || C.empty;
    k.appendChild(document.createTextNode(lab));
    lg.appendChild(k);
  });
  card.appendChild(lg);
  return card;
}

/**
 * Four distinct outcomes, not three. A shallow deficit and an over-steep one
 * were both "amber" before, which hid the difference between eating at
 * maintenance (no fat lost) and cutting harder than planned (muscle at risk).
 */
function balanceState(balance) {
  const [lo, hi] = META.targets.deficit_band;
  if (balance == null) return { color: C.empty, label: 'not logged' };
  if (balance > 0) return { color: C.critical, label: 'surplus — fat gained' };
  if (balance < -hi) return { color: C.serious, label: 'deeper than planned' };
  if (balance <= -lo) return { color: C.good, label: 'on target' };
  return { color: C.warning, label: 'maintenance — no fat lost' };
}

function habitColor(hb, r) {
  if (hb.status) return balanceState(r.balance).color;
  if (hb.binary) return hb.on(r) ? hb.accent : C.empty;
  const v = hb.value(r);
  if (hb.critical && hb.critical(v)) return C.critical;
  if (!v) return C.empty;
  let idx = 0;
  hb.steps.forEach((s, i) => { if (v >= s) idx = i; });
  return hb.ramp[idx];
}

function countHabit(hb, byDate, yStart, yEnd) {
  let days = 0, streak = 0, run = 0;
  for (let d = yStart; d <= yEnd; d = addDays(d, 1)) {
    const r = byDate[d];
    if (r && hb.on(r)) { days++; run++; streak = Math.max(streak, run); } else if (d <= STATE.anchor) run = 0;
  }
  return { days, streak };
}

function renderHabitStats() {
  const host = $('#habit-stats'); host.innerHTML = '';
  const T = META.targets;

  const card1 = el('div', 'card');
  card1.appendChild(el('h3', null, 'The line to beat'));
  card1.appendChild(el('p', 'sub', 'Every previous attempt started in January and stopped within weeks.'));
  const kv = el('div', 'kv');
  (D.baseline.cliffs || []).filter(c => c.jan_sessions > 0).forEach(c => {
    kv.appendChild(el('div', 'row', `<span>${c.year}</span><b>${c.sessions} sessions · stopped ${fmtDate(c.last)}</b>`));
  });
  const st = trainingStreak();
  kv.appendChild(el('div', 'row', `<span style="color:${C.run}">${META.season_start.slice(0, 4)}</span><b style="color:${C.ink}">${plural(st.total, 'session')} so far</b>`));
  card1.appendChild(kv);
  host.appendChild(card1);

  const card2 = el('div', 'card');
  card2.appendChild(el('h3', null, 'Last 7 days'));
  card2.appendChild(el('p', 'sub', 'Target is 3 jogs and 3 gym sessions a week.'));
  const last7 = inRange(D.daily, { start: addDays(STATE.anchor, -6), end: STATE.anchor });
  const kv2 = el('div', 'kv');
  kv2.appendChild(el('div', 'row', `<span>Jogs / runs</span><b>${last7.filter(r => r.run_min).length} / ${T.runs_per_week}</b>`));
  kv2.appendChild(el('div', 'row', `<span>Gym</span><b>${last7.filter(r => r.strength_min).length} / ${T.strength_per_week}</b>`));
  kv2.appendChild(el('div', 'row', `<span>Nights at 7 h+</span><b>${last7.filter(r => r.sleep >= T.sleep_min).length} / 7</b>`));
  kv2.appendChild(el('div', 'row', `<span>Days in deficit</span><b>${last7.filter(r => r.balance != null && r.balance < 0).length} / 7</b>`));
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

/* ==================================================================
   Stamina
   ================================================================== */

function renderStamina() {
  const { start, end } = rangeDates();
  const runs = D.workouts.filter(w => w.type === 'Running' && w.d >= start && w.d <= end);
  const allRuns = D.workouts.filter(w => w.type === 'Running');
  const T = META.targets;

  const host = $('#stamina-tiles'); host.innerHTML = '';
  const efs = allRuns.map(w => w.ef).filter(v => v != null);
  const curEF = efs.length ? mean(efs.slice(-3)) : null;
  // Show the arithmetic from the latest qualifying session, and what moves it.
  const lastEF = [...allRuns].reverse().find(w => w.ef != null);
  tile(host, {
    title: 'Efficiency factor', accent: C.run, accentValue: true,
    value: curEF == null ? '—' : num(curEF, 3),
    note: lastEF
      ? `${num(lastEF.km, 2)} km ÷ ${num(lastEF.min, 0)} min = ${num(lastEF.km * 1000 / lastEF.min, 0)} m/min, ÷ ${num(lastEF.hr, 0)} bpm`
      : 'metres per minute, divided by average heart rate',
    spark: efs,
    goal: {
      pct: curEF == null ? 0 : (curEF - T.ef_start) / (T.ef - T.ef_start),
      label: `Rises when the same pace costs fewer beats. Run easier and it climbs; ${T.ef_start} → ${T.ef} this year.`,
    },
  });

  const longest = Math.max(0, ...allRuns.map(w => w.km || 0));
  tile(host, {
    title: 'Longest continuous', accent: C.run,
    value: longest ? num(longest, 2) : '—', unit: 'km',
    note: `best before the season was ${num(D.baseline.pb.longest_km, 2)} km`,
    goal: { pct: longest / T.longest_run_km, label: `${num(T.longest_run_km, 0)} km by December` },
  });

  const vo2 = pick(D.daily, 'vo2max');
  const v = vo2.length ? vo2[vo2.length - 1] : null;
  tile(host, {
    title: 'VO₂max', accent: C.run,
    value: v == null ? '—' : num(v, 1), unit: 'mL/kg/min',
    note: `your best ever is ${num(D.baseline.pb.vo2max, 1)} · target ${T.vo2max}`, spark: vo2,
    goal: v == null ? null : { pct: clamp((v - 34) / (T.vo2max - 34), 0, 1), label: 'needs an outdoor session with the watch on' },
  });

  const zs = zoneShare(runs);
  tile(host, {
    title: 'Easy share', accent: C.run,
    value: zs.total ? num(zs.easy * 100, 0) : '—', unit: '%',
    note: zs.total ? 'of session minutes in Z1–Z2' : 'no sessions with heart rate in this period',
    goal: { pct: zs.easy / T.z2_share, label: `target ${num(T.z2_share * 100, 0)}% — easy work builds the engine` },
  });

  const efRows = allRuns.filter(w => w.ef != null).map(w => ({ d: w.d, ef: w.ef, pace: w.pace, hr: w.hr, km: w.km, kind: w.kind }));
  lineChart($('#ef-chart'), {
    rows: efRows, series: [{ key: 'ef', label: 'Efficiency factor', color: C.run }],
    target: T.ef, targetLabel: `target ${T.ef}`, dp: 3, accent: C.run,
    band: { lo: T.ef_start * 0.97, hi: T.ef_start * 1.03, mid: T.ef_start }, bandLabel: 'Jan 2026 baseline',
    extra: r => `<div class="tr"><span>Pace</span><b>${num(r.pace, 2)} min/km (${r.kind || '—'})</b></div><div class="tr"><span>Avg HR</span><b>${num(r.hr, 0)} bpm</b></div>`,
    emptyMsg: 'No qualifying sessions yet. A jog of 8 minutes and 800 m with the watch on will start this chart.',
  });
  buildTable('ef-table', ['Date', 'Kind', 'km', 'Pace', 'Avg HR', 'EF'],
    efRows.map(r => [r.d, r.kind || '—', num(r.km, 2), num(r.pace, 2), num(r.hr, 0), num(r.ef, 3)]));

  renderLoad(allRuns);
  renderZones(runs);
  renderQuarters();
  renderRunLog(runs);
  $('#range-note').textContent = rangeLabel();
}

function renderLoad(runs) {
  const host = $('#load-chart');
  if (!runs.length) return empty(host, 'Load tracking starts with your first session.');
  const byDate = {}; runs.forEach(w => byDate[w.d] = (byDate[w.d] || 0) + (w.km || 0));
  const first = runs.map(w => w.d).sort()[0];
  const rows = [];
  for (let d = META.season_start; d <= STATE.anchor; d = addDays(d, 1)) {
    // The ratio compares a 7-day load to a 28-day average, so it is noise until
    // there is something like four weeks behind it. One session reads as 4.00.
    if (dnum(d) - dnum(first) < 14 * 864e5) continue;
    let a = 0, c = 0;
    for (let i = 0; i < 28; i++) { const x = byDate[addDays(d, -i)] || 0; c += x; if (i < 7) a += x; }
    if (c > 0) rows.push({ d, week_km: +a.toFixed(2), acwr: +(a / (c / 4)).toFixed(2) });
  }
  if (!rows.length) {
    return empty(host, 'The ratio compares this week against the last four, so it starts about two weeks after your first session. Keep jogging and it appears.');
  }
  lineChart(host, {
    rows, series: [{ key: 'acwr', label: 'Acute : chronic load', color: C.run }],
    target: 1.3, targetLabel: 'ramp ceiling 1.3', targetColor: C.warning, dp: 2, zero: true,
    extra: r => `<div class="tr"><span>Last 7 days</span><b>${num(r.week_km, 1)} km</b></div>`,
  });
  buildTable('load-table', ['Date', '7-day km', 'ACWR'], rows.map(r => [r.d, num(r.week_km, 2), num(r.acwr, 2)]));
}

function renderZones(runs) {
  const zs = zoneShare(runs);
  const segs = META.zones.map((z, i) => ({ label: `${z.z} ${z.lo}–${z.hi}`, color: ZONE_RAMP[i], v: zs.acc[z.z] || 0 }));
  propBar($('#zone-chart'), segs, { emptyMsg: 'No sessions with heart rate in this period.' });
  buildTable('zone-table', ['Zone', 'bpm', 'Minutes', 'Share'],
    segs.map((s, i) => [META.zones[i].z, `${META.zones[i].lo}–${META.zones[i].hi}`, num(s.v, 1), zs.total ? num(s.v / zs.total * 100, 1) + '%' : '—']));
}

function renderQuarters() {
  const host = $('#quarters'); host.innerHTML = '';
  const q = Math.floor(new Date(dnum(STATE.anchor)).getUTCMonth() / 3);
  META.quarterly.forEach((r, i) => {
    const n = el('div', 'q' + (i === q ? ' now' : ''));
    n.appendChild(el('div', 'qn', r.q));
    n.appendChild(el('div', 'qp', r.phase));
    n.appendChild(el('div', 'qt', `<b>${r.longest_km} km</b> ${r.note} · EF <b>${r.ef}</b> · VO₂ <b>${r.vo2max}</b>`));
    n.appendChild(el('div', 'qt', `${Math.round(r.z2 * 100)}% easy`));
    host.appendChild(n);
  });
}

function renderRunLog(runs) {
  const host = $('#run-log');
  if (!runs.length) return empty(host, 'No sessions in this period.');
  host.innerHTML = '';
  const t = el('table');
  t.innerHTML = '<thead><tr><th>Date</th><th>Time</th><th>Kind</th><th>km</th><th>Pace</th><th>Avg HR</th><th>Max HR</th><th>EF</th><th>Drift</th><th>HR pts</th></tr></thead>';
  const tb = el('tbody');
  runs.slice().reverse().forEach(w => {
    const driftCol = w.drift == null ? C.muted : w.drift < 5 ? C.good : w.drift < 10 ? '#a9730a' : C.critical;
    tb.appendChild(el('tr', null,
      `<td>${fmtDate(w.d)}</td><td>${w.t}</td><td>${w.kind || '—'}</td><td>${num(w.km, 2)}</td><td>${num(w.pace, 2)}</td>` +
      `<td>${num(w.hr, 0)}</td><td>${num(w.hr_max, 0)}</td><td>${w.ef == null ? '—' : num(w.ef, 3)}</td>` +
      `<td style="color:${driftCol}">${w.drift == null ? '—' : num(w.drift, 1) + '%'}</td>` +
      `<td>${w.hr_n == null ? '—' : num(w.hr_n, 0)}</td>`));
  });
  t.appendChild(tb); host.appendChild(t);

  // Be explicit about why a column is empty rather than showing silent dashes.
  const thin = runs.filter(w => w.hr_n != null && w.hr_n < 6).length;
  if (thin) {
    host.appendChild(el('p', 'sub',
      `${thin} of these sessions reached the export with only a handful of heart-rate readings — too few for cardiac drift, and their zone split is indicative rather than precise. Densely recorded sessions (hundreds of readings) give both properly.`));
  }
}

/* ==================================================================
   Body
   ================================================================== */

function renderBody() {
  const { start, end } = rangeDates();
  const T = META.targets;
  const host = $('#body-tiles'); host.innerHTML = '';
  const rows = D.body;
  const latest = bodyNow();
  const first = bodyStart();
  const startBf = first?.bodyfat ?? T.body_fat_start;
  const prevRow = inRange(rows, prevDates()).slice(-1)[0];
  const toLose = fatToLose(latest);

  tile(host, {
    title: 'Body fat', accent: C.body, accentValue: true,
    value: latest ? num(latest.bodyfat, 1) : '—', unit: '%',
    delta: delta(latest?.bodyfat, prevRow?.bodyfat, { invert: true, dp: 1, unit: '%' }),
    goal: latest ? {
      pct: (startBf - latest.bodyfat) / (startBf - T.body_fat_pct),
      label: `under ${T.body_fat_pct}% by December`,
    } : null,
  });
  tile(host, {
    title: 'Lean mass', accent: C.body,
    value: latest ? num(latest.lean, 1) : '—', unit: 'kg',
    delta: delta(latest?.lean, prevRow?.lean, { dp: 1, unit: ' kg' }),
    goal: latest ? { pct: clamp(latest.lean / T.lean_floor_kg, 0, 1), label: `floor is ${T.lean_floor_kg} kg — protect this` } : null,
  });
  tile(host, {
    title: 'Fat mass', accent: C.body,
    value: latest ? num(latest.fat, 1) : '—', unit: 'kg',
    note: latest ? `${num(toLose, 1)} kg to lose to reach ${T.body_fat_pct}%` : 'no weigh-in yet',
    spark: pick(rows, 'fat'),
    goal: latest ? {
      pct: clamp(1 - toLose / Math.max(0.1, (first?.fat ?? latest.fat) - targetFatKg(latest.lean)), 0, 1),
      label: `target ${num(targetFatKg(latest.lean), 1)} kg at today's lean mass`,
    } : null,
  });
  tile(host, {
    title: 'Weight', accent: C.body,
    value: latest ? num(latest.weight, 1) : '—', unit: 'kg',
    note: 'an output, not a target', spark: pick(rows, 'weight'),
  });

  smallMultiples($('#body-chart'), {
    rows, height: 112,
    panels: [
      { key: 'bodyfat', label: 'Body fat %', note: changeNote('bodyfat', 1, ' pp', 'down'),
        color: C.body, target: T.body_fat_pct, targetLabel: `target ${T.body_fat_pct}%` },
      { key: 'fat', label: 'Fat mass kg', note: changeNote('fat', 2, ' kg', 'down'),
        color: C.body, dp: 2, target: latest ? targetFatKg(latest.lean) : null, targetLabel: 'target' },
      { key: 'lean', label: 'Lean mass kg', note: changeNote('lean', 2, ' kg', 'up'),
        color: C.fuel, dp: 2, target: T.lean_floor_kg, targetLabel: `floor ${T.lean_floor_kg}`, targetColor: C.warning },
    ],
    emptyMsg: 'Step on the ActivX scale to start this chart.',
  });
  buildTable('body-table', ['Date', 'Body fat %', 'Fat kg', 'Lean kg', 'Weight kg'],
    rows.map(r => [r.d, num(r.bodyfat, 1), num(r.fat, 2), num(r.lean, 2), num(r.weight, 1)]));

  const wb = D.baseline.bands.weight;
  lineChart($('#weight-chart'), {
    rows, series: [{ key: 'weight', label: 'Weight', color: C.body }],
    dp: 1, accent: C.body, band: wb ? { lo: wb.p25, hi: wb.p75, mid: wb.p50 } : null,
    emptyMsg: 'No weigh-ins yet this season.',
  });
  buildTable('weight-table', ['Date', 'Weight kg', 'BMI'], rows.map(r => [r.d, num(r.weight, 1), r.bmi ?? '—']));

  renderMuscles(start, end);
  renderStrengthLog(start, end);
  $('#range-note').textContent = rangeLabel();
}

/**
 * "16.0 → 16.4 since 2 Jan · +0.4 pp (+2.5%)" — the change since the season
 * started, written into the panel caption rather than sitting in its own box.
 * Each metric uses its own earliest reading, because a weigh-in without
 * impedance gives a weight but no body fat.
 */
function changeNote(key, dp, absUnit, good) {
  const first = D.body.find(r => r[key] != null);
  const last = [...D.body].reverse().find(r => r[key] != null);
  if (!first || !last) return '';
  if (first.d === last.d) return `${num(last[key], dp)} on ${fmtDate(last.d)} — one reading so far`;

  const d = last[key] - first[key];
  const rel = first[key] ? d / first[key] * 100 : null;
  const flat = Math.abs(d) < 1e-9;
  const cls = flat ? 'flat' : ((d < 0) === (good === 'down')) ? 'up' : 'down';
  const sign = d > 0 ? '+' : '−';
  const change = flat ? 'no change'
    : `${sign}${num(Math.abs(d), dp)}${absUnit}${rel == null ? '' : ` (${sign}${num(Math.abs(rel), 1)}%)`}`;
  return `${num(first[key], dp)} → ${num(last[key], dp)} since ${fmtDate(first.d)} · <b class="${cls}">${change}</b>`;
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
    if (!v) return C.untrained;
    return RAMP.body[clamp(Math.floor(v / max * RAMP.body.length), 0, RAMP.body.length - 1)];
  };

  const wrap = el('div', 'bodymap');
  [['Front', BODY_FRONT], ['Back', BODY_BACK]].forEach(([name, fig_]) => {
    const fig = el('figure');
    const svg = S('svg', { viewBox: BODY_VIEWBOX, role: 'img', 'aria-label': `${name} muscle map` }, fig);
    S('path', { d: fig_.outline, class: 'body-outline' }, svg);
    // One hover target per group, not per blob, so the whole muscle lights up.
    const byGroup = {};
    fig_.shapes.forEach(p => (byGroup[p.g] = byGroup[p.g] || []).push(p.d));
    Object.entries(byGroup).forEach(([g, ds]) => {
      const node = S('path', { d: ds.join(' '), class: 'muscle', fill: shade(g), 'fill-rule': 'evenodd' }, svg);
      node.addEventListener('mouseenter', ev => {
        const b = ev.target.getBoundingClientRect();
        showTip(b.left + b.width / 2, b.top,
          `<div class="tt">${g}</div><div class="tr"><span>Trained</span><b>${load[g] ? num(load[g], 0) + ' min' : 'not this period'}</b></div>`);
      });
      node.addEventListener('mouseleave', hideTip);
    });
    fig.appendChild(el('figcaption', null, name));
    wrap.appendChild(fig);
  });
  host.appendChild(wrap);

  const lg = el('div', 'muscle-legend');
  lg.appendChild(el('span', null, 'untrained'));
  const ramp = el('div', 'ramp');
  [C.untrained, ...RAMP.body].forEach(c => ramp.appendChild(el('i')).style.background = c);
  lg.appendChild(ramp);
  lg.appendChild(el('span', null, 'most work'));
  host.appendChild(lg);

  if (!sessions.length && !manual.length) {
    host.appendChild(el('p', 'sub', 'Nothing trained in this period. Jogs light the legs automatically; for gym work, name your Bevel routine after the muscle groups and the map fills itself.'));
  }

  buildTable('muscle-table', ['Muscle group', 'Minutes', 'Share of max'],
    META.muscles.map(g => [g, load[g] ? num(load[g], 0) : '0',
      load[g] ? num(load[g] / max * 100, 0) + '%' : '—']));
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
      `<td>${fmtDate(w.d)}</td><td class="wrap">${w.brand || '—'}</td><td>${num(w.min, 0)}</td>` +
      `<td>${num(w.hr, 0)}</td><td>${num(w.kcal, 0)}</td><td class="wrap">${(w.muscles || []).join(', ') || '—'}</td>`));
  });
  t.appendChild(tb); host.appendChild(t);
}

/* ==================================================================
   Fuel
   ================================================================== */

function renderFuel() {
  const { start, end } = rangeDates();
  const byDate = {}; D.daily.forEach(r => byDate[r.d] = r);
  const rows = join(start, end, byDate);
  const cur = inRange(D.daily, { start, end }).filter(r => r.kcal_in != null);
  const prev = inRange(D.daily, prevDates()).filter(r => r.kcal_in != null);
  const T = META.targets;

  const host = $('#fuel-tiles'); host.innerHTML = '';
  const avgBal = mean(pick(cur, 'balance'));
  tile(host, {
    title: 'Deficit vs target', accent: C.fuel, accentValue: true,
    value: avgBal == null ? '—' : (avgBal > 0 ? '+' : '−') + num(Math.abs(avgBal), 0), unit: 'kcal/day',
    delta: delta(avgBal, mean(pick(prev, 'balance')), { invert: true, dp: 0, unit: ' kcal' }),
    note: avgBal == null ? 'nothing logged in this period' : `target −${T.deficit_kcal}`,
    goal: { pct: clamp(-(avgBal || 0) / T.deficit_kcal, 0, 1), label: `green band is −${T.deficit_band[0]} to −${T.deficit_band[1]} kcal` },
  });
  const avgIn = mean(pick(cur, 'kcal_in'));
  tile(host, {
    title: 'Average intake', accent: C.fuel,
    value: avgIn == null ? '—' : num(avgIn, 0), unit: 'kcal',
    delta: delta(avgIn, mean(pick(prev, 'kcal_in')), { dp: 0, unit: ' kcal' }),
    spark: pick(cur, 'kcal_in'),
  });
  const avgP = mean(pick(cur, 'protein'));
  tile(host, {
    title: 'Protein', accent: C.fuel,
    value: avgP == null ? '—' : num(avgP, 0), unit: 'g/day',
    note: `target ${T.protein_g} g — this is what protects lean mass`, spark: pick(cur, 'protein'),
    goal: { pct: clamp((avgP || 0) / T.protein_g, 0, 1), label: `${num(clamp((avgP || 0) / T.protein_g, 0, 1) * 100, 0)}% of target` },
  });
  const avgF = mean(pick(cur, 'fiber'));
  tile(host, {
    title: 'Fiber', accent: C.fuel,
    value: avgF == null ? '—' : num(avgF, 0), unit: 'g/day',
    note: `target ${T.fiber_g} g`, spark: pick(cur, 'fiber'),
    goal: { pct: clamp((avgF || 0) / T.fiber_g, 0, 1), label: `${num(clamp((avgF || 0) / T.fiber_g, 0, 1) * 100, 0)}% of target` },
  });

  barChart($('#balance-chart'), {
    rows, key: 'balance', label: 'Balance', color: C.fuel,
    colorOf: v => balanceState(v).color,
    target: -T.deficit_kcal, targetLabel: `target −${T.deficit_kcal}`, targetColor: C.good,
    extra: r => `<div class="tr"><span>Eaten</span><b>${num(r.kcal_in, 0)} kcal</b></div>` +
      `<div class="tr"><span>Burned (${r.tdee_src === 'calibrated' ? 'calibrated' : 'modelled'})</span><b>${num(r.tdee, 0)} kcal</b></div>` +
      `<div class="tt" style="margin:5px 0 2px">how that burn is made up</div>` +
      `<div class="tr"><span>Resting (BMR)</span><b>${num(r.bmr, 0)}</b></div>` +
      `<div class="tr"><span>Digestion (TEF)</span><b>${num(r.tef, 0)}</b></div>` +
      `<div class="tr"><span>Walking about</span><b>${num(r.neat, 0)} · ${num(r.neat_steps, 0)} steps</b></div>` +
      `<div class="tr"><span>Workouts (measured)</span><b>${num(r.eat, 0)}</b></div>` +
      (r.steps_workout ? `<div class="tr"><span>Steps inside workouts</span><b>${num(r.steps_workout, 0)} — not charged twice</b></div>` : ''),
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
  $('#range-note').textContent = rangeLabel();
}

function renderMicros(start, end) {
  const host = $('#micro-grid');
  const cur = D.nutrition.filter(n => n.d >= start && n.d <= end);
  const p = prevDates();
  const prev = D.nutrition.filter(n => n.d >= p.start && n.d <= p.end);
  if (!cur.length) return empty(host, 'No food logged in this period. Bevel carries 29 micronutrients — they appear here the day you log.');
  host.innerHTML = '';

  const tableRows = [];
  const discarded = [];
  META.micros.forEach(m => {
    const raw = cur.map(n => ({ d: n.d, v: n[m.key] })).filter(x => x.v != null);
    // The median handles a skewed day, but not a period of one or two days.
    // A frankly impossible figure — 102,552 mg of calcium in an afternoon — is
    // a mis-scaled entry in the food database, so drop it and say so.
    const bound = m.ceiling ? m.ceiling * 4 : m.rda ? m.rda * 15 : Infinity;
    const vals = raw.filter(x => x.v <= bound).map(x => x.v);
    raw.filter(x => x.v > bound).forEach(x =>
      discarded.push(`${m.label} ${num(x.v, 0)} ${m.unit} on ${fmtDate(x.d)}`));
    if (!vals.length) return;
    const typical = medianOf(vals);
    const prevVals = prev.map(n => n[m.key]).filter(v => v != null && v <= bound);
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

  // One note element, reused — re-rendering on a range change must not stack them up.
  const prior = document.getElementById('micro-note');
  if (prior) prior.remove();
  if (discarded.length) {
    const note = el('p', 'sub',
      `<b style="color:${C.ink}">${plural(discarded.length, 'reading')} excluded as impossible</b> — ` +
      `${discarded.slice(0, 3).join(', ')}${discarded.length > 3 ? ', …' : ''}. ` +
      `Almost certainly a mis-scaled entry in Bevel's food database rather than anything you ate.`);
    note.id = 'micro-note';
    note.style.marginTop = '14px';
    host.insertAdjacentElement('afterend', note);
  }

  buildTable('micro-table', ['Nutrient', 'Typical day', 'RDA', 'Ceiling', 'Status', 'vs previous'], tableRows);
}

/* ==================================================================
   Recovery
   ================================================================== */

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
    title: 'Nights at 7 h+', accent: C.sleep, accentValue: true,
    value: sl.length ? num(sl.filter(v => v >= T.sleep_min).length, 0) : '—', unit: sl.length ? `of ${sl.length}` : '',
    note: sl.length ? `averaging ${hm(mean(sl))}` : 'no nights with the watch on',
    goal: sl.length ? { pct: sl.filter(v => v >= T.sleep_min).length / sl.length, label: 'every night at 7 h is the target' } : null,
  });
  const debt = sl.length ? sum(sl.map(v => Math.min(0, v - T.sleep_min))) : null;
  tile(host, {
    title: 'Sleep debt', accent: C.sleep,
    value: debt == null ? '—' : num(Math.abs(debt) / 60, 1), unit: 'h',
    note: `shortfall against 7 h across ${plural(sl.length, 'night')}`,
    spark: sl,
  });
  const shr = pick(cur, 'sleep_hr');
  tile(host, {
    title: 'Sleeping HR', accent: C.sleep,
    value: shr.length ? num(mean(shr), 0) : '—', unit: 'bpm',
    delta: delta(mean(shr), mean(pick(prev, 'sleep_hr')), { invert: true, dp: 0, unit: ' bpm' }),
    note: B.sleep_hr ? `your 2023–26 median was ${num(B.sleep_hr.p50, 0)}` : '', spark: shr,
  });
  const hrv = pick(cur, 'hrv');
  tile(host, {
    title: 'HRV', accent: C.sleep,
    value: hrv.length ? num(mean(hrv), 0) : '—', unit: 'ms',
    delta: delta(mean(hrv), mean(pick(prev, 'hrv')), { dp: 0, unit: ' ms' }),
    note: B.hrv ? `your 2023–26 median was ${num(B.hrv.p50, 0)}` : '', spark: hrv,
  });

  lineChart($('#sleep-chart'), {
    rows, series: [{ key: 'sleep', label: 'Asleep', color: C.sleep }],
    accent: C.sleep, target: T.sleep_min, targetLabel: '7 h target',
    band: B.sleep ? { lo: B.sleep.p25, hi: B.sleep.p75, mid: B.sleep.p50 } : null,
    fmt: v => hm(v), yFmt: hAxis,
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
    ], fmt: v => hm(v), yFmt: hAxis,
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
  $('#range-note').textContent = rangeLabel();
}

function renderClock(rows) {
  const host = $('#clock-chart');
  const nights = rows.filter(r => r.bed && r.wake);
  if (!nights.length) return empty(host, 'No bed and wake times in this period.');
  const { svg, w, h } = frame(host, 180);
  const pad = { l: 36, r: 12, t: 12, b: 16 };
  const toH = t => { const [a, b] = t.split(':').map(Number); return a + b / 60; };
  // 20:00 → 12:00 axis so a midnight bedtime doesn't wrap, running downward
  // so each bar hangs through the night the way a night feels.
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
    const a = clamp(norm(toH(r.bed)), y0, y1), b = clamp(norm(toH(r.wake)), y0, y1);
    const x = X(i);
    S('line', {
      x1: x, x2: x, y1: Y(a), y2: Y(b), stroke: C.sleep,
      'stroke-width': Math.max(3, Math.min(14, (w - pad.l - pad.r) / nights.length - 3)),
      'stroke-linecap': 'round', opacity: 0.85,
    }, svg);
    const hit = S('rect', { x: x - 8, y: pad.t, width: 16, height: h - pad.t - pad.b, fill: 'transparent' }, svg);
    hit.addEventListener('mouseenter', ev => showTip(ev.clientX, svg.getBoundingClientRect().top + pad.t,
      `<div class="tt">${fmtDate(r.d)}</div><div class="tr"><span>Bed</span><b>${r.bed}</b></div><div class="tr"><span>Up</span><b>${r.wake}</b></div><div class="tr"><span>Asleep</span><b>${hm(r.sleep)}</b></div>`));
    hit.addEventListener('mouseleave', hideTip);
  });
  host.appendChild(el('div', 'goalnote',
    `${plural(nights.length, 'night')} · median bed <b style="color:${C.ink}">${medianTime(nights.map(n => norm(toH(n.bed))))}</b>, up <b style="color:${C.ink}">${medianTime(nights.map(n => norm(toH(n.wake))))}</b>`));

  buildTable('clock-table', ['Night', 'Bed', 'Up', 'Asleep'],
    nights.map(r => [r.d, r.bed, r.wake, hm(r.sleep)]));
}

function medianTime(hours) {
  const m = medianOf(hours) % 24;
  return `${String(Math.floor(m)).padStart(2, '0')}:${String(Math.round((m % 1) * 60)).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ banner */

function renderBanner() {
  const host = $('#banner');
  if (!host) return;
  host.innerHTML = '';
  const days = D.daily.length;
  const msgs = [];
  if (days < 14) {
    msgs.push(`<b>${plural(days, 'day')} into the season.</b> Most panels need a week or two before they say anything useful. The faint bands are your 2023–26 baseline, shown so you can see where you are starting from.`);
  }
  const noWatch = D.daily.filter(r => !r.sleep).length;
  if (days >= 7 && noWatch / days > 0.3) {
    msgs.push(`<b>${noWatch} of ${days} nights have no watch data.</b> Sleep, HRV and sleeping heart rate all go dark on those nights.`);
  }
  msgs.forEach(m => host.appendChild(el('div', 'banner', m)));
}

/* ==================================================================
   Body map geometry — built from the muscle groups themselves, so the
   silhouette and the data layer are the same shapes.
   ================================================================== */

/* ==================================================================
   Boot
   ================================================================== */

const RENDERERS = {
  home: () => { renderBanner(); renderPulse(); renderHabits(); buildExports($('#exports')); },
  stamina: renderStamina,
  body: renderBody,
  fuel: renderFuel,
  recovery: renderRecovery,
};

function renderPage() {
  (RENDERERS[PAGE] || RENDERERS.home)();
}

async function boot() {
  const names = ['meta', 'daily', 'workouts', 'nutrition', 'body', 'strength_manual', 'baseline'];
  const loaded = await Promise.all(names.map(n =>
    fetch(`data/${n}.json`, { cache: 'no-cache' }).then(r => {
      if (!r.ok) throw new Error(`${n}.json — ${r.status}`);
      return r.json();
    })));
  names.forEach((n, i) => D[n] = loaded[i]);
  META = D.meta;

  const dates = D.daily.map(r => r.d);
  STATE.anchor = dates.length ? dates[dates.length - 1] : META.season_start;

  initRange();
  buildHeader();
  buildOnward();

  const foot = $('#foot-meta');
  if (foot) {
    foot.textContent =
      `Season starts ${META.season_start}. Max heart rate ${META.max_hr} bpm, zones derived from it. ` +
      `A session slower than ${META.jog_pace}:00 min/km is tagged a jog. Energy burn is an estimate — ` +
      `Mifflin–St Jeor basal rate, a step-based movement cost, and measured workout energy — then re-solved ` +
      `against actual fat-mass change once there is enough logging.`;
  }

  renderPage();

  let t;
  addEventListener('resize', () => { clearTimeout(t); t = setTimeout(renderPage, 180); });
}

boot().catch(err => {
  document.querySelector('.wrap').prepend(
    el('div', 'banner', `<b>Could not load data.</b> ${err.message}. If you are opening this file directly, serve the folder instead: <code>python -m http.server</code> inside <code>docs/</code>.`));
  console.error(err);
});
