#!/usr/bin/env node
/**
 * One run of the EA parameter sweep: a configuration + a random start. Writes results/sweep/<config>-<start>.json.
 * (experiments/ea-sweep.sh runs all of them in parallel; experiments/ea-sweep-report.js aggregates them.)
 *
 *   node experiments/ea-sweep-run.js <config> <start>
 *
 * Every configuration trains on seeds 101-200 and is scored on the validation seeds 201-230 (cars/min, mean
 * over all 12 level x scenario cells). The benchmark seeds 1-30 are not touched, so nothing is chosen on test data.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const core = require('../src/sim/core.js');
const ea = require('../src/sim/ea.js');

const CONFIGS = {
  default: {},
  pop8: { pop: 8 }, pop48: { pop: 48 },
  gens10: { gens: 10 }, gens80: { gens: 80 },
  mut01: { mutProb: 0.1 }, mut06: { mutProb: 0.6 },
  random: { randomSearch: true }
};
const name = process.argv[2], start = +process.argv[3];
if (!CONFIGS[name] || !start) { console.error('usage: ea-sweep-run.js <' + Object.keys(CONFIGS).join('|') + '> <start>'); process.exit(1); }

const cells = [];
Object.keys(core.LEVELS).forEach((level) => Object.keys(core.SCENARIOS).forEach((scen) => cells.push({ level, scen })));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const t0 = Date.now();
const bests = [];
const res = ea.evolve(Object.assign({ seedPool: range(101, 200), seedsPerGen: 6, cells, duration: 120, seed: start, onGen: (i) => bests.push(i.genome) }, CONFIGS[name]));
// candidates: the winners of the last 10 generations (random search gets every generation's winner, which favours it)
const cand = CONFIGS[name].randomSearch ? bests : bests.slice(-10);
const val = range(201, 230);
const scored = cand.map((g) => ({ g, f: ea.fitness(g, cells, val, 120) })).sort((a, b) => b.f - a.f);
fs.mkdirSync(path.join(__dirname, '..', 'results', 'sweep'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'results', 'sweep', `${name}-${start}.json`),
  JSON.stringify({ config: name, start, validation: scored[0].f, genome: scored[0].g, history: res.history, seconds: (Date.now() - t0) / 1000 }));
console.log(name, start, 'validation cars/min', scored[0].f.toFixed(2), ((Date.now() - t0) / 1000).toFixed(0) + ' s');
