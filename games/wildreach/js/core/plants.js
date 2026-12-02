// =============================================================
//  PLANTS — where every tree and grass tuft grows (no DOM)
// =============================================================
//  The island is cut into 64 m tiles. Each tile's trees come from a
//  seeded random grid, so the same tree is always in the same spot —
//  the renderer draws them and the player bumps into the trunks.
//  Grass tufts use 16 m tiles and only grow on grassy ground.
// =============================================================

import { heightAt, groundHeight, smoothNormal, forestDensity, pathMask, colorAt, SEA, START, spot } from './terrain.js';
import { hash2 } from './noise.js';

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

// gives the world a trunks(x, z) function: tree trunks near a spot, for bumping into
export function attachTrunks(world) {
  setKeepClear(keepClearFromWorld(world));
  const cache = new Map();
  const near = [];
  world.trunks = (x, z) => {
    near.length = 0;
    const tx0 = Math.floor((x - 2) / TREE_TILE);
    const tx1 = Math.floor((x + 2) / TREE_TILE);
    const tz0 = Math.floor((z - 2) / TREE_TILE);
    const tz1 = Math.floor((z + 2) / TREE_TILE);
    for (let tz = tz0; tz <= tz1; tz++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const k = tx * 100000 + tz;
        let t = cache.get(k);
        if (!t) {
          if (cache.size > 300) cache.clear();
          t = treesInTile(tx, tz);
          cache.set(k, t);
        }
        for (let i = 0; i < t.length; i += 7) {
          const dx = t[i] - x;
          const dz = t[i + 2] - z;
          if (dx * dx + dz * dz < 4) near.push({ x: t[i], y: t[i + 1], z: t[i + 2], r: t[i + 6], h: 5 * t[i + 3] });
        }
      }
    }
    return near;
  };
}

// handy for tests
export const START_TILE = { tx: Math.floor(START.x / TREE_TILE), tz: Math.floor(START.z / TREE_TILE) };
