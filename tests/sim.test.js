'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/sim/core.js');
const controllers = require('../src/sim/controllers.js');
const runner = require('../src/sim/runner.js');

const LEVELS = Object.keys(core.LEVELS);
const SCENS = Object.keys(core.SCENARIOS);

test('same seed gives exactly the same run (determinism)', () => {
  for (const k of controllers.ORDER) {
    const a = runner.run({ level: '2x2', scen: 'rush', ctrl: k, duration: 90, seed: 7 });
    const b = runner.run({ level: '2x2', scen: 'rush', ctrl: k, duration: 90, seed: 7 });
    assert.deepEqual(a, b, k);
  }
});

test('different seeds give different traffic', () => {
  const a = runner.run({ level: '2x2', scen: 'normal', ctrl: 'fixed', duration: 120, seed: 1 });
  const b = runner.run({ level: '2x2', scen: 'normal', ctrl: 'fixed', duration: 120, seed: 2 });
  assert.notEqual(a.arrivals, b.arrivals);
});

test('all controllers see the same arrivals on the same seed', () => {
  const all = runner.compareAll('2x2', 'event', 120, 5);
  const counts = controllers.ORDER.map((k) => all[k].arrivals);
  assert.ok(counts.every((c) => c === counts[0]));
});

test('cars never overlap, on every level, scenario and controller', () => {
  for (const level of LEVELS) for (const scen of SCENS) for (const k of controllers.ORDER) {
    const r = runner.run({ level, scen, ctrl: k, duration: 120, seed: 3 });
    assert.equal(r.overlaps, 0, `${level}/${scen}/${k}`);
  }
});

test('conservation: arrivals = exited + still on the road + still waiting to enter', () => {
  for (const level of LEVELS) for (const scen of SCENS) {
    const ctrl = controllers.make('actuated');
    const s = core.makeSim({ level, scen, seed: 4, duration: 100, controller: ctrl });
    for (let i = 0; i < 1000; i++) s.step();
    // arrivals that have already happened by the end
    let happened = 0;
    for (const l of s.net.lanes) happened += l.ai;
    const inSystem = s.inSystem() + s.backlog();
    assert.equal(s.exited + inSystem, happened, `${level}/${scen}`);
  }
});

test('red lights are respected: red-light crossings stay below 1% of all crossings', () => {
  let red = 0, exited = 0;
  for (const level of LEVELS) for (const scen of SCENS) for (const k of controllers.ORDER) {
    const r = runner.run({ level, scen, ctrl: k, duration: 120, seed: 9 });
    red += r.redRuns; exited += r.exited;
  }
  assert.ok(red / exited < 0.01, `red ${red} of ${exited}`);
});

test('a switch request is held until the minimum green has elapsed', () => {
  const s = core.makeSim({ level: '1x1', scen: 'normal', seed: 1, duration: 60, controller: null });
  const inter = s.net.inters[0];
  s.step();
  assert.equal(s.requestSwitch(inter, 'human'), true);
  while (inter.greenT < core.CFG.minGreen - 0.25) { s.step(); assert.equal(inter.phase, 'G'); }
  for (let i = 0; i < 80 && inter.phase === 'G'; i++) s.step();
  assert.equal(inter.phase, 'Y');
  assert.ok(inter.greenT >= core.CFG.minGreen - 1e-9);
});

test('a switch costs yellow + all-red: no green for either axis in between', () => {
  const s = core.makeSim({ level: '1x1', scen: 'normal', seed: 1, duration: 60, controller: null });
  const inter = s.net.inters[0];
  for (let i = 0; i < 60; i++) s.step();
  s.requestSwitch(inter, 'human');
  let noGreen = 0, startedAxis = inter.axis;
  for (let i = 0; i < 100; i++) {
    s.step();
    if (inter.phase !== 'G') noGreen++;
    if (inter.phase === 'G' && inter.axis !== startedAxis) break;
  }
  const expected = Math.round((core.CFG.yellow + core.CFG.allred) / core.CFG.dt);
  assert.ok(Math.abs(noGreen - expected) <= 1, `noGreen ${noGreen} expected ${expected}`);
  assert.equal(inter.axis, 1 - startedAxis);
});

test('human switches are logged with the queue state', () => {
  const s = core.makeSim({ level: '1x1', scen: 'normal', seed: 1, duration: 60, controller: null });
  for (let i = 0; i < 100; i++) s.step();
  s.requestSwitch(s.net.inters[0], 'human');
  assert.equal(s.log.length, 1);
  assert.deepEqual(Object.keys(s.log[0]).sort(), ['from', 'greenT', 'i', 'queues', 't']);
});

test('throughput never exceeds what arrived', () => {
  for (const level of LEVELS) for (const scen of SCENS) {
    const r = runner.run({ level, scen, ctrl: 'maxpressure', duration: 120, seed: 6 });
    assert.ok(r.exited <= r.arrivals, `${level}/${scen}`);
  }
});

test('a smarter controller beats a blind one when one axis is overloaded', () => {
  // on 5 different seeds, Max-pressure should on average beat Fixed-time on the rush scenario
  let mp = 0, fx = 0;
  for (let seed = 21; seed <= 25; seed++) {
    mp += runner.run({ level: '2x2', scen: 'rush', ctrl: 'maxpressure', duration: 120, seed }).thr;
    fx += runner.run({ level: '2x2', scen: 'rush', ctrl: 'fixed', duration: 120, seed }).thr;
  }
  assert.ok(mp > fx, `maxpressure ${mp / 5} vs fixed ${fx / 5}`);
});

test('validation: saturation flow of a green lane is close to the Highway Capacity Manual value (1,900 veh/h)', () => {
  const r = require('../experiments/validate.js').saturationFlow(1, 600, 120);
  assert.ok(r.perLaneHour > 1700 && r.perLaneHour < 2000, `got ${r.perLaneHour.toFixed(0)} veh/h`);
});
