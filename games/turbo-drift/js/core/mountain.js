// =============================================================
//  MT. HAYATE — the mountain map, as plain data (no DOM)
// =============================================================
//  An original touge: one ~11 km loop of narrow two-lane road round
//  and over a big mountain. Lake village at the foot → rice fields →
//  cedar valley → the Hairpin Stairs (a stack of switchbacks up the
//  east face) → a spiral round the summit (lookout) → the Ridge Run →
//  the west switchbacks → tea terraces → the old mill village → back
//  along the lake.
//
//  The car physics stays FLAT (x, z): the road only has a height for
//  drawing (heightAt) and for a little gravity along the slope
//  (track.grade, used in sim.js). So the road never crosses itself.
//
//  Pieces:
//   • natural(x, z)  the untouched land (peaks + noise + a lake + a
//                    ring of far mountains round the edge)
//   • the road: control points (+ hairpin stacks from zig()) → a
//     closed Catmull-Rom curve → 2 m samples (ROAD.x/z/h/tx/tz/s/zone)
//     Heights = the land along it, smoothed, grade ≤ MT.grade.
//   • groundAt(x, z) the land carved round the road: flat out to
//     MT.flat m from the centre line (MT.sink under the asphalt), then
//     a cut (steep rock) or a fill (long bank) back to the land, a
//     soft blend between switchback legs, little flat pads under
//     every house.
//   • solids: rails / walls on BOTH sides of the road at MT.wall m
//     (the renderer draws a barrier exactly there), nothing else in
//     the road corridor.
//   • decor: houses, sheds, shrines, vending machines, poles, lamps,
//     signs, mirrors, trees… all OUTSIDE the walls (no hitboxes
//     needed, you can't reach them); the renderer draws them.
//  track.mountain = true marks this map (city-only systems skip it).
// =============================================================

import { makeTrack } from './track.js';

export const MT = {
  half: 2000, // the drivable land is inside ±half
  edge: 2700, // the land is drawn out to ±edge (far mountains)
  road: 4.6, // half width of the asphalt (m)
  wall: 6.0, // inner face of the rails / walls (m from the centre line)
  flat: 10, // the land is flat (road height − sink) out to here
  sink: 0.18, // the land under the asphalt sits this far below it
  grade: 0.1, // steepest road slope
  water: 6, // lake surface height
  step: 2, // m between road samples
};

// ---------- noise ----------
function hash(i, j, s) {
  let h = (i * 374761393 + j * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z, s) {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = x - i;
  const fz = z - j;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash(i, j, s);
  const b = hash(i + 1, j, s);
  const c = hash(i, j + 1, s);
  const d = hash(i + 1, j + 1, s);
  return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 2 - 1;
}
export function fbm(x, z, oct = 4, s = 1) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += vnoise(x, z, s + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
    x = x * 2.03 + 11.7;
    z = z * 2.03 - 7.3;
  }
  return sum / norm;
}
function ridged(x, z, oct, s) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    const n = 1 - Math.abs(vnoise(x, z, s + o * 31));
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    x = x * 2.1 + 3.1;
    z = z * 2.1 + 9.4;
  }
  return sum / norm;
}
const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- the land ----------
// peaks: x, z, height, reach (m), shape power (bigger = steeper near the top, gentler foot)
const PEAKS = [
  { x: 150, z: -250, h: 560, r: 1350, p: 1.35 }, // Mt. Hayate
  { x: -1150, z: -720, h: 330, r: 820, p: 1.25 }, // Little Hayate (west)
  { x: -480, z: -540, h: 110, r: 520, p: 1 }, // the saddle between them
  { x: 1450, z: -1150, h: 260, r: 760, p: 1.2 }, // the north-east hills
  { x: -1500, z: 400, h: 150, r: 620, p: 1.1 }, // the west hill (tea terraces)
  { x: 600, z: 900, h: 70, r: 520, p: 1 }, // a low hump in the valley
];
export const LAKE = { x: -700, z: 1520, r: 230 };
// the land before it's shaped to the road (the road's heights come from this)
function natural0(x, z) {
  return finish(x, z, base(x, z));
}
function base(x, z) {
  let m = 0;
  for (const P of PEAKS) {
    const r = Math.sqrt((x - P.x) ** 2 + (z - P.z) ** 2 + 6400);
    if (r < P.r) m += P.h * (1 - r / P.r) ** P.p;
  }
  const mk = Math.min(1, m / 450);
  let h = 22 + m;
  h += fbm(x / 560, z / 560, 4, 3) * 48 * (0.35 + mk);
  h += (ridged(x / 300, z / 300, 4, 7) - 0.45) * 70 * mk;
  h += fbm(x / 70, z / 70, 3, 9) * (2 + 5 * mk);
  return h;
}
function finish(x, z, h) {
  // the lake: a bowl below the water line
  const dl = Math.hypot((x - LAKE.x) * 0.8, z - LAKE.z);
  h = lerp(h, MT.water - 9, 1 - smooth(LAKE.r * 0.55, LAKE.r * 1.25, dl));
  // a ring of far mountains round the edge (frames the sky)
  const e = Math.max(Math.abs(x), Math.abs(z));
  h += smooth(MT.half + 80, MT.edge - 100, e) * (320 + 160 * fbm(x / 400, z / 400, 3, 21));
  return h;
}

