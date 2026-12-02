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
  PlaneGeometry, RingGeometry, PointLight, CircleGeometry,
} from 'three';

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

export function createEffects(scene, map) {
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
  const sGeo = new BufferGeometry();
  sGeo.setAttribute('position', new BufferAttribute(sPos, 3).setUsage(DynamicDrawUsage));
  sGeo.setAttribute('color', new BufferAttribute(sCol, 3).setUsage(DynamicDrawUsage));
  const sparks = new Points(sGeo, new PointsMaterial({ size: 0.18, map: dot, vertexColors: true, blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  sparks.frustumCulled = false;
  scene.add(sparks);
  let sNext = 0;
  const cTmp = new Color();
  function spark(p, n, color, count = 6, speed = 4, life = 0.4) {
    cTmp.set(color);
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
    }
  }

  // ---------------- explosions: soft glowing fireball + shockwave ring ----------------
  // each explosion = 3 camera-facing glow cards (hot core, fire, smoke-glow) + a flat ring
  const MAXE = 8;
  const LAYERS = 3;
  const fireTex = fireTexture();
  const exMesh = new InstancedMesh(
    new PlaneGeometry(2, 2),
    new MeshBasicMaterial({ map: fireTex, blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false }),
    MAXE * LAYERS,
  );
  exMesh.frustumCulled = false;
  const ringMesh = new InstancedMesh(
    new RingGeometry(0.85, 1, 40),
    new MeshBasicMaterial({ blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false, side: DoubleSide }),
    MAXE,
  );
  ringMesh.frustumCulled = false;
  const exState = Array.from({ length: MAXE }, () => ({ life: 0, p: new Vector3(), r: 1, kind: 'rocket' }));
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
  const EX_LIFE = 0.7;
  function explosion(p, radius, kind) {
    const e = exState[eNext];
    eNext = (eNext + 1) % MAXE;
    e.life = EX_LIFE;
    e.p.copy(p);
    e.r = radius;
    e.kind = kind;
    spark(p, { x: 0, y: 0.6, z: 0 }, kind === 'rocket' ? '#ffb15a' : '#9dffcf', 40, 10, 0.7);
    flash({ x: p.x, y: p.y + 1, z: p.z }, kind === 'rocket' ? '#ff9a4a' : '#5dffb0', 90, 0.45, 16);
    spark(p, { x: 0, y: 0.3, z: 0 }, '#ffffff', 14, 6, 0.3);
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
      sVel[i * 3 + 1] -= 12 * dt;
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
      // three glow cards facing the camera
      const layers = [
        { size: 0.45 + 0.45 * t, fade: Math.max(0, 1 - t * 2.4) * 0.7, c: [1, 0.9, 0.75] }, // hot core
        { size: 0.7 + 0.6 * Math.sqrt(t), fade: (1 - t) ** 1.3 * 0.85, c: rocket ? [1, 0.42, 0.08] : [0.25, 1, 0.55] }, // fire
        { size: 0.9 + 0.5 * t, fade: (1 - t) ** 2 * 0.6, c: rocket ? [0.6, 0.15, 0.4] : [0.15, 0.5, 0.5] }, // outer glow
      ];
      layers.forEach((L, k) => {
        const idx = i * LAYERS + k;
        if (!alive) {
          exMesh.setMatrixAt(idx, zero.matrix);
          return;
        }
        o.position.copy(e.p);
        o.position.y += t * 0.6 * k;
        o.quaternion.copy(camera.quaternion);
        o.scale.setScalar(e.r * L.size);
        o.updateMatrix();
        exMesh.setMatrixAt(idx, o.matrix);
        exMesh.setColorAt(idx, cTmp.setRGB(L.c[0] * L.fade, L.c[1] * L.fade, L.c[2] * L.fade));
      });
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
      if (p.kind === 'rocket' && Math.random() < 0.8) spark(p, { x: -p.vx * 0.02, y: 0, z: -p.vz * 0.02 }, '#ff8a2b', 1, 1, 0.35);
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

  return { tracer, spark, explosion, flash, update };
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
