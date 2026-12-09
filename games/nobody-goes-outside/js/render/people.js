// =============================================================
//  PEOPLE — the Keeper (grey coat, cap, lamp) and Dad
// =============================================================
//  Simple chunky figures built from code. Each is a Group with
//  swinging legs and arms; the Keeper holds a lamp that is a real
//  SpotLight (it casts shadows) plus a soft glowing beam cone so you
//  can see the light cutting through the dusty air.
// =============================================================

import {
  Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, CylinderGeometry, SphereGeometry, BoxGeometry,
  ConeGeometry, SpotLight, PointLight, Object3D, ShaderMaterial, AdditiveBlending, Color, Vector3, DoubleSide,
} from 'three';
import { HOLD, helixTs, stepY } from '../core/hold.js';
import { lookDir } from '../core/keeper.js';

const mat = (color, rough = 0.85) => new MeshStandardMaterial({ color, roughness: rough, metalness: 0.05 });

function limb(len, r0, r1, m) {
  const g = new CylinderGeometry(r1, r0, len, 8);
  g.translate(0, -len / 2, 0);
  const mesh = new Mesh(g, m);
  mesh.castShadow = true;
  return mesh;
}

export function makePerson(o) {
  const root = new Group();
  const body = new Group(); // turns + bobs
  root.add(body);
  const M = {
    coat: mat(o.coat),
    legs: mat(o.legs),
    boots: mat('#1c1b1a', 0.7),
    skin: mat(o.skin, 0.7),
    hair: mat(o.hair || '#2b2018'),
    hat: mat(o.hat || o.coat),
    trim: mat(o.trim || '#222'),
  };
  // legs: pivot at the hip
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new Group();
    hip.position.set(0.1 * side, 0.92, 0);
    const upper = limb(0.46, 0.075, 0.07, M.legs);
    hip.add(upper);
    const knee = new Group();
    knee.position.y = -0.46;
    hip.add(knee);
    knee.add(limb(0.42, 0.065, 0.055, M.legs));
    const boot = new Mesh(new BoxGeometry(0.13, 0.1, 0.27), M.boots);
    boot.position.set(0, -0.45, -0.05);
    boot.castShadow = true;
    knee.add(boot);
    body.add(hip);
    legs.push({ hip, knee });
  }
  // torso
  if (o.longCoat) {
    const coat = new Mesh(new CylinderGeometry(0.2, 0.27, 0.95, 12), M.coat);
    coat.position.y = 1.0;
    coat.castShadow = true;
    body.add(coat);
  } else {
    const torso = new Mesh(new CylinderGeometry(0.2, 0.19, 0.62, 12), M.coat);
    torso.position.y = 1.2;
    torso.castShadow = true;
    body.add(torso);
    const hips = new Mesh(new CylinderGeometry(0.19, 0.17, 0.2, 12), M.legs);
    hips.position.y = 0.88;
    body.add(hips);
  }
  const chest = new Mesh(new CylinderGeometry(0.23, 0.21, 0.28, 12), M.coat);
  chest.position.y = 1.36;
  chest.castShadow = true;
  body.add(chest);
  const belt = new Mesh(new CylinderGeometry(0.215, 0.215, 0.06, 12), M.trim);
  belt.position.y = 1.05;
  body.add(belt);
  // head
  const neck = new Group();
  neck.position.y = 1.52;
  body.add(neck);
  const head = new Mesh(new SphereGeometry(0.115, 14, 10), M.skin);
  head.position.y = 0.12;
  head.scale.set(1, 1.12, 1.02);
  head.castShadow = true;
  neck.add(head);
  if (o.cap) {
    const cap = new Mesh(new CylinderGeometry(0.125, 0.13, 0.09, 14), M.hat);
    cap.position.y = 0.22;
    neck.add(cap);
    const visor = new Mesh(new BoxGeometry(0.2, 0.02, 0.12), M.trim);
    visor.position.set(0, 0.18, -0.13);
    neck.add(visor);
  } else {
    const hair = new Mesh(new SphereGeometry(0.12, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), M.hair);
    hair.position.set(0, 0.14, 0.01);
    hair.scale.set(1.04, 1.1, 1.06);
    neck.add(hair);
  }
  // eyes
  for (const side of [-1, 1]) {
    const eye = new Mesh(new BoxGeometry(0.025, 0.018, 0.01), M.trim);
    eye.position.set(0.042 * side, 0.135, -0.11);
    neck.add(eye);
  }
  // arms: pivot at the shoulder
  const arms = [];
  for (const side of [-1, 1]) {
    const sh = new Group();
    sh.position.set(0.25 * side, 1.44, 0);
    sh.add(limb(0.32, 0.06, 0.055, M.coat));
    const elbow = new Group();
    elbow.position.y = -0.32;
    sh.add(elbow);
    elbow.add(limb(0.29, 0.05, 0.045, M.coat));
    const hand = new Mesh(new SphereGeometry(0.045, 8, 6), M.skin);
    hand.position.y = -0.31;
    elbow.add(hand);
    body.add(sh);
    arms.push({ sh, elbow, hand });
  }
  if (o.badge) {
    const badge = new Mesh(new BoxGeometry(0.06, 0.07, 0.01), new MeshBasicMaterial({ color: '#c9b46a' }));
    badge.position.set(-0.1, 1.4, -0.225);
    body.add(badge);
  }
  return { root, body, legs, arms, neck, head, phase: 0, yaw: 0 };
}

