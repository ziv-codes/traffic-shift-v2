#!/usr/bin/env node
/**
 * Draws the figures of the report as plain SVG files (no libraries) into docs/figures/ and writes
 * results/ea-sweep.md from the sweep runs in results/sweep/.
 *
 *   node experiments/report-figures.js
 *
 * Inputs: results/benchmark.json (the benchmark), results/ea.json + results/sweep/*.json (EA training runs).
 * The feature ablation re-simulates the installed EA genome on the benchmark seeds (about 20 s).
 * Run it after the sweep (npm run sweep runs both).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const core = require('../src/sim/core.js');
const controllers = require('../src/sim/controllers.js');
const runner = require('../src/sim/runner.js');
const stats = require('../src/sim/stats.js');

const root = path.join(__dirname, '..');
const OUT = path.join(root, 'docs', 'figures');
fs.mkdirSync(OUT, { recursive: true });
const B = JSON.parse(fs.readFileSync(path.join(root, 'results', 'benchmark.json'), 'utf8'));
const ORDER = controllers.ORDER;
const NAMES = { fixed: 'Fixed-time', webster: 'Webster', actuated: 'Actuated', maxpressure: 'Max-pressure', ea: 'EA' };
const COLORS = { fixed: '#6B7F94', webster: '#B77D0E', actuated: '#7B4BC0', maxpressure: '#2F5E8C', ea: '#B0307A' };
const LEVELS = Object.keys(core.LEVELS), SCENS = Object.keys(core.SCENARIOS);
const SCEN_SHORT = { normal: 'normal', rush: 'rush hour', event: 'wave from the east' };
const NCELLS = LEVELS.length * SCENS.length;
const LEVEL_SHORT = { '1x1': '1 intersection', '1x2': '2 intersections', '2x2': '2×2 grid', '2x3': '2×3 grid' };
const FONT = 'font-family="Helvetica, Arial, sans-serif"';
const f1 = (v) => v.toFixed(1);

function svg(w, h, body, title) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${title}">\n` +
    `<rect width="${w}" height="${h}" fill="#ffffff"/>\n${body}\n</svg>\n`;
}
const text = (x, y, s, o) => { o = o || {}; return `<text x="${x}" y="${y}" ${FONT} font-size="${o.size || 12}" fill="${o.fill || '#1b2430'}" text-anchor="${o.anchor || 'start'}"${o.halo ? ' stroke="#ffffff" stroke-width="4" paint-order="stroke"' : ''}${o.weight ? ` font-weight="${o.weight}"` : ''}${o.rot ? ` transform="rotate(${o.rot} ${x} ${y})"` : ''}>${s}</text>`; };
const line = (x1, y1, x2, y2, c, w, dash) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c || '#dfe4ea'}" stroke-width="${w || 1}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
/** axis labels: whole numbers as such, otherwise one decimal (never round 43.75 to 44) */
const tickFmt = (v) => (Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : v.toFixed(1));
function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(v))); const m = v / p; for (const s of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m <= s) return s * p; return 10 * p; }
function write(name, content) { fs.writeFileSync(path.join(OUT, name), content); console.log('wrote docs/figures/' + name); }

/** a small panel with y axis; returns helpers */
function axes(x0, y0, w, h, ymin, ymax, ticks, fmt) {
  let s = '';
  for (let i = 0; i <= ticks; i++) {
    const v = ymin + (ymax - ymin) * i / ticks, y = y0 + h - h * (v - ymin) / (ymax - ymin);
    s += line(x0, y, x0 + w, y) + text(x0 - 6, y + 4, fmt ? fmt(v) : String(Math.round(v)), { anchor: 'end', size: 11, fill: '#5d6b7c' });
  }
  return { s, Y: (v) => y0 + h - h * (v - ymin) / (ymax - ymin) };
}

