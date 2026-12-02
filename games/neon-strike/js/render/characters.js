// =============================================================
//  CHARACTERS — neon androids with procedural animation
// =============================================================
//  Each android is ONE skinned mesh (rounded armour plates glued
//  to a small skeleton) + its gun = 2 draw calls per bot.
//  Animations are made with maths every frame — no animation files:
//   • legs: run / strafe / crouch / slide / jump poses
//   • upper body: aim pitch, bladed shooting stance, recoil, flinch,
//     breathing, idle weight shift, strafe lean
//   • arms: a tiny "IK" solver puts BOTH hands on the gun (grip +
//     foregrip), and the left hand grabs the magazine on reload
//  Extras: soft blob shadows, a teleport beam when spawning, and
//  a burst of armour pieces + sparks when knocked out.
// =============================================================

import {
  Bone, Skeleton, SkinnedMesh, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, CapsuleGeometry,
  PlaneGeometry, InstancedMesh, Object3D, Color, Uint16BufferAttribute, Float32BufferAttribute,
  Vector3, Matrix4, Euler, MeshBasicMaterial, CanvasTexture, AdditiveBlending,
  SubtractiveBlending, DoubleSide,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, fin, rbox, buildGun, GRIPS, LOD, seg } from './gunmodels.js';
import { neonMaterial } from './materials.js';
import { eyeHeight } from '../movement.js';
import { WEAPONS } from '../weapons.js';

const BONES = ['root', 'hips', 'spine', 'head', 'armUL', 'armLL', 'armUR', 'armLR', 'thighL', 'shinL', 'thighR', 'shinR'];
const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
const UPPER = 0.3; // shoulder -> elbow
const LOWER = 0.33; // elbow -> middle of the hand
const SHOULDER_X = 0.27;

// ---------------------------------------------------------------
//  The android model (built once per colour)
// ---------------------------------------------------------------
const box = (w, h, d) => new BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 10) => new CylinderGeometry(rt, rb, h, seg(s));
const sphere = (r, w, h) => new SphereGeometry(r, seg(w), LOD.low ? 3 : h);
const capsule = (r, l) => new CapsuleGeometry(r, l, LOD.low ? 1 : 2, seg(8));
const R = Math.PI / 2;

function bodyGeometry(accent, low = false) {
  const was = LOD.low;
  LOD.low = low;
  try {
    return bodyParts(accent);
  } finally {
    LOD.low = was;
  }
}

