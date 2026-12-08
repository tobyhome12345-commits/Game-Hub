// =============================================================
//  PLANTS — where every tree and grass tuft grows (no DOM)
// =============================================================
//  The island is cut into 64 m tiles. Each tile's trees come from a
//  seeded random grid, so the same tree is always in the same spot —
//  the renderer draws them and the player bumps into the trunks.
//  Grass tufts use 16 m tiles and only grow on grassy ground.
//
//  REGIONS: the tiles, spacing rules and colliders are shared. WHAT grows
//  where is region-specific: Hearthmeadow's rules are the code below
//  (hearthTree / hearthCell / the grass band); another region gives its
//  own hooks in js/core/regions/<id>/flora.js (tree, cell, grassBand).
// =============================================================

import { heightAt, groundHeight, smoothNormal, forestDensity, pathMask, colorAt, SEA, START, regionId, regionEpoch } from './terrain.js';
import { hash2, smoothstep, simplex2 } from './noise.js';
import { rockCollider, logCollider, cylCollider, treeCollider } from './colliders.js';
import * as frostpeakFlora from './regions/frostpeak/flora.js';

// To add a region: make js/core/regions/<id>/flora.js and list it here
const FLORAS = { frostpeak: frostpeakFlora };
const rules = () => FLORAS[regionId()] || null; // null = Hearthmeadow
// caches below belong to one region: forget them when it changes
let cacheEpoch = -1;
function freshCaches() {
  if (cacheEpoch === regionEpoch()) return;
  cacheEpoch = regionEpoch();
  treeMemo.clear();
  scatterMemo.clear();
}

export const TREE_TILE = 64;
export const GRASS_TILE = 16;
export const TREE_TYPES = ['pine', 'oak', 'birch'];
const TRUNK = { pine: 0.22, oak: 0.3, birch: 0.16 };

// places trees must stay away from (filled in from the world)
let keepClear = [];
export function setKeepClear(list) {
  keepClear = list;
  treeMemo.clear();
}
export function keepClearFromWorld(world) {
  const list = world.boxes.map((b) => ({ x: b.x, z: b.z, r: b.r + 2.2 }));
  for (const s of world.shards) list.push({ x: s.x, z: s.z, r: 3.5 });
  // + the region's own clearings (round the Waystone, the Needle's foot…)
  for (const k of world.keepClear || []) list.push(k);
  return list;
}

const nrm = { x: 0, y: 1, z: 0 };

// Hearthmeadow: which tree grows at (x, z)? (-1 = none) r1 = the cell's density dice
function hearthTree(x, z, r1, gi, gj) {
  const f = forestDensity(x, z);
  if (r1 > f * 0.5 + 0.01) return -1;
  const h = heightAt(x, z);
  if (h < SEA + 1.4 || h > 235) return -1;
  smoothNormal(x, z, 1.5, nrm);
  if (nrm.y < 0.84) return -1;
  if (pathMask(x, z) > 0.2) return -1;
  // pines higher up and in deep woods, oaks in the lowlands, birches at the edges
  const r2 = hash2(gi, gj, 104);
  let type = h > 90 || (f > 0.75 && r2 < 0.55) ? 0 : f < 0.35 && r2 < 0.5 ? 2 : r2 < 0.3 ? 0 : 1;
  if (h > 150) type = 0;
  return type;
}

// trees in one tile: flat array of [x, y, z, scale, rotation, type, trunkRadius] per tree
export function treesInTile(tx, tz) {
  const R = rules();
  const out = [];
  const x0 = tx * TREE_TILE;
  const z0 = tz * TREE_TILE;
  const cell = 4.5;
  const n = Math.floor(TREE_TILE / cell);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const gi = tx * n + i;
      const gj = tz * n + j;
      const r1 = hash2(gi, gj, 101);
      const x = x0 + (i + 0.15 + 0.7 * hash2(gi, gj, 102)) * cell;
      const z = z0 + (j + 0.15 + 0.7 * hash2(gi, gj, 103)) * cell;
      const type = R ? R.tree(x, z, r1, gi, gj) : hearthTree(x, z, r1, gi, gj);
      if (type < 0) continue;
      let blocked = false;
      for (const k of keepClear) if ((x - k.x) ** 2 + (z - k.z) ** 2 < k.r * k.r) blocked = true;
      if (blocked) continue;
      const scale = 0.8 + 0.6 * hash2(gi, gj, 105);
      out.push(x, groundHeight(x, z), z, scale, hash2(gi, gj, 106) * Math.PI * 2, type, TRUNK[TREE_TYPES[type]] * scale);
    }
  }
  return out;
}

