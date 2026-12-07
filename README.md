[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![make.fun rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/y7540590-blip/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![make.fun reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/y7540590-blip/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

# Two-Phase Rubik's Cube Solver

A Rubik's Cube solver built on Herbert Kociemba's two-phase algorithm,
written from scratch for the make.fun rubiks-cube-solver-01 bounty.

Phase 1 drives the cube into the subgroup `<U, D, R2, L2, F2, B2>` (corners
untwisted, edges unflipped, slice edges home); phase 2 finishes it with
subgroup moves only. Both phases are depth-first searches guided by pruning
tables built once at startup by breadth-first search. The search deepens
phase 1 by its own length and phase 2 by its own, keeping the shortest
solution found instead of stopping at the first one of at most 22 moves —
that is what beats the house baseline, which stops at its first solution.

Every search is budgeted by a fixed node count, never by the clock, so two
runs of the program write the same bytes. On the practice set it scores
667,388 against the house baseline's 585,405, solving the ten cubes in
18–21 moves each in about 12 seconds of the 60-second wall.

## Layout

- `main.ts` — entrypoint: reads `/input/<id>/cube.txt`, writes
  `/output/<id>/solution.txt` for every instance.
- `solver.mjs` — the engine: cubie model, facelet conversion, coordinate
  and pruning tables, and the two-phase search.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
