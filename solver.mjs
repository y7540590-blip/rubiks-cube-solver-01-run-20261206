// Two-phase Rubik's Cube solver, written from scratch for the make.fun
// rubiks-cube-solver-01-run-20261206 bounty.
//
// The idea (Herbert Kociemba's two-phase algorithm, reimplemented here in my
// own words): a scramble is solved in two stages. Phase 1 drives the cube
// into the subgroup G1 = <U, D, R2, L2, F2, B2>, i.e. all corners untwisted,
// all edges unflipped and the four middle-slice edges back in the slice.
// Phase 2 then finishes the cube using only G1 moves. Both phases are
// depth-first searches guided by pruning tables that are built once at
// startup by breadth-first search, and every search is budgeted by a fixed
// node count, never by the clock, so two runs always write the same bytes.
//
// Cube model: cubie form, faces ordered U R F D L B. A move is numbered
// face * 3 + power, power 0 a quarter turn clockwise, 1 a half turn,
// 2 a counter-clockwise quarter turn. A facelet string is Kociemba's
// 54-letter order, faces U, R, F, D, L, B, nine facelets each.

export const FACES = 'URFDLB';
export const MOVE_NAMES = [];
for (let f = 0; f < 6; f++) for (let p = 0; p < 3; p++) MOVE_NAMES.push(FACES[f] + ['', '2', "'"][p]);

// The six quarter turns as cubie permutations. For a face f, a cubie now at
// position i came from position CP[f][i], and picked up the orientation
// delta CO[f][i] (corners, mod 3) or EO[f][i] (edges, mod 2) on the way.
// Corner positions: URF UFL ULB UBR DFR DLF DBL DRB.
// Edge positions: UR UF UL UB DR DF DL DB FR FL BL BR.
const CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// Where each cubie's stickers sit in the 54-letter facelet string.
// A corner's three facelets are listed in the order U/D first, then the
// other two in clockwise order; an edge's two facelets are listed with the
// U/D (or F/B for middle edges) facelet first.
const CF = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EF = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CC = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EC = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The cubie state a 54-letter facelet string names, or null if it names none. */
export function fromFacelets(s) {
  if (typeof s !== 'string' || s.length !== 54) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CF[i][ori]] !== 'U' && s[CF[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const a = s[CF[i][ori]], b = s[CF[i][(ori + 1) % 3]], c = s[CF[i][(ori + 2) % 3]];
    let j = -1;
    for (let k = 0; k < 8; k++) if (CC[k][0] === a && CC[k][1] === b && CC[k][2] === c) { j = k; break; }
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]], b = s[EF[i][1]];
    let j = -1, o = 0;
    for (let k = 0; k < 12; k++) if (EC[k][0] === a && EC[k][1] === b) { j = k; break; }
    if (j < 0) { for (let k = 0; k < 12; k++) if (EC[k][0] === b && EC[k][1] === a) { j = k; o = 1; break; } }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  const st = { cp, co, ep, eo };
  if (toFacelets(st) !== s) return null;
  return st;
}

/** The facelet string a cubie state names. */
export function toFacelets(st) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CF[i][(n + st.co[i]) % 3]] = CC[st.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EF[i][(n + st.eo[i]) % 2]] = EC[st.ep[i]][n];
  return out.join('');
}

/** A fresh solved cube. */
export function solvedCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

/** Apply move m to a cubie state in place. */
export function applyMove(st, m) {
  const f = (m / 3) | 0, times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
    for (let i = 0; i < 8; i++) { cp[i] = st.cp[CP[f][i]]; co[i] = (st.co[CP[f][i]] + CO[f][i]) % 3; }
    for (let i = 0; i < 12; i++) { ep[i] = st.ep[EP[f][i]]; eo[i] = (st.eo[EP[f][i]] + EO[f][i]) % 2; }
    st.cp = cp; st.co = co; st.ep = ep; st.eo = eo;
  }
  return st;
}