// ---------- the road ----------
// a stack of hairpins: start at (x, z) heading `ang` (radians, 0 = +z), legs `len` m,
// each turn steps `gap` m to the `side` (+1 = left of the first leg, −1 = right);
// `bend` bows each leg a little so they're not dead straight.
function zig(x, z, ang, len, gap, n, side, zone, bend = 8) {
  const out = [];
  const fx = Math.sin(ang);
  const fz = Math.cos(ang);
  const lx = fz * side; // (the side the stack steps to)
  const lz = -fx * side;
  let p = 0; // how far along the first leg's direction this leg starts
  for (let k = 0; k < n; k++) {
    const dir = k % 2 ? -1 : 1;
    const L = Array.isArray(len) ? len[k % len.length] : len;
    const ox = x + lx * gap * k;
    const oz = z + lz * gap * k;
    const q = p + dir * L;
    const bw = bend * (k % 3 === 1 ? -1 : 1) * 0.4;
    out.push({ x: ox + fx * p, z: oz + fz * p, zone });
    out.push({ x: ox + fx * (p + q) * 0.5 + lx * bw, z: oz + fz * (p + q) * 0.5 + lz * bw, zone });
    if (k < n - 1) {
      // the hairpin: a half circle round to the next leg (its 3 middle points)
      const r = gap / 2;
      const cx = ox + fx * q + lx * r;
      const cz = oz + fz * q + lz * r;
      for (let m = 1; m <= 3; m++) {
        const t = (m / 4) * Math.PI;
        const ca = -Math.cos(t);
        const sa = Math.sin(t) * 1.08;
        out.push({ x: cx + lx * r * ca + fx * dir * r * sa, z: cz + lz * r * ca + fz * dir * r * sa, zone, pin: m === 2 });
      }
    } else out.push({ x: ox + fx * q, z: oz + fz * q, zone });
    p = q;
  }
  return out;
}

// zones: the stretches of road and what grows / stands along them (the HUD names them too)
export const ZONES = {
  village: { name: 'Hayate Village', color: '#ffb347', look: 'village' },
  fields: { name: 'Rice Fields', color: '#9be15d', look: 'fields' },
  cedar: { name: 'Cedar Valley', color: '#3ddc84', look: 'forest' },
  stairs: { name: 'The Hairpin Stairs', color: '#ff5d5d', look: 'cliff' },
  summit: { name: 'Summit Spiral', color: '#7fd4ff', look: 'summit' },
  ridge: { name: 'The Ridge Run', color: '#c9a7ff', look: 'ridge' },
  west: { name: 'West Switchbacks', color: '#ff8a3d', look: 'forest' },
  tea: { name: 'Tea Terraces', color: '#7be0a0', look: 'terraces' },
  mill: { name: 'Old Mill Village', color: '#ffd06b', look: 'village' },
  lake: { name: 'Lakeside', color: '#5ec8ff', look: 'lake' },
};

function routePoints() {
  const P = (x, z, zone) => ({ x, z, zone });
  return [
    P(-330, 1470, 'village'),
    P(-120, 1505, 'village'),
    P(120, 1530, 'fields'),
    P(420, 1500, 'fields'),
    P(700, 1420, 'fields'),
    P(940, 1300, 'fields'),
    P(1140, 1120, 'cedar'),
    P(1260, 900, 'cedar'),
    P(1300, 680, 'cedar'),
    P(1220, 470, 'cedar'),
    P(1090, 330, 'cedar'),
    ...zig(1000, 300, Math.PI, [230, 250, 220, 260, 230, 240, 220], 52, 7, 1, 'stairs'),
    P(660, -160, 'stairs'),
    P(650, -420, 'summit'),
    P(630, -640, 'summit'),
    ...zig(580, -760, -Math.PI / 2, [270, 250, 260, 240, 250], 50, 5, 1, 'summit'),
    P(170, -430, 'summit'),
    P(40, -360, 'summit'),
    P(-110, -380, 'ridge'),
    P(-300, -380, 'ridge'),
    P(-520, -430, 'ridge'),
    P(-740, -430, 'ridge'),
    P(-900, -330, 'ridge'),
    ...zig(-960, -200, 0, [210, 190, 220, 200, 210], 50, 5, -1, 'west'),
    P(-1060, 330, 'tea'),
    P(-1180, 560, 'tea'),
    P(-1200, 800, 'tea'),
    P(-1110, 1010, 'mill'),
    P(-960, 1170, 'mill'),
    P(-760, 1220, 'lake'),
    P(-560, 1260, 'lake'),
    P(-450, 1380, 'lake'),
  ];
}

// closed centripetal Catmull-Rom through the points, sampled every `step` m
function sampleLoop(pts, step) {
  const n = pts.length;
  const fine = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const d = (a, b) => Math.max(1e-3, Math.hypot(b.x - a.x, b.z - a.z) ** 0.5);
    const t0 = 0;
    const t1 = t0 + d(p0, p1);
    const t2 = t1 + d(p1, p2);
    const t3 = t2 + d(p2, p3);
    const seg = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const m = Math.max(4, Math.ceil(seg / 0.5));
    for (let k = 0; k < m; k++) {
      const t = t1 + ((t2 - t1) * k) / m;
      const pt = (c) => {
        const A1 = ((t1 - t) / (t1 - t0)) * p0[c] + ((t - t0) / (t1 - t0)) * p1[c];
        const A2 = ((t2 - t) / (t2 - t1)) * p1[c] + ((t - t1) / (t2 - t1)) * p2[c];
        const A3 = ((t3 - t) / (t3 - t2)) * p2[c] + ((t - t2) / (t3 - t2)) * p3[c];
        const B1 = ((t2 - t) / (t2 - t0)) * A1 + ((t - t0) / (t2 - t0)) * A2;
        const B2 = ((t3 - t) / (t3 - t1)) * A2 + ((t - t1) / (t3 - t1)) * A3;
        return ((t2 - t) / (t2 - t1)) * B1 + ((t - t1) / (t2 - t1)) * B2;
      };
      fine.push({ x: pt('x'), z: pt('z'), zone: p1.zone, pin: p1.pin && k === 0 });
    }
  }
  // even spacing by arc length
  const cum = [0];
  for (let i = 1; i <= fine.length; i++) {
    const a = fine[i - 1];
    const b = fine[i % fine.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const total = cum[fine.length];
  const N = Math.round(total / step);
  const out = [];
  let j = 0;
  for (let i = 0; i < N; i++) {
    const s = (i * total) / N;
    while (cum[j + 1] < s) j++;
    const a = fine[j];
    const b = fine[(j + 1) % fine.length];
    const t = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    out.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), zone: a.zone });
  }
  return out;
}

// moving average over a loop (window ±w samples), done with a running sum
function loopAvg(a, w) {
  const n = a.length;
  const out = new Float64Array(n);
  let sum = 0;
  for (let k = -w; k <= w; k++) sum += a[(k + n) % n];
  for (let i = 0; i < n; i++) {
    out[i] = sum / (2 * w + 1);
    sum += a[(i + w + 1) % n] - a[(i - w + n) % n];
  }
  return out;
}

