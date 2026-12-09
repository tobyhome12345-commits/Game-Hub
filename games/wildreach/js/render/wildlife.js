// =============================================================
//  WILDLIFE (look) — rabbits and deer, drawn by the hundred for 2 calls
// =============================================================
//  Each kind is ONE mesh drawn instanced: every animal has its own
//  little skeleton (rabbit 12 bones, deer 16) posed here in JS, and all
//  their bone matrices go into one float texture (a row per animal).
//  The vertex shader skins each copy from its row (gl_InstanceID), and a
//  patched depth material does the same for the sun's shadow.
//  Shapes are built by code with makeBuilder (skinBuilder.js), like the
//  fox. Poses are procedural, from the sim's `anim` channels
//  (core/wildlife.js):
//   - rabbit: hops (hind legs push, front paws land first, ears flat when
//     racing), nibbles the grass, sits up tall on alert, ears twitch
//   - deer: walk (one leg at a time) → bounding run (white tail up),
//     grazes with its nose in the grass, head up and ears forward on alert
//   - Frostpeak: reindeer and mountain goats (the deer's skeleton; goats
//     fold their uphill legs on steep slopes), and ptarmigan (7 bones:
//     pecks, freezes crouched, flies with beating / gliding wings)
//  The pose code only touches bones, so tools/wildpose.mjs checks it in
//  Node (feet on the ground, nothing through it, nose down when grazing).
// =============================================================

import { Group, Mesh, Object3D, Bone, MeshStandardMaterial, MeshDepthMaterial, DataTexture, RGBAFormat, FloatType, NearestFilter, BufferGeometry, InstancedBufferGeometry, Float32BufferAttribute, Matrix4, Vector3, Quaternion, Color, Frustum, Sphere } from 'three';
import { groundHeight } from '../core/terrain.js';
import { makeBuilder } from './skinBuilder.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (k, dt) => 1 - Math.exp(-dt * k);
const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

