// =============================================================
//  FOX — how the fox looks and moves (+ the tossed berry, the den)
// =============================================================
//  ONE skinned mesh (19 bones, one draw call), built by code like the
//  gloom creatures (skinBuilder.js): a russet coat with a cream belly,
//  throat and cheeks, black socks and ear tips, and a big bushy tail
//  with a white tip. Every pose is procedural, driven by the sim's state
//  (core/fox.js) and its `anim` channels:
//   - gait: walk (one paw at a time) → trot (diagonal pairs) → gallop
//     (spine flexing), stride growing with speed
//   - sit, lie down curled up (tail round its nose), sniff, eat, cower,
//     tail wag when happy, ears that follow its mood, head that looks
//  The pose code only touches bones, so tools/foxpose.mjs can check it in
//  Node (paws on the ground, nothing through the floor).
// =============================================================

import { Group, Bone, Skeleton, SkinnedMesh, MeshStandardMaterial, Mesh, SphereGeometry, BufferGeometry, Float32BufferAttribute, Color, Vector3, Sphere, CircleGeometry } from 'three';
import { groundHeight } from '../core/terrain.js';
import { makeBuilder } from './skinBuilder.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (k, dt) => 1 - Math.exp(-dt * k);
const TAU = Math.PI * 2;

// ---------------------------------------------------------------
//  The skeleton (rest pose: standing; the front is -z, the ground y = 0)
// ---------------------------------------------------------------
export const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'jaw', 'earL', 'earR', 'shL', 'elL', 'shR', 'elR', 'hipL', 'kneeL', 'hipR', 'kneeR', 'tail1', 'tail2', 'tail3'];
const PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', jaw: 'head', earL: 'head', earR: 'head', shL: 'chest', elL: 'shL', shR: 'chest', elR: 'shR', hipL: 'hips', kneeL: 'hipL', hipR: 'hips', kneeR: 'hipR', tail1: 'hips', tail2: 'tail1', tail3: 'tail2' };
export const J = {
  hips: [0, 0.33, 0.17],
  spine: [0, 0.34, 0.0],
  chest: [0, 0.35, -0.16],
  neck: [0, 0.4, -0.25],
  head: [0, 0.49, -0.32],
  jaw: [0, 0.455, -0.37],
  earL: [-0.042, 0.555, -0.32],
  earR: [0.042, 0.555, -0.32],
  shL: [-0.058, 0.29, -0.19],
  elL: [-0.058, 0.14, -0.2],
  shR: [0.058, 0.29, -0.19],
  elR: [0.058, 0.14, -0.2],
  hipL: [-0.064, 0.3, 0.19],
  kneeL: [-0.064, 0.125, 0.25],
  hipR: [0.064, 0.3, 0.19],
  kneeR: [0.064, 0.125, 0.25],
  tail1: [0, 0.35, 0.27],
  tail2: [0, 0.29, 0.41],
  tail3: [0, 0.23, 0.54],
};
// where the paws are in the rest pose (ends of the lower legs)
export const PAW = { elL: [-0.058, 0.018, -0.205], elR: [0.058, 0.018, -0.205], kneeL: [-0.064, 0.018, 0.205], kneeR: [0.064, 0.018, 0.205] };
const BI = Object.fromEntries(BONES.map((b, i) => [b, i]));

const C = {
  coat: new Color('#c8561f'),
  dark: new Color('#8f3812'),
  cream: new Color('#f2e3cc'),
  sock: new Color('#231a15'),
  nose: new Color('#141010'),
  eye: new Color('#1d140c'),
  berry: new Color('#c2334a'),
  dirt: new Color('#5d4029'),
  hole: new Color('#120c08'),
};

