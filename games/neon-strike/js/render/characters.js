// =============================================================
//  CHARACTERS — neon androids with procedural animation
// =============================================================
//  Each android is ONE skinned mesh (body parts glued to a small
//  skeleton) + its gun = 2 draw calls, however many bots there are.
//  Animations (run, strafe, crouch, slide, jump, aim, recoil, flinch)
//  are made with maths every frame — no animation files.
//  When a bot is knocked out it bursts into glowing pieces.
// =============================================================

import {
  Bone, Skeleton, SkinnedMesh, Mesh, BoxGeometry, InstancedMesh, Object3D, Color,
  BufferAttribute, Uint16BufferAttribute, Float32BufferAttribute, MeshLambertMaterial, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, buildGun } from './gunmodels.js';
import { eyeHeight } from '../movement.js';

// Lambert material + per-vertex "glow" that ignores lighting
export function glowMaterial(extra = {}) {
  const m = new MeshLambertMaterial({ vertexColors: true, ...extra });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute float glow;\nvarying float vGlow;\nvoid main() {\n  vGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float vGlow;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vGlow * 1.6;');
  };
  m.customProgramCacheKey = () => 'glow-lambert';
  return m;
}

const BONES = ['root', 'hips', 'spine', 'head', 'armUL', 'armLL', 'armUR', 'armLR', 'thighL', 'shinL', 'thighR', 'shinR'];
const B = Object.fromEntries(BONES.map((n, i) => [n, i]));