// a lofted body: rows of [z, centre y, half width, half height] (front is -z)
function loft(S, R = 14) {
  const p = [];
  const ix = [];
  for (const [z, cy, hw, hh] of S) {
    for (let j = 0; j <= R; j++) {
      const a = (j / R) * TAU;
      const s = Math.sin(a);
      p.push(Math.cos(a) * hw, cy + s * hh * (s > 0 ? 1 : 0.92), z);
    }
  }
  for (let i = 0; i < S.length - 1; i++) {
    for (let j = 0; j < R; j++) {
      const a = i * (R + 1) + j;
      const b = a + R + 1;
      ix.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}
// a flat leaf-like ear: a tube along +y, squashed front-to-back, then turned to `dir` and moved to `base`
const _q = new Quaternion();
const _up = new Vector3(0, 1, 0);
function ear(tube, base, dir, len, prof, flat) {
  const g = tube([0, 0, 0], [0, len, 0], prof, 8);
  g.scale(1, 1, flat);
  _q.setFromUnitVectors(_up, new Vector3(...dir).normalize());
  g.applyQuaternion(_q);
  g.translate(base[0], base[1], base[2]);
  return g;
}

// ---------------------------------------------------------------
//  RABBIT (rest pose: crouched, the front is -z, the ground y = 0)
// ---------------------------------------------------------------
const RABBIT = {
  bones: ['hips', 'chest', 'head', 'earL', 'earR', 'armL', 'armR', 'thighL', 'footL', 'thighR', 'footR', 'tail'],
  parent: { chest: 'hips', head: 'chest', earL: 'head', earR: 'head', armL: 'chest', armR: 'chest', thighL: 'hips', footL: 'thighL', thighR: 'hips', footR: 'thighR', tail: 'hips' },
  J: {
    hips: [0, 0.1, 0.06],
    chest: [0, 0.1, -0.03],
    head: [0, 0.15, -0.085],
    earL: [-0.017, 0.198, -0.1],
    earR: [0.017, 0.198, -0.1],
    armL: [-0.03, 0.075, -0.058],
    armR: [0.03, 0.075, -0.058],
    thighL: [-0.046, 0.085, 0.07],
    footL: [-0.05, 0.028, 0.105],
    thighR: [0.046, 0.085, 0.07],
    footR: [0.05, 0.028, 0.105],
    tail: [0, 0.11, 0.14],
  },
  yxz: ['head', 'chest'],
  // the bottoms of the paws / feet (rest pose): the lowest one is kept on the ground
  feet: { armL: [[-0.031, 0.001, -0.082]], armR: [[0.031, 0.001, -0.082]], footL: [[-0.051, 0.002, 0.118], [-0.051, 0.001, 0.005]], footR: [[0.051, 0.002, 0.118], [0.051, 0.001, 0.005]] },
  nose: [0, 0.158, -0.183],
  show: 75, // m: further away it isn't drawn (it'd be a pixel)
  radius: 0.25,
  // how it moves (render only): speeds where the run blends in, the stride (m per cycle) slow → racing,
  // half its body length (for the slope), the most it pitches on a slope (rad, × how much), roll the same sideways
  runAt: [1.6, 7],
  stride: [0.42, 2.3],
  half: 0.12,
  pitch: [0.5, 0.75],
  roll: [0, 0],
  pose: poseRabbit,
};
const RC = {
  coat: new Color('#8b6e55'),
  back: new Color('#6a5240'),
  belly: new Color('#e2d5bf'),
  tail: new Color('#f4f1ea'),
  tip: new Color('#3a2d23'),
  inner: new Color('#c99a8c'),
  eye: new Color('#120d0a'),
  nose: new Color('#c4807c'),
};
function buildRabbit(BI) {
  const { add, blend, tube, blob, done } = makeBuilder(BI, 0.14);
  const fur = (cy, hh, belly = 1) => (x, y, z, o) => o.copy(RC.coat).lerp(RC.back, smooth(0.4, 1, (y - cy) / hh) * 0.5).lerp(RC.belly, smooth(-0.35, -0.75, (y - cy) / hh) * belly);
  // body: a round loaf
  add(
    loft([
      [0.158, 0.106, 0.01, 0.012],
      [0.145, 0.106, 0.048, 0.055],
      [0.105, 0.102, 0.07, 0.079],
      [0.055, 0.1, 0.074, 0.082],
      [0.005, 0.104, 0.067, 0.072],
      [-0.038, 0.114, 0.056, 0.06],
      [-0.068, 0.126, 0.043, 0.048],
      [-0.09, 0.136, 0.018, 0.022],
    ]),
    fur(0.105, 0.08),
    (x, y, z) => blend('hips', 'chest', smooth(0.05, -0.04, z)),
  );
  // head, cheeks, muzzle, nose, eyes
  add(blob([0, 0.166, -0.113], 0.041, 0.043, 0.056, 12, 9), fur(0.166, 0.043, 0.6), 'head');
  for (const s of [-1, 1]) add(blob([s * 0.022, 0.153, -0.138], 0.024, 0.022, 0.026, 8, 6), fur(0.16, 0.03, 0.8), 'head');
  add(blob([0, 0.153, -0.16], 0.022, 0.02, 0.02, 8, 6), (x, y, z, o) => o.copy(RC.coat).lerp(RC.belly, 0.45), 'head');
  add(blob([0, 0.159, -0.179], 0.008, 0.006, 0.005, 6, 4), RC.nose, 'head');
  for (const s of [-1, 1]) add(blob([s * 0.033, 0.176, -0.125], 0.011, 0.013, 0.012, 8, 6), RC.eye, 'head');
  // ears: long, upright, dark tips
  for (const s of [-1, 1]) {
    const b = [s * 0.017, 0.196, -0.1];
    const d = [s * 0.14, 1, 0.3];
    const len = 0.105;
    const D = new Vector3(...d).normalize();
    add(ear(tube, b, d, len, [0.012, 0.021, 0.023, 0.02, 0.012, 0.004], 0.42), (x, y, z, o) => o.copy(RC.coat).lerp(RC.tip, smooth(0.75, 1, ((x - b[0]) * D.x + (y - b[1]) * D.y + (z - b[2]) * D.z) / len)), s < 0 ? 'earL' : 'earR');
  }
  // front legs + paws
  for (const s of [-1, 1]) {
    const B = s < 0 ? 'armL' : 'armR';
    add(tube([s * 0.03, 0.075, -0.056], [s * 0.031, 0.014, -0.074], [0.015, 0.012, 0.011], 7), fur(0.05, 0.05, 0.6), B);
    add(blob([s * 0.031, 0.01, -0.082], 0.012, 0.009, 0.019, 7, 5), RC.belly, B);
  }
  // haunches + long hind feet
  for (const s of [-1, 1]) {
    const T = s < 0 ? 'thighL' : 'thighR';
    const F = s < 0 ? 'footL' : 'footR';
    add(blob([s * 0.049, 0.07, 0.078], 0.03, 0.05, 0.056, 10, 8), fur(0.07, 0.05, 0.4), (x, y, z) => blend('hips', T, smooth(0.11, 0.06, y)));
    add(tube([s * 0.051, 0.018, 0.118], [s * 0.051, 0.012, 0.0], [0.016, 0.015, 0.013, 0.011], 7), (x, y, z, o) => o.copy(RC.coat).lerp(RC.belly, smooth(0.03, 0.0, z)), F);
  }
  // the white puff tail
  add(blob([0, 0.116, 0.152], 0.026, 0.027, 0.022, 9, 7), RC.tail, 'tail');
  return done();
}

// ---------------------------------------------------------------
//  DEER (rest pose: standing, the front is -z, the ground y = 0)
// ---------------------------------------------------------------
const DEER = {
  bones: ['hips', 'chest', 'neck', 'head', 'earL', 'earR', 'antler', 'tail', 'shL', 'knL', 'shR', 'knR', 'hpL', 'hkL', 'hpR', 'hkR'],
  parent: { chest: 'hips', neck: 'chest', head: 'neck', earL: 'head', earR: 'head', antler: 'head', tail: 'hips', shL: 'chest', knL: 'shL', shR: 'chest', knR: 'shR', hpL: 'hips', hkL: 'hpL', hpR: 'hips', hkR: 'hpR' },
  J: {
    hips: [0, 0.7, 0.3],
    chest: [0, 0.7, -0.2],
    neck: [0, 0.74, -0.34],
    head: [0, 1.12, -0.58],
    earL: [-0.045, 1.17, -0.56],
    earR: [0.045, 1.17, -0.56],
    antler: [0, 1.185, -0.575],
    tail: [0, 0.78, 0.47],
    shL: [-0.1, 0.62, -0.27],
    knL: [-0.1, 0.3, -0.28],
    shR: [0.1, 0.62, -0.27],
    knR: [0.1, 0.3, -0.28],
    hpL: [-0.1, 0.64, 0.32],
    hkL: [-0.1, 0.3, 0.41],
    hpR: [0.1, 0.64, 0.32],
    hkR: [0.1, 0.3, 0.41],
  },
  yxz: ['neck', 'head', 'chest'],
  feet: { knL: [[-0.1, 0, -0.288]], knR: [[0.1, 0, -0.288]], hkL: [[-0.1, 0, 0.362]], hkR: [[0.1, 0, 0.362]] },
  nose: [0, 1.05, -0.86],
  show: 160,
  radius: 1.0,
  runAt: [1.6, 5.5],
  stride: [0.95, 3.4],
  half: 0.4,
  pitch: [0.5, 0.75],
  roll: [0, 0],
  antlers: 'stag', // (only the stags show them; 'all' = every one)
  pose: poseDeer,
};
const DC = {
  coat: new Color('#94593a'),
  back: new Color('#6c3f28'),
  belly: new Color('#e3d1b4'),
  rump: new Color('#f1e9dc'),
  muzzle: new Color('#3b2a20'),
  nose: new Color('#141010'),
  eye: new Color('#100b08'),
  hoof: new Color('#251e18'),
  antler: new Color('#cfbd9c'),
  tipA: new Color('#f1e6d0'),
};
function buildDeer(BI) {
  const { add, blend, tube, blob, spike, tipCol, done } = makeBuilder(BI, 0.12);
  const coat = (cy, hh, belly = 1) => (x, y, z, o) => o.copy(DC.coat).lerp(DC.back, smooth(0.55, 1, (y - cy) / hh) * 0.4).lerp(DC.belly, smooth(-0.4, -0.85, (y - cy) / hh) * belly);
  // body (white rump patch at the back)
  add(
    loft([
      [0.5, 0.745, 0.03, 0.04],
      [0.465, 0.742, 0.09, 0.11],
      [0.37, 0.725, 0.128, 0.15],
      [0.18, 0.703, 0.138, 0.16],
      [0.0, 0.703, 0.138, 0.165],
      [-0.18, 0.72, 0.14, 0.17],
      [-0.3, 0.738, 0.122, 0.155],
      [-0.38, 0.758, 0.08, 0.11],
      [-0.42, 0.768, 0.03, 0.04],
    ], 16),
    (x, y, z, o) => coat(0.71, 0.165)(x, y, z, o).lerp(DC.rump, smooth(0.4, 0.47, z) * smooth(0.62, 0.7, y)),
    (x, y, z) => blend('hips', 'chest', smooth(0.15, -0.15, z)),
  );
  // neck + head
  add(tube([0, 0.73, -0.31], [0, 1.1, -0.575], [0.098, 0.08, 0.064, 0.056], 12), coat(0.9, 0.2, 0.9), (x, y, z) => (y > 1.04 ? blend('neck', 'head', smooth(1.04, 1.1, y)) : blend('chest', 'neck', smooth(0.74, 0.84, y))));
  add(blob([0, 1.13, -0.62], 0.058, 0.064, 0.088, 12, 9), coat(1.13, 0.06, 0.6), 'head');
  add(tube([0, 1.115, -0.66], [0, 1.055, -0.84], [0.048, 0.04, 0.028], 10), (x, y, z, o) => o.copy(DC.coat).lerp(DC.muzzle, smooth(-0.76, -0.82, z)).lerp(DC.belly, smooth(1.085, 1.06, y + (z + 0.84) * 0.15) * 0.6), 'head');
  add(blob([0, 1.057, -0.85], 0.022, 0.018, 0.013, 8, 6), DC.nose, 'head');
  for (const s of [-1, 1]) add(blob([s * 0.052, 1.15, -0.655], 0.014, 0.016, 0.016, 8, 6), DC.eye, 'head');
  // big ears, out to the sides
  for (const s of [-1, 1]) add(ear(tube, [s * 0.045, 1.168, -0.56], [s * 0.75, 0.65, 0.12], 0.13, [0.018, 0.04, 0.047, 0.038, 0.012], 0.38), coat(1.2, 0.08, 0), s < 0 ? 'earL' : 'earR');
  // little forked antlers (only some deer show them: the bone is scaled to 0 on the others)
  for (const s of [-1, 1]) {
    const b = [s * 0.032, 1.18, -0.57];
    const d = [s * 0.2, 1, 0.18];
    add(spike(b, d, 0.2, 0.014, 6), tipCol(b, d, 0.2, DC.antler, DC.tipA), 'antler');
    const D = new Vector3(...d).normalize();
    const f = [b[0] + D.x * 0.1, b[1] + D.y * 0.1, b[2] + D.z * 0.1];
    add(spike(f, [s * 0.15, 0.7, -0.7], 0.09, 0.01, 5), DC.antler, 'antler');
  }
  // legs: slim, dark hooves
  for (const s of [-1, 1]) {
    const L = s < 0 ? 'L' : 'R';
    add(tube([s * 0.098, 0.66, -0.26], [s * 0.1, 0.3, -0.28], [0.055, 0.042, 0.031, 0.026], 9), coat(0.5, 0.2, 0.4), (x, y, z) => blend('chest', 'sh' + L, smooth(0.66, 0.58, y)));
    add(tube([s * 0.1, 0.3, -0.28], [s * 0.1, 0.035, -0.28], [0.025, 0.02, 0.019], 8), coat(0.2, 0.2, 0.5), 'kn' + L);
    add(blob([s * 0.1, 0.025, -0.288], 0.022, 0.026, 0.028, 8, 6), DC.hoof, 'kn' + L);
    add(tube([s * 0.095, 0.72, 0.33], [s * 0.1, 0.3, 0.41], [0.088, 0.072, 0.045, 0.029], 10), (x, y, z, o) => coat(0.6, 0.2, 0.4)(x, y, z, o).lerp(DC.rump, smooth(0.42, 0.47, z) * smooth(0.5, 0.62, y) * 0.8), (x, y, z) => blend('hips', 'hp' + L, smooth(0.7, 0.58, y)));
    add(tube([s * 0.1, 0.3, 0.41], [s * 0.1, 0.035, 0.37], [0.026, 0.021, 0.019], 8), coat(0.2, 0.2, 0.5), 'hk' + L);
    add(blob([s * 0.1, 0.025, 0.362], 0.022, 0.026, 0.028, 8, 6), DC.hoof, 'hk' + L);
  }
  // a short tail: brown on top, white underneath (flashes when it runs)
  add(blob([0, 0.74, 0.5], 0.032, 0.07, 0.026, 8, 7), (x, y, z, o) => o.copy(DC.coat).lerp(DC.rump, smooth(0.495, 0.515, z)), 'tail');
  return done();
}

// ---------------------------------------------------------------
//  REINDEER (Frostpeak): the deer's skeleton, 1.12× bigger, chunkier,
//  a creamy mane, white socks and big branched antlers on every one
// ---------------------------------------------------------------
const RS = 1.12; // (built at deer size, then scaled up)
const scaled = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v[0]) ? v.map((q) => q.map((c) => c * RS)) : v.map((c) => c * RS)]));
const REINDEER = {
  ...DEER,
  J: scaled(DEER.J),
  feet: scaled(DEER.feet),
  nose: [0, 1.05 * RS, -0.865 * RS],
  show: 180,
  radius: 1.25,
  runAt: [1.4, 5],
  stride: [1.05, 3.6],
  half: 0.45,
  antlers: 'all',
};
const RD = {
  coat: new Color('#7b6a59'),
  back: new Color('#5b4b3e'),
  belly: new Color('#d6cbbb'),
  mane: new Color('#ebe4d6'),
  rump: new Color('#ece7dd'),
  legs: new Color('#4d4036'),
  muzzle: new Color('#5d4e42'),
  nose: new Color('#2a2320'),
  eye: new Color('#100b08'),
  hoof: new Color('#29231e'),
  antler: new Color('#bfa985'),
  tip: new Color('#efe5cf'),
};
function buildReindeer(BI) {
  const { add, blend, tube, blob, spike, done } = makeBuilder(BI, 0.12);
  const coat = (cy, hh, belly = 1) => (x, y, z, o) => o.copy(RD.coat).lerp(RD.back, smooth(0.5, 1, (y - cy) / hh) * 0.45).lerp(RD.belly, smooth(-0.35, -0.85, (y - cy) / hh) * belly);
  // legs: dark, with white socks just above the hooves
  const leg = (x, y, z, o) => o.copy(RD.coat).lerp(RD.legs, smooth(0.5, 0.3, y)).lerp(RD.mane, smooth(0.13, 0.09, y) * smooth(0.03, 0.06, y));
  // body (a pale rump; the chest pale at the front, under the mane)
  add(
    loft([
      [0.5, 0.75, 0.04, 0.05],
      [0.47, 0.748, 0.11, 0.125],
      [0.37, 0.73, 0.15, 0.165],
      [0.18, 0.71, 0.158, 0.175],
      [0.0, 0.71, 0.158, 0.18],
      [-0.18, 0.728, 0.16, 0.185],
      [-0.3, 0.748, 0.14, 0.17],
      [-0.38, 0.77, 0.095, 0.125],
      [-0.43, 0.78, 0.035, 0.045],
    ], 16),
    (x, y, z, o) => coat(0.71, 0.18)(x, y, z, o).lerp(RD.rump, smooth(0.38, 0.47, z) * smooth(0.6, 0.7, y)).lerp(RD.mane, smooth(-0.3, -0.4, z) * smooth(0.8, 0.66, y)),
    (x, y, z) => blend('hips', 'chest', smooth(0.15, -0.15, z)),
  );
  // a thick neck, pale underneath (the mane), and a shaggy mane hanging off the throat
  const throat = (y, z) => (y - 0.73) * -0.582 + (z + 0.31) * -0.813; // (> 0 = the front / under side of the neck)
  add(
    tube([0, 0.73, -0.31], [0, 1.1, -0.575], [0.118, 0.1, 0.078, 0.062], 12),
    (x, y, z, o) => coat(0.9, 0.2, 0.6)(x, y, z, o).lerp(RD.mane, smooth(-0.03, 0.04, throat(y, z))),
    (x, y, z) => (y > 1.04 ? blend('neck', 'head', smooth(1.04, 1.1, y)) : blend('chest', 'neck', smooth(0.74, 0.84, y))),
  );
  add(tube([0, 0.9, -0.47], [0, 0.66, -0.39], [0.05, 0.085, 0.09, 0.07, 0.03], 10), (x, y, z, o) => o.copy(RD.mane).lerp(RD.belly, smooth(0.75, 0.66, y) * 0.5), (x, y, z) => blend('chest', 'neck', smooth(0.74, 0.86, y)));
  // head: a broad, blunt muzzle
  add(blob([0, 1.13, -0.625], 0.066, 0.07, 0.092, 12, 9), coat(1.13, 0.07, 0.5), 'head');
  add(tube([0, 1.11, -0.67], [0, 1.055, -0.84], [0.058, 0.055, 0.046], 10), (x, y, z, o) => o.copy(RD.coat).lerp(RD.muzzle, smooth(-0.72, -0.8, z)).lerp(RD.belly, smooth(1.08, 1.04, y + (z + 0.84) * 0.15) * 0.6), 'head');
  add(blob([0, 1.062, -0.853], 0.032, 0.024, 0.015, 8, 6), RD.nose, 'head');
  for (const s of [-1, 1]) add(blob([s * 0.055, 1.15, -0.66], 0.014, 0.016, 0.016, 8, 6), RD.eye, 'head');
  // short, rounded ears
  for (const s of [-1, 1]) add(ear(tube, [s * 0.048, 1.17, -0.57], [s * 0.8, 0.55, 0.15], 0.1, [0.018, 0.034, 0.036, 0.026, 0.01], 0.45), coat(1.2, 0.08, 0), s < 0 ? 'earL' : 'earR');
  // big branched antlers: a beam sweeping up and back, then forward at the top, with tines
  const ant = (x, y, z, o) => o.copy(RD.antler).lerp(RD.tip, smooth(1.55, 1.85, y) * 0.8);
  for (const s of [-1, 1]) {
    const P = [[s * 0.035, 1.18, -0.57], [s * 0.12, 1.36, -0.51], [s * 0.21, 1.55, -0.49], [s * 0.24, 1.72, -0.55], [s * 0.2, 1.84, -0.65]];
    const R = [0.02, 0.017, 0.015, 0.013, 0.006];
    for (let i = 0; i < P.length - 1; i++) add(tube(P[i], P[i + 1], [R[i], R[i + 1]], 6), ant, 'antler');
    const tine = (from, dir, len, r) => add(spike(from, dir, len, r, 5), ant, 'antler');
    // the brow tine over the face (one side has a big flat "shovel")
    if (s < 0) add(spike([s * 0.05, 1.235, -0.56], [s * 0.05, 0.3, -1], 0.19, 0.02, 6).scale(0.6, 1, 1).translate(s * 0.02, 0, 0), ant, 'antler');
    else tine([s * 0.05, 1.235, -0.56], [s * 0.1, 0.35, -1], 0.13, 0.01);
    tine(P[1], [s * 0.2, 0.45, -1], 0.13, 0.011);
    tine(P[2], [s * 0.35, 0.5, 0.8], 0.12, 0.01);
    tine(P[3], [s * 0.25, 1, -0.15], 0.1, 0.009);
    tine(P[4], [s * 0.1, 0.55, -1], 0.09, 0.008);
    tine(P[4], [s * 0.6, 1, 0.1], 0.08, 0.008);
  }
  // legs: sturdy, white socks, wide hooves
  for (const s of [-1, 1]) {
    const L = s < 0 ? 'L' : 'R';
    add(tube([s * 0.1, 0.66, -0.26], [s * 0.1, 0.3, -0.28], [0.064, 0.05, 0.036, 0.03], 9), coat(0.5, 0.2, 0.3), (x, y, z) => blend('chest', 'sh' + L, smooth(0.66, 0.58, y)));
    add(tube([s * 0.1, 0.3, -0.28], [s * 0.1, 0.035, -0.28], [0.029, 0.025, 0.024], 8), leg, 'kn' + L);
    add(blob([s * 0.1, 0.026, -0.29], 0.031, 0.028, 0.036, 8, 6), RD.hoof, 'kn' + L);
    add(tube([s * 0.097, 0.73, 0.33], [s * 0.1, 0.3, 0.41], [0.098, 0.08, 0.05, 0.032], 10), (x, y, z, o) => coat(0.6, 0.2, 0.3)(x, y, z, o).lerp(RD.rump, smooth(0.42, 0.47, z) * smooth(0.5, 0.62, y) * 0.8), (x, y, z) => blend('hips', 'hp' + L, smooth(0.7, 0.58, y)));
    add(tube([s * 0.1, 0.3, 0.41], [s * 0.1, 0.035, 0.37], [0.03, 0.025, 0.024], 8), leg, 'hk' + L);
    add(blob([s * 0.1, 0.026, 0.364], 0.031, 0.028, 0.036, 8, 6), RD.hoof, 'hk' + L);
  }
  // a short white tail
  add(blob([0, 0.75, 0.5], 0.035, 0.055, 0.028, 8, 7), RD.rump, 'tail');
  return done().scale(RS, RS, RS);
}