// coats: 'red' (Hearthmeadow) and 'arctic' (the white winter coat in the snow). Shape factors:
// ears (length, width), the cheek ruffs and the tail's thickness
const COATS = {
  red: { pal: C, ear: 1, earW: 1, ruff: 1, tail: 1 },
  arctic: {
    pal: {
      coat: new Color('#eef2f5'),
      dark: new Color('#b9c6d2'), // (a cool blue-grey shading along the back)
      cream: new Color('#fbfcfd'),
      sock: new Color('#dde3e9'),
      nose: new Color('#141010'),
      eye: new Color('#1a1410'),
      tip: new Color('#cfd8e0'),
    },
    ear: 0.78, earW: 1.12, ruff: 1.3, tail: 1.2, // (small round ears, a thick ruff, an extra-bushy tail)
  },
};

const GEOS = {};
function buildGeometry(coatName = 'red') {
  const { add, blend, tube, blob, spike, tipCol, done } = makeBuilder(BI, 0.16);
  const CO = COATS[coatName] || COATS.red;
  const C = CO.pal;
  const coat = (cream, cy, hh) => (x, y, z, out) => out.copy(C.coat).lerp(C.dark, smooth(0.6, 1, (y - cy) / hh) * 0.35).lerp(C.cream, cream(x, y, z));

  // ---- body: one lofted shape from the rump to the chest ----
  {
    // [z, centre y, half width, half height]
    const S = [
      [0.31, 0.345, 0.02, 0.02],
      [0.28, 0.345, 0.07, 0.07],
      [0.21, 0.345, 0.097, 0.1],
      [0.1, 0.342, 0.092, 0.092],
      [0.0, 0.345, 0.088, 0.088],
      [-0.1, 0.35, 0.095, 0.1],
      [-0.18, 0.36, 0.096, 0.105],
      [-0.24, 0.375, 0.075, 0.088],
      [-0.28, 0.39, 0.03, 0.04],
    ];
    const R = 14;
    const p = [];
    const ix = [];
    for (let i = 0; i < S.length; i++) {
      const [z, cy, hw, hh] = S[i];
      for (let j = 0; j <= R; j++) {
        const a = (j / R) * TAU;
        const s = Math.sin(a);
        p.push(Math.cos(a) * hw, cy + s * hh * (s > 0 ? 1 : 0.9), z);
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
      coat((x, y, z) => smooth(-0.03, -0.075, y - 0.345) * (z < -0.12 ? 1 : 0.85), 0.345, 0.1),
      (x, y, z) => (z > 0.08 ? blend('hips', 'spine', smooth(0.2, 0.0, z)) : blend('spine', 'chest', smooth(0.02, -0.16, z))),
    );
  }
  // ---- neck + head ----
  add(tube([0, 0.37, -0.2], [0, 0.48, -0.32], [0.068, 0.062, 0.055], 12), coat((x, y, z) => smooth(0.0, 0.035, (-0.25 - z) * 0.6 - (y - 0.42) * 0.3) * 0.95, 0.43, 0.07), (x, y, z) => blend('chest', 'neck', smooth(0.36, 0.42, y)).map(([b, w]) => [b === 'neck' && y > 0.46 ? 'head' : b, w]));
  add(blob([0, 0.5, -0.335], 0.072, 0.064, 0.078, 14, 10), coat((x, y, z) => smooth(0.485, 0.465, y) * smooth(0.02, 0.05, Math.abs(x) + (-0.33 - z) * 0.3), 0.5, 0.06), 'head');
  // cheek ruffs (white, a little fluffy)
  for (const s of [-1, 1]) add(blob([s * 0.05, 0.47, -0.35], 0.04 * CO.ruff, 0.032 * CO.ruff, 0.04 * CO.ruff, 8, 6), (x, y, z, o) => o.copy(C.cream).lerp(C.coat, smooth(0.48, 0.5, y) * 0.6), 'head');
  // the snout: russet on top, cream underneath, a black nose
  add(tube([0, 0.483, -0.37], [0, 0.468, -0.47], [0.043, 0.032, 0.02], 10), (x, y, z, o) => o.copy(C.coat).lerp(C.cream, smooth(0.476, 0.466, y + (z + 0.47) * 0.08)), 'head');
  add(blob([0, 0.47, -0.478], 0.014, 0.012, 0.012, 8, 6), C.nose, 'head');
  add(tube([0, 0.457, -0.37], [0, 0.451, -0.455], [0.028, 0.02, 0.012], 8), C.cream, 'jaw');
  // eyes (dark, a little almond)
  for (const s of [-1, 1]) add(blob([s * 0.034, 0.514, -0.392], 0.013, 0.01, 0.008, 8, 6), C.eye, 'head');
  // ears: tall, black tips
  for (const s of [-1, 1]) {
    const base = [s * 0.042, 0.545, -0.318];
    const dir = [s * 0.32, 1, 0.12];
    add(spike(base, dir, 0.095 * CO.ear, 0.034 * CO.earW, 4).scale(1, 1, 0.6).translate(0, 0, base[2] * 0.4), tipCol(base, dir, 0.095 * CO.ear, C.coat, C.tip || C.sock), s < 0 ? 'earL' : 'earR');
  }
  // ---- legs: russet up top, black socks, little paws ----
  for (const s of [-1, 1]) {
    const L = s < 0 ? 'L' : 'R';
    const sh = J['sh' + L];
    const el = J['el' + L];
    const pf = PAW['el' + L];
    add(tube([sh[0], sh[1] + 0.04, sh[2]], el, [0.036, 0.028, 0.024], 8), (x, y, z, o) => o.copy(C.coat).lerp(C.sock, smooth(0.2, 0.15, y)), (x, y, z) => blend('sh' + L, 'el' + L, smooth(0.16, 0.13, y)));
    add(tube(el, [pf[0], 0.03, pf[2]], [0.022, 0.019, 0.018], 8), C.sock, 'el' + L);
    add(blob([pf[0], pf[1], pf[2] - 0.012], 0.022, 0.017, 0.032, 8, 6), C.sock, 'el' + L);
    const hp = J['hip' + L];
    const kn = J['knee' + L];
    const ph = PAW['knee' + L];
    // the haunch
    add(blob([hp[0] + s * 0.012, 0.29, hp[2] + 0.005], 0.05, 0.085, 0.07, 10, 8), coat(() => 0, 0.3, 0.08), (x, y, z) => blend('hips', 'hip' + L, smooth(0.33, 0.24, y)));
    add(tube([hp[0] + s * 0.008, 0.25, hp[2] + 0.01], kn, [0.034, 0.026, 0.022], 8), (x, y, z, o) => o.copy(C.coat).lerp(C.sock, smooth(0.17, 0.13, y)), (x, y, z) => blend('hip' + L, 'knee' + L, smooth(0.16, 0.12, y)));
    add(tube(kn, [ph[0], 0.03, ph[2]], [0.02, 0.018, 0.017], 8), C.sock, 'knee' + L);
    add(blob([ph[0], ph[1], ph[2] - 0.012], 0.021, 0.016, 0.03, 8, 6), C.sock, 'knee' + L);
  }
  // ---- the tail: big and bushy, white tip ----
  {
    const a = [0, 0.35, 0.27];
    const b = [0, 0.165, 0.69];
    const len = Math.hypot(b[1] - a[1], b[2] - a[2]);
    const along = (x, y, z) => ((y - a[1]) * (b[1] - a[1]) + (z - a[2]) * (b[2] - a[2])) / (len * len);
    add(
      tube(a, b, [0.03, 0.058, 0.078, 0.085, 0.078, 0.058, 0.025].map((r) => r * CO.tail), 12),
      (x, y, z, o) => o.copy(C.coat).lerp(C.dark, 0.25 * smooth(0.3, 0.6, along(x, y, z))).lerp(C.cream, smooth(0.8, 0.86, along(x, y, z))),
      (x, y, z) => {
        const u = along(x, y, z);
        return u < 0.33 ? blend('tail1', 'tail2', smooth(0.15, 0.33, u)) : blend('tail2', 'tail3', smooth(0.45, 0.62, u));
      },
    );
  }
  return done();
}

// ---------------------------------------------------------------
//  One fox (the mesh + its smoothed pose channels)
// ---------------------------------------------------------------
export function makeFoxRig(geo = null, coat = 'red') {
  const g = geo || (GEOS[coat] ||= buildGeometry(coat));
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  const mesh = new SkinnedMesh(g, mat);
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
  // (spine, head and tail: tip up / down first, then turn: a curled tail stays on the ground)
  for (const name of ['spine', 'chest', 'neck', 'head', 'tail1', 'tail2', 'tail3']) bones[name].rotation.order = 'YXZ';
  mesh.add(bones.hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(list));
  mesh.boundingSphere = new Sphere(new Vector3(0, 0.3, 0), 0.9);
  mesh.frustumCulled = true;
  const rest = {};
  for (const name of BONES) rest[name] = bones[name].position.clone();
  const root = new Group();
  root.add(mesh);
  return {
    root, mesh, mat, bones, rest,
    t: Math.random() * 10, ph: 0,
    // smoothed channels
    walk: 1, trot: 0, gallop: 0, amp: 0, sit: 0, lie: 0, sniff: 0, eat: 0, cower: 0, wag: 0, alert: 0, dig: 0, growl: 0,
    hy: 0, hp: 0, pitch: 0, tailUp: 0, ear: 0, earT: 0, earSide: 1,
  };
}

// the still poses, as bone offsets added on top of standing: `y` / `z` = hips moved (m),
// every other key is bone.axis (radians). Tuned with tools/foxpose.mjs (paws on the ground,
// nothing through it). Mirrored pairs: a key ending in '*' goes to both L and R (z flips sign).
export const POSE = {
  sit: { y: -0.19, z: 0.0, 'hips.x': 0.54, 'sh*.x': -0.54, 'hip*.x': 0.95, 'knee*.x': -0.46, 'neck.x': -0.25, 'head.x': -0.25, 'tail1.x': -0.9, 'tail2.y': 0.6, 'tail3.y': 0.6 },
  lie: { y: -0.232, 'spine.y': 0.3, 'chest.y': 0.42, 'sh*.x': 1.36, 'el*.x': 0.02, 'hip*.x': 1.75, 'hip*.z': 0.25, 'knee*.x': 2.4, 'neck.x': -1.31, 'neck.y': 0.6, 'head.x': 0.89, 'head.y': 0.24, 'tail1.x': -0.48, 'tail1.y': 1.06, 'tail2.y': 1.0, 'tail3.y': 0.9 },
  cower: { y: -0.02, 'hips.x': -0.12, 'spine.x': 0.12, 'chest.x': 0.15, 'sh*.x': 0.4, 'el*.x': -0.87, 'hip*.x': -0.17, 'knee*.x': -0.02, 'tail1.x': 0.5, 'neck.x': -0.36 },
  dig: { y: -0.01, 'hips.x': -0.06, 'spine.x': 0.08, 'chest.x': -0.16, 'sh*.x': 0.2, 'el*.x': -0.4, 'hip*.x': 0.08, 'neck.x': -1.5, 'head.x': 0.35, 'tail1.x': -0.35 },
  sniff: { 'hips.x': -0.08, 'spine.x': 0.1, 'chest.x': -0.18, 'sh*.x': 0.24, 'el*.x': -0.54, 'hip*.x': 0.12, 'neck.x': -1.9, 'head.x': 0.43 },
};
// the scraping front paws while digging (radians): swing about the shoulder, elbow bend, extra lift
export const DIG = { swing: 0.32, bend: 0.45, lift: 0.5 };
function apply(B, P, w) {
  for (const key in P) {
    const val = P[key] * w;
    if (key === 'y') B.hips.position.y += val;
    else if (key === 'z') B.hips.position.z += val;
    else {
      const [bone, ax] = key.split('.');
      if (bone.endsWith('*')) {
        const b = bone.slice(0, -1);
        B[b + 'L'].rotation[ax] += ax === 'z' ? -val : val;
        B[b + 'R'].rotation[ax] += val;
      } else B[bone].rotation[ax] += val;
    }
  }
}

// leg phase offsets (fraction of a stride) for walk / trot / gallop
const OFF = {
  hipL: [0, 0.5, 0],
  shL: [0.25, 0, 0.55],
  hipR: [0.5, 0, 0.1],
  shR: [0.75, 0.5, 0.45],
};
const LOWER = { shL: 'elL', shR: 'elR', hipL: 'kneeL', hipR: 'kneeR' };

// pose the rig from the sim (f = F.fox), between the last two steps (alpha)
export function poseFox(v, f, dt, alpha = 1, opts = {}) {
  const B = v.bones;
  const R = v.rest;
  const an = f.anim;
  v.t += dt;
  const t = v.t;
  for (const name of BONES) {
    B[name].position.copy(R[name]);
    B[name].rotation.set(0, 0, 0);
  }
  // where it is
  const x = f.px + (f.x - f.px) * alpha;
  const z = f.pz + (f.z - f.pz) * alpha;
  const y = f.py + (f.y - f.py) * alpha;
  const yaw = f.pyaw + wrap(f.yaw - f.pyaw) * alpha;
  v.root.position.set(x, y, z);
  v.root.rotation.y = yaw;
  // ---- channels ----
  const sp = an.speed;
  const k = (r) => ease(r, dt);
  v.gallop += (smooth(4.3, 6.4, sp) - v.gallop) * k(6);
  v.trot += (smooth(1.6, 2.6, sp) * (1 - smooth(4.3, 6.4, sp)) - v.trot) * k(6);
  v.walk = Math.max(0, 1 - v.trot - v.gallop);
  v.amp += (clamp(sp / 0.9, 0, 1) - v.amp) * k(9);
  v.sit += (an.sit * (1 - an.lie) - v.sit) * k(7);
  v.lie += (an.lie - v.lie) * k(3);
  v.sniff += (an.sniff - v.sniff) * k(5);
  v.eat += (an.eat - v.eat) * k(8);
  v.cower += (an.cower - v.cower) * k(6);
  v.wag += ((an.happy > 0 ? 1 : 0) - v.wag) * k(5);
  v.alert += (an.alert - v.alert) * k(4);
  v.dig += ((an.dig || 0) - v.dig) * k(8);
  v.growl += ((an.growl || 0) - v.growl) * k(8);
  // ground slope under it: pitch the body to match (front paws vs back paws)
  if (!opts.flat) {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const hf = groundHeight(x + fx * 0.2, z + fz * 0.2);
    const hb = groundHeight(x - fx * 0.2, z - fz * 0.2);
    v.pitch += (clamp(Math.atan2(hf - hb, 0.4), -0.5, 0.5) * (1 - v.lie) - v.pitch) * k(8);
  }
  // ---- the gait ----
  const stride = 0.5 + sp * 0.17;
  v.ph = (v.ph + (TAU * sp * dt) / stride) % TAU;
  const A = v.amp * (0.32 * v.walk + 0.48 * v.trot + 0.78 * v.gallop);
  const Lf = v.amp * (0.55 * v.walk + 0.85 * v.trot + 1.2 * v.gallop);
  const moving = 1 - Math.max(v.sit, v.lie);
  for (const leg of ['shL', 'shR', 'hipL', 'hipR']) {
    const o = OFF[leg];
    const phi = v.ph + TAU * (o[0] * v.walk + o[1] * v.trot + o[2] * v.gallop);
    const front = leg[0] === 's';
    B[leg].rotation.x += A * Math.sin(phi) * moving * (front ? 1 : 0.9);
    const lift = Math.max(0, Math.cos(phi));
    B[LOWER[leg]].rotation.x -= Lf * lift * lift * moving * (front ? 1 : 0.7);
    if (!front) B[leg].rotation.x += Lf * 0.25 * lift * moving;
  }
  // body: bob, gallop spine flex, a little roll
  const bob = (0.012 * v.trot + 0.02 * v.gallop) * Math.abs(Math.sin(v.ph)) + 0.006 * v.walk * Math.sin(v.ph * 2);
  B.hips.position.y += bob * moving;
  B.spine.rotation.x += 0.16 * v.gallop * Math.sin(v.ph + 0.6) * moving;
  B.chest.rotation.x -= 0.1 * v.gallop * Math.sin(v.ph + 0.6) * moving;
  B.hips.rotation.z += 0.03 * v.walk * v.amp * Math.sin(v.ph) * moving;
  B.hips.rotation.x += v.pitch;
  // (leaning into a gallop: head lower and forward)
  B.neck.rotation.x -= 0.28 * v.gallop + 0.1 * v.trot;
  // ---- sitting, lying curled up, cowering, nose to the ground (angles in POSE) ----
  const s = v.sit;
  const l = v.lie;
  const c = v.cower;
  const d = Math.max(v.sniff, v.eat);
  if (s > 0.001) apply(B, POSE.sit, s);
  if (l > 0.001) {
    apply(B, POSE.lie, l);
    B.hips.position.y -= Math.sin(t * 1.6) * 0.006 * l; // (breathing)
  }
  if (c > 0.001) apply(B, POSE.cower, c);
  // digging: nose down, front paws scraping in turn (DIG in POSE), dirt flies (render/seeds.js)
  const g = v.dig;
  if (g > 0.001) {
    apply(B, POSE.dig, g);
    for (const [sh, el, ph] of [[B.shL, B.elL, 0], [B.shR, B.elR, Math.PI]]) {
      const w = Math.sin(t * 15 + ph);
      sh.rotation.x += DIG.swing * w * g;
      el.rotation.x -= (DIG.bend + DIG.lift * Math.max(0, Math.cos(t * 15 + ph))) * g;
    }
  }
  // growling: head low and forward, lips back (the jaw a little open, trembling)
  if (v.growl > 0.001) {
    B.neck.rotation.x -= 0.3 * v.growl;
    B.head.rotation.x += 0.15 * v.growl;
    B.jaw.rotation.x += (0.16 + 0.03 * Math.sin(t * 40)) * v.growl;
  }
  if (d > 0.001) {
    apply(B, POSE.sniff, d * (1 - s));
    B.jaw.rotation.x += (0.12 + 0.12 * Math.sin(t * 16)) * v.eat;
    B.head.rotation.y += Math.sin(t * 9) * 0.08 * v.sniff;
  }
  // ---- the head looks at things (clamped), unless busy ----
  const busy = Math.max(d, l, g);
  let wy = 0;
  let wp = 0;
  if (an.looking && busy < 0.5) {
    const lx = an.look.x - x;
    const lz = an.look.z - z;
    wy = clamp(wrap(Math.atan2(-lx, -lz) - yaw), -1.1, 1.1);
    wp = clamp(Math.atan2(an.look.y - (y + 0.5), Math.hypot(lx, lz)), -0.5, 0.6);
    if (Math.abs(wrap(Math.atan2(-lx, -lz) - yaw)) > 2.2) wy = 0; // (behind it: don't twist round)
  }
  v.hy += (wy - v.hy) * k(6);
  v.hp += (wp - v.hp) * k(6);
  B.neck.rotation.y += v.hy * 0.45;
  B.head.rotation.y += v.hy * 0.55;
  B.head.rotation.x += v.hp;
  // ---- ears: up when alert, flat when scared, a twitch now and then ----
  v.earT -= dt;
  if (v.earT < 0) {
    v.earT = 1.5 + Math.random() * 4;
    v.earSide = Math.random() < 0.5 ? -1 : 1;
    v.ear = 1;
  }
  v.ear = Math.max(0, v.ear - dt * 5);
  const flat = c * 0.9 + l * 0.4;
  for (const [e, sd] of [[B.earL, -1], [B.earR, 1]]) {
    e.rotation.x += 0.55 * flat - 0.1 * v.alert + (sd === v.earSide ? 0.3 * v.ear : 0);
    e.rotation.z += sd * (0.15 * flat);
  }
  // ---- the tail: up when moving, down when sitting, wagging when happy ----
  v.tailUp += (smooth(1.5, 5, sp) * moving - v.tailUp) * k(4);
  B.tail1.rotation.x -= 0.32 * v.tailUp;
  B.tail2.rotation.x += 0.1 * v.tailUp + 0.06 * Math.sin(v.ph * 2) * v.amp;
  const sway = Math.sin(t * 1.3) * 0.12 * (1 - l) + Math.sin(t * 14) * 0.45 * v.wag * (1 - l);
  B.tail1.rotation.y += sway;
  B.tail2.rotation.y += sway * 0.6;
  // breathing
  B.chest.scale.setScalar(1 + Math.sin(t * (2 + 2 * smooth(3, 9, sp))) * 0.012);
}

// ---------------------------------------------------------------
//  The fox view: the fox, a tossed berry, the den
// ---------------------------------------------------------------
export function createFoxView(F, { coat = 'red' } = {}) {
  const group = new Group();
  group.name = 'fox';
  const v = makeFoxRig(null, coat);
  group.add(v.root);
  // the berry (tossed / lying on the ground)
  const berry = new Mesh(new SphereGeometry(0.03, 10, 8), new MeshStandardMaterial({ color: C.berry, roughness: 0.4 }));
  berry.castShadow = true;
  berry.visible = false;
  group.add(berry);
  // the den: a low mound of earth with a dark hole, facing the meadow (east)
  const den = new Group();
  {
    const mound = new Mesh(new SphereGeometry(1, 18, 8, 0, TAU, 0, Math.PI / 2), new MeshStandardMaterial({ color: coat === 'arctic' ? new Color('#dfe7ee') : C.dirt, roughness: 1 })); // (snowed over in the snow)
    mound.scale.set(0.95, 0.17, 0.8);
    mound.receiveShadow = true;
    den.add(mound);
    const hole = new Mesh(new CircleGeometry(0.2, 14), new MeshStandardMaterial({ color: C.hole, roughness: 1 }));
    hole.scale.set(1, 0.62, 1);
    hole.position.set(0.62, 0.08, 0);
    hole.rotation.y = Math.PI / 2;
    hole.rotation.x = -0.35;
    den.add(hole);
    // (sit it into the ground: lowest at its edge)
    let lo = Infinity;
    for (let i = 0; i < 8; i++) lo = Math.min(lo, groundHeight(F.den.x + Math.sin(i) * 0.9, F.den.z + Math.cos(i) * 0.8));
    den.position.set(F.den.x, lo - 0.02, F.den.z);
  }
  group.add(den);
  const _p = new Vector3();
  return {
    group,
    rig: v,
    // a spot on the fox's back for a petting hand (strokes from the neck toward the tail)
    backAt(out, time) {
      const f = F.fox;
      v.bones.spine.getWorldPosition(_p);
      const k = Math.sin(time * 4.2) * 0.07 - 0.03;
      out.x = _p.x + Math.sin(f.yaw) * k;
      out.y = _p.y + 0.1;
      out.z = _p.z + Math.cos(f.yaw) * k;
      return out;
    },
    update(dt, time, alpha) {
      const f = F.fox;
      poseFox(v, f, dt, alpha);
      const b = F.flying || F.landed;
      berry.visible = !!b;
      if (b) berry.position.set(b.x, b.y + (F.landed ? 0.02 : 0), b.z);
      den.visible = !F.friend;
    },
  };
}
