// =============================================================
//  FX — the staff's swing trail, the light burst, thrown stones,
//  the aiming arc, and the Dawnstaff waiting at the camp
// =============================================================
//  Everything is a handful of small meshes (one draw call each) whose
//  buffers are rewritten in place every frame (BufferAttribute, not
//  Float32BufferAttribute: that one COPIES its array).
// =============================================================

import {
  BufferGeometry, BufferAttribute, Mesh, MeshBasicMaterial, MeshStandardMaterial, AdditiveBlending, Color, Group,
  InstancedMesh, IcosahedronGeometry, RingGeometry, Object3D, Vector3, DoubleSide, Points, PointsMaterial, DataTexture,
} from 'three';
import { buildStaff, buildBurstRing, STAFF } from './staff.js';
import { predictStone } from '../core/combat.js';
import { throwStart } from '../core/actions.js';
import { TUNING } from '../core/player.js';
import { groundHeight } from '../core/terrain.js';

const N = 18; // trail samples

export function createFx(world) {
  const group = new Group();
  group.name = 'fx';

  // ---------- swing trail: a ribbon between the crystal and a point lower down the staff ----------
  const tPos = new Float32Array(N * 2 * 3);
  const tCol = new Float32Array(N * 2 * 3);
  const tStr = new Float32Array(N); // how bright each sample is (0 = not swinging then)
  const tGeo = new BufferGeometry();
  tGeo.setAttribute('position', new BufferAttribute(tPos, 3));
  tGeo.setAttribute('color', new BufferAttribute(tCol, 3));
  const idx = [];
  for (let i = 0; i < N - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  tGeo.setIndex(idx);
  const trail = new Mesh(tGeo, new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }));
  trail.frustumCulled = false;
  trail.visible = false;
  group.add(trail);
  const TRAIL = new Color('#ffc277');
  let filled = 0;

  // ---------- the light burst: a ring sweeping out over the ground ----------
  const ring = buildBurstRing();
  group.add(ring);
  const ring2 = buildBurstRing(); // a softer, slower second wave
  group.add(ring2);
  let ringT = -1;
  let ringR = 4;
  let ringLevel = 0;

  // ---------- stones ----------
  const MAXS = 24;
  const stones = new InstancedMesh(new IcosahedronGeometry(0.055, 0), new MeshStandardMaterial({ color: new Color('#8d8a82'), roughness: 0.9, flatShading: true }), MAXS);
  stones.count = 0;
  stones.castShadow = true;
  stones.frustumCulled = false;
  group.add(stones);
  const dummy = new Object3D();

  // ---------- the aiming arc: round dots (the same size on screen near or far) + a ring where it lands ----------
  const MAXD = 48;
  const dPos = new Float32Array(MAXD * 3);
  const dGeo = new BufferGeometry();
  dGeo.setAttribute('position', new BufferAttribute(dPos, 3));
  dGeo.setDrawRange(0, 0);
  const R = 32;
  const disc = new Uint8Array(R * R * 4);
  for (let y = 0; y < R; y++) {
    for (let x = 0; x < R; x++) {
      const d = Math.hypot(x + 0.5 - R / 2, y + 0.5 - R / 2) / (R / 2);
      const o = (y * R + x) * 4;
      disc[o] = disc[o + 1] = disc[o + 2] = 255;
      disc[o + 3] = Math.round(255 * Math.max(0, Math.min(1, (1 - d) * 4)));
    }
  }
  const discTex = new DataTexture(disc, R, R);
  discTex.needsUpdate = true;
  const dots = new Points(dGeo, new PointsMaterial({ color: new Color('#fff1cf'), size: 7, sizeAttenuation: false, map: discTex, transparent: true, opacity: 0.9, depthWrite: false, alphaTest: 0.05 }));
  dots.frustumCulled = false;
  group.add(dots);
  const land = new Mesh(new RingGeometry(0.28, 0.38, 28), new MeshBasicMaterial({ color: new Color('#fff1cf'), transparent: true, opacity: 0.8, depthWrite: false, side: DoubleSide }));
  land.rotation.x = -Math.PI / 2;
  land.visible = false;
  group.add(land);
  const arc = [];
  const shot = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  let arcFrame = 0;

  // ---------- the Dawnstaff waiting at the camp ----------
  const waiting = buildStaff();
  const cs = world.camp?.staff;
  // stand it up, then tip it toward the crates (it leans on them); the foot stays put
  if (cs) {
    const tipDir = new Vector3(-Math.sin(cs.yaw), 0, -Math.cos(cs.yaw));
    const axis = new Vector3(0, 1, 0).cross(tipDir).normalize();
    waiting.group.quaternion.setFromAxisAngle(axis, cs.lean);
    const up = new Vector3(0, 1, 0).applyQuaternion(waiting.group.quaternion);
    waiting.group.position.set(cs.x, cs.y - 0.04, cs.z).addScaledVector(up, STAFF.below);
  }
  group.add(waiting.group);

  const _a = new Vector3();
  const _b = new Vector3();

  return {
    group,
    // the light burst went off at (x, y, z)
    burst(x, y, z, r, level) {
      ringT = 0;
      ringR = r;
      ringLevel = level;
      ring.position.set(x, y + 0.06, z);
      ring2.position.set(x, y + 0.04, z);
    },
    // the staff at the camp: shown until it's picked up
    setWaiting(on) {
      waiting.group.visible = on && !!cs;
    },
    waiting,
    update(dt, time, p, hero, cb) {
      // --- swing trail ---
      const a = p.act;
      const sw = a && a.kind === 'swing' ? Math.max(0, 1 - Math.abs(a.t - a.hit) / 0.16) : 0;
      const sg = hero.fight.staff.group;
      if (dt <= 0) {
        // (paused: leave the trail as it is)
      } else if (sg.visible && (sw > 0 || filled > 0)) {
        sg.updateMatrixWorld(true);
        // shift everything back one sample
        tPos.copyWithin(6, 0, (N - 1) * 6);
        tStr.copyWithin(1, 0, N - 1);
        _a.set(0, STAFF.tip + 0.04, 0).applyMatrix4(sg.matrixWorld);
        _b.set(0, STAFF.tip - 0.42, 0).applyMatrix4(sg.matrixWorld);
        tPos[0] = _a.x;
        tPos[1] = _a.y;
        tPos[2] = _a.z;
        tPos[3] = _b.x;
        tPos[4] = _b.y;
        tPos[5] = _b.z;
        tStr[0] = sw * (a && a.n === 2 ? 1.25 : 1);
        if (sw > 0) filled = N;
        else filled--;
        let any = false;
        for (let i = 0; i < N; i++) {
          const k = tStr[i] * (1 - i / N) ** 2 * 0.3;
          if (k > 0.004) any = true;
          for (let j = 0; j < 2; j++) {
            const o = (i * 2 + j) * 3;
            const e = j === 0 ? k : 0; // bright at the crystal, fading out down the staff
            tCol[o] = TRAIL.r * e;
            tCol[o + 1] = TRAIL.g * e;
            tCol[o + 2] = TRAIL.b * e;
          }
        }
        tGeo.attributes.position.needsUpdate = true;
        tGeo.attributes.color.needsUpdate = true;
        trail.visible = any;
      } else trail.visible = false;

      // --- burst ring ---
      if (ringT >= 0) {
        ringT += dt;
        const k = ringT / 0.45;
        const k2 = ringT / 0.8;
        ring.visible = k < 1;
        ring2.visible = k2 < 1;
        const r = 0.4 + (ringR - 0.4) * (1 - (1 - Math.min(1, k)) ** 3);
        ring.scale.set(r, 1, r);
        ring.material.opacity = (1 - k) * (0.7 + 0.3 * ringLevel);
        const r2 = 0.3 + (ringR * 0.75 - 0.3) * (1 - (1 - Math.min(1, k2)) ** 2);
        ring2.scale.set(r2, 1, r2);
        ring2.material.opacity = (1 - k2) * 0.35;
        if (k2 >= 1) ringT = -1;
      }

      // --- stones ---
      let n = 0;
      for (const s of cb.stones) {
        if (n >= MAXS) break;
        const sink = Math.max(0, s.t - 7) * 0.12; // sink away at the end
        dummy.position.set(s.x, s.y - sink, s.z);
        dummy.rotation.set(s.id * 1.7 + (s.rest ? 0 : s.t * 9), s.id * 0.9, s.rest ? 0 : s.t * 6);
        dummy.updateMatrix();
        stones.setMatrixAt(n++, dummy.matrix);
      }
      stones.count = n;
      stones.instanceMatrix.needsUpdate = true;

      // --- aiming arc ---
      const aiming = a && a.kind === 'aim' && p.state === 'ground';
      if (aiming) {
        // (recomputed every other frame: it's a little walk through the world)
        if (arcFrame++ % 2 === 0 || !arc.length) {
          throwStart(p, TUNING, shot);
          const hit = predictStone(world, shot, arc);
          land.visible = !!hit;
          if (hit) {
            land.position.set(hit.x, Math.max(hit.y - 0.02, groundHeight(hit.x, hit.z)) + 0.05, hit.z);
          }
          // a dot about every 0.6 m along the arc
          let d = 0;
          let k = 0;
          for (let i = 3; i < arc.length && k < MAXD; i += 3) {
            d += Math.hypot(arc[i] - arc[i - 3], arc[i + 1] - arc[i - 2], arc[i + 2] - arc[i - 1]);
            if (d < 0.6) continue;
            d = 0;
            dPos[k * 3] = arc[i];
            dPos[k * 3 + 1] = arc[i + 1];
            dPos[k * 3 + 2] = arc[i + 2];
            k++;
          }
          dGeo.setDrawRange(0, k);
          dGeo.attributes.position.needsUpdate = true;
        }
        land.material.opacity = 0.55 + 0.25 * Math.sin(time * 8);
      } else {
        dGeo.setDrawRange(0, 0);
        land.visible = false;
        arc.length = 0;
      }

      // --- the waiting staff glows softly ---
      if (waiting.group.visible) waiting.glow(0.15 + 0.1 * Math.sin(time * 2.2), time, 0);
    },
  };
}