// ---------------------------------------------------------------
//  MOUNTAIN GOAT (Frostpeak): the deer's bones on a stocky body with
//  short legs, a shaggy white coat, black horns and a beard
// ---------------------------------------------------------------
const GOAT = {
  ...DEER,
  J: {
    hips: [0, 0.6, 0.25],
    chest: [0, 0.62, -0.17],
    neck: [0, 0.66, -0.29],
    head: [0, 0.92, -0.5],
    earL: [-0.045, 0.96, -0.48],
    earR: [0.045, 0.96, -0.48],
    antler: [0, 0.975, -0.49],
    tail: [0, 0.7, 0.4],
    shL: [-0.095, 0.52, -0.24],
    knL: [-0.095, 0.24, -0.25],
    shR: [0.095, 0.52, -0.24],
    knR: [0.095, 0.24, -0.25],
    hpL: [-0.095, 0.55, 0.27],
    hkL: [-0.095, 0.24, 0.33],
    hpR: [0.095, 0.55, 0.27],
    hkR: [0.095, 0.24, 0.33],
  },
  feet: { knL: [[-0.095, 0, -0.258]], knR: [[0.095, 0, -0.258]], hkL: [[-0.095, 0, 0.302]], hkR: [[0.095, 0, 0.302]] },
  nose: [0, 0.84, -0.735],
  show: 170,
  radius: 0.9,
  runAt: [1.3, 5],
  stride: [0.72, 2.6],
  half: 0.32,
  width: 0.12,
  pitch: [0.85, 0.85],
  roll: [0.6, 0.7],
  fold: 0.22, // m: standing on a steep slope, the uphill legs bend (up to this much) so every hoof is down
  graze: [-2.1, 0.8, -0.3, 0.35], // (a short neck: front legs spread, chest dipped)
  antlers: 'all',
};
const GC = {
  coat: new Color('#efe8d6'), // (a creamy, slightly yellow white: it shows against the snow)
  shade: new Color('#d2c6aa'),
  horn: new Color('#171413'),
  nose: new Color('#191514'),
  eye: new Color('#0d0b0a'),
  hoof: new Color('#1f1b19'),
};
function buildGoat(BI) {
  const { add, blend, tube, blob, spike, done } = makeBuilder(BI, 0.1);
  // creamy white, a touch darker underneath and on the legs
  const fur = (lo, hi) => (x, y, z, o) => o.copy(GC.coat).lerp(GC.shade, smooth(hi, lo, y) * 0.7);
  // body: a deep chest rising to a shaggy shoulder hump
  add(
    loft([
      [0.42, 0.68, 0.04, 0.05],
      [0.39, 0.675, 0.11, 0.13],
      [0.3, 0.66, 0.155, 0.17],
      [0.12, 0.645, 0.165, 0.185],
      [-0.05, 0.665, 0.17, 0.215],
      [-0.17, 0.695, 0.17, 0.24],
      [-0.26, 0.715, 0.15, 0.215],
      [-0.33, 0.73, 0.1, 0.14],
      [-0.38, 0.735, 0.04, 0.05],
    ], 16),
    fur(0.5, 0.75),
    (x, y, z) => blend('hips', 'chest', smooth(0.12, -0.12, z)),
  );
  const body = (x, y, z) => blend('hips', 'chest', smooth(0.12, -0.12, z));
  // the long shaggy coat: a skirt round the belly whose hem hangs in uneven locks
  const skirt = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const z = 0.27 - t * 0.57;
    const e = Math.sin(t * Math.PI); // (tapers at both ends)
    skirt.push([z, 0.57 - 0.03 * e, 0.09 + 0.075 * Math.sqrt(e), 0.04 + 0.05 * e]);
  }
  const sk = loft(skirt, 22);
  const sp = sk.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    const y = sp.getY(i);
    const z = sp.getZ(i);
    const below = smooth(0.54, 0.47, y); // (only the hem)
    const lock = 0.5 + 0.5 * Math.sin(z * 95 + x * 40) * Math.sin(z * 37 - x * 23 + 1.3);
    sp.setY(i, y - below * (0.012 + lock * 0.045));
  }
  sk.computeVertexNormals();
  add(sk, fur(0.44, 0.62), body);
  // neck + head: a thick ruff of a neck, a long face, a beard, black nose and eyes
  add(tube([0, 0.62, -0.25], [0, 0.91, -0.5], [0.135, 0.12, 0.085, 0.06], 12), fur(0.6, 0.8), (x, y, z) => (y > 0.86 ? blend('neck', 'head', smooth(0.86, 0.91, y)) : blend('chest', 'neck', smooth(0.64, 0.72, y))));
  add(blob([0, 0.94, -0.53], 0.058, 0.062, 0.075, 12, 9), GC.coat, 'head');
  add(tube([0, 0.92, -0.57], [0, 0.842, -0.72], [0.05, 0.045, 0.033], 10), GC.coat, 'head');
  add(blob([0, 0.84, -0.727], 0.019, 0.015, 0.011, 8, 6), GC.nose, 'head');
  add(spike([0, 0.855, -0.645], [0, -1, 0.28], 0.13, 0.028, 7).scale(0.8, 1, 1), fur(0.74, 0.86), 'head');
  for (const s of [-1, 1]) add(blob([s * 0.046, 0.955, -0.555], 0.011, 0.012, 0.012, 8, 6), GC.eye, 'head');
  // ears out to the sides
  for (const s of [-1, 1]) add(ear(tube, [s * 0.045, 0.96, -0.48], [s * 1, 0.25, 0.25], 0.085, [0.014, 0.026, 0.026, 0.018, 0.008], 0.45), GC.coat, s < 0 ? 'earL' : 'earR');
  // short black horns, curving back
  for (const s of [-1, 1]) {
    const b = [s * 0.026, 0.975, -0.51];
    const m = [s * 0.036, 1.05, -0.475];
    add(tube(b, m, [0.017, 0.014], 7), GC.horn, 'antler');
    add(spike(m, [s * 0.08, 0.55, 1], 0.08, 0.0135, 6), GC.horn, 'antler');
  }
  // legs: shaggy "trousers" up top, black hooves
  for (const s of [-1, 1]) {
    const L = s < 0 ? 'L' : 'R';
    add(tube([s * 0.095, 0.6, -0.23], [s * 0.095, 0.24, -0.25], [0.076, 0.068, 0.054, 0.037], 9), fur(0.3, 0.6), (x, y, z) => blend('chest', 'sh' + L, smooth(0.58, 0.5, y)));
    add(tube([s * 0.095, 0.24, -0.25], [s * 0.095, 0.035, -0.255], [0.034, 0.029, 0.027], 8), fur(0.05, 0.3), 'kn' + L);
    add(blob([s * 0.095, 0.025, -0.258], 0.03, 0.026, 0.03, 8, 6), GC.hoof, 'kn' + L);
    add(tube([s * 0.09, 0.64, 0.27], [s * 0.095, 0.24, 0.33], [0.09, 0.078, 0.055, 0.038], 10), fur(0.3, 0.6), (x, y, z) => blend('hips', 'hp' + L, smooth(0.6, 0.5, y)));
    add(tube([s * 0.095, 0.24, 0.33], [s * 0.095, 0.035, 0.305], [0.035, 0.03, 0.027], 8), fur(0.05, 0.3), 'hk' + L);
    add(blob([s * 0.095, 0.025, 0.302], 0.03, 0.026, 0.03, 8, 6), GC.hoof, 'hk' + L);
  }
  // a little tail
  add(blob([0, 0.7, 0.42], 0.03, 0.05, 0.025, 8, 7), GC.coat, 'tail');
  return done();
}