// grass tufts in one 16 m tile: [x, y, z, scale, r, g, b] per tuft (spacing = metres between tufts).
// r, g, b = the ground's own colour there, so the blades blend into the land.
const col = [0, 0, 0];
export function grassInTile(tx, tz, spacing) {
  const R = rules();
  const out = [];
  const x0 = tx * GRASS_TILE;
  const z0 = tz * GRASS_TILE;
  const n = Math.floor(GRASS_TILE / spacing);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const gi = tx * n + i;
      const gj = tz * n + j;
      const x = x0 + (i + hash2(gi, gj, 201)) * spacing;
      const z = z0 + (j + hash2(gi, gj, 202)) * spacing;
      const h = groundHeight(x, z);
      if (R ? !R.grassBand(x, z, h) : h < SEA + 1.6 || h > 200) continue;
      const ix = Math.floor(x);
      const iz = Math.floor(z);
      // slope from the 1 m grid (cheap, already cached)
      const dx = groundHeight(ix + 1, iz) - groundHeight(ix, iz);
      const dz = groundHeight(ix, iz + 1) - groundHeight(ix, iz);
      if (dx * dx + dz * dz > 0.36) continue; // steeper than ~31°: rock
      const pm = pathMask(x, z);
      if (pm > 0.35) continue;
      const f = forestDensity(x, z);
      // thinner under trees and on the paths' edges
      if (hash2(gi, gj, 203) < f * 0.55 + pm) continue;
      colorAt(x, z, h, 1 / Math.sqrt(1 + dx * dx + dz * dz), col);
      const v = 0.9 + 0.2 * hash2(gi, gj, 205);
      out.push(x, h, z, 0.7 + 0.6 * hash2(gi, gj, 204) - pm * 0.4, col[0] * v, col[1] * v, col[2] * v);
    }
  }
  return out;
}

// ------------------------------------------------------------------
//  SCATTER: everything else that grows or lies around
// ------------------------------------------------------------------
//  [x, y, z, scale, rotation, kind, variant] per item, 64 m tiles.
export const SCATTER = ['bush', 'fern', 'rock', 'pebbles', 'log', 'stump', 'mushrooms', 'reeds', 'heather', 'flowers'];
export const K = Object.fromEntries(SCATTER.map((n, i) => [n, i]));
// rock model: 1.2 m wide, 0.8 m tall at scale 1 · log: 4 m long, 0.32 m thick · stump: 0.4 m wide, 0.5 m tall
const SCELL = 2.6;
const SN = Math.floor(TREE_TILE / SCELL);
// bushes this big or bigger are solid (you bump into them); smaller ones you walk through (they bend)
export const BUSH_SOLID = 0.85;
const bushR = (s) => 0.68 * s; // solid radius (the leaves reach about 1.0 × scale)

// trees are needed again and again by scatter + colliders: remember the last few tiles
const treeMemo = new Map();
function treesCached(tx, tz) {
  freshCaches();
  const k = tx * 100000 + tz;
  let t = treeMemo.get(k);
  if (!t) {
    if (treeMemo.size > 48) treeMemo.clear();
    t = treesInTile(tx, tz);
    treeMemo.set(k, t);
  }
  return t;
}

// what grows in one 2.6 m cell: [x, y, z, scale, rotation, kind, variant, priority] or null.
// (i, j) may be -1 or SN: then it's the edge cell of the neighbouring tile
function cellItem(tx, tz, i, j) {
  const ti = tx + Math.floor(i / SN);
  const tj = tz + Math.floor(j / SN);
  const ii = i - (ti - tx) * SN;
  const jj = j - (tj - tz) * SN;
  const gi = tx * SN + i;
  const gj = tz * SN + j;
  // cheap checks first: most spots stay empty
  const r1 = hash2(gi, gj, 303); // plant dice
  const rr = hash2(gi, gj, 307); // rock dice
  const R = rules();
  if (R) return R.cell(ti, tj, ii, jj, gi, gj, r1, rr, CELL);
  return hearthCell(ti, tj, ii, jj, gi, gj, r1, rr);
}

