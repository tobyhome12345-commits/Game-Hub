// =============================================================
//  VIEWMODEL — the gun and hands you see in first person
// =============================================================
//  Drawn in its own tiny pass AFTER the world, with the depth
//  buffer cleared, so your gun never pokes through walls.
//  Animations: walk bob, look sway, recoil kick, reload dip,
//  weapon switch, aim-down-sights, melee jab, landing dip.
//  Effects: star muzzle flash + side flame + a flash of light,
//  smoke wisps, and glowing casings that spin out of the gun.
// =============================================================

import {
  Scene, PerspectiveCamera, Group, Mesh, PlaneGeometry, MeshBasicMaterial, InstancedMesh, Object3D,
  HemisphereLight, DirectionalLight, CanvasTexture, AdditiveBlending, DoubleSide, PointLight, Vector3, Color,
  CylinderGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildGun, buildHands, part, fin, MUZZLE, EJECT, SIGHT_Y } from './gunmodels.js';
import { neonMaterial } from './materials.js';
import { WEAPONS } from '../weapons.js';

const HIP = { x: 0.26, y: -0.24, z: -0.5 };
const RIG_SCALE = 0.74;
// some guns are bigger: shrink/shift them so they don't fill the screen
// (ay lines up a gun whose sights sit lower than SIGHT_Y when aiming)
const TWEAK = {
  nova: { s: 0.7, x: 0.05, y: -0.01, z: -0.34 },
  rail: { s: 0.7, x: 0.01, y: 0, z: -0.05 },
  marksman: { s: 0.82, x: 0, y: 0, z: -0.03 },
  pistol: { s: 1, x: 0, y: 0, z: 0.02, ay: (SIGHT_Y - 0.112) * RIG_SCALE },
};
const NO_TWEAK = { s: 1, x: 0, y: 0, z: 0 };
const ADS = { x: 0, y: -SIGHT_Y * RIG_SCALE, z: -0.36 };
const WHITE = new Color('#ffffff');

function flashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,220,160,0.8)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  x.fillStyle = g;
  x.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const r = k % 2 ? 14 : 32;
    x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  x.fill();
  return new CanvasTexture(c);
}
function flameTexture() {
  // a long flame seen from the side: bright at the muzzle (left), fading out
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(6, 16, 0, 6, 16, 58);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,214,150,0.75)');
  g.addColorStop(1, 'rgba(255,110,40,0)');
  x.fillStyle = g;
  x.beginPath();
  x.moveTo(0, 10);
  x.quadraticCurveTo(30, 0, 64, 16);
  x.quadraticCurveTo(30, 32, 0, 22);
  x.fill();
  return new CanvasTexture(c);
}
function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 32, 32);
  return new CanvasTexture(c);
}

