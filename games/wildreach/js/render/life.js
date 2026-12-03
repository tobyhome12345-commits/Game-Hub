// =============================================================
//  LIFE — birds, butterflies and pollen, so the world feels alive
// =============================================================
//  - Birds: little flocks circling high over the land, flapping
//    then gliding (wings flap in a tiny shader).
//  - Butterflies: flutter over the meadows around you, hopping
//    from spot to spot. They only live where it's open and grassy.
//  - Pollen: tiny specks drifting in the sunlight around you.
//  All of it is decoration: nothing here touches the game's physics.
// =============================================================

import {
  Group, InstancedMesh, BufferGeometry, Float32BufferAttribute, InstancedBufferAttribute, MeshLambertMaterial,
  ShaderMaterial, Points, Matrix4, Quaternion, Euler, Vector3, Color, DynamicDrawUsage, DoubleSide, AdditiveBlending,
} from 'three';
import { groundHeight, forestDensity, START, SEA } from '../core/terrain.js';
import { hash2 } from '../core/noise.js';

// wings flap by turning around the body's long axis; aWing = how far out along the wing (0 = body)
function flapMaterial(u, speed, lift, extra = {}) {
  const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, ...extra });
  m.onBeforeCompile = (s) => {
    s.uniforms.time = u.time;
    s.vertexShader = s.vertexShader
      .replace('void main() {', 'attribute float aWing;\nattribute float aFlap;\nuniform float time;\nvoid main() {')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float ph = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.23;
          float ang = (sin(time * ${speed.toFixed(1)} + ph) * aFlap + ${lift.toFixed(2)}) * step(0.001, aWing);
          float side = sign(transformed.x);
          float r = abs(transformed.x);
          transformed.x = side * r * cos(ang);
          transformed.y += r * sin(ang);
        }`,
      );
  };
  m.customProgramCacheKey = () => `wr-flap-${speed}-${lift}`;
  return m;
}

// a little bird: body + tail + two long wings (x = sideways, z = forward)
function birdGeometry() {
  const P = [];
  const W = [];
  const col = [];
  const dark = new Color('#3a3530');
  const belly = new Color('#8a7a68');
  const tri = (a, b, c, cc) => {
    P.push(...a, ...b, ...c);
    W.push(Math.abs(a[0]) > 0.06 ? 1 : 0, Math.abs(b[0]) > 0.06 ? 1 : 0, Math.abs(c[0]) > 0.06 ? 1 : 0);
    for (let k = 0; k < 3; k++) col.push(cc.r, cc.g, cc.b);
  };
  // body (a stretched diamond)
  const nose = [0, 0, 0.3];
  const tail = [0, 0.01, -0.24];
  const L = [-0.06, 0, 0];
  const R = [0.06, 0, 0];
  const T = [0, 0.05, 0.02];
  const B = [0, -0.05, 0.02];
  tri(nose, L, T, dark); tri(nose, T, R, dark); tri(nose, B, L, belly); tri(nose, R, B, belly);
  tri(tail, T, L, dark); tri(tail, R, T, dark); tri(tail, L, B, belly); tri(tail, B, R, belly);
  // tail fan
  tri([0, 0.01, -0.2], [-0.08, 0.01, -0.36], [0.08, 0.01, -0.36], dark);
  // wings: swept back a little, pointed tips
  for (const s of [-1, 1]) {
    tri([s * 0.05, 0.01, 0.1], [s * 0.05, 0.01, -0.06], [s * 0.36, 0.01, 0.0], dark);
    tri([s * 0.36, 0.01, 0.0], [s * 0.05, 0.01, -0.06], [s * 0.58, 0.01, -0.12], dark);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(P, 3));
  g.setAttribute('aWing', new Float32BufferAttribute(W, 1));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// a butterfly: 2 forewings + 2 hindwings, white so the instance colour tints them; dark edges + body
function butterflyGeometry() {
  const P = [];
  const W = [];
  const col = [];
  const white = new Color(1, 1, 1);
  const edge = new Color('#2a2420');
  const tri = (a, b, c, ca, cb, cc) => {
    P.push(...a, ...b, ...c);
    for (const p of [a, b, c]) W.push(Math.abs(p[0]) > 0.004 ? 1 : 0);
    for (const k of [ca, cb, cc]) col.push(k.r, k.g, k.b);
  };
  for (const s of [-1, 1]) {
    // forewing
    tri([s * 0.004, 0, 0.01], [s * 0.07, 0, 0.055], [s * 0.085, 0, 0.0], white, edge, edge);
    tri([s * 0.004, 0, 0.01], [s * 0.085, 0, 0.0], [s * 0.004, 0, -0.005], white, edge, white);
    // hindwing
    tri([s * 0.004, 0, -0.005], [s * 0.06, 0, -0.02], [s * 0.035, 0, -0.06], white, white, edge);
  }
  // body
  tri([0, 0.004, 0.03], [-0.004, 0, -0.04], [0.004, 0, -0.04], edge, edge, edge);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(P, 3));
  g.setAttribute('aWing', new Float32BufferAttribute(W, 1));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

const BUTTERFLY_COLS = ['#f59a2a', '#f4d23c', '#f6f2e6', '#6fa8ef', '#e86f9e', '#f59a2a'].map((h) => new Color(h));

export function createLife() {
  const group = new Group();
  group.name = 'life';
  const u = { time: { value: 0 }, focus: { value: new Vector3() } };
  const mtx = new Matrix4();
  const quat = new Quaternion();
  const eul = new Euler(0, 0, 0, 'YXZ');
  const vp = new Vector3();
  const one = new Vector3(1, 1, 1);

  // ---------- birds ----------
  const FLOCKS = 4;
  const PER = 6;
  const NB = FLOCKS * PER;
  const birdGeo = birdGeometry();
  const birdFlap = new InstancedBufferAttribute(new Float32Array(NB).fill(0.9), 1);
  birdFlap.setUsage(DynamicDrawUsage);
  birdGeo.setAttribute('aFlap', birdFlap);
  const birds = new InstancedMesh(birdGeo, flapMaterial(u, 11, 0.05), NB);
  birds.frustumCulled = false;
  birds.instanceMatrix.setUsage(DynamicDrawUsage);
  group.add(birds);
  // each flock circles its own spot over Hearthmeadow
  const flocks = [];
  for (let f = 0; f < FLOCKS; f++) {
    const a = f * 1.7 + 0.4;
    const cx = START.x + Math.cos(a) * (90 + 60 * f);
    const cz = START.z - 40 + Math.sin(a) * (70 + 40 * f);
    flocks.push({
      cx, cz, r: 35 + 18 * hash2(f, 1, 900), speed: (0.09 + 0.05 * hash2(f, 2, 900)) * (f % 2 ? 1 : -1),
      h: 32 + 18 * hash2(f, 3, 900), phase: f * 2.1,
      birds: Array.from({ length: PER }, (_, i) => ({ ox: (hash2(f, i, 901) - 0.5) * 9, oy: (hash2(f, i, 902) - 0.5) * 4, oz: (hash2(f, i, 903) - 0.5) * 9, glide: 0 })),
    });
  }

  // ---------- butterflies ----------
  const NF = 26;
  const flyGeo = butterflyGeometry();
  flyGeo.setAttribute('aFlap', new InstancedBufferAttribute(new Float32Array(NF).fill(0.75), 1));
  const flies = new InstancedMesh(flyGeo, flapMaterial(u, 26, 0.55), NF);
  flies.frustumCulled = false;
  flies.instanceMatrix.setUsage(DynamicDrawUsage);
  for (let i = 0; i < NF; i++) flies.setColorAt(i, BUTTERFLY_COLS[i % BUTTERFLY_COLS.length]);
  group.add(flies);
  const fly = Array.from({ length: NF }, (_, i) => ({ x: 0, y: -999, z: 0, tx: 0, tz: 0, home: null, seed: i * 7.3, hop: 0 }));
  let flySpawn = 0;
  // a good butterfly spot: open, grassy, not in the sea
  function findSpot(focus, i) {
    for (let k = 0; k < 6; k++) {
      flySpawn++;
      const a = hash2(flySpawn, i, 910) * Math.PI * 2;
      const r = 6 + 22 * Math.sqrt(hash2(flySpawn, i, 911));
      const x = focus.x + Math.cos(a) * r;
      const z = focus.z + Math.sin(a) * r;
      const g = groundHeight(x, z);
      if (g > SEA + 1.5 && g < 160 && forestDensity(x, z) < 0.5) return { x, z, g };
    }
    return null;
  }

  // ---------- pollen ----------
  const NP = 420;
  const pp = new Float32Array(NP * 3);
  const ps = new Float32Array(NP);
  for (let i = 0; i < NP; i++) {
    pp[i * 3] = (hash2(i, 1, 920) - 0.5) * 50;
    pp[i * 3 + 1] = hash2(i, 2, 920) * 9 - 1.5;
    pp[i * 3 + 2] = (hash2(i, 3, 920) - 0.5) * 50;
    ps[i] = hash2(i, 4, 920);
  }
  const pg = new BufferGeometry();
  pg.setAttribute('position', new Float32BufferAttribute(pp, 3));
  pg.setAttribute('aSeed', new Float32BufferAttribute(ps, 1));
  const pollenMat = new ShaderMaterial({
    uniforms: { time: u.time, focus: u.focus, scale: { value: 600 } },
    vertexShader: `
      attribute float aSeed;
      uniform float time;
      uniform vec3 focus;
      uniform float scale;
      varying float vA;
      void main() {
        // drift with the breeze, then wrap around the player so there are always some nearby
        vec3 p = position + vec3(time * 0.35, sin(time * 0.6 + aSeed * 20.0) * 0.35, time * 0.18);
        p.x += sin(time * 0.9 + aSeed * 31.0) * 0.4;
        vec3 rel = vec3(mod(p.x - focus.x + 25.0, 50.0) - 25.0, p.y, mod(p.z - focus.z + 25.0, 50.0) - 25.0);
        vec3 w = vec3(focus.x + rel.x, focus.y + rel.y, focus.z + rel.z);
        float edge = 1.0 - smoothstep(16.0, 25.0, length(rel.xz));
        vA = edge * (0.45 + 0.55 * sin(time * 2.3 + aSeed * 50.0) * sin(time * 1.7 + aSeed * 13.0));
        vec4 mv = modelViewMatrix * vec4(w, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(0.06 * scale / -mv.z, 1.0, 6.0);
      }`,
    fragmentShader: `
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - smoothstep(0.0, 1.0, r)) * max(vA, 0.0);
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.75) * a * 0.9, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const pollen = new Points(pg, pollenMat);
  pollen.frustumCulled = false;
  group.add(pollen);

  let q = { grass: 1 };

  return {
    group,
    // for tests: where the flocks and butterflies are
    debug: () => ({ birds: Array.from({ length: NB }, (_, i) => { birds.getMatrixAt(i, mtx); return new Vector3().setFromMatrixPosition(mtx); }), flies: fly.slice(0, flies.count).filter((b) => b.y > -900) }),
    setQuality(qq) {
      q = qq;
      pollen.visible = qq.grass > 0;
      flies.count = qq.grass > 0 ? NF : 12;
    },
    // focus = the hero (or the camera on the title screen)
    update(dt, time, focus, viewHeight) {
      u.time.value = time;
      u.focus.value.set(focus.x, focus.y, focus.z);
      pollenMat.uniforms.scale.value = viewHeight * 0.9;

      // birds: circle, bob, and take turns gliding
      let n = 0;
      for (const f of flocks) {
        const a = time * f.speed + f.phase;
        const baseY = Math.max(groundHeight(f.cx, f.cz), SEA) + f.h;
        for (const b of f.birds) {
          const aa = a + b.ox * 0.012;
          const x = f.cx + Math.cos(aa) * (f.r + b.oz);
          const z = f.cz + Math.sin(aa) * (f.r + b.oz);
          const y = baseY + b.oy + Math.sin(time * 0.7 + b.ox) * 1.5;
          // flying along the circle: heading = tangent
          const hx = -Math.sin(aa) * Math.sign(f.speed);
          const hz = Math.cos(aa) * Math.sign(f.speed);
          const yaw = Math.atan2(hx, hz);
          const bank = -0.35 * Math.sign(f.speed);
          vp.set(x, y, z);
          quat.setFromEuler(eul.set(0, yaw, bank));
          mtx.compose(vp, quat, one.set(1.6, 1.6, 1.6));
          birds.setMatrixAt(n, mtx);
          // glide for a while, then flap again
          const g = Math.sin(time * 0.35 + b.ox * 0.7 + b.oz);
          birdFlap.array[n] = g > 0.35 ? 0.06 : 0.9;
          n++;
        }
      }
      birds.instanceMatrix.needsUpdate = true;
      birdFlap.needsUpdate = true;

      // butterflies: flutter toward a target, hop to a new one now and then
      const count = flies.count;
      for (let i = 0; i < count; i++) {
        const b = fly[i];
        const far = Math.hypot(b.x - focus.x, b.z - focus.z) > 34;
        if (b.y < -900 || far) {
          const s = findSpot(focus, i);
          if (!s) {
            mtx.makeScale(0, 0, 0);
            flies.setMatrixAt(i, mtx);
            b.y = -999;
            continue;
          }
          b.x = s.x;
          b.z = s.z;
          b.y = s.g + 0.4;
          b.tx = s.x;
          b.tz = s.z;
          b.hop = 0;
        }
        b.hop -= dt;
        if (b.hop <= 0) {
          b.hop = 1.5 + 3 * hash2(i, Math.floor(time), 930);
          const a = hash2(i, Math.floor(time * 3), 931) * Math.PI * 2;
          b.tx = b.x + Math.cos(a) * 2.5;
          b.tz = b.z + Math.sin(a) * 2.5;
        }
        const dx = b.tx - b.x;
        const dz = b.tz - b.z;
        const d = Math.hypot(dx, dz) || 1;
        const sp = Math.min(1.6, d) * dt;
        b.x += (dx / d) * sp + Math.sin(time * 3.1 + b.seed) * 0.6 * dt;
        b.z += (dz / d) * sp + Math.cos(time * 2.7 + b.seed) * 0.6 * dt;
        const g = groundHeight(b.x, b.z);
        const want = g + 0.45 + 0.35 * Math.sin(time * 1.9 + b.seed) + 0.12 * Math.sin(time * 9 + b.seed);
        b.y += (want - b.y) * Math.min(1, dt * 3);
        vp.set(b.x, b.y, b.z);
        quat.setFromEuler(eul.set(0.25 * Math.sin(time * 6 + b.seed), Math.atan2(dx, dz), 0));
        mtx.compose(vp, quat, one.set(1.5, 1.5, 1.5));
        flies.setMatrixAt(i, mtx);
      }
      flies.instanceMatrix.needsUpdate = true;
    },
  };
}