// handy bits for a region's cell(): the grid, the kinds, and finish() (keeps clear + sets the height)
const CELL = {
  SCELL,
  TILE: TREE_TILE,
  K,
  finish: (...a) => finishItem(...a),
};

// Hearthmeadow: what grows in this cell
function hearthCell(ti, tj, ii, jj, gi, gj, r1, rr) {
  if (r1 > 0.55 && rr > 0.2) return null;
  const x = ti * TREE_TILE + (ii + 0.1 + 0.8 * hash2(gi, gj, 301)) * SCELL;
  const z = tj * TREE_TILE + (jj + 0.1 + 0.8 * hash2(gi, gj, 302)) * SCELL;
  const h = heightAt(x, z);
  if (h > 230) return null;
  const r2 = hash2(gi, gj, 304);
  // reeds along the water's edge
  if (h > SEA - 0.6 && h < SEA + 0.9) return r1 < 0.55 ? [x, groundHeight(x, z), z, 0.8 + 0.5 * r2, r2 * 6.283, K.reeds, 0] : null;
  if (h < SEA + 1.2) return null;
  const f = forestDensity(x, z);
  smoothNormal(x, z, 1.5, nrm);
  if (nrm.y < 0.62) return null; // cliffs: nothing grows
  const pm = pathMask(x, z);
  // slopes under cliffs collect fallen rocks; some fields are just rocky
  const talus = smoothstep(0.92, 0.75, nrm.y);
  const rocky = smoothstep(0.35, 0.8, simplex2(x / 45, z / 45, 555));
  let kind = -1;
  let scale = 1;
  if (pm > 0.25) {
    if (pm < 0.8 && r1 < 0.2) kind = K.pebbles;
  } else if (rr < 0.005 + (f > 0.45 ? 0.02 : 0) + rocky * 0.16 + talus * 0.2) {
    kind = K.rock;
    scale = 0.35 + Math.pow(hash2(gi, gj, 305), 2.2) * (1.4 + talus * 0.8 + rocky * 0.5);
  } else if (r1 > 0.55) {
    return null;
  } else if (f > 0.45) {
    // forest floor: lots of ferns, some bushes, mushrooms, fallen logs and stumps
    let t = 0.2 + 0.1 * f;
    if (r1 < t) kind = K.fern;
    else if (r1 < (t += 0.05)) kind = K.bush;
    else if (r1 < (t += 0.03)) kind = K.mushrooms;
    else if (r1 < (t += 0.012)) kind = K.log;
    else if (r1 < (t += 0.014)) kind = K.stump;
  } else {
    // meadow: thickets near the groves and in patches, heather fields, wildflower patches
    const edge = smoothstep(0.08, 0.3, f);
    const shrub = smoothstep(0.2, 0.65, simplex2(x / 24, z / 24, 556));
    const heath = smoothstep(0.25, 0.7, simplex2(x / 40, z / 40, 557));
    const patch = smoothstep(0.1, 0.5, simplex2(x / 30, z / 30, 777));
    let t = 0.012 + shrub * 0.2 + edge * 0.12;
    if (r1 < t) kind = K.bush;
    else if (r1 < (t += heath * 0.22)) kind = K.heather;
    else if (r1 < (t += edge * 0.06 + shrub * 0.05)) kind = K.fern;
    else if (r1 < (t += 0.004)) kind = K.mushrooms;
    else if (pm < 0.1 && r1 < t + patch * 0.42) kind = K.flowers;
  }
  if (kind < 0) return null;
  if (kind === K.bush) scale = 0.6 + 0.8 * hash2(gi, gj, 305);
  else if (kind === K.fern) scale = 0.7 + 0.6 * hash2(gi, gj, 305);
  else if (kind === K.heather) scale = 0.7 + 0.5 * hash2(gi, gj, 305);
  else if (kind === K.log) scale = 0.8 + 0.4 * hash2(gi, gj, 305);
  else if (kind === K.stump) scale = 0.8 + 0.5 * hash2(gi, gj, 305);
  else if (kind === K.mushrooms || kind === K.pebbles) scale = 0.7 + 0.6 * hash2(gi, gj, 305);
  else if (kind === K.flowers) scale = 0.8 + 0.5 * hash2(gi, gj, 305);
  return finishItem(x, z, kind, scale, gi, gj, r2, ti, tj);
}