// ---------- Figure 1: benchmark, all level x scenario cells ----------
(function fig1() {
  const pw = 440, ph = 190, gx = 60, gy = 66, W = 2 * pw + 3 * gx - 20, H = 2 * ph + 3 * gy + 30;
  let body = text(W / 2, 26, 'Cars per minute, mean and 95% confidence interval over 30 traffic numbers (1–30)', { anchor: 'middle', size: 15, weight: 700 });
  let lx = 60; ORDER.forEach((k) => { body += `<rect x="${lx}" y="38" width="11" height="11" fill="${COLORS[k]}"/>` + text(lx + 16, 48, NAMES[k], { size: 12 }); lx += 130; });
  LEVELS.forEach((level, li) => {
    const x0 = gx + 20 + (li % 2) * (pw + gx), y0 = 70 + gy / 2 + Math.floor(li / 2) * (ph + gy);
    let ymax = 0; SCENS.forEach((sc) => ORDER.forEach((k) => { ymax = Math.max(ymax, B.cells[level + '|' + sc].ctrl[k].thr.ci[1]); }));
    ymax = niceMax(ymax * 1.05);
    const ax = axes(x0, y0, pw, ph, 0, ymax, 4);
    body += text(x0, y0 - 10, LEVEL_SHORT[level], { size: 13, weight: 700 }) + ax.s;
    const slot = pw / SCENS.length, bw = slot / (ORDER.length + 1.4);
    SCENS.forEach((sc, si) => {
      const cell = B.cells[level + '|' + sc];
      ORDER.forEach((k, ki) => {
        const t = cell.ctrl[k].thr, bx = x0 + slot * si + bw * 0.7 + bw * ki, cx = bx + bw / 2;
        body += `<rect x="${bx.toFixed(1)}" y="${ax.Y(t.mean).toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${(y0 + ph - ax.Y(t.mean)).toFixed(1)}" fill="${COLORS[k]}"/>`;
        body += line(cx, ax.Y(t.ci[0]), cx, ax.Y(t.ci[1]), '#1b2430', 1) + line(cx - 2.5, ax.Y(t.ci[0]), cx + 2.5, ax.Y(t.ci[0]), '#1b2430', 1) + line(cx - 2.5, ax.Y(t.ci[1]), cx + 2.5, ax.Y(t.ci[1]), '#1b2430', 1);
      });
      body += text(x0 + slot * si + slot / 2, y0 + ph + 18, SCEN_SHORT[sc], { anchor: 'middle', size: 12, fill: '#5d6b7c' });
    });
  });
  write('fig1-benchmark.svg', svg(W, H, body, 'Benchmark of five controllers in ' + NCELLS + ' cells'));
})();

// ---------- Figure 2: EA minus Max-pressure, paired, per cell ----------
(function fig2() {
  const rows = [];
  LEVELS.forEach((level) => SCENS.forEach((sc) => {
    const c = B.cells[level + '|' + sc].ctrl, d = c.ea.thr.values.map((v, i) => v - c.maxpressure.thr.values[i]);
    const m = stats.mean(d), ci = stats.ci95(d), p = stats.wilcoxon(c.ea.thr.values, c.maxpressure.thr.values).p;
    rows.push({ label: LEVEL_SHORT[level] + ' · ' + SCEN_SHORT[sc], m, lo: ci[0], hi: ci[1], p });
  }));
  const L = 250, R = 40, T = 56, rh = 24, W = 820, H = T + rows.length * rh + 50;
  const xmin = Math.min(-0.5, ...rows.map((r) => r.lo)) - 0.2, xmax = Math.max(...rows.map((r) => r.hi)) + 0.4;
  const X = (v) => L + (W - L - R) * (v - xmin) / (xmax - xmin);
  let body = text(W / 2, 24, 'EA minus Max-pressure, cars per minute (paired over 30 traffic numbers, 95% CI)', { anchor: 'middle', size: 15, weight: 700 });
  body += text(W / 2, 42, 'right of the dashed line = EA is better; filled dot = Wilcoxon p &lt; 0.05', { anchor: 'middle', size: 12, fill: '#5d6b7c' });
  for (let v = Math.ceil(xmin); v <= xmax; v += 1) body += line(X(v), T - 6, X(v), T + rows.length * rh, '#eef1f4') + text(X(v), T + rows.length * rh + 18, String(v), { anchor: 'middle', size: 11, fill: '#5d6b7c' });
  body += line(X(0), T - 8, X(0), T + rows.length * rh, '#1b2430', 1.2, '4 3');
  rows.forEach((r, i) => {
    const y = T + rh * i + rh / 2, sig = r.p < 0.05;
    body += text(L - 10, y + 4, r.label, { anchor: 'end', size: 12 }) + line(X(r.lo), y, X(r.hi), y, '#B0307A', 2);
    body += `<circle cx="${X(r.m).toFixed(1)}" cy="${y}" r="5" fill="${sig ? '#B0307A' : '#ffffff'}" stroke="#B0307A" stroke-width="2"/>`;
  });
  body += text(W / 2, H - 8, 'difference in cars per minute', { anchor: 'middle', size: 12, fill: '#5d6b7c' });
  write('fig2-ea-vs-maxpressure.svg', svg(W, H, body, 'Paired difference between EA and Max-pressure'));
})();

