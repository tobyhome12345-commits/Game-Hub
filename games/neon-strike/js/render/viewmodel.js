// =============================================================
//  VIEWMODEL — the gun and hands you see in first person
// =============================================================
//  Drawn in its own tiny pass AFTER the world, with the depth
//  buffer cleared, so your gun never pokes through walls.
//  Animations: walk bob, look sway, recoil kick, reload dip,
//  weapon switch, aim-down-sights, melee jab, landing dip.
// =============================================================

import {
  Scene, PerspectiveCamera, Group, Mesh, BoxGeometry, PlaneGeometry, MeshBasicMaterial,
  HemisphereLight, DirectionalLight, CanvasTexture, AdditiveBlending, DoubleSide, PointLight,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildGun, part, MUZZLE } from './gunmodels.js';
import { neonMaterial } from './materials.js';

const HIP = { x: 0.26, y: -0.24, z: -0.5 };
// some guns are bigger: shrink/shift them so they don't fill the screen
const TWEAK = {
  nova: { s: 0.7, x: 0.05, y: -0.01, z: -0.34 },
  rail: { s: 0.7, x: 0.01, y: 0, z: -0.05 },
  marksman: { s: 0.82, x: 0, y: 0, z: -0.03 },
};
const ADS = { x: 0, y: -0.122, z: -0.36 };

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

export function createViewmodel(accent = '#22d3ee', env = null) {
  const scene = new Scene();
  scene.environment = env;
  scene.add(new HemisphereLight('#c3ceff', '#3a2a5a', 2.4));
  const key = new DirectionalLight('#ffffff', 1.8);
  key.position.set(0.4, 1, 0.6);
  scene.add(key);
  const camera = new PerspectiveCamera(58, 1, 0.01, 10);

  const rig = new Group(); // moves for bob/sway/ADS
  rig.scale.setScalar(0.74);
  scene.add(rig);
  const kickGroup = new Group(); // recoil
  rig.add(kickGroup);
  const mat = neonMaterial({ rimA: '#22e5ff', rimB: '#ff3d9a', rim: 0.12 });
  const gun = new Mesh(buildGun('rifle'), mat);
  kickGroup.add(gun);

  // gloves + sleeves (one mesh)
  const hands = new Mesh(
    mergeGeometries([
      part(new BoxGeometry(0.075, 0.09, 0.11), '#2d3350', 0, 0.0, -0.08, 0.02), // right glove on the grip
      part(new BoxGeometry(0.08, 0.025, 0.04), accent, 1, 0.0, -0.035, 0.07), // glowing cuff
      part(new BoxGeometry(0.075, 0.08, 0.11), '#2d3350', 0, -0.015, -0.02, -0.36), // left glove under the barrel
      part(new BoxGeometry(0.08, 0.022, 0.04), accent, 1, -0.015, 0.02, -0.31),
    ]),
    mat,
  );
  kickGroup.add(hands);

  const flash = new Mesh(
    new PlaneGeometry(0.22, 0.22),
    new MeshBasicMaterial({ map: flashTexture(), transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }),
  );
  flash.visible = false;
  kickGroup.add(flash);
  // the flash lights up your gun and gloves for a split second
  const flashLight = new PointLight('#ffd9a0', 0, 1.6, 2);
  kickGroup.add(flashLight);

  const st = {
    id: 'rifle', bob: 0, swayX: 0, swayY: 0, kick: 0, kickRot: 0, flash: 0,
    switchT: 0, land: 0, ads: 0, melee: 0, time: 0,
  };

  function setWeapon(id) {
    if (id === st.id) return;
    st.id = id;
    gun.geometry = buildGunCached(id);
    const t = TWEAK[id] || { s: 1, x: 0, y: 0, z: 0 };
    kickGroup.scale.setScalar(t.s);
    st.tweak = t;
    flash.position.set(0, 0.06, MUZZLE[id] ?? -0.8);
    flashLight.position.set(0, 0.12, (MUZZLE[id] ?? -0.8) + 0.12);
    hands.visible = id !== 'nova';
  }
  const cache = {};
  const buildGunCached = (id) => (cache[id] ??= buildGun(id));
  flash.position.set(0, 0.06, MUZZLE.rifle);
  flashLight.position.set(0, 0.12, MUZZLE.rifle + 0.12);

  function fired(weapon) {
    const big = weapon === 'shotgun' || weapon === 'rail' || weapon === 'nova' || weapon === 'marksman';
    st.kick = Math.min(1.5, st.kick + (big ? 1 : 0.45));
    st.flash = weapon === 'nova' ? 0.06 : 0.045;
    flash.rotation.z = Math.random() * Math.PI;
    flash.scale.setScalar(big ? 1.6 : 1);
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
    let x = HIP.x + (ADS.x - HIP.x) * a;
    let y = HIP.y + (ADS.y - HIP.y) * a;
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
    const tw = st.tweak || { x: 0, y: 0, z: 0 };
    rig.position.set(x + tw.x * (1 - a), y + tw.y, z + tw.z);
    rig.rotation.set(rx + st.swayY * 2, ry + st.swayX * 3, Math.sin(st.bob) * 0.02 * bobAmt);
    kickGroup.position.z = st.kick * 0.05;
    kickGroup.rotation.x = st.kick * 0.06;

    flash.visible = st.flash > 0;
    flashLight.intensity = st.flash > 0 ? 1.2 : 0;
    st.flash -= dt;
    rig.visible = !s.scoped;
  }

  function resize(aspect) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  function render(renderer) {
    renderer.clearDepth();
    renderer.render(scene, camera);
  }

  return { setWeapon, fired, update, render, resize, state: st };
}
