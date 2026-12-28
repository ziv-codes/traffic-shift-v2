#!/bin/sh
# Runs the whole EA parameter sweep (8 configurations x 3 random starts) in parallel, then draws the figures.
# About 50 minutes on 2 cores, 10-15 on 10:   npm run sweep
cd "$(dirname "$0")/.." || exit 1
for c in pop48 gens80 default pop8 gens10 mut01 mut06 random; do for s in 7 8 9; do echo "$c $s"; done; done \
  | xargs -P "${JOBS:-2}" -L 1 node experiments/ea-sweep-run.js
node experiments/report-figures.js