/** The inverse of move m. */
export function inverseMove(m) {
  const f = (m / 3) | 0, p = m % 3;
  return f * 3 + ((3 - p) % 3);
}

// ---------- coordinates ----------
// twist: corner orientation as a base-3 number over the first seven corners.
// flip: edge orientation as a base-2 number over the first eleven edges.
// slice: the combination index of the four middle-slice edges' positions.
// cornerPerm / edgePerm / slicePerm: factorial indices of the permutations.
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM[n] = [];
  for (let k = 0; k <= 4; k++) {
    if (k === 0) BINOM[n][k] = 1;
    else if (k > n) BINOM[n][k] = 0;
    else BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

export function twistOf(co) {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
export function flipOf(eo) {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}
export function sliceOf(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  // 0 exactly when the four slice edges sit in the slice (positions 8..11).
  return 494 - (BINOM[pos[0]][1] + BINOM[pos[1]][2] + BINOM[pos[2]][3] + BINOM[pos[3]][4]);
}
export function cornerPermOf(cp) {
  let idx = 0;
  for (let i = 0; i < 8; i++) {
    let smaller = 0;
    for (let j = i + 1; j < 8; j++) if (cp[j] < cp[i]) smaller++;
    idx += smaller * FACT[7 - i];
  }
  return idx;
}
export function edgePermOf(ep) {
  const seq = [];
  for (let i = 0; i < 12; i++) if (ep[i] < 8) seq.push(ep[i]);
  let idx = 0;
  for (let i = 0; i < 8; i++) {
    let smaller = 0;
    for (let j = i + 1; j < 8; j++) if (seq[j] < seq[i]) smaller++;
    idx += smaller * FACT[7 - i];
  }
  return idx;
}
export function slicePermOf(ep) {
  const seq = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) seq.push(ep[i] - 8);
  let idx = 0;
  for (let i = 0; i < 4; i++) {
    let smaller = 0;
    for (let j = i + 1; j < 4; j++) if (seq[j] < seq[i]) smaller++;
    idx += smaller * FACT[3 - i];
  }
  return idx;
}

// Inverse coordinate decoders, used only while building the move tables.
function coFromTwist(t) {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; t = (t / 3) | 0; sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function eoFromFlip(f) {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = f % 2; f = (f / 2) | 0; sum += eo[i]; }
  eo[11] = sum % 2;
  return eo;
}
function epFromSlice(s) {
  const ep = new Array(12);
  let rest = 494 - s, pos = [];
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (BINOM[n + 1][k] <= rest) n++;
    pos.push(n); rest -= BINOM[n][k];
  }
  pos.sort((a, b) => a - b);
  let sliceEdge = 8, udEdge = 0;
  for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? sliceEdge++ : udEdge++;
  return ep;
}
function cpFromPerm(idx) {
  const cp = new Array(8);
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 8; i++) {
    const f = FACT[7 - i], q = (idx / f) | 0;
    cp[i] = avail.splice(q, 1)[0]; idx -= q * f;
  }
  return cp;
}
function epFromEdgePerm(idx) {
  const ep = new Array(12);
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  const seq = new Array(8);
  for (let i = 0; i < 8; i++) {
    const f = FACT[7 - i], q = (idx / f) | 0;
    seq[i] = avail.splice(q, 1)[0]; idx -= q * f;
  }
  // Non-slice slots hold the UD edges in the permuted order; the slice
  // slots (positions 8..11 here) hold the slice edges in order.
  let si = 0, p = 0;
  for (let i = 0; i < 12; i++) {
    if (i >= 8) { ep[i] = 8 + si; si++; }
    else { ep[i] = seq[p]; p++; }
  }
  return ep;
}

// ---------- move tables ----------
// The ten moves of G1, in the order the phase-2 search tries them.
const G1 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const G1_FACE = [0, 0, 0, 3, 3, 3, 1, 4, 2, 5];