function buildRoad() {
  const pts = sampleLoop(routePoints(), MT.step);
  // two light smoothing passes on the plan (irons out Catmull-Rom wobbles)
  for (let pass = 0; pass < 2; pass++) {
    const xs = loopAvg(pts.map((p) => p.x), 2);
    const zs = loopAvg(pts.map((p) => p.z), 2);
    pts.forEach((p, i) => {
      p.x = xs[i];
      p.z = zs[i];
    });
  }
  const n = pts.length;
  const x = new Float64Array(n);
  const z = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = pts[i].x;
    z[i] = pts[i].z;
  }
  // heights: the land along the road, smoothed, the slope capped (both ways round the loop)
  let h = new Float64Array(n);
  for (let i = 0; i < n; i++) h[i] = Math.max(MT.water + 3, natural0(x[i], z[i]));
  const maxD = MT.grade * MT.step;
  for (let it = 0; it < 6; it++) {
    h = loopAvg(h, 30);
    for (let k = 0; k < 2; k++) {
      for (let i = 1; i < n * 2; i++) {
        const a = h[(i - 1) % n];
        const b = i % n;
        h[b] = Math.max(a - maxD, Math.min(a + maxD, h[b]));
      }
      for (let i = n * 2 - 1; i > 0; i--) {
        const a = h[i % n];
        const b = (i - 1) % n;
        h[b] = Math.max(a - maxD, Math.min(a + maxD, h[b]));
      }
    }
  }
  h = loopAvg(h, 6);
  // tangents, distance along, curvature
  const tx = new Float64Array(n);
  const tz = new Float64Array(n);
  const s = new Float64Array(n);
  const curv = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n;
    const b = (i + 1) % n;
    const dx = x[b] - x[a];
    const dz = z[b] - z[a];
    const l = Math.hypot(dx, dz) || 1;
    tx[i] = dx / l;
    tz[i] = dz / l;
    s[i] = i * MT.step;
  }
  for (let i = 0; i < n; i++) {
    const a = (i - 4 + n) % n;
    const b = (i + 4) % n;
    // signed curvature (+ = turning left) from the tangent change over 16 m
    const cr = tx[a] * tz[b] - tz[a] * tx[b];
    curv[i] = -Math.asin(Math.max(-1, Math.min(1, cr))) / (8 * MT.step);
  }
  const zone = pts.map((p) => p.zone);
  return { n, x, z, h, tx, tz, s, curv, zone, length: n * MT.step };
}

export const ROAD = buildRoad();