// ---------- sweep-based figures ----------
const sweepDir = path.join(root, 'results', 'sweep');
// reference scores of the five controllers on the same validation seeds (201-230)
const REF = (function () {
  const cells = []; LEVELS.forEach((l) => SCENS.forEach((sc) => cells.push({ level: l, scen: sc })));
  const out = {};
  ORDER.forEach((k) => { let sum = 0, n = 0; cells.forEach((c) => { for (let seed = 201; seed <= 230; seed++) { sum += runner.run({ level: c.level, scen: c.scen, ctrl: k, duration: 120, seed }).thr; n++; } }); out[k] = sum / n; });
  return out;
})();
const runs = fs.existsSync(sweepDir) ? fs.readdirSync(sweepDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(sweepDir, f), 'utf8'))) : [];
const byCfg = {}; runs.forEach((r) => { (byCfg[r.config] = byCfg[r.config] || []).push(r); });

function lineSeries(x0, y0, w, h, series, xmax, ymin, ymax, ticks) {
  const ax = axes(x0, y0, w, h, ymin, ymax, ticks, tickFmt);
  let s = ax.s;
  const X = (i) => x0 + w * i / (xmax - 1 || 1);
  series.forEach((se) => {
    s += `<polyline fill="none" stroke="${se.color}" stroke-width="${se.width || 1.6}"${se.dash ? ` stroke-dasharray="${se.dash}"` : ''} points="${se.values.map((v, i) => X(i).toFixed(1) + ',' + ax.Y(v).toFixed(1)).join(' ')}"/>`;
  });
  for (let g = 0; g < xmax; g += Math.max(1, Math.round(xmax / 8))) s += text(X(g), y0 + h + 16, String(g + 1), { anchor: 'middle', size: 11, fill: '#5d6b7c' });
  return s;
}

(function fig3() {
  const d = byCfg.default; if (!d) return;
  const gens = d[0].history.length, W = 760, H = 380, x0 = 60, y0 = 70, w = 660, h = 240;
  let ymin = 1e9, ymax = 0; d.forEach((r) => r.history.forEach((p) => { ymin = Math.min(ymin, p.mean); ymax = Math.max(ymax, p.best); }));
  ymin = Math.floor(ymin - 1); ymax = Math.ceil(ymax + 1); while ((ymax - ymin) % 4) ymax++;
  const cols = ['#B0307A', '#2F5E8C', '#B77D0E'];
  const series = []; d.forEach((r, i) => { series.push({ color: cols[i % 3], values: r.history.map((p) => p.best), width: 1.8 }); series.push({ color: cols[i % 3], values: r.history.map((p) => p.mean), width: 1.2, dash: '4 3' }); });
  let body = text(W / 2, 24, 'EA training: fitness per generation, three random starts', { anchor: 'middle', size: 15, weight: 700 });
  body += text(W / 2, 44, 'solid = best genome, dashed = population mean; each generation is scored on 6 freshly drawn training seeds, so curves are noisy', { anchor: 'middle', size: 11, fill: '#5d6b7c' });
  body += lineSeries(x0, y0, w, h, series, gens, ymin, ymax, (ymax - ymin) / 2);
  body += text(x0 + w / 2, y0 + h + 38, 'generation', { anchor: 'middle', size: 12, fill: '#5d6b7c' }) + text(16, y0 + h / 2, 'fitness (cars/min)', { size: 12, fill: '#5d6b7c', rot: -90 });
  write('fig3-ea-convergence.svg', svg(W, H, body, 'EA convergence'));
})();

