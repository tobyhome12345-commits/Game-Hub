// =============================================================
//  FLORA — trees, bushes, rocks, flowers and grass (instancing)
// =============================================================
//  Every model (see models.js) comes in up to 3 detail levels:
//  detailed up close, simpler further away, a few triangles far off.
//  Each (model, level) pair is ONE InstancedMesh, so thousands of
//  things cost a handful of draw calls.
//  - Trees + scatter (bushes, ferns, rocks, logs…) come from the
//    plants code on the worker thread, in 64 m tiles.
//  - Small things fade in with a soft dither at the edge of their
//    range, so nothing "pops" into view.
//  - Grass: tufts of 4 blades around the player that sway in the
//    wind, bend away when you walk through them, and thin out with
//    distance.
// =============================================================

import {
  Group, InstancedMesh, MeshLambertMaterial, Matrix4, Quaternion, Vector3, Euler, Float32BufferAttribute,
  Color, InstancedBufferGeometry, InstancedBufferAttribute, Mesh, DynamicDrawUsage, DoubleSide, FrontSide,
} from 'three';
import { TREE_TILE, GRASS_TILE, SCATTER } from '../core/plants.js';
import { hash2 } from '../core/noise.js';
import {
  pine, oak, birch, SCATTER_MODELS, SCATTER_THIN, SCATTER_RANGE, SCATTER_LOD, SCATTER_SWAY, SCATTER_CAST, SCATTER_BEND,
} from './models.js';

