// =============================================================
//  TERRAIN — the shape of the whole island, as one height function
// =============================================================
//  heightAt(x, z)     the "true" smooth height (used to build meshes)
//  groundHeight(x, z) the height you actually stand on: the SAME 1 m
//                     triangles the close-up terrain mesh draws, so feet
//                     never float or sink
//  groundNormal(x, z) the slope of that triangle
//  colorAt(...)       grass / sand / rock / snow colouring
//
//  The island is 4 km across (x, z in -2048..2048, y up, sea level 0).
//  The wild parts are made by noise; the starting valley, Hearthmeadow,
//  is shaped by hand on top (cliff, rock spire, lake, island, paths).
//  No DOM here: the terrain worker and Node tests import this file.
//
//  REGIONS: Hearthmeadow is the default. setRegion('frostpeak') swaps in
//  another region's land (js/core/regions/<id>/land.js): heightAt,
//  colorAt, forestDensity, pathMask and WORLD then come from there.
//  Everything else (groundHeight, normals, physics) works on any land.
// =============================================================

import { simplex2, fbm, ridged, smoothstep, lerp, clamp } from './noise.js';
import * as frostpeakLand from './regions/frostpeak/land.js';

export const SEED = 4242;
export const WORLD = { half: 2048, size: 4096 }; // (changes with the region: read it when you need it)
export const SEA = 0;

// ---- regions: which land are we on? ----
// To add a region: make js/core/regions/<id>/land.js (world size + heightAt, colorAt,
// forestDensity, pathMask) and list it here.
const LANDS = { frostpeak: frostpeakLand };
const HEARTH_WORLD = { half: 2048, size: 4096 };
let region = 'hearthmeadow';
let land = null; // null = Hearthmeadow (the code below)
let epoch = 0;
export function setRegion(id) {
  if (id !== 'hearthmeadow' && !LANDS[id]) throw new Error(`unknown region: ${id}`);
  region = id;
  land = id === 'hearthmeadow' ? null : LANDS[id];
  Object.assign(WORLD, land ? land.world : HEARTH_WORLD);
  cache.clear();
  epoch++;
}
export const regionId = () => region;
// bumps every time the region changes (caches elsewhere use it to know they're stale)
export const regionEpoch = () => epoch;
export const START = { x: 0, z: 1250 }; // Hearthmeadow, near the south coast

// hand-placed places in Hearthmeadow (local metres from START, north = -z)
export const SPOTS = {
  waystone: { x: 0, z: 0 },
  needle: { x: -165, z: 70 }, // tall rock spire
  watch: { x: 40, z: -215 }, // ruined watchtower on the plateau
  lake: { x: 235, z: 40 },
  isle: { x: 255, z: 52 },
  forestRock: { x: -270, z: -40 },
  camp: { x: 28, z: -4 }, // the explorer camp (tent + campfire)
};

// dirt paths (local coords). They only change colour, not height.
export const PATHS = [
  [[0, 0], [-30, -60], [-120, -110], [-230, -150], [-330, -200]], // to the gentle west ramp up the plateau
  [[0, 0], [70, -60], [110, -125]], // to the foot of Sunward Cliff
  [[0, 0], [80, 25], [150, 30]], // to Mirror Lake
  [[0, 0], [-60, 40], [-140, 62]], // to the Needle
  [[0, 0], [10, 120], [0, 260]], // down to the beach
  [[28, -4], [46, -39]], // the camp joins the cliff path
];

