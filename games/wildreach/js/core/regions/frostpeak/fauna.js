// =============================================================
//  FROSTPEAK FAUNA — where the snow animals live (no DOM)
// =============================================================
//  placeHerds() picks the homes for every group by code, from the
//  land itself, with a fixed seed (the same every time):
//   - reindeer: low tundra and valley floors (20–420 m), gentle, open
//   - goat:     rocky slopes high up (380–850 m), steep but not cliffs
//   - ptarmigan: open snowfields and tundra (up to 900 m), not under trees
//  It scans the island on a jittered 150 m grid, keeps the spots that fit
//  each kind's rules and keeps groups of a kind apart. One group of each
//  kind goes as near Arrival Vale as it fits first, so there's something
//  to see soon after you arrive. Only land functions are used (cheap).
//  Result: [{ kind, x, z, n }] (core/wildlife.js reads world.herds).
// =============================================================

import { groundHeight, groundNormal, smoothNormal, forestDensity, SEA } from '../../terrain.js';
import { mulberry32 } from '../../noise.js';
import { SPOTS, LAKES, iceAt, world as LAND } from './land.js';

// per kind: height range (m), slope range (smoothed ground normal y), most forest, how many groups,
// group size, the least distance between two groups of the kind (m), and where the near-vale one goes
export const FAUNA = {
  reindeer: { h: [20, 420], ny: [0.9, 1.01], forest: 0.2, count: 16, n: [5, 8], apart: 520, near: [110, 190] },
  // goats: a walkable ledge (you can sneak up), with steep ground close by (where they escape to)
  goat: { h: [350, 900], ny: [0.68, 0.9], forest: 0.35, count: 14, n: [3, 5], apart: 450, near: null, walk: 0.66, around: 0.72, steep: [0.56, 0.66] }, // (near: null = the nearest one anywhere)
  ptarmigan: { h: [10, 900], ny: [0.86, 1.01], forest: 0.12, count: 18, n: [5, 8], apart: 420, near: [55, 95] },
};

const _n = { x: 0, y: 1, z: 0 };
// does a home spot at (x, z) suit this kind?
export function homeFits(kind, x, z) {
  const R = FAUNA[kind];
  const h = groundHeight(x, z);
  if (h < R.h[0] || h > R.h[1] || h < SEA + 2) return false;
  const ny = smoothNormal(x, z, 5, _n).y;
  if (ny < R.ny[0] || ny > R.ny[1]) return false;
  if (groundNormal(x, z, _n).y < (R.walk || 0.66)) return false; // (the very spot is something it can stand on)
  if (forestDensity(x, z) > R.forest) return false;
  if (iceAt(x, z, h) > 0.05) return false; // (not on a glacier or a frozen lake)
  for (const L of LAKES) if (Math.hypot(x - L.x, z - L.z) < L.r + 40) return false;
  // (room round it: the ground within 12 m fits too, roughly; `around`: most of it walkable for you)
  let easy = 0;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const px = x + Math.sin(a) * 12;
    const pz = z + Math.cos(a) * 12;
    const ph = groundHeight(px, pz);
    if (ph < SEA + 1.5 || iceAt(px, pz, ph) > 0.05) return false;
    if (smoothNormal(px, pz, 2, _n).y >= (R.around || 0)) easy++;
  }
  if (R.around && easy < 3) return false;
  // (`steep`: uphill within 50 m there's ground only it can walk on (steeper than you can), before any cliff)
  if (R.steep) {
    const n = smoothNormal(x, z, 5, _n);
    const l = Math.hypot(n.x, n.z) || 1;
    const ux = -n.x / l;
    const uz = -n.z / l;
    let found = 0;
    for (let d = 5; d <= 50; d += 2.5) {
      const ny = smoothNormal(x + ux * d, z + uz * d, 1.5, _n).y;
      if (ny < R.steep[0]) break; // (a cliff: no way up)
      if (ny < R.steep[1]) found++;
      if (found >= 3) break;
    }
    if (found < 3) return false;
  }
  return true;
}

export function placeHerds(seed = 41) {
  const R = mulberry32(seed);
  const v = SPOTS.vale;
  const out = [];
  const far = (kind, x, z) => out.every((o) => o.kind !== kind || Math.hypot(o.x - x, o.z - z) >= FAUNA[kind].apart);
  const add = (kind, x, z) => {
    const F = FAUNA[kind];
    out.push({ kind, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, n: F.n[0] + Math.floor(R() * (F.n[1] - F.n[0] + 1)) });
  };
  // ---- the candidates: a jittered grid over the whole island (shuffled, so the groups spread out) ----
  const G = 150;
  const half = LAND.half * 0.85;
  const cand = [];
  for (let gx = -half; gx <= half; gx += G) {
    for (let gz = -half; gz <= half; gz += G) {
      cand.push([gx + (R() - 0.5) * G * 0.8, gz + (R() - 0.5) * G * 0.8, R()]);
    }
  }
  // ---- first, one of each kind near the vale (the nearest spot in its ring that fits, north side first;
  //      near: null = the grid spot nearest the vale) ----
  for (const kind of Object.keys(FAUNA)) {
    if (!FAUNA[kind].near) {
      const byD = cand.map(([x, z]) => [x, z, Math.hypot(x - v.x, z - v.z)]).sort((a, b) => a[2] - b[2]);
      const c = byD.find(([x, z]) => homeFits(kind, x, z));
      if (c) add(kind, c[0], c[1]);
      continue;
    }
    const [r0, r1] = FAUNA[kind].near;
    let best = null;
    for (let r = Math.max(20, r0); r <= r1 && !best; r += r < 300 ? 10 : 40) {
      const steps = Math.max(12, Math.round(r / 8));
      for (let i = 0; i < steps; i++) {
        // (start in front of you as you arrive: north, then fan out both ways)
        const k = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
        const a = Math.PI + (k / steps) * Math.PI * 2;
        const x = v.x + Math.sin(a) * r;
        const z = v.z + Math.cos(a) * r;
        if (homeFits(kind, x, z)) {
          best = { x, z };
          break;
        }
      }
    }
    if (best) add(kind, best.x, best.z);
  }
  // ---- then the rest, from the grid ----
  cand.sort((a, b) => a[2] - b[2]);
  const count = Object.fromEntries(Object.keys(FAUNA).map((k) => [k, out.filter((o) => o.kind === k).length]));
  for (const [x, z] of cand) {
    for (const kind of Object.keys(FAUNA)) {
      if (count[kind] >= FAUNA[kind].count) continue;
      if (!far(kind, x, z) || !homeFits(kind, x, z)) continue;
      add(kind, x, z);
      count[kind]++;
      break;
    }
  }
  return out;
}
