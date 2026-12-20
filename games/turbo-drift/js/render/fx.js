// =============================================================
//  FX — tyre smoke, skid marks and sparks (all pooled, no garbage)
// =============================================================
//  • smoke:  ONE Points; puffs grow, drift up and fade
//  • skids:  ONE mesh of quads in a ring buffer (oldest marks get
//            overwritten); each wheel draws a strip while it slides
//  • sparks: ONE Points (additive); bounce off the ground and die fast
//  Buffers updated every frame use BufferAttribute (no copy).
// =============================================================

import {
  BufferGeometry, BufferAttribute, Points, ShaderMaterial, Mesh, MeshBasicMaterial, AdditiveBlending, NormalBlending,
  Color, DynamicDrawUsage,
} from 'three';
import { TUNING } from '../core/car.js';

const T = TUNING;

function pointsMaterial({ additive, color }) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? AdditiveBlending : NormalBlending,
    uniforms: { uColor: { value: new Color(color) }, uScale: { value: 400 } },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      varying float vAlpha;
      uniform float uScale;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(aSize * uScale / max(0.5, -mv.z), uScale * 0.45);
        vAlpha = aAlpha;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = length(d) * 2.0;
        float a = clamp(1.0 - r, 0.0, 1.0);
        a = a * a * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function pool(n, material) {
  const pos = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const alpha = new Float32Array(n);
  const g = new BufferGeometry();
  const pa = new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage);
  const sa = new BufferAttribute(size, 1).setUsage(DynamicDrawUsage);
  const aa = new BufferAttribute(alpha, 1).setUsage(DynamicDrawUsage);
  g.setAttribute('position', pa);
  g.setAttribute('aSize', sa);
  g.setAttribute('aAlpha', aa);
  const pts = new Points(g, material);
  pts.frustumCulled = false;
  const P = Array.from({ length: n }, () => ({ life: 0, max: 1, g: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 0, s1: 0, a: 0 }));
  let next = 0;
  let lim = n; // how many of the pool are used (particle quality)
  return {
    pts,
    setLimit(m) {
      lim = Math.max(1, Math.min(n, m));
      if (next >= lim) next = 0;
    },
    spawn(o) {
      const p = P[next];
      next = (next + 1) % lim;
      Object.assign(p, o);
      p.g = GROUND.fn ? GROUND.fn(p.x, p.z) : 0; // (the mountain: particles ride on the road's height where they were born)
      p.life = p.max;
    },
    update(dt, fn) {
      for (let i = 0; i < n; i++) {
        const p = P[i];
        if (p.life <= 0) {
          alpha[i] = 0;
          continue;
        }
        p.life -= dt;
        fn(p, dt);
        const k = 1 - Math.max(0, p.life) / p.max; // 0 → 1 over its life
        pos[i * 3] = p.x;
        pos[i * 3 + 1] = p.y + p.g;
        pos[i * 3 + 2] = p.z;
        size[i] = p.s0 + (p.s1 - p.s0) * k;
        alpha[i] = p.a * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);
      }
      pa.needsUpdate = sa.needsUpdate = aa.needsUpdate = true;
    },
    clear() {
      for (const p of P) p.life = 0;
    },
    alive: () => P.reduce((n, p) => n + (p.life > 0), 0),
  };
}