// Apply one move to a plain cubie state object, returning a new state.
function moved(st, m) {
  const f = (m / 3) | 0, times = (m % 3) + 1;
  let { cp, co, ep, eo } = st;
  for (let k = 0; k < times; k++) {
    const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
    for (let i = 0; i < 8; i++) { ncp[i] = cp[CP[f][i]]; nco[i] = (co[CP[f][i]] + CO[f][i]) % 3; }
    for (let i = 0; i < 12; i++) { nep[i] = ep[EP[f][i]]; neo[i] = (eo[EP[f][i]] + EO[f][i]) % 2; }
    cp = ncp; co = nco; ep = nep; eo = neo;
  }
  return { cp, co, ep, eo };
}

function epFromSlicePerm(idx) {
  const ep = new Array(12);
  const avail = [8, 9, 10, 11];
  const seq = new Array(4);
  for (let i = 0; i < 4; i++) {
    const f = FACT[3 - i], q = (idx / f) | 0;
    seq[i] = avail.splice(q, 1)[0]; idx -= q * f;
  }
  for (let i = 0; i < 8; i++) ep[i] = i;
  for (let i = 0; i < 4; i++) ep[8 + i] = seq[i];
  return ep;
}

function buildMoveTables() {
  const twistMove = new Uint16Array(2187 * 18);
  const flipMove = new Uint16Array(2048 * 18);
  const sliceMove = new Uint16Array(495 * 18);
  const id = solvedCube();
  for (let t = 0; t < 2187; t++) {
    const st = { cp: id.cp.slice(), co: coFromTwist(t), ep: id.ep.slice(), eo: id.eo.slice() };
    for (let m = 0; m < 18; m++) twistMove[t * 18 + m] = twistOf(moved(st, m).co);
  }
  for (let f = 0; f < 2048; f++) {
    const st = { cp: id.cp.slice(), co: id.co.slice(), ep: id.ep.slice(), eo: eoFromFlip(f) };
    for (let m = 0; m < 18; m++) flipMove[f * 18 + m] = flipOf(moved(st, m).eo);
  }
  for (let s = 0; s < 495; s++) {
    const st = { cp: id.cp.slice(), co: id.co.slice(), ep: epFromSlice(s), eo: id.eo.slice() };
    for (let m = 0; m < 18; m++) sliceMove[s * 18 + m] = sliceOf(moved(st, m).ep);
  }
  const cpermMove = new Uint16Array(40320 * 10);
  const epermMove = new Uint16Array(40320 * 10);
  const spermMove = new Uint8Array(24 * 10);
  for (let p = 0; p < 40320; p++) {
    const st = { cp: cpFromPerm(p), co: id.co.slice(), ep: id.ep.slice(), eo: id.eo.slice() };
    for (let g = 0; g < 10; g++) cpermMove[p * 10 + g] = cornerPermOf(moved(st, G1[g]).cp);
  }
  for (let p = 0; p < 40320; p++) {
    const st = { cp: id.cp.slice(), co: id.co.slice(), ep: epFromEdgePerm(p), eo: id.eo.slice() };
    for (let g = 0; g < 10; g++) epermMove[p * 10 + g] = edgePermOf(moved(st, G1[g]).ep);
  }
  for (let p = 0; p < 24; p++) {
    const st = { cp: id.cp.slice(), co: id.co.slice(), ep: epFromSlicePerm(p), eo: id.eo.slice() };
    for (let g = 0; g < 10; g++) spermMove[p * 10 + g] = slicePermOf(moved(st, G1[g]).ep);
  }
  return { twistMove, flipMove, sliceMove, cpermMove, epermMove, spermMove };
}