// ---------------------------------------------------------------
//  PTARMIGAN (Frostpeak): a plump white snow bird, black tail, red
//  eyebrow, feathery feet. 7 bones. The flight wings are folded away
//  (scaled down along the body) on the ground and open out to fly.
// ---------------------------------------------------------------
const PTARMIGAN = {
  bird: true,
  bones: ['body', 'head', 'wingL', 'wingR', 'tail', 'legL', 'legR'],
  parent: { head: 'body', wingL: 'body', wingR: 'body', tail: 'body', legL: 'body', legR: 'body' },
  J: {
    body: [0, 0.13, 0.01],
    head: [0, 0.185, -0.085],
    wingL: [-0.058, 0.165, -0.035],
    wingR: [0.058, 0.165, -0.035],
    tail: [0, 0.15, 0.1],
    legL: [-0.03, 0.085, 0.015],
    legR: [0.03, 0.085, 0.015],
  },
  yxz: ['head', 'body'],
  zyx: ['wingL', 'wingR'], // (wings: twist, then sweep back / forward, then flap up / down)
  feet: { legL: [[-0.03, 0, -0.012]], legR: [[0.03, 0, -0.012]] },
  nose: [0, 0.19, -0.162],
  show: 110,
  radius: 0.35,
  runAt: [8, 9], // (it never runs)
  stride: [0.16, 0.16],
  half: 0.1,
  pitch: [0.3, 0.6],
  roll: [0, 0],
  pose: poseBird,
};
const PT = {
  white: new Color('#f6f7f9'),
  shade: new Color('#dde3ea'),
  tail: new Color('#1c1b1d'),
  beak: new Color('#1a1919'),
  eye: new Color('#0b0b0c'),
  comb: new Color('#d8352a'),
};
function buildPtarmigan(BI) {
  const { add, blend, tube, blob, spike, done } = makeBuilder(BI, 0.06);
  // white, a cool shade underneath
  const down = (lo, hi) => (x, y, z, o) => o.copy(PT.white).lerp(PT.shade, smooth(hi, lo, y) * 0.8);
  // a round body and a full breast
  add(blob([0, 0.13, 0.015], 0.07, 0.066, 0.112, 14, 10), down(0.07, 0.13), 'body');
  add(blob([0, 0.148, -0.05], 0.06, 0.058, 0.062, 12, 9), down(0.09, 0.15), 'body');
  // neck + head
  add(blob([0, 0.178, -0.08], 0.038, 0.036, 0.038, 10, 8), PT.white, (x, y, z) => blend('body', 'head', smooth(0.17, 0.19, y)));
  add(blob([0, 0.2, -0.1], 0.035, 0.035, 0.04, 12, 9), PT.white, 'head');
  // black beak, black eyes with a little black stripe, red eyebrows
  add(spike([0, 0.196, -0.137], [0, -0.25, -1], 0.026, 0.009, 6), PT.beak, 'head');
  for (const s of [-1, 1]) {
    add(blob([s * 0.026, 0.207, -0.114], 0.0065, 0.0065, 0.0065, 8, 6), PT.eye, 'head');
    add(tube([s * 0.011, 0.199, -0.135], [s * 0.026, 0.206, -0.116], [0.0035, 0.0045], 5), PT.eye, 'head');
    add(blob([s * 0.022, 0.221, -0.111], 0.009, 0.0055, 0.015, 8, 6), PT.comb, 'head');
  }
  // tail: a black fan under white feathers
  add(blob([0, 0.147, 0.15], 0.048, 0.01, 0.046, 10, 6), PT.tail, 'tail');
  add(blob([0, 0.158, 0.122], 0.046, 0.016, 0.042, 10, 6), PT.white, 'tail');
  // feathery legs and feet
  for (const s of [-1, 1]) {
    const L = s < 0 ? 'legL' : 'legR';
    add(tube([s * 0.03, 0.09, 0.015], [s * 0.03, 0.014, 0.0], [0.021, 0.017, 0.015], 8), down(0.0, 0.09), L);
    add(blob([s * 0.03, 0.008, -0.012], 0.02, 0.008, 0.03, 8, 6), PT.shade, L);
  }
  // the flight wings (built spread out to the side, a rounded white paddle; folded away on the ground)
  for (const s of [-1, 1]) {
    const span = [
      [0, 0, 0.048, 0.009],
      [0.06, 0, 0.056, 0.008],
      [0.14, 0, 0.052, 0.007],
      [0.2, 0, 0.04, 0.005],
      [0.232, 0, 0.022, 0.004],
      [0.242, 0, 0.004, 0.002],
    ];
    const w = loft(span, 10);
    w.rotateY(s < 0 ? -Math.PI / 2 : Math.PI / 2); // (span → out to the side, chord → back)
    w.translate(0, 0, 0.035);
    const J = PTARMIGAN.J[s < 0 ? 'wingL' : 'wingR'];
    w.translate(J[0], J[1], J[2]);
    add(w, down(J[1] - 0.01, J[1] + 0.005), s < 0 ? 'wingL' : 'wingR');
  }
  return done();
}

