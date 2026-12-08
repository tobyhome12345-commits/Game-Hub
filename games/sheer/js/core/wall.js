// =============================================================
//  THE SHEER — the endless cliff, made by code
// =============================================================
//  The wall goes on forever in every direction. Every spot on it is
//  worked out from seeded noise, so it's the same wall for everyone
//  and it never needs to be stored.
//
//  rockAt(x, y) -> what kind of rock is there:
//    SMOOTH  polished slab, can't be climbed
//    ROUGH   normal climbing rock
//    CRACK   a crack line: fast climbing, even right through a slab
//    MOSS    wet, mossy rock: eats your grip
//    LOOSE   crumbles a moment after you grab it
//
//  fields(x, y) gives the raw numbers (the tile painter in
//  render/wallWorker.js uses them to draw the rock).
//
//  Ledges, glints and waterfalls come in grid cells, worked out from
//  the cell number, so far-away ones don't cost anything.
//
//  DOM-free (Node tests run it).
// =============================================================

import { simplex2, fbm, hash2, mulberry32, clamp, lerp, smoothstep } from './noise.js';
import { ZONES, DECKS, LADDERS, WATERFALLS } from './places.js';

export const ROCK = { NONE: -1, SMOOTH: 0, ROUGH: 1, CRACK: 2, MOSS: 3, LOOSE: 4, LADDER: 5 };
export const ROCK_NAME = ['smooth', 'rough', 'crack', 'moss', 'loose', 'ladder'];

export const SEED = 7313;
export const SLAB_T = 0.16; // slab value above this = smooth slab
export const CRACK_W = 0.052; // |crack value| below this = crack
export const WET_T = 0.44; // wet value above this = moss
export const CLOUDSEA = -420; // the top of the Cloudsea (Chapter 1 floor)

// ---------- zones ----------
const ZK = { safe: 0, route: 1, slab: 2, wet: 3, shed: 4, wind: 5 };
const zones = ZONES.map((z) => ({ ...z, k: ZK[z.kind] }));

// how much a point is inside a zone box (0 outside .. 1 inside), fading over z.f metres
function zoneW(z, x, y) {
  const f = z.f;
  if (x < z.x0 - f || x > z.x1 + f || y < z.y0 - f || y > z.y1 + f) return 0;
  const dx = Math.max(z.x0 - x, x - z.x1, 0);
  const dy = Math.max(z.y0 - y, y - z.y1, 0);
  const d = Math.hypot(dx, dy);
  return d >= f ? 0 : 1 - smoothstep(0, f, d);
}

// zone weights at a point (max per kind)
const ZW = { safe: 0, route: 0, slab: 0, wet: 0, shed: 0, wind: 0 };
export function zoneWeights(x, y, o = ZW) {
  o.safe = o.route = o.slab = o.wet = o.shed = o.wind = 0;
  for (const z of zones) {
    const w = zoneW(z, x, y);
    if (w > o[z.kind]) o[z.kind] = w;
  }
  return o;
}

// ---------- waterfalls (hand-made + one now and then along the wall) ----------
const FALL_BAND = 170;
const fallCache = new Map();
function bandFall(k) {
  let f = fallCache.get(k);
  if (f !== undefined) return f;
  const h = hash2(k, 0, SEED + 41);
  f = null;
  if (h < 0.42) {
    const r = mulberry32(Math.floor(h * 1e9));
    const x = k * FALL_BAND + 20 + r() * (FALL_BAND - 40);
    const top = -260 + r() * 640;
    const len = 50 + r() * 170;
    f = { x, y0: top - len, y1: top, w: 1.2 + r() * 1.4 };
    // keep them out of the villages and the Glass Mile
    for (const z of zones) {
      if ((z.kind === 'safe' || z.kind === 'slab') && x > z.x0 - 10 && x < z.x1 + 10 && f.y1 > z.y0 - 10 && f.y0 < z.y1 + 10) f = null;
      if (!f) break;
    }
  }
  fallCache.set(k, f);
  return f;
}

export function waterfallsNear(x0, x1, out = []) {
  out.length = 0;
  for (const f of WATERFALLS) if (f.x > x0 - 4 && f.x < x1 + 4) out.push(f);
  const k0 = Math.floor((x0 - 4) / FALL_BAND);
  const k1 = Math.floor((x1 + 4) / FALL_BAND);
  for (let k = k0; k <= k1; k++) {
    const f = bandFall(k);
    if (f && f.x > x0 - 4 && f.x < x1 + 4) out.push(f);
  }
  return out;
}