function bodyParts(accent) {
  const plateC = new Color('#9aa2c4').lerp(accent, 0.1);
  const PLATE = fin(plateC, [0.55, 0.3]); // painted metal armour
  const FRAME = fin('#2a2f48', 'steel'); // inner frame
  const DARK = fin('#151827', 'rubber'); // joints, soles
  const PAINT = fin(accent, [0.35, 0.32]); // team-coloured pads
  const GLASS = fin('#0a0d18', 'glass'); // face plate
  const P = [];
  const add = (bone, geo, color, glow, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const g = part(geo, color, glow, x, y, z, rx, ry, rz);
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4);
    const sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      si[i * 4] = bone;
      sw[i * 4] = 1;
    }
    g.setAttribute('skinIndex', new Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(sw, 4));
    P.push(g);
  };

  // ---- hips ----
  add(B.hips, rbox(0.32, 0.15, 0.21, 0.05), FRAME, 0, 0, 0.93, 0);
  add(B.hips, rbox(0.36, 0.05, 0.24, 0.02), DARK, 0, 0, 1.0, 0); // belt
  add(B.hips, box(0.09, 0.03, 0.01), accent, 1, 0, 1.0, -0.123); // buckle light
  add(B.hips, rbox(0.06, 0.16, 0.17, 0.025), PLATE, 0, 0.19, 0.9, 0); // side plates
  add(B.hips, rbox(0.06, 0.16, 0.17, 0.025), PLATE, 0, -0.19, 0.9, 0);
  add(B.hips, rbox(0.14, 0.12, 0.04, 0.02), PLATE, 0, 0, 0.9, -0.115);

  // ---- torso (spine) ----
  add(B.spine, rbox(0.25, 0.06, 0.17, 0.025), FRAME, 0, 0, 1.07, 0); // ab segments
  add(B.spine, rbox(0.27, 0.06, 0.18, 0.025), FRAME, 0, 0, 1.13, 0);
  add(B.spine, rbox(0.42, 0.32, 0.25, 0.07, 2), FRAME, 0, 0, 1.32, 0); // chest core
  add(B.spine, rbox(0.2, 0.15, 0.06, 0.03), PLATE, 0, 0.1, 1.39, -0.12); // chest plates
  add(B.spine, rbox(0.2, 0.15, 0.06, 0.03), PLATE, 0, -0.1, 1.39, -0.12);
  add(B.spine, rbox(0.3, 0.09, 0.05, 0.02), PLATE, 0, 0, 1.24, -0.115); // lower chest
  add(B.spine, cyl(0.04, 0.04, 0.03, 6), accent, 1, 0, 1.3, -0.145, R); // reactor core
  add(B.spine, cyl(0.055, 0.055, 0.02, 6), DARK, 0, 0, 1.3, -0.135, R);
  add(B.spine, box(0.012, 0.11, 0.01), accent, 1, 0.155, 1.31, -0.142); // side light lines
  add(B.spine, box(0.012, 0.11, 0.01), accent, 1, -0.155, 1.31, -0.142);
  add(B.spine, rbox(0.3, 0.06, 0.23, 0.025), FRAME, 0, 0, 1.5, 0.01); // collar
  add(B.spine, cyl(0.055, 0.065, 0.1, 8), DARK, 0, 0, 1.55, 0); // neck
  for (const s of [1, -1]) {
    // shoulder pads: rounded, team coloured, with a light strip
    add(B.spine, rbox(0.17, 0.11, 0.24, 0.05, 2), PAINT, 0, 0.3 * s, 1.51, 0, 0, 0, -0.18 * s);
    add(B.spine, box(0.015, 0.02, 0.2), accent, 1, 0.385 * s, 1.475, 0, 0, 0, -0.18 * s);
  }
  // backpack + power cells + antenna
  add(B.spine, rbox(0.3, 0.3, 0.13, 0.04), FRAME, 0, 0, 1.33, 0.18);
  add(B.spine, cyl(0.028, 0.028, 0.22, 8), accent, 1, 0.075, 1.32, 0.255);
  add(B.spine, cyl(0.028, 0.028, 0.22, 8), accent, 1, -0.075, 1.32, 0.255);
  add(B.spine, box(0.08, 0.26, 0.03), DARK, 0, 0, 1.32, 0.255);
  add(B.spine, rbox(0.26, 0.04, 0.05, 0.015), PLATE, 0, 0, 1.46, 0.255);
  add(B.spine, rbox(0.26, 0.04, 0.05, 0.015), PLATE, 0, 0, 1.18, 0.255);
  add(B.spine, cyl(0.007, 0.01, 0.3, 4), FRAME, 0, 0.1, 1.6, 0.21);
  add(B.spine, sphere(0.02, 6, 4), accent, 1, 0.1, 1.76, 0.21);

  // ---- head ----
  add(B.head, rbox(0.25, 0.26, 0.27, 0.08, 2), PLATE, 0, 0, 1.71, 0.01); // helmet
  add(B.head, rbox(0.22, 0.12, 0.05, 0.035), GLASS, 0, 0, 1.71, -0.115); // face glass
  add(B.head, box(0.19, 0.022, 0.012), accent, 1, 0, 1.712, -0.14); // visor line
  add(B.head, box(0.04, 0.026, 0.012), '#ffffff', 1, 0.048, 1.713, -0.143); // eyes
  add(B.head, box(0.04, 0.026, 0.012), '#ffffff', 1, -0.048, 1.713, -0.143);
  add(B.head, rbox(0.17, 0.055, 0.11, 0.02), FRAME, 0, 0, 1.6, -0.06); // jaw
  add(B.head, rbox(0.045, 0.07, 0.22, 0.02), PAINT, 0, 0, 1.85, 0.03); // crest
  add(B.head, box(0.012, 0.012, 0.16), accent, 1, 0, 1.888, 0.03);
  for (const s of [1, -1]) {
    add(B.head, cyl(0.052, 0.052, 0.035, 10), FRAME, 0, 0.13 * s, 1.7, 0.02, 0, 0, R); // ear pods
    add(B.head, cyl(0.028, 0.028, 0.04, 8), accent, 1, 0.133 * s, 1.7, 0.02, 0, 0, R);
  }

  // ---- arms (rest pose: hanging down) ----
  for (const [s, u, l] of [[1, B.armUR, B.armLR], [-1, B.armUL, B.armLL]]) {
    const x = SHOULDER_X * s;
    add(u, sphere(0.065, 10, 6), FRAME, 0, x, 1.42, 0);
    add(u, capsule(0.048, 0.16), DARK, 0, x, 1.28, 0);
    add(u, rbox(0.1, 0.17, 0.11, 0.035), PLATE, 0, x + 0.008 * s, 1.29, 0);
    add(l, rbox(0.085, 0.07, 0.1, 0.03), PAINT, 0, x, 1.13, 0.01); // elbow pad
    add(l, rbox(0.105, 0.2, 0.105, 0.035), PLATE, 0, x, 0.99, 0); // forearm
    add(l, box(0.11, 0.018, 0.11), accent, 1, x, 0.905, 0); // wrist light
    add(l, rbox(0.075, 0.1, 0.09, 0.03), DARK, 0, x, 0.82, -0.005); // hand
    add(l, rbox(0.025, 0.06, 0.03, 0.01), DARK, 0, x - 0.04 * s, 0.84, -0.04); // thumb
  }

  // ---- legs ----
  for (const [s, t, sh] of [[1, B.thighR, B.shinR], [-1, B.thighL, B.shinL]]) {
    const x = 0.13 * s;
    add(t, capsule(0.062, 0.26), DARK, 0, x, 0.7, 0);
    add(t, rbox(0.15, 0.27, 0.16, 0.045), PLATE, 0, x, 0.73, -0.008);
    add(t, box(0.012, 0.14, 0.01), accent, 1, x + 0.076 * s, 0.73, -0.01);
    add(sh, rbox(0.12, 0.11, 0.07, 0.03), PAINT, 0, x, 0.48, -0.075); // knee pad
    add(sh, box(0.04, 0.016, 0.01), accent, 1, x, 0.48, -0.112);
    add(sh, rbox(0.13, 0.3, 0.145, 0.04), PLATE, 0, x, 0.29, 0); // shin
    add(sh, box(0.018, 0.17, 0.01), accent, 1, x, 0.29, -0.075);
    add(sh, rbox(0.15, 0.11, 0.26, 0.035), FRAME, 0, x, 0.075, -0.035); // boot
    add(sh, rbox(0.14, 0.06, 0.07, 0.025), PLATE, 0, x, 0.085, -0.15); // toe cap
    add(sh, rbox(0.155, 0.03, 0.275, 0.012), DARK, 0, x, 0.015, -0.035); // sole
  }
  return mergeGeometries(P);
}

