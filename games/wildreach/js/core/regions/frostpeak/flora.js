// =============================================================
//  FROSTPEAK — what grows where (plant rules for plants.js)
// =============================================================
//  tree(x, z, r1, gi, gj)  which tree (0 pine, 2 birch) or -1 for none
//  grassBand(x, z, h)      can grass grow here? (only on bare tundra)
//  cell(...)               what lies in one 2.6 m scatter cell
//  Snowy pines in the valleys up to the tree line, birches low down,
//  boulders under the cliffs, heather and little bushes poking out of
//  thin snow. Nothing grows on ice or steep rock.
// =============================================================

import { heightAt, smoothNormal, forestDensity, SEA } from '../../terrain.js';
import { hash2, smoothstep, simplex2 } from '../../noise.js';
import { iceAt, snowAt, TREE_LINE } from './land.js';

const nrm = { x: 0, y: 1, z: 0 };

export function tree(x, z, r1, gi, gj) {
  const f = forestDensity(x, z);
  if (r1 > f * 0.5 + 0.006) return -1;
  const h = heightAt(x, z);
  if (h < SEA + 2.5) return -1;
  // the tree line wobbles; the last pines below it grow further apart
  const line = TREE_LINE + 45 * simplex2(x / 400, z / 400, 7101);
  if (h > line) return -1;
  if (h > line - 90 && hash2(gi, gj, 711) > smoothstep(line, line - 90, h)) return -1;
  smoothNormal(x, z, 1.5, nrm);
  if (nrm.y < 0.84) return -1;
  if (iceAt(x, z, h) > 0.05) return -1;
  // pines, with a few birches down in the low, less snowy spots
  return h < 140 && f < 0.6 && hash2(gi, gj, 104) < 0.18 ? 2 : 0;
}

export function grassBand(x, z, h) {
  return h > SEA + 2.2 && h < 260 && snowAt(x, z, h) < 0.3 && iceAt(x, z, h) < 0.05;
}

export function cell(ti, tj, ii, jj, gi, gj, r1, rr, C) {
  const { K, SCELL, TILE } = C;
  if (r1 > 0.42 && rr > 0.26) return null;
  const x = ti * TILE + (ii + 0.1 + 0.8 * hash2(gi, gj, 301)) * SCELL;
  const z = tj * TILE + (jj + 0.1 + 0.8 * hash2(gi, gj, 302)) * SCELL;
  const h = heightAt(x, z);
  if (h < SEA + 1.2) return null;
  if (iceAt(x, z, h) > 0.05) return null;
  smoothNormal(x, z, 1.5, nrm);
  if (nrm.y < 0.62) return null; // cliffs: nothing stays
  const r2 = hash2(gi, gj, 304);
  const f = forestDensity(x, z) * smoothstep(TREE_LINE + 30, TREE_LINE - 40, h);
  const bare = 1 - snowAt(x, z, h);
  // slopes under cliffs collect fallen boulders; some fields are just rocky, and so is the high ground
  const talus = smoothstep(0.92, 0.75, nrm.y);
  const rocky = smoothstep(0.3, 0.75, simplex2(x / 45, z / 45, 7155));
  const high = smoothstep(350, 700, h);
  let kind = -1;
  let scale = 1;
  const v = hash2(gi, gj, 305);
  if (rr < 0.008 + rocky * 0.18 + talus * 0.24 + high * 0.03) {
    kind = K.rock;
    scale = 0.35 + Math.pow(v, 2.2) * (1.5 + talus * 0.9 + rocky * 0.6);
  } else if (r1 > 0.42) {
    return null;
  } else if (f > 0.4) {
    // under the pines: fallen logs, stumps, a few low bushes
    let t = 0.03 + 0.03 * bare;
    if (r1 < t) kind = K.bush;
    else if (r1 < (t += 0.02)) kind = K.log;
    else if (r1 < (t += 0.022)) kind = K.stump;
    else if (r1 < (t += 0.12 * bare)) kind = K.heather;
  } else {
    // open snow and tundra: heather and little bushes where the snow is thin, pebbles anywhere
    let t = 0.003 + 0.05 * bare * (1 - high);
    if (r1 < t) kind = K.bush;
    else if (r1 < (t += 0.3 * bare * (1 - high))) kind = K.heather;
    else if (r1 < (t += 0.01 + 0.03 * high)) kind = K.pebbles;
  }
  if (kind < 0) return null;
  if (kind === K.bush) scale = 0.5 + 0.55 * v;
  else if (kind === K.heather) scale = 0.7 + 0.5 * v;
  else if (kind === K.log) scale = 0.8 + 0.4 * v;
  else if (kind === K.stump) scale = 0.8 + 0.5 * v;
  else if (kind === K.pebbles) scale = 0.7 + 0.6 * v;
  return C.finish(x, z, kind, scale, gi, gj, r2, ti, tj);
}
