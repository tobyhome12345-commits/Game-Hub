// =============================================================
//  FROSTPEAK — Region 1: the land (huge snowy mountains)
// =============================================================
//  A 13 km island of snow and rock in a freezing sea, on a 16 km map
//  (Hearthmeadow's whole map is 4 km). Made of noise, plus a few
//  hand-placed things you can move around below:
//    the Frostpeak itself   a giant mountain in the middle (SUMMIT_H m)
//    glaciers               rivers of ice flowing down from it
//    the Ice Teeth          a field of sharp rock needles
//    Howling Pass           a saddle through the eastern range
//    frozen lakes           flat ice you can walk on (LAKES)
//    Arrival Vale           the sheltered valley where you arrive
//    ice floes              flat ice slabs floating off the coast
//  No DOM: the terrain worker and Node tests use this (via terrain.js).
// =============================================================

import { simplex2, fbm, ridged, smoothstep, lerp, clamp } from '../../noise.js';

const S = 7070; // this region's noise seed
export const world = { half: 8192, size: 16384 };
const ISLE = 6300; // the land's radius (m), before the wobbly coast
const SEA = 0;

// hand-placed spots (world coords, north = -z)
export const SPOTS = {
  vale: { x: -150, z: 4700 }, // Arrival Vale (you arrive here)
  summit: { x: 250, z: -900 }, // the top of the Frostpeak
  teeth: { x: -3200, z: -1500 }, // the Ice Teeth
  pass: { x: 2950, z: -1950 }, // Howling Pass
  woods: { x: -2300, z: 3200 }, // the heart of Shiverpine Woods
};
export const SUMMIT_H = 1150;
export const TREE_LINE = 470; // no trees above this (a bit wobbly)

// frozen lakes: ice level = a little under the lowest ground round the rim (worked out below)
export const LAKES = [
  { name: 'Glassmere', x: -1650, z: 2250, r: 470 },
  { name: 'Vale Pond', x: 160, z: 4430, r: 70 },
  { name: 'Ripple Tarn', x: 2650, z: 1500, r: 230 },
  { name: 'Hollow Tarn', x: -1150, z: -2550, r: 160 },
  { name: 'Cloudmirror', x: 1550, z: -3500, r: 210 },
];

// glaciers: rivers of ice from the summit (points + width in m)
const GLACIERS = [
  [[250, -900, 260], [180, -1800, 300], [60, -2800, 260], [-180, -3800, 180]],
  [[250, -900, 240], [1200, -620, 280], [2150, -180, 200]],
  [[250, -900, 240], [-760, -540, 280], [-1700, -120, 190]],
];
const GSEG = [];
for (const g of GLACIERS) {
  for (let i = 0; i < g.length - 1; i++) {
    const [ax, az, aw] = g[i];
    const [bx, bz, bw] = g[i + 1];
    const w = Math.max(aw, bw);
    GSEG.push({ ax, az, bx, bz, aw, bw, x0: Math.min(ax, bx) - w, x1: Math.max(ax, bx) + w, z0: Math.min(az, bz) - w, z1: Math.max(az, bz) + w, len2: (bx - ax) ** 2 + (bz - az) ** 2 });
  }
}

// Howling Pass: a corridor cut through the eastern range
const PASS = { ax: 1700, az: -1350, bx: 4300, bz: -2650, w: 520 };

// 0..1: how much glacier is here (1 in the middle of the ice river)
export function glacierAt(x, z) {
  let g = 0;
  for (const s of GSEG) {
    if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
    const t = clamp(((x - s.ax) * (s.bx - s.ax) + (z - s.az) * (s.bz - s.az)) / s.len2, 0, 1);
    const d = Math.hypot(x - s.ax - (s.bx - s.ax) * t, z - s.az - (s.bz - s.az) * t);
    const w = lerp(s.aw, s.bw, t) * 0.5;
    const v = smoothstep(w, w * 0.2, d);
    if (v > g) g = v;
  }
  // the ice thins out into the rock right at the top (the summit is bare rock and snow)
  return g * smoothstep(150, 420, Math.hypot(x - SPOTS.summit.x, z - SPOTS.summit.z));
}

function segMask(x, z, s) {
  const vx = s.bx - s.ax;
  const vz = s.bz - s.az;
  const t = clamp(((x - s.ax) * vx + (z - s.az) * vz) / (vx * vx + vz * vz), 0, 1);
  return smoothstep(s.w, s.w * 0.3, Math.hypot(x - s.ax - vx * t, z - s.az - vz * t));
}