const SWEEP_GROUPS = [
  { title: 'Population size', cfgs: [['pop8', '8'], ['default', '24'], ['pop48', '48']] },
  { title: 'Generations', cfgs: [['gens10', '10'], ['default', '40'], ['gens80', '80']] },
  { title: 'Mutation probability per gene', cfgs: [['mut01', '0.1'], ['default', '0.3'], ['mut06', '0.6']] }
];
(function fig4() {
  if (!byCfg.default) return;
  const W = 760, H = 350, pw = 200, gap = 40, x0 = 56, y0 = 88, h = 190;
  const all = runs.map((r) => r.validation).concat([REF.maxpressure]); let ymin = Math.floor(Math.min(...all) - 0.5), ymax = Math.ceil(Math.max(...all) + 0.5);
  const rnd = byCfg.random ? stats.mean(byCfg.random.map((r) => r.validation)) : null;
  let body = text(W / 2, 24, 'EA sensitivity to its own parameters (validation seeds 201–230, 3 random starts each)', { anchor: 'middle', size: 15, weight: 700 });
  body += text(W / 2, 42, 'dot = mean of 3 starts, bar = min to max; grey dashed = random search with the same budget; blue line = Max-pressure', { anchor: 'middle', size: 11, fill: '#5d6b7c' });
  SWEEP_GROUPS.forEach((g, gi) => {
    const px = x0 + gi * (pw + gap), ax = axes(px, y0, pw, h, ymin, ymax, Math.round((ymax - ymin) / 0.5), tickFmt);
    body += text(px + pw / 2, y0 - 10, g.title, { anchor: 'middle', size: 12, weight: 700 }) + ax.s;
    if (rnd !== null) body += line(px, ax.Y(rnd), px + pw, ax.Y(rnd), '#5d6b7c', 1.2, '5 4');
    body += line(px, ax.Y(REF.maxpressure), px + pw, ax.Y(REF.maxpressure), '#2F5E8C', 1.5);
    g.cfgs.forEach(([cfg, lab], i) => {
      const v = (byCfg[cfg] || []).map((r) => r.validation); if (!v.length) return;
      const cx = px + pw * (i + 0.5) / g.cfgs.length, isDef = cfg === 'default';
      body += line(cx, ax.Y(Math.min(...v)), cx, ax.Y(Math.max(...v)), '#B0307A', 3);
      body += `<circle cx="${cx.toFixed(1)}" cy="${ax.Y(stats.mean(v)).toFixed(1)}" r="6" fill="${isDef ? '#B0307A' : '#ffffff'}" stroke="#B0307A" stroke-width="2"/>`;
      body += text(cx, y0 + h + 18, lab, { anchor: 'middle', size: 12 });
    });
  });
  body += text(16, y0 + h / 2, 'cars per minute', { size: 12, fill: '#5d6b7c', rot: -90 }) + text(W / 2, H - 12, 'filled dot = the configuration we used (population 24, 40 generations, mutation 0.3)', { anchor: 'middle', size: 11, fill: '#5d6b7c' });
  write('fig4-ea-sensitivity.svg', svg(W, H, body, 'EA parameter sensitivity'));
})();

// sweep table
(function sweepTable() {
  if (!byCfg.default) return;
  const label = { default: 'ברירת מחדל (24 · 40 · 0.3)', pop8: 'אוכלוסייה 8', pop48: 'אוכלוסייה 48', gens10: '10 דורות', gens80: '80 דורות', mut01: 'מוטציה 0.1', mut06: 'מוטציה 0.6', random: 'חיפוש אקראי (אותו תקציב)' };
  const lines = ['# ניסויי פרמטרים של ה־EA', '',
    'כל שורה היא 3 התחלות אקראיות (זרעי אקראיות 7, 8, 9) של האימון. הציון: מכוניות בדקה, ממוצע על ' + NCELLS + ' הצירופים ועל זרעי התיקוף 201–230 (זרעי הבדיקה 1–30 לא נגעו בניסוי הזה).', '',
    '| תצורה | ממוצע | מינימום | מקסימום | זמן אימון (שניות) |', '|---|---|---|---|---|'];
  ['random', 'pop8', 'default', 'pop48', 'gens10', 'gens80', 'mut01', 'mut06'].forEach((c) => {
    const r = byCfg[c]; if (!r) return; const v = r.map((x) => x.validation);
    lines.push(`| ${label[c]} | ${stats.mean(v).toFixed(2)} | ${Math.min(...v).toFixed(2)} | ${Math.max(...v).toFixed(2)} | ${stats.mean(r.map((x) => x.seconds)).toFixed(0)} |`);
  });
  lines.push('', 'לשם השוואה, אותם זרעי תיקוף (201–230) לבקרים הקלאסיים וה־EA המותקן:', '', '| בקר | מכוניות בדקה |', '|---|---|');
  ORDER.forEach((k) => lines.push(`| ${NAMES[k]}${k === 'ea' ? ' (המותקן)' : ''} | ${REF[k].toFixed(2)} |`));
  fs.writeFileSync(path.join(root, 'results', 'ea-sweep.md'), lines.join('\n') + '\n');
  console.log('wrote results/ea-sweep.md'); console.log(lines.slice(4).join('\n'));
})();

