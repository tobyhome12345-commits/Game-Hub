// =============================================================
//  PLANTS — where every tree and grass tuft grows (no DOM)
// =============================================================
//  The island is cut into 64 m tiles. Each tile's trees come from a
//  seeded random grid, so the same tree is always in the same spot —
//  the renderer draws them and the player bumps into the trunks.
//  Grass tufts use 16 m tiles and only grow on grassy ground.
// =============================================================

import { heightAt, groundHeight, smoothNormal, forestDensity, pathMask, colorAt, SEA, START, spot } from './terrain.js';
import { hash2, smoothstep, simplex2 } from './noise.js';

export const TREE_TILE = 64;
export const GRASS_TILE = 16;
export const TREE_TYPES = ['pine', 'oak', 'birch'];
const TRUNK = { pine: 0.22, oak: 0.3, birch: 0.16 };

// places trees must stay away from (filled in from the world)
let keepClear = [];
export function setKeepClear(list) {
  keepClear = list;
}
export function keepClearFromWorld(world) {
  const list = world.boxes.map((b) => ({ x: b.x, z: b.z, r: b.r + 2.2 }));
  for (const s of world.shards) list.push({ x: s.x, z: s.z, r: 3.5 });
  const ws = spot('waystone');
  list.push({ x: ws.x, z: ws.z, r: 16 });
  const n = spot('needle');
  list.push({ x: n.x, z: n.z, r: 12 });
  return list;
}

const nrm = { x: 0, y: 1, z: 0 };

// trees in one tile: flat array of [x, y, z, scale, rotation, type, trunkRadius] per tree
export function treesInTile(tx, tz) {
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
      const f = forestDensity(x, z);
      if (r1 > f * 0.5 + 0.01) continue;
      const h = heightAt(x, z);
      if (h < SEA + 1.4 || h > 235) continue;
      smoothNormal(x, z, 1.5, nrm);
      if (nrm.y < 0.84) continue;
      if (pathMask(x, z) > 0.2) continue;
      let blocked = false;
      for (const k of keepClear) if ((x - k.x) ** 2 + (z - k.z) ** 2 < k.r * k.r) blocked = true;
      if (blocked) continue;
      // pines higher up and in deep woods, oaks in the lowlands, birches at the edges
      const r2 = hash2(gi, gj, 104);
      let type = h > 90 || (f > 0.75 && r2 < 0.55) ? 0 : f < 0.35 && r2 < 0.5 ? 2 : r2 < 0.3 ? 0 : 1;
      if (h > 150) type = 0;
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
      if (h < SEA + 1.6 || h > 200) continue;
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
export function scatterInTile(tx, tz) {
  const out = [];
  const x0 = tx * TREE_TILE;
  const z0 = tz * TREE_TILE;
  const cell = 2.6;
  const n = Math.floor(TREE_TILE / cell);
  const trees = treesInTile(tx, tz);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const gi = tx * n + i;
      const gj = tz * n + j;
      // cheap checks first: most spots stay empty
      const r1 = hash2(gi, gj, 303); // plant dice
      const rr = hash2(gi, gj, 307); // rock dice
      if (r1 > 0.55 && rr > 0.2) continue;
      const x = x0 + (i + 0.1 + 0.8 * hash2(gi, gj, 301)) * cell;
      const z = z0 + (j + 0.1 + 0.8 * hash2(gi, gj, 302)) * cell;
      const h = heightAt(x, z);
      if (h > 230) continue;
      const r2 = hash2(gi, gj, 304);
      // reeds along the water's edge
      if (h > SEA - 0.6 && h < SEA + 0.9) {
        if (r1 < 0.55) out.push(x, groundHeight(x, z), z, 0.8 + 0.5 * r2, r2 * 6.283, K.reeds, 0);
        continue;
      }
      if (h < SEA + 1.2) continue;
      const f = forestDensity(x, z);
      smoothNormal(x, z, 1.5, nrm);
      if (nrm.y < 0.62) continue; // cliffs: nothing grows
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
        continue;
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
      if (kind < 0) continue;
      if (kind === K.bush) scale = 0.6 + 0.8 * hash2(gi, gj, 305);
      else if (kind === K.fern) scale = 0.7 + 0.6 * hash2(gi, gj, 305);
      else if (kind === K.heather) scale = 0.7 + 0.5 * hash2(gi, gj, 305);
      else if (kind === K.log) scale = 0.8 + 0.4 * hash2(gi, gj, 305);
      else if (kind === K.stump) scale = 0.8 + 0.5 * hash2(gi, gj, 305);
      else if (kind === K.mushrooms || kind === K.pebbles) scale = 0.7 + 0.6 * hash2(gi, gj, 305);
      else if (kind === K.flowers) scale = 0.8 + 0.5 * hash2(gi, gj, 305);
      // keep clear of ruins, shards and tree trunks
      const clear = kind === K.log ? 3 : kind === K.rock ? 1.4 * scale + 0.4 : 0.9;
      let blocked = false;
      for (const k of keepClear) if ((x - k.x) ** 2 + (z - k.z) ** 2 < (k.r + clear * 0.5) ** 2) blocked = true;
      for (let t = 0; t < trees.length && !blocked; t += 7) if ((x - trees[t]) ** 2 + (z - trees[t + 2]) ** 2 < (clear + 0.6) ** 2) blocked = true;
      if (blocked) continue;
      const rot = r2 * Math.PI * 2;
      // rocks sit a little sunk into the ground; logs lie on the lower end of the slope
      let y = groundHeight(x, z);
      if (kind === K.rock) y -= 0.12 * scale;
      if (kind === K.log) {
        const c = Math.cos(rot);
        const sn = Math.sin(rot);
        y = Math.min(groundHeight(x + c * 1.8, z - sn * 1.8), groundHeight(x - c * 1.8, z + sn * 1.8), y);
      }
      out.push(x, y, z, scale, rot, kind, hash2(gi, gj, 306));
    }
  }
  return out;
}