// how far out from the middle we are (1 = the coast), with the coast's wobble
function coastR(x, z) {
  const wx = x + 420 * fbm(x / 2600, z / 2600, S + 10, 3);
  const wz = z + 420 * fbm(x / 2600 + 31.7, z / 2600 - 12.3, S + 11, 3);
  return Math.hypot(wx, wz) / ISLE + 0.1 * fbm(x / 1900, z / 1900, S + 12, 3) + 0.035 * simplex2(x / 420, z / 420, S + 13);
}

let CONE_H = 0; // the summit cone's height (worked out so the top is SUMMIT_H)
const HORN = 210; // the steep rocky horn right at the top (a real climb, with ledges to rest on)
const HORN_R = 240;

// the island without the lakes or the vale
function raw(x, z) {
  const wx = x + 420 * fbm(x / 2600, z / 2600, S + 10, 3);
  const wz = z + 420 * fbm(x / 2600 + 31.7, z / 2600 - 12.3, S + 11, 3);
  const r = Math.hypot(wx, wz) / ISLE + 0.1 * fbm(x / 1900, z / 1900, S + 12, 3) + 0.035 * simplex2(x / 420, z / 420, S + 13);
  const land = smoothstep(1.03, 0.86, r);
  const seaFloor = -38 + 8 * simplex2(x / 700, z / 700, S + 18);
  if (land <= 0) return floe(x, z, r, seaFloor);

  // rolling lowlands
  let h = 40 + 36 * fbm(wx / 1600, wz / 1600, S + 1, 4) + 13 * fbm(wx / 420, wz / 420, S + 7, 3);
  const g = glacierAt(x, z);
  const dS = Math.hypot(x - SPOTS.summit.x, z - SPOTS.summit.z);
  const cone = smoothstep(3300, 0, dS);
  // (the horn's outline is lumpy, not a perfect circle)
  const dH = dS * (1 + 0.25 * simplex2(x / 190, z / 190, S + 50)) + 7 * simplex2(x / 70, z / 70, S + 51);
  // mountain ranges: taller inland and in the north, cut by Howling Pass
  const north = smoothstep(4600, -1800, wz);
  const inland = smoothstep(0.95, 0.4, r);
  const mm = clamp(inland * (0.3 + 0.7 * north) + 0.3 * fbm(wx / 2300, wz / 2300, S + 3, 2), 0, 1);
  if (mm > 0) {
    const pass = segMask(x, z, PASS);
    h += mm * Math.sqrt(mm) * ridged(wx / 1500, wz / 1500, S + 4, 6) * 560 * (1 - 0.45 * g) * (1 - 0.75 * pass) * lerp(1, 0.45, cone);
  }
  // the Frostpeak: a giant cone with a steep horn on top
  if (cone > 0) h += CONE_H * Math.pow(cone, 1.8) + HORN * Math.pow(smoothstep(HORN_R, 0, Math.max(0, dH)), 1.15);
  // the Ice Teeth: a field of sharp needles
  const dT = Math.hypot(x - SPOTS.teeth.x, z - SPOTS.teeth.z);
  if (dT < 1150) {
    const sp = ridged(x / 150, z / 150, S + 9, 3);
    h += sp * sp * sp * sp * 320 * smoothstep(1150, 400, dT);
  }
  // glaciers sit a little lower than the rock round them
  h -= 14 * g;
  // stepped icy cliffs in places (rest on the ledges between climbs)
  const hm = smoothstep(0.1, 0.45, fbm(wx / 1100, wz / 1100, S + 6, 2)) * (1 - g) * smoothstep(250, 700, dS);
  if (hm > 0 && h > 40) {
    const step = 20; // (a 20 m cliff is one climb on a full stamina bar)
    const k = h / step;
    const f = k - Math.floor(k);
    const terr = (Math.floor(k) + smoothstep(0.6, 0.86, f)) * step;
    h = lerp(h, terr, hm * 0.85);
  }
  // the horn: cliffs 16 m tall with ledges between them, up to a little flat top
  if (dS < HORN_R * 1.5) {
    const hh = smoothstep(HORN_R + 40, HORN_R - 60, dH) * smoothstep(8, 30, dS);
    const step = 16;
    const k = (h + 3.5 * simplex2(x / 120, z / 120, S + 52)) / step;
    const f = k - Math.floor(k);
    h = lerp(h, (Math.floor(k) + smoothstep(0.55, 0.85, f)) * step, hh * 0.9);
  }
  h += fbm(x / 50, z / 50, S + 8, 3) * 2.4 * (1 - 0.6 * g);
  return lerp(seaFloor, h, land);
}

