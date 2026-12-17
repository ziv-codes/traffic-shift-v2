#!/usr/bin/env node
/**
 * Benchmark of the four algorithms on 30 seeds for every level x scenario.
 *
 *   node experiments/benchmark.js [--seeds 30] [--duration 120]
 *
 * Writes (all in results/):
 *   raw.csv         one line per run
 *   benchmark.json  aggregated numbers + pairwise Wilcoxon tests (read by the game's Benchmark tab)
 *   benchmark.js    the same as `window.TS_BENCH = ...` so the page also works from file://
 *   summary.md      tables for the README
 */
'use strict';
const fs = require('fs');
const path = require('path');
const core = require('../src/sim/core.js');
const controllers = require('../src/sim/controllers.js');
const runner = require('../src/sim/runner.js');
const stats = require('../src/sim/stats.js');

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? +process.argv[i + 1] : def; };
const SEEDS = arg('seeds', 30);
const DURATION = arg('duration', 120);
const OUT = path.join(__dirname, '..', 'results');
fs.mkdirSync(OUT, { recursive: true });

const ORDER = controllers.ORDER;
const levels = Object.keys(core.LEVELS), scens = Object.keys(core.SCENARIOS);
const csv = ['level,scenario,controller,seed,cars_per_min,avg_wait_s,exited,backlog,switches'];
const cells = {};
const t0 = Date.now();

for (const level of levels) for (const scen of scens) {
  const per = {};
  ORDER.forEach((k) => { per[k] = { thr: [], wait: [], sw: [] }; });
  for (let seed = 1; seed <= SEEDS; seed++) {
    for (const k of ORDER) {
      const r = runner.run({ level, scen, ctrl: k, duration: DURATION, seed });
      per[k].thr.push(r.thr); per[k].wait.push(r.wait); per[k].sw.push(r.switches);
      csv.push([level, scen, k, seed, r.thr.toFixed(2), r.wait.toFixed(2), r.exited, r.backlog, r.switches].join(','));
    }
  }
  const cell = { level, scen, ctrl: {}, tests: {} };
  ORDER.forEach((k) => {
    const v = per[k];
    cell.ctrl[k] = {
      thr: { mean: stats.mean(v.thr), std: stats.std(v.thr), ci: stats.ci95(v.thr), median: stats.median(v.thr), values: v.thr },
      wait: { mean: stats.mean(v.wait), std: stats.std(v.wait) },
      switches: stats.mean(v.sw)
    };
  });
  for (const a of ORDER) for (const b of ORDER) {
    if (a >= b) continue;
    const w = stats.wilcoxon(per[a].thr, per[b].thr);
    cell.tests[a + '|' + b] = { p: w.p, n: w.n, aBetter: stats.mean(per[a].thr) > stats.mean(per[b].thr) };
  }
  cells[level + '|' + scen] = cell;
}

const meta = { seeds: SEEDS, duration: DURATION, generated: new Date().toISOString().slice(0, 10), order: ORDER };
const json = { meta, cells };
fs.writeFileSync(path.join(OUT, 'raw.csv'), csv.join('\n') + '\n');
fs.writeFileSync(path.join(OUT, 'benchmark.json'), JSON.stringify(json));
fs.writeFileSync(path.join(OUT, 'benchmark.js'), 'window.TS_BENCH = ' + JSON.stringify(json) + ';\n');

// ---- summary.md ----
const names = {}; ORDER.forEach((k) => { names[k] = controllers.INFO[k].name; });
const f1 = (x) => x.toFixed(1);
const lines = ['# תוצאות הבנצ׳מרק', '',
  `${SEEDS} זרעים (1–${SEEDS}), ${DURATION} שניות לכל ריצה, אותה תנועה לכל האלגוריתמים בכל זרע. מכוניות בדקה, ממוצע ± חצי רווח סמך 95%. מודגש: הטוב ביותר בתא.`, ''];
const wins = {}, rankSum = {};
ORDER.forEach((k) => { wins[k] = 0; rankSum[k] = 0; });
for (const level of levels) {
  lines.push(`## ${core.LEVELS[level].name}`, '', '| תרחיש | ' + ORDER.map((k) => names[k]).join(' | ') + ' | הטוב ביותר מול השני (Wilcoxon) |', '|---|' + ORDER.map(() => '---').join('|') + '|---|');
  for (const scen of scens) {
    const c = cells[level + '|' + scen];
    const ranked = ORDER.slice().sort((a, b) => c.ctrl[b].thr.mean - c.ctrl[a].thr.mean);
    wins[ranked[0]]++;
    ranked.forEach((k, i) => { rankSum[k] += i + 1; });
    const key = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
    const p = c.tests[key(ranked[0], ranked[1])].p;
    const cols = ORDER.map((k) => {
      const t = c.ctrl[k].thr;
      const txt = `${f1(t.mean)} ± ${f1((t.ci[1] - t.ci[0]) / 2)}`;
      return k === ranked[0] ? `**${txt}**` : txt;
    });
    lines.push(`| ${core.SCENARIOS[scen].name} | ${cols.join(' | ')} | ${names[ranked[0]]} (p ${p < 0.001 ? '< 0.001' : '= ' + p.toFixed(3)}) |`);
  }
  lines.push('');
}
const cellsN = levels.length * scens.length;
lines.push(`## סיכום על כל ${cellsN} התאים`, '', '| אלגוריתם | ניצחונות | דירוג ממוצע (1 = הטוב) |', '|---|---|---|');
ORDER.slice().sort((a, b) => rankSum[a] - rankSum[b]).forEach((k) => lines.push(`| ${names[k]} | ${wins[k]} | ${(rankSum[k] / cellsN).toFixed(2)} |`));
lines.push('', '### זמן המתנה ממוצע לרכב (שניות), רשת 2×2', '', '| תרחיש | ' + ORDER.map((k) => names[k]).join(' | ') + ' |', '|---|' + ORDER.map(() => '---').join('|') + '|');
for (const scen of scens) {
  const c = cells['2x2|' + scen];
  lines.push(`| ${core.SCENARIOS[scen].name} | ${ORDER.map((k) => f1(c.ctrl[k].wait.mean)).join(' | ')} |`);
}
fs.writeFileSync(path.join(OUT, 'summary.md'), lines.join('\n') + '\n');
console.log(`done: ${levels.length * scens.length * ORDER.length * SEEDS} runs in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(lines.join('\n'));
