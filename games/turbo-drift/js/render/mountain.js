// =============================================================
//  MOUNTAIN WORLD — draws Mt. Hayate (same interface as world.js)
// =============================================================
//  createMountainWorld(scene, track) builds, from core/mountain.js:
//   • the land: 100 m chunks, 4 m cells near the road, 10 m within
//     300 m, 25 m out to the far ring of mountains (+ skirts so the
//     detail steps never show a crack). Colours by zone / height /
//     verge / shore; the shader adds grass mottling + rock strata.
//   • the road: a ribbon over the 2 m samples (paint in the shader;
//     solid yellow centre lines on the bends = no passing)
//   • the barriers on their collision boxes: steel guardrails with
//     reflectors, concrete walls under the rock cuts, village stone walls
//   • every DECOR item (mountainGeo.js BUILD), wires between the poles
//   • the lake (one water disc)
//  …all merged into 600 m TILES (one draw call each, one material),
//  with the lamps' light baked into the vertices for the night.
//  Trees + rocks: instanced per kind, near (detailed) / far (simple),
//  re-sorted round the camera twice a second. Wind turbine rotors spin.
//  The rest (sky, rain, splashes, lamp glow, lightning) is shared with
//  the city. world.groundAt / roadAt / shadeAt are for main.js.
// =============================================================

import { Color, Group, Mesh, InstancedMesh, Object3D, Matrix4, Vector3, DataTexture, RGBAFormat, InstancedBufferAttribute, DynamicDrawUsage, Quaternion, Euler } from 'three';
import { sharedUniforms, SUN_DIR } from './worldMat.js';
import { makeSky } from './sky.js';
import { createRain } from './rain.js';
import { createSplashes } from './splash.js';
import { createLampGlow } from './props.js';
import { mountainMaterial, KIND, LIT_K } from './mountainMat.js';
import { makeMB, BUILD, treeGeometry, figureGeometry, C } from './mountainGeo.js';
import { MT, ROAD, WALLS, DECOR, TREES, LIGHTS, LAKE, ZONES, groundAt, roadHeight, roadDistCoarse, nearestRoad, roadGradeInto, fbm, LAST } from '../core/mountain.js';

const TILE = 600;
const CH = 100;
const NT = Math.round((MT.edge * 2) / TILE);
const tileOf = (x, z) => {
  const i = Math.max(0, Math.min(NT - 1, Math.floor((x + MT.edge) / TILE)));
  const j = Math.max(0, Math.min(NT - 1, Math.floor((z + MT.edge) / TILE)));
  return j * NT + i;
};
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------- land colours ----------
const GRASS = { village: '#6b8c3a', fields: '#7ea146', forest: '#4c6a2e', cliff: '#5d7340', summit: '#7b8a4e', ridge: '#848c55', terraces: '#5c8c38', lake: '#66913f' };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const zoneCache = new Map();
function zoneLook(x, z) {
  const k = Math.round(x / 25) * 4096 + Math.round(z / 25);
  let v = zoneCache.get(k);
  if (v === undefined) {
    const rd = roadDistCoarse(x, z);
    const q = rd < 320 ? nearestRoad(x, z, Math.min(360, rd + 40)) : null;
    v = q ? ZONES[ROAD.zone[q.i]].look : '';
    zoneCache.set(k, v);
  }
  return v;
}
function landColor(x, z, y, d) {
  const look = zoneLook(x, z);
  const n = fbm(x / 90, z / 90, 2, 51);
  let c = C(look ? GRASS[look] : '#3f5a2a');
  if (!look) c = mix3(c, C('#4a6a32'), Math.max(0, n));
  // high up: thinner, browner alpine grass
  c = mix3(c, C('#8a8a66'), smooth(330, 460, y));
  // the far ring of mountains: rockier toward the tops
  c = mix3(c, C('#6e6a60'), smooth(380, 620, y) * 0.7);
  // the verge: gravel by the road fading into grass
  if (d < MT.flat + 1) c = mix3(C('#8b867a'), c, smooth(MT.wall + 0.8, MT.flat + 0.5, d));
  // lake shore + bed
  if (y < MT.water + 1.4) c = mix3(C('#a8996f'), c, smooth(MT.water + 0.3, MT.water + 1.4, y));
  if (y < MT.water - 0.6) c = C('#4a4636');
  // (a natural, slightly muted green: the shader's sun is bright)
  const b = (0.8 + 0.2 * n) * 0.86;
  const gr = (c[0] + c[1] + c[2]) / 3;
  return [0, 1, 2].map((k) => Math.min(255, (gr + (c[k] - gr) * 0.72) * b));
}