// shared by every region: keep clear of ruins, shards and tree trunks, then sit it on the ground
function finishItem(x, z, kind, scale, gi, gj, r2, ti, tj) {
  const clear = kind === K.log ? 3 : kind === K.rock ? 1.4 * scale + 0.4 : 0.9;
  for (const k of keepClear) if ((x - k.x) ** 2 + (z - k.z) ** 2 < (k.r + clear * 0.5) ** 2) return null;
  const trees = treesCached(ti, tj);
  for (let t = 0; t < trees.length; t += 7) if ((x - trees[t]) ** 2 + (z - trees[t + 2]) ** 2 < (clear + 0.6) ** 2) return null;
  const rot = r2 * Math.PI * 2;
  // rocks sit a little sunk into the ground; logs lie on the lower end of the slope
  let y = groundHeight(x, z);
  if (kind === K.rock) y -= 0.12 * scale;
  if (kind === K.log) {
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    y = Math.min(groundHeight(x + c * 1.8, z - sn * 1.8), groundHeight(x - c * 1.8, z + sn * 1.8), y);
  }
  return [x, y, z, scale, rot, kind, hash2(gi, gj, 306), hash2(gi, gj, 308)];
}

// solid things a big bush must leave room next to (so there's always a way between them)
function solidish(it) {
  return it && (it[5] === K.rock || it[5] === K.log || it[5] === K.stump || (it[5] === K.bush && it[3] >= BUSH_SOLID));
}
// gap (m) between a solid bush (x, z, radius r) and another solid thing
function gapTo(x, z, r, it) {
  const dx = x - it[0];
  const dz = z - it[2];
  const s = it[3];
  if (it[5] === K.log) {
    const c = Math.cos(it[4]);
    const sn = -Math.sin(it[4]);
    const along = Math.max(-2 * s, Math.min(2 * s, dx * c + dz * sn));
    return Math.hypot(dx - c * along, dz - sn * along) - 0.34 * s - r;
  }
  const r2 = it[5] === K.rock ? 0.62 * s : it[5] === K.stump ? 0.3 * s : bushR(s);
  return Math.hypot(dx, dz) - r2 - r;
}

export function scatterInTile(tx, tz) {
  // every cell of this tile, plus a ring of the neighbours' edge cells (for the bush spacing rule)
  const W = SN + 2;
  const grid = new Array(W * W);
  for (let j = -1; j <= SN; j++) {
    for (let i = -1; i <= SN; i++) {
      const own = i >= 0 && j >= 0 && i < SN && j < SN;
      // ring cells: only things that are solid matter
      const it = cellItem(tx, tz, i, j);
      grid[(j + 1) * W + i + 1] = own || solidish(it) ? it : null;
    }
  }
  const nearTrees = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) nearTrees.push(treesCached(tx + a, tz + b));
  // decide every bush first (from the un-shrunk sizes, so neighbouring tiles agree), then shrink
  const shrink = [];
  for (let j = 0; j < SN; j++) {
    for (let i = 0; i < SN; i++) {
      const it = grid[(j + 1) * W + i + 1];
      if (!it) continue;
      // big bushes are solid: they must leave a walkable gap to every other solid thing near them
      // and stay off the trails. If not, they grow as a small (walk-through) bush instead.
      if (it[5] === K.bush && it[3] >= BUSH_SOLID) {
        const [x, , z] = it;
        const r = bushR(it[3]);
        let ok = true;
        for (let b = -2; b <= 2 && ok; b++) {
          for (let a = -2; a <= 2 && ok; a++) {
            if (!a && !b) continue;
            const jj = j + b;
            const ii = i + a;
            if (jj < -1 || ii < -1 || jj > SN || ii > SN) continue;
            const o = grid[(jj + 1) * W + ii + 1];
            if (!solidish(o)) continue;
            const isBush = o[5] === K.bush;
            // two big bushes: the one with the higher priority stays big
            if (isBush && o[7] < it[7]) continue;
            if (gapTo(x, z, r, o) < (isBush ? 1.2 : 1.0)) ok = false;
          }
        }
        for (const tr of nearTrees) {
          for (let t = 0; t < tr.length && ok; t += 7) if (Math.hypot(x - tr[t], z - tr[t + 2]) - tr[t + 6] - r < 1.0) ok = false;
        }
        // off the trails, and with walkable ground all round (not squeezed against a cliff)
        for (let k = 0; k < 6 && ok; k++) {
          const a = (k / 6) * Math.PI * 2;
          const px = x + Math.cos(a) * (r + 0.5);
          const pz = z + Math.sin(a) * (r + 0.5);
          if (pathMask(px, pz) > 0.25) ok = false;
          else if (smoothNormal(x + Math.cos(a) * (r + 0.8), z + Math.sin(a) * (r + 0.8), 0.75, nrm).y < 0.72) ok = false;
          else if (Math.abs(groundHeight(px, pz) - it[1]) > 0.6) ok = false;
        }
        if (!ok) shrink.push(it);
      }
    }
  }
  for (const it of shrink) it[3] = 0.6 + 0.2 * it[7];
  const out = [];
  for (let j = 0; j < SN; j++) {
    for (let i = 0; i < SN; i++) {
      const it = grid[(j + 1) * W + i + 1];
      if (it) out.push(it[0], it[1], it[2], it[3], it[4], it[5], it[6]);
    }
  }
  return out;
}