// walking pose: speed in m/s, look = { yaw, pitch } (head follows)
export function posePerson(P, dt, speed, lookYaw, lookPitch, lampArm) {
  P.phase += dt * speed * 3.4;
  const s = Math.sin(P.phase);
  const amp = Math.min(1, speed / 1.4);
  for (let i = 0; i < 2; i++) {
    const sg = i === 0 ? 1 : -1;
    P.legs[i].hip.rotation.x = s * 0.45 * amp * sg;
    P.legs[i].knee.rotation.x = Math.max(0, -Math.cos(P.phase + (i ? Math.PI : 0))) * 0.6 * amp;
  }
  P.body.position.y = Math.abs(Math.cos(P.phase)) * 0.035 * amp;
  // left arm swings; right arm holds the lamp out (if there is one)
  P.arms[0].sh.rotation.x = -s * 0.4 * amp;
  P.arms[0].elbow.rotation.x = 0.25;
  if (lampArm) {
    P.arms[1].sh.rotation.x = Math.PI / 2 + lookPitch * 0.9;
    P.arms[1].sh.rotation.z = 0.12;
    P.arms[1].elbow.rotation.x = 0.15;
  } else {
    P.arms[1].sh.rotation.x = s * 0.4 * amp;
    P.arms[1].elbow.rotation.x = 0.25;
  }
  // head turns a bit further than the body
  P.neck.rotation.y = lookYaw;
  P.neck.rotation.x = lookPitch * 0.6;
}

// ---------- the beam: a soft glowing cone ----------
function beamMaterial() {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color('#ffe3b0') }, uOpacity: { value: 0.22 }, uLen: { value: 9 } },
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying float vEdge;
      uniform float uLen;
      void main() {
        vAlong = position.z / uLen;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec3 n = normalize(mat3(modelMatrix) * normal);
        vec3 v = normalize(cameraPosition - wp.xyz);
        vEdge = abs(dot(n, v));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlong;
      varying float vEdge;
      uniform vec3 uColor;
      uniform float uOpacity;
      void main() {
        float a = clamp(vAlong, 0.0, 1.0);
        float fade = (1.0 - a) * (1.0 - a);
        float soft = clamp(vEdge * 1.6, 0.0, 1.0);
        soft *= soft;
        float near = clamp(a * 6.0, 0.0, 1.0);
        gl_FragColor = vec4(uColor * uOpacity * fade * soft * (0.4 + 0.6 * near), 1.0);
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  });
}

