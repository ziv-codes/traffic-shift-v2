#!/usr/bin/env node
/**
 * Tunes the parameters of the baseline controllers so that the player is compared against sensible,
 * not strawman, algorithms. Every parametric controller gets the same budget and the same objective:
 * mean throughput (cars per minute) over all 4 levels x 3 scenarios x 10 TRAINING seeds (101-110).
 * The benchmark (experiments/benchmark.js) uses different seeds (1-30), so tuning never sees them.
 *
 *   node experiments/tune.js          # prints the table and writes results/tuning.md
 */
'use strict';
const fs = require('fs');
const path = require('path');
const core = require('../src/sim/core.js');
const controllers = require('../src/sim/controllers.js');
const runner = require('../src/sim/runner.js');
const stats = require('../src/sim/stats.js');

const TRAIN_SEEDS = [101, 102, 103, 104, 105, 106, 107, 108, 109, 110];
const DURATION = 120;

const GRIDS = {
  fixed: { green: [8, 10, 12, 15, 18, 20, 25, 30, 40, 50] },
  actuated: { gap: [1, 1.5, 2, 2.5, 3, 4], maxGreen: [20, 25, 35, 45], det: [25, 35, 50] },
  maxpressure: { hyst: [0, 1, 2, 3, 4, 6], maxGreen: [30, 45, 60] }
};

function* product(grid) {
  const keys = Object.keys(grid);
  const idx = keys.map(() => 0);
  for (;;) {
    const p = {};
    keys.forEach((k, i) => { p[k] = grid[k][idx[i]]; });
    yield p;
    let i = keys.length - 1;
    while (i >= 0 && ++idx[i] === grid[keys[i]].length) { idx[i] = 0; i--; }
    if (i < 0) return;
  }
}

function score(key, params) {
  const vals = [];
  for (const level of Object.keys(core.LEVELS)) for (const scen of Object.keys(core.SCENARIOS)) for (const seed of TRAIN_SEEDS) {
    vals.push(runner.run({ level, scen, ctrl: controllers.make(key, params), duration: DURATION, seed }).thr);
  }
  return stats.mean(vals);
}

const lines = ['# כוונון הבקרים להשוואה', '',
  `מדד: ממוצע מכוניות בדקה על ${Object.keys(core.LEVELS).length} גדלי עיר × ${Object.keys(core.SCENARIOS).length} תרחישים × ${TRAIN_SEEDS.length} זרעי אימון (${TRAIN_SEEDS[0]}–${TRAIN_SEEDS[TRAIN_SEEDS.length - 1]}), ${DURATION} שניות לכל ריצה.`,
  'זרעי הבנצ׳מרק (1–30) לא משתתפים בכוונון.', ''];
const best = {};
for (const key of Object.keys(GRIDS)) {
  const rows = [];
  for (const p of product(GRIDS[key])) rows.push({ p, s: score(key, p) });
  rows.sort((a, b) => b.s - a.s);
  best[key] = rows[0].p;
  console.log(`\n${key}: tried ${rows.length}`);
  rows.slice(0, 5).forEach((r) => console.log('  ', JSON.stringify(r.p), r.s.toFixed(2)));
  console.log('   default now:', JSON.stringify(controllers.DEFAULTS[key]), score(key, controllers.DEFAULTS[key]).toFixed(2));
  lines.push(`## ${controllers.INFO[key].name}`, '', `נבדקו ${rows.length} צירופים. החמישה הטובים:`, '',
    '| פרמטרים | מכוניות בדקה |', '|---|---|');
  rows.slice(0, 5).forEach((r) => lines.push(`| \`${JSON.stringify(r.p)}\` | ${r.s.toFixed(2)} |`));
  lines.push('', `הערך שנבחר: \`${JSON.stringify(rows[0].p)}\``, '');
}
const webster = score('webster', {});
lines.push('## Webster', '', `אין פרמטרים לכוונון (הנוסחה מחשבת לבד). ביצועים על אותה קבוצת אימון: ${webster.toFixed(2)} מכוניות בדקה.`, '');
console.log('\nwebster (no tuning):', webster.toFixed(2));
console.log('\nBest parameters:', JSON.stringify(best));
fs.mkdirSync(path.join(__dirname, '..', 'results'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'results', 'tuning.md'), lines.join('\n') + '\n');
console.log('wrote results/tuning.md  (copy the best values into DEFAULTS in src/sim/controllers.js)');
