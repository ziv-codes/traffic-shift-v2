/**
 * Traffic Shift - simulation core.
 *
 * A small, deterministic, discrete-time traffic simulator:
 *  - a grid of signalised intersections (R rows x C columns), one lane per direction,
 *  - cars follow the car ahead and obey the lights,
 *  - demand is Poisson per entry lane, pre-generated from a seed so every controller
 *    (and every human round) sees exactly the same traffic,
 *  - controllers (or the human) only decide when to request a light switch.
 *
 * The file is written as a UMD module so the same code runs in the browser (global `TS.core`)
 * and in Node (the tests and the experiments).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.TS = root.TS || {}; root.TS.core = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- seeded random numbers ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // ---------- parameters (SI units: metres, seconds) ----------
  const CFG = Object.freeze({
    D: 160,          // distance between neighbouring intersection centres
    E: 90,           // length of the entry / exit stubs
    box: 18,         // intersection box size (stop line sits at its edge)
    laneOff: 4.5,    // lane centre offset from the road centre line
    len: 4.5,        // car length
    vmax: 13.9,      // free speed, 50 km/h
    acc: 2.5,        // acceleration
    decB: 3.0,       // comfortable deceleration (used for planning stops)
    decY: 3.5,       // deceleration drivers accept when the light turns yellow
    decMax: 7.0,     // emergency braking limit
    minGap: 2.0,     // standstill gap
    yellow: 3.0,     // 50 km/h roads
    allred: 1.5,     // everybody red while the box clears
    minGreen: 8.0,   // a green must last at least this long before it can be switched
    dt: 0.1,
    detRange: 120    // how far upstream controllers can "see" cars
  });

  // ---------- demand scenarios ----------
  // rate(lane, t) = arrivals per second on one entry lane. `max` bounds it (for thinning).
  const SCENARIOS = {
    normal: {
      name: 'שעת פעילות רגילה',
      desc: 'עומס בינוני ושווה בכל הכיוונים.',
      max: 0.2,
      rate: function () { return 0.15; }
    },
    rush: {
      name: 'שעת שיא: עומס בציר צפון–דרום',
      desc: 'הציר האנכי עמוס כמעט פי שניים מהציר האופקי.',
      max: 0.3,
      rate: function (l) { return l.axis === 0 ? 0.26 : 0.13; }
    },
    event: {
      name: 'סיום משחק: גל מהמזרח',
      desc: 'בין שנייה 25 לשנייה 75 מגיע גל חזק של מכוניות מהמזרח.',
      max: 0.45,
      rate: function (l, t) { return (l.axis === 1 && l.dir === -1 && t >= 25 && t < 75) ? 0.42 : 0.12; }
    }
  };

  const LEVELS = {
    '1x1': { R: 1, C: 1, name: 'צומת אחד' },
    '1x2': { R: 1, C: 2, name: 'שני צמתים' },
    '2x2': { R: 2, C: 2, name: 'רשת 2×2' },
    '2x3': { R: 2, C: 3, name: 'רשת 2×3 (שישה צמתים)' }
  };

  // ---------- network ----------
  // axis 0 = north-south (vertical roads), axis 1 = east-west (horizontal roads).
  // Every lane is a 1-D track; `s` is the distance of a car's front bumper from the lane start.
  function buildNetwork(R, C) {
    const D = CFG.D, E = CFG.E, half = CFG.box / 2;
    const inters = [], lanes = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      inters.push({
        id: r * C + c, r: r, c: c, x: E + c * D, y: E + r * D,
        axis: 0, phase: 'G', timer: 0, greenT: 0, req: false, lastDet: 0,
        inLanes: [[], []], cfg: {}
      });
    }
    function addLane(kind, idx, dir) {
      const n = kind === 'H' ? C : R;
      const len = (n - 1) * D + 2 * E;
      const axis = kind === 'H' ? 1 : 0;
      const lane = { id: lanes.length, kind: kind, idx: idx, dir: dir, axis: axis, len: len, stops: [], cars: [], pend: [], arr: [], ai: 0 };
      for (let k = 0; k < n; k++) {
        const center = dir === 1 ? E + k * D : len - (E + k * D);
        const inter = kind === 'H' ? inters[idx * C + k] : inters[k * C + idx];
        const st = { s: center - half, center: center, inter: inter };
        lane.stops.push(st);
        inter.inLanes[axis].push({ lane: lane, st: st });
      }
      lane.stops.sort(function (a, b) { return a.s - b.s; });
      lanes.push(lane);
    }
    for (let r = 0; r < R; r++) { addLane('H', r, 1); addLane('H', r, -1); }
    for (let c = 0; c < C; c++) { addLane('V', c, 1); addLane('V', c, -1); }
    return { R: R, C: C, inters: inters, lanes: lanes, W: (C - 1) * D + 2 * E, H: (R - 1) * D + 2 * E };
  }

  // Poisson arrivals by thinning, from a per-lane seeded stream.
  function genArrivals(lane, scen, T, seed, idx) {
    const rnd = mulberry32(seed * 7919 + idx * 104729 + 1);
    const out = [];
    let t = 0;
    for (;;) {
      t += -Math.log(1 - rnd()) / scen.max;
      if (t > T) break;
      if (rnd() < scen.rate(lane, t) / scen.max) out.push(t);
    }
    return out;
  }

  // 'G' | 'Y' | 'R' as seen by traffic on the given axis
  function lightState(inter, axis) {
    if (inter.phase === 'R') return 'R';
    if (inter.axis !== axis) return 'R';
    return inter.phase;
  }

  // cars approaching a stop line: n = all within range, q = standing/slow ones
  function approach(lane, st, range) {
    let n = 0, q = 0;
    for (const c of lane.cars) {
      if (c.s <= st.s && c.s >= st.s - range) { n++; if (c.v < 2) q++; }
    }
    return { n: n, q: q };
  }
  // cars on the road section just after the intersection
  function outCount(lane, st, range) {
    let n = 0;
    const from = st.s + CFG.box;
    for (const c of lane.cars) if (c.s > from && c.s <= from + range) n++;
    return n;
  }

  // ---------- the simulation ----------
  /**
   * options: { level | R,C, scen, seed, duration, controller }
   * controller: null (human) or { init?(sim), decide(sim, intersection) -> boolean }
   */
  function makeSim(o) {
    const L = o.level ? LEVELS[o.level] : { R: o.R, C: o.C };
    const net = buildNetwork(L.R, L.C);
    const scen = SCENARIOS[o.scen];
    const s = {
      n: 0, t: 0, net: net, scen: scen, scenKey: o.scen, seed: o.seed, duration: o.duration,
      exited: 0, totalWait: 0, exits: [], cum: [0], nextId: 1,
      controller: o.controller || null,
      overlaps: 0, redRuns: 0, switches: 0, log: []
    };
    net.lanes.forEach(function (l, i) { l.arr = genArrivals(l, scen, o.duration, o.seed, i); });
    s.arrivalsTotal = net.lanes.reduce(function (a, l) { return a + l.arr.length; }, 0);
    if (s.controller && s.controller.init) s.controller.init(s);

    // A switch can only be requested while a green is running; it fires once minGreen has elapsed.
    s.requestSwitch = function (inter, source) {
      if (inter.phase !== 'G') return false;
      inter.req = true;
      if (source === 'human') {
        const q = [0, 0];
        for (let a = 0; a < 2; a++) for (const x of inter.inLanes[a]) q[a] += approach(x.lane, x.st, CFG.detRange).q;
        s.log.push({ t: +s.t.toFixed(1), i: inter.id, from: inter.axis, greenT: +inter.greenT.toFixed(1), queues: q });
      }
      return true;
    };

    s.step = function () {
      const dt = CFG.dt;
      s.n++; s.t = s.n * dt;

      // lights
      for (const i of net.inters) {
        if (i.phase === 'G') { i.greenT += dt; }
        else if (i.phase === 'Y') { i.timer -= dt; if (i.timer <= 0) { i.phase = 'R'; i.timer = CFG.allred; } }
        else { i.timer -= dt; if (i.timer <= 0) { i.axis = 1 - i.axis; i.phase = 'G'; i.greenT = 0; i.timer = 0; } }
      }
      if (s.controller) {
        for (const i of net.inters) if (s.controller.decide(s, i)) i.req = true;
      }
      for (const i of net.inters) {
        if (i.req && i.phase === 'G' && i.greenT >= CFG.minGreen) { i.phase = 'Y'; i.timer = CFG.yellow; i.req = false; s.switches++; }
        else if (i.req && i.phase !== 'G') { i.req = false; }
      }

      for (const lane of net.lanes) {
        // arrivals and entry
        while (lane.ai < lane.arr.length && lane.arr[lane.ai] <= s.t) { lane.pend.push({ t: lane.arr[lane.ai] }); lane.ai++; }
        if (lane.pend.length) {
          const last = lane.cars[lane.cars.length - 1];
          if (!last || last.s - last.len > 6) {
            const p = lane.pend.shift();
            lane.cars.push({
              id: s.nextId++, s: 0, v: CFG.vmax * 0.7, w: s.t - p.t,
              len: CFG.len, vmax: CFG.vmax
            });
          }
        }
        // car following + lights
        const cars = lane.cars;
        for (let k = 0; k < cars.length; k++) {
          const c = cars[k], lead = cars[k - 1];
          const gapLead = lead ? lead.s - lead.len - c.s : 1e9;
          let gapLight = 1e9, st = null;
          for (const x of lane.stops) { if (x.s > c.s) { st = x; break; } }
          if (st) {
            const d = st.s - c.s - 1.0;
            if (d > -0.2) {
              const ls = lightState(st.inter, lane.axis);
              let block = false;
              // slow cars can always stop in the little distance they have left
              if (ls === 'R') block = (c.v < 4 && d > -0.5) || d >= c.v * c.v / (2 * CFG.decMax);
              else if (ls === 'Y') {
                // stop if it is comfortable, or if the car cannot reach the line before the red starts
                const canStop = d >= c.v * c.v / (2 * CFG.decMax);
                const makesIt = d / Math.max(c.v, 0.1) <= st.inter.timer;
                block = (c.v < 1.5 && d > -0.5) || d >= c.v * c.v / (2 * CFG.decY) || (!makesIt && canStop);
              }
              else if (lead) {
                // do not enter the box if there is no room behind it
                const space = (lead.s - lead.len) - (st.s + CFG.box);
                if (space < c.len + 1 && lead.v < 3) block = true;
              }
              if (block) gapLight = Math.max(0, d);
            }
          }
          const gapEff = Math.min(gapLead, gapLight + CFG.minGap);
          const vSafe = Math.sqrt(Math.max(0, 2 * CFG.decB * (gapEff - CFG.minGap)));
          const target = Math.min(c.vmax, vSafe);
          c.v = target > c.v ? Math.min(target, c.v + CFG.acc * dt) : Math.max(target, c.v - CFG.decMax * dt);
          let ns = c.s + c.v * dt;
          const clampDist = Math.min(gapLead - 0.5, gapLight);
          if (clampDist < 1e8) ns = Math.min(ns, c.s + Math.max(0, clampDist));
          if (st && c.s < st.s && ns >= st.s && lightState(st.inter, lane.axis) === 'R') s.redRuns++;
          c.s = ns;
          if (c.v < 0.5) c.w += dt;
          if (lead && lead.s - lead.len < c.s - 1e-6) s.overlaps++;
        }
        // exits
        while (cars.length && cars[0].s > lane.len) {
          const c = cars.shift();
          s.exited++; s.totalWait += c.w; s.exits.push(s.t);
        }
      }
      if (s.n % 10 === 0) s.cum.push(s.exited);
    };

    // ---- read-outs used by the UI and the experiments ----
    s.rolling = function () {
      const w = Math.min(60, s.t);
      if (w < 10) return null;
      let n = 0;
      for (let k = s.exits.length - 1; k >= 0; k--) { if (s.exits[k] > s.t - w) n++; else break; }
      return n / (w / 60);
    };
    s.inSystem = function () { let n = 0; for (const l of net.lanes) n += l.cars.length; return n; };
    s.backlog = function () { let n = 0; for (const l of net.lanes) n += l.pend.length; return n; };
    s.queued = function () {
      let n = 0;
      for (const l of net.lanes) for (const c of l.cars) if (c.v < 2) n++;
      return n + s.backlog();
    };
    s.result = function () {
      return {
        thr: s.t > 0 ? s.exited / (s.t / 60) : 0,
        exited: s.exited,
        wait: s.exited ? s.totalWait / s.exited : 0,
        backlog: s.backlog() + s.inSystem(),
        switches: s.switches,
        cum: s.cum.slice()
      };
    };
    return s;
  }

  return {
    CFG: CFG, SCENARIOS: SCENARIOS, LEVELS: LEVELS,
    mulberry32: mulberry32, buildNetwork: buildNetwork, genArrivals: genArrivals,
    lightState: lightState, approach: approach, outCount: outCount, makeSim: makeSim
  };
});
