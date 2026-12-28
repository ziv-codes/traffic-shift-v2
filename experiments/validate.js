#!/usr/bin/env node
/**
 * Simulator validation: saturation flow.
 *
 * One intersection, the light stays green on one axis, and demand on that axis is far above capacity,
 * so a queue is always waiting at the stop line. After a warm-up, the rate at which cars leave is the
 * saturation flow of a lane. The Highway Capacity Manual uses 1,900 passenger cars per hour of green
 * per lane (a headway of about 1.9 s) as the ideal value; field studies report lower prevailing values.
 *
 *   node experiments/validate.js            prints the result and writes results/validation.md
 */
'use strict';
const fs = require('fs');
const path = require('path');
const core = require('../src/sim/core.js');

function saturationFlow(seed, duration, warmup) {
  const scen = { name: 'saturation', desc: '', max: 2, rate: function (lane) { return lane.axis === 0 ? 2 : 0; } };
  core.SCENARIOS.__saturation = scen;
  try {
    const sim = core.makeSim({ level: '1x1', scen: '__saturation', seed: seed, duration: duration,
      controller: { decide: function () { return false; } } });   // never switch: axis 0 stays green
    while (sim.t < duration - 1e-9) sim.step();
    const exits = sim.exits.filter(function (t) { return t >= warmup; }).length;
    const lanes = 2;                                               // north->south and south->north
    const perLaneHour = exits / ((duration - warmup) / 3600) / lanes;
    return { perLaneHour: perLaneHour, headway: 3600 / perLaneHour, exits: exits };
  } finally {
    delete core.SCENARIOS.__saturation;
  }
}

module.exports = { saturationFlow: saturationFlow };

if (require.main === module) {
  const runs = [1, 2, 3, 4, 5].map(function (s) { return saturationFlow(s, 900, 120); });
  const mean = runs.reduce(function (a, r) { return a + r.perLaneHour; }, 0) / runs.length;
  const lines = ['# ולידציה של הסימולטור: זרימת רוויה', '',
    'צומת אחד, ירוק קבוע לציר צפון–דרום, וביקוש גבוה בהרבה מהקיבולת, כך שתמיד יש תור בקו העצירה. אחרי 120 שניות חימום, קצב היציאה הוא זרימת הרוויה של נתיב.', '',
    '| זרע | מכוניות לשעה לנתיב | מרווח בין מכוניות (שניות) |', '|---|---|---|'];
  runs.forEach(function (r, i) { lines.push('| ' + (i + 1) + ' | ' + r.perLaneHour.toFixed(0) + ' | ' + r.headway.toFixed(2) + ' |'); });
  lines.push('', '**ממוצע: ' + mean.toFixed(0) + ' מכוניות לשעה לנתיב** (מרווח ' + (3600 / mean).toFixed(2) + ' שניות). הערך האידיאלי ב־Highway Capacity Manual הוא 1,900 (מרווח של כ־1.9 שניות).', '');
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'validation.md'), lines.join('\n'));
  console.log(lines.join('\n'));
}