// ---------- Figure 5: feature ablation (zero one gene of the installed genome, no retraining) ----------
(function fig5() {
  const genome = controllers.make('ea').params.genome;
  const cells = []; LEVELS.forEach((l) => SCENS.forEach((s) => cells.push({ level: l, scen: s })));
  const score = (g) => { let sum = 0, n = 0; cells.forEach((c) => { for (let seed = 1; seed <= 30; seed++) { sum += runner.run({ level: c.level, scen: c.scen, ctrl: controllers.make('ea', g), duration: 120, seed }).thr; n++; } }); return sum / n; };
  const base = score(genome);
  const feats = controllers.EA_FEATURES;
  const rows = feats.map((name, k) => { const g = genome.slice(); g[k] = 0; return { name, v: score(g) }; });
  const mp = (function () { let sum = 0, n = 0; cells.forEach((c) => { for (let seed = 1; seed <= 30; seed++) { sum += runner.run({ level: c.level, scen: c.scen, ctrl: 'maxpressure', duration: 120, seed }).thr; n++; } }); return sum / n; })();
  fs.writeFileSync(path.join(root, 'results', 'ea-ablation.json'), JSON.stringify({ base, maxpressure: mp, features: rows }, null, 1));
  const W = 760, rh = 30, L = 190, T = 70, H = T + (rows.length + 1) * rh + 40, vmin = Math.floor(Math.min(base, ...rows.map((r) => r.v), mp) - 2), vmax = Math.ceil(base + 1);
  const X = (v) => L + (W - L - 40) * (v - vmin) / (vmax - vmin);
  let body = text(W / 2, 24, 'Feature ablation: set one weight of the evolved EA to zero (no retraining)', { anchor: 'middle', size: 15, weight: 700 });
  body += text(W / 2, 44, 'mean cars per minute over ' + NCELLS + ' cells × 30 traffic numbers; dashed line = Max-pressure', { anchor: 'middle', size: 12, fill: '#5d6b7c' });
  for (let v = vmin; v <= vmax; v += 2) body += line(X(v), T - 8, X(v), T + (rows.length + 1) * rh, '#eef1f4') + text(X(v), T + (rows.length + 1) * rh + 16, String(v), { anchor: 'middle', size: 11, fill: '#5d6b7c' });
  const all = [{ name: 'full EA (no ablation)', v: base, full: true }].concat(rows);
  all.forEach((r, i) => {
    const y = T + rh * i;
    body += text(L - 10, y + rh / 2 + 4, r.name, { anchor: 'end', size: 12 }) + `<rect x="${L}" y="${y + 5}" width="${(X(r.v) - L).toFixed(1)}" height="${rh - 10}" fill="${r.full ? '#B0307A' : '#d9a0bf'}"/>` + text(X(r.v) + 6, y + rh / 2 + 4, r.v.toFixed(2), { size: 11, fill: '#5d6b7c', halo: true });
  });
  body += line(X(mp), T - 8, X(mp), T + (rows.length + 1) * rh, '#2F5E8C', 1.5, '5 4');
  write('fig5-ea-ablation.svg', svg(W, H, body, 'Feature ablation of the EA'));
  console.log('ablation', JSON.stringify({ base: +base.toFixed(2), mp: +mp.toFixed(2), rows: rows.map((r) => r.name + ' ' + r.v.toFixed(2)) }));
})();