const KINDS = {
  rabbit: { def: RABBIT, build: buildRabbit },
  deer: { def: DEER, build: buildDeer },
  reindeer: { def: REINDEER, build: buildReindeer },
  goat: { def: GOAT, build: buildGoat },
  ptarmigan: { def: PTARMIGAN, build: buildPtarmigan },
};

// ---------------------------------------------------------------
//  A rig: one skeleton per kind, re-posed for each animal in turn
// ---------------------------------------------------------------
export function makeRig(kind) {
  const { def, build } = KINDS[kind];
  const BI = Object.fromEntries(def.bones.map((b, i) => [b, i]));
  const root = new Object3D();
  const bones = {};
  const list = [];
  for (const name of def.bones) {
    const b = new Bone();
    b.name = name;
    const p = def.J[name];
    const q = def.parent[name] ? def.J[def.parent[name]] : [0, 0, 0];
    b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    bones[name] = b;
    list.push(b);
  }
  for (const name of def.bones) if (def.parent[name]) bones[def.parent[name]].add(bones[name]);
  for (const name of def.yxz) bones[name].rotation.order = 'YXZ';
  for (const name of def.zyx || []) bones[name].rotation.order = 'ZYX';
  root.add(bones[def.bones[0]]);
  root.updateMatrixWorld(true);
  const inv = list.map((b) => b.matrixWorld.clone().invert());
  const rest = Object.fromEntries(def.bones.map((n) => [n, bones[n].position.clone()]));
  return { kind, def, BI, root, bones, list, inv, rest, geo: build(BI) };
}

// the bone matrices (world space, × the inverse bind) of the posed rig, into out at offset
const _m = new Matrix4();
export function rigMatrices(rig, out, at) {
  rig.root.updateMatrixWorld(true);
  for (let i = 0; i < rig.list.length; i++) {
    _m.multiplyMatrices(rig.list[i].matrixWorld, rig.inv[i]);
    _m.toArray(out, at + i * 16);
  }
}