// ------------------------------------------------------------------
//  The wild island (noise)
// ------------------------------------------------------------------
function wildHeight(x, z) {
  // bend the coordinates a little so nothing looks grid-aligned
  const wx = x + 170 * fbm(x / 1100, z / 1100, SEED + 10, 3);
  const wz = z + 170 * fbm(x / 1100 + 31.7, z / 1100 - 12.3, SEED + 11, 3);
  // island outline: about 1.75 km radius with a wobbly coast
  const r = Math.hypot(wx, wz) / 1800 + 0.14 * fbm(x / 650, z / 650, SEED + 12, 3);
  const land = smoothstep(1.02, 0.8, r);
  if (land <= 0) return -36 + 8 * fbm(x / 300, z / 300, SEED + 18, 2);

  // rolling lowlands
  let h = 18 + fbm(wx / 480, wz / 480, SEED + 13, 5) * 26;
  // mountains, mostly in the north (negative z)
  const mm = smoothstep(0.2, 0.75, 0.5 + 0.5 * fbm(wx / 1500, wz / 1500, SEED + 14, 2) - wz / 2400);
  if (mm > 0) h += mm * mm * ridged(wx / 700, wz / 700, SEED + 15, 6) * 380;
  // highlands: terraces turn hillsides into stepped cliffs you can climb
  const hm = smoothstep(0.08, 0.42, fbm(wx / 900, wz / 900, SEED + 16, 2));
  if (hm > 0 && h > 12) {
    const step = 26;
    const k = h / step;
    const f = k - Math.floor(k);
    const terr = (Math.floor(k) + smoothstep(0.6, 0.86, f)) * step;
    h = lerp(h, terr, hm * 0.85);
  }
  h += fbm(x / 45, z / 45, SEED + 17, 3) * 2.2;
  return lerp(-36 + 8 * fbm(x / 300, z / 300, SEED + 18, 2), h, land);
}

// ------------------------------------------------------------------
//  Hearthmeadow (hand-shaped)
// ------------------------------------------------------------------
function startHeight(lx, lz) {
  // gentle meadow, sloping down to the beach in the south
  let h = 7 + 2.5 * fbm(lx / 110, lz / 110, SEED + 1, 3) + 0.8 * fbm(lx / 30, lz / 30, SEED + 2, 2);
  h -= smoothstep(140, 420, lz) * 12;
  // the Waystone sits on a soft mound
  h += 3.5 * Math.exp(-(lx * lx + lz * lz) / (38 * 38));

  // Sunward Cliff: two tall steps with a resting ledge between them.
  // Steep (climb it!) except at the west end, where a long ramp walks up.
  const { z1, z2 } = cliffZ(lx);
  const west = smoothstep(-250, -420, lx); // 0 = cliff, 1 = gentle ramp
  const w = lerp(5, 150, west);
  const t1 = smoothstep(0, w, z1 - lz);
  const t2 = smoothstep(0, w, z2 - lz);
  const ew = 22 * simplex2(lz / 70, 9.5, SEED + 22) + 3 * simplex2(lz / 12, 4.5, SEED + 23);
  const east = smoothstep(220 + ew, 200 + ew, lx); // east end drops as a cliff too
  const cliff = (22 * t1 + 23 * t2 + 2.2 * fbm(lx / 40, lz / 40, SEED + 6, 2) * t2) * east;
  h += cliff;

  // the Needle: a rock spire with a narrow ledge half way up
  {
    const dx = lx - SPOTS.needle.x;
    const dz = lz - SPOTS.needle.z;
    const d = Math.hypot(dx, dz) + 0.6 * simplex2(lx / 3, lz / 3, SEED + 7);
    if (d < 11) h += 12.5 * smoothstep(5, 3.4, d) + 0.5 * smoothstep(6.6, 5, d) + 14.5 * smoothstep(9.5, 6.6, d);
  }
  // a blocky rock in the west forest
  {
    const dx = lx - SPOTS.forestRock.x;
    const dz = lz - SPOTS.forestRock.z;
    const d = Math.hypot(dx * 0.8, dz) + 0.8 * simplex2(lx / 4, lz / 4, SEED + 8);
    if (d < 8) h += 5.5 * smoothstep(6, 4.2, d);
  }
  // Mirror Lake, with a little island
  {
    const dx = lx - SPOTS.lake.x;
    const dz = lz - SPOTS.lake.z;
    const rr = Math.hypot(dx, dz) / (95 + 14 * simplex2(lx / 60, lz / 60, SEED + 9));
    const t = smoothstep(1, 0.55, rr);
    if (t > 0) h = lerp(h, -5.5 + 1.2 * fbm(lx / 25, lz / 25, SEED + 19, 2), t);
    const di = Math.hypot(lx - SPOTS.isle.x, lz - SPOTS.isle.z);
    const ti = smoothstep(17, 8, di);
    if (ti > 0) h = lerp(h, 2.3 + 0.4 * simplex2(lx / 6, lz / 6, SEED + 20), ti);
  }
  return h;
}

