// =============================================================
//  TRAIL GENERATOR — every seed makes a brand-new mountain trail
// =============================================================
//  Coordinates: the rider goes DOWNHILL toward -z.
//  s = distance down the trail (s = -z).
//  The trail's middle line is at x = centerX(s), so how far you are
//  from the middle is simply d = x - centerX(s). That makes every
//  height lookup super cheap (no searching!), which keeps the physics
//  smooth and fast.
//  Nothing in here touches the screen, so the physics test bot can
//  run it directly in Node.
// =============================================================

import { mulberry32, noise1, noise2, fbm2, clamp, lerp, smoothstep } from './rng.js';

export const HALF_WIDTH = 4; // dirt trail is 8 m wide
export const WALL_START = 52; // valley walls start rising here
export const OUT_OF_BOUNDS = 64; // past this: respawn on the trail
export const SIDE_EXTENT = 74; // terrain mesh goes this far each side

const TAU = Math.PI * 2;

export function createTrail(seed) {
  const rand = mulberry32(seed);
  const range = (a, b) => a + (b - a) * rand();
  const nSeed = seed % 100000;

  const length = 2000;
  const S_MIN = -90;
  const S_MAX = length + 180;

  // ---------- 1. the winding middle line ----------
  const layers = [
    { amp: range(18, 30), wave: range(380, 470), phase: range(0, TAU) },
    { amp: range(8, 14), wave: range(200, 260), phase: range(0, TAU) },
    { amp: range(3, 6), wave: range(110, 150), phase: range(0, TAU) },
  ];
  const raw = (s) => {
    let x = 0;
    for (const l of layers) x += l.amp * Math.sin((TAU * s) / l.wave + l.phase);
    return x;
  };
  const raw0 = raw(0);
  const unscaled = (s) => smoothstep(10, 110, s) * (raw(s) - raw0); // straight start
  let maxSlope = 0;
  for (let s = 0; s < S_MAX; s += 2) {
    maxSlope = Math.max(maxSlope, Math.abs(unscaled(s + 1) - unscaled(s - 1)) / 2);
  }
  const k = Math.min(1, 0.5 / maxSlope); // never steeper than 0.5 sideways = no hairpins
  const centerX = (s) => k * unscaled(s);
  const centerSlope = (s) => (centerX(s + 0.5) - centerX(s - 0.5)); // dx/ds
  const curvature = (s) => (centerX(s + 3) - 2 * centerX(s) + centerX(s - 3)) / 9;

  // ---------- 2. how steep the hill is (grade) ----------
  const gradeAt = (s) => {
    let g = 0.2 + 0.075 * noise1(s / 170, nSeed) + 0.04 * noise1(s / 55, nSeed + 7);
    g = clamp(g, 0.09, 0.32);
    g = lerp(0.04, g, smoothstep(20, 90, s)); // gentle start pad
    g = lerp(g, 0.035, smoothstep(length - 90, length - 10, s)); // run-out to the finish
    return g;
  };
  // integrate the grade into a height table (1 m steps), read back smoothly
  const n = S_MAX - S_MIN + 2;
  const G = new Float32Array(n);
  const Y = new Float32Array(n);
  for (let i = 0; i < n; i++) G[i] = gradeAt(S_MIN + i);
  for (let i = 1; i < n; i++) Y[i] = Y[i - 1] - (G[i - 1] + G[i]) / 2;
  const y0 = Y[-S_MIN];
  for (let i = 0; i < n; i++) Y[i] -= y0; // height 0 at the start line
  const baseY = (s) => {
    const u = clamp(s - S_MIN, 0, n - 2.0001);
    const i = Math.floor(u);
    const t = u - i;
    const t2 = t * t;
    const t3 = t2 * t;
    // Hermite curve: uses the slope at each end, so there are no kinks
    return (
      (2 * t3 - 3 * t2 + 1) * Y[i] +
      (t3 - 2 * t2 + t) * -G[i] +
      (-2 * t3 + 3 * t2) * Y[i + 1] +
      (t3 - t2) * -G[i + 1]
    );
  };

  // ---------- 3. checkpoints ----------
  const checkpoints = [0.2, 0.4, 0.6, 0.8].map((f) => Math.round(f * length));
  const finish = length - 40;
  const nearGate = (a, b) =>
    [...checkpoints, finish].some((cp) => b > cp - 30 && a < cp + 18);

  // ---------- 4. jumps and bumps ----------
  const features = [];
  const markers = []; // lip positions (for the little flags)
  let s = 110;
  while (s < length - 150) {
    const p = s / length; // 0 at the top, 1 at the bottom
    let bend = 0;
    for (let t = s - 10; t < s + 40; t += 5) bend = Math.max(bend, Math.abs(curvature(t)));
    if (bend > 0.011) {
      s += 10; // too curvy for a jump here — keep looking
      continue;
    }
    const size = lerp(0.75, 1.15, p) * range(0.88, 1.08);
    const roll = rand();
    let f;
    if (roll < 0.22) f = makeRollers(size);
    else if (roll < 0.62 || p < 0.25) f = makeTable(size);
    else if (roll < 0.82 || p < 0.4) f = makeDrop(size);
    else f = makeGap(size);
    if (nearGate(s, s + f.len)) {
      s += 15;
      continue;
    }
    f.s0 = s;
    f.s1 = s + f.len;
    for (const m of f.lips) markers.push({ s: s + m, type: f.type });
    features.push(f);
    s += f.len + range(38, 85) * lerp(1.1, 0.75, p);
  }

  function makeRollers(size) {
    const count = 2 + Math.floor(rand() * 3);
    const period = range(7, 10);
    const amp = range(0.45, 0.75) * size;
    return {
      type: 'rollers',
      len: count * period,
      lips: [],
      shape: (u) => amp * 0.5 * (1 - Math.cos((TAU * u) / period)),
    };
  }

  function kicker(height, lipSlope) {
    let lk = range(5.5, 8);
    let pw = (lipSlope * lk) / height;
    if (pw < 1.6) {
      lk = (1.6 * height) / lipSlope;
      pw = 1.6;
    }
    return { lk, pw };
  }

  function makeTable(size) {
    const H = range(1.0, 1.6) * size;
    const lipSlope = range(0.55, 0.72);
    const { lk, pw } = kicker(H, lipSlope);
    const deck = range(3, 6.5) * size;
    const land = H * range(2.3, 2.8);
    return {
      type: 'table',
      len: lk + deck + land,
      lips: [lk],
      shape: (u) => {
        if (u < lk) return H * Math.pow(u / lk, pw);
        if (u < lk + deck) return H;
        const v = u - lk - deck;
        return H * 0.5 * (1 + Math.cos((Math.PI * v) / land));
      },
    };
  }

  function makeDrop(size) {
    const H = range(1.2, 1.9) * size;
    const runIn = range(10, 14);
    const top = range(4, 7);
    const drop = H * range(2.6, 3.1);
    return {
      type: 'drop',
      len: runIn + top + drop,
      lips: [runIn + top],
      shape: (u) => {
        if (u < runIn) return H * smoothstep(0, 1, u / runIn);
        if (u < runIn + top) return H;
        const v = (u - runIn - top) / drop;
        return H * (1 - v) * (1 - v);
      },
    };
  }

  function makeGap(size) {
    const H = range(1.2, 1.55) * size;
    const lipSlope = range(0.62, 0.78);
    const { lk, pw } = kicker(H, lipSlope);
    const face = 0.9;
    const pit = -0.3;
    const gap = range(3, 5) * size;
    const up = 1.0;
    const H2 = H * 0.85;
    const deck = 1.0;
    const land = H2 * range(2.4, 2.9);
    const a = lk;
    const b = a + face;
    const c = b + gap;
    const d = c + up;
    const e = d + deck;
    return {
      type: 'gap',
      len: e + land,
      lips: [lk],
      shape: (u) => {
        if (u < a) return H * Math.pow(u / lk, pw);
        if (u < b) return lerp(H, pit, (u - a) / face);
        if (u < c) return pit;
        if (u < d) return lerp(pit, H2, (u - c) / up);
        if (u < e) return H2;
        return H2 * 0.5 * (1 + Math.cos((Math.PI * (u - e)) / land));
      },
    };
  }

  // quick lookup: which feature covers each metre of trail
  const featureIndex = new Int16Array(S_MAX + 10);
  features.forEach((f, i) => {
    for (let m = Math.floor(f.s0); m <= Math.ceil(f.s1); m++) featureIndex[m] = i + 1;
  });
  const featureHeight = (s) => {
    if (s < 0 || s >= S_MAX) return 0;
    const i = featureIndex[Math.floor(s)];
    if (!i) return 0;
    const f = features[i - 1];
    return s >= f.s0 && s <= f.s1 ? f.shape(s - f.s0) : 0;
  };

  // ---------- 5. the height of the ground anywhere ----------
  // Everything that only depends on s is computed once per "row"
  function row(s) {
    return {
      s,
      cx: centerX(s),
      bank: clamp(curvature(s) * 25, -0.38, 0.38), // berms lean into corners
      base: baseY(s),
      feat: featureHeight(s),
    };
  }

  function heightFromRow(r, x, z) {
    const d = x - r.cx;
    const ad = Math.abs(d);
    let y = r.base;
    y += r.feat * (1 - smoothstep(HALF_WIDTH + 0.3, HALF_WIDTH + 3.2, ad)); // jumps
    y -= r.bank * 6 * Math.tanh(d / 6); // berms
    const off = Math.max(0, ad - HALF_WIDTH);
    y += 0.0035 * off * off; // gentle valley
    const wall = Math.max(0, ad - WALL_START);
    y += 0.05 * wall * wall; // valley walls (grassy slopes)
    const rough = smoothstep(HALF_WIDTH, HALF_WIDTH + 8, ad);
    if (rough > 0) {
      y += rough * 1.4 * fbm2(x / 38, z / 38, nSeed, 3); // rolling hills
      const nearBumps = 1 - smoothstep(18, 24, ad);
      if (nearBumps > 0) y += rough * nearBumps * 0.22 * noise2(x / 3.5, z / 3.5, nSeed + 50);
    }
    y += 0.03 * noise2(x / 1.7, z / 1.7, nSeed + 90); // tiny dirt texture
    return y;
  }

  const heightAt = (x, z) => heightFromRow(row(-z), x, z);

  // Ground "up" direction (normal) using tiny height differences
  const E = 0.15;
  function normalAt(x, z, out) {
    const hx = (heightAt(x + E, z) - heightAt(x - E, z)) / (2 * E);
    const hz = (heightAt(x, z + E) - heightAt(x, z - E)) / (2 * E);
    const inv = 1 / Math.sqrt(hx * hx + 1 + hz * hz);
    out.x = -hx * inv;
    out.y = inv;
    out.z = -hz * inv;
    return out;
  }

  // 1 = on the dirt trail, 0 = in the grass
  function onTrailAt(x, z) {
    const ad = Math.abs(x - centerX(-z));
    return 1 - smoothstep(HALF_WIDTH, HALF_WIDTH + 1.5, ad);
  }

  // Which way the trail points at s (as a yaw angle the bike can use)
  const headingAt = (s) => Math.atan2(-centerSlope(s), 1);

  return {
    seed,
    length,
    finish,
    checkpoints,
    features,
    markers,
    sMin: S_MIN,
    sMax: S_MAX,
    centerX,
    centerSlope,
    curvature,
    baseY,
    row,
    heightFromRow,
    heightAt,
    normalAt,
    onTrailAt,
    headingAt,
  };
}
