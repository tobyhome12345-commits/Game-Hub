// =============================================================
//  EFFECTS — tracers, sparks, explosions, rail beams, rockets,
//  grenades, pickups. All pooled: nothing is created mid-fight,
//  so there are no garbage-collection stutters.
// =============================================================
//  Fading trick: everything uses additive blending, so fading a
//  colour to black makes it disappear smoothly — no transparency
//  sorting needed.
// =============================================================

import {
  BufferGeometry, BufferAttribute, Mesh, Points, PointsMaterial, MeshBasicMaterial,
  InstancedMesh, IcosahedronGeometry, SphereGeometry, Object3D, Color, Vector3, CanvasTexture,
  AdditiveBlending, DynamicDrawUsage, CylinderGeometry, BoxGeometry, TorusGeometry, Group, DoubleSide,
  PlaneGeometry, RingGeometry, PointLight, CircleGeometry, SubtractiveBlending, Quaternion,
} from 'three';

const WHITE = new Color('#ffffff');

function beamTexture() {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 64;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 64, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 8, 64);
  return new CanvasTexture(c);
}
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, fin, rbox, buildGun } from './gunmodels.js';
import { neonMaterial } from './materials.js';
import { NEON } from './world.js';

function fireTexture() {
  // soft round glow with a hot centre and a few flame-like lumps
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    const cx = 64 + Math.cos(a) * 16;
    const cy = 64 + Math.sin(a) * 16;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, 46);
    g.addColorStop(0, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  }
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 32, 32);
  return new CanvasTexture(c);
}

function starTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,230,180,0.85)');
  g.addColorStop(1, 'rgba(255,140,60,0)');
  x.fillStyle = g;
  x.beginPath();
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const r = k % 2 ? 11 : 32;
    x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  x.fill();
  return new CanvasTexture(c);
}

// white = how much to darken (used with subtractive blending)
function scorchTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#000';
  x.fillRect(0, 0, 64, 64);
  for (let k = 0; k < 9; k++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() * 10;
    const cx = 32 + Math.cos(a) * d;
    const cy = 32 + Math.sin(a) * d;
    const r = 10 + Math.random() * 14;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
  }
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 7);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