// one shared look for all nature: Lambert + wind sway + distance fade + a little glow
// bend = how far (m) plants lean away from the hero walking through them; bendH = model height that bends fully
function natureMaterial(u, { swayFrom = 1.6, sway = 0.022, fadeFar = 0, dissolve = 0, glow = 0.12, thin = false, bend = 0, bendH = 1 } = {}) {
  const m = new MeshLambertMaterial({ vertexColors: true, side: thin ? DoubleSide : FrontSide });
  const own = {
    swayFrom: { value: swayFrom },
    swayAmt: { value: sway },
    fadeFar: { value: fadeFar },
    dissolve: { value: dissolve },
    glow: { value: glow },
    bend: { value: bend },
    bendH: { value: bendH },
  };
  m.userData.u = own;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own, { time: u.time, focus: u.focus, playerPos: u.playerPos, snow: u.snow });
    s.vertexShader = s.vertexShader
      .replace(
        'void main() {',
        `uniform float time;
        uniform vec3 focus;
        uniform vec3 playerPos;
        uniform float swayFrom, swayAmt, fadeFar, bend, bendH;
        varying float vFade;
        varying float vUp;
        varying vec3 vSnowP;
        void main() {`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float sway = max(0.0, position.y - swayFrom) * swayAmt;
          float gust = 0.75 + 0.25 * sin(time * 0.4 + ip.x * 0.01);
          transformed.x += sin(time * 1.3 + ip.x * 0.31 + ip.z * 0.17) * sway * gust;
          transformed.z += cos(time * 1.05 + ip.z * 0.27) * sway * 0.7 * gust;
          vFade = fadeFar > 0.0 ? 1.0 - smoothstep(fadeFar * 0.8, fadeFar, length(ip.xz - focus.xz)) : 1.0;
          // which way this bit of the plant faces (for snow on top: plants only turn round y)
          vUp = objectNormal.y;
          vSnowP = position + ip * 0.37;
          // walking through: leaves and stems lean away from the hero (worked out in the plant's own
          // space, so it follows its turn and size)
          if (bend > 0.0) {
            mat3 im = mat3(instanceMatrix);
            float s2 = dot(im[0], im[0]);
            float sc = sqrt(s2);
            vec3 lp = (transpose(im) * (playerPos - ip)) / s2;
            vec2 d = transformed.xz - lp.xz;
            float dl = length(d) + 0.0001;
            float reach = 0.8 / sc;
            float hf = clamp(position.y / bendH, 0.0, 1.0);
            float near = (1.0 - smoothstep(reach * 0.3, reach, dl)) * (1.0 - smoothstep(1.0, 1.9, abs(playerPos.y - ip.y)));
            float push = near * hf * bend / sc;
            transformed.xz += d / dl * push;
            transformed.y -= push * 0.45 * hf;
          }
        }`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        'void main() {',
        `uniform float dissolve, glow, snow;
        varying float vFade;
        varying float vUp;
        varying vec3 vSnowP;
        void main() {
        {
          float dn = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
          if (dn > vFade) discard;
          // dissolve leaves that are right in front of the camera
          if (dissolve > 0.0) {
            float camD = length(vViewPosition);
            if (camD < 5.0 && dn > (camD - 1.4) / 3.6) discard;
          }
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // snowy regions: a white layer on everything that faces up (patchy at the edges)
        if (snow > 0.0) {
          float sp = sin(vSnowP.x * 7.1 + sin(vSnowP.z * 5.3)) * sin(vSnowP.z * 6.3 + vSnowP.y * 4.1) * 0.18;
          float cover = smoothstep(0.18, 0.55, vUp + sp) * snow;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.92, 0.97), cover);
        }`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * glow;');
    // thin leaves: light both sides the same (no dark backs)
    if (thin) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);');
  };
  m.customProgramCacheKey = () => `wr-nature-v3${thin ? 't' : ''}${bend > 0 ? 'b' : ''}`;
  return m;
}

// one grass tuft: 4 blades, each a tapered strip (3 triangles)
function tuftGeometry() {
  const pos = [];
  const nor = [];
  const H = 0.55;
  const B = 4;
  for (let b = 0; b < B; b++) {
    const a = (b / B) * Math.PI + 0.35 * b;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ox = (hash2(b, 1, 9) - 0.5) * 0.16;
    const oz = (hash2(b, 2, 9) - 0.5) * 0.16;
    const lean = 0.1 * (hash2(b, 3, 9) - 0.5) * 2;
    const tall = 0.75 + 0.3 * hash2(b, 4, 9);
    const pts = [[-0.034, 0], [0.034, 0], [-0.022, H * 0.5 * tall], [0.022, H * 0.5 * tall], [0, H * tall]];
    const P = pts.map(([x, y]) => [ox + x * ca + lean * (y / H) * sa, y, oz + x * sa + lean * (y / H) * ca]);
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
  const m = new MeshLambertMaterial({ side: DoubleSide });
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
        float rnd = fract(sin(dot(aOffset.xz, vec2(12.9898, 78.233))) * 43758.5453);
        float ang = rnd * 6.2831;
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
        // shrink away at the edge, and thin out with distance (some tufts sink)
        float fd = length(aOffset.xz - focus.xz);
        float fade = 1.0 - smoothstep(radius * 0.7, radius, fd);
        fade *= 1.0 - smoothstep(radius * 0.35, radius * 0.6, fd) * step(0.55, fract(rnd * 7.13));
        transformed.y = aOffset.y + (transformed.y - aOffset.y) * fade;
        // root = the ground's colour, tip = lighter and sunnier; some tufts a bit dry and golden
        vec3 g = pow(aCol, vec3(2.2));
        float dry = smoothstep(0.75, 1.0, fract(rnd * 3.7));
        vec3 tip = g * mix(vec3(1.4, 1.45, 1.15), vec3(1.75, 1.6, 0.95), dry) + vec3(0.012, 0.014, 0.0);
        vGrass = mix(g * 0.82, tip, h);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'varying vec3 vGrass;\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = vGrass;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);');
  };
  m.customProgramCacheKey = () => 'wr-grass-v3';
  return m;
}

// an InstancedMesh that hides itself when empty
function instanced(geo, mat, cap, { tint = false, cast = false, layer = 0, receive = false } = {}) {
  const m = new InstancedMesh(geo, mat, cap);
  m.count = 0;
  m.visible = false;
  m.frustumCulled = false;
  m.instanceMatrix.setUsage(DynamicDrawUsage);
  if (tint) {
    m.setColorAt(0, new Color(1, 1, 1));
    m.instanceColor.setUsage(DynamicDrawUsage);
  }
  if (layer) m.layers.set(layer);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}
function finish(m, n, on = true) {
  m.count = n;
  m.visible = on && n > 0;
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
}

// a natural little colour wobble per tree (and a few oaks / birches turning golden;
// in snowy regions every birch has turned gold, like a larch in late autumn)
const tint = new Color();
let goldBirch = false;
function treeTint(x, z, type) {
  const a = hash2(Math.floor(x * 3), Math.floor(z * 3), 801);
  const b = hash2(Math.floor(x * 3), Math.floor(z * 3), 802);
  if (type === 1 && a < 0.07) return tint.setRGB(1.25, 1.02, 0.55);
  if (type === 2 && goldBirch) return tint.setRGB(2.4 + 0.5 * b, 0.82 + 0.1 * a, 0.45 + 0.15 * b); // (green leaves × this = gold)
  if (type === 2 && a < 0.1) return tint.setRGB(1.18, 1.1, 0.7);
  const v = 0.86 + 0.26 * b;
  return tint.setRGB(v * (0.97 + 0.08 * a), v, v * (0.92 + 0.1 * (1 - a)));
}

export function createFlora({ worker, detailMap }) {
  void detailMap;
  const group = new Group();
  group.name = 'flora';
  const u = { time: { value: 0 }, playerPos: { value: new Vector3() }, focus: { value: new Vector3() }, radius: { value: 40 }, snow: { value: 0 } };

  // ---------- trees: 3 kinds × 3 detail levels ----------
  const treeMat = natureMaterial(u, { dissolve: 1 });
  const TREE_LOD = [60, 170]; // m: detailed → simpler → far
  const CAPS = [1600, 5000, 16000];
  const kinds = [pine, oak, birch];
  const trees = kinds.map((make) => [0, 1, 2].map((lod) => {
    const m = instanced(make(lod), treeMat, CAPS[lod], { tint: true, receive: lod === 0 });
    group.add(m);
    return m;
  }));
  // shadow casters: copies of the trees close to the hero that ONLY draw into the
  // sun's shadow map (layer 1 is seen by the shadow camera, not the main camera)
  const CAP_CAST = 700;
  const CAST2 = 48 * 48;
  const casters = kinds.map((make) => {
    const m = instanced(make(1), treeMat, CAP_CAST, { cast: true, layer: 1 });
    group.add(m);
    return m;
  });

  // ---------- scatter: bushes, ferns, rocks, logs, flowers… ----------
  const scatter = SCATTER.map((name, k) => {
    const [from, amt] = SCATTER_SWAY[k];
    const [bend, bendH] = SCATTER_BEND[k];
    const mat = natureMaterial(u, { swayFrom: from, sway: amt, fadeFar: SCATTER_RANGE[k], glow: 0.08, thin: SCATTER_THIN[k], bend, bendH });
    const tinted = name !== 'rock' && name !== 'pebbles'; // stones keep their own colours
    const lods = [0, 1, 2].map((lod) => {
      const m = instanced(SCATTER_MODELS[k](lod), mat, lod === 0 ? 1500 : 6000, { tint: tinted, receive: lod === 0 });
      m.name = `${name}${lod}`;
      group.add(m);
      return m;
    });
    const cast = SCATTER_CAST[k] ? instanced(SCATTER_MODELS[k](1), mat, 600, { cast: true, layer: 1 }) : null;
    if (cast) group.add(cast);
    return { mat, lods, cast, tinted };
  });

  // ---------- grass ----------
  const MAX_GRASS = 60000;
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

  let q = { trees: 650, grass: 1, scatter: 1, shadow: 1 };
  const treeTiles = new Map(); // key -> Float32Array
  const scatterTiles = new Map();
  const grassTiles = new Map();
  const inflight = new Set();
  let treesDirty = true;
  let grassDirty = true;
  const lastTreeFocus = new Vector3(1e9, 0, 0);
  const lastGrassTile = { x: 1e9, z: 0 };
  let rebuildIn = 0;
  let grassSpacing = 0.56;
  let grassRadius = 40;
  const scatterRange = () => Math.max(...SCATTER_RANGE) * q.scatter;

  worker.addEventListener('message', (e) => {
    const m = e.data;
    if (m.type === 'trees') {
      inflight.delete(m.key);
      treeTiles.set(m.key, m.data);
      treesDirty = true;
    } else if (m.type === 'scatter') {
      inflight.delete(m.key);
      scatterTiles.set(m.key, { tx: m.tx, tz: m.tz, data: m.data });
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
  const counts = trees.map(() => [0, 0, 0]);
  const scounts = scatter.map(() => [0, 0, 0]);
  const ccounts = [0, 0, 0];
  const sc = scatter.map(() => 0);

  function rebuildTrees(focus) {
    for (const c of counts) c.fill(0);
    ccounts.fill(0);
    const R2 = q.trees * q.trees;
    // lower quality = simpler trees sooner
    const L0 = (TREE_LOD[0] * Math.min(1, q.scatter)) ** 2;
    const L1 = (TREE_LOD[1] * Math.min(1, q.scatter)) ** 2;
    for (const data of treeTiles.values()) {
      for (let i = 0; i < data.length; i += 7) {
        const dx = data[i] - focus.x;
        const dz = data[i + 2] - focus.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > R2) continue;
        const t = data[i + 5];
        const lod = d2 < L0 ? 0 : d2 < L1 ? 1 : 2;
        const n = counts[t][lod];
        if (n >= CAPS[lod]) continue;
        vpos.set(data[i], data[i + 1] - 0.15, data[i + 2]);
        quat.setFromEuler(eul.set(0, data[i + 4], 0));
        vscl.setScalar(data[i + 3]);
        mtx.compose(vpos, quat, vscl);
        const mesh = trees[t][lod];
        mesh.setMatrixAt(n, mtx);
        mesh.setColorAt(n, treeTint(data[i], data[i + 2], t));
        counts[t][lod] = n + 1;
        if (d2 < CAST2 && ccounts[t] < CAP_CAST) casters[t].setMatrixAt(ccounts[t]++, mtx);
      }
    }
    for (let t = 0; t < 3; t++) {
      finish(casters[t], ccounts[t], q.shadow > 0);
      for (let l = 0; l < 3; l++) finish(trees[t][l], counts[t][l]);
    }
    rebuildScatter(focus);
    lastTreeFocus.copy(focus);
  }

  function rebuildScatter(focus) {
    for (const c of scounts) c.fill(0);
    sc.fill(0);
    const k2 = q.scatter;
    const RMAX = scatterRange() + TREE_TILE;
    for (const { tx, tz, data } of scatterTiles.values()) {
      // skip whole tiles that are out of range
      if (Math.hypot((tx + 0.5) * TREE_TILE - focus.x, (tz + 0.5) * TREE_TILE - focus.z) > RMAX) continue;
      for (let i = 0; i < data.length; i += 7) {
        const k = data[i + 5];
        const dx = data[i] - focus.x;
        const dz = data[i + 2] - focus.z;
        const d2 = dx * dx + dz * dz;
        const range = SCATTER_RANGE[k] * k2;
        if (d2 > range * range) continue;
        const [l1, l2] = SCATTER_LOD[k];
        const lod = d2 < l1 * l1 * k2 * k2 ? 0 : d2 < l2 * l2 * k2 * k2 ? 1 : 2;
        const S = scatter[k];
        const n = scounts[k][lod];
        const mesh = S.lods[lod];
        if (n >= mesh.instanceMatrix.count) continue;
        vpos.set(data[i], data[i + 1], data[i + 2]);
        quat.setFromEuler(eul.set(0, data[i + 4], 0));
        vscl.setScalar(data[i + 3]);
        mtx.compose(vpos, quat, vscl);
        mesh.setMatrixAt(n, mtx);
        if (S.tinted) {
          const v = data[i + 6];
          mesh.setColorAt(n, tint.setRGB(0.88 + 0.22 * v, 0.9 + 0.18 * v, 0.85 + 0.2 * (1 - v)));
        }
        scounts[k][lod] = n + 1;
        if (S.cast && d2 < 40 * 40 && sc[k] < 600) S.cast.setMatrixAt(sc[k]++, mtx);
      }
    }
    scatter.forEach((S, k) => {
      for (let l = 0; l < 3; l++) finish(S.lods[l], scounts[k][l]);
      if (S.cast) finish(S.cast, sc[k], q.shadow > 0);
    });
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

  // which 64 m tiles within R do we still need? (nearest first)
  function wantTiles(map, prefix, focus, R) {
    const want = [];
    const t0x = Math.floor((focus.x - R) / TREE_TILE);
    const t1x = Math.floor((focus.x + R) / TREE_TILE);
    const t0z = Math.floor((focus.z - R) / TREE_TILE);
    const t1z = Math.floor((focus.z + R) / TREE_TILE);
    for (let tz = t0z; tz <= t1z; tz++) {
      for (let tx = t0x; tx <= t1x; tx++) {
        const d = Math.hypot((tx + 0.5) * TREE_TILE - focus.x, (tz + 0.5) * TREE_TILE - focus.z);
        if (d > R + TREE_TILE) continue;
        const key = `${prefix}${tx}:${tz}`;
        if (!map.has(key)) want.push({ key, tx, tz, d });
      }
    }
    return want.sort((a, b) => a.d - b.d);
  }
  function dropFar(map, prefix, focus, R, max) {
    if (map.size <= max) return;
    for (const k of map.keys()) {
      const [tx, tz] = k.slice(prefix.length).split(':').map(Number);
      if (Math.hypot((tx + 0.5) * TREE_TILE - focus.x, (tz + 0.5) * TREE_TILE - focus.z) > R + 3 * TREE_TILE) map.delete(k);
    }
  }

  return {
    group,
    // snowy regions: white on top of every plant and rock (0 = none)
    setSnow(k) {
      u.snow.value = k;
      goldBirch = k > 0;
    },
    setQuality(qq) {
      q = { scatter: 1, ...qq };
      grassSpacing = qq.grass === 2 ? 0.46 : 0.56;
      grassRadius = qq.grass === 2 ? 55 : 40;
      u.radius.value = grassRadius;
      grass.visible = qq.grass > 0;
      scatter.forEach((S, k) => {
        S.mat.userData.u.fadeFar.value = SCATTER_RANGE[k] * q.scatter;
      });
      grassTiles.clear();
      treesDirty = grassDirty = true;
      lastGrassTile.x = 1e9;
    },
    // cam = camera position, focus = player (or camera on the title screen)
    update(cam, focus, time) {
      u.time.value = time;
      u.playerPos.value.set(focus.x, focus.y, focus.z);
      u.focus.value.set(focus.x, focus.y, focus.z);
      // tree + scatter tiles (scatter first: it's what you see up close)
      const ws = wantTiles(scatterTiles, 's', focus, scatterRange());
      for (const w of ws.slice(0, 3)) request('scatter', w.key, { tx: w.tx, tz: w.tz });
      const wt = wantTiles(treeTiles, '', focus, q.trees);
      for (const w of wt.slice(0, 3)) request('trees', w.key, { tx: w.tx, tz: w.tz });
      dropFar(treeTiles, '', focus, q.trees, 900);
      dropFar(scatterTiles, 's', focus, scatterRange(), 260);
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
        for (const w of gw.slice(0, 3)) request('grass', w.key, { tx: w.tx, tz: w.tz, spacing: grassSpacing });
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
      if (((treesDirty || jump > 12) && now >= rebuildIn) || jump > 80) {
        rebuildTrees(focus);
        treesDirty = false;
        rebuildIn = now + 220;
      }
      if (grassDirty && grass.visible) {
        rebuildGrass(focus);
        grassDirty = false;
      }
    },
    ready: () => inflight.size === 0 && treeTiles.size > 0 && scatterTiles.size > 0,
    stats: () => {
      const sum = (list) => list.reduce((s, m) => s + m.count, 0);
      return {
        trees: sum(trees.flat()),
        nearTrees: sum(trees.map((l) => l[0])),
        scatter: sum(scatter.flatMap((S) => S.lods)),
        scatterByKind: Object.fromEntries(SCATTER.map((n, k) => [n, sum(scatter[k].lods)])),
        grass: grass.visible ? tuft.instanceCount : 0,
      };
    },
  };
}