// colliders for scatter items you can bump into and stand on: [{ x, z, r, y, top }]
function scatterColliders(data) {
  const out = [];
  for (let i = 0; i < data.length; i += 7) {
    const k = data[i + 5];
    const s = data[i + 3];
    if (k === K.rock && s > 0.55) out.push({ x: data[i], z: data[i + 2], r: 0.6 * s, y: data[i + 1], top: data[i + 1] + 0.8 * s, stand: true });
    else if (k === K.stump) out.push({ x: data[i], z: data[i + 2], r: 0.22 * s, y: data[i + 1], top: data[i + 1] + 0.5 * s, stand: true });
    else if (k === K.log) {
      // a lying log = 3 round bumps along its length
      const c = Math.cos(data[i + 4]);
      const sn = Math.sin(data[i + 4]);
      for (const t of [-1.3, 0, 1.3]) out.push({ x: data[i] + c * t * s, z: data[i + 2] - sn * t * s, r: 0.34, y: data[i + 1], top: data[i + 1] + 0.6, stand: true });
    }
  }
  return out;
}

// gives the world a trunks(x, z) function: tree trunks, rocks and logs near a spot, for bumping
// into (trees) or bumping into AND standing on (rocks, stumps, logs: `stand` + `top`)
export function attachTrunks(world) {
  setKeepClear(keepClearFromWorld(world));
  const cache = new Map();
  const near = [];
  world.trunks = (x, z) => {
    near.length = 0;
    const tx0 = Math.floor((x - 3) / TREE_TILE);
    const tx1 = Math.floor((x + 3) / TREE_TILE);
    const tz0 = Math.floor((z - 3) / TREE_TILE);
    const tz1 = Math.floor((z + 3) / TREE_TILE);
    for (let tz = tz0; tz <= tz1; tz++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const k = tx * 100000 + tz;
        let t = cache.get(k);
        if (!t) {
          if (cache.size > 300) cache.clear();
          const tr = treesInTile(tx, tz);
          const list = [];
          for (let i = 0; i < tr.length; i += 7) list.push({ x: tr[i], y: tr[i + 1], z: tr[i + 2], r: tr[i + 6], h: 5 * tr[i + 3], top: tr[i + 1] + 5 * tr[i + 3], stand: false });
          for (const c of scatterColliders(scatterInTile(tx, tz))) list.push({ ...c, h: c.top - c.y });
          t = list;
          cache.set(k, t);
        }
        for (const o of t) {
          const dx = o.x - x;
          const dz = o.z - z;
          if (dx * dx + dz * dz < (o.r + 1.6) ** 2) near.push(o);
        }
      }
    }
    return near;
  };
}

// handy for tests
export const START_TILE = { tx: Math.floor(START.x / TREE_TILE), tz: Math.floor(START.z / TREE_TILE) };
