// =============================================================
//  RUNNER — the character, built from boxes, posed by code
// =============================================================
//  Joints are Groups (hips → torso → head / arms, hips → legs).
//  Every frame pose(p, dt) picks target angles for the state
//  (run cycle, jump tuck, wall run lean, climb reach, hang, slide,
//  roll…) and the joints ease toward them so nothing snaps.
//  Body front = +z of the root (the root's rotation.y = p.yaw).
// =============================================================

import { Group, Mesh, BoxGeometry, MeshLambertMaterial, SphereGeometry } from 'three';

const COL = {
  hoodie: '#f5576c',
  hoodie2: '#ff8a7a',
  pants: '#2c2350',
  skin: '#f1c7a6',
  shoe: '#f6f2ff',
  hair: '#3b2340',
  band: '#f093fb',
};

function part(w, h, d, color, y = -h / 2, z = 0) {
  const m = new Mesh(new BoxGeometry(w, h, d), new MeshLambertMaterial({ color }));
  m.position.set(0, y, z);
  m.castShadow = true;
  return m;
}
function joint(parent, x, y, z) {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export function createRunner() {
  const root = new Group(); // at the feet, turned to face p.yaw
  const body = joint(root, 0, 0, 0); // whole-body tilt (roll, wall-run lean, slide)
  const hips = joint(body, 0, 0.95, 0);
  hips.add(part(0.34, 0.2, 0.22, COL.pants, 0));
  const torso = joint(hips, 0, 0.08, 0);
  torso.add(part(0.4, 0.5, 0.24, COL.hoodie, 0.25));
  torso.add(part(0.3, 0.1, 0.02, COL.hoodie2, 0.3, 0.125)); // a stripe on the front
  const neck = joint(torso, 0, 0.52, 0);
  const head = joint(neck, 0, 0.02, 0);
  const skull = new Mesh(new SphereGeometry(0.13, 12, 10), new MeshLambertMaterial({ color: COL.skin }));
  skull.position.y = 0.14;
  skull.castShadow = true;
  head.add(skull);
  head.add(part(0.27, 0.1, 0.27, COL.hair, 0.25, -0.01));
  head.add(part(0.28, 0.04, 0.28, COL.band, 0.19)); // headband
  // eyes so you can see where it's facing
  for (const s of [-1, 1]) {
    const e = part(0.03, 0.04, 0.02, '#2a1640', 0.16, 0.125);
    e.position.x = s * 0.05;
    head.add(e);
  }

  function arm(side) {
    const sh = joint(torso, side * 0.25, 0.46, 0);
    sh.add(part(0.11, 0.3, 0.11, COL.hoodie));
    const el = joint(sh, 0, -0.3, 0);
    el.add(part(0.1, 0.27, 0.1, COL.hoodie2));
    const hand = part(0.09, 0.09, 0.09, COL.skin, -0.31);
    el.add(hand);
    return { sh, el };
  }
  function leg(side) {
    const hp = joint(hips, side * 0.1, -0.04, 0);
    hp.add(part(0.15, 0.44, 0.16, COL.pants));
    const kn = joint(hp, 0, -0.44, 0);
    kn.add(part(0.13, 0.42, 0.13, COL.pants));
    const an = joint(kn, 0, -0.44, 0);
    an.add(part(0.13, 0.08, 0.26, COL.shoe, -0.02, 0.05));
    return { hp, kn, an };
  }
  const L = { arm: arm(1), leg: leg(1) };
  const R = { arm: arm(-1), leg: leg(-1) };

  // ---------- pose state ----------
  const cur = {}; // current eased values
  const tgt = {};
  const KEYS = [
    'bodyX',
    'bodyZ',
    'hipsY',
    'hipsX',
    'torsoX',
    'torsoZ',
    'headX',
    'lShX',
    'lShZ',
    'lEl',
    'rShX',
    'rShZ',
    'rEl',
    'lHip',
    'lKnee',
    'lAnk',
    'rHip',
    'rKnee',
    'rAnk',
    'lHipZ',
    'rHipZ',
  ];
  for (const k of KEYS) cur[k] = tgt[k] = 0;
  cur.hipsY = tgt.hipsY = 0.95;
  let phase = 0;
  let rollA = 0;
  let wasState = '';

  function stand() {
    for (const k of KEYS) tgt[k] = 0;
    tgt.hipsY = 0.95;
    tgt.lShZ = 0.12;
    tgt.rShZ = -0.12;
    tgt.lEl = tgt.rEl = 0.15;
  }

  function runCycle(speed, amp, wall = false) {
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    tgt.lHip = s * 0.9 * amp;
    tgt.rHip = -s * 0.9 * amp;
    tgt.lKnee = -(0.25 + Math.max(0, -c) * 1.3) * amp;
    tgt.rKnee = -(0.25 + Math.max(0, c) * 1.3) * amp;
    tgt.lAnk = 0.2 * amp;
    tgt.rAnk = 0.2 * amp;
    tgt.lShX = -s * 0.85 * amp;
    tgt.rShX = s * 0.85 * amp;
    tgt.lEl = tgt.rEl = 1.25 * amp + 0.1;
    tgt.lShZ = 0.1;
    tgt.rShZ = -0.1;
    tgt.torsoX = 0.18 * amp + (wall ? 0.05 : 0);
    tgt.hipsY = 0.95 - 0.04 * amp + Math.abs(Math.sin(phase)) * 0.05 * amp;
    tgt.headX = -0.1 * amp;
  }

  function pose(p, dt, t) {
    const hs = Math.hypot(p.vx, p.vz);
    stand();
    let ease = 16;
    if (p.state !== wasState) {
      if (p.state === 'roll') rollA = 0;
      wasState = p.state;
    }
    switch (p.state) {
      case 'ground': {
        if (p.h < 1.5) {
          // crouch walk
          phase += hs * dt * 3.2;
          runCycle(hs, Math.min(1, hs / 3) * 0.6);
          tgt.hipsY = 0.6;
          tgt.lHip += 0.9;
          tgt.rHip += 0.9;
          tgt.lKnee -= 1.4;
          tgt.rKnee -= 1.4;
          tgt.torsoX = 0.5;
          tgt.lAnk = tgt.rAnk = 0.5;
        } else if (hs > 0.4) {
          phase += hs * dt * 1.55;
          runCycle(hs, Math.min(1, hs / 7));
        } else {
          // idle: breathe
          tgt.torsoX = Math.sin(t * 2) * 0.02;
          tgt.headX = Math.sin(t * 0.7) * 0.05;
        }
        break;
      }
      case 'slide': {
        tgt.bodyX = -0.5; // lean back
        tgt.hipsY = 0.42;
        tgt.lHip = 1.45;
        tgt.lKnee = -0.15;
        tgt.lAnk = 0.4;
        tgt.rHip = 0.6;
        tgt.rKnee = -1.7;
        tgt.torsoX = 0.15;
        tgt.lShX = 0.5;
        tgt.lShZ = 0.9;
        tgt.rShX = -0.4;
        tgt.rShZ = -0.7;
        tgt.headX = 0.25;
        ease = 20;
        break;
      }
      case 'air': {
        const up = Math.max(-1, Math.min(1, p.vy / 8));
        // one knee up while rising, legs reach down when falling
        tgt.lHip = 0.9 * Math.max(0, up) + 0.3;
        tgt.lKnee = -1.4 * Math.max(0, up) - 0.4;
        tgt.rHip = -0.35 + 0.3 * Math.max(0, -up);
        tgt.rKnee = -0.5;
        tgt.lShX = -0.6 - 0.8 * Math.max(0, -up);
        tgt.rShX = 0.7 - 0.8 * Math.max(0, -up);
        tgt.lShZ = 0.3 + 0.6 * Math.max(0, -up);
        tgt.rShZ = -0.3 - 0.6 * Math.max(0, -up);
        tgt.lEl = tgt.rEl = 0.6;
        tgt.torsoX = 0.15;
        ease = 10;
        break;
      }
      case 'wallrun': {
        phase += hs * dt * 1.7;
        runCycle(hs, 1, true);
        // lean away from the wall
        const fx = Math.sin(p.yaw);
        const fz = Math.cos(p.yaw);
        const side = p.run ? p.run.nx * fz - p.run.nz * fx : 0; // +1 = wall on the right
        tgt.bodyZ = -side * 0.45;
        // inside arm reaches out to the wall
        if (side < 0) {
          tgt.lShZ = 1.3;
          tgt.lShX = 0;
          tgt.lEl = 0.3;
        } else {
          tgt.rShZ = -1.3;
          tgt.rShX = 0;
          tgt.rEl = 0.3;
        }
        break;
      }
      case 'climb': {
        phase += dt * 14;
        const s = Math.sin(phase);
        tgt.lShX = -2.6 + s * 0.4;
        tgt.rShX = -2.6 - s * 0.4;
        tgt.lEl = tgt.rEl = 0.5;
        tgt.lHip = 0.9 + s * 0.6;
        tgt.rHip = 0.9 - s * 0.6;
        tgt.lKnee = -1.3 - s * 0.4;
        tgt.rKnee = -1.3 + s * 0.4;
        tgt.headX = -0.35; // look up the wall
        tgt.torsoX = -0.05;
        break;
      }
      case 'hang': {
        tgt.lShX = tgt.rShX = -3.0;
        tgt.lShZ = 0.15;
        tgt.rShZ = -0.15;
        tgt.lEl = tgt.rEl = 0.1;
        const sw = Math.sin(t * 2.4) * 0.12;
        tgt.lHip = 0.15 + sw;
        tgt.rHip = 0.3 + sw;
        tgt.lKnee = -0.3;
        tgt.rKnee = -0.55;
        tgt.headX = -0.3;
        tgt.hipsY = 0.95;
        break;
      }
      case 'mantle': {
        const k = p.mantle ? p.mantle.t / p.mantle.T : 1;
        tgt.lShX = tgt.rShX = -2.6 + k * 2.4;
        tgt.lEl = tgt.rEl = 0.3 + Math.sin(k * Math.PI) * 1.2;
        tgt.lHip = 1.6 * Math.sin(k * Math.PI);
        tgt.rHip = 0.6 * Math.sin(k * Math.PI);
        tgt.lKnee = -2.0 * Math.sin(k * Math.PI);
        tgt.rKnee = -1.0 * Math.sin(k * Math.PI);
        tgt.torsoX = 0.5 * Math.sin(k * Math.PI);
        ease = 24;
        break;
      }
      case 'roll': {
        rollA = Math.min(1, p.t / 0.5);
        tgt.hipsY = 0.55;
        tgt.lHip = tgt.rHip = 1.9;
        tgt.lKnee = tgt.rKnee = -2.2;
        tgt.torsoX = 0.9;
        tgt.lShX = tgt.rShX = -0.6;
        tgt.lEl = tgt.rEl = 1.6;
        tgt.headX = 0.5;
        ease = 30;
        break;
      }
      case 'stun': {
        tgt.hipsY = 0.62;
        tgt.lHip = tgt.rHip = 1.0;
        tgt.lKnee = tgt.rKnee = -1.6;
        tgt.lAnk = tgt.rAnk = 0.55;
        tgt.torsoX = 0.7;
        tgt.lShX = tgt.rShX = -0.9;
        tgt.lEl = tgt.rEl = 0.4;
        tgt.headX = -0.2;
        ease = 22;
        break;
      }
    }
    const k = 1 - Math.exp(-ease * dt);
    for (const key of KEYS) cur[key] += (tgt[key] - cur[key]) * k;

    body.rotation.set(cur.bodyX + (p.state === 'roll' ? rollA * Math.PI * 2 : 0), 0, cur.bodyZ);
    // roll spins round the middle of the body, not the feet
    if (p.state === 'roll') {
      const a = rollA * Math.PI * 2;
      body.position.set(0, 0.45 - 0.45 * Math.cos(a), -0.45 * Math.sin(a));
    } else body.position.set(0, 0, 0);
    hips.position.y = cur.hipsY;
    hips.rotation.x = cur.hipsX;
    torso.rotation.set(cur.torsoX, 0, cur.torsoZ);
    head.rotation.x = cur.headX;
    L.arm.sh.rotation.set(cur.lShX, 0, cur.lShZ);
    R.arm.sh.rotation.set(cur.rShX, 0, cur.rShZ);
    L.arm.el.rotation.x = -cur.lEl;
    R.arm.el.rotation.x = -cur.rEl;
    L.leg.hp.rotation.set(-cur.lHip, 0, cur.lHipZ);
    R.leg.hp.rotation.set(-cur.rHip, 0, cur.rHipZ);
    L.leg.kn.rotation.x = -cur.lKnee;
    R.leg.kn.rotation.x = -cur.rKnee;
    L.leg.an.rotation.x = cur.lAnk;
    R.leg.an.rotation.x = cur.rAnk;
  }

  return { root, pose };
}