function makeSkeleton() {
  const bone = (x, y, z) => {
    const b = new Bone();
    b.position.set(x, y, z);
    return b;
  };
  const b = {
    root: bone(0, 0, 0),
    hips: bone(0, 0.95, 0),
    spine: bone(0, 0.1, 0),
    head: bone(0, 0.5, 0),
    armUL: bone(-SHOULDER_X, 0.38, 0),
    armLL: bone(0, -UPPER, 0),
    armUR: bone(SHOULDER_X, 0.38, 0),
    armLR: bone(0, -UPPER, 0),
    thighL: bone(-0.13, -0.03, 0),
    shinL: bone(0, -0.44, 0),
    thighR: bone(0.13, -0.03, 0),
    shinR: bone(0, -0.44, 0),
  };
  b.root.add(b.hips);
  b.hips.add(b.spine, b.thighL, b.thighR);
  b.spine.add(b.head, b.armUL, b.armUR);
  b.armUL.add(b.armLL);
  b.armUR.add(b.armLR);
  b.thighL.add(b.shinL);
  b.thighR.add(b.shinR);
  return b;
}

// ---------------------------------------------------------------
//  Two-bone arm IK: bend the elbow so the hand reaches `target`
//  (given in the spine's space). Bones hang along -Y at rest and
//  the elbow bends around its local X axis.
// ---------------------------------------------------------------
const _d = new Vector3();
const _p = new Vector3();
const _u = new Vector3();
const _n = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
const _m = new Matrix4();
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function solveArm(upper, lower, target, pole) {
  _d.subVectors(target, upper.position);
  const D = clamp(_d.length(), 0.08, UPPER + LOWER - 0.002);
  _d.normalize();
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize(); // elbow points this way
  const a = Math.acos(clamp((UPPER * UPPER + D * D - LOWER * LOWER) / (2 * UPPER * D), -1, 1));
  const elbow = Math.acos(clamp((UPPER * UPPER + LOWER * LOWER - D * D) / (2 * UPPER * LOWER), -1, 1));
  _u.copy(_d).multiplyScalar(Math.cos(a)).addScaledVector(_p, Math.sin(a)); // upper arm direction
  _n.crossVectors(_p, _d).normalize(); // hinge axis
  _z.crossVectors(_u, _n);
  _m.makeBasis(_n, _y.copy(_u).negate(), _z);
  upper.quaternion.setFromRotationMatrix(_m);
  lower.rotation.set(Math.PI - elbow, 0, 0);
}
const POLE_L = new Vector3(-0.7, -1, 0.35);
const POLE_R = new Vector3(0.8, -1, 0.3);
const X_AXIS = new Vector3(1, 0, 0);
const WHITE = new Color('#ffffff');

