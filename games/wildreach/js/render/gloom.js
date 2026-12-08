// =============================================================
//  GLOOM — how the shadow creatures and the gloom seals look
// =============================================================
//  A Gloomling is ONE small skinned mesh (16 bones, one draw call),
//  built by code: a hunched body that walks on long knuckled arms, a
//  mane of smoky spikes, a wide head with three violet eyes and a
//  glowing mouth slit, short back legs and a wispy tail. The material
//  is a MeshStandardMaterial with a few extras:
//   - `glow` per vertex (eyes, mouth, claw and spike tips)
//   - a violet rim so they read against the green meadow
//   - a white flash when hit, and a dissolve when beaten
//  All creatures share one compiled shader (customProgramCacheKey).
//  Smoke rising off them is ONE Points cloud for every creature.
//
//  A gloom seal is a cage of dark thorns round the Sky Shard plus a
//  violet barrier dome. Unbinding it turns the thorns gold from the
//  bottom up; breaking it throws them outwards and dissolves them.
// =============================================================

import {
  Group, Bone, Skeleton, SkinnedMesh, BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, MeshStandardMaterial,
  SphereGeometry, CylinderGeometry, ConeGeometry, Vector3, Quaternion, Color, Sphere, Points, ShaderMaterial, BufferAttribute,
  CatmullRomCurve3, Mesh, AdditiveBlending, NormalBlending, FrontSide, LatheGeometry, Vector2, InstancedMesh, DynamicDrawUsage,
  Matrix4,
} from 'three';
import { groundHeight } from '../core/terrain.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (k, dt) => 1 - Math.exp(-dt * k);

// ---------------------------------------------------------------
//  The skeleton (rest pose: arms and legs hang straight down)
// ---------------------------------------------------------------
const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'jaw', 'shL', 'elL', 'shR', 'elR', 'hipL', 'kneeL', 'hipR', 'kneeR', 'tail1', 'tail2'];
const PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', jaw: 'head', shL: 'chest', elL: 'shL', shR: 'chest', elR: 'shR', hipL: 'hips', kneeL: 'hipL', hipR: 'hips', kneeR: 'hipR', tail1: 'hips', tail2: 'tail1' };
// joint positions (model space, metres; the front is -z, the ground y = 0)
const J = {
  hips: [0, 0.6, 0.26],
  spine: [0, 0.69, 0.0],
  chest: [0, 0.8, -0.26],
  neck: [0, 0.9, -0.42],
  head: [0, 0.88, -0.56],
  jaw: [0, 0.83, -0.56],
  shL: [-0.25, 0.84, -0.3],
  elL: [-0.29, 0.45, -0.3],
  shR: [0.25, 0.84, -0.3],
  elR: [0.29, 0.45, -0.3],
  hipL: [-0.16, 0.56, 0.32],
  kneeL: [-0.18, 0.33, 0.2],
  hipR: [0.16, 0.56, 0.32],
  kneeR: [0.18, 0.33, 0.2],
  tail1: [0, 0.62, 0.46],
  tail2: [0, 0.58, 0.82],
};
const BI = Object.fromEntries(BONES.map((b, i) => [b, i]));

// ---------------------------------------------------------------
//  The model (built once, shared by every Gloomling)
// ---------------------------------------------------------------
const C = {
  body: new Color('#1b1526'),
  belly: new Color('#2b2238'),
  mane: new Color('#120d1b'),
  tip: new Color('#5d3a8f'),
  claw: new Color('#0d0a12'),
  eye: new Color('#d6a8ff'),
  mouth: new Color('#9a4dff'),
};

// the shape helpers, for any skeleton (BI: bone name -> index)
function makeBuilder(BI) {
  const pos = [];
  const nor = [];
  const col = [];
  const glo = [];
  const si = [];
  const sw = [];
  const idx = [];
  const _c = new Color();
  // a few noisy blotches so the dark body isn't flat
  const blot = (x, y, z) => 0.85 + 0.3 * (0.5 + 0.5 * Math.sin(x * 23.1 + y * 17.3) * Math.sin(z * 19.7 - y * 11.1));
  function add(geo, color, weights, glow = 0) {
    const g = geo.index ? geo : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    const base = pos.length / 3;
    const P = g.attributes.position;
    const N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i);
      const y = P.getY(i);
      const z = P.getZ(i);
      pos.push(x, y, z);
      nor.push(N.getX(i), N.getY(i), N.getZ(i));
      const c = typeof color === 'function' ? color(x, y, z, _c) : color;
      const k = blot(x, y, z) * (0.8 + 0.2 * (N.getY(i) * 0.5 + 0.5));
      col.push(c.r * k, c.g * k, c.b * k);
      glo.push(typeof glow === 'function' ? glow(x, y, z) : glow);
      let w = typeof weights === 'string' ? weights : weights(x, y, z);
      if (typeof w === 'string') w = [[w, 1]]; // (one bone by name)
      for (let j = 0; j < 4; j++) {
        si.push(w[j] ? BI[w[j][0]] : 0);
        sw.push(w[j] ? w[j][1] : 0);
      }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) idx.push(base + i);
  }
  const blend = (a, b, t) => (t <= 0.001 ? [[a, 1]] : t >= 0.999 ? [[b, 1]] : [[a, 1 - t], [b, t]]);
  // a cylinder from a to b (radius r0 at a, r1 at b)
  const _u = new Vector3(0, 1, 0);
  const _q = new Quaternion();
  function limb(a, b, r0, r1, seg = 8) {
    const A = new Vector3(...a);
    const B = new Vector3(...b);
    const d = B.clone().sub(A);
    const g = new CylinderGeometry(r1, r0, d.length(), seg, 3);
    _q.setFromUnitVectors(_u, d.clone().normalize());
    g.applyQuaternion(_q);
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    return g;
  }
  // a smooth tube from a to b whose radius follows `prof` (rings spread evenly), ends rounded
  function tube(a, b, prof, seg = 10) {
    const A = new Vector3(...a);
    const B = new Vector3(...b);
    const d = B.clone().sub(A);
    const L = d.length();
    const p = [];
    const ix = [];
    const n = prof.length;
    // rings: a rounded cap, the profile, a rounded cap
    const rings = [[-prof[0] * 0.55, prof[0] * 0.05], [-prof[0] * 0.35, prof[0] * 0.75]];
    for (let i = 0; i < n; i++) rings.push([(i / (n - 1)) * L, prof[i]]);
    rings.push([L + prof[n - 1] * 0.35, prof[n - 1] * 0.75], [L + prof[n - 1] * 0.55, prof[n - 1] * 0.05]);
    for (const [y, r] of rings) {
      for (let j = 0; j <= seg; j++) {
        const t = (j / seg) * Math.PI * 2;
        p.push(Math.cos(t) * r, y, Math.sin(t) * r);
      }
    }
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const q = i * (seg + 1) + j;
        const w = q + seg + 1;
        ix.push(q, w, q + 1, w, w + 1, q + 1);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(p, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    _q.setFromUnitVectors(_u, d.normalize());
    g.applyQuaternion(_q);
    g.translate(A.x, A.y, A.z);
    return g;
  }
  function blob(c, rx, ry, rz, w = 10, h = 8) {
    return new SphereGeometry(1, w, h).scale(rx, ry, rz).translate(c[0], c[1], c[2]);
  }
  function spike(base, dir, len, r, seg = 5) {
    const D = new Vector3(...dir).normalize();
    const g = new ConeGeometry(r, len, seg, 1);
    g.translate(0, len / 2, 0);
    _q.setFromUnitVectors(_u, D);
    g.applyQuaternion(_q);
    g.translate(base[0], base[1], base[2]);
    return g;
  }
  // glow toward a spike's tip (in world terms: how far along base -> tip)
  const tipGlow = (base, dir, len, amt) => {
    const D = new Vector3(...dir).normalize();
    return (x, y, z) => amt * smooth(0.55, 1, ((x - base[0]) * D.x + (y - base[1]) * D.y + (z - base[2]) * D.z) / len);
  };
  const tipCol = (base, dir, len, from, to) => {
    const D = new Vector3(...dir).normalize();
    return (x, y, z, out) => out.copy(from).lerp(to, smooth(0.4, 1, ((x - base[0]) * D.x + (y - base[1]) * D.y + (z - base[2]) * D.z) / len));
  };
  function done() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    g.setAttribute('glow', new Float32BufferAttribute(glo, 1));
    g.setAttribute('skinIndex', new Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(sw, 4));
    g.setIndex(idx);
    return g;
  }
  return { add, blend, limb, tube, blob, spike, tipGlow, tipCol, done };
}