// ---------- the land shaped to the road ----------
//  The road can't always follow the land (it may climb only MT.grade), so the
//  big differences are spread into the land round it: a smooth field D(x, z)
//  (25 m grid) = the weighted average of (road height − land) of the road
//  nearby, fading out 120 → 480 m from the road. The carving (below) only has
//  the small leftovers to do (rock cuts, banks).
const DG = 25;
const DN = Math.ceil((MT.edge * 2) / DG) + 1;
const shape = new Float32Array(DN * DN);
const rdist = new Float32Array(DN * DN); // ~distance to the road (m, coarse)
{
  const pts = [];
  for (let i = 0; i < ROAD.n; i += 8) pts.push([ROAD.x[i], ROAD.z[i], ROAD.h[i] - natural0(ROAD.x[i], ROAD.z[i])]);
  for (let gj = 0; gj < DN; gj++)
    for (let gi = 0; gi < DN; gi++) {
      const x = gi * DG - MT.edge;
      const z = gj * DG - MT.edge;
      let ws = 0;
      let ds = 0;
      let dmin = Infinity;
      for (const [px, pz, d] of pts) {
        const dx = px - x;
        const dz = pz - z;
        if (dx > 520 || dx < -520 || dz > 520 || dz < -520) continue;
        const r2 = dx * dx + dz * dz;
        if (r2 < dmin) dmin = r2;
        const w = Math.exp(-r2 / (150 * 150));
        ws += w;
        ds += w * d;
      }
      rdist[gj * DN + gi] = Math.sqrt(dmin);
      shape[gj * DN + gi] = ws > 1e-9 ? (ds / ws) * (1 - smooth(120, 480, Math.sqrt(dmin))) : 0;
    }
}
export function roadDistCoarse(x, z) {
  const i = Math.max(0, Math.min(DN - 1, Math.round((x + MT.edge) / DG)));
  const j = Math.max(0, Math.min(DN - 1, Math.round((z + MT.edge) / DG)));
  return rdist[j * DN + i];
}
function shapeAt(x, z) {
  const fx = Math.max(0, Math.min(DN - 1.001, (x + MT.edge) / DG));
  const fz = Math.max(0, Math.min(DN - 1.001, (z + MT.edge) / DG));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const v = fz - j;
  const a = shape[j * DN + i];
  const b = shape[j * DN + i + 1];
  const c = shape[(j + 1) * DN + i];
  const d = shape[(j + 1) * DN + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// the land (before the road is cut in): peaks + noise, shaped to the road, the lake, far mountains
export function natural(x, z) {
  return finish(x, z, base(x, z) + shapeAt(x, z));
}

// ---------- nearest-road lookups ----------
const RC = 32; // index cell (m)
const rIndex = new Map();
const rkey = (i, j) => i * 65536 + j;
for (let i = 0; i < ROAD.n; i++) {
  const k = rkey(Math.floor(ROAD.x[i] / RC), Math.floor(ROAD.z[i] / RC));
  if (!rIndex.has(k)) rIndex.set(k, []);
  rIndex.get(k).push(i);
}
// every separate stretch of road within r of (x, z): [{ i, t, d, side, h }]
//  i/t = the segment (i → i+1) and how far along it, d = distance from the centre line,
//  side = + left / − right of the road's direction, h = road height there
const runs = [];
const best = new Map();
export function roadsNear(x, z, r) {
  runs.length = 0;
  best.clear();
  const n = ROAD.n;
  const { x: X, z: Z, h: H } = ROAD;
  for (let ci = Math.floor((x - r) / RC); ci <= Math.floor((x + r) / RC); ci++)
    for (let cj = Math.floor((z - r) / RC); cj <= Math.floor((z + r) / RC); cj++) {
      const list = rIndex.get(rkey(ci, cj));
      if (!list) continue;
      for (const i of list) {
        const d2 = (X[i] - x) ** 2 + (Z[i] - z) ** 2;
        if (d2 > (r + MT.step) ** 2) continue;
        // group samples into stretches of ~120 m so each road leg counts once
        const g = Math.floor(i / 60);
        const cur = best.get(g);
        if (cur === undefined || d2 < (X[cur] - x) ** 2 + (Z[cur] - z) ** 2) best.set(g, i);
      }
    }
  // merge neighbouring groups (a leg split across a group edge)
  const cand = [...best.values()].sort((a, b) => a - b);
  const keep = [];
  for (const i of cand) {
    const last = keep[keep.length - 1];
    if (last !== undefined && i - last < 60) {
      const dl = (X[last] - x) ** 2 + (Z[last] - z) ** 2;
      const di = (X[i] - x) ** 2 + (Z[i] - z) ** 2;
      if (di < dl) keep[keep.length - 1] = i;
    } else keep.push(i);
  }
  if (keep.length > 1 && keep[0] + n - keep[keep.length - 1] < 60) {
    // (wraps round the loop's start)
    const a = keep[0];
    const b = keep[keep.length - 1];
    if ((X[a] - x) ** 2 + (Z[a] - z) ** 2 < (X[b] - x) ** 2 + (Z[b] - z) ** 2) keep.pop();
    else keep.shift();
  }
  for (const i0 of keep) {
    // refine: the closest point on the segments either side
    let bi = i0;
    let bt = 0;
    let bd = Infinity;
    for (let k = -2; k <= 1; k++) {
      const a = (i0 + k + n) % n;
      const b = (a + 1) % n;
      const sx = X[b] - X[a];
      const sz = Z[b] - Z[a];
      const l2 = sx * sx + sz * sz || 1;
      const t = Math.max(0, Math.min(1, ((x - X[a]) * sx + (z - Z[a]) * sz) / l2));
      const px = X[a] + sx * t;
      const pz = Z[a] + sz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < bd) {
        bd = d;
        bi = a;
        bt = t;
      }
    }
    if (bd > r) continue;
    const b = (bi + 1) % n;
    const sx = X[b] - X[bi];
    const sz = Z[b] - Z[bi];
    const side = sx * (z - Z[bi]) - sz * (x - X[bi]) < 0 ? 1 : -1; // (+ = left of travel)
    runs.push({ i: bi, t: bt, d: bd, side, h: H[bi] + (H[b] - H[bi]) * bt });
  }
  return runs;
}
// the closest point of road: { i, t, d, side, h } or null
export function nearestRoad(x, z, r = 60) {
  const rs = roadsNear(x, z, r);
  let b = null;
  for (const q of rs) if (!b || q.d < b.d) b = q;
  return b && { ...b };
}

// ---------- the carved land ----------
const pads = []; // flat spots under houses: { x, z, r, h }
const PC = 48;
const pIndex = new Map();
function addPad(p) {
  pads.push(p);
  const R = p.r + 6;
  for (let i = Math.floor((p.x - R) / PC); i <= Math.floor((p.x + R) / PC); i++)
    for (let j = Math.floor((p.z - R) / PC); j <= Math.floor((p.z + R) / PC); j++) {
      const k = rkey(i, j);
      if (!pIndex.has(k)) pIndex.set(k, []);
      pIndex.get(k).push(p);
    }
}
const REACH = 55; // how far the road shapes the land
// what the last carved() call found: the nearest road (d = metres from its centre line, i = sample)
export const LAST = { d: Infinity, i: -1 };
// the land with the road carved in (no pads)
export function carved(x, z) {
  const N = natural(x, z);
  const rs = roadsNear(x, z, REACH);
  LAST.d = Infinity;
  LAST.i = -1;
  for (const q of rs) if (q.d < LAST.d) {
    LAST.d = q.d;
    LAST.i = q.i;
  }
  if (!rs.length) return N;
  let wsum = 0;
  let tsum = 0;
  let wmax = 0;
  for (const q of rs) {
    const T = q.h - MT.sink;
    const dd = Math.max(0, q.d - MT.flat);
    const up = N - T; // land above the road → a cut; below → a fill
    const B = up > 0 ? Math.max(7, Math.min(40, up * 0.95)) : Math.max(9, Math.min(44, -up * 1.4)); // (cut banks ≈ 45°: steep enough to feel like a mountain, smooth enough for the 4 m land mesh)
    const w = 1 - smooth(0, B, dd);
    if (w <= 0) continue;
    const a = w / (dd + 1) ** 3;
    wsum += a;
    tsum += a * T;
    if (w > wmax) wmax = w;
  }
  if (wsum <= 0) return N;
  return lerp(N, tsum / wsum, wmax);
}
// the land as you see it: carved + flat pads under the houses
export function groundAt(x, z) {
  let h = carved(x, z);
  const list = pIndex.get(rkey(Math.floor(x / PC), Math.floor(z / PC)));
  if (list) for (const p of list) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r + 6) h = lerp(p.h, h, smooth(p.r, p.r + 6, d));
  }
  return h;
}

// the road surface height at (x, z) (the car view rides on this); off the road: the land
export function roadHeight(x, z) {
  const q = nearestRoad(x, z, MT.flat + 2);
  if (q && q.d < MT.wall + 1.5) return q.h;
  return groundAt(x, z);
}
// the road's slope under (x, z) as a 2D vector (dh/dx, dh/dz): gravity pulls the car down it
export function roadGrade(x, z) {
  const q = nearestRoad(x, z, MT.flat + 2);
  if (!q) return null;
  const n = ROAD.n;
  const a = q.i;
  const b = (a + 1) % n;
  const g = (ROAD.h[b] - ROAD.h[a]) / MT.step;
  return [g * ROAD.tx[a], g * ROAD.tz[a]];
}
// lean version for the physics (no allocation): writes the slope into out[0], out[1]
const gOut = [0, 0];
export function roadGradeInto(x, z, out = gOut) {
  const rs = roadsNear(x, z, MT.flat + 2);
  let b = null;
  for (const q of rs) if (!b || q.d < b.d) b = q;
  if (!b) {
    out[0] = out[1] = 0;
    return out;
  }
  const a = b.i;
  const n2 = (a + 1) % ROAD.n;
  const g = (ROAD.h[n2] - ROAD.h[a]) / MT.step;
  out[0] = g * ROAD.tx[a];
  out[1] = g * ROAD.tz[a];
  return out;
}

