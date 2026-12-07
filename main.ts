// A Rubik's Cube solver for the make.fun rubiks-cube-solver-01 bounty.
// Reads every cube in the input directory, solves each with the two-phase
// engine in solver.mjs, and writes the move strings out.
//
// The run is budgeted by search nodes, never by the clock: the whole set
// shares one node budget, split evenly over the cubes that are left, so
// two executions of the program write the same bytes. Local run:
//   mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromFacelets, solveCube, getLastNodes, MOVE_NAMES } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// One wall of 60 seconds covers the whole set; the tables take about two
// of them to build. Twenty million search nodes a cube finds the same
// lengths a hundred million would on the practice set (about eleven seconds
// for all ten here), so the whole run stays far inside the wall even on a
// slower grader CPU. The budget is split over the cubes that are left and
// only the nodes actually spent are deducted, so an easy cube leaves more
// for a hard one.
const TOTAL_NODES = 200000000;

const ids = readdirSync(I).sort();
let remaining = TOTAL_NODES;
for (let i = 0; i < ids.length; i++) {
  const id = ids[i];
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const budget = Math.max(1000000, Math.floor(remaining / (ids.length - i)));
  let moves = solveCube(cube, budget);
  remaining -= getLastNodes();
  if (moves === null && remaining > 0) {
    // One retry with everything that is left, rather than leaving the cube blank.
    moves = solveCube(cube, remaining);
    remaining -= getLastNodes();
  }
  mkdirSync(join(O, id), { recursive: true });
  // A blank answer still counts as answered in format (0 points) and keeps
  // the run complete; a crash would throw the other nine cubes away.
  writeFileSync(join(O, id, 'solution.txt'), moves === null ? '\n' : moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
}