// the Gloom Warden: the same body (drawn 2.3× bigger) in stone armour, with a crystal
// growing out of its back that blazes when it's open after a slam. Crystal vertices get
// glow ≥ 2 (2 + brightness): the shader lights them with uCore instead of uEyes
const WC = {
  plate: new Color('#3d3849'),
  edge: new Color('#6a6080'),
  crystal: new Color('#a978ff'),
  deep: new Color('#4b2a86'),
};
function wardenParts({ add, blend, limb, blob, spike, tipGlow, tipCol }) {
  const back = (bx, by, bz) => (bz > 0.13 ? blend('hips', 'spine', smooth(0.3, 0.0, bz)) : blend('spine', 'chest', smooth(0.1, -0.2, bz)));
  const plateCol = (cy) => (x, y, z, out) => out.copy(WC.plate).lerp(WC.edge, smooth(0.7, 1, Math.abs(y - cy) / 0.06) * 0.6);
  // overlapping stone plates down the back (top of the body: y = 0.66 + (0.2 - z) * 0.32 + 0.18)
  for (const [z, w, l] of [[-0.3, 0.25, 0.13], [-0.08, 0.24, 0.13], [0.14, 0.21, 0.12], [0.34, 0.15, 0.1]]) {
    const y = 0.66 + (0.2 - z) * 0.32 + 0.15;
    add(blob([0, y, z], w, 0.06, l, 12, 6), plateCol(y), back);
  }
  // the crystal: a cluster bursting out between the shoulder blades
  const core = (base, dir, len, amt) => (x, y, z) => 2 + amt * (0.35 + 0.65 * tipGlow(base, dir, len, 1)(x, y, z));
  for (const [dx, dz, ux, uy, uz, len, r] of [
    [0, -0.14, 0, 1, 0.3, 0.42, 0.075],
    [0.09, -0.08, 0.45, 0.85, 0.45, 0.3, 0.06],
    [-0.09, -0.09, -0.45, 0.85, 0.4, 0.32, 0.06],
    [0.05, 0.02, 0.2, 0.7, 0.9, 0.24, 0.05],
    [-0.06, 0.0, -0.25, 0.75, 0.85, 0.22, 0.05],
    [0, -0.24, 0, 0.8, -0.35, 0.2, 0.045],
  ]) {
    const base = [dx, 0.66 + (0.2 - (-0.12 + dz)) * 0.32 + 0.12, -0.12 + dz];
    const dir = [ux, uy, uz];
    add(spike(base, dir, len, r, 5), tipCol(base, dir, len, WC.deep, WC.crystal), (bx, by, bz) => blend('spine', 'chest', smooth(0.1, -0.2, bz)), core(base, dir, len, 1));
  }
  add(blob([0, 0.97, -0.13], 0.15, 0.05, 0.13, 10, 6), WC.deep, back, () => 2.5);
  // shoulder plates with stone spikes, bracers, a heavy brow and plated haunches
  for (const [s, sh, el, hip] of [
    [-1, 'shL', 'elL', 'hipL'],
    [1, 'shR', 'elR', 'hipR'],
  ]) {
    add(blob([s * 0.28, 0.9, -0.3], 0.17, 0.08, 0.18, 12, 7), plateCol(0.9), (bx, by) => blend('chest', sh, smooth(0.95, 0.85, by)));
    for (const [oz, len] of [[-0.06, 0.16], [0.08, 0.12]]) {
      const base = [s * 0.33, 0.95, -0.3 + oz];
      const dir = [s * 0.7, 0.8, 0.25];
      add(spike(base, dir, len, 0.035, 5), tipCol(base, dir, len, WC.plate, WC.edge), (bx, by) => blend('chest', sh, smooth(0.95, 0.85, by)));
    }
    add(limb([s * 0.295, 0.4, -0.3], [s * 0.3, 0.17, -0.31], 0.118, 0.1, 10), plateCol(0.29), el);
    add(blob([s * 0.17, 0.6, 0.3], 0.135, 0.075, 0.16, 10, 6), plateCol(0.6), (bx, by) => blend('hips', hip, smooth(0.66, 0.5, by)));
  }
  add(blob([0, 0.985, -0.66], 0.19, 0.045, 0.11, 12, 6), plateCol(0.985), 'head');
}