// per-animal smoothed pose channels
export function makeLook(m, seed = 0) {
  return { phase: seed % 1, amp: 0, run: 0, graze: 0, alert: 0, look: 0, ear: [0, 0], twitch: 1 + seed * 3, earKick: [0, 0], tail: 0, antler: 0, pitch: 0, roll: 0 };
}

function resetBones(rig) {
  for (const n of rig.def.bones) {
    const b = rig.bones[n];
    b.position.copy(rig.rest[n]);
    b.rotation.set(0, 0, 0);
    b.scale.set(1, 1, 1);
  }
}

// ears: a twitch now and then (one ear, a quick flick back and forth)
function twitchEars(L, dt, rand) {
  L.twitch -= dt;
  if (L.twitch <= 0) {
    L.twitch = 1.2 + rand() * 4;
    L.earKick[rand() < 0.5 ? 0 : 1] = 1;
  }
  for (let i = 0; i < 2; i++) L.earKick[i] = Math.max(0, L.earKick[i] - dt * 4);
}
const kick = (k) => Math.sin(k * Math.PI * 2) * smooth(0, 0.2, k);

// pose the rig for animal m (sim) at (x, y, z, yaw) with smoothed channels L.
// to = where the player is (they look at you when alert). time for little idle motions.
// move the smoothed channels on (also for animals off screen, so they're right when they come into view)
export function stepLook(kind, L, m, x, z, yaw, dt, to, rand = Math.random) {
  const def = KINDS[kind].def;
  const an = m.anim;
  const sp = an.speed;
  L.graze += (an.graze - L.graze) * ease(6, dt);
  L.alert += (an.alert - L.alert) * ease(6, dt);
  L.amp += ((sp > 0.25 ? 1 : 0) - L.amp) * ease(sp > 0.25 ? 10 : 5, dt);
  const ru = smooth(def.runAt[0], def.runAt[1], sp);
  L.run += (ru - L.run) * ease(5, dt);
  const stride = mix(def.stride[0], def.stride[1], L.run);
  L.phase = (L.phase + (Math.max(sp, L.amp * 0.6) / stride) * dt) % 1;
  if (dt > 0) twitchEars(L, dt, rand);
  // look toward you when alert (the head / neck turns)
  const want = wrap(Math.atan2(-(to.x - x), -(to.z - z)) - yaw);
  L.look += (clamp(want, -1, 1) * L.alert * (1 - L.amp) - L.look) * ease(5, dt);
  if (def.bird) {
    // (the sim smooths these already) + the wingbeat: fast while flapping, slow while gliding
    L.fly = an.fly;
    L.flap = an.flap;
    L.land = an.land;
    L.bank = an.bank;
    L.wp = ((L.wp || 0) + dt * mix(2.5, 11, an.flap) * (an.fly > 0.02 ? 1 : 0)) % 1;
    if (L.seed === undefined) L.seed = L.phase;
  }
}

const _f = new Vector3();
export function poseAnimal(rig, L, m, x, y, z, yaw, dt, time, to, ground = groundHeight, rand = Math.random) {
  resetBones(rig);
  if (rig.def.bird) return poseBirdRig(rig, L, m, x, y, z, yaw, dt, time, to, ground, rand);
  const B = rig.bones;
  const def = rig.def;
  stepLook(rig.kind, L, m, x, z, yaw, dt, to, rand);
  // the slope: tip the body to follow the ground
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const half = def.half;
  const slope = Math.atan2(ground(x + fx * half, z + fz * half) - ground(x - fx * half, z - fz * half), half * 2);
  L.pitch += (clamp(slope, -def.pitch[0], def.pitch[0]) * def.pitch[1] - L.pitch) * ease(8, dt);
  // (and sideways, for the ones that stand on steep hillsides: the right side up when the ground is higher there)
  if (def.roll[1]) {
    const w = def.width || half * 0.5;
    const side = Math.atan2(ground(x - fz * w, z + fx * w) - ground(x + fz * w, z - fx * w), w * 2);
    L.roll += (clamp(side, -def.roll[0], def.roll[0]) * def.roll[1] - L.roll) * ease(8, dt);
  }
  rig.root.position.set(x, y, z);
  rig.root.rotation.set(0, yaw, 0, 'YXZ');
  const lift = def.pose(B, L, time, m, def);
  B.hips.rotation.x += L.pitch;
  if (def.roll[1]) B.hips.rotation.z += L.roll;
  // standing on a steep slope (def.fold): lower the body so the highest hoof reaches the ground and
  // bend the uphill legs to fit (only when still: a swinging leg mustn't pull the body down)
  const fk = (def.fold || 0) * (1 - L.amp);
  if (fk > 0.005) {
    footGaps(rig, ground);
    let lo = Infinity;
    let hi = -Infinity;
    for (const name in def.feet) {
      lo = Math.min(lo, GAP[name]);
      hi = Math.max(hi, GAP[name]);
    }
    const drop = Math.min(hi, lo + fk);
    B.hips.position.y -= drop;
    // the legs that end up in the ground fold; how much is found by halving (the hock's bend makes it uneven)
    const fold = [];
    for (const name in def.feet) {
      if (drop - GAP[name] < 0.003) continue;
      const lg = LEGS[name];
      fold.push({ name, lg, up0: B[lg.up].rotation.x, lo0: B[name].rotation.x, a: 0, b: 1.3 });
    }
    if (fold.length) {
      for (let it = 0; it < 7; it++) {
        for (const f of fold) {
          const th = (f.a + f.b) / 2;
          B[f.lg.up].rotation.x = f.up0 + (f.lg.front ? th : -th);
          B[f.name].rotation.x = f.lo0 + (f.lg.front ? -2 * th : 2 * th);
        }
        footGaps(rig, ground);
        for (const f of fold) {
          if (GAP[f.name] > 0) f.b = (f.a + f.b) / 2; // (folded too far: the hoof is off the ground)
          else f.a = (f.a + f.b) / 2;
        }
      }
    }
  }
  // keep the lowest foot on the ground (+ the hop's lift)
  B.hips.position.y += lift - footGaps(rig, ground);
}
// the legs (by their lower bone): the upper bone and whether it's a front leg (a knee) or a hind one (a hock)
const LEGS = { knL: { up: 'shL', front: true }, knR: { up: 'shR', front: true }, hkL: { up: 'hpL', front: false }, hkR: { up: 'hpR', front: false } };
// how high each foot is above the ground (into GAP); returns the lowest
const GAP = {};
function footGaps(rig, ground) {
  rig.root.updateMatrixWorld(true);
  let lo = Infinity;
  for (const name in rig.def.feet) {
    const i = rig.BI[name];
    _m.multiplyMatrices(rig.list[i].matrixWorld, rig.inv[i]);
    let g = Infinity;
    for (const q of rig.def.feet[name]) {
      _f.set(q[0], q[1], q[2]).applyMatrix4(_m);
      g = Math.min(g, _f.y - ground(_f.x, _f.z));
    }
    GAP[name] = g;
    lo = Math.min(lo, g);
  }
  return lo;
}