export function createViewmodel(accent = '#22d3ee', env = null) {
  const scene = new Scene();
  scene.environment = env;
  scene.add(new HemisphereLight('#c3ceff', '#3a2a5a', 1.9));
  const key = new DirectionalLight('#ffffff', 1.5);
  key.position.set(0.4, 1, 0.6);
  scene.add(key);
  // neon rim lights from the sides, like the city's signs
  const rimL = new DirectionalLight('#22e5ff', 1.2);
  rimL.position.set(-1, 0.3, -0.4);
  const rimR = new DirectionalLight('#ff3d9a', 0.45);
  rimR.position.set(1, -0.2, -0.6);
  scene.add(rimL, rimR);
  const camera = new PerspectiveCamera(58, 1, 0.01, 10);

  const rig = new Group(); // moves for bob/sway/ADS
  rig.scale.setScalar(RIG_SCALE);
  scene.add(rig);
  const kickGroup = new Group(); // recoil
  rig.add(kickGroup);
  const mat = neonMaterial({ rimA: '#22e5ff', rimB: '#ff3d9a', rim: 0.12, glow: 0.85 });
  const cache = {};
  const geoFor = (id) => (cache[id] ??= mergeGeometries([buildGun(id), buildHands(id, accent)]));
  const gun = new Mesh(geoFor('rifle'), mat);
  kickGroup.add(gun);

  // muzzle flash: a star facing you + two crossed flames along the barrel
  const flashMat = new MeshBasicMaterial({ map: flashTexture(), transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false });
  const flameMat = new MeshBasicMaterial({ map: flameTexture(), transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false });
  const flash = new Group();
  const star = new Mesh(new PlaneGeometry(0.22, 0.22), flashMat);
  const flameGeo = new PlaneGeometry(0.34, 0.11).translate(0.17, 0, 0).rotateY(Math.PI / 2); // points along -z
  const flameA = new Mesh(flameGeo, flameMat);
  const flameB = new Mesh(flameGeo, flameMat);
  flameB.rotation.z = Math.PI / 2;
  flash.add(star, flameA, flameB);
  flash.visible = false;
  kickGroup.add(flash);
  // the flash lights up your gun and gloves for a split second
  const flashLight = new PointLight('#ffd9a0', 0, 1.6, 2);
  kickGroup.add(flashLight);

  // ---- smoke wisps + casings live in the scene (they don't follow the gun) ----
  const hidden = new Object3D();
  hidden.scale.setScalar(0);
  hidden.updateMatrix();
  const tmp = new Object3D();
  const col = new Color();
  const MAXP = 10;
  const PUFF_LIFE = 0.7;
  const puffs = new InstancedMesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ map: puffTexture(), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false }),
    MAXP,
  );
  puffs.frustumCulled = false;
  const pState = Array.from({ length: MAXP }, () => ({ life: 0, p: new Vector3(), v: new Vector3(), s: 0 }));
  for (let i = 0; i < MAXP; i++) {
    puffs.setMatrixAt(i, hidden.matrix);
    puffs.setColorAt(i, col.setRGB(0, 0, 0));
  }
  scene.add(puffs);
  let pNext = 0;

  const MAXC = 12;
  const CASING_LIFE = 0.7;
  const casingMat = neonMaterial({ rim: 0.2 });
  const casings = new InstancedMesh(
    mergeGeometries([
      part(new CylinderGeometry(0.013, 0.013, 0.05, 8), fin('#ffffff', [0.5, 0.3]), 0.3, 0, 0, 0, Math.PI / 2), // still-hot casing
      part(new CylinderGeometry(0.0135, 0.0135, 0.018, 8), '#ffffff', 1, 0, 0.02, 0, Math.PI / 2),
    ]),
    casingMat,
    MAXC,
  );
  casings.frustumCulled = false;
  const cState = Array.from({ length: MAXC }, () => ({ life: 0, p: new Vector3(), v: new Vector3(), r: new Vector3(), w: new Vector3() }));
  for (let i = 0; i < MAXC; i++) {
    casings.setMatrixAt(i, hidden.matrix);
    casings.setColorAt(i, col.setRGB(1, 1, 1));
  }
  scene.add(casings);
  let cNext = 0;

  const st = {
    id: 'rifle', bob: 0, swayX: 0, swayY: 0, kick: 0, kickRot: 0, flash: 0,
    switchT: 0, land: 0, ads: 0, melee: 0, time: 0, tweak: NO_TWEAK, fx: true,
  };

  function placeFlash(id) {
    const z = MUZZLE[id] ?? -0.8;
    flash.position.set(0, id === 'nova' ? 0.09 : 0.065, z);
    flashLight.position.set(0, 0.12, z + 0.12);
  }
  function setWeapon(id) {
    if (id === st.id) return;
    st.id = id;
    gun.geometry = geoFor(id);
    const t = TWEAK[id] || NO_TWEAK;
    kickGroup.scale.setScalar(t.s);
    st.tweak = t;
    placeFlash(id);
  }
  placeFlash('rifle');

  function fired(weapon) {
    const big = weapon === 'shotgun' || weapon === 'rail' || weapon === 'nova' || weapon === 'marksman';
    st.kick = Math.min(1.5, st.kick + (big ? 1 : 0.45));
    st.flash = weapon === 'nova' ? 0.06 : 0.045;
    star.rotation.z = Math.random() * Math.PI;
    flash.scale.setScalar((big ? 1.5 : 1) * (0.85 + Math.random() * 0.3));
    flameMat.color.set(weapon === 'rail' ? '#9ff6ff' : '#ffffff');
    flashMat.color.copy(flameMat.color);
    if (!st.fx) return;
    kickGroup.updateWorldMatrix(true, false);
    // smoke wisp at the muzzle
    const ps = pState[pNext];
    pNext = (pNext + 1) % MAXP;
    ps.life = PUFF_LIFE;
    kickGroup.localToWorld(ps.p.set(0, 0.07, (MUZZLE[weapon] ?? -0.8) + 0.03));
    ps.v.set(0.02 + Math.random() * 0.03, 0.08 + Math.random() * 0.05, 0.02);
    ps.s = big ? 0.12 : 0.07;
    // casing out of the ejection port
    const ej = EJECT[weapon];
    if (ej) {
      const ci = cNext;
      cNext = (cNext + 1) % MAXC;
      const cs = cState[ci];
      cs.life = CASING_LIFE;
      kickGroup.localToWorld(cs.p.set(ej[0], ej[1], ej[2]));
      cs.v.set(0.55 + Math.random() * 0.25, 1.35 + Math.random() * 0.3, 0.25 + Math.random() * 0.1); // up and out to the right
      cs.r.set(Math.random() * 3, Math.random() * 3, 0);
      cs.w.set(8 + Math.random() * 10, 10 + Math.random() * 8, 4);
      casings.setColorAt(ci, col.set(WEAPONS[weapon]?.color || '#ffd23f').lerp(WHITE, 0.2));
      casings.instanceColor.needsUpdate = true;
    }
  }

  function updateParticles(dt) {
    for (let i = 0; i < MAXP; i++) {
      const s = pState[i];
      if (s.life <= 0) {
        puffs.setMatrixAt(i, hidden.matrix);
        continue;
      }
      s.life -= dt;
      s.p.addScaledVector(s.v, dt);
      const t = 1 - Math.max(0, s.life) / PUFF_LIFE;
      tmp.position.copy(s.p);
      tmp.rotation.set(0, 0, t * 1.5 + i);
      tmp.scale.setScalar(s.s * (1 + t * 2.5));
      tmp.updateMatrix();
      puffs.setMatrixAt(i, s.life > 0 ? tmp.matrix : hidden.matrix);
      const f = Math.sin(Math.min(1, t * 4) * Math.PI * 0.5) * (1 - t) * 0.22;
      puffs.setColorAt(i, col.setRGB(f * 0.8, f * 0.85, f));
    }
    puffs.instanceMatrix.needsUpdate = true;
    puffs.instanceColor.needsUpdate = true;
    for (let i = 0; i < MAXC; i++) {
      const s = cState[i];
      if (s.life <= 0) {
        casings.setMatrixAt(i, hidden.matrix);
        continue;
      }
      s.life -= dt;
      s.v.y -= 5 * dt;
      s.p.addScaledVector(s.v, dt);
      s.r.addScaledVector(s.w, dt);
      tmp.position.copy(s.p);
      tmp.rotation.set(s.r.x, s.r.y, s.r.z);
      tmp.scale.setScalar(s.life > 0 ? RIG_SCALE : 0);
      tmp.updateMatrix();
      casings.setMatrixAt(i, tmp.matrix);
    }
    casings.instanceMatrix.needsUpdate = true;
  }

  // s = { dt, speed, onGround, sprinting, ads, reloadFrac (0..1 or -1), switching (0..1),
  //       lookDX, lookDY, landed, melee (0..1), scoped }
  function update(s) {
    const dt = s.dt;
    st.time += dt;
    // walk bob
    const moving = s.onGround ? Math.min(1, s.speed / 6) : 0;
    st.bob += dt * (6 + s.speed * 0.9) * (moving > 0.05 ? 1 : 0.3);
    const bobAmt = moving * (s.sprinting ? 1.6 : 1) * (1 - s.ads * 0.85);
    // sway follows your mouse a little behind
    st.swayX += (-s.lookDX * 0.0009 - st.swayX) * Math.min(1, dt * 10);
    st.swayY += (s.lookDY * 0.0009 - st.swayY) * Math.min(1, dt * 10);
    st.swayX = Math.max(-0.06, Math.min(0.06, st.swayX));
    st.swayY = Math.max(-0.05, Math.min(0.05, st.swayY));
    st.kick = Math.max(0, st.kick - dt * 7);
    st.land = Math.max(0, st.land - dt * 4) + Math.min(0.6, (s.landed || 0) * 0.04);
    st.ads += ((s.ads > 0.5 ? 1 : 0) - st.ads) * Math.min(1, dt * 14);

    const a = st.ads;
    const tw = st.tweak;
    let x = HIP.x + (ADS.x - HIP.x) * a;
    let y = HIP.y + (ADS.y + (tw.ay || 0) - HIP.y) * a;
    let z = HIP.z + (ADS.z - HIP.z) * a;
    x += Math.sin(st.bob) * 0.012 * bobAmt + st.swayX;
    y += -Math.abs(Math.cos(st.bob)) * 0.014 * bobAmt + st.swayY - st.land * 0.06;
    y += Math.sin(st.time * 1.6) * 0.003 * (1 - a); // breathing
    // sprinting tilts the gun down and in
    let rx = s.sprinting ? -0.35 : 0;
    let ry = s.sprinting ? 0.5 : 0;
    // reload: dip and tilt
    if (s.reloadFrac >= 0) {
      const r = Math.sin(Math.min(1, s.reloadFrac) * Math.PI);
      y -= r * 0.12;
      rx += r * 0.5;
      ry += r * 0.25;
    }
    // switching: drop out and come back up
    if (s.switching > 0) {
      y -= s.switching * 0.35;
      rx -= s.switching * 0.6;
    }
    // melee jab
    if (s.melee > 0) {
      const m = Math.sin(s.melee * Math.PI);
      z -= m * 0.18;
      x -= m * 0.12;
      ry += m * 0.8;
    }
    rig.position.set(x + tw.x * (1 - a), y + tw.y, z + tw.z);
    rig.rotation.set(rx + st.swayY * 2, ry + st.swayX * 3, Math.sin(st.bob) * 0.02 * bobAmt);
    kickGroup.position.z = st.kick * 0.05;
    kickGroup.rotation.x = st.kick * 0.06;

    flash.visible = st.flash > 0;
    flashLight.intensity = st.flash > 0 ? 1.4 : 0;
    st.flash -= dt;
    rig.visible = !s.scoped;
    updateParticles(dt);
  }

  function resize(aspect) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  function render(renderer) {
    renderer.clearDepth();
    renderer.render(scene, camera);
  }

  // Low graphics: no smoke or casings
  function setFx(on) {
    st.fx = on;
  }

  return { setWeapon, fired, update, render, resize, setFx, state: st, scene };
}
