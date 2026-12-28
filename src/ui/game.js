/**
 * Traffic Shift - the playable part: map rendering, the round loop, the comparison with the
 * algorithms, the star rating, the cumulative chart and the round history / export.
 */
(function (root, factory) {
  root.TS = root.TS || {};
  root.TS.game = factory(root.TS);
})(typeof self !== 'undefined' ? self : this, function (TS) {
  'use strict';
  const core = TS.core, controllers = TS.controllers, runner = TS.runner, charts = TS.charts, bgmod = TS.background;
  const CFG = core.CFG, ORDER = controllers.ORDER;
  const $ = function (id) { return document.getElementById(id); };
  const STORE = 'traffic-shift-rounds-v1';

  function init() {
    const cv = $('cv'), ctx = cv.getContext('2d');
    const cfg = { level: '2x2', scen: 'rush', ctrl: 'human', dur: 120, speed: 1, seed: 11 };
    let sim = null, running = false, finished = false, started = false, lastTs = 0, acc = 0, hover = -1, frameN = 0;
    let bg = null, bgKey = '';
    const view = { pad: 16, scale: 1, WW: 1, HH: 1, dpr: 1 };
    const col = {};
    const cache = {};              // algorithm results per configuration
    const memCum = {};             // cumulative-exits curve of the best human round per configuration
    let hist = [];
    try { hist = JSON.parse(localStorage.getItem(STORE) || '[]'); } catch (e) { hist = []; }
    function saveHist() { try { localStorage.setItem(STORE, JSON.stringify(hist.slice(-100))); } catch (e) { /* storage unavailable */ } }

    // ---------- helpers ----------
    function isDark() {
      const c = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return false;
      const n = parseInt(m[1], 16);
      return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 110;
    }
    function colors() {
      const cs = getComputedStyle(document.documentElement);
      ['bg', 'surface', 'fg', 'muted', 'accent', 'go', 'stop', 'amber', 'line'].forEach(function (n) { col[n] = cs.getPropertyValue('--' + n).trim(); });
    }
    function palette() {
      const d = isDark();
      return {
        human: d ? '#55C4A0' : '#18694F',
        fixed: d ? '#9BB0C2' : '#6B7F94',
        webster: d ? '#E8B24A' : '#B77D0E',
        actuated: d ? '#B79BEF' : '#7B4BC0',
        maxpressure: d ? '#7FB0E0' : '#2F5E8C',
        ea: d ? '#F08AC0' : '#B0307A'
      };
    }
    const roundKey = function () { return [cfg.level, cfg.scen, cfg.seed, cfg.dur].join('|'); };
    function compare() {
      const k = roundKey();
      if (!cache[k]) cache[k] = runner.compareAll(cfg.level, cfg.scen, cfg.dur, cfg.seed);
      return cache[k];
    }
    function newSim(ctrlKey) {
      return core.makeSim({ level: cfg.level, scen: cfg.scen, seed: cfg.seed, duration: cfg.dur, controller: ctrlKey === 'human' ? null : controllers.make(ctrlKey) });
    }
    function starsHtml(n) {
      let h = '';
      for (let i = 1; i <= 3; i++) h += '<span class="' + (i <= n ? 'on' : 'off') + '">★</span>';
      return '<span class="stars" role="img" aria-label="' + n + ' מתוך 3 כוכבים">' + h + '</span>';
    }

    // ---------- select options ----------
    Object.keys(core.LEVELS).forEach(function (k) { const o = document.createElement('option'); o.value = k; o.textContent = core.LEVELS[k].name; if (k === cfg.level) o.selected = true; $('level').appendChild(o); });
    Object.keys(core.SCENARIOS).forEach(function (k) { const o = document.createElement('option'); o.value = k; o.textContent = core.SCENARIOS[k].name; if (k === cfg.scen) o.selected = true; $('scen').appendChild(o); });

    // ---------- layout ----------
    function fit() {
      const net = sim.net, pad = view.pad;
      view.WW = net.W + 2 * pad; view.HH = net.H + 2 * pad;
      const wrap = $('wrap');
      const avail = wrap.parentElement.clientWidth;
      const cssW = Math.min(avail, view.WW * 2.6, 720);
      const cssH = cssW * view.HH / view.WW;
      view.dpr = window.devicePixelRatio || 1;
      view.scale = cssW / view.WW;
      cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px';
      cv.width = Math.round(cssW * view.dpr); cv.height = Math.round(cssH * view.dpr);
      wrap.style.width = cssW + 'px';
      bgKey = '';
    }
    window.addEventListener('resize', function () { if (sim) { fit(); redrawResults(); } });

    // ---------- drawing ----------
    function rr(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }
    function lanePos(lane, s) {
      const E = CFG.E, D = CFG.D, off = CFG.laneOff;
      if (lane.kind === 'H') return { x: lane.dir === 1 ? s : lane.len - s, y: E + lane.idx * D + (lane.dir === 1 ? off : -off), horiz: true };
      return { x: E + lane.idx * D + (lane.dir === 1 ? -off : off), y: lane.dir === 1 ? s : lane.len - s, horiz: false };
    }
    function queues(inter) {
      const q = [0, 0];
      for (let a = 0; a < 2; a++) for (const x of inter.inLanes[a]) q[a] += core.approach(x.lane, x.st, CFG.detRange).q;
      return q;
    }
    function draw() {
      if (!sim) return;
      if (frameN % 20 === 0 || !col.bg) colors();
      frameN++;
      const net = sim.net, pad = view.pad, k = view.dpr * view.scale;
      const dk = isDark();
      const key = cfg.level + '|' + cv.width + 'x' + cv.height + '|' + dk;
      if (bgKey !== key) { bg = bgmod.build(net, view, { w: cv.width, h: cv.height }, dk); bgKey = key; }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.drawImage(bg, 0, 0);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.translate(pad, pad);
      ctx.direction = 'ltr';

      // stop-line lights
      net.lanes.forEach(function (lane) {
        lane.stops.forEach(function (st) {
          const ls = core.lightState(st.inter, lane.axis);
          ctx.fillStyle = ls === 'G' ? col.go : (ls === 'Y' ? col.amber : col.stop);
          const p = lanePos(lane, st.s);
          ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 0.25;
          if (lane.kind === 'H') { ctx.fillRect(p.x - 0.9, p.y - 4.3, 1.8, 8.6); ctx.strokeRect(p.x - 0.9, p.y - 4.3, 1.8, 8.6); }
          else { ctx.fillRect(p.x - 4.3, p.y - 0.9, 8.6, 1.8); ctx.strokeRect(p.x - 4.3, p.y - 0.9, 8.6, 1.8); }
        });
      });
      // cars
      net.lanes.forEach(function (lane) {
        lane.cars.forEach(function (car) {
          const p = lanePos(lane, car.s - car.len / 2);
          const L = 6.4, W = 3.4;
          const bw = p.horiz ? L : W, bh = p.horiz ? W : L;
          ctx.fillStyle = 'rgba(0,0,0,.30)'; rr(p.x - bw / 2 + 0.7, p.y - bh / 2 + 0.7, bw, bh, 1); ctx.fill();
          ctx.fillStyle = car.v < 0.5 ? '#FFB224' : '#5AA9FF'; ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 0.25;
          rr(p.x - bw / 2, p.y - bh / 2, bw, bh, 1); ctx.fill(); ctx.stroke();
          ctx.fillStyle = 'rgba(255,255,255,.28)';
          if (p.horiz) rr(p.x - 1.3, p.y - 1.1, 2.6, 2.2, 0.6); else rr(p.x - 1.1, p.y - 1.3, 2.2, 2.6, 0.6);
          ctx.fill();
        });
        if (lane.pend.length) {
          const p0 = lanePos(lane, 0), inw = lane.dir === 1 ? 1 : -1;
          const bx = p0.horiz ? p0.x + inw * 9 : p0.x, by = p0.horiz ? p0.y : p0.y + inw * 9;
          ctx.fillStyle = col.stop; rr(bx - 8, by - 4.5, 16, 9, 4.5); ctx.fill();
          ctx.fillStyle = col.surface; ctx.font = '700 6.5px Heebo, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('+' + lane.pend.length, bx, by + 0.3);
        }
      });
      // intersection markers
      net.inters.forEach(function (i, idx) {
        const ph = i.phase;
        ctx.fillStyle = 'rgba(10,16,14,.62)'; ctx.beginPath(); ctx.arc(i.x, i.y, 6.6, 0, 6.2832); ctx.fill();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = ph === 'G' ? col.go : (ph === 'Y' ? col.amber : col.stop);
        ctx.font = '700 11px Heebo, sans-serif';
        ctx.fillText(ph === 'R' ? '•' : (i.axis === 0 ? '↕' : '↔'), i.x, i.y + 0.5);
        if (ph === 'G' && i.greenT < CFG.minGreen) {
          ctx.strokeStyle = col.muted; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(i.x, i.y, 12.5, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * (i.greenT / CFG.minGreen)); ctx.stroke();
        }
        if (i.req) {
          ctx.strokeStyle = col.accent; ctx.lineWidth = 1.4; ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.arc(i.x, i.y, 15, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]);
        }
        if (hover === idx && cfg.ctrl === 'human' && running) {
          ctx.strokeStyle = col.accent; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(i.x, i.y, 17, 0, 6.2832); ctx.stroke();
        }
        // queue counters (what a loop detector would see): vertical | horizontal
        const q = queues(i);
        ctx.fillStyle = 'rgba(10,16,14,.7)'; rr(i.x + 11, i.y + 10, 34, 9, 4.5); ctx.fill();
        ctx.font = '700 6px Heebo, sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = q[0] > q[1] ? col.amber : '#E8EEEB'; ctx.fillText('↕ ' + q[0], i.x + 21, i.y + 14.6);
        ctx.fillStyle = q[1] > q[0] ? col.amber : '#E8EEEB'; ctx.fillText('↔ ' + q[1], i.x + 36, i.y + 14.6);
        // number badge
        const bx = i.x + 16, by = i.y - 16;
        ctx.fillStyle = col.surface; ctx.strokeStyle = col.accent; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(bx, by, 5.2, 0, 6.2832); ctx.fill(); ctx.stroke();
        ctx.fillStyle = col.fg; ctx.font = '700 6.5px Heebo, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1), bx, by + 0.4);
      });
    }

    // ---------- HUD ----------
    function fmt(t) { t = Math.max(0, Math.ceil(t)); const m = Math.floor(t / 60), s = t % 60; return m + ':' + (s < 10 ? '0' : '') + s; }
    function hud() {
      if (!sim) return;
      $('sTime').textContent = started ? fmt(cfg.dur - sim.t) : fmt(cfg.dur);
      if (!started) {
        $('sCars').textContent = '0'; $('sThr').textContent = '—'; $('sWait').textContent = '—'; $('sQ').textContent = '0';
        return;
      }
      $('sCars').textContent = sim.exited;
      const r = finished ? sim.exited / (sim.t / 60) : sim.rolling();
      $('sThr').textContent = r == null ? '—' : r.toFixed(1);
      $('sWait').textContent = sim.exited ? (sim.totalWait / sim.exited).toFixed(1) + ' שנ׳' : '—';
      $('sQ').textContent = sim.queued();
    }

    // ---------- overlay / buttons ----------
    function setOverlay(mode, res) {
      const ov = $('overlay');
      $('ovStars').innerHTML = '';
      if (mode === 'none') { ov.hidden = true; return; }
      ov.hidden = false;
      if (mode === 'idle') {
        $('ovTitle').textContent = cfg.ctrl === 'human' ? 'מוכנים?' : 'צפייה באלגוריתם';
        $('ovText').textContent = cfg.ctrl === 'human'
          ? 'לחצו על צומת כדי להחליף את הרמזור שלו. כל החלפה עולה ' + (CFG.yellow + CFG.allred) + ' שניות שבהן אין ירוק לאף כיוון.'
          : 'האלגוריתם ' + controllers.INFO[cfg.ctrl].name + ' ישלוט בכל הצמתים, ואתם צופים. כך רואים איך הוא מתמודד עם אותה תנועה.';
        $('ovBtn').textContent = 'התחל סיבוב';
      } else if (mode === 'paused') {
        $('ovTitle').textContent = 'מושהה'; $('ovText').textContent = 'לחצו המשך כדי לחזור לסיבוב.'; $('ovBtn').textContent = 'המשך';
      } else if (mode === 'done') {
        $('ovTitle').textContent = res.thr.toFixed(1) + ' מכוניות בדקה';
        if (cfg.ctrl === 'human') $('ovStars').innerHTML = starsHtml(runner.stars(res.thr, compare()));
        $('ovText').textContent = res.exited + ' מכוניות עברו, המתנה ממוצעת ' + res.wait.toFixed(1) + ' שניות, ' + res.switches + ' החלפות.' +
          (cfg.ctrl === 'human' ? ' ההשוואה לאלגוריתמים בצד.' : '');
        $('ovBtn').textContent = 'סיבוב נוסף';
      }
    }
    function updateButtons() {
      $('bStart').textContent = started && !finished ? 'התחל מחדש' : 'התחל סיבוב';
      $('bPause').disabled = !(started && !finished);
      $('bPause').textContent = running ? 'השהה' : 'המשך';
    }
    function describe() {
      const n = core.LEVELS[cfg.level].R * core.LEVELS[cfg.level].C;
      $('ctrlDesc').textContent = cfg.ctrl === 'human'
        ? 'אתם מחליפים: לחיצה על צומת מבקשת החלפה. החלפה אפשרית רק אחרי ' + CFG.minGreen + ' שניות ירוק, והבקשה נשמרת עד אז.'
        : controllers.INFO[cfg.ctrl].desc;
      $('hint').textContent = cfg.ctrl === 'human'
        ? 'לחצו על צומת, או על מקש 1–' + n + ', כדי להחליף רמזור. המספרים הקטנים ליד כל צומת הם אורך התור בכל ציר: ↕ צפון–דרום, ↔ מזרח–מערב.'
        : 'האלגוריתם שולט, ואתם צופים. בחרו "אתם" כדי לשחק בעצמכם.';
      $('scenDesc').textContent = core.SCENARIOS[cfg.scen].desc;
    }

    // ---------- round flow ----------
    function buildPreview() {
      sim = newSim('maxpressure');
      for (let i = 0; i < 450; i++) sim.step();
      sim.controller = null;
      running = false; finished = false; started = false; acc = 0;
      fit(); setOverlay('idle'); updateButtons(); renderResults(null);
    }
    function start() {
      sim = newSim(cfg.ctrl);
      fit();
      running = true; finished = false; started = true; acc = 0; lastTs = 0;
      setOverlay('none'); updateButtons();
    }
    function finish() {
      running = false; finished = true;
      const r = sim.result();
      if (cfg.ctrl === 'human') {
        const round = {
          when: new Date().toISOString(), who: 'human', level: cfg.level, scen: cfg.scen, seed: cfg.seed, duration: cfg.dur,
          thr: +r.thr.toFixed(2), wait: +r.wait.toFixed(2), exited: r.exited, switches: r.switches,
          log: sim.log.slice(0, 400)
        };
        hist.push(round); saveHist();
        const k = roundKey();
        const prev = hist.filter(function (h) { return h.level === cfg.level && h.scen === cfg.scen && h.seed === cfg.seed && h.duration === cfg.dur; });
        if (prev.every(function (h) { return h.thr <= round.thr; })) memCum[k] = r.cum;
      }
      setOverlay('done', r); updateButtons(); renderResults(r);
      $('live').textContent = 'הסיבוב הסתיים: ' + r.thr.toFixed(1) + ' מכוניות בדקה.';
    }

    // ---------- results ----------
    function mineForConfig() {
      return hist.filter(function (h) { return h.who === 'human' && h.level === cfg.level && h.scen === cfg.scen && h.seed === cfg.seed && h.duration === cfg.dur; });
    }
    function renderResults() {
      const A = compare(), pal = palette();
      const mine = mineForConfig();
      let best = null;
      mine.forEach(function (h) { if (!best || h.thr > best.thr) best = h; });
      const rows = ORDER.map(function (k) { return { key: k, label: controllers.INFO[k].name, thr: A[k].thr, wait: A[k].wait, sw: A[k].switches, color: pal[k], me: false }; });
      if (best) rows.push({ key: 'me', label: 'אתם: הסיבוב הטוב ביותר', thr: best.thr, wait: best.wait, sw: best.switches, color: pal.human, me: true });
      if (mine.length > 1) { const lh = mine[mine.length - 1]; if (lh !== best) rows.push({ key: 'me2', label: 'אתם: הסיבוב האחרון', thr: lh.thr, wait: lh.wait, sw: lh.switches, color: pal.human, me: true }); }
      rows.sort(function (a, b) { return b.thr - a.thr; });
      const mx = rows.reduce(function (m, r) { return Math.max(m, r.thr); }, 0);
      const bars = $('bars'); bars.innerHTML = '';
      rows.forEach(function (r, i) {
        const d = document.createElement('div'); d.className = 'bar' + (r.me ? ' me' : '');
        d.innerHTML = '<span class="rk"></span><span class="nm"></span><b></b><span class="track"><span class="fill"></span></span><small></small>';
        d.querySelector('.rk').textContent = String(i + 1);
        d.querySelector('.nm').textContent = r.label;
        d.querySelector('b').textContent = r.thr.toFixed(1);
        const f = d.querySelector('.fill'); f.style.width = (mx ? r.thr / mx * 100 : 0) + '%'; f.style.background = r.color;
        d.querySelector('small').textContent = 'המתנה ממוצעת ' + r.wait.toFixed(1) + ' שנ׳ · ' + r.sw + ' החלפות';
        bars.appendChild(d);
      });
      const v = $('verdict');
      if (!best) { v.innerHTML = 'שחקו סיבוב כדי להוסיף את התוצאה שלכם. האלגוריתמים כבר חושבו על אותה תנועה.'; $('starsRow').innerHTML = ''; }
      else {
        const better = ORDER.filter(function (k) { return A[k].thr > best.thr; }).sort(function (a, b) { return A[a].thr - A[b].thr; });
        const stars = runner.stars(best.thr, A);
        $('starsRow').innerHTML = starsHtml(stars);
        if (!better.length) v.textContent = 'ניצחתם את כל חמשת האלגוריתמים בתנועה הזו.';
        else {
          const next = better[0];
          v.innerHTML = 'מקום ' + (better.length + 1) + ' מתוך ' + (ORDER.length + 1) + '. כדי לעקוף את <bdi>' + controllers.INFO[next].name + '</bdi> חסרות ' + (A[next].thr - best.thr).toFixed(1) + ' מכוניות בדקה.';
        }
      }
      // cumulative chart
      const series = ORDER.map(function (k) { return { label: controllers.INFO[k].name, color: pal[k], values: A[k].cum, width: 1.6 }; });
      const mc = memCum[roundKey()];
      if (mc) series.push({ label: 'אתם', color: pal.human, values: mc, width: 2.6 });
      charts.lineChart($('cumChart'), series, { xLabel: 'שניות' });
      $('legend').innerHTML = series.map(function (s) { return '<span><i style="background:' + s.color + '"></i>' + (s.label === 'אתם' ? 'אתם (הסיבוב הטוב)' : s.label) + '</span>'; }).join('');
      renderHistory();
    }
    function redrawResults() { renderResults(null); }
    function renderHistory() {
      const body = $('histBody'); body.innerHTML = '';
      const last = hist.slice(-8).reverse();
      $('histEmpty').hidden = last.length > 0;
      $('histTable').hidden = last.length === 0;
      last.forEach(function (h) {
        const A = runner.compareAll(h.level, h.scen, h.duration, h.seed);
        const tr = document.createElement('tr');
        const cells = [core.LEVELS[h.level].name, core.SCENARIOS[h.scen].name, String(h.seed), h.thr.toFixed(1)];
        cells.forEach(function (c) { const td = document.createElement('td'); td.textContent = c; tr.appendChild(td); });
        const td = document.createElement('td'); td.innerHTML = starsHtml(runner.stars(h.thr, A)); tr.appendChild(td);
        body.appendChild(tr);
      });
    }

    // ---------- events ----------
    function onCfg() { describe(); buildPreview(); }
    $('bStart').addEventListener('click', start);
    $('ovBtn').addEventListener('click', function () {
      if (started && !finished && !running) { running = true; lastTs = 0; setOverlay('none'); updateButtons(); } else start();
    });
    $('bPause').addEventListener('click', function () {
      if (!started || finished) return;
      running = !running; lastTs = 0; setOverlay(running ? 'none' : 'paused'); updateButtons();
    });
    $('bReset').addEventListener('click', buildPreview);
    $('level').addEventListener('change', function () { cfg.level = this.value; onCfg(); });
    $('scen').addEventListener('change', function () { cfg.scen = this.value; onCfg(); });
    $('dur').addEventListener('change', function () { cfg.dur = +this.value; onCfg(); });
    $('seed').addEventListener('change', function () { cfg.seed = Math.max(1, Math.min(999, Math.round(+this.value || 11))); this.value = cfg.seed; onCfg(); });
    $('seedRand').addEventListener('click', function () { cfg.seed = 1 + Math.floor(Math.random() * 999); $('seed').value = cfg.seed; onCfg(); });
    document.querySelectorAll('input[name=ctrl]').forEach(function (el) { el.addEventListener('change', function () { cfg.ctrl = this.value; onCfg(); }); });
    document.querySelectorAll('input[name=speed]').forEach(function (el) { el.addEventListener('change', function () { cfg.speed = +this.value; }); });
    $('bClear').addEventListener('click', function () { hist = []; saveHist(); Object.keys(memCum).forEach(function (k) { delete memCum[k]; }); renderResults(null); });
    $('bExport').addEventListener('click', function () {
      const blob = new Blob([JSON.stringify(hist, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'traffic-shift-rounds.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });

    function interAt(ev) {
      const rect = cv.getBoundingClientRect();
      const x = (ev.clientX - rect.left) / rect.width * view.WW - view.pad;
      const y = (ev.clientY - rect.top) / rect.height * view.HH - view.pad;
      let best = -1, bd = 34 * 34;
      sim.net.inters.forEach(function (i, idx) { const d = (i.x - x) * (i.x - x) + (i.y - y) * (i.y - y); if (d < bd) { bd = d; best = idx; } });
      return best;
    }
    cv.addEventListener('pointermove', function (ev) { hover = interAt(ev); cv.style.cursor = (hover >= 0 && running && cfg.ctrl === 'human') ? 'pointer' : 'default'; });
    cv.addEventListener('pointerleave', function () { hover = -1; });
    cv.addEventListener('pointerdown', function (ev) {
      if (!running || cfg.ctrl !== 'human') return;
      const idx = interAt(ev);
      if (idx >= 0) sim.requestSwitch(sim.net.inters[idx], 'human');
    });
    document.addEventListener('keydown', function (ev) {
      const tg = ev.target && ev.target.tagName;
      if (tg === 'SELECT' || tg === 'INPUT' || tg === 'BUTTON' || tg === 'TEXTAREA') return;
      if ($('view-play').hidden) return;
      if (ev.key >= '1' && ev.key <= '9' && running && cfg.ctrl === 'human') {
        const i = sim.net.inters[+ev.key - 1]; if (i) sim.requestSwitch(i, 'human');
      } else if (ev.key === ' ') {
        ev.preventDefault();
        if (!started || finished) start(); else $('bPause').click();
      }
    });

    // ---------- main loop ----------
    function frame(ts) {
      if (!lastTs) lastTs = ts;
      let dt = (ts - lastTs) / 1000; lastTs = ts; if (dt > 0.5) dt = 0.5; if (dt < 0) dt = 0;
      if (running && sim) {
        acc += dt * cfg.speed;
        while (acc >= CFG.dt && running) {
          sim.step(); acc -= CFG.dt;
          if (sim.t >= cfg.dur - 1e-9) finish();
        }
      }
      if (!$('view-play').hidden) { draw(); hud(); }
      requestAnimationFrame(frame);
    }

    describe();
    const qp = new URLSearchParams(location.search);
    if (qp.get('level') && core.LEVELS[qp.get('level')]) { cfg.level = qp.get('level'); $('level').value = cfg.level; }
    if (qp.get('scen') && core.SCENARIOS[qp.get('scen')]) { cfg.scen = qp.get('scen'); $('scen').value = cfg.scen; }
    if (qp.get('seed')) { cfg.seed = Math.max(1, Math.min(999, +qp.get('seed') || 11)); $('seed').value = cfg.seed; }
    describe();
    buildPreview();
    const warm = +qp.get('warm');       // screenshots / demos: fast-forward an algorithm-driven round, then pause
    if (warm > 0) {
      const ctl = qp.get('ctrl') && controllers.ORDER.indexOf(qp.get('ctrl')) >= 0 ? qp.get('ctrl') : 'maxpressure';
      sim = newSim(ctl); fit(); started = true;
      for (let w = 0; w < warm * 10; w++) sim.step();
      running = false; setOverlay('none'); updateButtons();
    }
    // demo mode for the README screenshots: a scripted player (switches an intersection when the
    // waiting queue on the red axis is clearly longer than on the green axis) plays a whole round at once
    if (qp.get('demo') === 'round') {
      cfg.ctrl = 'human'; start();
      while (running) {
        sim.step();
        if (sim.n % 10 === 0) {
          sim.net.inters.forEach(function (inter) {
            const q = queues(inter);
            if (q[1 - inter.axis] > q[inter.axis] + 2) sim.requestSwitch(inter, 'human');
          });
        }
        if (sim.t >= cfg.dur - 1e-9) finish();
      }
    }
    requestAnimationFrame(frame);

    return { redraw: function () { bgKey = ''; renderResults(null); }, frame: frame };
  }

  return { init: init };
});