// ---------- seeded random ----------
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
const R = rng(20261220);
const rr = (a, b) => a + R() * (b - a);
const pick = (arr) => arr[Math.floor(R() * arr.length)];

// a point `off` m to the side of road sample i (side +1 = left of travel)
function sidePt(i, side, off) {
  return { x: ROAD.x[i] + side * off * ROAD.tz[i], z: ROAD.z[i] - side * off * ROAD.tx[i] };
}
// the angle (three.js rotation.y) that turns an item's +z toward the road from that side
const faceRoad = (i, side) => Math.atan2(-side * ROAD.tz[i], side * ROAD.tx[i]);

// ---------- solids: rails / walls on both sides ----------
//  One box every 3 samples (6 m) per side, inner face at MT.wall. look:
//  'rail' (steel guardrail, where the land drops away), 'cut' (concrete wall at
//  the foot of a rock cut), 'stone' (village stone wall). The renderer draws
//  each look exactly on its box.
function buildWalls() {
  const out = [];
  const n = ROAD.n;
  const T = 0.5; // thickness
  for (const side of [1, -1]) {
    for (let i = 0; i < n; i += 3) {
      const j = (i + 3) % n;
      const a = sidePt(i, side, MT.wall + T / 2);
      const b = sidePt(j, side, MT.wall + T / 2);
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      // land 16 m out: above the road = a cut, below = a drop
      const o = sidePt(i + 1, side, 16);
      const up = carved(o.x, o.z) - ROAD.h[(i + 1) % n];
      const zone = ZONES[ROAD.zone[i]].look;
      const look = zone === 'village' ? 'stone' : up > 2.5 ? 'cut' : 'rail';
      out.push({ type: 'box', x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, hx: len / 2 + 0.35, hz: T / 2, rot: Math.atan2(-dz, dx), kind: 'rail', look, side, i });
    }
  }
  return out;
}
export const WALLS = buildWalls();

// ---------- the scenery (no hitboxes: it all stands outside the walls) ----------
//  item: { k: kind, x, z, y, a (rotation.y), …kind's own sizes }
export const DECOR = [];
export const LIGHTS = []; // night lights { x, y, z, c: [r, g, b], r: reach }
const DC = 24;
const dIndex = new Map();
function freeAt(x, z, rad) {
  for (let i = Math.floor((x - rad - 12) / DC); i <= Math.floor((x + rad + 12) / DC); i++)
    for (let j = Math.floor((z - rad - 12) / DC); j <= Math.floor((z + rad + 12) / DC); j++) {
      const l = dIndex.get(rkey(i, j));
      if (l) for (const q of l) if (Math.hypot(q.x - x, q.z - z) < q.rad + rad) return false;
    }
  return true;
}
function mark(x, z, rad) {
  const k = rkey(Math.floor(x / DC), Math.floor(z / DC));
  if (!dIndex.has(k)) dIndex.set(k, []);
  dIndex.get(k).push({ x, z, rad });
}
// every road leg is at least `min` m away (+ the item's radius)
function roadClear(x, z, rad, min) {
  for (const q of roadsNear(x, z, min + rad + 4)) if (q.d < min + rad) return false;
  return true;
}
// steepest drop across a footprint (m)
function bumpy(x, z, rad) {
  const c = carved(x, z);
  let m = 0;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    m = Math.max(m, Math.abs(carved(x + Math.cos(a) * rad, z + Math.sin(a) * rad) - c));
  }
  return m;
}
// put a building down: needs space, clear of every road, not too steep; flattens a pad
function building(it, rad, { min = MT.flat + 1, slope = 4.5, pad = true } = {}) {
  if (!freeAt(it.x, it.z, rad + 1.5) || !roadClear(it.x, it.z, rad, min)) return null;
  if (Math.abs(it.x) > MT.half - 40 || Math.abs(it.z) > MT.half - 40) return null;
  const c = carved(it.x, it.z);
  if (c < MT.water + 1.2) return null;
  if (bumpy(it.x, it.z, rad) > slope) return null;
  it.y = c;
  if (pad) addPad({ x: it.x, z: it.z, r: rad + 0.5, h: c });
  mark(it.x, it.z, rad + 1.5);
  DECOR.push(it);
  return it;
}
// a small thing by the road (pole, lamp, sign…): only needs to be outside every wall
function small(it, rad = 0.6) {
  if (!roadClear(it.x, it.z, rad, MT.wall + 0.45) || !freeAt(it.x, it.z, rad)) return null;
  it.y = null; // (set after the pads are in: groundAt)
  mark(it.x, it.z, rad);
  DECOR.push(it);
  return it;
}
const light = (x, y, z, hex, r) => LIGHTS.push({ x, y, z, c: [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255], r });

const ROOF = ['#5a6270', '#3f4a5c', '#6b3a32', '#2f3b33', '#7a6650', '#4b4f5e', '#8a4a2e'];
const WALLC = ['#d9d2c3', '#c8b89c', '#b49a7a', '#e6e0d4', '#9c8466', '#c9c4b8', '#a8b0a0', '#d8c7a8'];
// a house beside road sample i (side ±1), `back` m behind the flat verge
function houseAt(i, side, back, opts = {}) {
  const w = opts.w ?? rr(6.5, 10);
  const d = opts.d ?? rr(5.5, 8);
  const p = sidePt(i, side, MT.flat + 1.2 + Math.hypot(w, d) / 2 + back);
  return house(p.x, p.z, faceRoad(i, side) + (opts.turn ?? rr(-0.1, 0.1)), { ...opts, w, d });
}
function house(x, z, a, opts = {}) {
  const w = opts.w ?? rr(6.5, 10);
  const d = opts.d ?? rr(5.5, 8);
  const it = { k: opts.k || 'house', x, z, a, w, d, fl: opts.fl ?? (R() < 0.35 ? 2 : 1), roof: opts.roof ?? (R() < 0.6 ? 0 : 1), rc: opts.rc ?? pick(ROOF), wc: opts.wc ?? pick(WALLC), lit: R() < 0.6, v: Math.floor(R() * 1000) };
  return building(it, Math.hypot(w, d) / 2 + 0.6, opts);
}

