// =============================================================
//  MAPCHECK — do the drawn city and the hitboxes match?
// =============================================================
//  node games/turbo-drift/tools/mapcheck.mjs [--verbose]
//
//  Builds the city meshes in Node, slices every chunk at car height
//  (Y below) and paints the cut lines onto a 0.5 m grid. Every solid
//  shape's outline is painted onto a second grid. Then:
//   • ghost walls  = hitbox outline with no drawn wall within TOL
//                    (you hit something you can't see)
//   • ghost visuals = drawn wall with no hitbox within TOL
//                    (you drive through something you can see)
//   • far geometry = triangles that sit far from their chunk's centre,
//                    so the chunk can be hidden while they're close
//   • skyline      = the fake far-away ring of buildings (no hitboxes) must
//                    stay outside the walls (a round ring round a square
//                    city pokes in at the corners)
//  Prints MAP OK when every list is empty.
// =============================================================

import { TRACK, WALL, blocked, quayZ } from '../js/core/track.js';
import { buildCity, CH } from '../js/render/city.js';
import { sharedUniforms } from '../js/render/worldMat.js';

const VERBOSE = process.argv.includes('--verbose');
const YS = [0.3, 0.6, 0.7, 1.0, 1.15]; // slice heights (the car body is ~0.2–1.3 m)
const RES = 0.5; // grid cell (m)
const TOL = 1.0; // how far apart a hitbox and its drawn wall may be (m)
const MIN = +(process.argv.find((a) => a.startsWith("--min="))?.slice(6) ?? 3); // ignore clusters shorter than this (m of outline), --min=N
const EXT = 1700;
const N = Math.ceil((2 * EXT) / RES);
const cell = (x, z) => {
  const i = Math.floor((x + EXT) / RES);
  const j = Math.floor((z + EXT) / RES);
  return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
};

const drawn = new Uint8Array(N * N);
const solid = new Uint8Array(N * N);
const owner = new Int32Array(N * N).fill(-1); // which shape painted a solid cell
function line(G, x0, z0, x1, z1, id) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (RES * 0.5)));
  for (let k = 0; k <= n; k++) {
    const c = cell(x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n);
    if (c >= 0) {
      G[c] = 1;
      if (id !== undefined) owner[c] = id;
    }
  }
}

// ---- 1. the drawn city, sliced at Y ----
const city = buildCity(TRACK, sharedUniforms());
let far = 0;
const farList = [];
for (const c of city.chunks) {
  const g = c.mesh.geometry;
  const P = g.attributes.position.array;
  const I = g.index.array;
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t], I[t + 1], I[t + 2]].map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
    // far from its chunk? (the chunk hides by its centre)
    for (const p of v) {
      const d = Math.max(Math.abs(p[0] - c.x), Math.abs(p[2] - c.z));
      if (d > far) far = d;
      if (d > CH * 0.75 && farList.length < 2000) farList.push({ x: p[0], z: p[2], cx: c.x, cz: c.z, d });
    }
    // where does the triangle cross each slice height?
    for (const Y of YS) {
      const pts = [];
      for (let e = 0; e < 3; e++) {
        const a = v[e];
        const b = v[(e + 1) % 3];
        if ((a[1] - Y) * (b[1] - Y) < 0) {
          const k = (Y - a[1]) / (b[1] - a[1]);
          pts.push([a[0] + (b[0] - a[0]) * k, a[2] + (b[2] - a[2]) * k]);
        }
      }
      if (pts.length === 2) line(drawn, pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
    }
  }
}

// trees + parked cars are drawn by props.js (instanced, at the shape's own
// x / z), not by the city chunks: count their outlines as drawn
const PROPS_DRAWN = new Set(['tree', 'parked']);
for (const s of TRACK.shapes) {
  if (!PROPS_DRAWN.has(s.kind)) continue;
  if (s.type === 'box') {
    const C = s.corners;
    for (let k = 0; k < 4; k++) line(drawn, C[k][0], C[k][1], C[(k + 1) % 4][0], C[(k + 1) % 4][1]);
    continue;
  }
  const n = Math.max(12, Math.ceil((2 * Math.PI * s.r) / RES));
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2;
    const a1 = ((k + 1) / n) * Math.PI * 2;
    line(drawn, s.x + Math.cos(a0) * s.r, s.z + Math.sin(a0) * s.r, s.x + Math.cos(a1) * s.r, s.z + Math.sin(a1) * s.r);
  }
}

// ---- 2. the hitboxes ----
const kinds = {};
TRACK.shapes.forEach((s, id) => {
  kinds[s.kind] = (kinds[s.kind] || 0) + 1;
  if (s.type === 'circle') {
    const n = Math.max(12, Math.ceil((2 * Math.PI * s.r) / RES));
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      line(solid, s.x + Math.cos(a0) * s.r, s.z + Math.sin(a0) * s.r, s.x + Math.cos(a1) * s.r, s.z + Math.sin(a1) * s.r, id);
    }
  } else {
    const C = s.corners;
    for (let k = 0; k < 4; k++) line(solid, C[k][0], C[k][1], C[(k + 1) % 4][0], C[(k + 1) % 4][1], id);
  }
});