function buildGeometry(warden = false) {
  const { add, blend, limb, tube, blob, spike, tipGlow, tipCol, done } = makeBuilder(BI);

  // ---- the body: one lofted shape from the tail root to the shoulders ----
  {
    // [z, centre y, half width, half height]
    const S = [
      [0.56, 0.62, 0.02, 0.02],
      [0.52, 0.62, 0.1, 0.1],
      [0.42, 0.63, 0.17, 0.16],
      [0.26, 0.65, 0.2, 0.19],
      [0.08, 0.7, 0.2, 0.2],
      [-0.1, 0.77, 0.24, 0.22],
      [-0.26, 0.82, 0.29, 0.22],
      [-0.38, 0.85, 0.27, 0.19],
      [-0.46, 0.87, 0.18, 0.14],
      [-0.5, 0.88, 0.02, 0.02],
    ];
    const R = 14;
    const p = [];
    const ix = [];
    for (let i = 0; i < S.length; i++) {
      const [z, cy, hw, hh] = S[i];
      for (let j = 0; j <= R; j++) {
        const a = (j / R) * Math.PI * 2;
        // (a flatter belly)
        const s = Math.sin(a);
        p.push(Math.cos(a) * hw, cy + s * hh * (s > 0 ? 1 : 0.88), z);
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
    add(
      g,
      (x, y, z, out) => out.copy(C.body).lerp(C.belly, smooth(0.05, -0.15, y - (0.7 - z * 0.25)) * 0.8),
      (x, y, z) => (z > 0.13 ? blend('hips', 'spine', smooth(0.3, 0.0, z)) : blend('spine', 'chest', smooth(0.1, -0.2, z))),
    );
  }
  // ---- the mane: smoky spikes along the back and shoulders, swept backwards ----
  if (warden) wardenParts({ add, blend, limb, tube, blob, spike, tipGlow, tipCol });
  else {
    const M = [
      [-0.36, 0.0, 0.2, 0.06],
      [-0.3, -0.12, 0.17, 0.05],
      [-0.3, 0.12, 0.17, 0.05],
      [-0.22, 0.0, 0.24, 0.065],
      [-0.16, -0.17, 0.16, 0.05],
      [-0.16, 0.17, 0.16, 0.05],
      [-0.08, 0.0, 0.22, 0.06],
      [0.0, -0.13, 0.13, 0.045],
      [0.0, 0.13, 0.13, 0.045],
      [0.08, 0.0, 0.17, 0.05],
      [0.2, 0.0, 0.13, 0.04],
      [0.3, 0.0, 0.1, 0.035],
      [-0.4, -0.2, 0.12, 0.045],
      [-0.4, 0.2, 0.12, 0.045],
    ];
    for (const [z, x, len, r] of M) {
      // the top of the body there
      const y = 0.66 + (0.2 - z) * 0.32 + 0.18 - Math.abs(x) * 0.35;
      const base = [x, y - 0.03, z];
      const dir = [x * 1.6, 0.85, 0.75];
      add(spike(base, dir, len, r), tipCol(base, dir, len, C.mane, C.tip), (bx, by, bz) => (bz > 0.13 ? blend('hips', 'spine', smooth(0.3, 0.0, bz)) : blend('spine', 'chest', smooth(0.1, -0.2, bz))), tipGlow(base, dir, len, 0.35));
    }
  }
  // ---- neck + head ----
  add(limb([0, 0.86, -0.36], [0, 0.89, -0.52], 0.15, 0.12, 10), C.body, (x, y, z) => blend('chest', 'neck', smooth(-0.38, -0.5, z)));
  add(blob([0, 0.9, -0.6], 0.17, 0.12, 0.15, 12, 9), C.body, 'head');
  // brow ridge + snout
  add(blob([0, 0.95, -0.69], 0.16, 0.045, 0.06, 10, 6), C.mane, 'head');
  add(blob([0, 0.88, -0.72], 0.11, 0.07, 0.09, 10, 7), C.body, 'head');
  // the jaw (opens when it lunges)
  add(blob([0, 0.8, -0.66], 0.13, 0.045, 0.12, 10, 6), C.belly, 'jaw');
  // mouth slit glow (lower lip edge) and the three eyes
  add(blob([0, 0.835, -0.765], 0.085, 0.012, 0.02, 10, 4), C.mouth, 'head', 0.6);
  add(blob([0, 0.825, -0.76], 0.075, 0.01, 0.02, 10, 4), C.mouth, 'jaw', 0.6);
  for (const [ex, ey, ez, er] of [
    [-0.075, 0.925, -0.735, 0.026],
    [0.075, 0.925, -0.735, 0.026],
    [0, 0.965, -0.72, 0.02],
  ]) {
    add(blob([ex, ey, ez], er, er * 0.7, er * 0.6, 8, 6), C.eye, 'head', 1);
  }
  // horns swept back
  for (const s of [-1, 1]) {
    const base = [s * 0.1, 0.97, -0.58];
    const dir = [s * 0.45, 0.45, 1];
    add(spike(base, dir, 0.24, 0.035, 6), tipCol(base, dir, 0.24, C.mane, C.tip), 'head', tipGlow(base, dir, 0.24, 0.3));
  }
  // ---- arms: long, ending in big knuckled fists with claws ----
  for (const [s, sh, el] of [
    [-1, 'shL', 'elL'],
    [1, 'shR', 'elR'],
  ]) {
    const x = s * 0.27;
    // a heavy shoulder, a muscly upper arm, a thick forearm narrowing to the wrist, a big fist
    add(blob([s * 0.25, 0.8, -0.3], 0.13, 0.14, 0.14), C.body, (bx, by) => blend('chest', sh, smooth(0.88, 0.74, by)));
    add(tube([s * 0.25, 0.8, -0.3], [s * 0.29, 0.45, -0.3], [0.11, 0.115, 0.1, 0.08]), C.body, (bx, by) => (by > 0.52 ? [[sh, 1]] : blend(sh, el, smooth(0.52, 0.42, by))));
    add(tube([s * 0.29, 0.45, -0.3], [s * 0.3, 0.11, -0.31], [0.085, 0.1, 0.09, 0.07, 0.06]), C.body, (bx, by) => (by > 0.47 ? [[sh, 1]] : el));
    add(blob([x + s * 0.03, 0.075, -0.33], 0.085, 0.07, 0.09, 10, 7), C.mane, el);
    for (const k of [-1, 0, 1]) {
      const base = [x + s * 0.03 + k * 0.035, 0.05, -0.37];
      const dir = [k * 0.15, -0.5, -1];
      add(spike(base, dir, 0.09, 0.014, 4), tipCol(base, dir, 0.09, C.claw, C.tip), el, tipGlow(base, dir, 0.09, 0.5));
    }
    // a couple of spikes on the forearm
    const fb = [s * 0.33, 0.34, -0.28];
    const fd = [s * 0.8, 0.4, 0.6];
    add(spike(fb, fd, 0.11, 0.025, 4), tipCol(fb, fd, 0.11, C.mane, C.tip), el, tipGlow(fb, fd, 0.11, 0.25));
  }
  // ---- back legs: short and crouched ----
  for (const [s, hip, knee] of [
    [-1, 'hipL', 'kneeL'],
    [1, 'hipR', 'kneeR'],
  ]) {
    // a big haunch, the thigh forward to the knee, the shin back down to the foot (like a dog's hind leg)
    add(blob([s * 0.15, 0.52, 0.3], 0.12, 0.15, 0.15), C.body, (bx, by) => blend('hips', hip, smooth(0.62, 0.46, by)));
    add(tube([s * 0.16, 0.54, 0.31], [s * 0.18, 0.33, 0.2], [0.1, 0.095, 0.075]), C.body, (bx, by) => (by > 0.37 ? [[hip, 1]] : blend(hip, knee, smooth(0.37, 0.3, by))));
    add(tube([s * 0.18, 0.33, 0.2], [s * 0.18, 0.06, 0.34], [0.07, 0.06, 0.045]), C.body, (bx, by) => (by > 0.36 ? [[hip, 1]] : knee));
    add(blob([s * 0.18, 0.04, 0.29], 0.06, 0.038, 0.1, 8, 6), C.mane, knee);
    for (const k of [-1, 1]) {
      const base = [s * 0.18 + k * 0.03, 0.03, 0.2];
      add(spike(base, [0, -0.3, -1], 0.06, 0.012, 4), C.claw, knee, 0.2);
    }
  }
  // ---- the tail: two bones, ending in a wisp ----
  add(tube([0, 0.62, 0.46], [0, 0.59, 0.82], [0.09, 0.07, 0.05]), C.body, (x, y, z) => blend('tail1', 'tail2', smooth(0.74, 0.86, z)));
  add(tube([0, 0.59, 0.82], [0, 0.55, 1.12], [0.05, 0.035, 0.015]), (x, y, z, out) => out.copy(C.body).lerp(C.tip, smooth(0.95, 1.12, z)), 'tail2', (x, y, z) => 0.3 * smooth(0.98, 1.12, z));
  for (const s of [-1, 1]) {
    const base = [0, 0.6, 0.86];
    const dir = [s * 0.5, 0.4, 1];
    add(spike(base, dir, 0.16, 0.025, 4), tipCol(base, dir, 0.16, C.mane, C.tip), 'tail2', tipGlow(base, dir, 0.16, 0.3));
  }
  return done();
}

// ---------------------------------------------------------------
//  The material: standard + glow + violet rim + hit flash + dissolve
// ---------------------------------------------------------------
const NOISE = /* glsl */ `
float gh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gn(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gh(i), gh(i + vec3(1, 0, 0)), f.x), mix(gh(i + vec3(0, 1, 0)), gh(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(gh(i + vec3(0, 0, 1)), gh(i + vec3(1, 0, 1)), f.x), mix(gh(i + vec3(0, 1, 1)), gh(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`;
function gloomMaterial() {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  const u = { uEyes: { value: 1 }, uFade: { value: 0 }, uHurt: { value: 0 }, uRim: { value: 1 }, uCore: { value: 0 } };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uEyes, uFade, uHurt, uRim, uCore;\nvarying float vGlow;\nvarying vec3 vObj;\n${NOISE}`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
  float dn = gn(vObj * 9.0) * 0.65 + gn(vObj * 23.0) * 0.35;
  if (uFade > 0.0 && dn < uFade * 1.05) discard;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  vec3 vio = vec3(0.6, 0.3, 1.0);
  float fr = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  totalEmissiveRadiance += vio * (fr * fr * fr) * 0.5 * uRim;
  float gl = vGlow < 1.5 ? vGlow : 0.0;
  float core = vGlow < 1.5 ? 0.0 : vGlow - 2.0; // (the Warden's crystal)
  totalEmissiveRadiance += mix(vio, vec3(1.0, 0.85, 1.0), clamp(gl - 0.9, 0.0, 0.1) * 3.0) * gl * uEyes * 1.6;
  totalEmissiveRadiance += mix(vio, vec3(1.0, 0.82, 1.0), clamp(uCore - 1.2, 0.0, 1.0) * core) * core * uCore * 1.8;
  totalEmissiveRadiance += vec3(1.0, 0.9, 1.0) * uHurt * 0.8;
  if (uFade > 0.0) totalEmissiveRadiance += vio * 3.0 * (1.0 - smoothstep(uFade * 1.05, uFade * 1.05 + 0.08, dn));`,
      );
  };
  m.customProgramCacheKey = () => 'gloom-creature-2';
  return m;
}

// ---------------------------------------------------------------
//  One Gloomling (bones + mesh), posed from the creature sim
// ---------------------------------------------------------------
let GEO = null;
let WGEO = null;
const WS = 2.3; // the Warden's size (× a Gloomling)
function makeGloomling(warden = false) {
  if (warden) WGEO ||= buildGeometry(true);
  else GEO ||= buildGeometry();
  const mat = gloomMaterial();
  const mesh = new SkinnedMesh(warden ? WGEO : GEO, mat);
  mesh.castShadow = true;
  const bones = {};
  const list = [];
  for (const name of BONES) {
    const b = new Bone();
    b.name = name;
    const p = J[name];
    const q = PARENT[name] ? J[PARENT[name]] : [0, 0, 0];
    b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    bones[name] = b;
    list.push(b);
  }
  for (const name of BONES) if (PARENT[name]) bones[PARENT[name]].add(bones[name]);
  mesh.add(bones.hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(list));
  mesh.boundingSphere = new Sphere(new Vector3(0, 0.5, -0.1), 1.8);
  const rest = {};
  for (const name of BONES) rest[name] = bones[name].position.clone();
  const root = new Group();
  root.add(mesh);
  if (warden) root.scale.setScalar(WS);
  const v = { kind: warden ? 'warden' : 'gloomling', scale: warden ? WS : 1, root, mesh, mat, bones, rest, phase: Math.random() * 6, wind: 0, lunge: 0, hurt: 0, alert: 0, run: 0, amp: 0, pitch: 0, head: 0, tilt: 0, dead: 0, t: Math.random() * 10 };
  if (warden) Object.assign(v, { sleep: 1, sw: 0, sh: 0, sl: 0, sd: 0, open: 0, roar: 0, roarAt: null });
  return v;
}
const makeWarden = () => makeGloomling(true);

