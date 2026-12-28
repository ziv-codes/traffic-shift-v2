#!/usr/bin/env node
/**
 * Evolves the EA controller and compares it with the four baselines on traffic it has never seen.
 *
 *   training   seeds 101-200 (a few drawn fresh every generation), all 4 levels x 3 scenarios
 *   selection  the best genomes of the last generations are re-scored on validation seeds 201-230
 *   test       seeds 1-30 (the benchmark seeds): EA vs Fixed-time, Webster, Actuated, Max-pressure
 *
 *   node experiments/evolve.js [--gens 40] [--pop 24] [--seed 7] [--train-scens rush,event] [--tag name] [--install]
 *   --install  also writes the winning genome to src/sim/ea-genome.js (the one the game and the benchmark use)
 *
 * Writes results/ea.json (genome, history, test numbers) and results/ea.md (readable tables).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const core = require('../src/sim/core.js');
const controllers = require('../src/sim/controllers.js');
const runner = require('../src/sim/runner.js');
const stats = require('../src/sim/stats.js');
const ea = require('../src/sim/ea.js');

const argv = process.argv;
const arg = (name, def) => { const i = argv.indexOf('--' + name); return i > 0 ? argv[i + 1] : def; };
const GENS = +arg('gens', 40), POP = +arg('pop', 24), SEED = +arg('seed', 7);
const TAG = arg('tag', 'ea');
const DURATION = 120;
const levels = Object.keys(core.LEVELS);
const allScens = Object.keys(core.SCENARIOS);
const trainScens = arg('train-scens', allScens.join(',')).split(',');
const trainCells = [];
levels.forEach((level) => trainScens.forEach((scen) => trainCells.push({ level, scen })));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

console.log(`training on scenarios: ${trainScens.join(', ')}  | pop ${POP}, ${GENS} generations`);
const t0 = Date.now();
const bests = [];
const res = ea.evolve({
  pop: POP, gens: GENS, seed: SEED, seedPool: range(101, 200), seedsPerGen: 6, cells: trainCells, duration: DURATION,
  onGen: (info) => {
    bests.push(info.genome);
    if (info.gen % 5 === 0 || info.gen === GENS - 1) console.log(`gen ${String(info.gen).padStart(2)}  best ${info.best.toFixed(2)}  mean ${info.mean.toFixed(2)}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
});

// choose among the last generations' winners using validation seeds (less noisy than one generation's score)
const candidates = bests.slice(-10);
const val = range(201, 230);
const scored = candidates.map((g) => ({ g, f: ea.fitness(g, trainCells, val, DURATION) }));
scored.sort((a, b) => b.f - a.f);
const genome = scored[0].g;
console.log('validation fitness of the chosen genome:', scored[0].f.toFixed(2));
console.log('genome (feature: gene x scale = weight):');
ea.FEATURES.forEach((f, k) => console.log(`  ${f.padEnd(18)} ${genome[k].toFixed(3)} x ${ea.SCALE[k]} = ${(genome[k] * ea.SCALE[k]).toFixed(2)}`));

// ---- test on the benchmark seeds ----
const TEST = range(1, 30);
const keys = controllers.ORDER;   // includes 'ea' (here: the genome just evolved, not the installed one)
const cells = {};
for (const level of levels) for (const scen of allScens) {
  const per = {};
  keys.forEach((k) => { per[k] = { thr: [] }; });
  for (const seed of TEST) for (const k of keys) {
    const ctrl = k === 'ea' ? ea.makeController(genome) : controllers.make(k);
    const r = runner.run({ level, scen, ctrl, duration: DURATION, seed });
    per[k].thr.push(r.thr);
  }
  const c = { thr: {} };
  keys.forEach((k) => { c.thr[k] = per[k].thr; });
  cells[level + '|' + scen] = c;
}

const mean = stats.mean;
const lines = ['# EA: בקר שפותח באלגוריתם אבולוציוני', '',
  `אימון: זרעי אימון 101–200 (6 חדשים בכל דור), ${trainScens.join(', ')}, אוכלוסייה ${POP}, ${GENS} דורות. בחירה סופית על זרעי תיקוף 201–230. בדיקה: זרעי הבנצ׳מרק 1–30, שה־EA לא ראה אף פעם.`, '',
  '## המשקולות שהתפתחו', '', '| תכונה | גן | משקל |', '|---|---|---|'];
ea.FEATURES.forEach((f, k) => lines.push(`| ${f} | ${genome[k].toFixed(3)} | ${(genome[k] * ea.SCALE[k]).toFixed(2)} |`));
lines.push('', '## מכוניות בדקה (ממוצע על 30 זרעי בדיקה)', '',
  '| עיר | תרחיש | Fixed-time | Webster | Actuated | Max-pressure | EA | EA מול Max-pressure (p) |', '|---|---|---|---|---|---|---|---|');
let wins = 0, ties = 0, losses = 0, sigWins = 0, sigLoss = 0;
const summary = [];
for (const level of levels) for (const scen of allScens) {
  const c = cells[level + '|' + scen];
  const m = {}; keys.forEach((k) => { m[k] = mean(c.thr[k]); });
  const w = stats.wilcoxon(c.thr.ea, c.thr.maxpressure);
  const better = m.ea > m.maxpressure;
  if (w.p < 0.05) { if (better) sigWins++; else sigLoss++; }
  if (better) wins++; else losses++;
  const best = Math.max(...keys.map((k) => m[k]));
  const cell = (k) => (m[k] === best ? `**${m[k].toFixed(1)}**` : m[k].toFixed(1));
  lines.push(`| ${level} | ${scen} | ${keys.map(cell).join(' | ')} | ${better ? '+' : '−'}${Math.abs(m.ea - m.maxpressure).toFixed(1)} (p=${w.p.toFixed(3)}) |`);
  summary.push({ level, scen, m, p: w.p });
}
const avg = (k) => mean(summary.map((s) => s.m[k]));
lines.push('', `**ממוצע על ${summary.length} התאים:** ${keys.map((k) => `${k} ${avg(k).toFixed(2)}`).join(', ')}.`,
  `EA גבוה מ־Max-pressure ב־${wins} תאים מתוך ${summary.length} (מובהק ב־${sigWins}, p<0.05), נמוך ב־${losses} (מובהק ב־${sigLoss}).`, '');
const outDir = path.join(__dirname, '..', 'results');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, TAG + '.md'), lines.join('\n') + '\n');
fs.writeFileSync(path.join(outDir, TAG + '.json'), JSON.stringify({ genome, features: ea.FEATURES, scale: ea.SCALE, trainScens, gens: GENS, pop: POP, history: res.history, validation: scored[0].f, summary }, null, 1));
if (argv.includes('--install')) {
  const gp = path.join(__dirname, '..', 'src', 'sim', 'ea-genome.js');
  const old = fs.readFileSync(gp, 'utf8');
  fs.writeFileSync(gp, old.replace(/return \[[^\]]*\];/, 'return ' + JSON.stringify(genome) + ';'));
  console.log('installed genome in src/sim/ea-genome.js');
}
console.log('\n' + lines.slice(lines.indexOf('## מכוניות בדקה (ממוצע על 30 זרעי בדיקה)')).join('\n'));
console.log(`\nwrote results/${TAG}.md, results/${TAG}.json  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
