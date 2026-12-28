/**
 * Traffic Shift - the traffic-light control algorithms the human player is compared against.
 *
 * A controller has `decide(sim, intersection) -> boolean` ("request a switch now?"), called once per
 * simulation step for every intersection, and an optional `init(sim)`.
 * The simulator enforces the minimum green and the yellow / all-red clearance for everybody, so no
 * controller can cheat the safety rules.
 *
 *  - fixed        Fixed-time: a constant green per direction, blind to traffic.
 *  - webster      Fixed-time with splits and cycle from Webster's formula, using the average demand.
 *  - actuated     Vehicle-actuated: extends green while cars keep arriving, gaps out when they stop.
 *  - maxpressure  Max-pressure (Varaiya 2013): serve the direction with the larger "pressure".
 *
 *  - ea           A rule with 5 weights found by an evolutionary algorithm (src/sim/ea.js, experiments/evolve.js).
 *
 * The parameters of fixed / actuated / maxpressure were tuned with `experiments/tune.js` on training
 * seeds (101-110), and the weights of `ea` were evolved on seeds 101-200. Both are disjoint from the
 * benchmark seeds (1-30), so no controller has seen the test traffic.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./ea-genome.js'));
  else { root.TS = root.TS || {}; root.TS.controllers = factory(root.TS.core, root.TS.eaGenome); }
})(typeof self !== 'undefined' ? self : this, function (core, eaGenome) {
  'use strict';
  const CFG = core.CFG;

  // Tuned defaults (see experiments/tune.js and results/tuning.md).
  // (fixed: 8 s is the shortest green the simulator allows; short cycles win in 2-minute rounds.)
  const DEFAULTS = {
    fixed: { green: 8 },
    actuated: { gap: 1, maxGreen: 20, det: 25 },
    maxpressure: { hyst: 6, maxGreen: 60 }
  };

  function makeFixed(p) {
    p = Object.assign({}, DEFAULTS.fixed, p);
    return {
      key: 'fixed', name: 'Fixed-time', params: p,
      decide: function (s, i) { return i.phase === 'G' && i.greenT >= p.green; }
    };
  }

  function makeWebster(p) {
    p = Object.assign({ sat: 0.45 }, p);
    return {
      key: 'webster', name: 'Webster', params: p,
      init: function (s) {
        const lost = 2 * (CFG.yellow + CFG.allred);
        for (const inter of s.net.inters) {
          const y = [0, 0];
          for (let a = 0; a < 2; a++) {
            let flow = 0;
            for (const x of inter.inLanes[a]) {
              let sum = 0, cnt = 0;
              for (let t = 0; t <= s.duration; t += 2.5) { sum += s.scen.rate(x.lane, t); cnt++; }
              flow = Math.max(flow, sum / cnt);
            }
            y[a] = flow / p.sat;
          }
          const Y = y[0] + y[1];
          const Yc = Math.min(Y, 0.85);
          const cycle = Math.min(100, Math.max(30, (1.5 * lost + 5) / (1 - Yc)));
          const eff = cycle - lost;
          const share = Y > 0 ? [y[0] / Y, y[1] / Y] : [0.5, 0.5];
          inter.cfg.g = [Math.max(CFG.minGreen, eff * share[0]), Math.max(CFG.minGreen, eff * share[1])];
        }
      },
      decide: function (s, i) { return i.phase === 'G' && i.greenT >= i.cfg.g[i.axis]; }
    };
  }

  function makeActuated(p) {
    p = Object.assign({}, DEFAULTS.actuated, p);
    return {
      key: 'actuated', name: 'Actuated', params: p,
      decide: function (s, i) {
        if (i.phase !== 'G') return false;
        const a = i.axis, o = 1 - a;
        // presence detector just before the stop line
        for (const x of i.inLanes[a]) {
          for (const c of x.lane.cars) {
            if (c.s <= x.st.s && c.s >= x.st.s - p.det) { i.lastDet = s.t; break; }
          }
        }
        if (i.greenT < CFG.minGreen) return false;
        let waiting = 0;
        for (const x of i.inLanes[o]) waiting += core.approach(x.lane, x.st, CFG.detRange).n;
        if (waiting === 0) return false;
        if (s.t - i.lastDet >= p.gap) return true;   // gap-out
        if (i.greenT >= p.maxGreen) return true;     // max-out
        return false;
      }
    };
  }

  function makeMaxPressure(p) {
    p = Object.assign({}, DEFAULTS.maxpressure, p);
    return {
      key: 'maxpressure', name: 'Max-pressure', params: p,
      decide: function (s, i) {
        if (i.phase !== 'G' || i.greenT < CFG.minGreen) return false;
        const pressure = function (a) {
          let v = 0;
          for (const x of i.inLanes[a]) {
            v += core.approach(x.lane, x.st, CFG.detRange).n - core.outCount(x.lane, x.st, CFG.detRange);
          }
          return v;
        };
        const cur = pressure(i.axis), other = pressure(1 - i.axis);
        if (other > cur + p.hyst) return true;
        if (i.greenT >= p.maxGreen && other > 0) return true;
        return false;
      }
    };
  }

  // ---- evolved controller (weights come from ea-genome.js; the search itself lives in ea.js) ----
  // gene k lies in [-1, 1]; EA_SCALE[k] turns it into the real weight so every gene has a similar range
  const EA_FEATURES = ['bias', 'pressureDiff', 'queueOther', 'queueCurrent', 'greenTime/10'];
  const EA_SCALE = [10, 1, 1, 1, 3];

  function eaFeatures(i) {
    const a = i.axis, o = 1 - a;
    const side = function (axis) {
      let n = 0, out = 0;
      for (const x of i.inLanes[axis]) {
        n += core.approach(x.lane, x.st, CFG.detRange).n;
        out += core.outCount(x.lane, x.st, CFG.detRange);
      }
      return { n: n, p: n - out };
    };
    const cur = side(a), oth = side(o);
    return [1, oth.p - cur.p, oth.n, cur.n, i.greenT / 10];
  }

  /** genome: array of 5 numbers in [-1, 1] (default: the evolved one in ea-genome.js) */
  function makeEA(genome) {
    genome = genome || eaGenome;
    const w = genome.map(function (g, k) { return g * EA_SCALE[k]; });
    return {
      key: 'ea', name: 'EA', params: { genome: genome },
      decide: function (s, i) {
        if (i.phase !== 'G') return false;
        const f = eaFeatures(i);
        let score = 0;
        for (let k = 0; k < w.length; k++) score += w[k] * f[k];
        return score > 0;
      }
    };
  }

  const MAKERS = { fixed: makeFixed, webster: makeWebster, actuated: makeActuated, maxpressure: makeMaxPressure, ea: makeEA };
  const ORDER = ['fixed', 'webster', 'actuated', 'maxpressure', 'ea'];

  // text shown in the UI
  const INFO = {
    fixed: { name: 'Fixed-time', desc: 'מחזור קבוע: אותו זמן ירוק לכל כיוון, בלי קשר לתנועה.' },
    webster: { name: 'Webster', desc: 'מחזור קבוע שמחושב לפי נוסחת Webster מהביקוש הממוצע בכל צומת.' },
    actuated: { name: 'Actuated', desc: 'חיישנים: נשאר ירוק כל עוד מגיעות מכוניות, ועובר כשנוצר רווח והכיוון השני מחכה.' },
    maxpressure: { name: 'Max-pressure', desc: 'בוחר את הכיוון עם הלחץ הגבוה: מכוניות שמחכות לפני הצומת פחות מכוניות בקטע שאחריו.' },
    ea: { name: 'EA', desc: 'כלל עם 5 משקולות שנמצא באלגוריתם אבולוציוני: שוקל כמה מכוניות מחכות בכל כיוון, כמה עוברות, את הלחץ ואת זמן הירוק, ומחליף כשהסכום עובר סף.' }
  };

  function make(key, params) {
    if (!MAKERS[key]) throw new Error('unknown controller ' + key);
    return MAKERS[key](params);
  }

  return { DEFAULTS: DEFAULTS, ORDER: ORDER, INFO: INFO, make: make, makers: MAKERS, EA_FEATURES: EA_FEATURES, EA_SCALE: EA_SCALE };
});
