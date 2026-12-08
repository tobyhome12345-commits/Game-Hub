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

const KINDS = { rabbit: { def: RABBIT, build: buildRabbit }, deer: { def: DEER, build: buildDeer } };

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
}

const _f = new Vector3();
export function poseAnimal(rig, L, m, x, y, z, yaw, dt, time, to, ground = groundHeight, rand = Math.random) {
  resetBones(rig);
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
  // keep the lowest foot on the ground (+ the hop's lift)
  rig.root.updateMatrixWorld(true);
  let lo = Infinity;
  for (const name in rig.def.feet) {
    const i = rig.BI[name];
    _m.multiplyMatrices(rig.list[i].matrixWorld, rig.inv[i]);
    for (const q of rig.def.feet[name]) {
      _f.set(q[0], q[1], q[2]).applyMatrix4(_m);
      lo = Math.min(lo, _f.y - ground(_f.x, _f.z));
    }
  }
  B.hips.position.y += lift - lo;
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
  // grazing: neck right down, nose in the grass, chewing
  B.neck.rotation.x += -2.05 * g;
  B.head.rotation.x += (0.62 + Math.sin(time * 3.1) * 0.06) * g;
  B.chest.rotation.x += -0.1 * g;
  for (const s of ['L', 'R']) B['sh' + s].rotation.x += 0.1 * g; // (front legs braced a little forward)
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
          const y = m.py + (m.y - m.py) * alpha;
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