// where Sunward Cliff's two steps are (local z of the lower and upper edge) at local x
export function cliffZ(lx) {
  const wig = 18 * simplex2(lx / 90, 0.5, SEED + 3) + 2.5 * simplex2(lx / 14, 3.5, SEED + 4);
  const z1 = -150 + wig;
  const z2 = z1 - 10 + 1.5 * simplex2(lx / 11, 7.5, SEED + 5);
  return { z1, z2 };
}

const START_IN = 300;
const START_OUT = 440;

export function heightAt(x, z) {
  if (land) return land.heightAt(x, z);
  const lx = x - START.x;
  const lz = z - START.z;
  const d = Math.hypot(lx, lz);
  if (d >= START_OUT) return wildHeight(x, z);
  const s = startHeight(lx, lz);
  if (d <= START_IN) return s;
  return lerp(s, wildHeight(x, z), smoothstep(START_IN, START_OUT, d));
}

// ------------------------------------------------------------------
//  What you stand on: 1 m triangles, cached
// ------------------------------------------------------------------
const cache = new Map();
function gridH(ix, iz) {
  const k = (ix + 16384) * 32768 + (iz + 16384); // (room for maps up to 32 km across)
  let h = cache.get(k);
  if (h === undefined) {
    if (cache.size > 400000) cache.clear();
    h = heightAt(ix, iz);
    cache.set(k, h);
  }
  return h;
}

// each 1 m cell is split along its (0,0)-(1,1) diagonal — the mesh does the same
export function groundHeight(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const h00 = gridH(ix, iz);
  const h11 = gridH(ix + 1, iz + 1);
  if (fx >= fz) {
    const h10 = gridH(ix + 1, iz);
    return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
  }
  const h01 = gridH(ix, iz + 1);
  return h00 + (h11 - h01) * fx + (h01 - h00) * fz;
}

export function groundNormal(x, z, out = { x: 0, y: 1, z: 0 }) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const h00 = gridH(ix, iz);
  const h11 = gridH(ix + 1, iz + 1);
  let dx;
  let dz;
  if (fx >= fz) {
    const h10 = gridH(ix + 1, iz);
    dx = h10 - h00;
    dz = h11 - h10;
  } else {
    const h01 = gridH(ix, iz + 1);
    dx = h11 - h01;
    dz = h01 - h00;
  }
  const l = Math.hypot(dx, 1, dz);
  out.x = -dx / l;
  out.y = 1 / l;
  out.z = -dz / l;
  return out;
}

// a smoother slope over a wider area (e = metres between samples)
export function smoothNormal(x, z, e, out = { x: 0, y: 1, z: 0 }) {
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  const l = Math.hypot(dx, 2 * e, dz);
  out.x = -dx / l;
  out.y = (2 * e) / l;
  out.z = -dz / l;
  return out;
}

// ------------------------------------------------------------------
//  Masks shared by colouring and plants
// ------------------------------------------------------------------
function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz), 0, 1);
  return Math.hypot(px - ax - vx * t, pz - az - vz * t);
}

// 1 on a dirt path, 0 away from it
export function pathMask(x, z) {
  if (land) return land.pathMask(x, z);
  const lx = x - START.x;
  const lz = z - START.z;
  if (Math.abs(lx) > 440 || Math.abs(lz) > 440) return 0;
  let d = 99;
  for (const p of PATHS) for (let i = 0; i < p.length - 1; i++) d = Math.min(d, segDist(lx, lz, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]));
  // the trampled clearing around the campfire
  d = Math.min(d, Math.max(0, Math.hypot(lx - SPOTS.camp.x, lz - SPOTS.camp.z) - 3.2));
  const wob = 0.5 * simplex2(x / 7, z / 7, SEED + 21);
  return smoothstep(2.1, 1.1, d + wob);
}