// ---------- pruning tables ----------
// A pruning table holds, for every pair of coordinates, the smallest number
// of moves that drives both to zero. Breadth-first search from (0, 0).
function buildPrun(nA, nB, moveA, moveB, nMoves) {
  const size = nA * nB;
  const prun = new Uint8Array(size).fill(255);
  prun[0] = 0;
  const qa = new Int32Array(size), qb = new Int32Array(size);
  let head = 0, tail = 1;
  while (head < tail) {
    const a = qa[head], b = qb[head]; head++;
    const d = prun[a * nB + b];
    const baseA = a * nMoves, baseB = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const a2 = moveA[baseA + m], b2 = moveB[baseB + m];
      const idx = a2 * nB + b2;
      if (prun[idx] === 255) { prun[idx] = d + 1; qa[tail] = a2; qb[tail] = b2; tail++; }
    }
  }
  return prun;
}

let TABLES = null;
/** Build every table once; later calls reuse them. */
export function getTables() {
  if (TABLES) return TABLES;
  const mv = buildMoveTables();
  const sliceTwist = buildPrun(495, 2187, mv.sliceMove, mv.twistMove, 18);
  const sliceFlip = buildPrun(495, 2048, mv.sliceMove, mv.flipMove, 18);
  const sliceCorner = buildPrun(24, 40320, mv.spermMove, mv.cpermMove, 10);
  const sliceEdge = buildPrun(24, 40320, mv.spermMove, mv.epermMove, 10);
  TABLES = { ...mv, sliceTwist, sliceFlip, sliceCorner, sliceEdge };
  return TABLES;
}

// ---------- search ----------
// The search follows the standard two-phase shape: phase 1 is deepened by
// its own length d1, and for every phase-1 prefix that lands in G1, phase 2
// is deepened by its own length d2. The best total found so far caps both
// loops, so the search keeps looking for shorter solutions until the node
// budget is spent, instead of stopping at the first solution of at most 22
// moves. That is the edge over a first-solution solver: the same cubes come
// out two or three moves shorter.
//
// A search never plays a face twice in a row, and of an opposite pair it
// only plays them in one order, so no sequence is tried twice with its two
// faces swapped. Opposite faces: U<->D, R<->L, F<->B.
const OPP = [3, 4, 5, 0, 1, 2];
// Whether a move is in G1 (a U/D turn of any power, or a half turn of
// R/L/F/B). A phase-1 prefix ending in a G1 move need not try phase 2: the
// same G1 state was already reached one move earlier.
const IN_G1 = new Set([0, 1, 2, 9, 10, 11, 4, 13, 7, 16]);

// Allowed moves after a move on face `last` (6 means no previous move):
// all 18 moves except the same face again, and of an opposite pair only
// the later face, so U D and D U are not both tried.
const NEXT1 = [];
for (let last = 0; last <= 6; last++) {
  const list = [];
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === last) continue;
    if (last < 6 && OPP[f] === last && f < last) continue;
    list.push(m);
  }
  NEXT1.push(list);
}
// Same, for the ten G1 moves.
const NEXT2 = [];
for (let last = 0; last <= 6; last++) {
  const list = [];
  for (let g = 0; g < 10; g++) {
    const f = G1_FACE[g];
    if (f === last) continue;
    if (last < 6 && OPP[f] === last && f < last) continue;
    list.push(g);
  }
  NEXT2.push(list);
}

function replay(start, path) {
  const st = { cp: start.cp.slice(), co: start.co.slice(), ep: start.ep.slice(), eo: start.eo.slice() };
  for (const m of path) applyMove(st, m);
  return st;
}

// Phase 2: finish a cube already in G1, in exactly `togo` G1 moves.
// Returns true when the moves written into path2 solve it.
function phase2(ctx, depth, togo, cp, ep, sp, last, path2) {
  if (ctx.abort) return false;
  ctx.nodes++;
  if (ctx.nodes > ctx.limit) { ctx.abort = true; return false; }
  const { sliceCorner, sliceEdge, cpermMove, epermMove, spermMove } = ctx.t;
  if (togo === 0) return cp === 0 && ep === 0 && sp === 0;
  if (Math.max(sliceCorner[sp * 40320 + cp], sliceEdge[sp * 40320 + ep]) > togo) return false;
  for (const g of NEXT2[last]) {
    path2[depth] = G1[g];
    if (phase2(ctx, depth + 1, togo - 1, cpermMove[cp * 10 + g], epermMove[ep * 10 + g], spermMove[sp * 10 + g], G1_FACE[g], path2)) return true;
    if (ctx.abort) return false;
  }
  return false;
}