// flat ice slabs floating off the coast (0.5 m above the sea)
function floe(x, z, r, seaFloor) {
  if (r > 1.16) return seaFloor;
  const thr = 0.5 + (r - 1) * 2.6;
  const fl = simplex2(x / 75, z / 75, S + 20) + 0.15 * simplex2(x / 19, z / 19, S + 21);
  return lerp(seaFloor, 0.5, smoothstep(thr, thr + 0.035, fl));
}

// Arrival Vale: a gentle, sheltered valley sloping down to the beach
const VALE_IN = 360;
const VALE_OUT = 620;
function withVale(x, z) {
  const h = raw(x, z);
  const d = Math.hypot(x - SPOTS.vale.x, z - SPOTS.vale.z);
  if (d >= VALE_OUT) return h;
  const v = 16 + (SPOTS.vale.z - z) * 0.025 + 3 * fbm(x / 160, z / 160, S + 30, 3) + 0.8 * fbm(x / 35, z / 35, S + 31, 2);
  if (d <= VALE_IN) return v;
  return lerp(v, h, smoothstep(VALE_IN, VALE_OUT, d));
}

// work out the summit cone so the very top is SUMMIT_H
CONE_H = SUMMIT_H - raw(SPOTS.summit.x, SPOTS.summit.z); // (raw() has the horn already)

// lakes: ice level from the land round the rim
for (const L of LAKES) {
  let lo = Infinity;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    lo = Math.min(lo, withVale(L.x + Math.cos(a) * L.r, L.z + Math.sin(a) * L.r));
  }
  L.level = Math.max(SEA + 3, lo - 1.5);
}

// 0..1 how much frozen lake is here (1 = flat ice)
export function lakeAt(x, z) {
  let k = 0;
  for (const L of LAKES) {
    const dx = x - L.x;
    const dz = z - L.z;
    if (Math.abs(dx) > L.r || Math.abs(dz) > L.r) continue;
    const v = smoothstep(L.r, L.r - 6, Math.hypot(dx, dz));
    if (v > k) k = v;
  }
  return k;
}

export function heightAt(x, z) {
  let h = withVale(x, z);
  for (const L of LAKES) {
    const dx = x - L.x;
    const dz = z - L.z;
    const reach = L.r + 40;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    const d = Math.hypot(dx, dz);
    if (d >= reach) continue;
    // a smooth shore from the flat ice up to the land (never dipping under the ice)
    h = lerp(L.level, Math.max(h, L.level + 0.3), smoothstep(L.r - 6, reach, d));
  }
  return h;
}

// ------------------------------------------------------------------
//  Masks + colours
// ------------------------------------------------------------------
export const pathMask = () => 0; // (no trails yet: they'll lead to villages later)

// how foresty a place is (0..1). The tree line is checked where trees grow (flora.js)
export function forestDensity(x, z) {
  let f = smoothstep(-0.05, 0.4, fbm(x / 700, z / 700, S + 32, 3));
  // Shiverpine Woods: a big dark pine forest in the south-west
  const dw = Math.hypot(x - SPOTS.woods.x, z - SPOTS.woods.z);
  f = Math.max(f, smoothstep(1400, 700, dw) * 0.95);
  // the vale stays open round the waystone
  f *= smoothstep(60, 200, Math.hypot(x - SPOTS.vale.x, z - SPOTS.vale.z));
  return f;
}

// how snowy the ground is (0 = brown tundra, 1 = deep snow)
export function snowAt(x, z, h) {
  const big = simplex2(x / 300, z / 300, S + 40);
  const small = simplex2(x / 38, z / 38, S + 41);
  return clamp(smoothstep(-70, 30, h + 70 * big) + 0.3 * small, 0, 1);
}

// ice: frozen lakes, glaciers and floes (0..1)
export function iceAt(x, z, h) {
  let k = lakeAt(x, z);
  if (h > SEA + 0.2 && h < SEA + 1 && coastR(x, z) > 0.98) k = 1; // a floe
  const g = glacierAt(x, z);
  return Math.max(k, g * smoothstep(0.25, 0.6, g));
}