export function createKeeperView(scene, { shadows = true } = {}) {
  const P = makePerson({ coat: '#5a5f66', legs: '#34373c', skin: '#c99a7a', cap: true, hat: '#3a3e44', trim: '#1e1f22', longCoat: true, badge: true });
  scene.add(P.root);
  P.root.traverse((o) => {
    if (o.isMesh) o.castShadow = false; // its own lamp mustn't shadow itself
  });
  // the lamp in its right hand
  // (cylinders point along y, which is down the forearm)
  const lamp = new Mesh(new CylinderGeometry(0.035, 0.05, 0.2, 10), mat('#2a2a2a', 0.5));
  lamp.position.set(0, -0.38, 0);
  P.arms[1].elbow.add(lamp);
  const lens = new Mesh(new CylinderGeometry(0.047, 0.047, 0.012, 10), new MeshBasicMaterial({ color: '#fff4dc' }));
  lens.position.set(0, -0.485, 0);
  P.arms[1].elbow.add(lens);

  const SPOT = 70;
  const spot = new SpotLight('#ffe6c0', SPOT, 26, 0.33, 0.45, 1.6);
  spot.castShadow = shadows;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.camera.near = 0.3;
  spot.shadow.camera.far = 26;
  spot.shadow.bias = -0.0006;
  spot.shadow.normalBias = 0.03;
  scene.add(spot);
  scene.add(spot.target);

  const LEN = 9;
  const cone = new ConeGeometry(Math.tan(0.3) * LEN, LEN, 28, 1, true);
  cone.translate(0, -LEN / 2, 0);
  cone.rotateX(-Math.PI / 2);
  const beam = new Mesh(cone, beamMaterial());
  beam.frustumCulled = false;
  beam.renderOrder = 5;
  scene.add(beam);

  const tip = new Vector3();
  const v = { x: 0, y: 0, z: 0, yaw: 0, init: false };
  return {
    P,
    spot,
    beam,
    setShadows(on) {
      spot.castShadow = on;
    },
    // follow the Keeper's sim (or a pose made up by a cutscene)
    update(K, dt) {
      // draw its feet on the step treads, not the smooth ramp
      let y = K.y;
      const r = Math.hypot(K.x, K.z);
      if (r < HOLD.R_OUT && r > HOLD.R_IN) {
        let best = null;
        for (const t of helixTs(K.x, K.z, K.y)) if (best === null || Math.abs(stepY(t) - K.y) < Math.abs(stepY(best) - K.y)) best = t;
        if (best !== null) y = stepY(best);
      }
      if (!v.init || dt === 0) {
        Object.assign(v, { x: K.x, y, z: K.z, yaw: K.yaw, init: true });
      }
      const k = 1 - Math.exp(-dt * 14);
      v.x = K.x;
      v.z = K.z;
      v.y += (y - v.y) * k;
      // the body turns a bit slower than the head
      let dy = K.yaw - v.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      v.yaw += dy * (1 - Math.exp(-dt * 5));
      let head = K.yaw - v.yaw;
      while (head > Math.PI) head -= Math.PI * 2;
      while (head < -Math.PI) head += Math.PI * 2;
      head = Math.max(-0.9, Math.min(0.9, head));
      P.root.position.set(v.x, v.y, v.z);
      P.root.rotation.y = v.yaw;
      posePerson(P, dt, K.moving ? K.speed || 1.5 : 0, head, K.pitch, true);
      P.arms[1].sh.rotation.y = head * 0.9;
      // lamp: from the hand, along where the Keeper is looking
      P.root.updateMatrixWorld(true);
      lens.getWorldPosition(tip);
      const d = lookDir(K);
      spot.position.copy(tip);
      spot.target.position.set(tip.x + d.x * 10, tip.y + d.y * 10, tip.z + d.z * 10);
      spot.target.updateMatrixWorld();
      beam.position.copy(tip);
      beam.lookAt(tip.x + d.x, tip.y + d.y, tip.z + d.z);
    },
    setVisible(on) {
      // the light stays in the scene (turning lights on/off rebuilds every shader = a hitch)
      P.root.visible = on;
      spot.intensity = on ? SPOT : 0;
      beam.visible = on;
    },
    setAlarm(k) {
      // the beam goes a little redder when it has spotted you
      beam.material.uniforms.uColor.value.setRGB(1, 0.89 - k * 0.35, 0.69 - k * 0.45);
      spot.color.setRGB(1, 0.9 - k * 0.3, 0.75 - k * 0.4);
    },
  };
}

export function createDadView(scene) {
  const P = makePerson({ coat: '#8a5a2b', legs: '#6e4a26', skin: '#c08a68', hair: '#3a2a1c', trim: '#2a2016' });
  scene.add(P.root);
  // a little hand lantern, so you can see Dad's face in the dark
  // (the light stays in the scene at 0 when he's gone: no shader recompiles)
  const lantern = new Group();
  lantern.position.set(0, -0.44, 0.03);
  lantern.add(new Mesh(new CylinderGeometry(0.045, 0.055, 0.03, 8), mat('#2e241a', 0.6)));
  const glass = new Mesh(new CylinderGeometry(0.04, 0.04, 0.09, 8), new MeshBasicMaterial({ color: '#ffd08a' }));
  glass.position.y = -0.06;
  lantern.add(glass);
  const base = new Mesh(new CylinderGeometry(0.055, 0.05, 0.03, 8), mat('#2e241a', 0.6));
  base.position.y = -0.12;
  lantern.add(base);
  P.arms[0].elbow.add(lantern);
  const light = new PointLight('#ffb468', 0, 5.5, 2);
  light.position.set(0, -0.5, 0.12);
  P.arms[0].elbow.add(light);
  const v = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, lookYaw: 0, lookPitch: 0, bend: 0 };
  let t = 0;
  return {
    P,
    v,
    update(dt) {
      t += dt;
      light.intensity = P.root.visible ? 3.2 * (0.93 + 0.07 * Math.sin(t * 17) * Math.sin(t * 5.3)) : 0;
      P.root.position.set(v.x, v.y, v.z);
      P.root.rotation.y = v.yaw;
      posePerson(P, dt, v.speed, v.lookYaw, v.lookPitch, false);
      P.body.rotation.x = -v.bend;
    },
    setVisible(on) {
      P.root.visible = on;
      if (!on) light.intensity = 0;
    },
  };
}

void Object3D;