// ---- 3. compare: cells of one grid with nothing of the other within TOL ----
const R = Math.ceil(TOL / RES);
function hasNear(G, c) {
  const i = c % N;
  const j = (c / N) | 0;
  for (let dj = -R; dj <= R; dj++)
    for (let di = -R; di <= R; di++) {
      const ii = i + di;
      const jj = j + dj;
      if (ii >= 0 && jj >= 0 && ii < N && jj < N && G[jj * N + ii]) return true;
    }
  return false;
}
// group missing cells into clusters (flood fill, 8-neighbours, 1 cell gap allowed)
function clusters(miss) {
  const seen = new Uint8Array(N * N);
  const out = [];
  for (const c0 of miss.keys()) {
    if (seen[c0]) continue;
    const st = [c0];
    seen[c0] = 1;
    const cl = { n: 0, x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9, kinds: {} };
    while (st.length) {
      const c = st.pop();
      const i = c % N;
      const j = (c / N) | 0;
      const x = i * RES - EXT;
      const z = j * RES - EXT;
      cl.n++;
      cl.x0 = Math.min(cl.x0, x);
      cl.x1 = Math.max(cl.x1, x);
      cl.z0 = Math.min(cl.z0, z);
      cl.z1 = Math.max(cl.z1, z);
      const k = miss.get(c);
      if (k) cl.kinds[k] = (cl.kinds[k] || 0) + 1;
      for (let dj = -2; dj <= 2; dj++)
        for (let di = -2; di <= 2; di++) {
          const cc = (j + dj) * N + (i + di);
          if (miss.has(cc) && !seen[cc]) {
            seen[cc] = 1;
            st.push(cc);
          }
        }
    }
    if (cl.n * RES >= MIN) out.push(cl);
  }
  return out.sort((a, b) => b.n - a.n);
}

const ghostWall = new Map();
const ghostVis = new Map();
for (let c = 0; c < N * N; c++) {
  if (solid[c] && !hasNear(drawn, c)) ghostWall.set(c, TRACK.shapes[owner[c]].kind);
  if (drawn[c] && !hasNear(solid, c)) {
    // drawn INSIDE a solid area (boats in a basin, a statue's base…) is fine
    const x = (c % N) * RES - EXT + RES / 2;
    const z = ((c / N) | 0) * RES - EXT + RES / 2;
    if (!blocked(TRACK, x, z, 0)) ghostVis.set(c, 'drawn');
  }
}
const gw = clusters(ghostWall);
const gv = clusters(ghostVis);

const fmt = (c) => `  ${(c.n * RES).toFixed(0).padStart(5)} m  x ${c.x0.toFixed(0)}..${c.x1.toFixed(0)}  z ${c.z0.toFixed(0)}..${c.z1.toFixed(0)}  ${Object.entries(c.kinds).map(([k, n]) => `${k}×${n}`).join(' ')}`;
console.log(`shapes: ${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')}`);
console.log(`\nGHOST WALLS (hitbox, nothing drawn): ${gw.length} clusters, ${(gw.reduce((s, c) => s + c.n, 0) * RES).toFixed(0)} m`);
for (const c of gw.slice(0, VERBOSE ? 400 : 25)) console.log(fmt(c));
console.log(`\nGHOST VISUALS (drawn, no hitbox): ${gv.length} clusters, ${(gv.reduce((s, c) => s + c.n, 0) * RES).toFixed(0)} m`);
for (const c of gv.slice(0, VERBOSE ? 400 : 25)) console.log(fmt(c));
console.log(`\nFAR GEOMETRY: furthest vertex ${far.toFixed(0)} m from its chunk centre (limit ${(CH * 0.75).toFixed(0)}); ${farList.length} vertices past it`);
if (farList.length) {
  const by = {};
  for (const f of farList) by[`${f.cx},${f.cz}`] = Math.max(by[`${f.cx},${f.cz}`] || 0, f.d);
  for (const [k, d] of Object.entries(by).slice(0, 12)) console.log(`  chunk ${k}: up to ${d.toFixed(0)} m out`);
}
// ---- 4. the skyline ring (the last mesh in the group, no hitboxes) stays outside the city ----
const kids = city.group.children;
const skyP = kids[kids.length - 1].geometry.attributes.position;
const skyIn = new Set();
for (let i = 0; i < skyP.count; i++) {
  const x = skyP.getX(i);
  const z = skyP.getZ(i);
  if (Math.abs(x) < WALL + 30 && z < WALL + 30 && z > quayZ(x) - 30) skyIn.add(`${Math.round(x / 50) * 50},${Math.round(z / 50) * 50}`);
}
console.log(`\nSKYLINE INSIDE THE CITY: ${skyIn.size} spots${skyIn.size ? ': ' + [...skyIn].slice(0, 12).join(' ') : ''}`);
const ok = !gw.length && !gv.length && !farList.length && !skyIn.size;
console.log(ok ? '\nMAP OK' : '\nMAP PROBLEMS');
process.exit(ok ? 0 : 1);