export function createEffects(scene, map) {
  // quality: 'low' = no smoke/decals and fewer sparks, 'high' = more sparks
  let fxLow = false;
  let sparkMul = 1;
  const dot = dotTexture();

  // ---------------- 2 real lights for flashes ----------------
  // Always exactly 2 lights in the scene (just dimmed to 0 when idle),
  // so the GPU never has to rebuild its shaders mid-fight.
  const lights = [0, 1].map(() => {
    const l = new PointLight('#ffffff', 0, 8, 2);
    l.position.set(0, -50, 0);
    scene.add(l);
    return { l, life: 0, max: 1, peak: 0 };
  });
  function flash(p, color, intensity = 10, life = 0.1, range = 8) {
    let best = lights[0];
    for (const L of lights) if (L.l.intensity < best.l.intensity) best = L;
    if (best.l.intensity > intensity) return; // both busy with something brighter
    best.l.position.set(p.x, p.y, p.z);
    best.l.color.set(color);
    best.l.distance = range;
    best.l.intensity = best.peak = intensity;
    best.life = best.max = life;
  }

  // ---------------- tracers (camera-facing ribbons) ----------------
  const MAXT = 96;
  const tPos = new Float32Array(MAXT * 6 * 3);
  const tCol = new Float32Array(MAXT * 6 * 3);
  const tGeo = new BufferGeometry();
  tGeo.setAttribute('position', new BufferAttribute(tPos, 3).setUsage(DynamicDrawUsage)); // BufferAttribute = no copy
  tGeo.setAttribute('color', new BufferAttribute(tCol, 3).setUsage(DynamicDrawUsage));
  const tracerMesh = new Mesh(tGeo, new MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  tracerMesh.frustumCulled = false;
  scene.add(tracerMesh);
  const tracers = Array.from({ length: MAXT }, () => ({ life: 0, max: 1, a: new Vector3(), b: new Vector3(), c: new Color(), w: 0.02 }));
  let tNext = 0;

  function tracer(a, b, color, width = 0.025, life = 0.08) {
    const t = tracers[tNext];
    tNext = (tNext + 1) % MAXT;
    t.a.copy(a);
    t.b.copy(b);
    t.c.set(color);
    t.w = width;
    t.life = t.max = life;
  }

  // ---------------- sparks / dust (points) ----------------
  const MAXS = 400;
  const sPos = new Float32Array(MAXS * 3).fill(-999);
  const sCol = new Float32Array(MAXS * 3);
  const sVel = new Float32Array(MAXS * 3);
  const sLife = new Float32Array(MAXS);
  const sMax = new Float32Array(MAXS);
  const sBase = new Float32Array(MAXS * 3);
  const sGrav = new Float32Array(MAXS);
  const sGeo = new BufferGeometry();
  sGeo.setAttribute('position', new BufferAttribute(sPos, 3).setUsage(DynamicDrawUsage));
  sGeo.setAttribute('color', new BufferAttribute(sCol, 3).setUsage(DynamicDrawUsage));
  const sparks = new Points(sGeo, new PointsMaterial({ size: 0.18, map: dot, vertexColors: true, blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  sparks.frustumCulled = false;
  scene.add(sparks);
  let sNext = 0;
  const cTmp = new Color();
  function spark(p, n, color, count = 6, speed = 4, life = 0.4, grav = 1) {
    cTmp.set(color);
    count = Math.max(1, Math.round(count * sparkMul));
    for (let k = 0; k < count; k++) {
      const i = sNext;
      sNext = (sNext + 1) % MAXS;
      sPos[i * 3] = p.x;
      sPos[i * 3 + 1] = p.y;
      sPos[i * 3 + 2] = p.z;
      const rx = (Math.random() - 0.5) * 2;
      const ry = (Math.random() - 0.5) * 2;
      const rz = (Math.random() - 0.5) * 2;
      sVel[i * 3] = (n.x + rx * 0.7) * speed * (0.4 + Math.random());
      sVel[i * 3 + 1] = (n.y + ry * 0.7 + 0.4) * speed * (0.4 + Math.random());
      sVel[i * 3 + 2] = (n.z + rz * 0.7) * speed * (0.4 + Math.random());
      sLife[i] = sMax[i] = life * (0.5 + Math.random());
      sBase[i * 3] = cTmp.r;
      sBase[i * 3 + 1] = cTmp.g;
      sBase[i * 3 + 2] = cTmp.b;
      sGrav[i] = grav;
    }
  }

  // ---------------- soft glowing puffs (smoke lit by neon, fire balls) ----------------
  const MAXF = 96;
  const puffMesh = new InstancedMesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ map: dot, blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false }),
    MAXF,
  );
  puffMesh.frustumCulled = false;
  const fState = Array.from({ length: MAXF }, () => ({ life: 0, max: 1, p: new Vector3(), v: new Vector3(), s0: 1, s1: 1, c: new Color(), rot: 0 }));
  let fNext = 0;
  // smoke that drifts and grows; color = brightest moment
  function puff(p, v, color, s0, s1, life) {
    if (fxLow) return;
    const f = fState[fNext];
    fNext = (fNext + 1) % MAXF;
    f.p.copy(p);
    f.v.copy(v);
    f.c.set(color);
    f.s0 = s0;
    f.s1 = s1;
    f.life = f.max = life * (0.8 + Math.random() * 0.4);
    f.rot = Math.random() * 6.28;
  }

  // ---------------- muzzle flashes of other players/bots ----------------
  const MAXM = 16;
  const muzMesh = new InstancedMesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ map: starTexture(), blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false, toneMapped: false }),
    MAXM,
  );
  muzMesh.frustumCulled = false;
  const mState = Array.from({ length: MAXM }, () => ({ life: 0, p: new Vector3(), s: 0.3, c: new Color(), rot: 0 }));
  let mNext = 0;
  function muzzle(p, color, big = false) {
    const m = mState[mNext];
    mNext = (mNext + 1) % MAXM;
    m.p.copy(p);
    m.s = big ? 0.75 : 0.45;
    m.c.set(color).lerp(WHITE, 0.55);
    m.life = 0.06;
    m.rot = Math.random() * 6.28;
  }

  // ---------------- impact marks: scorch/bullet holes + glowing embers ----------------
  const MAXD = 64;
  const scorchMesh = new InstancedMesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ map: scorchTexture(), transparent: true, depthWrite: false, blending: SubtractiveBlending, premultipliedAlpha: true, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    MAXD,
  );
  const emberMesh = new InstancedMesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ map: dot, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    MAXD,
  );
  scorchMesh.frustumCulled = emberMesh.frustumCulled = false;
  const dState = Array.from({ length: MAXD }, () => ({ life: 0, max: 1, ember: 0, c: new Color(), m: new Object3D() }));
  let dNext = 0;
  const zAxis = new Vector3(0, 0, 1);
  const nV = new Vector3();
  const spin = new Quaternion();
  function decal(p, n, size, life, emberColor) {
    if (fxLow) return;
    const d = dState[dNext];
    dNext = (dNext + 1) % MAXD;
    nV.set(n.x, n.y, n.z).normalize();
    d.m.position.set(p.x + nV.x * 0.012, p.y + nV.y * 0.012, p.z + nV.z * 0.012);
    d.m.quaternion.setFromUnitVectors(zAxis, nV).multiply(spin.setFromAxisAngle(zAxis, Math.random() * 6.28));
    d.m.scale.set(size, size, 1);
    d.m.updateMatrix();
    d.life = d.max = life;
    d.ember = emberColor ? 0.7 : 0;
    if (emberColor) d.c.set(emberColor);
  }

  // ---------------- explosions: soft glowing fireball + shockwave ring ----------------
  // each explosion = 3 camera-facing glow cards (hot core, fire, smoke-glow) + a flat ring
  const MAXE = 8;
  const LAYERS = 6;
  const fireTex = fireTexture();
  const exMesh = new InstancedMesh(
    new PlaneGeometry(2, 2),
    new MeshBasicMaterial({ map: fireTex, blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false, toneMapped: false }),
    MAXE * LAYERS,
  );
  exMesh.frustumCulled = false;
  const ringMesh = new InstancedMesh(
    new RingGeometry(0.85, 1, 40),
    new MeshBasicMaterial({ blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false, side: DoubleSide }),
    MAXE,
  );
  ringMesh.frustumCulled = false;
  const exState = Array.from({ length: MAXE }, () => ({ life: 0, p: new Vector3(), r: 1, kind: 'rocket', dirs: Array.from({ length: LAYERS }, () => new Vector3()) }));
  const o = new Object3D();
  const zero = new Object3D();
  zero.scale.setScalar(0);
  zero.updateMatrix();
  for (let i = 0; i < MAXE * LAYERS; i++) {
    exMesh.setMatrixAt(i, zero.matrix);
    exMesh.setColorAt(i, new Color(0, 0, 0));
  }
  for (let i = 0; i < MAXE; i++) {
    ringMesh.setMatrixAt(i, zero.matrix);
    ringMesh.setColorAt(i, new Color(0, 0, 0));
  }
  scene.add(exMesh, ringMesh);
  let eNext = 0;
  const EX_LIFE = 0.95;
  function explosion(p, radius, kind) {
    const e = exState[eNext];
    eNext = (eNext + 1) % MAXE;
    e.life = EX_LIFE;
    e.p.copy(p);
    e.r = radius;
    e.kind = kind;
    for (const d of e.dirs) d.set(Math.random() - 0.5, Math.random() * 0.6 + 0.1, Math.random() - 0.5).normalize();
    e.dirs[0].set(0, 0, 0);
    const rocket = kind === 'rocket';
    // smoke lit by the fire, rising
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      puff(
        { x: p.x + Math.cos(a) * radius * 0.25, y: p.y + 0.4 + Math.random() * 0.6, z: p.z + Math.sin(a) * radius * 0.25 },
        { x: Math.cos(a) * 0.9, y: 0.9 + Math.random() * 0.7, z: Math.sin(a) * 0.9 },
        rocket ? '#4d3d4f' : '#2f5a5a', radius * 0.45, radius * 1.1, 1.9,
      );
    }
    // scorch mark on the ground
    const gy = map.heightAt(p.x, p.z);
    if (p.y - gy < radius * 0.6) decal({ x: p.x, y: gy, z: p.z }, { x: 0, y: 1, z: 0 }, radius * 1.3, 14, rocket ? '#ff8a2b' : '#3dff9a');
    spark(p, { x: 0, y: 0.6, z: 0 }, rocket ? '#ffb15a' : '#9dffcf', 40, 10, 0.7);
    flash({ x: p.x, y: p.y + 1, z: p.z }, kind === 'rocket' ? '#ff9a4a' : '#5dffb0', 90, 0.45, 16);
    spark(p, { x: 0, y: 0.3, z: 0 }, '#ffffff', 14, 6, 0.3);
  }

  for (let i = 0; i < MAXF; i++) {
    puffMesh.setMatrixAt(i, zero.matrix);
    puffMesh.setColorAt(i, cTmp.setRGB(0, 0, 0));
  }
  for (let i = 0; i < MAXM; i++) {
    muzMesh.setMatrixAt(i, zero.matrix);
    muzMesh.setColorAt(i, cTmp.setRGB(0, 0, 0));
  }
  for (let i = 0; i < MAXD; i++) {
    scorchMesh.setMatrixAt(i, zero.matrix);
    scorchMesh.setColorAt(i, cTmp.setRGB(0, 0, 0));
    emberMesh.setMatrixAt(i, zero.matrix);
    emberMesh.setColorAt(i, cTmp.setRGB(0, 0, 0));
  }
  scene.add(puffMesh, muzMesh, scorchMesh, emberMesh);

  // ---------------- weapon hits ----------------
  // bullet hits a wall/floor: sparks in the gun's colour, a hot ember and a mark
  function impact(p, n, color, big = false) {
    spark(p, n, color, big ? 8 : 5, 4, 0.3);
    spark(p, n, '#ffffff', 2, 5, 0.15);
    decal(p, n, big ? 0.32 : 0.16, 9, color);
    if (big) puff(p, { x: n.x * 0.6, y: n.y * 0.6 + 0.3, z: n.z * 0.6 }, '#3a3550', 0.15, 0.6, 0.7);
  }
  // bullet hits a robot: electric sparks
  function bodyHit(p, color) {
    spark(p, { x: 0, y: 0.6, z: 0 }, '#bff8ff', 6, 5, 0.22);
    spark(p, { x: 0, y: 0.3, z: 0 }, color, 4, 3, 0.3);
  }
  // Rail Lance: a straight beam, a glow that lingers, and a spiral of light
  const rA = new Vector3();
  const rB = new Vector3();
  const rD = new Vector3();
  const rU = new Vector3();
  const rV = new Vector3();
  function rail(from, to) {
    tracer(from, to, '#7ff3ff', 0.07, 0.4);
    tracer(from, to, '#1e6f8a', 0.2, 0.9);
    rA.copy(from);
    rB.set(to.x, to.y, to.z);
    rD.subVectors(rB, rA);
    const len = rD.length();
    if (len < 0.5) return;
    rD.divideScalar(len);
    rU.set(0, 1, 0).cross(rD);
    if (rU.lengthSq() < 1e-4) rU.set(1, 0, 0);
    rU.normalize();
    rV.crossVectors(rD, rU);
    const n = Math.min(220, Math.round(len * 7));
    const save = sparkMul;
    sparkMul = 1;
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const a = t * len * 4.5;
      const r = 0.13;
      const px = rA.x + rD.x * t * len + (rU.x * Math.cos(a) + rV.x * Math.sin(a)) * r;
      const py = rA.y + rD.y * t * len + (rU.y * Math.cos(a) + rV.y * Math.sin(a)) * r;
      const pz = rA.z + rD.z * t * len + (rU.z * Math.cos(a) + rV.z * Math.sin(a)) * r;
      spark({ x: px, y: py, z: pz }, { x: 0, y: 0, z: 0 }, k % 3 ? '#7ff3ff' : '#ffffff', 1, 0.25, 0.6 + t * 0.2, 0);
    }
    sparkMul = save;
  }
  function setQuality(q) {
    fxLow = q === 'low';
    sparkMul = q === 'low' ? 0.5 : q === 'high' ? 1.3 : 1;
  }

  // ---------------- rockets + grenades in flight ----------------
  const MAXP = 24;
  const projMesh = new InstancedMesh(new SphereGeometry(1, 8, 6), new MeshBasicMaterial({ fog: false }), MAXP);
  projMesh.frustumCulled = false;
  for (let i = 0; i < MAXP; i++) projMesh.setColorAt(i, new Color('#ffffff'));
  scene.add(projMesh);

  // ---------------- pickups (instanced: a few draw calls for all 15) ----------------
  const pMat = neonMaterial({ rim: 0.5, glow: 0.8 });
  const PCOL = { health: '#3dff9a', armor: '#4f8dff', ammo: '#ffd23f', rail: NEON.cyan, nova: NEON.orange };
  const pickupGeo = {
    health: mergeGeometries([
      part(rbox(0.46, 0.15, 0.15, 0.05), fin('#3dff9a', [0.2, 0.3]), 0.85),
      part(rbox(0.15, 0.46, 0.15, 0.05), fin('#3dff9a', [0.2, 0.3]), 0.85),
      part(rbox(0.3, 0.08, 0.17, 0.03), '#e8fff2', 1),
      part(rbox(0.08, 0.3, 0.17, 0.03), '#e8fff2', 1),
    ]),
    armor: mergeGeometries([
      part(rbox(0.42, 0.46, 0.14, 0.07, 2), fin('#3a5fc8', [0.7, 0.25]), 0),
      part(rbox(0.3, 0.2, 0.06, 0.03), fin('#6f9bff', [0.6, 0.25]), 0, 0, 0.06, 0.06),
      part(new BoxGeometry(0.44, 0.03, 0.15), '#9fd0ff', 1, 0, -0.08, 0),
      part(new BoxGeometry(0.03, 0.3, 0.15), '#9fd0ff', 1, 0, 0.02, 0),
    ]),
    ammo: mergeGeometries([
      part(rbox(0.42, 0.26, 0.28, 0.04), fin('#3d3a20', [0.6, 0.35]), 0),
      part(new BoxGeometry(0.43, 0.05, 0.29), '#ffd23f', 1, 0, 0.04),
      part(rbox(0.12, 0.04, 0.2, 0.01), fin('#7a7340', 'metal'), 0, 0, 0.14),
      ...[-0.12, 0, 0.12].map((x) => part(new CylinderGeometry(0.025, 0.025, 0.12, 8), '#ffe08a', 1, x, 0.2, 0)),
    ]),
  };
  // the pedestal: dark disc + glowing ring (tinted per pickup by instance colour)
  const baseGeo = mergeGeometries([
    part(new CylinderGeometry(0.62, 0.68, 0.05, 16, 1, true), fin('#262a40', [0.7, 0.35]), 0, 0, 0.025, 0),
    part(new CircleGeometry(0.62, 16).rotateX(-Math.PI / 2), fin('#262a40', [0.7, 0.35]), 0, 0, 0.05, 0),
    part(new TorusGeometry(0.6, 0.025, 3, 24), '#ffffff', 1, 0, 0.055, 0, Math.PI / 2),
    part(new TorusGeometry(0.32, 0.012, 3, 16), '#ffffff', 1, 0, 0.055, 0, Math.PI / 2),
  ]);
  const NP = map.pickups.length;
  const pBases = new InstancedMesh(baseGeo, pMat, NP);
  const pBeams = new InstancedMesh(
    new CylinderGeometry(0.36, 0.48, 1.8, 16, 1, true).translate(0, 0.9, 0),
    new MeshBasicMaterial({ map: beamTexture(), transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, toneMapped: false }),
    NP,
  );
  const byType = {};
  for (const p of map.pickups) (byType[p.type] ??= []).push(p);
  const pItems = {};
  for (const [type, list] of Object.entries(byType)) {
    pItems[type] = new InstancedMesh(type === 'rail' || type === 'nova' ? gunGeoFor(type) : pickupGeo[type], pMat, list.length);
  }
  const pickups = map.pickups.map((p, n) => {
    const y = map.heightAt(p.x, p.z);
    const color = new Color(PCOL[p.type]);
    o.position.set(p.x, y, p.z);
    o.rotation.set(0, 0, 0);
    o.scale.setScalar(1);
    o.updateMatrix();
    pBases.setMatrixAt(n, o.matrix);
    pBases.setColorAt(n, color);
    pBeams.setMatrixAt(n, o.matrix);
    pBeams.setColorAt(n, cTmp.copy(color).multiplyScalar(0.13));
    return { x: p.x, y, z: p.z, type: p.type, id: p.id, n, slot: byType[p.type].indexOf(p), color, seen: true };
  });
  for (const m of [pBases, pBeams, ...Object.values(pItems)]) {
    m.frustumCulled = false;
    scene.add(m);
  }

  // ---------------- update every frame ----------------
  const cam = new Vector3();
  const dir = new Vector3();
  const side = new Vector3();
  let time = 0;
  function update(dt, camera, sim) {
    time += dt;
    for (const L of lights) {
      if (L.life <= 0) continue;
      L.life -= dt;
      L.l.intensity = L.life > 0 ? L.peak * (L.life / L.max) ** 2 : 0;
    }
    camera.getWorldPosition(cam);
    // tracers -> ribbons facing the camera
    for (let k = 0; k < MAXT; k++) {
      const t = tracers[k];
      const base = k * 18;
      if (t.life <= 0) {
        tPos.fill(0, base, base + 18);
        tCol.fill(0, base, base + 18);
        continue;
      }
      t.life -= dt;
      const f = Math.max(0, t.life / t.max);
      dir.subVectors(t.b, t.a);
      side.subVectors(t.a, cam).cross(dir).normalize().multiplyScalar(t.w);
      const quad = [
        [t.a, -1], [t.b, -1], [t.b, 1],
        [t.a, -1], [t.b, 1], [t.a, 1],
      ];
      quad.forEach(([p, sgn], v) => {
        tPos[base + v * 3] = p.x + side.x * sgn;
        tPos[base + v * 3 + 1] = p.y + side.y * sgn;
        tPos[base + v * 3 + 2] = p.z + side.z * sgn;
        // the tail end is dimmer
        const k2 = p === t.a ? 0.25 : 1;
        tCol[base + v * 3] = t.c.r * f * k2;
        tCol[base + v * 3 + 1] = t.c.g * f * k2;
        tCol[base + v * 3 + 2] = t.c.b * f * k2;
      });
    }
    tGeo.attributes.position.needsUpdate = true;
    tGeo.attributes.color.needsUpdate = true;

    // sparks
    for (let i = 0; i < MAXS; i++) {
      if (sLife[i] <= 0) continue;
      sLife[i] -= dt;
      const f = Math.max(0, sLife[i] / sMax[i]);
      sVel[i * 3 + 1] -= 12 * dt * sGrav[i];
      if (!sGrav[i]) {
        sVel[i * 3] *= 1 - dt * 2;
        sVel[i * 3 + 1] *= 1 - dt * 2;
        sVel[i * 3 + 2] *= 1 - dt * 2;
      }
      sPos[i * 3] += sVel[i * 3] * dt;
      sPos[i * 3 + 1] += sVel[i * 3 + 1] * dt;
      sPos[i * 3 + 2] += sVel[i * 3 + 2] * dt;
      if (sLife[i] <= 0) sPos[i * 3 + 1] = -999;
      sCol[i * 3] = sBase[i * 3] * f;
      sCol[i * 3 + 1] = sBase[i * 3 + 1] * f;
      sCol[i * 3 + 2] = sBase[i * 3 + 2] * f;
    }
    sGeo.attributes.position.needsUpdate = true;
    sGeo.attributes.color.needsUpdate = true;

    // explosions
    for (let i = 0; i < MAXE; i++) {
      const e = exState[i];
      if (e.life > 0) e.life -= dt;
      const alive = e.life > 0;
      const t = 1 - Math.max(0, e.life) / EX_LIFE; // 0 -> 1
      const rocket = e.kind === 'rocket';
      // a hot white core + 5 fire balls bursting outward, pulled toward the
      // camera a little so they don't get cut off by the floor
      for (let k = 0; k < LAYERS; k++) {
        const idx = i * LAYERS + k;
        if (!alive) {
          exMesh.setMatrixAt(idx, zero.matrix);
          continue;
        }
        let size;
        let fade;
        let c;
        if (k === 0) {
          size = 0.4 + 0.4 * t;
          fade = Math.max(0, 1 - t * 4) * 0.45;
          c = [1, 0.9, 0.7];
        } else {
          const tk = Math.min(1, t * (0.85 + k * 0.07));
          size = (0.32 + 0.6 * Math.sqrt(tk)) * (1 - tk * 0.3);
          fade = (1 - tk) ** 1.3 * 0.42;
          c = rocket ? [1, 0.42 - tk * 0.25, 0.1 - tk * 0.07] : [0.25, 1 - tk * 0.3, 0.55];
        }
        const d = e.dirs[k];
        o.position.copy(e.p).addScaledVector(d, e.r * 0.42 * Math.sqrt(t));
        o.position.y += t * 0.5 + e.r * 0.15;
        dir.subVectors(cam, o.position).normalize();
        o.position.addScaledVector(dir, e.r * size * 0.6);
        o.quaternion.copy(camera.quaternion);
        o.rotateZ(k * 1.3 + t * (k % 2 ? 1 : -1));
        o.scale.setScalar(e.r * size);
        o.updateMatrix();
        exMesh.setMatrixAt(idx, o.matrix);
        exMesh.setColorAt(idx, cTmp.setRGB(c[0] * fade, c[1] * fade, c[2] * fade));
      }
      // shockwave ring on the ground
      if (alive) {
        o.position.set(e.p.x, e.p.y + 0.1, e.p.z);
        o.quaternion.identity();
        o.rotation.set(-Math.PI / 2, 0, 0);
        o.scale.setScalar(e.r * (0.3 + 1.1 * Math.sqrt(t)));
        o.updateMatrix();
        ringMesh.setMatrixAt(i, o.matrix);
        const f = (1 - t) ** 2;
        ringMesh.setColorAt(i, cTmp.setRGB((rocket ? 1 : 0.4) * f, (rocket ? 0.7 : 1) * f, (rocket ? 0.4 : 0.8) * f));
      } else ringMesh.setMatrixAt(i, zero.matrix);
    }
    exMesh.instanceMatrix.needsUpdate = true;
    exMesh.instanceColor.needsUpdate = true;
    ringMesh.instanceMatrix.needsUpdate = true;
    ringMesh.instanceColor.needsUpdate = true;

    // puffs (smoke / glow)
    for (let i = 0; i < MAXF; i++) {
      const f = fState[i];
      if (f.life <= 0) {
        puffMesh.setMatrixAt(i, zero.matrix);
        continue;
      }
      f.life -= dt;
      const t = 1 - Math.max(0, f.life) / f.max;
      f.p.addScaledVector(f.v, dt);
      f.v.multiplyScalar(1 - dt * 1.2);
      o.position.copy(f.p);
      o.quaternion.copy(camera.quaternion);
      o.rotateZ(f.rot + t * 0.8);
      o.scale.setScalar(f.s0 + (f.s1 - f.s0) * Math.sqrt(t));
      o.updateMatrix();
      puffMesh.setMatrixAt(i, f.life > 0 ? o.matrix : zero.matrix);
      const k = Math.min(1, t * 6) * (1 - t) ** 1.5;
      puffMesh.setColorAt(i, cTmp.copy(f.c).multiplyScalar(k));
    }
    puffMesh.instanceMatrix.needsUpdate = true;
    if (puffMesh.instanceColor) puffMesh.instanceColor.needsUpdate = true;

    // muzzle flashes
    for (let i = 0; i < MAXM; i++) {
      const m = mState[i];
      if (m.life <= 0) {
        muzMesh.setMatrixAt(i, zero.matrix);
        continue;
      }
      m.life -= Math.max(dt, 0.016);
      o.position.copy(m.p);
      o.quaternion.copy(camera.quaternion);
      o.rotateZ(m.rot);
      o.scale.setScalar(m.s * (0.8 + Math.random() * 0.4));
      o.updateMatrix();
      muzMesh.setMatrixAt(i, o.matrix);
      muzMesh.setColorAt(i, m.c);
    }
    muzMesh.instanceMatrix.needsUpdate = true;
    if (muzMesh.instanceColor) muzMesh.instanceColor.needsUpdate = true;

    // impact marks fade out; embers cool down fast
    for (let i = 0; i < MAXD; i++) {
      const d = dState[i];
      if (d.life <= 0) {
        scorchMesh.setMatrixAt(i, zero.matrix);
        emberMesh.setMatrixAt(i, zero.matrix);
        continue;
      }
      d.life -= dt;
      const f = Math.min(1, d.life / 2); // fade over the last 2 seconds
      scorchMesh.setMatrixAt(i, d.m.matrix);
      scorchMesh.setColorAt(i, cTmp.setScalar(f * 0.85));
      d.ember = Math.max(0, d.ember - dt);
      if (d.ember > 0) {
        emberMesh.setMatrixAt(i, d.m.matrix);
        emberMesh.setColorAt(i, cTmp.copy(d.c).multiplyScalar(d.ember * 1.2));
      } else emberMesh.setMatrixAt(i, zero.matrix);
    }
    scorchMesh.instanceMatrix.needsUpdate = emberMesh.instanceMatrix.needsUpdate = true;
    if (scorchMesh.instanceColor) scorchMesh.instanceColor.needsUpdate = true;
    if (emberMesh.instanceColor) emberMesh.instanceColor.needsUpdate = true;

    // projectiles (+ smoke/sparkle trails)
    let n = 0;
    for (const p of sim.projectiles) {
      if (n >= MAXP) break;
      o.position.set(p.x, p.y, p.z);
      o.scale.setScalar(p.kind === 'rocket' ? 0.14 : 0.11);
      o.updateMatrix();
      projMesh.setMatrixAt(n, o.matrix);
      const blink = p.kind === 'grenade' && Math.sin(time * (p.life < 0.8 ? 40 : 14)) > 0;
      projMesh.setColorAt(n, cTmp.set(p.kind === 'rocket' ? '#ffcf8a' : blink ? '#ffffff' : '#3dff9a'));
      if (p.kind === 'rocket') {
        if (Math.random() < 0.8) spark(p, { x: -p.vx * 0.02, y: 0, z: -p.vz * 0.02 }, '#ff8a2b', 1, 1, 0.35);
        if (dt > 0 && Math.random() < 0.6) puff(p, { x: 0, y: 0.3, z: 0 }, '#5a3a4a', 0.25, 0.9, 0.8);
      } else if (dt > 0 && Math.random() < 0.35) spark(p, { x: 0, y: 0.2, z: 0 }, blink ? '#ffffff' : '#3dff9a', 1, 0.6, 0.3);
      n++;
    }
    for (let i = n; i < MAXP; i++) projMesh.setMatrixAt(i, zero.matrix);
    projMesh.count = MAXP;
    projMesh.instanceMatrix.needsUpdate = true;
    projMesh.instanceColor.needsUpdate = true;

    // pickups bob + spin; hidden (and the beam fades) while respawning
    for (const pk of pickups) {
      const st = sim.pickups[pk.id];
      const items = pItems[pk.type];
      o.position.set(pk.x, pk.y + 0.85 + Math.sin(time * 2 + pk.id) * 0.1, pk.z);
      o.rotation.set(0, time * 1.6 + pk.id, 0);
      o.scale.setScalar(st.active ? 1 : 0);
      o.updateMatrix();
      items.setMatrixAt(pk.slot, o.matrix);
      const k = st.active ? 0.13 + 0.04 * Math.sin(time * 3 + pk.id) : 0.03;
      pBeams.setColorAt(pk.n, cTmp.copy(pk.color).multiplyScalar(k));
      pBases.setColorAt(pk.n, cTmp.copy(pk.color).multiplyScalar(st.active ? 1 : 0.35));
      if (pk.seen !== st.active && !st.active) spark({ x: pk.x, y: pk.y + 0.9, z: pk.z }, { x: 0, y: 1, z: 0 }, pk.color, 18, 3.5, 0.5);
      pk.seen = st.active;
    }
    for (const m of Object.values(pItems)) m.instanceMatrix.needsUpdate = true;
    pBeams.instanceColor.needsUpdate = true;
    pBases.instanceColor.needsUpdate = true;
  }

  return { tracer, spark, explosion, flash, muzzle, impact, bodyHit, rail, puff, setQuality, update };
}

// gun models for the power-weapon pickups (scaled up so you can see them)
const gunPickupCache = {};
function gunGeoFor(type) {
  if (!gunPickupCache[type]) {
    const g = buildGun(type).clone();
    g.scale(1.6, 1.6, 1.6);
    g.rotateY(Math.PI / 2);
    gunPickupCache[type] = g;
  }
  return gunPickupCache[type];
}