function pose(v, c, dt, alpha) {
  const B = v.bones;
  const R = v.rest;
  v.t += dt;
  const t = v.t;
  // where it is (between the last two sim steps)
  const x = c.px + (c.x - c.px) * alpha;
  const z = c.pz + (c.z - c.pz) * alpha;
  const y = c.py + (c.y - c.py) * alpha;
  const yaw = c.pyaw + wrap(c.yaw - c.pyaw) * alpha;
  v.root.position.set(x, y, z);
  v.root.rotation.y = yaw;
  // (called up by the Warden: it rises out of the ground)
  if (v.rise !== undefined && v.rise < 1) {
    v.rise = Math.min(1, v.rise + dt / 0.7);
    v.root.position.y -= (1 - smooth(0, 1, v.rise)) * 1.1;
  }
  // smoothed pose channels (the Warden: its speed in its own size)
  const S = v.scale;
  const boss = c.K.boss;
  const sp = c.anim.speed / S;
  v.amp += (clamp(sp / 1.2, 0, 1) - v.amp) * ease(10, dt);
  v.run += (smooth(2.2, 3.8, sp) - v.run) * ease(6, dt);
  v.wind += ((c.state === 'windup' && !boss ? 1 : 0) - v.wind) * ease(c.state === 'windup' ? 9 : 14, dt);
  v.lunge += ((c.state === 'lunge' ? 1 : 0) - v.lunge) * ease(c.state === 'lunge' ? 30 : 5, dt);
  v.hurt = Math.max(v.hurt - dt * 3, c.anim.hurt);
  v.alert += (c.anim.alert - v.alert) * ease(5, dt);
  v.head += (c.anim.headYaw - v.head) * ease(8, dt);
  v.tilt += ((c.state === 'suspect' || c.state === 'search' ? 1 : 0) - v.tilt) * ease(5, dt);
  v.dead = c.dead ? smooth(0, 0.6, c.fade) : 0;
  // the ground's slope along the body
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const pitch = Math.atan2(groundHeight(x + fx * 0.45 * S, z + fz * 0.45 * S) - groundHeight(x - fx * 0.45 * S, z - fz * 0.45 * S), 0.9 * S);
  v.pitch += (clamp(pitch, -0.6, 0.6) - v.pitch) * ease(8, dt);

  // ---- the gait: knuckle-walk (diagonal pairs) blending into a bounding run ----
  const stride = 0.95 + v.run * 1.0;
  v.phase += (sp * dt) / stride * Math.PI * 2;
  const ph = v.phase;
  const amp = v.amp * (1 - v.wind) * (1 - v.lunge) * (1 - v.dead);
  const run = v.run;
  // per limb: phase offset (walk / run)
  const limbPh = (walkOff, runOff) => ph + walkOff * (1 - run) + runOff * run;
  const aL = limbPh(0, 0);
  const aR = limbPh(Math.PI, 0.35);
  const lL = limbPh(Math.PI, Math.PI + 0.5);
  const lR = limbPh(0, Math.PI + 0.85);
  const armAmp = (0.32 + 0.4 * run) * amp;
  const legAmp = (0.38 + 0.35 * run) * amp;
  const swingArm = (bS, bE, p, side) => {
    bS.rotation.set(Math.sin(p) * armAmp, 0, side * 0.04);
    bE.rotation.set(-Math.max(0, Math.cos(p)) * (0.5 + 0.4 * run) * amp, 0, 0);
  };
  const swingLeg = (bH, bK, p) => {
    bH.rotation.set(Math.sin(p) * legAmp, 0, 0);
    bK.rotation.set(-Math.max(0, Math.cos(p)) * (0.6 + 0.4 * run) * amp, 0, 0);
  };
  swingArm(B.shL, B.elL, aL, -1);
  swingArm(B.shR, B.elR, aR, 1);
  swingLeg(B.hipL, B.kneeL, lL);
  swingLeg(B.hipR, B.kneeR, lR);
  // the body: bobs and flexes with the stride, breathes when still
  const bob = Math.abs(Math.sin(ph)) * (0.025 + 0.05 * run) * amp;
  const breathe = Math.sin(t * 2.1) * 0.025 * (1 - amp);
  B.hips.position.copy(R.hips);
  B.hips.position.y += bob - 0.02 * run * amp;
  B.hips.rotation.set(v.pitch * 0.6 + Math.sin(ph * 2) * 0.03 * amp, Math.sin(ph) * 0.06 * amp * (1 - run), Math.sin(ph) * 0.04 * amp * (1 - run));
  B.spine.rotation.set(Math.sin(ph) * 0.08 * run * amp, -B.hips.rotation.y * 0.5, 0);
  B.chest.rotation.set(breathe - 0.06 * run * amp + 0.07 * v.alert, 0, Math.sin(t * 1.3) * 0.02);
  B.neck.rotation.set(0.04 * v.alert, v.head * 0.4, 0);
  B.head.rotation.set(-0.05 + Math.sin(t * 1.7) * 0.03 + 0.1 * run * amp, v.head * 0.6, Math.sin(t * 1.4) * 0.34 * v.tilt);
  B.jaw.rotation.set(-0.05 - Math.max(0, Math.sin(t * 0.9)) * 0.05, 0, 0);
  // the tail sways, higher when it's alert
  // (rotation.x > 0 tips a backward-pointing bone down)
  B.tail1.rotation.set(0.5 - 0.6 * v.alert - 0.25 * run, Math.sin(t * 1.8) * 0.3 * (1 - 0.5 * run), 0);
  B.tail2.rotation.set(-0.45 + 0.2 * v.alert, Math.sin(t * 1.8 - 0.9) * 0.4, 0);

  // ---- wind-up: crouch back, arms wide, head up, jaw parted, trembling ----
  const w = v.wind;
  if (w > 0.001) {
    const tr = Math.sin(t * 47) * 0.025 * w;
    B.hips.position.y -= 0.12 * w;
    B.hips.position.z += 0.07 * w;
    B.chest.rotation.x += -0.3 * w + tr;
    B.head.rotation.x += 0.32 * w;
    B.shL.rotation.z += -0.4 * w;
    B.shR.rotation.z += 0.4 * w;
    B.shL.rotation.x += 0.2 * w;
    B.shR.rotation.x += 0.2 * w;
    B.elL.rotation.x -= 0.35 * w;
    B.elR.rotation.x -= 0.35 * w;
    B.hipL.rotation.x += 0.35 * w;
    B.hipR.rotation.x += 0.35 * w;
    B.kneeL.rotation.x -= 0.6 * w;
    B.kneeR.rotation.x -= 0.6 * w;
    B.jaw.rotation.x -= 0.35 * w;
    B.tail1.rotation.x -= 0.4 * w;
  }
  // ---- lunge: stretched out, arms reaching, jaws wide ----
  const l = v.lunge;
  if (l > 0.001) {
    B.hips.position.y += 0.1 * l;
    B.chest.rotation.x += 0.15 * l;
    B.head.rotation.x -= 0.1 * l;
    B.shL.rotation.x += 1.15 * l;
    B.shR.rotation.x += 1.15 * l;
    B.elL.rotation.x += 0.25 * l;
    B.elR.rotation.x += 0.25 * l;
    B.shL.rotation.z -= 0.15 * l;
    B.shR.rotation.z += 0.15 * l;
    B.hipL.rotation.x -= 0.8 * l;
    B.hipR.rotation.x -= 0.8 * l;
    B.jaw.rotation.x -= 0.6 * l;
  }
  // ---- hurt: rears back ----
  const h = v.hurt;
  if (h > 0.001) {
    B.chest.rotation.x += 0.35 * h;
    B.head.rotation.x += 0.25 * h;
    B.hips.position.z += 0.06 * h;
    B.jaw.rotation.x -= 0.3 * h;
  }
  // ---- beaten: slumps onto its side while it dissolves ----
  const d = v.dead;
  if (d > 0.001) {
    B.hips.position.y -= 0.36 * d;
    B.hips.rotation.z += 0.9 * d;
    B.chest.rotation.x -= 0.25 * d;
    B.head.rotation.x -= 0.3 * d;
    B.shL.rotation.z -= 0.9 * d;
    B.shR.rotation.z += 0.4 * d;
    B.hipL.rotation.x += 0.6 * d;
    B.hipR.rotation.x += 0.6 * d;
  }
  // the material
  const u = v.mat.userData.u;
  u.uEyes.value = 1 + 0.6 * v.alert + 1.6 * w + 1.2 * l - 0.9 * d;
  u.uHurt.value = h * h;
  u.uFade.value = c.dead ? smooth(0.15, 1, c.fade) : 0;
  u.uRim.value = 1 + 0.6 * w;
  v.mesh.castShadow = !c.dead;
}