function poseRabbit(B, L, time) {
  const amp = L.amp;
  const run = L.run;
  const g = L.graze * (1 - amp);
  const a = L.alert * (1 - amp) * (1 - g);
  // ---- the hop: air, then front paws land, hind feet come forward, push off ----
  const AF = mix(0.5, 0.62, run); // share of the cycle in the air
  const ph = L.phase;
  const inAir = ph < AF;
  const u = inAir ? ph / AF : 0;
  const v = inAir ? 0 : (ph - AF) / (1 - AF);
  const H = mix(0.045, 0.2, run);
  const rise = inAir ? Math.sin(Math.PI * u) * H : 0;
  const pitch = inAir ? Math.cos(Math.PI * u) * 0.28 : -Math.cos(Math.PI * v) * 0.28;
  // hind legs: stretched back at push-off, swinging forward under the body to land, pushed back in stance
  const thigh = inAir ? mix(-0.95, 0.55, smooth(0.15, 0.95, u)) : mix(0.55, -0.95, smooth(0.15, 1, v));
  const foot = -Math.min(0, thigh) * 0.7;
  // front legs: tucked back after push-off, reaching forward to land, pushed back as the body passes
  const arm = inAir ? mix(-0.55, 0.75, smooth(0.25, 0.9, u)) : mix(0.75, -0.4, smooth(0, 0.8, v));
  B.hips.rotation.x += pitch * amp * mix(1, 1.3, run);
  B.hips.position.z -= Math.sin(pitch) * 0.02 * amp;
  for (const s of ['L', 'R']) {
    const off = s === 'L' ? 0 : 0.05 * run; // (a touch out of step when racing)
    B['thigh' + s].rotation.x += thigh * amp * (1 - off);
    B['foot' + s].rotation.x += foot * amp;
    B['arm' + s].rotation.x += arm * amp;
  }
  B.head.rotation.x += -pitch * 0.5 * amp - 0.12 * run;
  // ---- grazing: nose to the grass, nibbling ----
  B.chest.rotation.x += -0.22 * g;
  B.chest.position.y -= 0.008 * g;
  B.head.rotation.x += (-0.78 + Math.sin(time * 9.5) * 0.05) * g;
  // ---- alert: sits up tall, ears straight up, watching you ----
  B.hips.rotation.x += 0.6 * a;
  for (const s of ['L', 'R']) {
    B['thigh' + s].rotation.x += -0.6 * a;
    B['arm' + s].rotation.x += -0.5 * a;
  }
  B.chest.rotation.x += 0.12 * a;
  B.head.rotation.x += -0.62 * a;
  B.head.rotation.y = L.look;
  // ---- ears: back when racing, a little relaxed when grazing, twitches ----
  for (let i = 0; i < 2; i++) {
    const e = B[i ? 'earR' : 'earL'];
    const sd = i ? 1 : -1;
    e.rotation.x = 1.05 * amp * mix(0.3, 1, run) + 0.3 * g - 0.12 * a + kick(L.earKick[i]) * 0.35;
    e.rotation.z = -sd * (0.15 * g - 0.05 * a + kick(L.earKick[i]) * 0.1); // (+ = out to the side)
  }
  // tail flicks up when it runs
  B.tail.rotation.x = -0.5 * amp;
  // (breathing)
  B.chest.scale.setScalar(1 + Math.sin(time * 4.5) * 0.015);
  return rise * amp;
}

// a bird: y is where it is (in the air or on the ground). Near the ground (under 45 cm) it's blended
// onto its feet, both feet reaching the snow (on a side slope the lower leg bends to make room)
const LEG = 0.085; // (hip to foot)
function poseBirdRig(rig, L, m, x, y, z, yaw, dt, time, to, ground, rand) {
  const B = rig.bones;
  const def = rig.def;
  stepLook(rig.kind, L, m, x, z, yaw, dt, to, rand);
  const air = Math.max(0, y - ground(x, z));
  L.air = air;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const slope = Math.atan2(ground(x + fx * def.half, z + fz * def.half) - ground(x - fx * def.half, z - fz * def.half), def.half * 2);
  L.pitch += (clamp(slope, -def.pitch[0], def.pitch[0]) * def.pitch[1] * (1 - L.fly) - L.pitch) * ease(8, dt);
  rig.root.position.set(x, y, z);
  rig.root.rotation.set(0, yaw, 0, 'YXZ');
  def.pose(B, L, time, m, def);
  // on a slope the body follows it, the legs stay upright
  B.body.rotation.x += L.pitch;
  B.legL.rotation.x -= L.pitch;
  B.legR.rotation.x -= L.pitch;
  const fit = smooth(0.45, 0, air);
  if (fit > 0) {
    // (only the pose's own offset is corrected: in the air the feet are `air` up anyway)
    const lo = footGaps(rig, ground);
    B.body.position.y -= fit * (lo - air);
    const hi = Math.max(GAP.legL, GAP.legR) - lo;
    const drop = Math.min(hi, 0.045) * fit;
    if (drop > 0.001) {
      B.body.position.y -= drop;
      for (const n of ['legL', 'legR']) {
        const buried = drop - (GAP[n] - lo) * fit;
        if (buried > 0.0005) B[n].scale.y *= Math.max(0.3, 1 - buried / LEG);
      }
    }
  }
}

function poseBird(B, L, time) {
  const fly = L.fly;
  const gnd = 1 - fly;
  const air = L.air || 0;
  const amp = L.amp * gnd;
  const g = L.graze * gnd;
  const a = L.alert * gnd * (1 - g);
  // ---- on foot: little steps, the head bobbing ----
  const c = L.phase * TAU;
  B.legL.rotation.x = Math.sin(c) * 0.55 * amp;
  B.legR.rotation.x = Math.sin(c + Math.PI) * 0.55 * amp;
  B.head.position.z += Math.sin(c * 2) * 0.01 * amp;
  // crouching (legs folded under the feathers): frozen, or pecking
  const crouch = 0.33 * a + 0.25 * g;
  B.legL.scale.y = B.legR.scale.y = 1 - crouch;
  // pecking at the snow: body tipped forward (legs kept upright), head reaching down
  const pk = Math.max(0, Math.sin(time * 6.3 + L.seed * 20)) ** 6;
  B.body.rotation.x += -0.55 * g;
  B.legL.rotation.x += 0.55 * g;
  B.legR.rotation.x += 0.55 * g;
  B.head.rotation.x += (-0.55 - 0.6 * pk) * g;
  B.head.position.y -= 0.015 * g;
  B.head.position.z -= 0.012 * g;
  // frozen: head drawn in
  B.head.position.y -= 0.014 * a;
  B.head.position.z += 0.012 * a;
  B.head.rotation.y = L.look * 0.5 * (1 - a);
  // ---- flying: the wings open out and beat (or hold, bowed, in a glide) ----
  const spread = smooth(0, 0.6, fly);
  const beat = Math.sin(L.wp * TAU);
  const room = smooth(0, 0.6, air); // (low down, the downstroke is shallower: wingtips off the snow)
  const amt = beat > 0 ? 0.85 : 0.85 * mix(0.45, 1, room);
  const up = fly * (L.flap * (amt * beat + 0.15) - (1 - L.flap) * 0.12) + L.land * 0.4;
  const sweep = mix(1.35, 0.08 - 0.2 * L.land, spread);
  for (const [s, sd] of [['L', 1], ['R', -1]]) {
    const w = B['wing' + s];
    w.rotation.y = sd * sweep;
    w.rotation.z = -sd * up;
    w.rotation.x = fly * L.flap * Math.cos(L.wp * TAU) * 0.25; // (the feathers twist through each beat)
    w.scale.set(mix(0.2, 1, spread), 1, mix(0.45, 1, spread));
  }
  // legs tucked back once it's up, reaching down to land
  const tuck = fly * (-1.4 * smooth(0.05, 0.5, air) * (1 - L.land) + 0.35 * L.land);
  B.legL.rotation.x += tuck;
  B.legR.rotation.x += tuck;
  // body level, nose up flaring to land (not once it's down), banking into turns; head kept level
  const flare = 0.5 * L.land * smooth(0, 0.35, air);
  B.body.rotation.x += fly * (0.1 * L.flap * room + flare);
  B.body.rotation.z += L.bank * room;
  B.body.position.y += fly * beat * L.flap * -0.008 * room; // (each downstroke lifts it)
  B.head.rotation.x += -fly * (0.1 * L.flap * room + flare * 0.8);
  // tail fanned open in the air (the black shows), pressed down to brake
  B.tail.scale.set(1 + 0.6 * fly, 1, 1 + 0.15 * fly);
  B.tail.rotation.x = -0.35 * L.land * fly * room;
  // (breathing)
  B.body.scale.setScalar(1 + Math.sin(time * 3.3) * 0.012);
  return 0;
}

