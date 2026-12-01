// =============================================================
//  TERRAIN MESH — turns the trail's height function into 3D ground
// =============================================================
//  • Fine detail on the trail (0.5 m) so jump lips look exactly like
//    they ride; coarse detail out in the grass to stay lightweight.
//  • Split into ~50 m chunks so off-screen ground isn't drawn.
// =============================================================

import {
  BufferGeometry,
  BufferAttribute,
  Mesh,
  MeshLambertMaterial,
  Color,
} from 'three';
import { HALF_WIDTH, SIDE_EXTENT } from './trail.js';
import { noise2, smoothstep, clamp } from './rng.js';

// Across-the-trail sample offsets: dense in the middle, sparse at the edges
function columnOffsets() {
  const pos = [];
  for (let d = 0.5; d <= 9; d += 0.5) pos.push(d);
  for (let d = 10; d <= 20; d += 2) pos.push(d);
  for (let d = 24; d < SIDE_EXTENT; d += 4) pos.push(d);
  pos.push(SIDE_EXTENT);
  return [...pos.map((d) => -d).reverse(), 0, ...pos];
}

// Down-the-trail sample positions: dense around jumps, sparse elsewhere
function rowPositions(trail) {
  const rows = [];
  let s = trail.sMin + 10;
  const end = trail.sMax - 10;
  const nearFeature = (s) => trail.features.some((f) => s > f.s0 - 3 && s < f.s1 + 3);
  while (s <= end) {
    rows.push(s);
    s += nearFeature(s) ? 0.5 : 1.25;
  }
  return rows;
}

const C = {
  dirt: new Color('#9b6a43'),
  dirtLight: new Color('#c08a59'),
  rut: new Color('#7d5232'),
  grassA: new Color('#4c8a37'),
  grassB: new Color('#7aa846'),
  rock: new Color('#8b8a82'),
  wall: new Color('#3f6f33'),
};

export function buildTerrain(trail) {
  const cols = columnOffsets();
  const rowsS = rowPositions(trail);
  const nc = cols.length;
  const nr = rowsS.length;

  // 1. every vertex position (all at once, so normals match across chunks)
  const P = new Float32Array(nr * nc * 3);
  const feat = new Float32Array(nr);
  for (let r = 0; r < nr; r++) {
    const row = trail.row(rowsS[r]);
    feat[r] = row.feat;
    const z = -row.s;
    for (let c = 0; c < nc; c++) {
      const x = row.cx + cols[c];
      const i = (r * nc + c) * 3;
      P[i] = x;
      P[i + 1] = trail.heightFromRow(row, x, z);
      P[i + 2] = z;
    }
  }

  // 2. smooth normals from neighbouring vertices
  const N = new Float32Array(P.length);
  const at = (r, c, k) => P[(r * nc + c) * 3 + k];
  for (let r = 0; r < nr; r++) {
    const r0 = Math.max(0, r - 1);
    const r1 = Math.min(nr - 1, r + 1);
    for (let c = 0; c < nc; c++) {
      const c0 = Math.max(0, c - 1);
      const c1 = Math.min(nc - 1, c + 1);
      // across (u) and along (v) tangents
      const ux = at(r, c1, 0) - at(r, c0, 0);
      const uy = at(r, c1, 1) - at(r, c0, 1);
      const uz = at(r, c1, 2) - at(r, c0, 2);
      const vx = at(r1, c, 0) - at(r0, c, 0);
      const vy = at(r1, c, 1) - at(r0, c, 1);
      const vz = at(r1, c, 2) - at(r0, c, 2);
      // n = v x u  (points up)
      let nx = vy * uz - vz * uy;
      let ny = vz * ux - vx * uz;
      let nz = vx * uy - vy * ux;
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const inv = 1 / Math.hypot(nx, ny, nz);
      const i = (r * nc + c) * 3;
      N[i] = nx * inv;
      N[i + 1] = ny * inv;
      N[i + 2] = nz * inv;
    }
  }

  // 3. colours: dirt trail, grass, rock on steep bits
  const COL = new Float32Array(P.length);
  const tmp = new Color();
  const grass = new Color();
  const seed = trail.seed % 1000;
  for (let r = 0; r < nr; r++) {
    for (let c = 0; c < nc; c++) {
      const i = (r * nc + c) * 3;
      const x = P[i];
      const z = P[i + 2];
      const ad = Math.abs(cols[c]);
      const ny = N[i + 1];

      grass.copy(C.grassA).lerp(C.grassB, 0.5 + 0.5 * noise2(x / 9, z / 9, seed));
      grass.lerp(C.wall, smoothstep(30, 60, ad) * 0.7);

      // dirt, lighter on jumps, darker tyre ruts in the middle
      tmp.copy(C.dirt);
      if (feat[r] > 0.15) tmp.lerp(C.dirtLight, clamp(feat[r] / 1.2, 0, 1) * (1 - smoothstep(HALF_WIDTH, HALF_WIDTH + 2, ad)));
      const rut = Math.max(0, 1 - Math.abs(ad - 0.9) / 0.6);
      tmp.lerp(C.rut, rut * 0.5);

      const dirtAmt = 1 - smoothstep(HALF_WIDTH - 0.5, HALF_WIDTH + 1.4, ad);
      tmp.lerp(grass, 1 - dirtAmt);
      tmp.lerp(C.rock, smoothstep(0.55, 0.38, ny) * 0.7);

      // a little random shade so it doesn't look flat
      const shade = 1 + 0.06 * noise2(x / 2.5, z / 2.5, seed + 7);
      COL[i] = tmp.r * shade;
      COL[i + 1] = tmp.g * shade;
      COL[i + 2] = tmp.b * shade;
    }
  }

  // 4. slice into chunks
  const material = new MeshLambertMaterial({ vertexColors: true });
  const meshes = [];
  let start = 0;
  while (start < nr - 1) {
    let end = start;
    while (end < nr - 1 && rowsS[end] - rowsS[start] < 50) end++;
    meshes.push(makeChunk(start, end));
    start = end;
  }

  function makeChunk(r0, r1) {
    const rows = r1 - r0 + 1;
    const from = r0 * nc * 3;
    const to = (r1 + 1) * nc * 3;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(P.slice(from, to), 3));
    g.setAttribute('normal', new BufferAttribute(N.slice(from, to), 3));
    g.setAttribute('color', new BufferAttribute(COL.slice(from, to), 3));
    const idx = new Uint16Array((rows - 1) * (nc - 1) * 6);
    let k = 0;
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < nc - 1; c++) {
        const a = r * nc + c;
        const b = a + 1;
        const d = a + nc;
        const e = d + 1;
        // counter-clockwise seen from above = faces point up
        idx[k++] = a;
        idx[k++] = b;
        idx[k++] = d;
        idx[k++] = b;
        idx[k++] = e;
        idx[k++] = d;
      }
    }
    g.setIndex(new BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    return new Mesh(g, material);
  }

  return { meshes, vertexCount: nr * nc };
}
