'use strict';
const test = require('node:test');
const assert = require('node:assert');
const core = require('../src/sim/core.js');
const runner = require('../src/sim/runner.js');
const ea = require('../src/sim/ea.js');

const tiny = { pop: 6, gens: 2, seedsPerGen: 2, seedPool: [101, 102, 103], cells: [{ level: '1x1', scen: 'rush' }], duration: 60 };

test('EA: same random seed gives the same evolved genome', () => {
  const a = ea.evolve(Object.assign({ seed: 3 }, tiny)), b = ea.evolve(Object.assign({ seed: 3 }, tiny));
  assert.deepStrictEqual(a.genome, b.genome);
  const c = ea.evolve(Object.assign({ seed: 4 }, tiny));
  assert.notDeepStrictEqual(a.genome, c.genome);
});

test('EA: genes stay inside [-1, 1] and the history has one entry per generation', () => {
  const r = ea.evolve(Object.assign({ seed: 5 }, tiny));
  assert.strictEqual(r.genome.length, ea.FEATURES.length);
  r.genome.forEach((g) => assert.ok(g >= -1 && g <= 1));
  assert.strictEqual(r.history.length, tiny.gens);
});

test('EA controller obeys the simulator safety rules (no overlapping cars) on every level', () => {
  const genome = require('../src/sim/ea-genome.js');
  for (const level of Object.keys(core.LEVELS)) {
    const r = runner.run({ level, scen: 'rush', ctrl: ea.makeController(genome), duration: 60, seed: 1 });
    assert.strictEqual(r.overlaps, 0);
    assert.ok(r.exited > 0);
  }
});

test('EA controller is deterministic: same traffic, same result', () => {
  const genome = require('../src/sim/ea-genome.js');
  const run = () => runner.run({ level: '2x2', scen: 'event', ctrl: ea.makeController(genome), duration: 60, seed: 9 }).thr;
  assert.strictEqual(run(), run());
});