// the Warden: a Gloomling's pose (walk, hurt, beaten) plus sleeping, getting up, the claw
// sweep, rearing up and slamming, stuck while its crystal is open, and a roar
function poseWarden(v, c, dt, alpha) {
  pose(v, c, dt, alpha);
  const B = v.bones;
  const K = c.K;
  const t = v.t;
  // channels
  const up = c.state === 'wake' ? c.t / K.getUp : 1;
  v.sleep += ((c.state === 'sleep' ? 1 : c.state === 'wake' ? 1 - smooth(0.1, 0.8, up) : 0) - v.sleep) * ease(c.state === 'sleep' ? 2 : 10, dt);
  const sweepW = c.state === 'windup' && c.atk === 'sweep';
  const slamW = c.state === 'windup' && c.atk === 'slam';
  const sweepS = c.state === 'strike' && c.atk === 'sweep';
  const down = (c.state === 'strike' && c.atk === 'slam') || c.state === 'exposed';
  v.sw += ((sweepW ? 1 : 0) - v.sw) * ease(sweepW ? 7 : 12, dt);
  v.sh += ((sweepS ? 1 : 0) - v.sh) * ease(sweepS ? 28 : 5, dt);
  v.sl += ((slamW ? 1 : 0) - v.sl) * ease(slamW ? 4.5 : 16, dt);
  v.sd += ((down ? 1 : 0) - v.sd) * ease(down ? 35 : 4, dt);
  v.open += ((c.state === 'exposed' ? 1 : 0) - v.open) * ease(8, dt);
  if (c.anim.roar !== undefined && c.anim.roar !== v.roarAt) {
    v.roarAt = c.anim.roar;
    v.roarT = 1.3;
  }
  v.roarT = Math.max(0, (v.roarT || 0) - dt);
  v.roar += ((v.roarT > 0.15 ? 1 : 0) - v.roar) * ease(v.roarT > 0.15 ? 10 : 4, dt);

  // ---- asleep: lying on its belly, head on its folded arms, legs tucked, tail curled round ----
  const s = v.sleep;
  if (s > 0.001) {
    const br = Math.sin((t / 3.2) * Math.PI * 2); // (one slow breath per snore)
    B.hips.position.y -= 0.34 * s;
    B.hips.rotation.x += -0.06 * s;
    B.chest.rotation.x += (-0.12 + br * 0.05) * s;
    B.chest.scale.setScalar(1 + br * 0.03 * s);
    B.neck.rotation.x -= 0.12 * s;
    B.head.rotation.x -= 0.3 * s;
    B.head.rotation.z += 0.18 * s;
    B.jaw.rotation.x -= Math.max(0, br) * 0.12 * s;
    for (const [sh, el, side] of [[B.shL, B.elL, -1], [B.shR, B.elR, 1]]) {
      sh.rotation.x += 1.3 * s;
      sh.rotation.z += side * -0.12 * s;
      el.rotation.x -= 1.5 * s;
    }
    for (const [hp, kn] of [[B.hipL, B.kneeL], [B.hipR, B.kneeR]]) {
      hp.rotation.x += 0.85 * s;
      kn.rotation.x -= 1.4 * s;
    }
    B.tail1.rotation.y += 1.0 * s;
    B.tail1.rotation.x += 0.45 * s;
    B.tail2.rotation.y += 0.8 * s;
  } else B.chest.scale.setScalar(1);
  // (getting up: a shake of the head at the end)
  if (c.state === 'wake' && up > 0.7) B.head.rotation.y += Math.sin(t * 22) * 0.18 * (1 - up) * 3;

  // ---- the claw sweep: the right arm drawn back, then whipped across ----
  const w = v.sw;
  const h = v.sh;
  if (w > 0.001 || h > 0.001) {
    const tr = Math.sin(t * 40) * 0.02 * w;
    B.hips.position.y -= 0.06 * w;
    B.chest.rotation.y += -0.45 * w + 0.6 * h;
    B.chest.rotation.x += tr;
    B.shR.rotation.x += -0.9 * w + 1.4 * h;
    B.shR.rotation.z += 0.55 * w - 0.35 * h;
    B.elR.rotation.x += -0.8 * w - 0.15 * h;
    B.shL.rotation.x += 0.3 * w - 0.2 * h;
    B.head.rotation.y += -0.2 * w + 0.3 * h;
    B.jaw.rotation.x -= 0.25 * w + 0.35 * h;
  }
  // ---- the slam: rears up on its back legs, both fists high... then down they come ----
  const l = v.sl;
  const d = v.sd;
  if (l > 0.001 || d > 0.001) {
    const tr = Math.sin(t * 44) * 0.025 * l;
    B.hips.position.y += 0.16 * l - 0.12 * d;
    B.hips.rotation.x += 0.6 * l - 0.32 * d;
    B.chest.rotation.x += 0.25 * l - 0.3 * d + tr;
    for (const [hp, kn] of [[B.hipL, B.kneeL], [B.hipR, B.kneeR]]) {
      hp.rotation.x += -0.6 * l + 0.25 * d;
      kn.rotation.x -= 0.25 * l + 0.3 * d;
    }
    for (const [sh, el, side] of [[B.shL, B.elL, -1], [B.shR, B.elR, 1]]) {
      sh.rotation.x += 2.25 * l + 1.2 * d * (1 - l);
      sh.rotation.z += side * (0.35 * l + 0.2 * d);
      el.rotation.x -= 1.15 * l + 0.1 * d; // (fists folded back over its head, like a hammer)
    }
    B.head.rotation.x += -0.25 * l - 0.15 * d;
    B.jaw.rotation.x -= 0.45 * l;
    B.tail1.rotation.x -= 0.5 * l;
  }
  // ---- stuck after a slam: claws in the ground, struggling ----
  const o = v.open;
  if (o > 0.001) {
    B.chest.rotation.z += Math.sin(t * 11) * 0.06 * o;
    B.head.rotation.y += Math.sin(t * 7) * 0.2 * o;
    B.jaw.rotation.x -= 0.2 * o;
  }
  // ---- the roar (waking up angry, calling its helpers) ----
  const r = v.roar;
  if (r > 0.001) {
    B.chest.rotation.x += 0.22 * r;
    B.neck.rotation.x += 0.15 * r;
    B.head.rotation.x += 0.45 * r + Math.sin(t * 30) * 0.03 * r;
    B.jaw.rotation.x -= 0.7 * r;
    B.shL.rotation.z -= 0.5 * r;
    B.shR.rotation.z += 0.5 * r;
  }
  // the material: eyes shut while it sleeps; the crystal smoulders, flares as it rears up, blazes when open
  const u = v.mat.userData.u;
  const dead = v.dead;
  u.uEyes.value = (1 + 0.5 * v.alert + 1.2 * (w + l) + 0.8 * r) * (1 - 0.92 * s) * (1 - 0.9 * dead);
  u.uCore.value = (0.35 + 0.15 * Math.sin(t * 1.9) + 0.6 * l + o * (1.7 + 0.35 * Math.sin(t * 16))) * (1 - 0.8 * s) * (1 - dead);
  u.uRim.value = 0.8 + 0.5 * (w + l) + 0.4 * o;
}

// ---------------------------------------------------------------
//  The Gloom Spitter: a floating jelly (one skinned mesh, 11 bones)
// ---------------------------------------------------------------
//  A soft violet bell with a crown of smoky spikes, three eyes and a
//  glowing funnel mouth in front, four tendrils trailing below. It
//  pulses as it swims through the air, swells up before it spits and
//  tumbles when a stone knocks it out of the air.
const SP_BONES = ['root', 'bell', 'mouth', 'tA1', 'tA2', 'tB1', 'tB2', 'tC1', 'tC2', 'tD1', 'tD2'];
const SP_PARENT = { bell: 'root', mouth: 'root', tA1: 'root', tA2: 'tA1', tB1: 'root', tB2: 'tB1', tC1: 'root', tC2: 'tC1', tD1: 'root', tD2: 'tD1' };
// the four tendrils: [x, z] round the rim
const SP_T = [['tA', -1, -1], ['tB', 1, -1], ['tC', -1, 1], ['tD', 1, 1]];
const SP_J = { root: [0, 0.35, 0], bell: [0, 0.5, 0], mouth: [0, 0.32, -0.38] };
for (const [n, sx, sz] of SP_T) {
  SP_J[`${n}1`] = [sx * 0.2, 0.17, sz * 0.2];
  SP_J[`${n}2`] = [sx * 0.23, -0.18, sz * 0.23];
}
const SP_BI = Object.fromEntries(SP_BONES.map((b, i) => [b, i]));
const SC = {
  bell: new Color('#1c1329'),
  under: new Color('#2c1b45'),
  vein: new Color('#8a55e0'),
  spike: new Color('#120c1a'),
  tendril: new Color('#191126'),
};

function buildSpitter() {
  const { add, blend, tube, blob, spike, tipGlow, tipCol, done } = makeBuilder(SP_BI);
  // the bell: a lathed dome, a lip round the rim, the soft underside going in to the middle
  const prof = [[0.001, 0.75], [0.17, 0.73], [0.31, 0.67], [0.41, 0.57], [0.47, 0.45], [0.48, 0.33], [0.45, 0.22], [0.4, 0.15], [0.33, 0.13], [0.22, 0.17], [0.1, 0.2], [0.001, 0.21]];
  const pts = prof.map(([r, y]) => new Vector2(r, y));
  const bell = new LatheGeometry(pts, 18);
  // glowing veins running down the bell, brightest at the rim
  const vein = (x, y, z) => {
    const a = Math.atan2(x, z);
    const v = Math.pow(Math.abs(Math.cos(a * 3.5 + y * 2.0)), 16);
    return 0.38 * v * smooth(0.72, 0.3, y) + 0.32 * smooth(0.2, 0.15, y) * smooth(0.1, 0.16, y);
  };
  add(bell, (x, y, z, out) => out.copy(SC.bell).lerp(SC.under, smooth(0.25, 0.14, y)).lerp(SC.vein, vein(x, y, z) * 0.8), (x, y) => blend('root', 'bell', smooth(0.3, 0.48, y)), vein);
  // a frilly skirt round the rim (soft and jelly-like)
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.31;
    const base = [Math.sin(a) * 0.39, 0.17, Math.cos(a) * 0.39];
    const dir = [Math.sin(a) * 0.35, -1, Math.cos(a) * 0.35];
    const len = i % 2 ? 0.2 : 0.26;
    add(spike(base, dir, len, 0.055, 4), tipCol(base, dir, len, SC.tendril, C.tip), 'root', tipGlow(base, dir, len, 0.45));
  }
  // a crown of smoky spikes on top
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    const r = i % 2 ? 0.2 : 0.3;
    const base = [Math.sin(a) * r, 0.74 - r * 0.25, Math.cos(a) * r];
    const dir = [Math.sin(a) * 0.6, 1, Math.cos(a) * 0.6];
    const len = i % 2 ? 0.2 : 0.15;
    add(spike(base, dir, len, 0.05, 5), tipCol(base, dir, len, SC.spike, C.tip), 'bell', tipGlow(base, dir, len, 0.5));
  }
  // three eyes over the mouth
  for (const [ex, ey, er] of [[-0.15, 0.47, 0.05], [0, 0.53, 0.06], [0.15, 0.47, 0.05]]) {
    const ez = -Math.sqrt(Math.max(0, 0.47 * 0.47 - ex * ex)) + 0.03;
    add(blob([ex, ey, ez], er, er * 0.8, er * 0.6, 8, 6), C.eye, 'bell', 1);
  }
  // the funnel mouth (the inside glows)
  add(tube([0, 0.32, -0.3], [0, 0.3, -0.56], [0.13, 0.12, 0.1, 0.12]), (x, y, z, out) => out.copy(SC.bell).lerp(SC.under, smooth(-0.4, -0.56, z)), 'mouth', (x, y, z) => 0.3 * smooth(-0.5, -0.57, z));
  add(blob([0, 0.3, -0.55], 0.075, 0.075, 0.03, 10, 6), C.mouth, 'mouth', 0.85); // (< 0.9: a violet throat, not a white one)
  // four long, thin, wavy tendrils (two bones each), glowing tips
  for (const [n, sx, sz] of SP_T) {
    const a = SP_J[`${n}1`];
    const b = SP_J[`${n}2`];
    const m1 = [sx * 0.25, -0.02, sz * 0.25];
    const m2 = [sx * 0.2, -0.45, sz * 0.2];
    const tip = [sx * 0.26, -0.78, sz * 0.26];
    const w1 = (x, y) => blend(`${n}1`, `${n}2`, smooth(-0.12, -0.24, y));
    add(tube(a, m1, [0.045, 0.04, 0.038], 7), SC.tendril, w1);
    add(tube(m1, b, [0.038, 0.034, 0.032], 7), SC.tendril, w1);
    add(tube(b, m2, [0.032, 0.026, 0.022], 7), SC.tendril, `${n}2`);
    add(tube(m2, tip, [0.022, 0.014, 0.006], 7), (x, y, z, out) => out.copy(SC.tendril).lerp(C.tip, smooth(-0.55, -0.78, y)), `${n}2`, (x, y) => 0.7 * smooth(-0.58, -0.8, y));
  }
  return done();
}