// how wet a point is from a nearby waterfall (0..1)
const tmpFalls = [];
function fallWet(x, y) {
  waterfallsNear(x - 4, x + 4, tmpFalls);
  let w = 0;
  for (const f of tmpFalls) {
    if (y < f.y0 - 6 || y > f.y1 + 1) continue;
    const d = Math.abs(x - f.x) - f.w * 0.5;
    const v = 1 - clamp(d / 3.2, 0, 1);
    const fade = smoothstep(f.y0 - 6, f.y0 + 4, y);
    w = Math.max(w, v * fade);
  }
  return w;
}

// ---------- the rock fields ----------
const S = SEED;
const F = { sv: 0, cr: 0, cm: 0, wet: 0, lo: 0, safe: 0, slab: 0, wx: 0, wy: 0 };

// raw numbers for a point. (The painter needs the same numbers, so keep this the one place they're made.)
export function fields(x, y, o = F) {
  const z = zoneWeights(x, y);
  // bend space a little so slabs and cracks aren't grid-shaped
  const wx = x + 9 * simplex2(x * 0.021, y * 0.021, S + 1);
  const wy = y + 9 * simplex2(x * 0.021 + 31.7, y * 0.021 - 11.3, S + 2);
  // slabs: big smooth patches
  let sv = fbm(wx / 30, wy / 22, S + 3, 3);
  sv -= 0.3 * z.route;
  sv = lerp(sv, -0.9, z.safe);
  sv = lerp(sv, 1, z.slab);
  // cracks: long, mostly up-and-down lines (zero lines of a stretched noise)
  const jag = simplex2(x / 1.7, y / 1.7, S + 6) * 0.045;
  const cr = simplex2(wx / 11 + jag, wy / 30, S + 5);
  let cm = simplex2(x / 26, y / 34, S + 7) + 0.12;
  cm = cm - 2 * z.slab;
  // wet rock: more of it low down, less up high, lots by waterfalls
  let wet = fbm(x / 28, y / 28, S + 8, 2) * 0.5;
  wet += clamp((-y - 30) / 220, 0, 0.45) - clamp((y - 90) / 300, 0, 0.3);
  wet += z.wet * 0.42 + fallWet(x, y) * 0.8;
  wet -= z.safe * 0.9;
  // loose rock: small patches inside "crumbly" regions (more in the Shedding)
  const region = simplex2(x / 70, y / 70, S + 10) + z.shed * 0.6;
  let lo = simplex2(x / 4.2, y / 4.2, S + 9) - (0.62 - 0.28 * clamp(region, 0, 1));
  if (region < 0.15) lo = -1;
  lo -= (z.safe + z.route * 0.6 + z.slab) * 2;
  o.sv = sv;
  o.cr = cr;
  o.cm = cm;
  o.wet = wet;
  o.lo = lo;
  o.safe = z.safe;
  o.slab = z.slab;
  o.wx = wx;
  o.wy = wy;
  return o;
}

export function classify(f) {
  const crack = Math.abs(f.cr) < CRACK_W && f.cm > 0;
  if (f.sv > SLAB_T) return crack ? ROCK.CRACK : ROCK.SMOOTH;
  if (crack) return ROCK.CRACK;
  if (f.lo > 0) return ROCK.LOOSE;
  if (f.wet > WET_T) return ROCK.MOSS;
  return ROCK.ROUGH;
}

export function rockAt(x, y) {
  if (y < CLOUDSEA) return ROCK.SMOOTH;
  return classify(fields(x, y));
}

export const climbableType = (t) => t > 0;

// ---------- ladders ----------
export function ladderAt(x, y) {
  for (const l of LADDERS) if (Math.abs(x - l.x) < 0.42 && y > l.y0 - 0.2 && y < l.y1 + 1.1) return l;
  return null;
}

// ---------- ledges ----------
//  Each grid cell (CW x CH metres) gets 0-2 natural rock ledges.
export const CW = 20;
export const CH = 8.5;
const ledgeCache = new Map();

