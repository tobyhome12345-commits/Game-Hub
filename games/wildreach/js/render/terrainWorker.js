// =============================================================
//  TERRAIN WORKER — builds terrain tiles on a helper thread
// =============================================================
//  The main thread asks for a square tile (x0, z0, size). We sample
//  the height function on a (RES+1)² grid and send back positions,
//  normals and colours, plus a "skirt" (a strip hanging down along the
//  edges) that hides cracks between tiles of different detail.
//  Doing this off the main thread keeps the game smooth while new land
//  streams in.
// =============================================================

import { heightAt, colorAt, setRegion } from '../core/terrain.js';
import { treesInTile, grassInTile, scatterInTile, setKeepClear, keepClearFromWorld } from '../core/plants.js';
import { createWorld } from '../core/world.js';

// trees must not grow through ruins or on top of shards (done once we know the region:
// main.js sends {type: 'region'} before asking for any tile)
let started = false;
function start(region) {
  if (region) setRegion(region);
  setKeepClear(keepClearFromWorld(createWorld()));
  started = true;
}

const RES = 32;

const toLinear = (c) => Math.pow(c, 2.2);

function buildTile(x0, z0, size) {
  const N = RES + 1;
  const cell = size / RES;
  // heights with a 1-cell border so normals at the edges are right
  const P = N + 2;
  const H = new Float32Array(P * P);
  for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) H[j * P + i] = heightAt(x0 + (i - 1) * cell, z0 + (j - 1) * cell);
  const verts = N * N + 4 * N;
  const pos = new Float32Array(verts * 3);
  const nor = new Float32Array(verts * 3);
  const col = new Float32Array(verts * 3);
  const c = [0, 0, 0];
  let minY = Infinity;
  let maxY = -Infinity;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const h = H[(j + 1) * P + i + 1];
      const dx = H[(j + 1) * P + i + 2] - H[(j + 1) * P + i];
      const dz = H[(j + 2) * P + i + 1] - H[j * P + i + 1];
      const l = Math.hypot(dx, 2 * cell, dz);
      const nx = -dx / l;
      const ny = (2 * cell) / l;
      const nz = -dz / l;
      const k = (j * N + i) * 3;
      const x = x0 + i * cell;
      const z = z0 + j * cell;
      pos[k] = x;
      pos[k + 1] = h;
      pos[k + 2] = z;
      nor[k] = nx;
      nor[k + 1] = ny;
      nor[k + 2] = nz;
      colorAt(x, z, h, ny, c);
      col[k] = toLinear(c[0]);
      col[k + 1] = toLinear(c[1]);
      col[k + 2] = toLinear(c[2]);
      if (h < minY) minY = h;
      if (h > maxY) maxY = h;
    }
  }
  // skirts: copies of the 4 edges, pushed down
  const drop = Math.max(2, cell * 1.5);
  const edges = [
    (t) => t, // north edge: j = 0
    (t) => RES * N + t, // south edge: j = RES
    (t) => t * N, // west edge: i = 0
    (t) => t * N + RES, // east edge: i = RES
  ];
  let v = N * N;
  for (const e of edges) {
    for (let t = 0; t < N; t++, v++) {
      const s = e(t) * 3;
      pos[v * 3] = pos[s];
      pos[v * 3 + 1] = pos[s + 1] - drop;
      pos[v * 3 + 2] = pos[s + 2];
      nor[v * 3] = nor[s];
      nor[v * 3 + 1] = nor[s + 1];
      nor[v * 3 + 2] = nor[s + 2];
      col[v * 3] = col[s];
      col[v * 3 + 1] = col[s + 1];
      col[v * 3 + 2] = col[s + 2];
    }
  }
  return { pos, nor, col, minY: minY - drop, maxY };
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'region') return start(m.id);
  if (!started) start(null);
  if (m.type === 'tile') {
    const t = buildTile(m.x0, m.z0, m.size);
    self.postMessage({ type: 'tile', key: m.key, level: m.level, ...t }, [t.pos.buffer, t.nor.buffer, t.col.buffer]);
  } else if (m.type === 'trees') {
    const a = new Float32Array(treesInTile(m.tx, m.tz));
    self.postMessage({ type: 'trees', key: m.key, data: a }, [a.buffer]);
  } else if (m.type === 'grass') {
    const a = new Float32Array(grassInTile(m.tx, m.tz, m.spacing));
    self.postMessage({ type: 'grass', key: m.key, data: a }, [a.buffer]);
  } else if (m.type === 'scatter') {
    const a = new Float32Array(scatterInTile(m.tx, m.tz));
    self.postMessage({ type: 'scatter', key: m.key, tx: m.tx, tz: m.tz, data: a }, [a.buffer]);
  }
};
