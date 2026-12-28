/**
 * Traffic Shift - an evolved traffic-light controller (evolutionary algorithm, EA).
 *
 * The controller decides "switch now?" from a weighted sum of a few things it can observe at the
 * intersection (how many cars wait on each axis, the pressure, how long the green has lasted).
 * The 5 weights are the controller's "genome". A genetic algorithm searches
 * for the weights that move the most cars per minute in simulation:
 *
 *   population -> score every genome on training traffic -> keep the best -> cross and mutate -> repeat
 *
 * The controller itself (features + weights) lives in controllers.js as the `ea` algorithm; this file is
 * the search that finds the weights. The weights are fitted on TRAINING traffic numbers (seeds 101-200).
 * The benchmark uses seeds 1-30, which the EA never sees, so the result measures how well the learned
 * rule transfers to new traffic.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./controllers.js'), require('./runner.js'));
  else { root.TS = root.TS || {}; root.TS.ea = factory(root.TS.core, root.TS.controllers, root.TS.runner); }
})(typeof self !== 'undefined' ? self : this, function (core, controllers, runner) {
  'use strict';

  const FEATURES = controllers.EA_FEATURES, SCALE = controllers.EA_SCALE, N = FEATURES.length;
  /** genome (array of N numbers in [-1, 1]) -> controller object understood by the simulator */
  const makeController = controllers.make.bind(null, 'ea');

  /** Fitness of one genome: mean cars/min over the given cells (level x scenario) and seeds. */
  function fitness(genome, cells, seeds, duration) {
    let sum = 0, n = 0;
    for (const c of cells) for (const seed of seeds) {
      const r = runner.run({ level: c.level, scen: c.scen, ctrl: makeController(genome), duration: duration, seed: seed });
      sum += r.thr;
      n++;
    }
    return sum / n;
  }

  /**
   * Genetic algorithm. opts: { pop, gens, seedsPerGen, seedPool: [..], cells: [{level, scen}], duration,
   * elite, tournament, sigma0, mutProb, randomSearch, seed, onGen(info) }.
   * randomSearch: true replaces breeding by fresh random genomes each generation (a baseline with the same budget).
   * Every generation all genomes are scored on the SAME freshly drawn training seeds (a fair, noisy
   * comparison, and the genome cannot memorise one fixed traffic pattern); elites are re-scored too.
   */
  function evolve(opts) {
    const o = Object.assign({ pop: 24, gens: 40, seedsPerGen: 6, duration: 120, elite: 2, tournament: 3, sigma0: 0.3, mutProb: 0.3, randomSearch: false, seed: 7 }, opts);
    const rnd = core.mulberry32(o.seed);
    const gauss = function () { return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd()); };
    const clamp = function (v) { return Math.max(-1, Math.min(1, v)); };
    let popn = [];
    for (let p = 0; p < o.pop; p++) popn.push(Array.from({ length: N }, function () { return rnd() * 2 - 1; }));
    let best = null, history = [];
    for (let g = 0; g < o.gens; g++) {
      const seeds = [];
      while (seeds.length < o.seedsPerGen) {
        const s = o.seedPool[Math.floor(rnd() * o.seedPool.length)];
        if (seeds.indexOf(s) < 0) seeds.push(s);
      }
      const scored = popn.map(function (gn) { return { g: gn, f: fitness(gn, o.cells, seeds, o.duration) }; });
      scored.sort(function (a, b) { return b.f - a.f; });
      const mean = scored.reduce(function (a, x) { return a + x.f; }, 0) / scored.length;
      history.push({ gen: g, best: scored[0].f, mean: mean });
      best = scored[0].g;
      if (o.onGen) o.onGen({ gen: g, best: scored[0].f, mean: mean, genome: scored[0].g });
      const sigma = o.sigma0 * (1 - 0.8 * g / Math.max(1, o.gens - 1));
      const next = scored.slice(0, o.elite).map(function (x) { return x.g.slice(); });
      const pick = function () {
        let b = null;
        for (let t = 0; t < o.tournament; t++) { const c = scored[Math.floor(rnd() * scored.length)]; if (!b || c.f > b.f) b = c; }
        return b.g;
      };
      while (next.length < o.pop) {
        if (o.randomSearch) { next.push(Array.from({ length: N }, function () { return rnd() * 2 - 1; })); continue; }
        const a = pick(), b = pick();
        // blend crossover (BLX-0.3) then Gaussian mutation of each gene with probability mutProb (0.3 by default)
        const child = a.map(function (x, k) {
          const lo = Math.min(x, b[k]), hi = Math.max(x, b[k]), d = hi - lo;
          let v = lo - 0.3 * d + rnd() * d * 1.6;
          if (rnd() < o.mutProb) v += sigma * gauss();
          return clamp(v);
        });
        next.push(child);
      }
      popn = next;
    }
    return { genome: best, history: history };
  }

  return { FEATURES: FEATURES, SCALE: SCALE, makeController: makeController, fitness: fitness, evolve: evolve };
});