// how foresty a place is (0..1)
export function forestDensity(x, z) {
  if (land) return land.forestDensity(x, z);
  let f = smoothstep(0.05, 0.45, fbm(x / 380, z / 380, SEED + 30, 3));
  const lx = x - START.x;
  const lz = z - START.z;
  const ds = Math.hypot(lx, lz);
  if (ds < 460) {
    // Hearthmeadow: thick woods to the west, open meadow around the Waystone
    const west = smoothstep(-70, -170, lx) * smoothstep(220, 120, lz);
    // little groves dotted around the meadow
    const grove = smoothstep(0.32, 0.62, simplex2(x / 75, z / 75, SEED + 31)) * 0.75;
    const local = Math.max(west * 0.95, Math.max(0.12, grove) * smoothstep(60, 140, ds));
    f = lerp(local, f, smoothstep(300, 440, ds));
    f *= smoothstep(30, 60, ds); // keep the Waystone clearing open
  }
  return f;
}

// ------------------------------------------------------------------
//  Colours (sRGB 0..1), from height + how steep it is
// ------------------------------------------------------------------
export function colorAt(x, z, h, ny, out = [0, 0, 0]) {
  if (land) return land.colorAt(x, z, h, ny, out);
  const n1 = simplex2(x / 55, z / 55, SEED + 40);
  const n2 = simplex2(x / 9, z / 9, SEED + 41);
  // grass: sunny yellow-green to deep green
  const n3 = simplex2(x / 19, z / 19, SEED + 42);
  const g = 0.5 + 0.3 * n1 + 0.12 * n2 + 0.16 * n3;
  let r = lerp(0.26, 0.5, g);
  let gg = lerp(0.48, 0.6, g);
  let b = lerp(0.17, 0.22, g);
  // darker forest floor
  const fd = forestDensity(x, z);
  r = lerp(r, 0.24, fd * 0.6);
  gg = lerp(gg, 0.36, fd * 0.6);
  b = lerp(b, 0.15, fd * 0.6);
  // high up: paler alpine grass
  const alp = smoothstep(150, 240, h);
  r = lerp(r, 0.5, alp * 0.6);
  gg = lerp(gg, 0.54, alp * 0.6);
  b = lerp(b, 0.36, alp * 0.6);
  // dirt paths
  const pm = pathMask(x, z);
  if (pm > 0) {
    r = lerp(r, 0.56, pm);
    gg = lerp(gg, 0.45, pm);
    b = lerp(b, 0.3, pm);
  }
  // beaches + lake shores
  const sand = smoothstep(2.6, 1.2, h + n2 * 0.5);
  r = lerp(r, 0.86, sand);
  gg = lerp(gg, 0.78, sand);
  b = lerp(b, 0.57, sand);
  // under water: wet, darker, a little blue
  if (h < SEA) {
    const deep = smoothstep(0, -10, h);
    r = lerp(0.62, 0.22, deep);
    gg = lerp(0.6, 0.38, deep);
    b = lerp(0.45, 0.4, deep);
  }
  // rock on steep slopes (with light/dark strata)
  const rock = smoothstep(0.8, 0.62, ny + n2 * 0.04);
  if (rock > 0) {
    const s = 0.5 + 0.5 * Math.sin(h * 0.9 + n1 * 3);
    const rr = lerp(0.42, 0.56, s * 0.6 + n2 * 0.2);
    const rg = lerp(0.4, 0.52, s * 0.6 + n2 * 0.2);
    const rb = lerp(0.38, 0.47, s * 0.6 + n2 * 0.2);
    r = lerp(r, rr, rock);
    gg = lerp(gg, rg, rock);
    b = lerp(b, rb, rock);
  }
  // snow on the high, flatter bits
  const snow = smoothstep(255, 290, h + n1 * 18) * smoothstep(0.55, 0.75, ny);
  r = lerp(r, 0.93, snow);
  gg = lerp(gg, 0.95, snow);
  b = lerp(b, 0.98, snow);
  out[0] = r;
  out[1] = gg;
  out[2] = b;
  return out;
}

// world coords of a Hearthmeadow spot
export const spot = (name) => ({ x: START.x + SPOTS[name].x, z: START.z + SPOTS[name].z });
