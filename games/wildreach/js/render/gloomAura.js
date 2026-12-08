// =============================================================
//  GLOOM AURA — what a guarded camp looks like round its creatures
// =============================================================
//  Each camp with a Sky Shard gets:
//   - a dark stain on the ground with faint glowing violet veins
//     (built on the SAME 1 m grid as the ground, lifted 3 cm, so it
//     hugs every bump; one mesh per camp)
//   - purple mist puffs drifting low + motes floating up (ONE Points
//     cloud for every camp)
//  Taking the shard clears the camp: the stain and mist fade out, the
//  motes turn gold and rise, and a ring of wildflowers pops up (they
//  stay for good: a cleared camp is a little meadow).
// =============================================================

import {
  Group, BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, ShaderMaterial, Points, InstancedMesh, Object3D, NormalBlending, DoubleSide, UniformsLib,
  UniformsUtils, Color,
} from 'three';
import { groundHeight, groundNormal, smoothNormal } from '../core/terrain.js';
import { walkArea } from '../core/creatures.js';
import { flowers } from './models.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const hash = (x, z, s) => {
  const h = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453;
  return h - Math.floor(h);
};
const MAXC = 8;
const STAIN = new Color('#120720'); // (Color() of a hex is already linear)
const _n = { x: 0, y: 1, z: 0 };

// where a camp's gloom lies: the ground its guards (and the shard) can walk to, near them
function campCells(world, camp) {
  const seeds = camp.guards.map((g) => g.patrol[0]);
  if (camp.seal) seeds.push(camp.seal);
  const cells = new Map();
  for (const s of seeds) {
    for (const c of walkArea(world, s.x, s.z, 17, 0.5, false).cells) {
      const k = `${c.x},${c.z}`;
      if (!cells.has(k)) cells.set(k, { x: c.x, z: c.z });
    }
  }
  // how far each cell is from the edge of the area (a cliff, the shore): fades out there
  let ring = [...cells.values()].filter((c) => !cells.has(`${c.x + 1},${c.z}`) || !cells.has(`${c.x - 1},${c.z}`) || !cells.has(`${c.x},${c.z + 1}`) || !cells.has(`${c.x},${c.z - 1}`));
  for (const c of ring) c.edge = 0;
  for (let e = 1; e <= 3; e++) {
    const next = [];
    for (const c of ring) {
      for (const k of [`${c.x + 1},${c.z}`, `${c.x - 1},${c.z}`, `${c.x},${c.z + 1}`, `${c.x},${c.z - 1}`]) {
        const o = cells.get(k);
        if (o && o.edge === undefined) {
          o.edge = e;
          next.push(o);
        }
      }
    }
    ring = next;
  }
  // (as a straight-line distance, so the fade has no stair steps along a slanting shore)
  const edge0 = [...cells.values()].filter((c) => c.edge === 0);
  for (const c of cells.values()) {
    if (c.edge === undefined) continue;
    let e = 4;
    for (const o of edge0) if (Math.abs(o.x - c.x) < 4 && Math.abs(o.z - c.z) < 4) e = Math.min(e, Math.hypot(o.x - c.x, o.z - c.z));
    c.edge = e;
  }
  // how strong the gloom is: full near the guards' ground, gone ~16 m out, at the edges and on
  // steep banks (it pools on flat ground; a stain on a steep bank would show the grid's triangles)
  for (const c of cells.values()) {
    let d = Infinity;
    for (const s of seeds) d = Math.min(d, Math.hypot(c.x - s.x, c.z - s.z));
    smoothNormal(c.x, c.z, 1, _n);
    c.k = (1 - smooth(6, 16, d)) * (0.7 + 0.3 * hash(c.x, c.z, 3)) * smooth(-1.2, 2.2, c.edge ?? 4) * smooth(0.8, 0.93, _n.y);
  }
  return { cells, seeds };
}

