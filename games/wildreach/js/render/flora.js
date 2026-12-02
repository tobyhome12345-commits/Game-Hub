// =============================================================
//  FLORA — trees and grass, drawn with instancing
// =============================================================
//  Trees: each kind (pine / oak / birch) has a detailed model for
//  near trees and a simple one for far trees. Every model is ONE
//  InstancedMesh, so thousands of trees cost a handful of draw calls.
//  Grass: tufts of 3 blades around the player that sway in the wind,
//  bend away when you walk through them, and shrink away at the edge.
//  Positions come from the plants code (worker thread).
// =============================================================

import {
  Group, InstancedMesh, MeshLambertMaterial, Matrix4, Quaternion, Vector3, Euler, Float32BufferAttribute,
  ConeGeometry, CylinderGeometry, IcosahedronGeometry, Color, InstancedBufferGeometry,
  InstancedBufferAttribute, Mesh, DynamicDrawUsage,
} from 'three';
import { TREE_TILE, GRASS_TILE } from '../core/plants.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash2 } from '../core/noise.js';

const toLin = (c) => Math.pow(c, 2.2);

// paint a whole geometry one colour (with a little per-vertex jitter)
function paint(geo, hex, jitter = 0.06, seed = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new Color(hex); // three.js already turns '#hex' into linear colour
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = 1 + (hash2(i, seed, 9) - 0.5) * jitter * 2;
    col[i * 3] = Math.min(1, c.r * k);
    col[i * 3 + 1] = Math.min(1, c.g * k);
    col[i * 3 + 2] = Math.min(1, c.b * k);
  }
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
const at = (geo, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0) => geo.scale(sx, sy, sz).rotateY(ry).translate(x, y, z);

function treeModels() {
  const pine = mergeGeometries([
    paint(at(new CylinderGeometry(0.13, 0.24, 2.4, 6), 0, 1.2, 0), '#5b4130', 0.1, 1),
    paint(at(new ConeGeometry(2.1, 3.0, 8), 0, 2.9, 0), '#2f6b3f', 0.1, 2),
    paint(at(new ConeGeometry(1.7, 2.6, 8), 0, 4.3, 0, 1, 1, 1, 0.4), '#367646', 0.1, 3),
    paint(at(new ConeGeometry(1.25, 2.2, 8), 0, 5.6, 0, 1, 1, 1, 0.8), '#3d8150', 0.1, 4),
    paint(at(new ConeGeometry(0.75, 1.8, 7), 0, 6.8, 0), '#468b57', 0.1, 5),
  ]);
  const oakBlobs = [[0, 4.4, 0, 1.9], [1.2, 3.9, 0.5, 1.4], [-1.1, 4.0, -0.4, 1.5], [0.3, 3.8, -1.2, 1.3], [-0.4, 4.1, 1.1, 1.35], [0.2, 5.3, 0.1, 1.3]];
  const oak = mergeGeometries([
    paint(at(new CylinderGeometry(0.2, 0.34, 3.4, 7), 0, 1.7, 0), '#6a4a33', 0.1, 6),
    paint(at(new CylinderGeometry(0.07, 0.12, 1.6, 5).rotateZ(0.9), 0.6, 3.0, 0), '#6a4a33', 0.1, 7),
    ...oakBlobs.map(([x, y, z, r], i) => paint(at(new IcosahedronGeometry(r, 0), x, y, z), i % 2 ? '#5f9a3e' : '#6aa646', 0.12, 10 + i)),
  ]);
  const birchBark = paint(at(new CylinderGeometry(0.1, 0.17, 5.2, 6), 0, 2.6, 0), '#e9e4d8', 0.05, 20);
  {
    // dark marks on the white bark
    const p = birchBark.attributes.position;
    const c = birchBark.attributes.color;
    for (let i = 0; i < p.count; i++) if (hash2(Math.round(p.getY(i) * 3), i % 7, 21) < 0.3) c.setXYZ(i, toLin(0.2), toLin(0.2), toLin(0.22));
  }
  const birch = mergeGeometries([
    birchBark,
    ...[[0, 5.4, 0, 1.15], [0.6, 4.6, 0.3, 0.9], [-0.5, 4.8, -0.3, 0.95], [0.1, 6.2, 0, 0.8]].map(([x, y, z, r], i) =>
      paint(at(new IcosahedronGeometry(r, 0), x, y, z, 1, 1.25, 1), i % 2 ? '#9cc451' : '#8bb848', 0.12, 30 + i)),
  ]);
  // far versions: a handful of triangles each
  const pineFar = mergeGeometries([paint(at(new ConeGeometry(2.0, 6.6, 5), 0, 3.9, 0), '#356f43', 0.08, 40), paint(at(new CylinderGeometry(0.15, 0.2, 1, 3), 0, 0.5, 0), '#5b4130', 0, 41)]);
  const oakFar = mergeGeometries([paint(at(new IcosahedronGeometry(2.3, 0), 0, 4.4, 0, 1, 0.85, 1), '#6aa646', 0.08, 42), paint(at(new CylinderGeometry(0.2, 0.3, 2.4, 3), 0, 1.2, 0), '#6a4a33', 0, 43)]);
  const birchFar = mergeGeometries([paint(at(new IcosahedronGeometry(1.3, 0), 0, 5.2, 0, 1, 1.5, 1), '#94bf4d', 0.08, 44), paint(at(new CylinderGeometry(0.1, 0.15, 3.6, 3), 0, 1.8, 0), '#e9e4d8', 0, 45)]);
  return { near: [pine, oak, birch], far: [pineFar, oakFar, birchFar] };
}