// Try phase 2 from a phase-1 prefix of length d1. Phase 2 is deepened from
// its own lower bound while the total stays under the best found so far.
function startPhase2(ctx, d1) {
  const st = replay(ctx.start, ctx.path1.subarray(0, d1));
  const cp = cornerPermOf(st.cp), ep = edgePermOf(st.ep), sp = slicePermOf(st.ep);
  const last = d1 === 0 ? 6 : (ctx.path1[d1 - 1] / 3) | 0;
  const d2min = Math.max(ctx.t.sliceCorner[sp * 40320 + cp], ctx.t.sliceEdge[sp * 40320 + ep]);
  const path2 = new Array(24);
  for (let d2 = d2min; d1 + d2 < ctx.bestLen; d2++) {
    if (phase2(ctx, 0, d2, cp, ep, sp, last, path2)) {
      ctx.best = Array.from(ctx.path1.subarray(0, d1)).concat(Array.from(path2.slice(0, d2)));
      ctx.bestLen = d1 + d2;
      return;
    }
    if (ctx.abort) return;
  }
}

// Phase 1: prefixes of exactly `togo` moves. At togo 0, a prefix in G1
// (and not ending in a G1 move) tries phase 2.
function phase1(ctx, depth, togo, twist, flip, slice, last) {
  if (ctx.abort) return;
  ctx.nodes++;
  if (ctx.nodes > ctx.limit) { ctx.abort = true; return; }
  const { sliceTwist, sliceFlip, twistMove, flipMove, sliceMove } = ctx.t;
  if (togo === 0) {
    if (twist === 0 && flip === 0 && slice === 0 && (depth === 0 || !IN_G1.has(ctx.path1[depth - 1]))) startPhase2(ctx, depth);
    return;
  }
  if (Math.max(sliceTwist[slice * 2187 + twist], sliceFlip[slice * 2048 + flip]) > togo) return;
  for (const m of NEXT1[last]) {
    ctx.path1[depth] = m;
    phase1(ctx, depth + 1, togo - 1, twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m], (m / 3) | 0);
    if (ctx.abort) return;
  }
}

export let lastNodes = 0;
/** Nodes spent by the most recent solveCube call. */
export function getLastNodes() { return lastNodes; }

/**
 * Solve one cube, returning the shortest two-phase solution found within
 * the node budget, or null. The search never reads the clock, so two runs
 * agree byte for byte; the budget is counted in search nodes.
 */
export function solveCube(st, nodeLimit) {
  const t = getTables();
  const twist = twistOf(st.co), flip = flipOf(st.eo), slice = sliceOf(st.ep);
  if (twist === 0 && flip === 0 && slice === 0 &&
      cornerPermOf(st.cp) === 0 && edgePermOf(st.ep) === 0 && slicePermOf(st.ep) === 0) return [];
  const ctx = { t, nodes: 0, limit: nodeLimit, abort: false, start: st, path1: new Int8Array(24), best: null, bestLen: 23 };
  for (let d1 = 0; d1 < ctx.bestLen && !ctx.abort; d1++) phase1(ctx, 0, d1, twist, flip, slice, 6);
  lastNodes = ctx.nodes;
  return ctx.best;
}

/** Solve a 54-letter facelet string; returns the move string or null. */
export function solveFacelets(facelets, nodeLimit) {
  const st = fromFacelets(facelets);
  if (st === null) return null;
  const sol = solveCube(st, nodeLimit);
  if (sol === null) return null;
  return sol.map((m) => MOVE_NAMES[m]).join(' ');
}