let SP_GEO = null;
function makeSpitter() {
  if (!SP_GEO) SP_GEO = buildSpitter();
  const mat = gloomMaterial();
  const mesh = new SkinnedMesh(SP_GEO, mat);
  mesh.castShadow = true;
  const bones = {};
  const list = [];
  for (const name of SP_BONES) {
    const b = new Bone();
    b.name = name;
    const p = SP_J[name];
    const q = SP_PARENT[name] ? SP_J[SP_PARENT[name]] : [0, 0, 0];
    b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    bones[name] = b;
    list.push(b);
  }
  for (const name of SP_BONES) if (SP_PARENT[name]) bones[SP_PARENT[name]].add(bones[name]);
  mesh.add(bones.root);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(list));
  mesh.boundingSphere = new Sphere(new Vector3(0, 0.2, 0), 1.3);
  const rest = {};
  for (const name of SP_BONES) rest[name] = bones[name].position.clone();
  const root = new Group();
  root.add(mesh);
  return { kind: 'spitter', root, mesh, mat, bones, rest, wind: 0, spit: 0, hurt: 0, alert: 0, amp: 0, lean: 0, roll: 0, dead: 0, t: Math.random() * 10, lvx: 0, lvz: 0 };
}

function poseSpitter(v, c, dt, alpha) {
  const B = v.bones;
  const R = v.rest;
  v.t += dt;
  const t = v.t;
  const x = c.px + (c.x - c.px) * alpha;
  const z = c.pz + (c.z - c.pz) * alpha;
  const y = c.py + (c.y - c.py) * alpha;
  const yaw = c.pyaw + wrap(c.yaw - c.pyaw) * alpha;
  // smoothed channels
  v.amp += (clamp(c.anim.speed / 3, 0, 1) - v.amp) * ease(4, dt);
  v.wind += ((c.state === 'windup' ? 1 : 0) - v.wind) * ease(c.state === 'windup' ? 6 : 16, dt);
  v.spit = Math.max(v.spit - dt * 2.5, c.anim.spit);
  v.hurt += ((c.state === 'hurt' ? 1 : 0) - v.hurt) * ease(c.state === 'hurt' ? 14 : 3, dt);
  v.alert += (c.anim.alert - v.alert) * ease(5, dt);
  v.dead = c.dead ? smooth(0, 0.8, c.fade) : 0;
  // which way it drifts (in its own frame): it leans into it, the tendrils trail behind
  const cs = Math.cos(yaw);
  const sn = Math.sin(yaw);
  const fwd = -(c.vx * sn + c.vz * cs); // along its facing (front = -z)
  const side = c.vx * cs - c.vz * sn;
  v.lvx += (side - v.lvx) * ease(4, dt);
  v.lvz += (fwd - v.lvz) * ease(4, dt);
  // a slow bob (it swims through the air), bigger when it's still
  const bob = Math.sin(t * 1.7) * 0.06 * (1 - v.hurt) * (1 - v.dead);
  v.root.position.set(x, y + bob, z);
  v.root.rotation.set(0, yaw, 0);
  // the whole body: leans into where it's going, rears back when it spits, tumbles when hit
  const tumble = v.hurt * Math.sin(t * 9) * 0.45;
  B.root.position.copy(R.root);
  B.root.rotation.set(-0.12 * clamp(v.lvz / 3, -1, 1) + 0.45 * v.spit - 0.15 * v.wind + tumble * 0.6 + 1.1 * v.dead, 0, clamp(-v.lvx / 3, -1, 1) * 0.12 + tumble + 0.5 * v.dead);
  // the pulse: the bell squeezes and opens (faster when it's after you), it swells up to spit
  const rate = 2.6 + 1.6 * v.alert + 2.5 * v.hurt;
  const pulse = Math.sin(t * rate);
  const sw = v.wind * (1 + Math.sin(t * 40) * 0.04);
  const bx = 1 + pulse * 0.06 + 0.22 * sw - 0.1 * v.spit;
  const by = 1 - pulse * 0.05 + 0.12 * sw - 0.15 * v.spit;
  B.bell.scale.set(bx, by, bx);
  B.mouth.scale.setScalar(1 + 0.3 * sw - 0.25 * v.spit + 0.1 * pulse);
  B.mouth.rotation.x = 0.25 * v.spit - 0.1 * sw;
  // the tendrils: trail behind it, curl in with each pulse, flail when hit, go limp when it pops
  for (const [n, sx, sz] of SP_T) {
    const ph = t * rate - 0.9 + (sx + sz) * 0.4;
    const curl = Math.sin(ph) * 0.22 * (1 - v.dead);
    const trail = clamp(v.lvz / 3.4, -1, 1) * 0.5;
    const trailSide = clamp(v.lvx / 3.4, -1, 1) * 0.45;
    const flail = v.hurt * Math.sin(t * 13 + sx * 2 + sz) * 0.6;
    // (x rotation > 0 swings a hanging tendril toward -z... back is +z, so trailing = negative)
    B[`${n}1`].rotation.set(-sz * curl - trail + flail + 0.5 * v.wind * sz, 0, sx * curl - trailSide + flail * 0.5 - 0.4 * v.wind * sx);
    B[`${n}2`].rotation.set(-sz * curl * 1.4 - trail * 0.8 + flail * 0.8 + 0.4 * v.dead, 0, sx * curl * 1.4 - trailSide * 0.8);
  }
  // the material
  const u = v.mat.userData.u;
  u.uEyes.value = 1 + 0.5 * v.alert + 1.1 * v.wind + 1.0 * v.spit - 0.9 * v.dead;
  u.uHurt.value = Math.max(c.anim.hurt, 0) ** 2;
  u.uFade.value = c.dead ? smooth(0.1, 1, c.fade) : 0;
  u.uRim.value = 0.45 + 0.35 * v.wind; // (a big round bell: a softer rim than a Gloomling)
  v.mesh.castShadow = !c.dead;
}