function zoneRuns() {
  const out = [];
  let cur = null;
  for (let i = 0; i < ROAD.n; i++) {
    if (!cur || cur.zone !== ROAD.zone[i]) {
      cur = { zone: ROAD.zone[i], i0: i, i1: i };
      out.push(cur);
    } else cur.i1 = i;
  }
  return out;
}
export const STRETCHES = zoneRuns();

function buildDecor() {
  const n = ROAD.n;
  // 1) set pieces first (they need the most room)
  const at = (zone, f) => {
    const r = STRETCHES.find((q) => q.zone === zone);
    return Math.round(r.i0 + (r.i1 - r.i0) * f);
  };
  // fuel stop in Hayate Village (left side), a shrine across the road
  {
    const i = at('village', 0.55);
    const p = sidePt(i, 1, MT.flat + 17);
    building({ k: 'gas', x: p.x, z: p.z, a: faceRoad(i, 1) }, 15, { slope: 6 });
    const q = sidePt(i + 30, -1, MT.flat + 13);
    const hall = building({ k: 'shrine', x: q.x, z: q.z, a: faceRoad(i + 30, -1) }, 9, { slope: 6 });
    if (hall) {
      const t = sidePt(i + 30, -1, MT.wall + 3.4);
      small({ k: 'torii', x: t.x, z: t.z, a: faceRoad(i + 30, -1) }, 2.4);
    }
  }
  // the summit lookout + rest house + radio masts
  {
    const r = STRETCHES.filter((q) => q.zone === 'summit').pop();
    let topI = r.i0;
    for (let i = r.i0; i <= r.i1; i++) if (ROAD.h[i] > ROAD.h[topI]) topI = i;
    for (const [f, side, k, off, rad] of [[0, 1, 'lookout', 22, 12], [0, -1, 'rest', 22, 11], [-60, 1, 'mast', 30, 4], [70, -1, 'mast', 34, 4], [-25, -1, 'parking', 26, 13]]) {
      for (let tries = 0; tries < 12; tries++) {
        const i = (topI + f + tries * 7 * (tries % 2 ? 1 : -1) + n) % n;
        const p = sidePt(i, side, off + tries);
        if (building({ k, x: p.x, z: p.z, a: faceRoad(i, side) }, rad, { slope: 9 })) break;
      }
    }
  }
  // wind turbines out along the ridge
  {
    const r = STRETCHES.find((q) => q.zone === 'ridge');
    for (let k = 0; k < 6; k++) {
      const i = Math.round(r.i0 + ((r.i1 - r.i0) * (k + 0.5)) / 6);
      const p = sidePt(i, k % 2 ? 1 : -1, rr(70, 130));
      building({ k: 'turbine', x: p.x, z: p.z, a: rr(0, 6.28) }, 5, { slope: 12, pad: false });
    }
  }
  // the lake: pier, boathouse, boats
  {
    const i = at('lake', 0.6);
    // the lakeside of the road = the side closer to the lake
    const l = sidePt(i, 1, 30);
    const side = Math.hypot(l.x - LAKE.x, l.z - LAKE.z) < Math.hypot(sidePt(i, -1, 30).x - LAKE.x, sidePt(i, -1, 30).z - LAKE.z) ? 1 : -1;
    // walk out toward the lake until the water starts
    for (let off = 14; off < 200; off += 2) {
      const p = sidePt(i, side, off);
      if (carved(p.x, p.z) < MT.water + 0.3) {
        const ang = Math.atan2(LAKE.x - p.x, LAKE.z - p.z);
        DECOR.push({ k: 'pier', x: p.x, z: p.z, y: MT.water, a: ang, len: 34 });
        for (let b = 0; b < 3; b++) DECOR.push({ k: 'boat', x: p.x + Math.sin(ang) * (12 + b * 7) + Math.cos(ang) * 4.5, z: p.z + Math.cos(ang) * (12 + b * 7) - Math.sin(ang) * 4.5, y: MT.water, a: ang + rr(-0.3, 0.3), v: b });
        light(p.x + Math.sin(ang) * 33, MT.water + 3, p.z + Math.cos(ang) * 33, '#ffcc88', 14);
        houseAt(i + 25, side, 2, { k: 'boathouse', w: 9, d: 7, fl: 1, roof: 0, rc: '#3f4a5c', wc: '#9c8466', slope: 6 });
        break;
      }
    }
  }
  // the old mill: a water wheel house by a stream
  {
    const i = at('mill', 0.35);
    houseAt(i, -1, 3, { k: 'mill', w: 10, d: 8, fl: 2, roof: 0, rc: '#6b3a32', wc: '#9c8466', slope: 6 });
  }

  // 2) along the road, stretch by stretch
  const VILLAGE = new Set(['village', 'mill']);
  let pole = 0;
  let line = 0;
  let lastPole = -1e9;
  for (let i = 0; i < n; i++) {
    const zone = ROAD.zone[i];
    const look = ZONES[zone].look;
    const s = i * MT.step;
    const vil = VILLAGE.has(zone);
    // houses: dense in villages, farms in the fields / terraces, the odd cabin in the forest
    const every = vil ? 9 : look === 'fields' ? 70 : look === 'terraces' ? 60 : look === 'lake' ? 45 : look === 'forest' ? 140 : 0;
    if (every && i % every === 0) {
      for (const side of [1, -1]) {
        if (!vil && R() < 0.45) continue;
        const back = vil ? rr(0, 3) : rr(4, 28);
        const opts = look === 'forest' ? { k: 'cabin', w: rr(5, 7), d: rr(4.5, 6), fl: 1, wc: '#7a5a3c', rc: '#3b3530' } : vil && R() < 0.2 ? { k: 'shop', fl: R() < 0.5 ? 2 : 1, roof: 2 } : {};
        const h = houseAt(i, side, back, opts);
        if (!h) continue;
        const off = Math.hypot(h.x - ROAD.x[i], h.z - ROAD.z[i]);
        if (h.lit && R() < 0.5) {
          const pl = sidePt(i, side, off - h.d / 2 - 0.6);
          light(pl.x, null, pl.z, '#ffb870', 9);
        }
        // a second row behind in the villages
        if (vil && R() < 0.65) houseAt(i + Math.round(rr(-3, 3)), side, back + rr(11, 16), { turn: rr(-0.3, 0.3) });
        if (look === 'fields' && R() < 0.7) {
          const b = sidePt(i + 6, side, off + rr(4, 9));
          building({ k: R() < 0.5 ? 'barn' : 'shed', x: b.x, z: b.z, a: faceRoad(i, side) + rr(-0.4, 0.4), w: rr(6, 9), d: rr(5, 7), rc: pick(ROOF), wc: pick(['#7a4a32', '#8a6a4a', '#6a5a4a']) }, 5.5);
        }
        // village extras by the front door
        if (vil) {
          const v = sidePt(i + 3, side, MT.wall + 1.5);
          if (R() < 0.22 && small({ k: 'vend', x: v.x, z: v.z, a: faceRoad(i, side), v: Math.floor(R() * 4) }, 0.95)) light(v.x, ROAD.h[i] + 1.2, v.z, '#cfe8ff', 6);
          else if (R() < 0.15) small({ k: 'pot', x: v.x, z: v.z, a: 0 }, 0.7);
          else if (R() < 0.12) small({ k: 'mailbox', x: v.x, z: v.z, a: faceRoad(i, side) }, 0.5);
        }
      }
    }
    // rice paddies / tea rows on the flats
    if ((look === 'fields' && i % 18 === 0) || (look === 'terraces' && i % 12 === 0)) {
      for (const side of [1, -1]) {
        if (R() < 0.35) continue;
        const w = look === 'fields' ? rr(18, 30) : rr(14, 22);
        const d = look === 'fields' ? rr(14, 22) : rr(6, 9);
        const p = sidePt(i, side, MT.flat + d / 2 + rr(4, 30));
        building({ k: look === 'fields' ? 'paddy' : 'tea', x: p.x, z: p.z, a: faceRoad(i, side), w, d }, Math.hypot(w, d) / 2, { slope: look === 'fields' ? 3 : 5 });
      }
    }
    // utility poles with wires (one side, swapping now and then)
    const poleGap = vil ? 30 : 44;
    if (look !== 'summit' && look !== 'ridge' && s - lastPole >= poleGap) {
      const side = Math.floor(s / 900) % 2 ? 1 : -1;
      const p = sidePt(i, side, MT.wall + 1.6);
      if (small({ k: 'pole', x: p.x, z: p.z, a: faceRoad(i, side), line, n: pole++ }, 0.5)) lastPole = s;
      else line++; // (a gap: start a new wire line)
    }
    if (look === 'summit' || look === 'ridge') line++;
    // street lamps in the villages, by the lake and at the summit
    if ((vil || look === 'lake' || (look === 'summit' && ROAD.h[i] > 330)) && i % 16 === 8) {
      const side = (i / 16) % 2 < 1 ? 1 : -1;
      const p = sidePt(i, side, MT.wall + 1);
      if (small({ k: 'lamp', x: p.x, z: p.z, a: faceRoad(i, side) }, 0.5)) {
        const q = sidePt(i, side, MT.wall - 1.2);
        light(q.x, ROAD.h[i] + 6.4, q.z, vil ? '#ffc27a' : '#e8eeff', 22);
      }
    }
    // stone lanterns + jizo statues + log piles in the forests
    if (look === 'forest' && i % 37 === 0 && R() < 0.5) {
      const side = R() < 0.5 ? 1 : -1;
      const p = sidePt(i, side, MT.wall + rr(1.2, 3.2));
      small({ k: R() < 0.5 ? 'tlant' : R() < 0.5 ? 'jizo' : 'logs', x: p.x, z: p.z, a: faceRoad(i, side) }, 1.2);
    }
    // haystacks + scarecrows in the fields
    if (look === 'fields' && i % 23 === 0 && R() < 0.5) {
      const side = R() < 0.5 ? 1 : -1;
      const p = sidePt(i, side, rr(11, 24));
      small({ k: R() < 0.7 ? 'hay' : 'scare', x: p.x, z: p.z, a: rr(0, 6.28) }, 1.4);
    }
    // benches + reeds by the lake
    if (look === 'lake' && i % 21 === 0) {
      const side = R() < 0.5 ? 1 : -1;
      const p = sidePt(i, side, MT.wall + 1.5);
      small({ k: 'bench', x: p.x, z: p.z, a: faceRoad(i, side) + Math.PI }, 1);
    }
    // km posts every 500 m
    if (i % 250 === 0) {
      const p = sidePt(i, 1, MT.wall + 1);
      small({ k: 'km', x: p.x, z: p.z, a: faceRoad(i, 1), km: s / 1000 }, 0.4);
    }
  }
  // 3) corner furniture: chevrons round the outside of tight bends, a mirror at each hairpin apex
  for (let i = 0; i < n; i++) {
    const c = ROAD.curv[i];
    const k = Math.abs(c);
    if (k < 1 / 45) continue;
    const side = c > 0 ? -1 : 1; // (outside of a left turn = right)
    if (i % 5 === 0) {
      const p = sidePt(i, side, MT.wall + 1);
      small({ k: 'chev', x: p.x, z: p.z, a: faceRoad(i, side), dir: c > 0 ? 1 : -1 }, 0.4);
    }
    const isPeak = k >= Math.abs(ROAD.curv[(i - 1 + n) % n]) && k >= Math.abs(ROAD.curv[(i + 1) % n]) && k > 1 / 32;
    if (isPeak) {
      const p = sidePt(i, side, MT.wall + 1.6);
      small({ k: 'mirror', x: p.x, z: p.z, a: faceRoad(i, side) }, 0.6);
    }
  }
  // 4) zone welcome boards at the start of each stretch
  for (const r of STRETCHES) {
    const i = (r.i0 + 6) % n;
    const p = sidePt(i, -1, MT.wall + 1.4);
    small({ k: 'board', x: p.x, z: p.z, a: faceRoad(i, -1), zone: r.zone }, 1.5);
  }
  // 5) heights for the small things (on the finished land, pads included)
  for (const it of DECOR) if (it.y == null) it.y = groundAt(it.x, it.z);
  for (const L of LIGHTS) if (L.y == null) L.y = groundAt(L.x, L.z) + 2.6;
}
buildDecor();