function cellLedges(i, j) {
  const key = i + ',' + j;
  let list = ledgeCache.get(key);
  if (list) return list;
  if (ledgeCache.size > 6000) ledgeCache.clear();
  list = [];
  const r = mulberry32(Math.floor(hash2(i, j, S + 11) * 4294967295));
  const roll = r();
  const n = roll < 0.3 ? 0 : roll < 0.86 ? 1 : 2;
  for (let k = 0; k < n; k++) {
    const len = 1.6 + 5.4 * r() * r() + r() * 0.8;
    const x0 = i * CW + 0.5 + r() * (CW - len - 1);
    const y = j * CH + 1 + (k === 0 ? r() * (CH * 0.45) : CH * 0.55 + r() * (CH * 0.35));
    if (y < CLOUDSEA + 2) continue;
    const zx = x0 + len / 2;
    const z = zoneWeights(zx, y);
    if (z.safe > 0.05 || z.slab > 0.5) continue;
    list.push({ id: 'L' + key + ',' + k, x0, x1: x0 + len, y, kind: 'rock', seed: Math.floor(r() * 1e6) });
  }
  ledgeCache.set(key, list);
  return list;
}

const decks = DECKS.map((d) => ({ ...d, seed: Math.floor(hash2(Math.round(d.x0 * 10), Math.round(d.y * 10), 5) * 1e6) }));
export const allDecks = decks;

// every ledge + deck touching the box
export function ledgesIn(x0, y0, x1, y1, out = []) {
  out.length = 0;
  for (const d of decks) if (d.x1 > x0 && d.x0 < x1 && d.y > y0 && d.y < y1) out.push(d);
  const i0 = Math.floor((x0 - 8) / CW);
  const i1 = Math.floor(x1 / CW);
  const j0 = Math.floor(y0 / CH);
  const j1 = Math.floor(y1 / CH);
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      for (const l of cellLedges(i, j)) if (l.x1 > x0 && l.x0 < x1 && l.y > y0 && l.y < y1) out.push(l);
    }
  }
  return out;
}

// ---------- glints (shiny crystals = money) ----------
export const GW = 13;
export const GH = 11;
const glintCache = new Map();

function cellGlint(i, j) {
  const key = i + ',' + j;
  if (glintCache.has(key)) return glintCache.get(key);
  if (glintCache.size > 8000) glintCache.clear();
  let g = null;
  const h = hash2(i, j, S + 21);
  if (h < 0.42) {
    const r = mulberry32(Math.floor(h * 1e9) + 7);
    const x = i * GW + 1 + r() * (GW - 2);
    const y = j * GH + 1 + r() * (GH - 2);
    const z = zoneWeights(x, y);
    if (z.safe < 0.2 && y > CLOUDSEA + 4) {
      const t = rockAt(x, y);
      // harder spots are worth more
      const v = t === ROCK.SMOOTH ? 4 : t === ROCK.LOOSE || t === ROCK.MOSS ? 2 : r() < 0.15 ? 2 : 1;
      g = { id: 'g' + key, x, y, v };
    }
  }
  glintCache.set(key, g);
  return g;
}

export function glintsIn(x0, y0, x1, y1, out = []) {
  out.length = 0;
  for (let i = Math.floor(x0 / GW); i <= Math.floor(x1 / GW); i++) {
    for (let j = Math.floor(y0 / GH); j <= Math.floor(y1 / GH); j++) {
      const g = cellGlint(i, j);
      if (g && g.x > x0 && g.x < x1 && g.y > y0 && g.y < y1) out.push(g);
    }
  }
  return out;
}

// ---------- the colour of the rock at a height (shared by the painter and the map) ----------
//  [altitude, r, g, b]
export const STRATA = [
  [-420, 88, 102, 92],
  [-220, 112, 112, 90],
  [-70, 146, 122, 92],
  [40, 184, 140, 104],
  [180, 182, 160, 142],
  [380, 170, 176, 186],
  [700, 196, 204, 214],
];

export function rockColor(y, out) {
  let a = STRATA[0];
  let b = STRATA[STRATA.length - 1];
  if (y <= a[0]) b = a;
  else if (y >= b[0]) a = b;
  else {
    for (let i = 0; i < STRATA.length - 1; i++) {
      if (y >= STRATA[i][0] && y < STRATA[i + 1][0]) {
        a = STRATA[i];
        b = STRATA[i + 1];
        break;
      }
    }
  }
  const t = a === b ? 0 : (y - a[0]) / (b[0] - a[0]);
  out[0] = lerp(a[1], b[1], t);
  out[1] = lerp(a[2], b[2], t);
  out[2] = lerp(a[3], b[3], t);
  return out;
}