function bodyGeometry(accent) {
  const dark = '#262a3f';
  const mid = '#3b4163';
  const P = [];
  const add = (bone, geo, color, glow, x, y, z) => {
    const g = part(geo, color, glow, x, y, z);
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
  const box = (w, h, d) => new BoxGeometry(w, h, d);
  // hips + torso
  add(B.hips, box(0.36, 0.16, 0.22), dark, 0, 0, 0.95, 0);
  add(B.spine, box(0.34, 0.14, 0.22), mid, 0, 0, 1.08, 0);
  add(B.spine, box(0.46, 0.4, 0.28), dark, 0, 0, 1.3, 0);
  add(B.spine, box(0.3, 0.3, 0.13), mid, 0, 0, 1.3, 0.2); // backpack
  add(B.spine, box(0.2, 0.04, 0.02), accent, 1, 0, 1.36, 0.27); // back light
  add(B.spine, box(0.3, 0.035, 0.012), accent, 1, 0, 1.36, -0.146); // chest stripe
  add(B.spine, box(0.03, 0.2, 0.012), accent, 1, 0, 1.2, -0.146);
  add(B.spine, box(0.17, 0.09, 0.22), accent, 0.25, 0.3, 1.48, 0); // shoulder pads
  add(B.spine, box(0.17, 0.09, 0.22), accent, 0.25, -0.3, 1.48, 0);
  add(B.spine, box(0.1, 0.1, 0.1), mid, 0, 0, 1.54, 0); // neck
  // head
  add(B.head, box(0.27, 0.28, 0.29), dark, 0, 0, 1.7, 0.01);
  add(B.head, box(0.23, 0.075, 0.03), accent, 1, 0, 1.72, -0.135); // visor
  add(B.head, box(0.29, 0.04, 0.2), mid, 0, 0, 1.86, 0.03);
  add(B.head, box(0.025, 0.14, 0.025), mid, 0, 0.11, 1.9, 0.08); // antenna
  add(B.head, box(0.04, 0.04, 0.04), accent, 1, 0.11, 1.98, 0.08);
  // arms
  for (const [s, u, l] of [[1, B.armUR, B.armLR], [-1, B.armUL, B.armLL]]) {
    add(u, box(0.11, 0.3, 0.11), mid, 0, 0.29 * s, 1.29, 0);
    add(l, box(0.1, 0.28, 0.1), dark, 0, 0.29 * s, 1.01, 0);
    add(l, box(0.108, 0.035, 0.108), accent, 1, 0.29 * s, 0.93, 0);
    add(l, box(0.09, 0.09, 0.1), mid, 0, 0.29 * s, 0.83, 0);
  }
  // legs
  for (const [s, t, sh] of [[1, B.thighR, B.shinR], [-1, B.thighL, B.shinL]]) {
    add(t, box(0.15, 0.42, 0.17), mid, 0, 0.13 * s, 0.71, 0);
    add(sh, box(0.13, 0.4, 0.14), dark, 0, 0.13 * s, 0.29, 0);
    add(sh, box(0.14, 0.04, 0.02), accent, 1, 0.13 * s, 0.46, -0.08);
    add(sh, box(0.15, 0.1, 0.27), mid, 0, 0.13 * s, 0.05, -0.04);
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
    armUL: bone(-0.29, 0.38, 0),
    armLL: bone(0, -0.28, 0),
    armUR: bone(0.29, 0.38, 0),
    armLR: bone(0, -0.28, 0),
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

// =============================================================
export function createCharacters(scene, map) {
  const gunGeos = {};
  const gunMat = glowMaterial();
  const getGun = (id) => (gunGeos[id] ??= buildGun(id));
  const list = new Map();

  // ---------- debris for knockouts (one instanced mesh for everyone) ----------
  const MAXD = 160;
  const debris = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial({ color: '#ffffff' }), MAXD);
  debris.count = MAXD;
  debris.frustumCulled = false;
  const dState = Array.from({ length: MAXD }, () => ({ life: 0, p: new Vector3(), v: new Vector3(), r: new Vector3(), w: new Vector3(), s: new Vector3() }));
  const hidden = new Object3D();
  hidden.scale.setScalar(0);
  hidden.updateMatrix();
  for (let i = 0; i < MAXD; i++) {
    debris.setMatrixAt(i, hidden.matrix);
    debris.setColorAt(i, new Color('#ffffff'));
  }
  scene.add(debris);
  let dNext = 0;
  const tmpO = new Object3D();
  const col = new Color();

  function create(actor) {
    const accent = new Color(actor.color);
    const geo = bodyGeometry(accent);
    const mat = glowMaterial();
    const bones = makeSkeleton();
    const body = new SkinnedMesh(geo, mat);
    body.add(bones.root);
    body.bind(new Skeleton(BONES.map((n) => bones[n])));
    body.frustumCulled = false;
    const gun = new Mesh(getGun(actor.loadout), gunMat);
    gun.position.set(0, -0.27, -0.02);
    gun.scale.setScalar(0.95);
    bones.armLR.add(gun);
    scene.add(body);
    const c = {
      body, bones, gun, mat, accent,
      gunId: actor.loadout,
      phase: Math.random() * 6,
      lean: 0,
      kick: 0,
      spawnFx: 0,
      alive: true,
      pos: new Vector3(),
      yaw: 0,
    };
    list.set(actor.id, c);
    return c;
  }

  // Burst into glowing pieces
  function shatter(c, actor) {
    const m = actor.m;
    const pieces = [
      [0, 1.3, 0, 0.42, 0.38, 0.26], [0, 1.7, 0, 0.26, 0.26, 0.28], [0.29, 1.15, 0, 0.11, 0.55, 0.11],
      [-0.29, 1.15, 0, 0.11, 0.55, 0.11], [0.13, 0.5, 0, 0.15, 0.8, 0.16], [-0.13, 0.5, 0, 0.15, 0.8, 0.16],
      [0, 0.95, 0, 0.36, 0.16, 0.22], [0, 1.3, 0.2, 0.3, 0.3, 0.12], [0.3, 1.48, 0, 0.17, 0.09, 0.22], [-0.3, 1.48, 0, 0.17, 0.09, 0.22],
    ];
    const s = Math.sin(m.yaw);
    const co = Math.cos(m.yaw);
    for (const [x, y, z, w, h, d] of pieces) {
      const k = dNext;
      dNext = (dNext + 1) % MAXD;
      const st = dState[k];
      st.life = 2.6 + Math.random() * 0.8;
      st.p.set(m.pos.x + x * co + z * s, m.pos.y + y, m.pos.z - x * s + z * co);
      st.v.set(m.vel.x * 0.5 + (Math.random() - 0.5) * 5, 2.5 + Math.random() * 4, m.vel.z * 0.5 + (Math.random() - 0.5) * 5);
      st.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      st.w.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      st.s.set(w, h, d);
      col.copy(Math.random() < 0.35 ? c.accent : new Color('#30344f'));
      if (col !== c.accent) col.lerp(c.accent, 0.1);
      debris.setColorAt(k, col);
    }
    debris.instanceColor.needsUpdate = true;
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
  }

  // ---------- per-frame pose ----------
  const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
  function pose(c, actor, vis, dt) {
    const m = actor.m;
    const b = c.bones;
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
    b.thighL.rotation.set(tL, 0, zL);
    b.thighR.rotation.set(tR, 0, -zR);
    b.shinL.rotation.x = sL;
    b.shinR.rotation.x = sR;
    b.hips.position.y = 0.95 + hipY;

    // upper body: aim + recoil + flinch
    c.lean += (lean - c.lean) * ease(10, dt);
    c.kick = Math.max(0, c.kick - dt * 6);
    const pitch = vis.pitch;
    b.spine.rotation.set(c.lean + pitch * 0.45 + c.kick * 0.25, 0, (actor.flinch || 0) * 0.25 * Math.sin(performance.now() * 0.05));
    b.head.rotation.x = pitch * 0.4;
    const reload = actor.arsenal.reloading > 0 ? 0.6 : 0;
    const melee = actor.arsenal.meleeAnim > 0 ? Math.sin((actor.arsenal.meleeAnim / 0.35) * Math.PI) : 0;
    b.armUR.rotation.set(1.15 + pitch * 0.55 - reload * 0.5 + melee * 0.4 + c.kick * 0.3, 0, 0);
    b.armLR.rotation.x = 0.45 + reload * 0.4;
    b.armUL.rotation.set(1.25 + pitch * 0.55 - reload * 0.3, 0, -0.55);
    b.armLL.rotation.x = 0.75;
    c.gun.rotation.x = -(1.15 + 0.45) - reload * 0.2;

    // spawn shimmer
    if (c.spawnFx > 0) {
      c.spawnFx = Math.max(0, c.spawnFx - dt * 2);
      c.body.scale.set(1, 1 - c.spawnFx * 0.9, 1);
    } else {
      c.body.scale.setScalar(1);
    }
    // hit flash (and a soft pulse while spawn-protected)
    const flash = (actor.flinch || 0) * 0.8 + (actor.protect > 0 ? 0.25 + 0.2 * Math.sin(performance.now() * 0.02) : 0);
    c.mat.emissive.setScalar(flash);
  }

  // vis: interpolated {x, y, z, yaw, pitch}
  function update(actor, vis, dt, hide = false) {
    const c = list.get(actor.id) || create(actor);
    if (!actor.alive || hide) {
      c.body.visible = false;
      if (c.alive && !actor.alive) shatter(c, actor);
      c.alive = actor.alive;
      return c;
    }
    if (!c.alive) c.spawnFx = 1; // just respawned
    c.alive = true;
    c.body.visible = true;
    const gid = actor.arsenal.slots[actor.arsenal.current];
    if (gid && gid !== c.gunId) {
      c.gunId = gid;
      c.gun.geometry = getGun(gid);
    }
    pose(c, actor, vis, dt);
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
      c.body.geometry.dispose();
      c.mat.dispose();
    }
    list.clear();
    scene.remove(debris);
  }

  return { update, updateDebris, kick, head, dispose, list };
}