// colliders for scatter items: rocks (domes), logs, stumps (stand on them) and big bushes (just solid)
function scatterColliders(data) {
  const out = [];
  for (let i = 0; i < data.length; i += 7) {
    const k = data[i + 5];
    const s = data[i + 3];
    const x = data[i];
    const y = data[i + 1];
    const z = data[i + 2];
    if (k === K.rock) out.push(rockCollider(x, y, z, s, data[i + 4]));
    else if (k === K.stump) out.push(cylCollider('stump', x, y, z, 0.22 * s, 0.49 * s, true));
    else if (k === K.log) out.push(logCollider(x, y, z, s, data[i + 4]));
    else if (k === K.bush && s >= BUSH_SOLID) out.push(cylCollider('bush', x, y, z, bushR(s), 0.95 * s, false, 0.5 * s));
  }
  return out;
}

// gives the world a trunks(x, z) function: everything solid out in the wild near a spot
// (tree trunks + crowns, bushes, rocks, logs, stumps, plus world.props like the campfire)
// the scatter of a tile is wanted by colliders AND by hiding spots (senses.js): made once
const scatterMemo = new Map();
export function scatterCached(tx, tz) {
  freshCaches();
  const k = tx * 100000 + tz;
  let t = scatterMemo.get(k);
  if (!t) {
    if (scatterMemo.size > 96) scatterMemo.clear();
    t = scatterInTile(tx, tz);
    scatterMemo.set(k, t);
  }
  return t;
}

export function attachTrunks(world) {
  setKeepClear(keepClearFromWorld(world));
  const cache = new Map();
  let ep = regionEpoch();
  const near = [];
  const props = world.props || [];
  const M = 5; // the widest thing (a big tree crown or rock) reaches about this far
  world.trunks = (x, z) => {
    near.length = 0;
    if (ep !== regionEpoch()) {
      // (only Node tests switch region mid-run)
      cache.clear();
      ep = regionEpoch();
    }
    const tx0 = Math.floor((x - M) / TREE_TILE);
    const tx1 = Math.floor((x + M) / TREE_TILE);
    const tz0 = Math.floor((z - M) / TREE_TILE);
    const tz1 = Math.floor((z + M) / TREE_TILE);
    for (let tz = tz0; tz <= tz1; tz++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const k = tx * 100000 + tz;
        let t = cache.get(k);
        if (!t) {
          if (cache.size > 300) cache.clear();
          const tr = treesCached(tx, tz);
          const list = [];
          for (let i = 0; i < tr.length; i += 7) list.push(treeCollider(tr[i], tr[i + 1], tr[i + 2], tr[i + 3], tr[i + 5], tr[i + 6]));
          for (const c of scatterColliders(scatterCached(tx, tz))) list.push(c);
          t = list;
          cache.set(k, t);
        }
        for (const o of t) {
          const dx = o.x - x;
          const dz = o.z - z;
          if (dx * dx + dz * dz < (o.br + 1.6) ** 2) near.push(o);
        }
      }
    }
    for (const o of props) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.br + 1.6) ** 2) near.push(o);
    return near;
  };
}

// handy for tests
export const START_TILE = { tx: Math.floor(START.x / TREE_TILE), tz: Math.floor(START.z / TREE_TILE) };