// ---------- trees + rocks (instanced by the renderer) ----------
//  TREES: Float32Array of [x, y, z, scale, rotation, kind] — kinds:
//  0 cedar, 1 pine, 2 broadleaf, 3 cherry, 4 bamboo, 5 maple (red), 6 rock
export const TREE_KINDS = ['cedar', 'pine', 'broad', 'cherry', 'bamboo', 'maple', 'rock'];
function zoneNear(x, z, rd) {
  const q = nearestRoad(x, z, Math.min(340, rd + 30));
  return q ? ROAD.zone[q.i] : null;
}
function buildTrees() {
  const out = [];
  const G = 8.5;
  const R2 = rng(77);
  for (let gz = -MT.half; gz < MT.half; gz += G)
    for (let gx = -MT.half; gx < MT.half; gx += G) {
      const x = gx + R2() * G;
      const z = gz + R2() * G;
      const rd = roadDistCoarse(x, z);
      if (rd > 330) continue;
      const pick = R2();
      // forest density: thick along the valleys and the west side, thin up high and in the villages
      const zone = zoneNear(x, z, rd) || 'cedar';
      const look = ZONES[zone].look;
      let dens = { forest: 0.55, village: 0.08, fields: 0.07, cliff: 0.3, summit: 0.05, ridge: 0.05, terraces: 0.1, lake: 0.16 }[look] ?? 0.3;
      dens *= 0.55 + 0.9 * Math.max(0, fbm(x / 160, z / 160, 3, 41) + 0.35);
      dens *= Math.min(1, 0.35 + rd / 70); // (fewer right by the road: the view stays open)
      const rock = R2();
      if (pick > dens && rock > 0.012 + (look === 'cliff' || look === 'ridge' || look === 'summit' ? 0.03 : 0)) continue;
      const q = roadsNear(x, z, MT.flat + 4);
      let ok = true;
      for (const r of q) if (r.d < MT.flat - 0.5) ok = false;
      if (!ok || !freeAt(x, z, 1.2)) continue;
      const y = groundAt(x, z);
      if (y < MT.water + 0.6) continue;
      const sl = Math.abs(groundAt(x + 2, z) - y) + Math.abs(groundAt(x, z + 2) - y);
      const isRock = pick > dens;
      if (!isRock && sl > 2.6) continue; // (too steep: bare rock)
      let kind;
      if (isRock) kind = 6;
      else if (y > 330) kind = R2() < 0.75 ? 1 : 0;
      else if (look === 'village' || look === 'lake') kind = R2() < 0.3 ? 3 : R2() < 0.3 ? 4 : R2() < 0.5 ? 2 : 5;
      else if (look === 'fields' || look === 'terraces') kind = R2() < 0.5 ? 2 : R2() < 0.4 ? 4 : R2() < 0.5 ? 0 : 5;
      else kind = R2() < 0.6 ? 0 : R2() < 0.4 ? 1 : R2() < 0.6 ? 2 : 5;
      const sc = isRock ? 0.6 + R2() * 1.8 : 0.75 + R2() * 0.55;
      out.push(x, isRock ? y - 0.3 * sc : y, z, sc, R2() * 6.283, kind);
    }
  return new Float32Array(out);
}
export const TREES = buildTrees();

