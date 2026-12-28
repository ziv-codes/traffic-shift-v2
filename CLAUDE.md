# CLAUDE.md — Traffic Shift

Hand-off and working guide for Claude Code. Read this first: it says what the project is, what has been built, what the team decided, what is still open, and the rules to keep.

## What this is

A two-person mini software project for the course **"נושאים ביישומים של מדעי המחשב" (232.1.4741)**, lecturer Prof. Moshe Sipper. **Due Friday 15 January 2027.** It is graded on the **final report**, which is this repo's `README.md` (Hebrew), submitted as a GitHub repo with code plus README.

For a "system/software" project the README must contain: introduction, system characterization, implementation description, demonstration (screenshots/video), conclusions. Group members' names at the top, no ID numbers. The lecturer already **approved the idea**.

**The game:** *Traffic Shift*. A human switches traffic lights in real time to maximize cars per minute, and the result is compared with traffic-control algorithms on **identical traffic**.

Team: Natalie Bramly and Ziv (Ziv's surname is still missing from the README team line and from `LICENSE`).

## Status (what exists and works)

- **Simulator** (`src/sim/core.js`): deterministic discrete-time microsimulation (dt 0.1 s, step counter, no float time), 1-D lane tracks, car following `v = sqrt(2·b·(gap−s0))`, yellow 3 s, all-red 1.5 s, minimum green 8 s, box-blocking avoidance, Poisson arrivals from per-lane seeds, virtual entry queue counted in waits. Levels 1x1, 1x2, 2x2, 2x3. Scenarios: normal, rush, event.
- **Controllers** (`src/sim/controllers.js`, `ORDER = fixed, webster, actuated, maxpressure, ea`): four classical ones plus the evolved `ea`.
- **EA** (`src/sim/ea.js` search, `src/sim/ea-genome.js` installed weights): a rule with 5 weights, `score = w0 + w1·Δpressure + w2·cars(other) + w3·cars(current) + w4·green/10`, switch if score > 0. Found by a genetic algorithm (pop 24, 40 generations, tournament 3, BLX-0.3 crossover, Gaussian mutation p=0.3 with shrinking sigma, 2 elites; 6 fresh training seeds per generation from 101–200 on all 12 cells; fitness = mean cars/min). Final genome picked on validation seeds 201–230. Re-added by Ziv on 2026-12-28, without ambulance features.
- **Ambulance / emergency scenario:** removed on 2026-12-18 and still out (last version in commit `ac2519c`).
- **Game UI** (`index.html`, `styles.css`, `src/ui/*`): Hebrew RTL, tabs play / benchmark / about, light and dark, mobile. Human rounds are logged (every click with queue state) in `localStorage` key `traffic-shift-rounds-v1` and exportable as JSON. URL params: `?demo=round` (scripted player, **not a human**), `?tab=`, `?level=`, `?scen=`, `?seed=`, `?ctrl=`, `?warm=`.
- **Experiments** (`experiments/`): `validate.js` (saturation flow), `ea-sweep-run.js` + `ea-sweep.sh` (EA parameter sweep: 8 configs × 3 starts incl. random search, scored on validation seeds 201–230 → `results/sweep/`), `report-figures.js` (SVG figures in `docs/figures/`, `results/ea-sweep.md`, feature ablation → `results/ea-ablation.json`), `tune.js` (grid-tunes fixed/actuated/maxpressure on seeds 101–110), `benchmark.js` (30 seeds × 4 levels × 3 scenarios × 5 controllers = 1,800 runs → `results/`), `evolve.js` (trains and tests the EA), `analyze-human.js` (Wilcoxon of exported human rounds vs algorithms).
- **Tests:** 21 pass, also on GitHub Actions (`.github/workflows/test.yml`: `npm test`, and checks that `dist/` is rebuilt) (`npm test`, which runs `node --test tests/*.test.js`; do **not** use `node --test tests/` — it fails on Node 26).
- **Single-file build:** `npm run build` → `dist/traffic-shift.html` (about 118 KB, works from `file://`, no server).
- **Docs:** README sections 1–5 are complete and match the numbers below. On 2026-12-29 Natalie's report additions (from her repo, commit `feb472e`: research questions, project history, metrics and statistics, results 5.1–5.9 with figures, sweep, ablation, discussion) were ported and every number re-run on this version; screenshots in `docs/screenshots/`, `docs/demo.gif`, `docs/demo.mp4`.

## Results (seeds 1–30, never seen by tuning or training)

Mean over the 12 level × scenario cells, cars/min: **EA 45.4**, Max-pressure 44.3, Actuated 42.3, Fixed-time 41.3, Webster 36.5. EA wins 12/12 cells (average rank 1.00; Max-pressure 2.08), significant vs Max-pressure (Wilcoxon p<0.05) in 11 of 12; the exception is 1x1 normal (29.5 vs 29.5, p = 0.83). EA's lead grows with network size (1.3–3.4 cars/min in 2x3). Two more random starts (seeds 11, 23): 45.4 and 45.4, again 12/12. Training only on normal+rush: 45.6 and 12/12, so it transfers to the unseen `event` scenario. Evolved weights: bias −3.0, Δpressure 0.30, cars(other) 0.55, cars(current) −0.95, green/10 0.48. Ablation (zero one weight, seeds 1–30): full 45.42; cars(other) 42.61, bias 43.36, cars(current) 43.52, Δpressure 43.62, green 45.13. EA does not switch less than Max-pressure (20.4 vs 19.8 per round); the difference is timing. Red runs 0.30% vs 0.28%. Sweep (validation seeds 201–230, 3 starts each): default 44.80, pop48 44.85, gens80 44.86, pop8 44.56, gens10 44.63, mut0.1 44.73, mut0.6 44.71, random search (same budget) 44.59, Max-pressure 43.62 — every config beats Max-pressure, and most of the gain comes from the richer rule, not from evolution (+0.2 over random search). The installed genome equals sweep run default-7. Among the classical controllers Max-pressure wins 11/12 (the other is a tie with Fixed-time in 1x2 normal). Full tables: `results/summary.md`, `results/ea.md` (+ `ea-seed11`, `ea-seed23`, `ea-train-normal-rush`). Max-pressure is tuned to hyst 6, maxGreen 60 (hyst 6 is the top of the tuning grid).

## Decisions the team made (and why)

1. **Idea:** the traffic-light game (over an earlier "Cupid's Chaos" matching idea, shelved). The lecturer approved it.
2. **Comparison design:** same seed ⇒ identical traffic for the player and every controller, so comparisons are paired and Wilcoxon applies.
3. **Fair baselines:** fixed/actuated/maxpressure are tuned on seeds 101–110, disjoint from the benchmark seeds 1–30, so they are not strawmen. Webster is a formula and has nothing to tune.
4. **EA yes, ambulance no.** The EA was removed on 2026-12-18 and re-added (retrained, 5 features) on 2026-12-28 at Ziv's request. The ambulance stays out unless asked.
5. **UI wording:** the Hebrew word "זרע" for *seed* confused users. The seed input is labelled **"SEED תנועה"** (with the range 1–999; changed by Ziv on 2026-12-18); other UI text still says "מספר תנועה". The README defines "זרע (seed)" once. Scenario `event` is shown as **"גל מהמזרח"**.
7. **Benchmark tab is simple (Ziv, 2026-12-18):** it shows cars/min per algorithm (bars without error bars, a table without a CI column) and the 12-cell summary. Confidence intervals and Wilcoxon tests are not shown in the game, but stay in `results/summary.md` and the README. The About page explains each algorithm and how it works in practice (texts approved by Ziv).
6. **Repo:** the project moved to `ziv-codes/traffic-shift-v2` on 2026-12-18 (see "Working with git"). The repo should be public so the lecturer can open it.

## Honest limits — keep these in the report, do not overclaim

- **No user study yet.** Every result is algorithm-vs-algorithm. Never present the scripted `?demo=round` player as a human, and do not claim anything about "human vs algorithm" until real rounds are collected and analyzed.
- **The EA does not learn from the player.** It is trained before the game, in simulation only.
- **Fairness vs the baselines:** the EA has 5 parameters, the classical ones 2–3, and it had a larger search (~70k simulation runs). The conclusion must stay careful: automatic search beats hand-tuning *inside this simulator*.
- **Wins are inside the model**, not on real roads. No turns, pedestrians, lane changes or green waves. Rounds are 2 minutes starting from an empty road.
- The EA is a strong opponent, so most human players will probably not beat it. That is a result, not a bug.
- The citations Webster (1958, Road Research Technical Paper 39) and Varaiya (2013, Transportation Research Part C 36, pp. 177–195, doi:10.1016/j.trc.2013.08.014) are both confirmed (2026-12-29).

## Open decisions (options discussed, with rough effort)

| # | Option | Effort | Status |
|---|---|---|---|
| C | EA that learns from the player's clicks, or neuroevolution (small neural net trained by the same GA) | 2–3 days | Optional |
| B | Shared control: human and an algorithm split intersections during play; conditions human / algorithm / both | 1 day | Optional |
| D | **User study**: 15–20 people play 5–10 traffic numbers, export JSON, run `analyze-human.js` | 1–2 days (mostly recruiting) | Needed in practice — the main open question is unanswered without it |
| E | Simulator validation: saturation flow | 0.5 day | **Done** (2026-12-29): 1,859 veh/h/lane, headway 1.94 s, vs HCM ideal 1,900 (`npm run validate`, `results/validation.md`, test in `sim.test.js`) |
| G | Model extensions (turns, multi-lane, green wave) | 2–4 days | Not recommended, high risk |
| H | Polish (CI and citations done 2026-12-29): PDF report, Ziv's surname (screenshots re-shot with the EA on 2026-12-28; the GIF/MP4 show only Max-pressure on the map and were kept) | 0.5–1 day | Recommended |

Still to agree with Ziv: who recruits players and by when, and who writes which report section.

## Commands

```bash
npm test                         # 21 tests
npm run validate                 # saturation-flow check, writes results/validation.md
npm run sweep                    # EA parameter sweep (~1 h on 2 cores, JOBS=n to change) then figures
npm run figures                  # figures, sweep table and ablation only
npm run bench                    # benchmark, writes results/
npm run tune                     # tune classical controllers (results/tuning.md)
npm run evolve                   # train + test the EA (~4 min), writes results/ea.md/.json
npm run evolve -- --install      # same, and install the winning genome into src/sim/ea-genome.js
npm run analyze -- rounds.json   # human rounds vs algorithms
npm run build                    # dist/traffic-shift.html
npm run serve                    # python3 -m http.server 8080
```

If you change a controller, the simulator or the genome, re-run `npm run bench`, `npm run build`, and update the README tables (`results/summary.md` is generated; the README copies its numbers).

## Code conventions

- No dependencies. Core files are UMD modules: the same file runs in the browser (`TS.*` namespace) and in Node (`require`). Load order in `index.html` matters (`ea-genome.js` before `controllers.js`).
- The simulator must stay **deterministic** (step counter, seeded `mulberry32`). A change that breaks determinism breaks every comparison and the tests.
- A controller is `{ decide(sim, intersection) -> boolean, init?(sim) }`. The simulator enforces yellow, all-red and minimum green for everyone, so controllers cannot cheat safety.
- Benchmark seeds are 1–30; tuning uses 101–110; EA training uses 101–200 and validation 201–230. Keep the benchmark seeds disjoint from all of them.
- UI text is Hebrew, RTL. Number ranges in RTL text need `dir="ltr"` (`<bdi>`), otherwise "2–3" renders reversed.
- Stars rank the player among the algorithms on identical traffic, so adding a controller to `ORDER` changes them.

## Working with git

The game is live on GitHub Pages at https://ziv-codes.github.io/traffic-shift-v2/ (built from `main`, root; every push to `main` updates it).

Remote `origin` is `https://github.com/ziv-codes/traffic-shift-v2` (Ziv's copy, created 2026-12-18). The earlier repo `https://github.com/NatalieBramly98/traffic-shift` holds the older version with the 7-weight EA and the ambulance; its report work was ported here, so do not port anything else from it without checking the numbers again. Keep commits under GitHub no-reply identities, and never put e-mail addresses, ID numbers or credentials in the repo.
