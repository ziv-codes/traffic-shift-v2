/**
 * Traffic Shift - page shell: tabs (play / benchmark / about) and the benchmark view.
 */
(function () {
  'use strict';
  const TS = window.TS;
  const core = TS.core, controllers = TS.controllers, charts = TS.charts;
  const ORDER = controllers.ORDER;
  const $ = function (id) { return document.getElementById(id); };

  // ---------- tabs ----------
  const TABS = ['play', 'bench', 'about'];
  function show(name) {
    if (TABS.indexOf(name) < 0) name = 'play';
    TABS.forEach(function (t) {
      $('view-' + t).hidden = t !== name;
      const b = $('tab-' + t);
      b.setAttribute('aria-selected', String(t === name));
      b.tabIndex = t === name ? 0 : -1;
    });
    if (name === 'bench') renderBench();
    try { if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name); } catch (e) { /* file:// in some browsers */ }
  }
  TABS.forEach(function (t) { $('tab-' + t).addEventListener('click', function () { show(t); }); });
  window.addEventListener('hashchange', function () { show(location.hash.slice(1)); });

  // ---------- benchmark ----------
  function palette() {
    const c = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    const m = /^#([0-9a-f]{6})$/i.exec(c);
    const n = m ? parseInt(m[1], 16) : 0xffffff;
    const dark = ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 110;
    return dark
      ? { fixed: '#9BB0C2', webster: '#E8B24A', actuated: '#B79BEF', maxpressure: '#7FB0E0' }
      : { fixed: '#6B7F94', webster: '#B77D0E', actuated: '#7B4BC0', maxpressure: '#2F5E8C' };
  }
  Object.keys(core.LEVELS).forEach(function (k) { const o = document.createElement('option'); o.value = k; o.textContent = core.LEVELS[k].name; if (k === '2x2') o.selected = true; $('benchLevel').appendChild(o); });
  Object.keys(core.SCENARIOS).forEach(function (k) { const o = document.createElement('option'); o.value = k; o.textContent = core.SCENARIOS[k].name; if (k === 'rush') o.selected = true; $('benchScen').appendChild(o); });
  $('benchLevel').addEventListener('change', renderBench);
  $('benchScen').addEventListener('change', renderBench);

  function fmtP(p) { return p < 0.001 ? '< 0.001' : p.toFixed(3); }
  function renderBench() {
    const B = window.TS_BENCH;
    $('benchMissing').hidden = !!B;
    $('benchBody').hidden = !B;
    if (!B) return;
    $('benchMeta').textContent = B.meta.seeds + ' תנועות שונות (מספרים 1–' + B.meta.seeds + '), ' + B.meta.duration + ' שניות לכל ריצה. בכל מספר כל האלגוריתמים קיבלו אותה תנועה בדיוק. הנתונים נוצרו ב־' + B.meta.generated + '.';
    const level = $('benchLevel').value, scen = $('benchScen').value;
    const cell = B.cells[level + '|' + scen], pal = palette();
    charts.barChart($('benchChart'), ORDER.map(function (k) {
      const t = cell.ctrl[k].thr;
      return { label: controllers.INFO[k].name, value: t.mean, lo: t.ci[0], hi: t.ci[1], color: pal[k] };
    }));
    const body = $('benchTable'); body.innerHTML = '';
    const best = ORDER.slice().sort(function (a, b) { return cell.ctrl[b].thr.mean - cell.ctrl[a].thr.mean; })[0];
    ORDER.forEach(function (k) {
      const c = cell.ctrl[k], tr = document.createElement('tr');
      if (k === best) tr.className = 'best';
      const vals = [controllers.INFO[k].name, c.thr.mean.toFixed(1), '±' + ((c.thr.ci[1] - c.thr.ci[0]) / 2).toFixed(1), c.thr.median.toFixed(1), c.wait.mean.toFixed(1),
        c.switches.toFixed(0)];
      vals.forEach(function (v, i) { const td = document.createElement('td'); td.textContent = v; if (i > 0) td.className = 'num'; tr.appendChild(td); });
      body.appendChild(tr);
    });
    const tb = $('benchTests'); tb.innerHTML = '';
    Object.keys(cell.tests).forEach(function (key) {
      const parts = key.split('|'), t = cell.tests[key];
      const winner = t.aBetter ? parts[0] : parts[1], loser = t.aBetter ? parts[1] : parts[0];
      const tr = document.createElement('tr');
      [{ html: '<bdi>' + controllers.INFO[winner].name + '</bdi> טוב יותר מ־<bdi>' + controllers.INFO[loser].name + '</bdi>' }, fmtP(t.p), t.p < 0.05 ? 'מובהק' : 'לא מובהק'].forEach(function (v, i) {
        const td = document.createElement('td'); if (v.html) td.innerHTML = v.html; else td.textContent = v;
        if (i === 1) td.className = 'num'; if (i === 2 && t.p < 0.05) td.className = 'sig'; tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    // overall table across all cells
    const wins = {}, rank = {}; ORDER.forEach(function (k) { wins[k] = 0; rank[k] = 0; });
    let n = 0;
    Object.keys(B.cells).forEach(function (key) {
      const c = B.cells[key];
      const r = ORDER.slice().sort(function (a, b) { return c.ctrl[b].thr.mean - c.ctrl[a].thr.mean; });
      wins[r[0]]++; r.forEach(function (k, i) { rank[k] += i + 1; }); n++;
    });
    const ob = $('benchOverall'); ob.innerHTML = '';
    ORDER.slice().sort(function (a, b) { return rank[a] - rank[b]; }).forEach(function (k) {
      const tr = document.createElement('tr');
      [controllers.INFO[k].name, String(wins[k]) + ' מתוך ' + n, (rank[k] / n).toFixed(2)].forEach(function (v, i) { const td = document.createElement('td'); td.textContent = v; if (i > 0) td.className = 'num'; tr.appendChild(td); });
      ob.appendChild(tr);
    });
  }

  // ---------- start ----------
  const game = TS.game.init();
  TS.instance = game; // handy for tests and demos (game.frame(timestamp) advances the loop)
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  function themeChanged() { game.redraw(); if (!$('view-bench').hidden) renderBench(); }
  if (mq.addEventListener) mq.addEventListener('change', themeChanged);
  new MutationObserver(themeChanged).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.addEventListener('resize', function () { if (!$('view-bench').hidden) renderBench(); });
  const first = (new URLSearchParams(location.search).get('tab')) || location.hash.slice(1) || 'play';
  show(first);
})();
