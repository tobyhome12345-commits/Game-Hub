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
  BufferGeometry, Float32BufferAttribute, Mesh, Points, PointsMaterial, MeshBasicMaterial,
  InstancedMesh, IcosahedronGeometry, SphereGeometry, Object3D, Color, Vector3, CanvasTexture,
  AdditiveBlending, DynamicDrawUsage, CylinderGeometry, BoxGeometry, TorusGeometry, Group,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, buildGun } from './gunmodels.js';
import { glowMaterial } from './characters.js';
import { NEON } from './world.js';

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

  // ---------------- tracers (camera-facing ribbons) ----------------
  const MAXT = 96;
  const tPos = new Float32Array(MAXT * 6 * 3);
  const tCol = new Float32Array(MAXT * 6 * 3);
  const tGeo = new BufferGeometry();
  tGeo.setAttribute('position', new Float32BufferAttribute(tPos, 3).setUsage(DynamicDrawUsage));
  tGeo.setAttribute('color', new Float32BufferAttribute(tCol, 3).setUsage(DynamicDrawUsage));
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
  sGeo.setAttribute('position', new Float32BufferAttribute(sPos, 3).setUsage(DynamicDrawUsage));
  sGeo.setAttribute('color', new Float32BufferAttribute(sCol, 3).setUsage(DynamicDrawUsage));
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

  // ---------------- explosions (expanding glowing balls) ----------------
  const MAXE = 8;
  const exMesh = new InstancedMesh(new IcosahedronGeometry(1, 2), new MeshBasicMaterial({ blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false }), MAXE);
  exMesh.frustumCulled = false;
  const exState = Array.from({ length: MAXE }, () => ({ life: 0, p: new Vector3(), r: 1 }));
  const o = new Object3D();
  const zero = new Object3D();
  zero.scale.setScalar(0);
  zero.updateMatrix();
  for (let i = 0; i < MAXE; i++) {
    exMesh.setMatrixAt(i, zero.matrix);
    exMesh.setColorAt(i, new Color(0, 0, 0));
  }
  scene.add(exMesh);
  let eNext = 0;
  function explosion(p, radius, kind) {
    const e = exState[eNext];
    eNext = (eNext + 1) % MAXE;
    e.life = 0.5;
    e.p.copy(p);
    e.r = radius;
    e.kind = kind;
    spark(p, { x: 0, y: 0.6, z: 0 }, kind === 'rocket' ? '#ffb15a' : '#9dffcf', 40, 10, 0.7);
    spark(p, { x: 0, y: 0.3, z: 0 }, '#ffffff', 14, 6, 0.3);
  }

  // ---------------- rockets + grenades in flight ----------------
  const MAXP = 24;
  const projMesh = new InstancedMesh(new SphereGeometry(1, 8, 6), new MeshBasicMaterial({ fog: false }), MAXP);
  projMesh.frustumCulled = false;
  for (let i = 0; i < MAXP; i++) projMesh.setColorAt(i, new Color('#ffffff'));
  scene.add(projMesh);

  // ---------------- pickups ----------------
  const pickupGroup = new Group();
  scene.add(pickupGroup);
  const pMat = glowMaterial();
  const pickupGeo = {
    health: mergeGeometries([
      part(new BoxGeometry(0.5, 0.16, 0.16), '#3dff9a', 1),
      part(new BoxGeometry(0.16, 0.5, 0.16), '#3dff9a', 1),
    ]),
    armor: mergeGeometries([
      part(new CylinderGeometry(0.28, 0.2, 0.42, 6), '#3b82ff', 0.6),
      part(new BoxGeometry(0.4, 0.06, 0.08), '#9fd0ff', 1, 0, 0.08, -0.2),
    ]),
    ammo: mergeGeometries([
      part(new BoxGeometry(0.4, 0.26, 0.28), '#3d3a20', 0),
      part(new BoxGeometry(0.42, 0.05, 0.3), '#ffd23f', 1, 0, 0.05),
    ]),
  };
  const ringGeo = new TorusGeometry(0.62, 0.03, 6, 28);
  const pickups = map.pickups.map((p) => {
    const g = new Group();
    const y = map.heightAt(p.x, p.z);
    g.position.set(p.x, y, p.z);
    const color = { health: '#3dff9a', armor: '#3b82ff', ammo: '#ffd23f', rail: NEON.cyan, nova: NEON.orange }[p.type];
    const ring = new Mesh(ringGeo, new MeshBasicMaterial({ color, fog: false }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.04;
    g.add(ring);
    const item = new Mesh(p.type === 'rail' || p.type === 'nova' ? gunGeoFor(p.type) : pickupGeo[p.type], pMat);
    item.position.y = 0.9;
    g.add(item);
    pickupGroup.add(g);
    return { g, item, ring, type: p.type, id: p.id };
  });

  // ---------------- update every frame ----------------
  const cam = new Vector3();
  const dir = new Vector3();
  const side = new Vector3();
  let time = 0;
  function update(dt, camera, sim) {
    time += dt;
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
      if (e.life <= 0) continue;
      e.life -= dt;
      const t = 1 - Math.max(0, e.life) / 0.5;
      o.position.copy(e.p);
      o.scale.setScalar(e.r * (0.25 + 0.85 * Math.sqrt(t)));
      o.updateMatrix();
      exMesh.setMatrixAt(i, e.life > 0 ? o.matrix : zero.matrix);
      const f = Math.max(0, 1 - t) ** 1.5;
      if (e.kind === 'rocket') cTmp.setRGB(1.0 * f, 0.55 * f, 0.2 * f);
      else cTmp.setRGB(0.35 * f, 1.0 * f, 0.65 * f);
      exMesh.setColorAt(i, cTmp);
    }
    exMesh.instanceMatrix.needsUpdate = true;
    exMesh.instanceColor.needsUpdate = true;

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

    // pickups bob + spin; hidden while respawning
    for (const pk of pickups) {
      const st = sim.pickups[pk.id];
      pk.item.visible = st.active;
      pk.item.rotation.y = time * 1.6;
      pk.item.position.y = 0.85 + Math.sin(time * 2 + pk.id) * 0.1;
      pk.ring.scale.setScalar(st.active ? 1 : 0.6 + 0.4 * (1 - Math.min(1, st.respawnIn / 10)));
    }
  }

  return { tracer, spark, explosion, update };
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