function swayMaterial(u) {
  const m = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.time = u.time;
    s.vertexShader = s.vertexShader
      .replace('void main() {', 'uniform float time;\nvoid main() {')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float sway = max(0.0, position.y - 1.6) * 0.022;
          transformed.x += sin(time * 1.3 + ip.x * 0.31 + ip.z * 0.17) * sway;
          transformed.z += cos(time * 1.05 + ip.z * 0.27) * sway * 0.7;
        }`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        'void main() {',
        `void main() {
        {
          // dissolve leaves that are right in front of the camera
          float camD = length(vViewPosition);
          float dn = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
          if (camD < 5.0 && dn > (camD - 1.4) / 3.6) discard;
        }`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * 0.12;');
  };
  m.customProgramCacheKey = () => 'wr-tree-v2';
  return m;
}

// one grass tuft: 3 blades, each a tapered strip (3 triangles), dark at the root, light at the tip
function tuftGeometry() {
  const pos = [];
  const nor = [];
  const H = 0.55;
  for (let b = 0; b < 3; b++) {
    const a = (b / 3) * Math.PI + 0.3 * b;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ox = (b - 1) * 0.06;
    const lean = 0.08 * (b - 1);
    const pts = [
      [-0.04, 0], [0.04, 0], [-0.026, H * 0.55], [0.026, H * 0.55], [0, H * (0.85 + 0.15 * b / 2)],
    ];
    const P = pts.map(([x, y]) => [ox + x * ca + lean * (y / H), y, x * sa + lean * 0.5 * (y / H)]);
    for (const [i, j, k] of [[0, 1, 3], [0, 3, 2], [2, 3, 4]]) {
      for (const v of [i, j, k]) {
        pos.push(...P[v]);
        nor.push(0, 1, 0);
      }
    }
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  return g;
}

function grassMaterial(u) {
  const m = new MeshLambertMaterial();
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { time: u.time, playerPos: u.playerPos, focus: u.focus, radius: u.radius });
    s.vertexShader = s.vertexShader
      .replace(
        'void main() {',
        `attribute vec4 aOffset;
        attribute vec3 aCol;
        uniform float time;
        uniform vec3 playerPos;
        uniform vec3 focus;
        uniform float radius;
        varying vec3 vGrass;
        void main() {`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = position * aOffset.w;
        float h = clamp(position.y / 0.55, 0.0, 1.0);
        float ang = fract(sin(dot(aOffset.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
        float c = cos(ang), s = sin(ang);
        transformed.xz = vec2(c * transformed.x - s * transformed.z, s * transformed.x + c * transformed.z);
        transformed += aOffset.xyz;
        float w = sin(time * 1.7 + transformed.x * 0.33 + transformed.z * 0.21) * 0.6 + sin(time * 3.3 + transformed.x * 1.1) * 0.25;
        transformed.x += w * 0.11 * h * h;
        transformed.z += w * 0.06 * h * h;
        vec2 d = transformed.xz - playerPos.xz;
        float dl = length(d) + 0.0001;
        float push = (1.0 - smoothstep(0.25, 1.1, dl)) * (1.0 - smoothstep(0.8, 1.6, abs(aOffset.y - playerPos.y)));
        transformed.xz += (d / dl) * push * 0.32 * h;
        transformed.y -= push * 0.22 * h;
        float fd = length(aOffset.xz - focus.xz);
        float fade = 1.0 - smoothstep(radius * 0.7, radius, fd);
        transformed.y = aOffset.y + (transformed.y - aOffset.y) * fade;
        // root = the ground's colour, tip = lighter and a little sunnier
        vec3 g = pow(aCol, vec3(2.2));
        vGrass = mix(g * 0.78, g * vec3(1.4, 1.45, 1.15) + vec3(0.012, 0.014, 0.0), h);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'varying vec3 vGrass;\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = vGrass;');
  };
  m.customProgramCacheKey = () => 'wr-grass-v2';
  return m;
}

export function createFlora({ worker, detailMap }) {
  void detailMap;
  const group = new Group();
  group.name = 'flora';
  const u = { time: { value: 0 }, playerPos: { value: new Vector3() }, focus: { value: new Vector3() }, radius: { value: 40 } };
  const models = treeModels();
  const treeMat = swayMaterial(u);
  const CAP_NEAR = 2500;
  const CAP_FAR = 14000;
  const near = models.near.map((g) => {
    const m = new InstancedMesh(g, treeMat, CAP_NEAR);
    m.count = 0;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    group.add(m);
    return m;
  });
  // shadow casters: copies of the trees close to the hero that ONLY draw into the
  // sun's shadow map (layer 1 is seen by the shadow camera, not the main camera)
  const CAP_CAST = 700;
  const CAST2 = 48 * 48;
  const casters = models.near.map((g) => {
    const m = new InstancedMesh(g, treeMat, CAP_CAST);
    m.layers.set(1);
    m.castShadow = true;
    m.count = 0;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    group.add(m);
    return m;
  });
  const far = models.far.map((g) => {
    const m = new InstancedMesh(g, treeMat, CAP_FAR);
    m.count = 0;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    group.add(m);
    return m;
  });

  // grass
  const MAX_GRASS = 30000;
  const tuft = tuftGeometry();
  const offs = new InstancedBufferAttribute(new Float32Array(MAX_GRASS * 4), 4);
  const cols = new InstancedBufferAttribute(new Float32Array(MAX_GRASS * 3), 3);
  offs.setUsage(DynamicDrawUsage);
  cols.setUsage(DynamicDrawUsage);
  tuft.setAttribute('aOffset', offs);
  tuft.setAttribute('aCol', cols);
  tuft.instanceCount = 0;
  const grass = new Mesh(tuft, grassMaterial(u));
  grass.frustumCulled = false;
  grass.receiveShadow = true;
  group.add(grass);

  let q = { trees: 650, grass: 1 };
  const treeTiles = new Map(); // key -> Float32Array
  const grassTiles = new Map();
  const inflight = new Set();
  let treesDirty = true;
  let grassDirty = true;
  const lastTreeFocus = new Vector3(1e9, 0, 0);
  const lastGrassTile = { x: 1e9, z: 0 };
  let rebuildIn = 0;
  let grassSpacing = 0.8;
  let grassRadius = 40;

  worker.addEventListener('message', (e) => {
    const m = e.data;
    if (m.type === 'trees') {
      inflight.delete(m.key);
      treeTiles.set(m.key, m.data);
      treesDirty = true;
    } else if (m.type === 'grass') {
      inflight.delete(m.key);
      if (!m.key.endsWith(`:${grassSpacing}`)) return; // from an old quality setting
      grassTiles.set(m.key, m.data);
      grassDirty = true;
    }
  });

  const mtx = new Matrix4();
  const quat = new Quaternion();
  const eul = new Euler();
  const vpos = new Vector3();
  const vscl = new Vector3();

  function rebuildTrees(focus) {
    const counts = [0, 0, 0];
    const fcounts = [0, 0, 0];
    const ccounts = [0, 0, 0];
    const NEAR2 = 125 * 125;
    const R2 = q.trees * q.trees;
    for (const data of treeTiles.values()) {
      for (let i = 0; i < data.length; i += 7) {
        const dx = data[i] - focus.x;
        const dz = data[i + 2] - focus.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > R2) continue;
        const t = data[i + 5];
        const isNear = d2 < NEAR2;
        const mesh = isNear ? near[t] : far[t];
        const arr = isNear ? counts : fcounts;
        if (arr[t] >= (isNear ? CAP_NEAR : CAP_FAR)) continue;
        vpos.set(data[i], data[i + 1] - 0.15, data[i + 2]);
        quat.setFromEuler(eul.set(0, data[i + 4], 0));
        vscl.setScalar(data[i + 3]);
        mtx.compose(vpos, quat, vscl);
        mesh.setMatrixAt(arr[t]++, mtx);
        if (d2 < CAST2 && ccounts[t] < CAP_CAST) casters[t].setMatrixAt(ccounts[t]++, mtx);
      }
    }
    for (let t = 0; t < 3; t++) {
      casters[t].count = ccounts[t];
      casters[t].instanceMatrix.needsUpdate = true;
      near[t].count = counts[t];
      far[t].count = fcounts[t];
      near[t].instanceMatrix.needsUpdate = true;
      far[t].instanceMatrix.needsUpdate = true;
    }
    lastTreeFocus.copy(focus);
  }

  function rebuildGrass(focus) {
    let n = 0;
    const R2 = (grassRadius + 2) * (grassRadius + 2);
    const o = offs.array;
    const c = cols.array;
    for (const data of grassTiles.values()) {
      for (let i = 0; i < data.length && n < MAX_GRASS; i += 7) {
        const dx = data[i] - focus.x;
        const dz = data[i + 2] - focus.z;
        if (dx * dx + dz * dz > R2) continue;
        o[n * 4] = data[i];
        o[n * 4 + 1] = data[i + 1];
        o[n * 4 + 2] = data[i + 2];
        o[n * 4 + 3] = data[i + 3];
        c[n * 3] = data[i + 4];
        c[n * 3 + 1] = data[i + 5];
        c[n * 3 + 2] = data[i + 6];
        n++;
      }
    }
    tuft.instanceCount = n;
    offs.needsUpdate = true;
    cols.needsUpdate = true;
  }

  function request(type, key, msg) {
    if (inflight.has(key) || inflight.size > 6) return false;
    inflight.add(key);
    worker.postMessage({ type, key, ...msg });
    return true;
  }

  return {
    group,
    setQuality(qq) {
      q = qq;
      grassSpacing = qq.grass === 2 ? 0.6 : 0.72;
      grassRadius = qq.grass === 2 ? 55 : 38;
      u.radius.value = grassRadius;
      grass.visible = qq.grass > 0;
      for (const m of casters) m.visible = qq.shadow > 0;
      grassTiles.clear();
      treesDirty = grassDirty = true;
      lastGrassTile.x = 1e9;
    },
    // cam = camera position, focus = player (or camera on the title screen)
    update(cam, focus, time) {
      u.time.value = time;
      u.playerPos.value.set(focus.x, focus.y, focus.z);
      u.focus.value.set(focus.x, focus.y, focus.z);
      // which tree tiles do we want? (nearest first)
      const R = q.trees;
      const want = [];
      const t0x = Math.floor((focus.x - R) / TREE_TILE);
      const t1x = Math.floor((focus.x + R) / TREE_TILE);
      const t0z = Math.floor((focus.z - R) / TREE_TILE);
      const t1z = Math.floor((focus.z + R) / TREE_TILE);
      for (let tz = t0z; tz <= t1z; tz++) {
        for (let tx = t0x; tx <= t1x; tx++) {
          const cx = (tx + 0.5) * TREE_TILE - focus.x;
          const cz = (tz + 0.5) * TREE_TILE - focus.z;
          const d = Math.hypot(cx, cz);
          if (d > R + TREE_TILE) continue;
          const key = `${tx}:${tz}`;
          if (!treeTiles.has(key)) want.push({ key, tx, tz, d });
        }
      }
      want.sort((a, b) => a.d - b.d);
      for (const w of want.slice(0, 4)) request('trees', w.key, { tx: w.tx, tz: w.tz });
      // drop far-away tiles
      if (treeTiles.size > 900) {
        for (const k of treeTiles.keys()) {
          const [tx, tz] = k.split(':').map(Number);
          if (Math.hypot((tx + 0.5) * TREE_TILE - focus.x, (tz + 0.5) * TREE_TILE - focus.z) > R + 3 * TREE_TILE) treeTiles.delete(k);
        }
      }
      // grass tiles
      if (grass.visible) {
        const gx = Math.floor(focus.x / GRASS_TILE);
        const gz = Math.floor(focus.z / GRASS_TILE);
        const gr = Math.ceil(grassRadius / GRASS_TILE) + 1;
        const gw = [];
        for (let tz = gz - gr; tz <= gz + gr; tz++) {
          for (let tx = gx - gr; tx <= gx + gr; tx++) {
            const d = Math.hypot((tx + 0.5) * GRASS_TILE - focus.x, (tz + 0.5) * GRASS_TILE - focus.z);
            if (d > grassRadius + GRASS_TILE) continue;
            const key = `g${tx}:${tz}:${grassSpacing}`;
            if (!grassTiles.has(key)) gw.push({ key, tx, tz, d });
          }
        }
        gw.sort((a, b) => a.d - b.d);
        for (const w of gw.slice(0, 4)) request('grass', w.key, { tx: w.tx, tz: w.tz, spacing: grassSpacing });
        if (gx !== lastGrassTile.x || gz !== lastGrassTile.z) {
          lastGrassTile.x = gx;
          lastGrassTile.z = gz;
          grassDirty = true;
          for (const k of grassTiles.keys()) {
            const [tx, tz] = k.slice(1).split(':').map(Number);
            if (Math.hypot((tx + 0.5) * GRASS_TILE - focus.x, (tz + 0.5) * GRASS_TILE - focus.z) > grassRadius + 3 * GRASS_TILE) grassTiles.delete(k);
          }
        }
      }
      // rebuild instance lists now and then (not every frame)
      const now = performance.now();
      const jump = Math.hypot(focus.x - lastTreeFocus.x, focus.z - lastTreeFocus.z);
      if (((treesDirty || jump > 18) && now >= rebuildIn) || jump > 80) {
        rebuildTrees(focus);
        treesDirty = false;
        rebuildIn = now + 220;
      }
      if (grassDirty && grass.visible) {
        rebuildGrass(focus);
        grassDirty = false;
      }
    },
    ready: () => inflight.size === 0 && treeTiles.size > 0,
    stats: () => ({ trees: near.reduce((s, m) => s + m.count, 0) + far.reduce((s, m) => s + m.count, 0), nearTrees: near.reduce((s, m) => s + m.count, 0), grass: grass.visible ? tuft.instanceCount : 0 }),
  };
}
