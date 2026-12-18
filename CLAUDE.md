# CLAUDE.md — Traffic Shift

Hand-off and working guide for Claude Code. Read this first: it says what the project is, what has been built, what the team decided, what is still open, and the rules to keep.

## What this is

A two-person mini software project for the course **"נושאים ביישומים של מדעי המחשב" (232.1.4741)**, lecturer Prof. Moshe Sipper. **Due Friday 15 January 2027.** It is graded on the **final report**, which is this repo's `README.md` (Hebrew), submitted as a GitHub repo with code plus README.

For a "system/software" project the README must contain: introduction, system characterization, implementation description, demonstration (screenshots/video), conclusions. Group members' names at the top, no ID numbers. The lecturer already **approved the idea**.

**The game:** *Traffic Shift*. A human switches traffic lights in real time to maximize cars per minute, and the result is compared with traffic-control algorithms on **identical traffic**.

Team: Natalie Bramly and Ziv (Ziv's surname is still missing from the README team line and from `LICENSE`).

## Status (what exists and works)

- **Simulator** (`src/sim/core.js`): deterministic discrete-time microsimulation (dt 0.1 s, step counter, no float time), 1-D lane tracks, car following `v = sqrt(2·b·(gap−s0))`, yellow 3 s, all-red 1.5 s, minimum green 8 s, box-blocking avoidance, Poisson arrivals from per-lane seeds, virtual entry queue counted in waits. Levels 1x1, 1x2, 2x2, 2x3. Scenarios: normal, rush, event.
- **Controllers** (`src/sim/controllers.js`, `ORDER = fixed, webster, actuated, maxpressure`): four classical ones.
- **Removed on 2026-12-18 (team decision):** the evolutionary controller (EA) and the ambulance / emergency scenario. They are not part of the project now; their last version is in git history (commit `ac2519c`).
- **Game UI** (`index.html`, `styles.css`, `src/ui/*`): Hebrew RTL, tabs play / benchmark / about, light and dark, mobile. Human rounds are logged (every click with queue state) in `localStorage` key `traffic-shift-rounds-v1` and exportable as JSON. URL params: `?demo=round` (scripted player, **not a human**), `?tab=`, `?level=`, `?scen=`, `?seed=`, `?ctrl=`, `?warm=`.
- **Experiments** (`experiments/`): `tune.js` (grid-tunes fixed/actuated/maxpressure on seeds 101–110), `benchmark.js` (30 seeds × 4 levels × 3 scenarios × 4 controllers = 1,440 runs → `results/`), `analyze-human.js` (Wilcoxon of exported human rounds vs algorithms).
- **Tests:** 16 pass (`npm test`, which runs `node --test tests/*.test.js`; do **not** use `node --test tests/` — it fails on Node 26).
- **Single-file build:** `npm run build` → `dist/traffic-shift.html` (about 107 KB, works from `file://`, no server).
- **Docs:** README sections 1–5 are complete and match the numbers below; screenshots in `docs/screenshots/`, `docs/demo.gif`, `docs/demo.mp4`.

## Results (seeds 1–30, never seen by tuning)

Mean over the 12 level × scenario cells, cars/min: **Max-pressure 44.3**, Actuated 42.3, Fixed-time 41.3, Webster 36.5. Max-pressure wins 11/12 cells (average rank 1.08), significant (Wilcoxon p<0.05, best vs second) in 10 of 12; the one it does not win (1x2 normal) is a tie with Fixed-time (40.5 vs 40.5, p = 0.96). Its lead grows with network size and load (about 5.5 cars/min in 2x3 rush). Full tables: `results/summary.md`. Re-tuning without the emergency scenario moved Max-pressure to hyst 6, maxGreen 60 (hyst 6 is the top of the tuning grid).

## Decisions the team made (and why)

1. **Idea:** the traffic-light game (over an earlier "Cupid's Chaos" matching idea, shelved). The lecturer approved it.
2. **Comparison design:** same seed ⇒ identical traffic for the player and every controller, so comparisons are paired and Wilcoxon applies.
3. **Fair baselines:** fixed/actuated/maxpressure are tuned on seeds 101–110, disjoint from the benchmark seeds 1–30, so they are not strawmen. Webster is a formula and has nothing to tune.
4. **No EA and no ambulance (2026-12-18).** An evolutionary controller and an ambulance scenario were built and then removed by the team; the project compares the player with the four classical controllers only. Do not bring them back unless asked.
5. **UI wording:** the Hebrew word "זרע" for *seed* confused users. The seed input is labelled **"SEED תנועה"** (with the range 1–999; changed by Ziv on 2026-12-18); other UI text still says "מספר תנועה". The README defines "זרע (seed)" once. Scenario `event` is shown as **"גל מהמזרח"**.
7. **Benchmark tab is simple (Ziv, 2026-12-18):** it shows cars/min per algorithm (bars without error bars, a table without a CI column) and the 12-cell summary. Confidence intervals and Wilcoxon tests are not shown in the game, but stay in `results/summary.md` and the README. The About page explains each algorithm and how it works in practice (texts approved by Ziv).
6. **Repo:** the project moved to `ziv-codes/traffic-shift-v2` on 2026-12-18 (see "Working with git"). The repo should be public so the lecturer can open it.

## Honest limits — keep these in the report, do not overclaim

- **No user study yet.** Every result is algorithm-vs-algorithm. Never present the scripted `?demo=round` player as a human, and do not claim anything about "human vs algorithm" until real rounds are collected and analyzed.
- **Wins are inside the model**, not on real roads. No turns, pedestrians, lane changes or green waves. Rounds are 2 minutes starting from an empty road.
- The citations Webster (1958, Road Research Technical Paper 39) and Varaiya (2013, Transportation Research Part C 36) were written from memory. Webster's report number is confirmed; check Varaiya's volume before submission.

## Open decisions (options discussed, with rough effort)

| # | Option | Effort | Status |
|---|---|---|---|
| B | Shared control: human and an algorithm split intersections during play; conditions human / algorithm / both | 1 day | Optional |
| D | **User study**: 15–20 people play 5–10 traffic numbers, export JSON, run `analyze-human.js` | 1–2 days (mostly recruiting) | Needed in practice — the main open question is unanswered without it |
| E | Simulator validation: saturation flow, sensitivity to parameters | 0.5 day | Cheap, recommended |
| G | Model extensions (turns, multi-lane, green wave) | 2–4 days | Not recommended, high risk |
| H | Polish: CI for tests, PDF report, Ziv's surname, verify citations (screenshots were re-shot without EA; the GIF/MP4 show only Max-pressure on the map and were kept) | 0.5–1 day | Recommended |

Still to agree with Ziv: who recruits players and by when, and who writes which report section.

## Commands

```bash
npm test                         # 16 tests
npm run bench                    # benchmark, writes results/
npm run tune                     # tune classical controllers (results/tuning.md)
npm run analyze -- rounds.json   # human rounds vs algorithms
npm run build                    # dist/traffic-shift.html
npm run serve                    # python3 -m http.server 8080
```

If you change a controller or the simulator, re-run `npm run bench`, `npm run build`, and update the README tables (`results/summary.md` is generated; the README copies its numbers).

## Code conventions

- No dependencies. Core files are UMD modules: the same file runs in the browser (`TS.*` namespace) and in Node (`require`). Load order in `index.html` matters (`core.js` before `controllers.js`).
- The simulator must stay **deterministic** (step counter, seeded `mulberry32`). A change that breaks determinism breaks every comparison and the tests.
- A controller is `{ decide(sim, intersection) -> boolean, init?(sim) }`. The simulator enforces yellow, all-red and minimum green for everyone, so controllers cannot cheat safety.
- Benchmark seeds are 1–30; tuning uses 101–110. Keep them disjoint.
- UI text is Hebrew, RTL. Number ranges in RTL text need `dir="ltr"` (`<bdi>`), otherwise "2–3" renders reversed.
- Stars rank the player among the algorithms on identical traffic, so adding a controller to `ORDER` changes them.

## Working with git

The game is live on GitHub Pages at https://ziv-codes.github.io/traffic-shift-v2/ (built from `main`, root; every push to `main` updates it).

Remote `origin` is `https://github.com/ziv-codes/traffic-shift-v2` (Ziv's copy, created 2026-12-18, version without EA and ambulance). The earlier repo `https://github.com/NatalieBramly98/traffic-shift` still holds the version with EA and ambulance. Keep commits under GitHub no-reply identities, and never put e-mail addresses, ID numbers or credentials in the repo.