// ---------- night lights (baked into the vertices) ----------
const LC = 40;
const lIndex = new Map();
for (const L of LIGHTS) {
  const R = L.r;
  for (let i = Math.floor((L.x - R) / LC); i <= Math.floor((L.x + R) / LC); i++)
    for (let j = Math.floor((L.z - R) / LC); j <= Math.floor((L.z + R) / LC); j++) {
      const k = i * 65536 + j;
      if (!lIndex.has(k)) lIndex.set(k, []);
      lIndex.get(k).push(L);
    }
}
// light arriving at a point (+ normal): [r, g, b]
const lOut = [0, 0, 0];
function lightAtP(x, y, z, nx = 0, ny = 1, nz = 0) {
  lOut[0] = lOut[1] = lOut[2] = 0;
  const list = lIndex.get(Math.floor(x / LC) * 65536 + Math.floor(z / LC));
  if (!list) return lOut;
  for (const L of list) {
    const dx = L.x - x;
    const dy = L.y - y;
    const dz = L.z - z;
    const d = Math.hypot(dx, dy, dz);
    if (d > L.r) continue;
    const ndl = Math.max(0.15, (dx * nx + dy * ny + dz * nz) / Math.max(d, 0.01));
    const a = (1 - d / L.r) ** 2 * ndl * 1.6;
    lOut[0] += L.c[0] * a;
    lOut[1] += L.c[1] * a;
    lOut[2] += L.c[2] * a;
  }
  return lOut;
}
function bake(mb) {
  const { pos, nor, ext, n } = mb.raw();
  for (let v = 0; v < n; v++) {
    const l = lightAtP(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]);
    for (let c = 0; c < 3; c++) ext[v * 4 + c] = Math.min(255, Math.round(Math.sqrt(l[c] / LIT_K) * 255));
  }
}