// the ground under the effects (set by main.js on the mountain; null = the flat city)
const GROUND = { fn: null };
export function createFx(scene, startQuality = 'medium') {
  let quality = startQuality;
  const smoke = pool(520, pointsMaterial({ additive: false, color: '#cbc4ea' }));
  const sparks = pool(220, pointsMaterial({ additive: true, color: '#ffc46b' }));
  // wet-road spray: a fine mist kicked up behind the tyres
  const spray = pool(420, pointsMaterial({ additive: false, color: '#aab2cc' }));
  smoke.pts.renderOrder = 2;
  spray.pts.renderOrder = 2;
  sparks.pts.renderOrder = 3;
  scene.add(smoke.pts, spray.pts, sparks.pts);
  let wet = 1;
  const baseSmoke = new Color('#cbc4ea');
  const baseSpray = new Color('#aab2cc');
  const daySmoke = new Color('#e4e2de'); // in the sun, tyre smoke is a bright warm white
  let day = false;

  // ---- skid marks ----
  const QUADS = 2400;
  const skPos = new Float32Array(QUADS * 6 * 3);
  const skA = new BufferAttribute(skPos, 3).setUsage(DynamicDrawUsage);
  const skGeo = new BufferGeometry();
  skGeo.setAttribute('position', skA);
  const skids = new Mesh(skGeo, new MeshBasicMaterial({ color: '#020205', transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  skids.frustumCulled = false;
  skids.renderOrder = 1;
  scene.add(skids);
  let qNext = 0;
  let dirtyFrom = Infinity;
  let dirtyTo = -1;
  const W = 0.2;
  function quad(ax, az, bx, bz) {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * W * 0.5;
    const nz = (dx / len) * W * 0.5;
    const y = 0.012 + (GROUND.fn ? GROUND.fn(ax, az) : 0);
    const yb = 0.012 + (GROUND.fn ? GROUND.fn(bx, bz) : 0); // (the far end sits on its own road height)
    const o = qNext * 18;
    // two triangles, wound to face up
    const v = [ax + nx, y, az + nz, bx + nx, yb, bz + nz, bx - nx, yb, bz - nz, ax + nx, y, az + nz, bx - nx, yb, bz - nz, ax - nx, y, az - nz];
    skPos.set(v, o);
    dirtyFrom = Math.min(dirtyFrom, qNext);
    dirtyTo = Math.max(dirtyTo, qNext);
    qNext = (qNext + 1) % QUADS;
    if (qNext === 0) {
      dirtyFrom = 0;
      dirtyTo = QUADS - 1;
    }
  }
  // the 4 contact patches (car local: x = left, z = forward)
  // (from the vehicle being driven: rebuilt when you swap cars)
  let WHEELS = [];
  let wheelsFor = null;
  const fitWheels = (V) => {
    if (V === wheelsFor) return;
    wheelsFor = V;
    const x = V.halfW - (V.wheelR > 0.42 ? 0.23 : 0.16);
    WHEELS = [
      [x, -V.b, true],
      [-x, -V.b, true],
      [x, V.a, false],
      [-x, V.a, false],
    ];
  };
  fitWheels(T);
  let last = WHEELS.map(() => ({ on: false, x: 0, z: 0 }));
  let smokeAcc = 0;
  let sprayAcc = 0;
  let puddleAcc = 0;
  const PUD = [2, 3, 0, 1]; // WHEELS order (rear-left, rear-right, front-left, front-right) → c.surf.pud (FL, FR, RL, RR)

  // more than one car (a battle rival): each keeps its own skid / smoke state, swapped in here
  const saved = new Map();
  let cur = 0;
  function swap(who) {
    saved.set(cur, { WHEELS, wheelsFor, last, smokeAcc, sprayAcc, puddleAcc });
    const st = saved.get(who) || { WHEELS: [], wheelsFor: null, last: [0, 1, 2, 3].map(() => ({ on: false, x: 0, z: 0 })), smokeAcc: 0, sprayAcc: 0, puddleAcc: 0 };
    ({ WHEELS, wheelsFor, last, smokeAcc, sprayAcc, puddleAcc } = st);
    cur = who;
  }
  function update(c, pose, dt, contact, who = 0) {
    if (who !== cur) swap(who);
    fitWheels(c.T || T);
    const sh = Math.sin(pose.h);
    const chh = Math.cos(pose.h);
    // local (lx = left, lz = forward) → world
    const W2 = (lx, lz) => [pose.x + chh * lx + sh * lz, pose.z - sh * lx + chh * lz];
    const rear = c.slipR;
    const front = c.slipF;
    const smokeK = Math.min(1, Math.max(0, (rear - 3.5) / 9));
    // skid marks
    for (let i = 0; i < 4; i++) {
      const [lx, lz, isRear] = WHEELS[i];
      const s = isRear ? rear : front;
      const on = c.speed > 2 && s > (isRear ? 3.2 : 4.5);
      const [wx, wz] = W2(lx, lz);
      const L = last[i];
      if (on && L.on) {
        const d = Math.hypot(wx - L.x, wz - L.z);
        if (d > 0.35 && d < 3) {
          quad(L.x, L.z, wx, wz);
          L.x = wx;
          L.z = wz;
        } else if (d >= 3) {
          L.x = wx;
          L.z = wz;
        }
      } else if (on) {
        L.x = wx;
        L.z = wz;
      }
      L.on = on;
    }
    if (dirtyTo >= 0) {
      skA.clearUpdateRanges();
      skA.addUpdateRange(dirtyFrom * 18, (dirtyTo - dirtyFrom + 1) * 18);
      skA.needsUpdate = true;
      dirtyFrom = Infinity;
      dirtyTo = -1;
    }
    // smoke from the rear tyres (more when sliding harder)
    smokeAcc += dt * smokeK * (quality === 'low' ? 26 : 60);
    while (smokeAcc >= 1) {
      smokeAcc -= 1;
      const side = Math.random() < 0.5 ? 0 : 1;
      const [lx, lz] = WHEELS[side];
      const [wx, wz] = W2(lx + (Math.random() - 0.5) * 0.3, lz - 0.2);
      smoke.spawn({
        x: wx,
        y: 0.25,
        z: wz,
        vx: c.vx * 0.25 + (Math.random() - 0.5) * 1.6,
        vy: 0.5 + Math.random() * 0.7,
        vz: c.vz * 0.25 + (Math.random() - 0.5) * 1.6,
        max: 1.6 + Math.random() * 1.2,
        s0: 0.9,
        s1: 4 + Math.random() * 2.5,
        a: 0.22 + smokeK * 0.25,
      });
    }
    // spray: more the faster you go (and the wetter the road)
    sprayAcc += dt * wet * Math.max(0, c.speed - 4) * (quality === 'low' ? 1.2 : 2.6);
    while (sprayAcc >= 1) {
      sprayAcc -= 1;
      const k = Math.floor(Math.random() * 4);
      const [lx, lz, isRear] = WHEELS[k];
      if (!isRear && Math.random() < 0.5) continue;
      const [wx, wz] = W2(lx * 1.08, lz - 0.45);
      const sp = Math.min(1, c.speed / 40);
      spray.spawn({
        x: wx,
        y: 0.15,
        z: wz,
        vx: c.vx * 0.45 + (Math.random() - 0.5) * 2 + Math.sign(lx) * chh * 0.8,
        vy: 0.6 + Math.random() * 1.4 * sp,
        vz: c.vz * 0.45 + (Math.random() - 0.5) * 2 - Math.sign(lx) * sh * 0.8,
        max: 0.45 + Math.random() * 0.5,
        s0: 0.35,
        s1: 1.6 + sp * 1.8,
        a: 0.1 + sp * 0.12,
      });
    }
    // puddles: a tyre through standing water throws up a sheet of it (the same puddles the physics feels)
    const P = c.surf?.pud;
    const inWater = P ? P[0] + P[1] + P[2] + P[3] : 0;
    if (inWater > 0.2 && c.speed > 5) {
      puddleAcc += dt * inWater * Math.min(1.5, c.speed / 25) * (quality === 'low' ? 18 : 40);
      let tries = 8;
      while (puddleAcc >= 1 && tries-- > 0) {
        puddleAcc -= 1;
        const k = Math.floor(Math.random() * 4);
        if (P[PUD[k]] < 0.3) continue;
        const [lx, lz] = WHEELS[k];
        const [wx, wz] = W2(lx * 1.12, lz - 0.3);
        const sp = Math.min(1.4, c.speed / 30);
        const out = 1.5 + Math.random() * 2.5 * sp; // flung out sideways from the tyre
        spray.spawn({
          x: wx,
          y: 0.12,
          z: wz,
          vx: c.vx * 0.35 + Math.sign(lx) * chh * out + (Math.random() - 0.5) * 1.5,
          vy: 1.4 + Math.random() * 2.6 * sp,
          vz: c.vz * 0.35 - Math.sign(lx) * sh * out + (Math.random() - 0.5) * 1.5,
          max: 0.5 + Math.random() * 0.45,
          s0: 0.5,
          s1: 1.8 + sp * 1.6,
          a: 0.2 + sp * 0.14,
        });
      }
      if (puddleAcc > 4) puddleAcc = 4;
    }
    // sparks from wall scrapes / hits
    // a scrape sprays a steady stream; a crash throws one big burst
    const stream = contact.scrape > 2.5 ? Math.min(10, contact.scrape * 0.35 * (dt * 60)) : 0;
    const burst = contact.impact > 2.5 ? Math.min(60, contact.impact * 2) : 0;
    const hit = Math.max(contact.scrape, contact.impact);
    if (stream + burst >= 1) {
      const n = Math.floor(stream + burst);
      const fast = Math.min(1.6, 0.6 + hit / 25);
      for (let k = 0; k < n; k++) {
        sparks.spawn({
          x: contact.x,
          y: 0.35 + Math.random() * 0.4,
          z: contact.z,
          vx: (contact.nx * (2 + Math.random() * 5) + (Math.random() - 0.5) * 6) * fast + c.vx * 0.6,
          vy: (1.5 + Math.random() * 4.5) * fast,
          vz: (contact.nz * (2 + Math.random() * 5) + (Math.random() - 0.5) * 6) * fast + c.vz * 0.6,
          max: 0.3 + Math.random() * 0.45,
          s0: 0.32,
          s1: 0.08,
          a: 1,
        });
      }
    }
    smoke.update(dt, (p, d) => {
      p.x += p.vx * d;
      p.y += p.vy * d;
      p.z += p.vz * d;
      const k = Math.exp(-d * 1.6);
      p.vx *= k;
      p.vz *= k;
      p.vy *= Math.exp(-d * 0.6);
    });
    spray.update(dt, (p, d) => {
      p.x += p.vx * d;
      p.y = Math.max(0.05, p.y + p.vy * d);
      p.z += p.vz * d;
      const k = Math.exp(-d * 3);
      p.vx *= k;
      p.vz *= k;
      p.vy -= 3 * d;
    });
    sparks.update(dt, (p, d) => {
      p.vy -= 18 * d;
      p.x += p.vx * d;
      p.y += p.vy * d;
      p.z += p.vz * d;
      if (p.y < 0.03) {
        p.y = 0.03;
        p.vy *= -0.4;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
    });
  }

  function clear() {
    smoke.clear();
    spray.clear();
    sparks.clear();
    skPos.fill(0);
    skA.clearUpdateRanges();
    skA.needsUpdate = true;
    for (const L of last) L.on = false;
    for (const st of saved.values()) for (const L of st.last) L.on = false;
  }

  function setScale(h) {
    // point sizes are in "pixels at 1 m" → follow the canvas height
    smoke.pts.material.uniforms.uScale.value = h * 0.5;
    spray.pts.material.uniforms.uScale.value = h * 0.5;
    sparks.pts.material.uniforms.uScale.value = h * 0.5;
  }

  // the street light around the car tints the smoke + spray; w = how wet the road is
  function setLight(rgb, w = 1) {
    wet = w;
    if (day) {
      smoke.pts.material.uniforms.uColor.value.copy(daySmoke).multiplyScalar(0.55 + 0.75 * (rgb[0] ?? 1));
      return;
    }
    const L = Math.min(1.6, 0.35 + (rgb[0] + rgb[1] + rgb[2]) * 0.25);
    smoke.pts.material.uniforms.uColor.value.copy(baseSmoke).multiplyScalar(L);
    spray.pts.material.uniforms.uColor.value.copy(baseSpray).multiplyScalar(L);
  }

  // particle quality: how much of each pool is used + how fast smoke spawns
  function setQuality(q) {
    quality = q;
    smoke.setLimit(q === 'low' ? 160 : q === 'high' ? 520 : 340);
    spray.setLimit(q === 'low' ? 120 : q === 'high' ? 420 : 260);
  }
  setQuality(quality);
  // by day setLight([k]) takes k = how sunny it is where the car is (1 sun, 0 shade)
  function setDay(on) {
    day = !!on;
  }
  return { update, clear, setScale, setLight, setQuality, setDay, setGround: (fn) => (GROUND.fn = fn), noMirror: [smoke.pts, spray.pts, skids], pointSizes: [sparks.pts.material.uniforms.uScale], stats: () => ({ smoke: smoke.alive(), spray: spray.alive(), sparks: sparks.alive() }) };
}
