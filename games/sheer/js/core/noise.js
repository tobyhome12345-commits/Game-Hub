// =============================================================
//  NOISE — seeded randomness for a world that's the same for everyone
// =============================================================
//  simplex2(x, z)  smooth bumpy noise in about [-1, 1]
//  fbm(...)        several layers of noise stacked (big hills + small bumps)
//  ridged(...)     sharp mountain ridges
//  hash2(...)      a random number for a grid cell (same cell = same number)
//  No DOM here, so Node tests (tools/) can use it too.
// =============================================================

// fast seeded random generator: returns a function giving numbers in [0, 1)
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// integer cell -> [0, 1)
export function hash2(x, z, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ---- 2D simplex noise (Gustavson's method), one permutation table per seed ----
const GRAD = [
  [1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1],
  [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071],
];
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const perms = new Map();

function permFor(seed) {
  let p = perms.get(seed);
  if (p) return p;
  const r = mulberry32(seed * 7919 + 17);
  const base = new Uint8Array(256);
  for (let i = 0; i < 256; i++) base[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const t = base[i];
    base[i] = base[j];
    base[j] = t;
  }
  p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = base[i & 255];
  perms.set(seed, p);
  return p;
}

export function simplex2(x, z, seed = 0) {
  const perm = permFor(seed);
  const s = (x + z) * F2;
  const i = Math.floor(x + s);
  const j = Math.floor(z + s);
  const t = (i + j) * G2;
  const x0 = x - (i - t);
  const z0 = z - (j - t);
  const i1 = x0 > z0 ? 1 : 0;
  const j1 = 1 - i1;
  const x1 = x0 - i1 + G2;
  const z1 = z0 - j1 + G2;
  const x2 = x0 - 1 + 2 * G2;
  const z2 = z0 - 1 + 2 * G2;
  const ii = i & 255;
  const jj = j & 255;
  let n = 0;
  let c = 0.5 - x0 * x0 - z0 * z0;
  if (c > 0) {
    const g = GRAD[perm[ii + perm[jj]] % 12];
    c *= c;
    n += c * c * (g[0] * x0 + g[1] * z0);
  }
  c = 0.5 - x1 * x1 - z1 * z1;
  if (c > 0) {
    const g = GRAD[perm[ii + i1 + perm[jj + j1]] % 12];
    c *= c;
    n += c * c * (g[0] * x1 + g[1] * z1);
  }
  c = 0.5 - x2 * x2 - z2 * z2;
  if (c > 0) {
    const g = GRAD[perm[ii + 1 + perm[jj + 1]] % 12];
    c *= c;
    n += c * c * (g[0] * x2 + g[1] * z2);
  }
  return 70 * n;
}

// layered noise: each octave is twice as detailed and half as strong
export function fbm(x, z, seed, octaves = 4, gain = 0.5) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += simplex2(x, z, seed + o * 31) * amp;
    norm += amp;
    amp *= gain;
    x = x * 2.03 + 17.1;
    z = z * 2.03 - 9.7;
  }
  return sum / norm;
}

// sharp ridges (used for crack lines): 0 in valleys, up to 1 on ridge lines
export function ridged(x, z, seed, octaves = 5) {
  let sum = 0;
  let amp = 0.5;
  let weight = 1;
  for (let o = 0; o < octaves; o++) {
    let n = 1 - Math.abs(simplex2(x, z, seed + o * 57));
    n *= n * weight;
    weight = Math.min(1, Math.max(0, n * 1.8));
    sum += n * amp;
    amp *= 0.5;
    x = x * 2.1 + 5.3;
    z = z * 2.1 - 3.1;
  }
  return sum;
}

// 3D-ish noise from two 2D layers (the rock and bush models use it, and the rock collider bakes it)
export const n3 = (x, y, z, s) => simplex2(x + z * 0.71, y - z * 0.37, s) * 0.6 + simplex2(y * 1.3 + x * 0.4, z * 1.3, s + 7) * 0.4;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export function smoothstep(e0, e1, v) {
  const t = clamp((v - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
