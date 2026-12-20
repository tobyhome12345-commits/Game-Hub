// =============================================================
//  ROAD SURFACE — wet or dry, and where the puddles are (no DOM)
// =============================================================
//  The neon night is rainy: the whole road is wet (less grip, longer
//  slides, longer braking) and the puddles you SEE are real: they drag
//  at the tyres (one side in water = the car pulls that way) and at
//  speed the tyres float on them (aquaplaning). The sunny day is dry.
//
//  puddleAt(x, z) is the same function as `puddleAt` in
//  render/worldMat.js (keep them in step!), with a hash that gives the
//  same numbers on the GPU (32-bit floats) and here (64-bit).
//  All the feel numbers are in ROAD.
// =============================================================

export const ROAD = {
  wetMu: 0.84, // grip on wet tarmac (× dry) at full wetness
  wetSlide: 0.95, // ...and a sliding tyre loses this much more of it (slides run longer, catch later)
  puddle: 0.82, // grip in standing water (× wet grip) at low speed
  aquaFrom: 17, // m/s (~60 km/h): tyres start to float on a puddle...
  aquaTo: 36, // ...fully afloat by here (~130 km/h)
  aquaGrip: 0.55, // grip left while fully afloat (× puddle grip)
  splash: 0.0006, // water drag per wheel in a puddle: m/s² per (m/s)² (all four ≈ 2 m/s² at 100 km/h)
  // themed roads (sim.road): as slippery as a road this wet, with no puddles
  wood: 0.55, // Tung Tung Town's polished plank roads: slides run long
  snow: 0.85, // Christmas Town's packed snow: slipperier still — brake early, drift forever
  track: 0, // Huss Valley's rubber running track: full dry grip
  leaves: 0.45, // Pumpkin Hollow's roads under fallen autumn leaves: a bit slick, slides run on
};

// how wet the road is: 0 = dry (sunny day) … 1 = soaked. Night streets stay damp even with the rain off.
export const wetness = (day, rain) => (day ? 0 : 0.45 + 0.55 * Math.min(1, rain * 1.6));

const fract = (x) => x - Math.floor(x);
// (Dave Hoskins' hash: small multipliers, so 32-bit floats on the GPU agree with this)
function ph(x, y) {
  let a = fract(x * 0.1031);
  let b = fract(y * 0.1031);
  let c = a;
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d;
  b += d;
  c += d;
  return fract((a + b) * c);
}
function pn(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = ph(ix, iy);
  const b = ph(ix + 1, iy);
  const c = ph(ix, iy + 1);
  const d = ph(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function pfbm(x, y) {
  let a = 0.5;
  let s = 0;
  for (let i = 0; i < 4; i++) {
    s += a * pn(x, y);
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 17.1;
    a *= 0.5;
  }
  return s;
}
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// standing water: 0 dry … 1 deep (big irregular patches, ~1 in 6 of the road)
export function puddleAt(x, z) {
  const m = pfbm(x * 0.13 + 11, z * 0.13 + 11) + (pn(x * 1.1, z * 1.1) - 0.5) * 0.06 + (pn(x * 0.03 + 4, z * 0.03 + 4) - 0.5) * 0.14;
  return smooth(0.585, 0.615, m);
}

// fill c.surf for this step: the wetness + how deep in water each wheel is (front-left, front-right, rear-left, rear-right)
export function sampleSurface(c, wet, road = '') {
  const s = (c.surf ||= { wet: 0, pud: [0, 0, 0, 0] });
  const k = road ? ROAD[road] : 0; // a themed road ('wood' / 'snow'): its own slipperiness, no puddles
  s.wet = k || wet;
  if (!wet || k) {
    s.pud.fill(0);
    return s;
  }
  const T = c.T;
  const fx = Math.sin(c.h);
  const fz = Math.cos(c.h);
  const hw = T.halfW - 0.16;
  let i = 0;
  for (const along of [T.a, -T.b]) {
    for (const side of [1, -1]) {
      // (car local +x = left = (cos h, -sin h))
      s.pud[i++] = puddleAt(c.x + fx * along + fz * hw * side, c.z + fz * along - fx * hw * side);
    }
  }
  return s;
}