// the stain: two triangles per grid square, split like the ground's own (0,0)-(1,1)
function stainMesh(cells) {
  const index = new Map();
  const pos = [];
  const col = [];
  for (const c of cells.values()) {
    index.set(`${c.x},${c.z}`, pos.length / 3);
    pos.push(c.x, groundHeight(c.x, c.z) + 0.03, c.z);
    col.push(STAIN.r, STAIN.g, STAIN.b, 0.62 * c.k);
  }
  const idx = [];
  for (const c of cells.values()) {
    const a = index.get(`${c.x},${c.z}`);
    const b = index.get(`${c.x + 1},${c.z}`);
    const d = index.get(`${c.x + 1},${c.z + 1}`);
    const e = index.get(`${c.x},${c.z + 1}`);
    if (b === undefined || d === undefined || e === undefined) continue;
    if (Math.max(col[a * 4 + 3], col[b * 4 + 3], col[d * 4 + 3], col[e * 4 + 3]) < 0.01) continue;
    idx.push(a, d, b, a, e, d);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 4));
  geo.setIndex(new Uint32BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  const u = { uTime: { value: 0 }, uClear: { value: 0 } };
  const mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vW; uniform float uTime; uniform float uClear;
        float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gn(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(gh(i), gh(i + vec2(1.0, 0.0)), f.x), mix(gh(i + vec2(0.0, 1.0)), gh(i + vec2(1.0, 1.0)), f.x), f.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // blotchy edges + thin glowing veins that pulse slowly
        float bl = gn(vW * 0.21) * 0.6 + gn(vW * 0.63) * 0.4;
        diffuseColor.a *= smoothstep(0.18, 0.55, bl + diffuseColor.a * 0.6);
        float n = gn(vW * 0.45 + vec2(uTime * 0.015, 0.0)) * 0.7 + gn(vW * 1.3) * 0.3;
        float v = pow(1.0 - abs(n * 2.0 - 1.0), 30.0) * smoothstep(0.1, 0.35, diffuseColor.a);
        float pulse = 0.5 + 0.5 * sin(uTime * 1.2 + vW.x * 0.15 + vW.y * 0.11);
        diffuseColor.rgb += vec3(0.3, 0.08, 0.6) * v * (0.35 + 0.4 * pulse);
        diffuseColor.a = min(1.0, diffuseColor.a + v * 0.25 * pulse);
        diffuseColor.a *= 1.0 - uClear;`);
  };
  mat.customProgramCacheKey = () => 'gloomStain';
  const mesh = new Mesh(geo, mat);
  mesh.renderOrder = 1;
  return { mesh, u };
}

// the mist + motes of every camp in one Points cloud
function mistPoints(list) {
  const pos = [];
  const data = [];
  for (const { ci, cells, seed } of list) {
    const arr = [...cells.values()].filter((c) => c.k > 0.35);
    if (!arr.length) continue;
    const pick = (i, s) => arr[Math.floor(hash(i, seed, s) * arr.length)];
    for (let i = 0; i < 18; i++) {
      const c = pick(i, 11);
      pos.push(c.x + hash(i, seed, 12) - 0.5, groundHeight(c.x, c.z), c.z + hash(i, seed, 13) - 0.5);
      data.push(0, hash(i, seed, 14), ci, 4 + 3 * hash(i, seed, 15));
    }
    for (let i = 0; i < 40; i++) {
      const c = pick(i, 21);
      pos.push(c.x + hash(i, seed, 22) - 0.5, groundHeight(c.x, c.z), c.z + hash(i, seed, 23) - 0.5);
      data.push(1, hash(i, seed, 24), ci, 0.09 + 0.07 * hash(i, seed, 25));
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('aData', new Float32BufferAttribute(data, 4));
  const uniforms = UniformsUtils.merge([UniformsLib.fog, { uTime: { value: 0 }, uScale: { value: 600 }, uClear: { value: new Array(MAXC).fill(0) } }]);
  const mat = new ShaderMaterial({
    uniforms,
    fog: true,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform float uScale; uniform float uClear[${MAXC}];
      attribute vec4 aData; // kind (0 mist, 1 mote), seed, camp, size (m)
      varying float vA; varying float vKind; varying float vClr;
      #include <fog_pars_vertex>
      void main() {
        float sd = aData.y;
        float clr = uClear[int(aData.z + 0.5)];
        vec3 p = position;
        if (aData.x < 0.5) {
          // mist: a big soft puff drifting slowly round, low over the ground
          p.x += sin(uTime * 0.07 + sd * 6.28) * 2.2;
          p.z += cos(uTime * 0.06 + sd * 4.1) * 2.2;
          p.y += 0.8 + 0.35 * sin(uTime * 0.2 + sd * 9.0);
          vA = 0.15 * (1.0 - clr);
        } else {
          // a mote: floats up, swaying, fades in and out (cleared: gold, up and away)
          float ph = fract(uTime * (0.1 + 0.08 * clr) + sd);
          p.y += 0.2 + ph * (3.0 + 6.0 * clr);
          p.x += sin(uTime * 0.8 + sd * 20.0) * 0.35;
          p.z += cos(uTime * 0.7 + sd * 13.0) * 0.35;
          vA = sin(ph * 3.14159) * (0.6 + 0.4 * sin(uTime * 3.0 + sd * 30.0)) * (1.0 - clr * clr);
        }
        vKind = aData.x;
        vClr = clr;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = aData.w * uScale / max(0.1, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying float vA; varying float vKind; varying float vClr;
      #include <fog_pars_fragment>
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = vA * (1.0 - smoothstep(vKind < 0.5 ? 0.0 : 0.2, 1.0, d));
        if (a < 0.01) discard;
        vec3 col = vKind < 0.5 ? vec3(0.14, 0.06, 0.22) : mix(mix(vec3(0.7, 0.4, 1.0), vec3(1.0, 0.85, 0.4), vClr), vec3(1.0), 1.0 - d);
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
  });
  const points = new Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 2;
  return { points, mat };
}

// wildflowers that pop up when a camp is cleared
let flowerGeo = null;
let flowerMat = null;
function bloom(cells, seeds, seed) {
  flowerGeo ||= flowers(0);
  flowerMat ||= new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  const arr = [...cells.values()].filter((c) => {
    if (c.k < 0.3) return false;
    groundNormal(c.x, c.z, _n);
    return _n.y > 0.8;
  });
  const N = Math.min(64, arr.length);
  const mesh = new InstancedMesh(flowerGeo, flowerMat, N);
  const spots = [];
  for (let i = 0; i < N; i++) {
    const c = arr[Math.floor(hash(i, seed, 31) * arr.length)];
    const x = c.x + hash(i, seed, 32) - 0.5;
    const z = c.z + hash(i, seed, 33) - 0.5;
    // (the nearer the middle, the sooner it pops)
    let d = Infinity;
    for (const s of seeds) d = Math.min(d, Math.hypot(x - s.x, z - s.z));
    spots.push({ x, y: groundHeight(x, z) - 0.02, z, rot: hash(i, seed, 34) * 6.28, s: 1.1 + 0.6 * hash(i, seed, 35), at: 0.6 + d * 0.12 + hash(i, seed, 36) * 0.5 });
  }
  mesh.frustumCulled = true;
  mesh.visible = false;
  return { mesh, spots };
}

const _o = new Object3D();
function placeFlowers(f, t) {
  let busy = false;
  f.spots.forEach((s, i) => {
    const k = clamp((t - s.at) / 0.45, 0, 1);
    if (k < 1) busy = true;
    // a springy pop (overshoots a little)
    const sc = k <= 0 ? 0.001 : s.s * (1 + Math.sin(k * Math.PI) * 0.25 * (1 - k)) * Math.min(1, k * 1.6);
    _o.position.set(s.x, s.y, s.z);
    _o.rotation.set(0, s.rot, 0);
    _o.scale.setScalar(Math.max(0.001, sc));
    _o.updateMatrix();
    f.mesh.setMatrixAt(i, _o.matrix);
  });
  f.mesh.instanceMatrix.needsUpdate = true;
  f.mesh.computeBoundingSphere();
  return busy;
}

export function createAura(G, world) {
  const group = new Group();
  group.name = 'gloomAura';
  const camps = [];
  const mistList = [];
  let ci = 0;
  for (const camp of G.camps) {
    if (!camp.shard || ci >= MAXC) continue;
    const { cells, seeds } = campCells(world, camp);
    const stain = stainMesh(cells);
    group.add(stain.mesh);
    const fl = bloom(cells, seeds, ci + 1);
    group.add(fl.mesh);
    const k = { camp, ci, stain, fl, clear: camp.cleared ? 1 : 0, t: camp.cleared ? 99 : -1, popping: false };
    if (camp.cleared) {
      fl.mesh.visible = true;
      placeFlowers(fl, 99);
      stain.mesh.visible = false;
    }
    camps.push(k);
    mistList.push({ ci, cells, seed: ci + 1 });
    ci++;
  }
  const mist = mistPoints(mistList);
  group.add(mist.points);

  return {
    group,
    camps,
    update(dt, time, cam, pxH) {
      mist.mat.uniforms.uTime.value = time;
      mist.mat.uniforms.uScale.value = pxH / (2 * Math.tan((cam.fov * Math.PI) / 360));
      for (const k of camps) {
        const near = Math.hypot(cam.position.x - k.camp.x, cam.position.z - k.camp.z) < 320;
        if (k.camp.cleared && k.t < 0) {
          k.t = 0; // just cleared: start the fade + the flowers
          k.fl.mesh.visible = true;
          k.popping = true;
        }
        if (k.t >= 0 && k.t < 99) {
          k.t += dt;
          k.clear = clamp(k.t / 4, 0, 1);
          if (k.popping) k.popping = placeFlowers(k.fl, k.t);
        }
        k.stain.u.uTime.value = time;
        k.stain.u.uClear.value = k.clear;
        k.stain.mesh.visible = near && k.clear < 1;
        if (k.camp.cleared) k.fl.mesh.visible = near;
        mist.mat.uniforms.uClear.value[k.ci] = near ? Math.min(k.clear, 0.999) : 1;
      }
    },
  };
}