// ---------------------------------------------------------------
//  Spit orbs (+ the flash when one pops): ONE instanced mesh
// ---------------------------------------------------------------
const ORBS = 16;
function makeOrbs() {
  const geo = new SphereGeometry(1, 14, 10);
  const mat = new ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main() {
        vC = instanceColor;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main() {
        float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
        // a hot pink-white core fading to a soft violet edge
        vec3 col = mix(vec3(0.45, 0.12, 0.95), vec3(1.0, 0.7, 1.0), pow(f, 5.0));
        gl_FragColor = vec4(col * vC * (0.08 + 0.85 * f * f), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const mesh = new InstancedMesh(geo, mat, ORBS);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.setColorAt(0, new Color(0, 0, 0));
  mesh.instanceColor.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return { mesh, last: new Map(), pops: [] };
}

// ---------------------------------------------------------------
//  The Warden's shockwaves: a glowing wall rolling out along the ground
// ---------------------------------------------------------------
function makeRings(n) {
  const geo = new CylinderGeometry(1, 1, 0.7, 64, 1, true).translate(0, 0.35, 0);
  const list = [];
  for (let i = 0; i < n; i++) {
    const mat = new ShaderMaterial({
      uniforms: { uFade: { value: 1 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying float vH; varying vec3 vP;
        void main() {
          vH = position.y / 0.7; vP = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uFade, uTime; varying float vH; varying vec3 vP;
        void main() {
          // bright at the ground, ragged and fading toward the top
          float a = atan(vP.z, vP.x);
          float rag = 0.75 + 0.25 * sin(a * 23.0 + uTime * 9.0) * sin(a * 7.0 - uTime * 5.0);
          float k = (1.0 - smoothstep(0.0, rag, vH)) * uFade;
          vec3 col = mix(vec3(0.5, 0.18, 1.0), vec3(1.0, 0.8, 1.0), (1.0 - vH) * (1.0 - vH) * 0.7);
          gl_FragColor = vec4(col * k * 1.4, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: 2,
      blending: AdditiveBlending,
    });
    const mesh = new Mesh(geo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    list.push(mesh);
  }
  return list;
}

// ---------------------------------------------------------------
//  Smoke rising off every creature (ONE Points cloud)
// ---------------------------------------------------------------
const PER = 18;
function makeSmoke(max) {
  const n = max * PER;
  const pos = new Float32Array(n * 3);
  const alpha = new Float32Array(n);
  const size = new Float32Array(n);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('aAlpha', new BufferAttribute(alpha, 1));
  geo.setAttribute('aSize', new BufferAttribute(size, 1));
  const mat = new ShaderMaterial({
    uniforms: { uScale: { value: 600 }, uColor: { value: new Color('#3a2358') } },
    vertexShader: /* glsl */ `
      attribute float aAlpha; attribute float aSize; uniform float uScale; varying float vA;
      void main() {
        vA = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uScale / max(0.1, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = vA * (1.0 - smoothstep(0.15, 1.0, d));
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
  });
  const points = new Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 2;
  // per particle: spawn spot, age, how long it lives, drift
  const st = { age: new Float32Array(n), life: new Float32Array(n), sx: new Float32Array(n), sy: new Float32Array(n), sz: new Float32Array(n), dx: new Float32Array(n), dz: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    st.age[i] = Math.random();
    st.life[i] = 1.1 + Math.random() * 0.9;
  }
  return { points, mat, pos, alpha, size, st, geo };
}

// ---------------------------------------------------------------
//  Gloom seals (a cage of thorns + a barrier dome round a shard)
// ---------------------------------------------------------------
function buildSeal(seal) {
  const g = new Group();
  const gy = groundHeight(seal.x, seal.z);
  g.position.set(seal.x, gy, seal.z);
  const pos = [];
  const nor = [];
  const col = [];
  const glo = [];
  const kk = [];
  const dir = [];
  const idx = [];
  const bark = new Color('#1a1222');
  const vein = new Color('#6b3fae');
  const N = 9;
  const top = seal.y - gy + 1.25; // the thorns meet over the shard
  const _t = new Vector3();
  const _n = new Vector3();
  const _b = new Vector3();
  const _p = new Vector3();
  function tube(curve, r0, r1, rad, segs, id, ax, az, k0 = 0, k1 = 1) {
    const frames = curve.computeFrenetFrames(segs, false);
    const base = pos.length / 3;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      curve.getPointAt(u, _p);
      const r = r0 + (r1 - r0) * u ** 0.8;
      _n.copy(frames.normals[i]);
      _b.copy(frames.binormals[i]);
      for (let j = 0; j <= rad; j++) {
        const a = (j / rad) * Math.PI * 2;
        const cx = Math.cos(a);
        const sy = Math.sin(a);
        _t.set(_n.x * cx + _b.x * sy, _n.y * cx + _b.y * sy, _n.z * cx + _b.z * sy);
        pos.push(_p.x + _t.x * r, _p.y + _t.y * r, _p.z + _t.z * r);
        nor.push(_t.x, _t.y, _t.z);
        // glowing veins spiralling up the thorn
        const v = Math.max(0, Math.cos(a * 2 + u * 14 + id)) ** 8;
        const c = bark.clone().lerp(vein, v * 0.6);
        col.push(c.r, c.g, c.b);
        glo.push(v * 0.7 + smooth(0.85, 1, u) * 0.6);
        kk.push(k0 + (k1 - k0) * u);
        dir.push(ax, az);
      }
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < rad; j++) {
        const a = base + i * (rad + 1) + j;
        const b = a + rad + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + Math.sin(i * 7.3) * 0.15;
    const ax = Math.cos(a);
    const az = Math.sin(a);
    // the root: on the ground round the shard (pulled in where that's a drop or a wall, e.g. on a ledge)
    let R0 = 1.45 + Math.sin(i * 3.1) * 0.12;
    for (const R of [R0, 1.2, 0.95, 0.75]) {
      R0 = R;
      if (Math.abs(groundHeight(seal.x + ax * R, seal.z + az * R) - gy) < 0.8) break;
    }
    const by = clamp(groundHeight(seal.x + ax * R0, seal.z + az * R0) - gy - 0.25, -0.9, 0.6);
    const curve = new CatmullRomCurve3([
      new Vector3(ax * R0, by, az * R0),
      new Vector3(ax * (R0 + 0.12), by + 0.9, az * (R0 + 0.12)),
      new Vector3(ax * 1.2 + az * 0.25, top * 0.62, az * 1.2 - ax * 0.25),
      new Vector3(ax * 0.55 + az * 0.35, top * 0.92, az * 0.55 - ax * 0.35),
      new Vector3(ax * 0.12, top + 0.05 + (i % 3) * 0.08, az * 0.12),
    ]);
    tube(curve, 0.13, 0.012, 7, 22, i, ax, az);
    // side spikes along it
    for (const u of [0.3, 0.52, 0.72]) {
      const p0 = curve.getPointAt(u);
      const tng = curve.getTangentAt(u);
      const side = new Vector3(ax, 0.2, az).cross(tng).normalize().multiplyScalar(i % 2 ? 1 : -1);
      const out = new Vector3(ax, 0.3, az).add(side).normalize();
      const sc = new CatmullRomCurve3([p0.clone().addScaledVector(out, -0.04), p0.clone().addScaledVector(out, 0.14).addScaledVector(tng, 0.06), p0.clone().addScaledVector(out, 0.26).addScaledVector(tng, 0.12)]);
      tube(sc, 0.04, 0.004, 4, 3, i + u, ax, az, u, u + 0.1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setAttribute('glow', new Float32BufferAttribute(glo, 1));
  geo.setAttribute('aK', new Float32BufferAttribute(kk, 1));
  geo.setAttribute('aDir', new Float32BufferAttribute(dir, 2));
  geo.setIndex(idx);
  const u = { uUnbind: { value: 0 }, uBreak: { value: 0 }, uTime: { value: 0 }, uPulse: { value: 0 } };
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nattribute float aK;\nattribute vec2 aDir;\nuniform float uBreak, uTime, uUnbind;\nvarying float vGlow;\nvarying float vK;\nvarying vec3 vObj;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vGlow = glow; vK = aK; vObj = position;
  // a shiver while it's being unbound
  transformed.xz += aDir * sin(uTime * 31.0 + aK * 9.0) * 0.015 * uUnbind * aK;
  // shattering: the thorns fly outwards and drop
  transformed.xz += aDir * uBreak * (1.2 + aK * 2.4);
  transformed.y += uBreak * (1.6 * aK) - uBreak * uBreak * 3.0;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uUnbind, uBreak, uPulse;\nvarying float vGlow;\nvarying float vK;\nvarying vec3 vObj;\n${NOISE}`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
  float dn = gn(vObj * 7.0) * 0.7 + gn(vObj * 19.0) * 0.3;
  if (uBreak > 0.0 && dn < uBreak * 1.1) discard;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  vec3 vio = vec3(0.55, 0.28, 1.0);
  vec3 gold = vec3(1.0, 0.72, 0.3);
  // unbinding: gold light climbs the thorns from the ground up
  float lit = 1.0 - smoothstep(uUnbind * 1.15 - 0.12, uUnbind * 1.15, vK);
  totalEmissiveRadiance += mix(vio * (0.7 + 0.5 * uPulse), gold * 2.2, lit * step(0.001, uUnbind)) * vGlow;
  totalEmissiveRadiance += gold * lit * 0.35 * step(0.001, uUnbind);
  if (uBreak > 0.0) totalEmissiveRadiance += gold * 3.0 * (1.0 - smoothstep(uBreak * 1.1, uBreak * 1.1 + 0.08, dn));`,
      );
  };
  mat.customProgramCacheKey = () => 'gloom-seal-1';
  const thorns = new Mesh(geo, mat);
  thorns.castShadow = true;
  g.add(thorns);
  // the barrier dome
  const dome = new Mesh(
    new SphereGeometry(1.6, 28, 18),
    new ShaderMaterial({
      uniforms: { uO: { value: 0.6 }, uTime: { value: 0 }, uGold: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          vP = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uO, uTime, uGold; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          float fr = 1.0 - abs(dot(vN, vV));
          float bands = 0.5 + 0.5 * sin(vP.y * 9.0 - uTime * 2.2 + sin(atan(vP.z, vP.x) * 5.0) * 0.6);
          float a = (fr * fr * 0.9 + 0.08 * bands) * uO;
          vec3 c = mix(vec3(0.55, 0.3, 1.0), vec3(1.0, 0.75, 0.35), uGold);
          gl_FragColor = vec4(c * a, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: FrontSide,
    }),
  );
  dome.position.y = seal.y - gy;
  dome.renderOrder = 3;
  g.add(dome);
  return { g, u, dome, broken: 0, done: false };
}

// ---------------------------------------------------------------
//  Everything together
// ---------------------------------------------------------------
export function createGloomView(G) {
  const group = new Group();
  group.name = 'gloom';
  const views = new Map(); // creature id -> view
  const pools = { gloomling: [], spitter: [], warden: [] };
  const MAKE = { gloomling: () => makeGloomling(), spitter: makeSpitter, warden: makeWarden };
  const POSE = { gloomling: pose, spitter: poseSpitter, warden: poseWarden };
  const MAX = 10;
  const smoke = makeSmoke(MAX);
  group.add(smoke.points);
  const orbs = makeOrbs();
  group.add(orbs.mesh);
  const rings = makeRings(3);
  for (const m of rings) group.add(m);
  const _m = new Matrix4();
  const _col = new Color();
  const seals = new Map();
  for (const camp of G.camps) {
    if (!camp.seal) continue;
    const s = buildSeal(camp.seal);
    if (camp.broken) s.g.visible = false;
    s.done = camp.broken;
    group.add(s.g);
    seals.set(camp.id, s);
  }
  const slots = new Array(MAX).fill(null); // smoke slots

  return {
    group,
    seals,
    views,
    update(dt, time, alpha, cam, pxH) {
      // ---- creatures ----
      const seen = new Set();
      for (const c of G.list) {
        if (!c.camp.active && !c.dead) continue;
        let v = views.get(c.id);
        if (!v) {
          const kind = MAKE[c.kind] ? c.kind : 'gloomling';
          v = pools[kind].pop() || MAKE[kind]();
          v.id = c.id;
          v.slot = slots.indexOf(null);
          if (v.slot >= 0) slots[v.slot] = v;
          views.set(c.id, v);
          group.add(v.root);
          v.rise = c.def.add && c.born !== undefined && G.time - c.born < 0.7 ? 0 : undefined;
          if (c.px === undefined) Object.assign(c, { px: c.x, py: c.y, pz: c.z, pyaw: c.yaw });
        }
        seen.add(c.id);
        v.root.visible = true;
        POSE[v.kind](v, c, dt, alpha);
        v.c = c;
      }
      for (const [id, v] of views) {
        if (seen.has(id)) continue;
        group.remove(v.root);
        views.delete(id);
        if (v.slot >= 0) slots[v.slot] = null;
        v.c = null;
        v.wind = v.lunge = v.hurt = v.dead = v.spit = 0;
        v.rise = undefined;
        if (v.kind === 'warden') Object.assign(v, { sleep: 1, sw: 0, sh: 0, sl: 0, sd: 0, open: 0, roar: 0, roarT: 0 });
        pools[v.kind].push(v);
      }
      // ---- orbs (drawn a touch behind the sim step, like the creatures) + pop flashes ----
      {
        const O = orbs;
        let n = 0;
        const seenOrbs = new Set();
        for (const o of G.orbs) {
          if (o.gone || n >= ORBS) continue;
          seenOrbs.add(o.id);
          const back = (1 - alpha) / 60;
          const ox = o.x - o.vx * back;
          const oy = o.y - o.vy * back;
          const oz = o.z - o.vz * back;
          O.last.set(o.id, [ox, oy, oz]);
          const r = 0.22 * (1 + Math.sin(time * 30 + o.id) * 0.08) * Math.min(1, 0.4 + o.t * 6);
          _m.makeScale(r, r, r).setPosition(ox, oy, oz);
          O.mesh.setMatrixAt(n, _m);
          O.mesh.setColorAt(n, _col.setScalar(o.back ? 1.3 : 1));
          n++;
        }
        // gone since last frame: a quick bright pop where it was
        for (const [id, at] of O.last) {
          if (seenOrbs.has(id)) continue;
          O.last.delete(id);
          O.pops.push({ x: at[0], y: at[1], z: at[2], t: 0 });
        }
        for (let i = O.pops.length - 1; i >= 0; i--) {
          const q = O.pops[i];
          q.t += dt;
          if (q.t > 0.3 || n >= ORBS) {
            O.pops.splice(i, 1);
            continue;
          }
          const k = q.t / 0.3;
          const r = 0.2 + 0.6 * Math.sqrt(k);
          _m.makeScale(r, r, r).setPosition(q.x, q.y, q.z);
          O.mesh.setMatrixAt(n, _m);
          O.mesh.setColorAt(n, _col.setScalar((1 - k) * (1 - k) * 0.9));
          n++;
        }
        O.mesh.count = n;
        O.mesh.visible = n > 0;
        if (n) {
          O.mesh.instanceMatrix.needsUpdate = true;
          O.mesh.instanceColor.needsUpdate = true;
        }
      }
      // ---- the Warden's shockwaves ----
      {
        const R = G.rings;
        const r1 = 9.5;
        for (let i = 0; i < rings.length; i++) {
          const m = rings[i];
          const g = R[i];
          m.visible = !!g;
          if (!g) continue;
          const r = g.r + 9 * dt * alpha; // (a touch ahead, like everything else between steps)
          m.position.set(g.x, g.y - 0.12, g.z);
          m.scale.set(r, 1 - 0.5 * (r / r1), r);
          m.material.uniforms.uFade.value = 1 - smooth(0.55, 1, r / r1);
          m.material.uniforms.uTime.value = time;
        }
      }
      // ---- smoke ----
      const S = smoke.st;
      for (let s = 0; s < MAX; s++) {
        const v = slots[s];
        for (let k = 0; k < PER; k++) {
          const i = s * PER + k;
          if (!v || !v.c) {
            smoke.alpha[i] = 0;
            continue;
          }
          const c = v.c;
          const fade = c.dead ? 1 - c.fade : 1;
          S.age[i] += dt / S.life[i] / (c.dead ? 0.5 : 1);
          if (S.age[i] >= 1) {
            S.age[i] -= Math.floor(S.age[i]);
            // a new puff from the back, the mane or a foot (a Spitter: the crown and the tendrils)
            const r = v.root;
            const sp = v.kind === 'spitter';
            const sc = v.scale || 1;
            const lx = (Math.random() - 0.5) * (sp ? 0.5 : 0.4) * sc;
            const lz = ((Math.random() - 0.5) * (sp ? 0.5 : 0.8) - 0.05) * sc;
            const ly = sp ? (k % 3 === 0 ? -0.5 : 0.6 + Math.random() * 0.15) : (k % 4 === 0 ? 0.05 : 0.75 + Math.random() * 0.2) * sc;
            const cs = Math.cos(r.rotation.y);
            const sn = Math.sin(r.rotation.y);
            S.sx[i] = r.position.x + lx * cs + lz * sn;
            S.sy[i] = r.position.y + ly;
            S.sz[i] = r.position.z - lx * sn + lz * cs;
            S.dx[i] = (Math.random() - 0.5) * 0.3;
            S.dz[i] = (Math.random() - 0.5) * 0.3;
          }
          const a = S.age[i];
          smoke.pos[i * 3] = S.sx[i] + S.dx[i] * a;
          smoke.pos[i * 3 + 1] = S.sy[i] + a * 0.75 * (v.scale || 1);
          smoke.pos[i * 3 + 2] = S.sz[i] + S.dz[i] * a;
          smoke.alpha[i] = Math.sin(Math.PI * a) * 0.3 * fade;
          smoke.size[i] = (0.16 + a * 0.34) * (v.scale > 1 ? 1.8 : 1);
        }
      }
      smoke.geo.attributes.position.needsUpdate = true;
      smoke.geo.attributes.aAlpha.needsUpdate = true;
      smoke.geo.attributes.aSize.needsUpdate = true;
      smoke.mat.uniforms.uScale.value = pxH / (2 * Math.tan((cam.fov * Math.PI) / 360));
      // ---- seals ----
      for (const camp of G.camps) {
        const s = seals.get(camp.id);
        if (!s) continue;
        s.u.uTime.value = time;
        s.dome.material.uniforms.uTime.value = time;
        if (camp.broken && !s.done) {
          s.broken = Math.min(1, s.broken + dt / 1.1);
          s.u.uBreak.value = s.broken;
          s.u.uUnbind.value = Math.max(s.u.uUnbind.value, 1);
          s.dome.scale.setScalar(1 + s.broken * 0.8);
          s.dome.material.uniforms.uO.value = 0.9 * (1 - s.broken);
          s.dome.material.uniforms.uGold.value = 1;
          if (s.broken >= 1) {
            s.done = true;
            s.g.visible = false;
          }
          continue;
        }
        if (s.done) continue;
        const ub = camp.unbind;
        s.u.uUnbind.value += (ub - s.u.uUnbind.value) * ease(12, dt);
        s.u.uPulse.value = 0.5 + 0.5 * Math.sin(time * 2.4);
        s.dome.material.uniforms.uO.value = 0.55 + 0.12 * Math.sin(time * 2.4) + (ub > 0 ? Math.sin(time * 37) * 0.12 * ub : 0);
        s.dome.material.uniforms.uGold.value = ub;
      }
    },
  };
}