const GRAZE = [-2.05, 0.62, -0.1];
function poseDeer(B, L, time, m, def) {
  const amp = L.amp;
  const run = L.run;
  const g = L.graze * (1 - amp);
  const a = L.alert * (1 - amp * 0.5) * (1 - g);
  // ---- legs: walk (one at a time, back left → front left → back right → front right) → bounding run ----
  const legs = [
    ['hp', 'hk', 'L', 0, 0],
    ['sh', 'kn', 'L', 0.25, 0.5],
    ['hp', 'hk', 'R', 0.5, 0.07],
    ['sh', 'kn', 'R', 0.75, 0.57],
  ];
  const duty = mix(0.62, 0.34, run);
  const A = mix(0.32, 0.72, run);
  for (const [up, lo, s, wOff, rOff] of legs) {
    const c = (L.phase + mix(wOff, rOff, run) + 1) % 1;
    let ang;
    let bend;
    if (c < duty) {
      // stance: the hoof slides back under the body
      ang = mix(A, -A, c / duty);
      bend = 0;
    } else {
      // swing: fold up and reach forward
      const w = (c - duty) / (1 - duty);
      ang = mix(-A, A, smooth(0, 1, w));
      bend = Math.sin(Math.PI * w) * mix(0.75, 1.5, run);
    }
    const front = up === 'sh';
    // (a run reaches further forward with the front legs, further back with the hind ones)
    const lean = front ? 0.12 * run : -0.1 * run;
    B[up + s].rotation.x = (ang + lean) * amp;
    // the knee (front) folds the hoof back; the hock (hind) too, once the thigh swings forward
    B[lo + s].rotation.x = -bend * amp * (front ? 1 : 0.8) + (front ? 0 : Math.max(0, ang) * 0.3 * amp);
  }
  // body: on the run it rocks (the bob comes from keeping a hoof on the ground)
  const c2 = L.phase * TAU;
  B.hips.rotation.x += amp * run * Math.sin(c2 + 2.4) * 0.12;
  // ---- head and neck ----
  // walk: a nod each step; run: stretched forward
  B.neck.rotation.x += amp * (Math.sin(c2 * 2) * 0.04 * (1 - run) - 0.55 * run);
  B.head.rotation.x += amp * 0.35 * run;
  // grazing: neck right down, nose in the grass, chewing (def.graze: neck, head, chest, front legs)
  const GZ = def.graze || GRAZE;
  B.neck.rotation.x += GZ[0] * g;
  B.head.rotation.x += (GZ[1] + Math.sin(time * 3.1) * 0.06) * g;
  B.chest.rotation.x += GZ[2] * g;
  for (const s of ['L', 'R']) B['sh' + s].rotation.x += (GZ[3] ?? 0.1) * g; // (front legs braced a little forward)
  // alert: neck up tall, head level, looking at you
  B.neck.rotation.x += 0.22 * a;
  B.head.rotation.x += -0.12 * a;
  B.neck.rotation.y = L.look * 0.6;
  B.head.rotation.y = L.look * 0.5;
  // ears: forward and up on alert, back on the run, twitching
  for (let i = 0; i < 2; i++) {
    const e = B[i ? 'earR' : 'earL'];
    const sd = i ? 1 : -1;
    e.rotation.z = sd * (0.3 * a - 0.25 * run * amp) + kick(L.earKick[i]) * 0.3 * sd;
    e.rotation.x = -0.35 * a + 0.4 * run * amp;
  }
  // tail: flagged up when it runs (the white underside shows)
  L.tail += ((amp * run > 0.3 ? 1 : 0) - L.tail) * 0.15;
  B.tail.rotation.x = -1.6 * L.tail + Math.sin(time * 2.3) * 0.08 * (1 - L.tail);
  // antlers only on the stags
  B.antler.scale.setScalar(m.stag || def.antlers === 'all' ? 1 : 0.0001);
  // (breathing)
  B.chest.scale.set(1 + Math.sin(time * 2.2) * 0.01, 1 + Math.sin(time * 2.2) * 0.01, 1);
  return 0;
}

// ---------------------------------------------------------------
//  The instanced, texture-skinned draw (one mesh per kind)
// ---------------------------------------------------------------
function skinPatch(mat, tex, key) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uBones = { value: tex };
    s.vertexShader = s.vertexShader
      .replace(
        'void main() {',
        `attribute vec4 aBi;
attribute vec4 aBw;
uniform highp sampler2D uBones;
mat4 wBone(float b) {
  int x = int(b + 0.5) * 4;
  int y = gl_InstanceID;
  return mat4(texelFetch(uBones, ivec2(x, y), 0), texelFetch(uBones, ivec2(x + 1, y), 0), texelFetch(uBones, ivec2(x + 2, y), 0), texelFetch(uBones, ivec2(x + 3, y), 0));
}
void main() {
  mat4 wSkin = wBone(aBi.x) * aBw.x + wBone(aBi.y) * aBw.y + wBone(aBi.z) * aBw.z + wBone(aBi.w) * aBw.w;`,
      )
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = normalize((wSkin * vec4(objectNormal, 0.0)).xyz);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = (wSkin * vec4(transformed, 1.0)).xyz;');
  };
  mat.customProgramCacheKey = () => key;
}

function makeDraw(kind, max) {
  const rig = makeRig(kind);
  const nB = rig.list.length;
  const src = rig.geo;
  const geo = new InstancedBufferGeometry();
  geo.setIndex(src.index);
  for (const n of ['position', 'normal', 'color']) geo.setAttribute(n, src.attributes[n]);
  geo.setAttribute('aBi', src.attributes.skinIndex);
  geo.setAttribute('aBw', src.attributes.skinWeight);
  geo.instanceCount = 0;
  const data = new Float32Array(nB * 16 * max);
  const tex = new DataTexture(data, nB * 4, max, RGBAFormat, FloatType);
  tex.minFilter = tex.magFilter = NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  skinPatch(mat, tex, `wr-wild-${kind}`);
  const depth = new MeshDepthMaterial();
  skinPatch(depth, tex, `wr-wild-${kind}-depth`);
  const mesh = new Mesh(geo, mat);
  mesh.name = `wild-${kind}`;
  mesh.customDepthMaterial = depth;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false; // (we cull each animal ourselves)
  mesh.visible = false;
  return { rig, mesh, data, tex, nB, max };
}

export function createWildlifeView(W) {
  const group = new Group();
  group.name = 'wildlife';
  const draws = {};
  for (const kind of Object.keys(KINDS)) {
    const n = W.list.filter((m) => m.kind === kind).length;
    if (!n) continue;
    draws[kind] = makeDraw(kind, n);
    group.add(draws[kind].mesh);
  }
  const looks = new Map();
  W.list.forEach((m, i) => looks.set(m, makeLook(m, (i * 0.618) % 1)));
  const frustum = new Frustum();
  const _pm = new Matrix4();
  const _s = new Sphere();
  let shown = 0;
  return {
    group,
    get shown() {
      return shown;
    },
    // alpha = how far between the last two sim steps; to = the player's position
    update(dt, time, alpha, camera, to) {
      camera.updateMatrixWorld();
      _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(_pm);
      const cx = camera.position.x;
      const cz = camera.position.z;
      shown = 0;
      for (const kind in draws) {
        const D = draws[kind];
        const def = D.rig.def;
        let n = 0;
        for (const m of W.list) {
          if (m.kind !== kind) continue;
          const L = looks.get(m);
          const x = m.px + (m.x - m.px) * alpha;
          const z = m.pz + (m.z - m.pz) * alpha;
          if (Math.hypot(x - cx, z - cz) > def.show) {
            L.amp = 0;
            continue;
          }
          let y = m.py + (m.y - m.py) * alpha;
          if (m.air !== undefined) y += m.pair + (m.air - m.pair) * alpha; // (a bird in the air)
          _s.center.set(x, y + def.radius * 0.5, z);
          _s.radius = def.radius;
          const yaw = m.pyaw + wrap(m.yaw - m.pyaw) * alpha;
          if (!frustum.intersectsSphere(_s)) {
            // (off screen: only keep its channels moving, no bones)
            stepLook(kind, L, m, x, z, yaw, dt, to);
            continue;
          }
          poseAnimal(D.rig, L, m, x, y, z, yaw, dt, time, to);
          rigMatrices(D.rig, D.data, n * D.nB * 16);
          n++;
        }
        D.mesh.geometry.instanceCount = n;
        D.mesh.visible = n > 0;
        if (n) D.tex.needsUpdate = true;
        shown += n;
      }
    },
  };
}