export function createMountainWorld(scene, track) {
  const t0 = performance.now();
  const U = sharedUniforms();
  U.uCarY = { value: 0 };
  const black = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, RGBAFormat);
  black.needsUpdate = true;
  U.uLm.value = black; // (no city light map here: the rain + splashes read it)
  U.uLmRect.value.set(0, 0, 0);
  const mat = mountainMaterial(U);
  const tiles = [];
  for (let k = 0; k < NT * NT; k++) tiles.push(makeMB(16384));
  const T = (x, z) => tiles[tileOf(x, z)];
  let tris = 0;

  // ---------- the land ----------
  const LEVELS = [4, 10, 25];
  const NC = Math.round((MT.edge * 2) / CH);
  for (let cj = 0; cj < NC; cj++)
    for (let ci = 0; ci < NC; ci++) {
      const x0 = ci * CH - MT.edge;
      const z0 = cj * CH - MT.edge;
      const rd = roadDistCoarse(x0 + CH / 2, z0 + CH / 2) - CH * 0.71;
      const cell = rd < 100 ? LEVELS[0] : rd < 300 ? LEVELS[1] : LEVELS[2];
      const m = Math.round(CH / cell);
      // heights on an (m + 3)² grid (one extra ring for the normals)
      const W = m + 3;
      const H = new Float32Array(W * W);
      const D = new Float32Array(W * W);
      for (let j = 0; j < W; j++)
        for (let i = 0; i < W; i++) {
          const x = x0 + (i - 1) * cell;
          const z = z0 + (j - 1) * cell;
          let y = groundAt(x, z);
          // near the road the land must stay under the asphalt between grid points too
          // (a 4 m triangle reaching up a cut bank would poke through the road's edge)
          if (LAST.d < MT.flat + cell * 0.75 && LAST.i >= 0) y = Math.min(y, ROAD.h[LAST.i] - 0.3);
          H[j * W + i] = y;
          D[j * W + i] = LAST.d;
        }
      const mb = T(x0 + 1, z0 + 1);
      mb.frame(0, 0, 0, 0);
      const vid = new Int32Array((m + 1) * (m + 1));
      for (let j = 0; j <= m; j++)
        for (let i = 0; i <= m; i++) {
          const g = (j + 1) * W + (i + 1);
          const x = x0 + i * cell;
          const z = z0 + j * cell;
          const y = H[g];
          let nx = H[g - 1] - H[g + 1];
          let nz = H[g - W] - H[g + W];
          let ny = 2 * cell;
          const l = Math.hypot(nx, ny, nz);
          nx /= l;
          ny /= l;
          nz /= l;
          mb.paint(landColor(x, z, y, D[g]), KIND.land);
          vid[j * (m + 1) + i] = mb.vw(x, y, z, nx, ny, nz, x, z);
        }
      for (let j = 0; j < m; j++)
        for (let i = 0; i < m; i++) {
          const a = vid[j * (m + 1) + i];
          const b = vid[j * (m + 1) + i + 1];
          const c = vid[(j + 1) * (m + 1) + i + 1];
          const d = vid[(j + 1) * (m + 1) + i];
          mb.quad(a, d, c, b);
        }
      tris += m * m * 2;
      // skirts: hang each edge down so a coarser neighbour never shows a gap
      const drop = cell * 0.9 + 1;
      const edge = (list) => {
        for (let k = 0; k < list.length - 1; k++) {
          const A = list[k];
          const B = list[k + 1];
          const P = (v) => [mb.raw().pos[v * 3], mb.raw().pos[v * 3 + 1], mb.raw().pos[v * 3 + 2]];
          const pa = P(A);
          const pb = P(B);
          const lc = landColor(pa[0], pa[2], pa[1], 99);
          mb.paint(lc, KIND.land);
          const a2 = mb.vw(pa[0], pa[1] - drop, pa[2], 0, 1, 0, pa[0], pa[2]);
          const b2 = mb.vw(pb[0], pb[1] - drop, pb[2], 0, 1, 0, pb[0], pb[2]);
          const a1 = mb.vw(pa[0], pa[1], pa[2], 0, 1, 0, pa[0], pa[2]);
          const b1 = mb.vw(pb[0], pb[1], pb[2], 0, 1, 0, pb[0], pb[2]);
          mb.quad(a1, b1, b2, a2);
          mb.quad(a1, a2, b2, b1);
        }
      };
      const row = (j) => Array.from({ length: m + 1 }, (_, i) => vid[j * (m + 1) + i]);
      const col = (i) => Array.from({ length: m + 1 }, (_, j) => vid[j * (m + 1) + i]);
      edge(row(0));
      edge(row(m));
      edge(col(0));
      edge(col(m));
    }

  // ---------- the road ----------
  {
    const n = ROAD.n;
    const US = [-MT.road - 0.35, -2.4, 0, 2.4, MT.road + 0.35];
    // no passing (solid yellow centre) within 50 m of a real bend
    const np = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (Math.abs(ROAD.curv[i]) > 1 / 70) for (let k = -25; k <= 25; k++) np[(i + k + n) % n] = 1;
    let prev = null;
    let prevT = -1;
    for (let i = 0; i <= n; i++) {
      const s = i % n;
      const g = (ROAD.h[(s + 1) % n] - ROAD.h[(s - 1 + n) % n]) / (2 * MT.step);
      const nl = Math.hypot(g, 1);
      const ti = tileOf(ROAD.x[s], ROAD.z[s]);
      const mb = tiles[ti];
      mb.frame(0, 0, 0, 0);
      mb.paint('#222224', KIND.road);
      const v = i * MT.step + (np[s] ? 1e5 : 0);
      const cur = US.map((u) => mb.vw(ROAD.x[s] + u * ROAD.tz[s], ROAD.h[s], ROAD.z[s] - u * ROAD.tx[s], (-g * ROAD.tx[s]) / nl, 1 / nl, (-g * ROAD.tz[s]) / nl, u, v));
      // the lips at both edges (a short drop to the verge)
      const lips = [US[0], US[US.length - 1]].map((u) => mb.vw(ROAD.x[s] + u * ROAD.tz[s], ROAD.h[s] - 0.3, ROAD.z[s] - u * ROAD.tx[s], 0, 1, 0, u, v));
      if (prev && prevT === ti) {
        // (wound so the asphalt faces up and the lips face out)
        for (let k = 0; k < US.length - 1; k++) mb.quad(cur[k], cur[k + 1], prev.cur[k + 1], prev.cur[k]);
        mb.quad(lips[0], cur[0], prev.cur[0], prev.lips[0]);
        mb.quad(cur[US.length - 1], lips[1], prev.lips[1], prev.cur[US.length - 1]);
        tris += 12;
      } else if (prev) {
        // crossing into another tile: repeat the last row there
        const q = (i - 1) % n;
        const v2 = (i - 1) * MT.step + (np[q] ? 1e5 : 0);
        const g2 = (ROAD.h[(q + 1) % n] - ROAD.h[(q - 1 + n) % n]) / (2 * MT.step);
        const l2 = Math.hypot(g2, 1);
        const pc = US.map((u) => mb.vw(ROAD.x[q] + u * ROAD.tz[q], ROAD.h[q], ROAD.z[q] - u * ROAD.tx[q], (-g2 * ROAD.tx[q]) / l2, 1 / l2, (-g2 * ROAD.tz[q]) / l2, u, v2));
        const pl = [US[0], US[US.length - 1]].map((u) => mb.vw(ROAD.x[q] + u * ROAD.tz[q], ROAD.h[q] - 0.3, ROAD.z[q] - u * ROAD.tx[q], 0, 1, 0, u, v2));
        for (let k = 0; k < US.length - 1; k++) mb.quad(cur[k], cur[k + 1], pc[k + 1], pc[k]);
        mb.quad(lips[0], cur[0], pc[0], pl[0]);
        mb.quad(cur[US.length - 1], lips[1], pl[1], pc[US.length - 1]);
      }
      prev = { cur, lips };
      prevT = ti;
    }
  }

  // ---------- barriers (exactly on their collision boxes) ----------
  for (const w of WALLS) {
    const n = ROAD.n;
    const i = w.i;
    const j = (i + 3) % n;
    const side = w.side;
    const P = (k, off) => [ROAD.x[k] + side * off * ROAD.tz[k], ROAD.z[k] - side * off * ROAD.tx[k]];
    const ya = ROAD.h[i];
    const yb = ROAD.h[j];
    const mb = T(w.x, w.z);
    mb.frame(0, 0, 0, 0);
    // a slab between two offsets from the road line, from y0 to y1 above the road
    const slab = (o0, o1, y0, y1, ext = 0.02) => {
      const a0 = P(i, o0);
      const a1 = P(i, o1);
      const b0 = P(j, o0);
      const b1 = P(j, o1);
      // stretch a hair past each end so neighbours meet without a gap
      const fx = (b0[0] - a0[0]) / MT.step / 3;
      const fz = (b0[1] - a0[1]) / MT.step / 3;
      const e = (p, s) => [p[0] + fx * ext * s, p[1] + fz * ext * s];
      const A0 = e(a0, -1);
      const A1 = e(a1, -1);
      const B0 = e(b0, 1);
      const B1 = e(b1, 1);
      const L = Math.hypot(B0[0] - A0[0], B0[1] - A0[1]);
      mb.face([A0[0], ya + y0, A0[1]], [B0[0], yb + y0, B0[1]], [B0[0], yb + y1, B0[1]], [A0[0], ya + y1, A0[1]], 0, y0, L, y1);
      mb.face([B1[0], yb + y0, B1[1]], [A1[0], ya + y0, A1[1]], [A1[0], ya + y1, A1[1]], [B1[0], yb + y1, B1[1]], 0, y0, L, y1);
      mb.face([A0[0], ya + y1, A0[1]], [B0[0], yb + y1, B0[1]], [B1[0], yb + y1, B1[1]], [A1[0], ya + y1, A1[1]], 0, 0, L, o1 - o0);
      mb.face([A1[0], ya + y1, A1[1]], [B1[0], yb + y1, B1[1]], [B0[0], yb + y1, B0[1]], [A0[0], ya + y1, A0[1]], 0, 0, L, o1 - o0);
      // (which face is "front" depends on the side: draw both windings for the long faces)
      mb.face([B0[0], yb + y0, B0[1]], [A0[0], ya + y0, A0[1]], [A0[0], ya + y1, A0[1]], [B0[0], yb + y1, B0[1]], 0, y0, L, y1);
      mb.face([A1[0], ya + y0, A1[1]], [B1[0], yb + y0, B1[1]], [B1[0], yb + y1, B1[1]], [A1[0], ya + y1, A1[1]], 0, y0, L, y1);
      tris += 10;
    };
    if (w.look === 'rail') {
      // W-beam guardrail on posts, an orange reflector on every other post
      mb.paint('#b9c0c6', KIND.metal);
      slab(MT.wall, MT.wall + 0.1, 0.5, 0.82);
      mb.paint('#7a8086', KIND.metal);
      for (const t of [0, 1]) {
        const k = t ? j : i;
        const p = P(k, MT.wall + 0.24);
        const y = t ? yb : ya;
        mb.box(p[0], y - 0.6, p[1], 0.14, y + 0.78, 0.14);
        if ((i / 3 + t) % 2 === 0) {
          mb.paint(side > 0 ? '#ff8a1c' : '#f0f4ff', KIND.reflector);
          const q = P(k, MT.wall + 0.05);
          mb.box(q[0], y + 0.88, q[1], 0.1, y + 1.0, 0.1);
          mb.paint('#7a8086', KIND.metal);
        }
      }
    } else if (w.look === 'cut') {
      mb.paint('#8f8d86', KIND.concrete);
      slab(MT.wall, MT.wall + 0.5, -0.4, 0.95);
    } else {
      mb.paint('#86807a', KIND.stone);
      slab(MT.wall, MT.wall + 0.5, -0.4, 1.0);
      mb.paint('#6f6a62', KIND.stone);
      slab(MT.wall, MT.wall + 0.5, 1.0, 1.12);
    }
  }

  // ---------- the scenery ----------
  const glowHeads = [];
  const turbines = [];
  const head = (it, lx, ly, lz, hexc) => {
    const c = Math.cos(it.a);
    const s = Math.sin(it.a);
    const cc = C(hexc);
    glowHeads.push(it.x + lx * c + lz * s, it.y + ly, it.z - lx * s + lz * c, (cc[0] / 255) ** 2.2, (cc[1] / 255) ** 2.2, (cc[2] / 255) ** 2.2);
  };
  for (const it of DECOR) {
    const f = BUILD[it.k];
    if (!f) continue;
    const mb = T(it.x, it.z);
    mb.frame(it.x, it.y, it.z, it.a);
    f(mb, it);
    if (it.k === 'lamp') head(it, 0, 6.5, 2.0, '#ffd9a0');
    if (it.k === 'vend') head(it, 0, 1.3, 0.5, '#cfe8ff');
    if (it.k === 'tlant') head(it, 0, 1.3, 0, '#ffb060');
    if (it.k === 'pier') head(it, 1.1, 3.0, it.len - 0.6, '#ffcc88');
    if (it.k === 'turbine') turbines.push(it);
  }
  // wires between neighbouring poles of one line (3 sagging wires each)
  {
    const poles = DECOR.filter((d) => d.k === 'pole');
    for (let k = 0; k < poles.length - 1; k++) {
      const a = poles[k];
      const b = poles[k + 1];
      if (a.line !== b.line) continue;
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      if (L > 80) continue;
      const mb = T((a.x + b.x) / 2, (a.z + b.z) / 2);
      mb.frame(0, 0, 0, 0);
      mb.paint('#202022', KIND.plain);
      for (const ox of [-0.95, 0, 0.95]) {
        const pa = [a.x + ox * Math.cos(a.a), a.y + 9.05, a.z - ox * Math.sin(a.a)];
        const pb = [b.x + ox * Math.cos(b.a), b.y + 9.05, b.z - ox * Math.sin(b.a)];
        const seg = 6;
        let last = pa;
        for (let q = 1; q <= seg; q++) {
          const t = q / seg;
          const p = [lerp(pa[0], pb[0], t), lerp(pa[1], pb[1], t) - Math.sin(t * Math.PI) * L * 0.025, lerp(pa[2], pb[2], t)];
          mb.beam(last, p, 0.02);
          last = p;
        }
      }
    }
  }
  // the lake
  {
    const mb = T(LAKE.x, LAKE.z);
    mb.frame(0, 0, 0, 0);
    mb.paint('#1a3440', KIND.water);
    const c0 = mb.vw(LAKE.x, MT.water, LAKE.z, 0, 1, 0);
    const ring = [];
    for (let k = 0; k <= 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      ring.push(mb.vw(LAKE.x + Math.cos(a) * LAKE.r * 1.7, MT.water, LAKE.z + Math.sin(a) * LAKE.r * 1.35, 0, 1, 0));
    }
    for (let k = 0; k < 64; k++) mb.tri(c0, ring[k + 1], ring[k]);
  }

  // ---------- bake the night light + make the tile meshes ----------
  const group = new Group();
  const tileMeshes = [];
  for (let k = 0; k < tiles.length; k++) {
    const mb = tiles[k];
    if (!mb.count) continue;
    bake(mb);
    const mesh = new Mesh(mb.geometry(), mat);
    mesh.matrixAutoUpdate = false;
    const i = k % NT;
    const j = Math.floor(k / NT);
    mesh.userData.cx = (i + 0.5) * TILE - MT.edge;
    mesh.userData.cz = (j + 0.5) * TILE - MT.edge;
    tileMeshes.push(mesh);
    group.add(mesh);
  }

  // ---------- trees + rocks (instanced, near / far) ----------
  const NK = 7;
  const NEAR = 170;
  const counts = new Array(NK).fill(0);
  for (let i = 5; i < TREES.length; i += 6) counts[TREES[i]]++;
  const treeMeshes = [];
  const sets = [];
  let theme = ''; // Brainrot / Holiday Mode: '' | 'tung' | 'huss' | 'xmas' | 'hall' (the trees turn into giant figures / Christmas trees / dead trees)
  const tint = new Color();
  for (let k = 0; k < NK; k++) {
    const pair = [false, true].map((low) => {
      const m = new InstancedMesh(treeGeometry(k, low), mat, Math.max(1, counts[k]));
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.instanceColor = new InstancedBufferAttribute(new Float32Array(Math.max(1, counts[k]) * 3), 3);
      m.instanceColor.setUsage(DynamicDrawUsage);
      treeMeshes.push(m);
      return m;
    });
    sets.push(pair);
  }
  const tm = new Matrix4();
  const tq = new Quaternion();
  const te = new Euler();
  const tv = new Vector3();
  const ts = new Vector3();
  let lastSort = null;
  let farTrees = 900;
  function sortTrees(cam) {
    const cx = cam.x;
    const cz = cam.z;
    const nn = new Array(NK * 2).fill(0);
    const nearD2 = (theme ? 110 : NEAR) ** 2; // (the Brainrot figures are heavier: detailed ones only up close)
    for (let i = 0; i < TREES.length; i += 6) {
      const dx = TREES[i] - cx;
      const dz = TREES[i + 2] - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > farTrees * farTrees) continue;
      const k = TREES[i + 5];
      const low = d2 > nearD2 ? 1 : 0;
      const m = sets[k][low];
      const slot = nn[k * 2 + low]++;
      const sc = TREES[i + 3];
      const fig = theme && k < 6;
      const face = fig && theme !== 'xmas'; // (Christmas trees just keep their own turn)
      te.set(0, face ? faceRot()[i / 6] + (theme === 'huss' ? ((i / 6) % 2 ? 1.57 : -1.57) : 0) : TREES[i + 4], 0);
      tq.setFromEuler(te);
      tv.set(TREES[i], TREES[i + 1], TREES[i + 2]);
      ts.set(sc, k === 6 ? sc * (0.6 + (i % 5) * 0.1) : sc, sc);
      tm.compose(tv, tq, ts);
      m.setMatrixAt(slot, tm);
      const v = 0.86 + ((i * 7919) % 100) / 400;
      if (fig) tint.setRGB(1, 1, 1);
      else tint.setRGB(v, v * (0.97 + ((i * 31) % 10) / 160), v * 0.95);
      m.setColorAt(slot, tint);
    }
    for (let k = 0; k < NK; k++)
      for (let low = 0; low < 2; low++) {
        const m = sets[k][low];
        m.count = nn[k * 2 + low];
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
  }

  // Brainrot figures face the road (a jogger runs along it): worked out once, the first time a theme is on
  let faces = null;
  function faceRot() {
    if (faces) return faces;
    faces = new Float32Array(TREES.length / 6);
    for (let i = 0, n = 0; i < TREES.length; i += 6, n++) {
      const x = TREES[i];
      const z = TREES[i + 2];
      const q = TREES[i + 5] < 6 ? nearestRoad(x, z, 160) : null;
      faces[n] = q ? Math.atan2(ROAD.x[q.i] - x, ROAD.z[q.i] - z) + (n % 3 === 0 ? 0.5 : -0.25 * (n % 2)) : TREES[i + 4];
    }
    return faces;
  }
  const treeGeos = sets.map((pair) => pair.map((m) => m.geometry));
  const figGeos = {};
  const THEMED = ['tung', 'huss', 'xmas', 'hall'];
  function setTheme(th = '') {
    th = THEMED.includes(th) ? th : '';
    if (th === theme) return;
    theme = th;
    if (th && !figGeos[th]) figGeos[th] = [0, 1].map((v) => [false, true].map((low) => figureGeometry(th, v, low)));
    for (let k = 0; k < 6; k++) for (let low = 0; low < 2; low++) sets[k][low].geometry = th ? figGeos[th][k % 2][low] : treeGeos[k][low];
    lastSort = null;
  }

  // ---------- wind turbine rotors ----------
  let rotors = null;
  if (turbines.length) {
    const mb = makeMB(512);
    mb.frame(0, 0, 0, 0);
    mb.paint('#f0f0ec', KIND.metal);
    for (let b = 0; b < 3; b++) {
      const a = (b / 3) * Math.PI * 2;
      const tip = [Math.cos(a) * 21, Math.sin(a) * 21, 0];
      const side = [Math.cos(a + Math.PI / 2) * 0.9, Math.sin(a + Math.PI / 2) * 0.9, 0];
      mb.face([side[0] * 0.6, side[1] * 0.6, 0], [tip[0] + side[0] * 0.2, tip[1] + side[1] * 0.2, 0], [tip[0], tip[1], 0], [-side[0] * 0.6, -side[1] * 0.6, 0]);
      mb.face([-side[0] * 0.6, -side[1] * 0.6, 0], [tip[0], tip[1], 0], [tip[0] + side[0] * 0.2, tip[1] + side[1] * 0.2, 0], [side[0] * 0.6, side[1] * 0.6, 0]);
    }
    mb.ball(0, 0, 0.2, 1.0, 1.0, 1.4, 8);
    rotors = new InstancedMesh(mb.geometry(), mat, turbines.length);
    rotors.instanceMatrix.setUsage(DynamicDrawUsage);
    rotors.frustumCulled = false;
  }
  function spinRotors(t) {
    if (!rotors) return;
    turbines.forEach((it, k) => {
      te.set(0, it.a, t * 1.1 + k * 0.7, 'YXZ');
      tq.setFromEuler(te);
      const c = Math.cos(it.a);
      const s = Math.sin(it.a);
      tv.set(it.x + 3.4 * s, it.y + 49.1, it.z + 3.4 * c);
      ts.set(1, 1, 1);
      tm.compose(tv, tq, ts);
      rotors.setMatrixAt(k, tm);
    });
    rotors.instanceMatrix.needsUpdate = true;
  }
  spinRotors(0);

  // ---------- shared bits: sky, rain, splashes, lamp glow ----------
  const glow = createLampGlow(glowHeads, U);
  const sky = makeSky(U);
  const rain = createRain(U);
  const splash = createSplashes(U);
  const dummyBeams = { mesh: new Object3D(), near: () => [], update() {} };
  const holo = { mesh: new Object3D() };
  const steam = { pts: new Object3D(), uniforms: { uScale: { value: 400 } } };
  scene.add(group, ...treeMeshes, glow, sky, rain.mesh, splash.mesh);
  if (rotors) scene.add(rotors);
  const stats = { buildMs: Math.round(performance.now() - t0), tris, tiles: tileMeshes.length, lights: LIGHTS.length, decor: DECOR.length, trees: TREES.length / 6 };

  // ---------- the looks ----------
  const storm = { next: 10 + Math.random() * 14, t: -1, on: true, thunder: null };
  let far = 1300;
  let rainK = 1;
  let rainCount = 5500;
  let day = false;
  const LOOK = {
    night: { amb: new Color('#36426a'), fog: new Color('#121a2a'), top: new Color('#03050c'), hor: new Color('#1c2642') },
    // Brainrot Mode (the same light as the city's themed towns): a sahur dawn / a party dusk
    tung: { amb: new Color('#e6b896').multiplyScalar(1.15), fog: new Color('#e9a77c'), top: new Color('#4a3a8a'), hor: new Color('#ffb27a'), sun: new Color(1, 0.72, 0.46).multiplyScalar(2.9), bounce: new Color(0.38, 0.24, 0.14) },
    // Holiday Mode (as the city's): a snowy dusk / a moonlit Halloween night
    xmas: { amb: new Color('#a9b8e6'), fog: new Color('#9aa6cf'), top: new Color('#1a2160'), hor: new Color('#f0a8b4'), sun: new Color(1, 0.8, 0.62).multiplyScalar(1.9), bounce: new Color(0.42, 0.45, 0.55) },
    hall: { amb: new Color('#8a7cb0'), fog: new Color('#3e3458'), top: new Color('#08051a'), hor: new Color('#e2642a'), sun: new Color(0.72, 0.76, 1).multiplyScalar(1.5), bounce: new Color(0.2, 0.15, 0.22) },
    huss: { amb: new Color('#c4a0dc'), fog: new Color('#6e3f8c'), top: new Color('#16082e'), hor: new Color('#ff5aa8'), sun: new Color(1, 0.6, 0.74).multiplyScalar(1.8), bounce: new Color(0.36, 0.2, 0.3) },
    day: { amb: new Color('#bfcde2').multiplyScalar(1.4), fog: new Color('#b4c9de'), top: new Color('#2f6fd6'), hor: new Color('#b6d0ec'), sun: new Color(1, 0.93, 0.82).multiplyScalar(3), bounce: new Color(0.2, 0.25, 0.16) },
  };
  function fog() {
    if (theme === 'xmas') U.uFog.value.set(Math.min(300, far * 0.2), far * 0.85); // (snowy haze)
    else if (theme === 'hall') U.uFog.value.set(Math.min(180, far * 0.12), far * 0.7); // (purple night mist)
    else if (day) U.uFog.value.set(Math.min(500, far * 0.3), far);
    else U.uFog.value.set(Math.min(150, far * 0.12) * (1 - rainK * 0.3), far * 0.8 * (1 - rainK * 0.15));
  }
  // the view reaches further on the mountain than in the streets
  function setFar(f) {
    far = Math.min(2100, f * 1.9);
    farTrees = Math.min(1200, far * 0.75);
    lastSort = null;
    fog();
  }
  function setRain(k) {
    rainK = k;
    const r = day ? 0 : k;
    U.uRain.value = r;
    U.uWet.value = day ? 0 : 0.45 + 0.55 * Math.min(1, k * 1.6);
    // (Christmas: the rain streaks turn into slow snowflakes, always falling; Halloween: tumbling leaves)
    rain.uniforms.uSnow.value = theme === 'xmas' ? 1 : theme === 'hall' ? 2 : 0;
    rain.setAmount(theme === 'xmas' ? 0.7 : theme === 'hall' ? 0.3 : r, rainCount);
    splash.setAmount(r, rainCount * 0.25);
    fog();
  }
  function setEffects({ drops = 5500 } = {}) {
    rainCount = drops;
    setRain(rainK);
  }
  function setDay(on, th = '') {
    th = THEMED.includes(th) ? th : '';
    day = !!on || !!th;
    const L = LOOK[th] || (day ? LOOK.day : LOOK.night);
    U.uDay.value = day ? 1 : 0;
    U.uTung.value = th === 'tung' ? 1 : 0;
    U.uHuss.value = th === 'huss' ? 1 : 0;
    U.uXmas.value = th === 'xmas' ? 1 : 0;
    U.uHall.value = th === 'hall' ? 1 : 0;
    setTheme(th);
    if (day) {
      U.uSunCol.value.copy(L.sun);
      U.uBounce.value.copy(L.bounce);
    }
    U.uAmb.value.copy(L.amb);
    U.uFogCol.value.copy(L.fog);
    U.uSkyTop.value.copy(L.top);
    U.uSkyHor.value.copy(L.hor);
    U.uHead.value.w = day ? 0 : 1;
    glow.visible = !day || !!th; // (the themed mountains keep their lanterns lit)
    storm.t = -1;
    U.uFlash.value = 0;
    setRain(rainK);
  }
  setRain(1);

  const g2 = [0, 0];
  function update(dt, camera, car, pose) {
    U.uTime.value += dt;
    U.uCar.value.set(pose.x, pose.z, Math.sin(pose.h), Math.cos(pose.h));
    U.uCarY.value = roadHeight(pose.x, pose.z);
    U.uBrake.value += ((car.brake > 0.05 ? 1 : 0) - U.uBrake.value) * Math.min(1, dt * 12);
    if (storm.on) {
      storm.next -= dt;
      if (storm.next <= 0) {
        storm.t = 0;
        storm.next = 10 + Math.random() * 22;
        storm.thunder?.(1.5 + Math.random() * 2);
      }
    }
    if (storm.t >= 0) {
      storm.t += dt;
      const t = storm.t;
      U.uFlash.value = (Math.max(0, 1 - t / 0.12) + (t > 0.18 ? Math.max(0, 1 - (t - 0.18) / 0.35) * 0.8 : 0)) * 0.9;
      if (t > 0.6) {
        storm.t = -1;
        U.uFlash.value = 0;
      }
    }
    const cp = camera.position;
    for (const m of tileMeshes) m.visible = Math.hypot(m.userData.cx - cp.x, m.userData.cz - cp.z) < far + TILE * 0.75;
    if (!lastSort || Math.hypot(cp.x - lastSort.x, cp.z - lastSort.z) > 12) {
      sortTrees(cp);
      lastSort = { x: cp.x, z: cp.z };
    }
    spinRotors(U.uTime.value);
    rain.update(camera, dt);
    if (splash.mesh.visible) {
      roadGradeInto(pose.x, pose.z, g2);
      splash.update(camera, U.uCarY.value, g2[0], g2[1]);
    }
    sky.position.copy(cp);
    glow.material.uniforms.uScale.value = camera.userData.pxScale || 400;
  }
  // the light round the car at night (for its paint): the baked lamps nearby
  function lightAt(x, z, out) {
    const l = lightAtP(x, roadHeight(x, z) + 0.8, z);
    out[0] = l[0] * 0.6;
    out[1] = l[1] * 0.6;
    out[2] = l[2] * 0.6;
    return out;
  }
  // in the mountain's shadow? (march toward the sun over the land) 0 = sunny … 1 = shaded
  function shadeAt(x, z, y = 1.1) {
    const y0 = roadHeight(x, z) + y;
    const hl = Math.hypot(SUN_DIR.x, SUN_DIR.z);
    const tan = SUN_DIR.y / hl;
    for (let d = 6; d < 900; d *= 1.35) {
      const px = x + (SUN_DIR.x / hl) * d;
      const pz = z + (SUN_DIR.z / hl) * d;
      if (groundAt(px, pz) > y0 + d * tan) return 1;
    }
    return 0;
  }
  const props = { meshes: [...treeMeshes, ...(rotors ? [rotors] : [])], byKind: {}, setTheme, update() {} };
  const city = { group, chunks: [] };
  return {
    U,
    update,
    mirrorPass() {},
    lightAt,
    shadeAt,
    groundAt,
    setFar,
    setRain,
    setEffects,
    setDay,
    get day() {
      return day;
    },
    get theme() {
      return theme;
    },
    get fogColor() {
      return U.uFogCol.value;
    },
    get fogNear() {
      return U.uFog.value.x;
    },
    get fogFar() {
      return U.uFog.value.y;
    },
    stats,
    storm,
    props,
    city,
    sky,
    glow,
    rain,
    splash,
    beams: dummyBeams,
    holo,
    steam,
    mountain: true,
  };
}
