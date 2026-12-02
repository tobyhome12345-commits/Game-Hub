// =============================================================
//  HERO — the Wayfarer (our explorer) + the Windleaf glider
// =============================================================
//  Built from simple shapes, animated by code (no animation files):
//  every frame we work out a "pose" (how far each joint is bent) for
//  the current state — run, jump, glide, climb, swim — and ease the
//  joints toward it so changes are smooth.
// =============================================================

import {
  Group, Mesh, MeshStandardMaterial, CapsuleGeometry, SphereGeometry, CylinderGeometry, BoxGeometry, TorusGeometry,
  BufferGeometry, Float32BufferAttribute, DoubleSide, Color,
} from 'three';
import { SEA } from '../core/terrain.js';

const mat = (color, rough = 0.78) => new MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
const M = {
  skin: mat('#e9b58c', 0.6),
  tunic: mat('#2f8f83'),
  hood: mat('#2c5e4a'),
  scarf: mat('#ef8a3c', 0.7),
  pants: mat('#3d3c56'),
  leather: mat('#6b4a2e', 0.65),
  pack: mat('#8d6b43'),
  roll: mat('#b9483e'),
  dark: mat('#1d1d24', 0.4),
};

// a limb hanging DOWN from its pivot
function limb(len, r, material) {
  const g = new CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 4, 8);
  g.translate(0, -len / 2, 0);
  const m = new Mesh(g, material);
  m.castShadow = true;
  return m;
}
function part(geo, material, x = 0, y = 0, z = 0) {
  const m = new Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
const pivot = (x = 0, y = 0, z = 0) => {
  const g = new Group();
  g.position.set(x, y, z);
  return g;
};

// the Windleaf: a big curved leaf held overhead
function leafGlider() {
  const g = new Group();
  const NX = 28;
  const NZ = 7;
  const span = 1.45;
  const pos = [];
  const col = [];
  const idx = [];
  const green = new Color('#6fcf6a');
  const edge = new Color('#3f9a55');
  const vein = new Color('#f3d983');
  const c = new Color();
  for (let i = 0; i <= NX; i++) {
    const u = (i / NX) * 2 - 1; // -1..1 across the span
    const x = u * span;
    const half = 0.62 * Math.pow(Math.max(0, 1 - u * u), 0.55); // leaf outline
    for (let j = 0; j <= NZ; j++) {
      const v = (j / NZ) * 2 - 1; // -1 (front) .. 1 (back)
      const z = v * half + 0.12 * u * u; // tips sweep back a little
      const y = 0.32 * (1 - u * u) - 0.06 * v * v; // arched canopy
      pos.push(x, y, z);
      // colour: midrib + angled veins in gold, darker edges
      const rib = Math.abs(v) < 0.09 ? 1 : 0;
      const vv = Math.abs(((Math.abs(u) * 3.2 + Math.abs(v) * 1.6) % 1) - 0.5) < 0.06 && Math.abs(v) < 0.85 ? 0.8 : 0;
      c.copy(green).lerp(edge, Math.pow(Math.abs(v), 3) * 0.9);
      c.lerp(vein, Math.max(rib, vv));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < NX; i++) {
    for (let j = 0; j < NZ; j++) {
      const a = i * (NZ + 1) + j;
      const b = a + NZ + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const leaf = new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.65 }));
  leaf.castShadow = true;
  leaf.position.y = 0.55;
  g.add(leaf);
  // the handle bar + two cords up to the leaf
  const bar = part(new CylinderGeometry(0.02, 0.02, 0.62, 6).rotateZ(Math.PI / 2), M.leather);
  g.add(bar);
  for (const s of [-1, 1]) {
    const cord = part(new CylinderGeometry(0.008, 0.008, 0.72, 4), M.dark, s * 0.31, 0.32, 0);
    cord.rotation.z = s * -0.55;
    g.add(cord);
  }
  return g;
}

export function createHero() {
  const root = new Group();
  root.name = 'hero';
  const hips = pivot(0, 0.93, 0);
  root.add(hips);
  const torso = pivot();
  hips.add(torso);
  // body
  const chest = part(new CylinderGeometry(0.175, 0.15, 0.5, 10), M.tunic, 0, 0.26, 0);
  chest.scale.z = 0.68;
  torso.add(chest);
  const skirt = part(new CylinderGeometry(0.155, 0.19, 0.2, 10), M.tunic, 0, -0.04, 0);
  skirt.scale.z = 0.72;
  torso.add(skirt);
  torso.add(part(new CylinderGeometry(0.158, 0.158, 0.05, 10).scale(1, 1, 0.7), M.leather, 0, 0.04, 0));
  // backpack + bedroll
  torso.add(part(new BoxGeometry(0.27, 0.3, 0.13), M.pack, 0, 0.3, 0.15));
  const roll = part(new CylinderGeometry(0.06, 0.06, 0.34, 8).rotateZ(Math.PI / 2), M.roll, 0, 0.49, 0.15);
  torso.add(roll);
  // head
  const neck = pivot(0, 0.52, 0);
  torso.add(neck);
  const head = pivot(0, 0.02, 0);
  neck.add(head);
  head.add(part(new SphereGeometry(0.125, 16, 12), M.skin, 0, 0.13, 0));
  for (const s of [-1, 1]) head.add(part(new SphereGeometry(0.017, 6, 4), M.dark, s * 0.045, 0.15, -0.115));
  const hood = part(new SphereGeometry(0.148, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), M.hood, 0, 0.14, 0.018);
  hood.rotation.x = 0.55;
  head.add(hood);
  // scarf around the neck, and its tail that flaps in the wind
  neck.add(part(new TorusGeometry(0.1, 0.04, 6, 14).rotateX(Math.PI / 2), M.scarf, 0, 0.0, 0));
  const scarfTail = pivot(0.05, -0.01, 0.1);
  neck.add(scarfTail);
  const tail1 = part(new BoxGeometry(0.08, 0.02, 0.22).translate(0, 0, 0.11), M.scarf);
  scarfTail.add(tail1);
  const scarfTail2 = pivot(0, 0, 0.22);
  scarfTail.add(scarfTail2);
  scarfTail2.add(part(new BoxGeometry(0.07, 0.02, 0.2).translate(0, 0, 0.1), M.scarf));

  // arms
  const arm = (s) => {
    const sh = pivot(s * 0.215, 0.46, 0);
    torso.add(sh);
    sh.add(limb(0.29, 0.05, M.tunic));
    const el = pivot(0, -0.29, 0);
    sh.add(el);
    el.add(limb(0.26, 0.043, M.skin));
    el.add(part(new SphereGeometry(0.052, 8, 6), M.leather, 0, -0.27, 0));
    return { sh, el };
  };
  const armL = arm(-1);
  const armR = arm(1);
  // legs
  const leg = (s) => {
    const hp = pivot(s * 0.095, 0, 0);
    hips.add(hp);
    hp.add(limb(0.45, 0.068, M.pants));
    const kn = pivot(0, -0.45, 0);
    hp.add(kn);
    kn.add(limb(0.42, 0.058, M.pants));
    const boot = part(new BoxGeometry(0.12, 0.1, 0.22), M.leather, 0, -0.42, -0.04);
    kn.add(boot);
    return { hp, kn };
  };
  const legL = leg(-1);
  const legR = leg(1);

  const glider = leafGlider();
  glider.position.set(0, 2.06, 0);
  glider.scale.setScalar(0.001);
  glider.visible = false;
  root.add(glider);

  // ---------- animation ----------
  const J = {}; // current joint values
  const names = ['bob', 'lean', 'roll', 'twist', 'lx', 'rx', 'lk', 'rk', 'lax', 'rax', 'laz', 'raz', 'le', 're', 'headX', 'glide', 'scarf'];
  for (const n of names) J[n] = 0;
  let phase = 0;
  let climbPhase = 0;
  let swimPhase = 0;
  let lastYaw = 0;
  let turn = 0;
  let time = 0;
  const off = { x: 0, y: 0, z: 0 };

  function pose(p, dt) {
    const T = {};
    for (const n of names) T[n] = 0;
    const sp = Math.hypot(p.vel.x, p.vel.z);
    const st = p.state;
    const dyaw = Math.atan2(Math.sin(p.yaw - lastYaw), Math.cos(p.yaw - lastYaw));
    lastYaw = p.yaw;
    turn += (dyaw / Math.max(dt, 1e-4) - turn) * Math.min(1, dt * 6);
    off.x = off.y = off.z = 0;
    let pitch = 0;
    T.scarf = Math.min(1.2, sp / 6);

    if (st === 'ground' || st === 'mantle') {
      const s = Math.min(1.5, sp / 5.4);
      phase += (sp * dt) / 1.3 * Math.PI;
      const sw = Math.sin(phase);
      T.lx = sw * 0.72 * s;
      T.rx = -sw * 0.72 * s;
      T.lk = 0.12 + Math.max(0, Math.sin(phase + 1.7)) * 1.15 * s;
      T.rk = 0.12 + Math.max(0, Math.sin(phase + 1.7 + Math.PI)) * 1.15 * s;
      T.lax = -sw * 0.65 * s;
      T.rax = sw * 0.65 * s;
      T.laz = 0.12;
      T.raz = -0.12;
      T.le = -(0.25 + 0.55 * s);
      T.re = -(0.25 + 0.55 * s);
      T.bob = Math.abs(Math.cos(phase)) * 0.055 * s - 0.03 * s;
      T.lean = -0.1 * s - (p.sprinting ? 0.12 : 0);
      T.twist = sw * 0.12 * s;
      T.roll = Math.max(-0.25, Math.min(0.25, -turn * 0.04 * s));
      // breathing when standing still
      T.headX = 0.03 * Math.sin(time * 1.7) * (1 - Math.min(1, s * 3));
      if (st === 'mantle') {
        T.lx = T.rx = -1.3;
        T.lk = T.rk = 1.6;
        T.lax = T.rax = -0.7;
        T.le = T.re = -1.2;
        T.lean = -0.4;
      }
    } else if (st === 'air') {
      const fall = Math.min(1, Math.max(0, -p.vel.y / 14));
      T.lx = 0.55 - fall * 0.3;
      T.rx = -0.35 + fall * 0.2;
      T.lk = 0.9 - fall * 0.5;
      T.rk = 0.3;
      T.lax = -0.5 - fall * 1.6 + Math.sin(time * 14) * fall * 0.4;
      T.rax = -0.5 - fall * 1.6 - Math.sin(time * 14) * fall * 0.4;
      T.laz = 0.5 + fall * 0.4;
      T.raz = -0.5 - fall * 0.4;
      T.le = T.re = -0.5;
      T.lean = -0.08;
      T.scarf = 1;
    } else if (st === 'glide') {
      T.lax = T.rax = 2.95;
      T.laz = 0.16;
      T.raz = -0.16;
      T.le = T.re = -0.12;
      T.lx = 0.25 + Math.sin(time * 2.1) * 0.12;
      T.rx = -0.05 + Math.sin(time * 2.1 + 1.4) * 0.12;
      T.lk = T.rk = 0.35;
      T.lean = -0.18;
      T.roll = Math.max(-0.5, Math.min(0.5, -turn * 0.28));
      T.glide = 1;
      T.scarf = 1.3;
    } else if (st === 'climb') {
      const c = p.climb;
      const n = c ? c.n : { x: 0, y: 0, z: 1 };
      // lean into the slope: upright on a cliff, lying flatter on a gentler one
      pitch = Math.acos(Math.min(1, Math.max(-1, n.y))) - Math.PI / 2;
      pitch = Math.min(0, pitch);
      const hl = Math.hypot(n.x, n.z) || 1;
      off.x = (n.x / hl) * 0.3;
      off.z = (n.z / hl) * 0.3;
      if (c && c.moving) climbPhase += dt * (c.jumpT > 0 ? 0 : 6.5);
      const cs = Math.sin(climbPhase);
      const reach = c && c.jumpT > 0 ? 1 : 0;
      T.lax = 2.35 + cs * 0.45 + reach * 0.6;
      T.rax = 2.35 - cs * 0.45 + reach * 0.6;
      T.laz = 0.38;
      T.raz = -0.38;
      T.le = -(0.5 - cs * 0.3) * (1 - reach);
      T.re = -(0.5 + cs * 0.3) * (1 - reach);
      T.lx = 0.55 - cs * 0.45;
      T.rx = 0.55 + cs * 0.45;
      T.lk = 1.0 - cs * 0.3;
      T.rk = 1.0 + cs * 0.3;
      T.headX = -0.25;
      T.scarf = 0.2;
    } else if (st === 'swim') {
      swimPhase += dt * (p.sprinting ? 7.5 : 4.5) * Math.min(1, 0.3 + sp / 2.7);
      const s = Math.sin(swimPhase);
      pitch = -1.2;
      off.y = 0.62;
      T.lax = 1.6 + s * 1.5;
      T.rax = 1.6 - s * 1.5;
      T.laz = 0.25;
      T.raz = -0.25;
      T.le = T.re = -0.4;
      T.lx = Math.sin(swimPhase * 2) * 0.3;
      T.rx = -Math.sin(swimPhase * 2) * 0.3;
      T.lk = T.rk = 0.25;
      T.headX = 0.9;
      T.scarf = 0.3;
    } else if (st === 'down') {
      pitch = -1.45;
      off.y = 0.12;
      T.lax = T.rax = -0.3;
      T.laz = 0.9;
      T.raz = -0.9;
      T.lk = T.rk = 0.2;
    }
    // ease every joint toward its target
    const k = 1 - Math.exp(-dt * 16);
    for (const nme of names) J[nme] += (T[nme] - J[nme]) * k;
    J.pitch = (J.pitch ?? 0) + (pitch - (J.pitch ?? 0)) * (1 - Math.exp(-dt * 10));
  }

  function apply() {
    hips.position.y = 0.93 + J.bob;
    hips.rotation.set(J.lean + J.pitch, 0, J.roll);
    torso.rotation.y = J.twist;
    legL.hp.rotation.x = J.lx;
    legR.hp.rotation.x = J.rx;
    legL.kn.rotation.x = -J.lk; // knees bend backwards
    legR.kn.rotation.x = -J.rk;
    armL.sh.rotation.set(J.lax, 0, J.laz);
    armR.sh.rotation.set(J.rax, 0, J.raz);
    armL.el.rotation.x = -J.le; // elbows bend forwards
    armR.el.rotation.x = -J.re;
    head.rotation.x = J.headX - J.lean * 0.5;
    // scarf: blown back by speed, fluttering
    scarfTail.rotation.x = 1.25 - J.scarf * 0.95 + Math.sin(time * 13) * 0.12 * J.scarf;
    scarfTail2.rotation.x = 0.25 - J.scarf * 0.2 + Math.sin(time * 15 + 1) * 0.3 * J.scarf;
    // glider pops open / folds away
    const gs = J.glide;
    glider.visible = gs > 0.02;
    glider.scale.set(Math.max(0.001, gs), Math.max(0.001, gs * gs), Math.max(0.001, gs));
    glider.rotation.z = J.roll * 0.6;
  }

  return {
    root,
    // pos = smoothed position to draw at
    update(p, pos, dt) {
      time += dt;
      pose(p, dt);
      apply();
      root.position.set(pos.x + off.x, pos.y + off.y + (p.state === 'swim' ? 0 : 0), pos.z + off.z);
      if (p.state === 'swim') root.position.y = Math.max(root.position.y, SEA - 1.05 + 0.62);
      root.rotation.y = p.yaw;
    },
  };
}