// ---------- where am I? / safe spots ----------
export function mountainWhere(x, z) {
  const q = nearestRoad(x, z, 400);
  const zone = q ? ROAD.zone[q.i] : 'cedar';
  const Z = ZONES[zone];
  let street = '';
  if (q) {
    const h = Math.round(q.h);
    street = `${(q.i * MT.step / 1000).toFixed(1)} km · ${h} m up`;
  }
  return { district: zone, name: Z.name, color: Z.color, street };
}
// the middle of the road near (x, z), facing along it (the way closest to h)
export function mountainSpot(x, z, h = 0, r = 3.5) {
  let q = nearestRoad(x, z, 120);
  let i;
  if (q) i = q.i;
  else {
    let bd = Infinity;
    for (let k = 0; k < ROAD.n; k++) {
      const d = (ROAD.x[k] - x) ** 2 + (ROAD.z[k] - z) ** 2;
      if (d < bd) {
        bd = d;
        i = k;
      }
    }
  }
  const fwd = Math.atan2(ROAD.tx[i], ROAD.tz[i]);
  const d = (a) => Math.abs(Math.atan2(Math.sin(a - h), Math.cos(a - h)));
  return { x: ROAD.x[i], z: ROAD.z[i], h: d(fwd) <= d(fwd + Math.PI) ? fwd : fwd + Math.PI };
}

// landmarks for the map
function MARKS() {
  const out = [{ id: 'peak', name: 'Mt. Hayate', icon: '▲', x: PEAKS[0].x, z: PEAKS[0].z }, { id: 'lake', name: 'Lake Kagami', icon: '≈', x: LAKE.x, z: LAKE.z }];
  const at = { shrine: ['⛩', 'Shrine'], lookout: ['◎', 'Summit lookout'], mill: ['✦', 'Old mill'] };
  for (const d of DECOR) if (at[d.k] && !out.some((m) => m.id === d.k)) out.push({ id: d.k, icon: at[d.k][0], name: at[d.k][1], x: d.x, z: d.z });
  return out;
}

// ---------- the track object (same shape as Neon Bay's) ----------
export function buildMountain() {
  const spawnI = 12;
  return makeTrack(WALLS, [], {
    mountain: true,
    name: 'Mt. Hayate',
    spawn: { x: ROAD.x[spawnI], z: ROAD.z[spawnI], h: Math.atan2(ROAD.tx[spawnI], ROAD.tz[spawnI]) },
    road: ROAD,
    zones: ZONES,
    water: MT.water,
    marks: MARKS(),
    decor: DECOR,
    trees: TREES,
    lights: LIGHTS,
    heightFn: roadHeight,
    groundFn: groundAt,
    whereFn: mountainWhere,
    spotFn: mountainSpot,
    gradeFn: roadGradeInto,
  });
}