// ---------------------------------------------------------------
//  Small textures
// ---------------------------------------------------------------
function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#000';
  x.fillRect(0, 0, 64, 64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 31);
  g.addColorStop(0, 'rgb(170,170,170)');
  g.addColorStop(0.45, 'rgb(120,120,120)');
  g.addColorStop(1, 'rgb(0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}
function beamTexture() {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 64;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 64, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.15, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 8, 64);
  return new CanvasTexture(c);
}

// =============================================================
//  fx (optional): { spark(p, n, color, count, speed, life), flash(p, color, intensity, life, range) }
export function createCharacters(scene, map, fx = null) {
  const gunGeos = {};
  const gunMat = neonMaterial({ rim: 0.3 });
  const getGun = (id, low = false) => (gunGeos[id + (low ? '-low' : '')] ??= buildGun(id, low));
  const bodyGeos = new Map(); // one geometry per colour, shared
  const list = new Map();
  const tmpO = new Object3D();
  const hidden = new Object3D();
  hidden.scale.setScalar(0);
  hidden.updateMatrix();
  const col = new Color();

  // ---------- blob shadows (one instanced mesh for everyone) ----------
  const MAXSH = 24;
  const shadows = new InstancedMesh(
    new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({
      map: blobTexture(), transparent: true, depthWrite: false, blending: SubtractiveBlending, premultipliedAlpha: true,
      fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
    MAXSH,
  );
  shadows.frustumCulled = false;
  shadows.renderOrder = 1;
  for (let i = 0; i < MAXSH; i++) {
    shadows.setMatrixAt(i, hidden.matrix);
    shadows.setColorAt(i, col.setRGB(1, 1, 1));
  }
  scene.add(shadows);
  let shN = 0;
  const up = new Vector3(0, 1, 0);
  const nrm = new Vector3();
  function shadowAt(x, z, feetY, size) {
    if (shN >= MAXSH) return;
    const g = map.groundUnder(x, z, 0.3, feetY + 0.05);
    if (g < 0) return;
    const above = Math.max(0, feetY - g);
    const k = Math.max(0, 1 - above / 3.5);
    if (k <= 0.02) return;
    const i = Math.floor(x);
    const j = Math.floor(z);
    const c = map.idx(i, j);
    const onRamp = map.inside(i, j) && Math.abs(map.heightAt(x, z) - g) < 0.05 && (map.rx[c] || map.rz[c]);
    tmpO.position.set(x, g + 0.025, z);
    if (onRamp) tmpO.quaternion.setFromUnitVectors(up, nrm.set(-map.rx[c], 1, -map.rz[c]).normalize());
    else tmpO.quaternion.identity();
    const sz = size * (1 + above * 0.15);
    tmpO.scale.set(sz, 1, sz);
    tmpO.updateMatrix();
    shadows.setMatrixAt(shN, tmpO.matrix);
    shadows.setColorAt(shN, col.setScalar(k));
    shN++;
  }

  // ---------- spawn beams ----------
  const MAXB = 6;
  const beams = new InstancedMesh(
    mergeGeometries([
      new CylinderGeometry(0.5, 0.5, 2.6, 18, 1, true), // outer glow
      new CylinderGeometry(0.15, 0.15, 3.2, 10, 1, true).translate(0, 0.3, 0), // hot core
    ]).translate(0, 1.3, 0),
    new MeshBasicMaterial({ map: beamTexture(), transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false, toneMapped: false }),
    MAXB,
  );
  beams.frustumCulled = false;
  for (let i = 0; i < MAXB; i++) {
    beams.setMatrixAt(i, hidden.matrix);
    beams.setColorAt(i, col.setRGB(0, 0, 0));
  }
  scene.add(beams);
  const beamState = Array.from({ length: MAXB }, () => ({ life: 0, x: 0, y: 0, z: 0, c: new Color() }));
  let bNext = 0;
  const BEAM_LIFE = 0.7;
  function beam(x, y, z, color) {
    const b = beamState[bNext];
    bNext = (bNext + 1) % MAXB;
    b.life = BEAM_LIFE;
    b.x = x;
    b.y = y;
    b.z = z;
    b.c.set(color);
    fx?.spark({ x, y: y + 0.2, z }, { x: 0, y: 1, z: 0 }, color, 14, 4, 0.5);
    fx?.flash({ x, y: y + 1.2, z }, color, 18, 0.35, 7);
  }

  // ---------- knockout debris (armour pieces) ----------
  const MAXD = 200;
  const debrisMat = neonMaterial({ rim: 0.25 });
  const debris = new InstancedMesh(part(new BoxGeometry(1, 1, 1), fin('#ffffff', [0.6, 0.35]), 0), debrisMat, MAXD);
  debris.visible = false;
  debris.count = MAXD;
  debris.frustumCulled = false;
  const dState = Array.from({ length: MAXD }, () => ({ life: 0, p: new Vector3(), v: new Vector3(), r: new Vector3(), w: new Vector3(), s: new Vector3() }));
  for (let i = 0; i < MAXD; i++) {
    debris.setMatrixAt(i, hidden.matrix);
    debris.setColorAt(i, col.setRGB(1, 1, 1));
  }
  scene.add(debris);
  let dNext = 0;

  function create(actor) {
    const accent = new Color(actor.color);
    const key = accent.getHexString();
    if (!bodyGeos.has(key)) bodyGeos.set(key, { high: bodyGeometry(accent), low: bodyGeometry(accent, true) });
    const mat = neonMaterial({ rimA: accent, rimB: '#7f8cff', rim: 0.38 });
    const bones = makeSkeleton();
    const geos = bodyGeos.get(key);
    const body = new SkinnedMesh(geos.high, mat);
    body.add(bones.root);
    body.bind(new Skeleton(BONES.map((n) => bones[n])));
    body.frustumCulled = false;
    const gun = new Mesh(getGun(actor.loadout), gunMat);
    gun.scale.setScalar(0.95);
    body.add(gun); // the gun is posed in body space; the hands follow it
    scene.add(body);
    const c = {
      body, bones, gun, mat, accent, geos, low: false,
      plate: new Color('#9aa2c4').lerp(accent, 0.1),
      gunId: actor.loadout,
      phase: Math.random() * 6,
      t: Math.random() * 10,
      lean: 0,
      roll: 0,
      kick: 0,
      spawnFx: 0,
      alive: false,
    };
    list.set(actor.id, c);
    return c;
  }

  // Burst into armour pieces: [x, y, z, w, h, d, team colour?]
  const PIECES = [
    [0, 1.32, 0, 0.42, 0.32, 0.25, 0], [0, 1.71, 0, 0.25, 0.26, 0.27, 0], [0.3, 1.51, 0, 0.17, 0.11, 0.24, 1],
    [-0.3, 1.51, 0, 0.17, 0.11, 0.24, 1], [0.27, 1.29, 0, 0.1, 0.17, 0.11, 0], [-0.27, 1.29, 0, 0.1, 0.17, 0.11, 0],
    [0.27, 0.99, 0, 0.105, 0.2, 0.105, 0], [-0.27, 0.99, 0, 0.105, 0.2, 0.105, 0], [0.13, 0.73, 0, 0.15, 0.27, 0.16, 0],
    [-0.13, 0.73, 0, 0.15, 0.27, 0.16, 0], [0.13, 0.29, 0, 0.13, 0.3, 0.145, 0], [-0.13, 0.29, 0, 0.13, 0.3, 0.145, 0],
    [0, 0.93, 0, 0.32, 0.15, 0.21, 0], [0, 1.33, 0.18, 0.3, 0.3, 0.13, 0], [0.13, 0.48, -0.07, 0.12, 0.11, 0.07, 1],
    [-0.13, 0.48, -0.07, 0.12, 0.11, 0.07, 1], [0, 1.85, 0.03, 0.045, 0.07, 0.22, 1],
  ];
  function shatter(c, actor) {
    const m = actor.m;
    const s = Math.sin(m.yaw);
    const co = Math.cos(m.yaw);
    for (const [x, y, z, w, h, d, team] of PIECES) {
      const k = dNext;
      dNext = (dNext + 1) % MAXD;
      const st = dState[k];
      st.life = 2.6 + Math.random() * 0.8;
      st.p.set(m.pos.x + x * co + z * s, m.pos.y + y, m.pos.z - x * s + z * co);
      st.v.set(m.vel.x * 0.5 + (Math.random() - 0.5) * 5, 2.5 + Math.random() * 4, m.vel.z * 0.5 + (Math.random() - 0.5) * 5);
      st.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      st.w.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      st.s.set(w, h, d);
      debris.setColorAt(k, team ? c.accent : col.copy(c.plate).multiplyScalar(0.8));
    }
    debris.instanceColor.needsUpdate = true;
    const mid = { x: m.pos.x, y: m.pos.y + 1.2, z: m.pos.z };
    fx?.spark(mid, { x: 0, y: 0.5, z: 0 }, c.accent, 28, 7, 0.7);
    fx?.spark(mid, { x: 0, y: 0.3, z: 0 }, '#ffffff', 12, 5, 0.35);
    fx?.flash(mid, c.accent, 30, 0.35, 9);
  }

  function updateDebris(dt) {
    let any = false;
    for (let k = 0; k < MAXD; k++) {
      const st = dState[k];
      if (st.life <= 0) continue;
      any = true;
      st.life -= dt;
      st.v.y -= 20 * dt;
      st.p.addScaledVector(st.v, dt);
      const g = map.heightAt(st.p.x, st.p.z) + st.s.y * 0.3;
      if (st.p.y < g) {
        st.p.y = g;
        st.v.y = Math.abs(st.v.y) * 0.3;
        st.v.x *= 0.7;
        st.v.z *= 0.7;
        st.w.multiplyScalar(0.7);
      }
      st.r.addScaledVector(st.w, dt);
      const fade = Math.min(1, st.life / 0.5);
      tmpO.position.copy(st.p);
      tmpO.rotation.set(st.r.x, st.r.y, st.r.z);
      tmpO.scale.copy(st.s).multiplyScalar(st.life <= 0 ? 0 : fade);
      tmpO.updateMatrix();
      debris.setMatrixAt(k, tmpO.matrix);
    }
    if (any) debris.instanceMatrix.needsUpdate = true;
    debris.visible = any;

    // spawn beams
    for (let i = 0; i < MAXB; i++) {
      const b = beamState[i];
      if (b.life <= 0) {
        beams.setMatrixAt(i, hidden.matrix);
        continue;
      }
      b.life -= dt;
      const t = 1 - Math.max(0, b.life) / BEAM_LIFE;
      tmpO.position.set(b.x, b.y, b.z);
      tmpO.rotation.set(0, 0, 0);
      tmpO.scale.set(1 - t * 0.6, 0.4 + Math.min(1, t * 4) * 0.8, 1 - t * 0.6);
      tmpO.updateMatrix();
      beams.setMatrixAt(i, b.life > 0 ? tmpO.matrix : hidden.matrix);
      beams.setColorAt(i, col.copy(b.c).lerp(WHITE, 0.25 * (1 - t)).multiplyScalar((1 - t) ** 1.5 * 2.4));
    }
    beams.instanceMatrix.needsUpdate = true;
    beams.instanceColor.needsUpdate = true;

    // shadows were queued during update(); hide the rest
    for (let i = shN; i < MAXSH; i++) shadows.setMatrixAt(i, hidden.matrix);
    shadows.instanceMatrix.needsUpdate = true;
    shadows.instanceColor.needsUpdate = true;
    shN = 0;
  }

  // ---------- per-frame pose ----------
  const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
  const gunOff = new Vector3();
  const tgt = new Vector3();
  const gunEuler = new Euler();
  function pose(c, actor, vis, dt) {
    const m = actor.m;
    const b = c.bones;
    const ars = actor.arsenal;
    c.t += dt;
    c.body.position.set(vis.x, vis.y, vis.z);
    c.body.rotation.y = vis.yaw;

    // local velocity: forward / sideways
    const s = Math.sin(vis.yaw);
    const co = Math.cos(vis.yaw);
    const fwd = -m.vel.x * s - m.vel.z * co;
    const side = m.vel.x * co - m.vel.z * s;
    const speed = Math.hypot(m.vel.x, m.vel.z);
    const grounded = m.onGround;
    c.phase += speed * dt * 2.3 * (fwd < -0.5 ? -1 : 1);
    const run = Math.min(1, speed / 7);
    const sw = Math.sin(c.phase);
    const sw2 = Math.sin(c.phase + Math.PI);
    const idle = grounded && speed < 0.6 ? 1 : 0;

    let tL = 0;
    let tR = 0;
    let sL = 0;
    let sR = 0;
    let zL = 0;
    let zR = 0;
    let hipY = 0;
    let lean = 0;
    if (!grounded && !m.padFlight) {
      tL = 0.6;
      tR = 0.2;
      sL = -1.1;
      sR = -0.5;
    } else if (!grounded) {
      tL = tR = 0.4;
      sL = sR = -0.9;
    } else if (m.sliding > 0) {
      tR = 1.35;
      sR = -0.1;
      tL = 0.35;
      sL = -1.6;
      hipY = -0.45;
      lean = -0.45;
    } else {
      const strafe = Math.abs(side) > Math.abs(fwd) * 1.2;
      if (strafe) {
        zR = sw * 0.35 * run;
        zL = sw * 0.35 * run;
        sL = -Math.max(0, sw) * 0.6 * run;
        sR = -Math.max(0, sw2) * 0.6 * run;
      } else {
        tL = sw * 0.75 * run;
        tR = sw2 * 0.75 * run;
        sL = -Math.max(0, -sw) * 1.1 * run - 0.1;
        sR = -Math.max(0, -sw2) * 1.1 * run - 0.1;
      }
      lean = fwd * 0.018;
      hipY = -Math.abs(Math.cos(c.phase)) * 0.05 * run;
    }
    // crouch blends in on top
    const cr = m.crouchAmt;
    if (m.sliding <= 0 && grounded) {
      tL += cr * 1.0;
      tR += cr * 1.0;
      sL -= cr * 1.5;
      sR -= cr * 1.5;
      hipY -= cr * 0.38;
    }
    // idle: slow weight shift from foot to foot
    const shift = Math.sin(c.t * 0.9) * idle;
    b.thighL.rotation.set(tL, 0, zL - shift * 0.03);
    b.thighR.rotation.set(tR, 0, -zR - shift * 0.03);
    b.shinL.rotation.x = sL;
    b.shinR.rotation.x = sR;
    b.hips.position.set(shift * 0.018, 0.95 + hipY, 0);
    // lean into strafes
    c.roll += (clamp(-side * 0.022, -0.12, 0.12) * (grounded ? 1 : 0.3) - c.roll) * ease(8, dt);
    b.hips.rotation.set(0, 0, c.roll + shift * 0.03);

    // upper body: aim + bladed stance + breathing + recoil + flinch
    c.lean += (lean - c.lean) * ease(10, dt);
    c.kick = Math.max(0, c.kick - dt * 6);
    const pitch = vis.pitch;
    const breathe = Math.sin(c.t * 1.9);
    const blade = m.sliding > 0 ? 0 : -0.38;
    const flinch = (actor.flinch || 0) * 0.25 * Math.sin(c.t * 50);
    b.spine.position.y = 0.1 + breathe * 0.006;
    b.spine.rotation.set(c.lean + pitch * 0.4 + c.kick * 0.12 + breathe * 0.012, blade, flinch - c.roll * 0.6);
    b.head.rotation.set(pitch * 0.45 - breathe * 0.01, -blade * 0.85 + Math.sin(c.t * 0.6) * 0.06 * idle, c.roll * 0.4);

    // the gun: held at the chest, pointing where the bot aims
    const reload = ars.reloading > 0 ? Math.sin(Math.min(1, 1 - ars.reloading / (WEAPONS[c.gunId]?.reload || 1.6)) * Math.PI) : 0;
    const melee = ars.meleeAnim > 0 ? Math.sin((ars.meleeAnim / 0.35) * Math.PI) : 0;
    const sprint = m.sprinting && ars.reloading <= 0 ? 1 : 0;
    const G = GRIPS[c.gunId] || GRIPS.rifle;
    gunOff.set(G.hold[0], G.hold[1] - sprint * 0.06, G.hold[2] + c.kick * 0.06 - melee * 0.22);
    gunOff.applyAxisAngle(X_AXIS, pitch * 0.85);
    gunOff.y += 0.95 + hipY + 0.43 + breathe * 0.005;
    gunOff.z += c.lean * 0.3;
    c.gun.position.copy(gunOff);
    gunEuler.set(pitch + c.kick * 0.18 - sprint * 0.55 - reload * 0.35, melee * 0.5 + sprint * 0.4, reload * 0.6, 'YXZ');
    c.gun.quaternion.setFromEuler(gunEuler);

    // arms: IK both hands onto the gun
    c.body.updateMatrixWorld(true);
    b.spine.worldToLocal(c.gun.localToWorld(tgt.fromArray(G.grip)));
    solveArm(b.armUR, b.armLR, tgt, POLE_R);
    b.spine.worldToLocal(c.gun.localToWorld(tgt.fromArray(reload > 0.3 ? G.mag : G.fore)));
    solveArm(b.armUL, b.armLL, tgt, POLE_L);

    // spawn: grow up out of the teleport beam
    if (c.spawnFx > 0) {
      c.spawnFx = Math.max(0, c.spawnFx - dt * 2.2);
      c.body.scale.set(1, Math.max(0.05, 1 - c.spawnFx ** 3), 1);
    } else {
      c.body.scale.setScalar(1);
    }
    // hit flash, spawn glow, and a soft pulse while spawn-protected
    const flash = (actor.flinch || 0) * 0.8 + c.spawnFx * 0.9 + (actor.protect > 0 ? 0.22 + 0.18 * Math.sin(c.t * 20) : 0);
    c.mat.emissive.setScalar(flash);
  }

  // vis: interpolated {x, y, z, yaw, pitch}. hide = it's you (first person)
  // low = far away (or Low graphics): use the cheaper model
  function update(actor, vis, dt, hide = false, low = false) {
    const c = list.get(actor.id) || create(actor);
    if (!actor.alive) {
      c.body.visible = false;
      if (c.alive) shatter(c, actor);
      c.alive = false;
      return c;
    }
    if (!c.alive) {
      // just (re)spawned
      if (!hide) beam(vis.x, vis.y, vis.z, c.accent);
      c.spawnFx = hide ? 0 : 1;
    }
    c.alive = true;
    const gid = actor.arsenal.slots[actor.arsenal.current] || c.gunId;
    if (gid !== c.gunId || low !== c.low) {
      c.gunId = gid;
      c.low = low;
      c.gun.geometry = getGun(gid, low);
      c.body.geometry = low ? c.geos.low : c.geos.high;
    }
    shadowAt(vis.x, vis.z, vis.y, 0.95);
    c.body.visible = !hide;
    if (!hide) pose(c, actor, vis, dt);
    return c;
  }

  function kick(actorId) {
    const c = list.get(actorId);
    if (c) c.kick = 1;
  }

  // where to put the name tag
  const headPos = new Vector3();
  function head(actor, vis) {
    return headPos.set(vis.x, vis.y + eyeHeight(actor.m) + 0.55, vis.z);
  }

  function dispose() {
    for (const c of list.values()) {
      scene.remove(c.body);
      c.mat.dispose();
    }
    for (const g of bodyGeos.values()) {
      g.high.dispose();
      g.low.dispose();
    }
    bodyGeos.clear();
    list.clear();
    scene.remove(debris, shadows, beams);
    debris.geometry.dispose();
    debrisMat.dispose();
    for (const o of [shadows, beams]) {
      o.geometry.dispose();
      o.material.map.dispose();
      o.material.dispose();
    }
    gunMat.dispose();
  }

  return { update, updateDebris, kick, head, dispose, list };
}