export function colorAt(x, z, h, ny, out = [0, 0, 0]) {
  const n1 = simplex2(x / 55, z / 55, S + 42);
  const n2 = simplex2(x / 9, z / 9, S + 43);
  // tundra: frozen olive-brown grass
  let r = 0.46 + 0.05 * n1;
  let g = 0.43 + 0.04 * n1;
  let b = 0.3 + 0.03 * n1;
  // needles under the pines
  const fd = forestDensity(x, z) * smoothstep(TREE_LINE + 20, TREE_LINE - 60, h);
  r = lerp(r, 0.32, fd * 0.5);
  g = lerp(g, 0.31, fd * 0.5);
  b = lerp(b, 0.24, fd * 0.5);
  // snow (a touch blue in the hollows)
  const sn = snowAt(x, z, h);
  const sv = 0.015 * n2;
  r = lerp(r, 0.89 + sv, sn);
  g = lerp(g, 0.92 + sv, sn);
  b = lerp(b, 0.97 + sv, sn);
  // dark pebble beaches
  const beach = smoothstep(2.6, 1.2, h + n2 * 0.5);
  r = lerp(r, 0.4 + 0.04 * n2, beach);
  g = lerp(g, 0.4 + 0.04 * n2, beach);
  b = lerp(b, 0.42 + 0.04 * n2, beach);
  // under the sea: dark and blue
  if (h < SEA) {
    const deep = smoothstep(0, -10, h);
    r = lerp(0.42, 0.14, deep);
    g = lerp(0.46, 0.24, deep);
    b = lerp(0.5, 0.32, deep);
  }
  // bare rock on steep slopes: cold blue-grey with light and dark layers
  const rock = smoothstep(0.8, 0.62, ny + n2 * 0.04);
  if (rock > 0) {
    const s = 0.5 + 0.5 * Math.sin(h * 0.7 + n1 * 3);
    const v = s * 0.6 + n2 * 0.2;
    r = lerp(r, lerp(0.3, 0.46, v), rock);
    g = lerp(g, lerp(0.32, 0.48, v), rock);
    b = lerp(b, lerp(0.37, 0.53, v), rock);
  }
  // snow clings to ledges high up, even on fairly steep rock
  const cling = smoothstep(0.6, 0.74, ny + n2 * 0.05) * smoothstep(120, 350, h) * rock;
  r = lerp(r, 0.9, cling);
  g = lerp(g, 0.93, cling);
  b = lerp(b, 0.97, cling);
  // ice: lakes, floes, glaciers (pale blue, with cracks)
  const ice = h >= SEA ? iceAt(x, z, h) : 0;
  if (ice > 0) {
    const crack = 1 - smoothstep(0, 0.06, Math.abs(simplex2(x / 14, z / 14, S + 44)));
    const glacier = glacierAt(x, z) > lakeAt(x, z) ? 1 : 0;
    const ir = lerp(0.64, 0.78, glacier) - crack * 0.1;
    const ig = lerp(0.8, 0.87, glacier) - crack * 0.07;
    const ib = lerp(0.9, 0.94, glacier) - crack * 0.03;
    const k = ice * (glacier ? smoothstep(0.66, 0.8, ny) * 0.9 + 0.1 : 1);
    r = lerp(r, ir, k);
    g = lerp(g, ig, k);
    b = lerp(b, ib, k);
  }
  out[0] = r;
  out[1] = g;
  out[2] = b;
  return out;
}

// ------------------------------------------------------------------
//  Named places (a banner the first time you get to one)
// ------------------------------------------------------------------
export const PLACES = [
  { id: 'summit', name: 'Frostpeak Summit', sub: `The top of the world · ${SUMMIT_H.toLocaleString('en')} m`, x: SPOTS.summit.x, z: SPOTS.summit.z, r: 90, minY: SUMMIT_H - 70 },
  { id: 'teeth', name: 'The Ice Teeth', sub: 'A forest of stone needles', x: SPOTS.teeth.x, z: SPOTS.teeth.z, r: 750 },
  { id: 'pass', name: 'Howling Pass', sub: 'The wind never stops here', x: SPOTS.pass.x, z: SPOTS.pass.z, r: 380 },
  { id: 'woods', name: 'Shiverpine Woods', sub: 'Snowy pines as far as you can see', x: SPOTS.woods.x, z: SPOTS.woods.z, r: 900 },
  ...LAKES.filter((L) => L.r > 100).map((L) => ({ id: L.name.toLowerCase().replace(/\s/g, ''), name: L.name, sub: 'A frozen lake', x: L.x, z: L.z, r: L.r + 30 })),
  { id: 'glacier', name: 'The Long Glacier', sub: 'A river of ice', x: 120, z: -2400, r: 260 },
];
