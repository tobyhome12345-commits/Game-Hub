// =============================================================
//  TERRAIN MESH — the whole island, streamed in around the camera
// =============================================================
//  A quadtree: the island is one big square, split into 4, then 4
//  again... Squares close to the camera are split down to 32 m tiles
//  with 1 m triangles (exactly the ones you stand on); far away, one
//  tile can be 512 m wide. Every tile is 32×32 cells, so each costs the
//  same to draw.
//  Tiles are built by the terrain worker (nearest first). While a tile
//  is missing we keep drawing what we already have, so no holes.
// =============================================================

import {
  BufferGeometry, BufferAttribute, Mesh, Group, MeshLambertMaterial, CanvasTexture, RepeatWrapping,
  LinearMipmapLinearFilter, SRGBColorSpace, NoColorSpace,
} from 'three';
import { WORLD, heightAt, SEA } from '../core/terrain.js';

const RES = 32;
// the finest tiles are 32 m with 1 m cells: 4096 m / 2^7, 16384 m / 2^9…
const maxLevel = () => Math.round(Math.log2(WORLD.size / 32));
const MAX_INFLIGHT = 4;
const KEEP = 420; // tiles kept in memory

// one shared index buffer: grid triangles split along the (0,0)-(1,1) diagonal (same as groundHeight)
function buildIndex() {
  const N = RES + 1;
  const idx = [];
  for (let j = 0; j < RES; j++) {
    for (let i = 0; i < RES; i++) {
      const a = j * N + i;
      const b = a + 1;
      const c = a + N;
      const d = c + 1;
      idx.push(a, d, b, a, c, d);
    }
  }
  // skirts: 4 edges, each joined to its pushed-down copy (wound to face outwards)
  const base = N * N;
  const edge = (k, t) => [(t) => t, (t) => RES * N + t, (t) => t * N, (t) => t * N + RES][k](t);
  const flip = [true, false, false, true]; // north, south, west, east
  for (let k = 0; k < 4; k++) {
    for (let t = 0; t < RES; t++) {
      const p0 = edge(k, t);
      const p1 = edge(k, t + 1);
      const s0 = base + k * N + t;
      const s1 = s0 + 1;
      if (flip[k]) idx.push(p0, p1, s1, p0, s1, s0);
      else idx.push(p0, s1, p1, p0, s0, s1);
    }
  }
  return new BufferAttribute(new Uint16Array(idx), 1);
}

// a tileable detail texture drawn by code: R = fine grass speckle, G = soft blotches, B = rock streaks
function detailTexture() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const img = g.createImageData(S, S);
  const rnd = (i, j, s) => {
    let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  // tileable value noise with `cells` cells across
  const vnoise = (x, y, cells, s, cellsY = cells) => {
    const fx = (x / S) * cells;
    const fy = (y / S) * cellsY;
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const w = (a) => ((a % cells) + cells) % cells;
    const wy = (a) => ((a % cellsY) + cellsY) % cellsY;
    const a = rnd(w(i), wy(j), s);
    const b = rnd(w(i + 1), wy(j), s);
    const c = rnd(w(i), wy(j + 1), s);
    const d = rnd(w(i + 1), wy(j + 1), s);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const r = 0.45 * vnoise(x, y, 64, 1) + 0.35 * vnoise(x, y, 32, 2) + 0.2 * vnoise(x, y, 128, 3);
      const gg = 0.6 * vnoise(x, y, 8, 4) + 0.4 * vnoise(x, y, 16, 5);
      // rock: a few wobbly layers, tall cracks running down, and chunky blocks
      const strata = 0.5 + 0.5 * Math.sin((y / S) * Math.PI * 2 * 4 + vnoise(x, y, 8, 6) * 7);
      const cracks = vnoise(x, y, 48, 9, 6);
      const crack = Math.min(1, Math.abs(cracks - 0.5) * 6);
      const b = 0.25 * strata + 0.3 * vnoise(x, y, 16, 7) + 0.15 * vnoise(x, y, 128, 8) + 0.3 * crack;
      const k = (y * S + x) * 4;
      img.data[k] = r * 255;
      img.data[k + 1] = gg * 255;
      img.data[k + 2] = b * 255;
      img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(cv);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 4;
  t.colorSpace = NoColorSpace;
  return t;
}

export function terrainMaterial() {
  const m = new MeshLambertMaterial({ vertexColors: true });
  const u = { detailMap: { value: detailTexture() }, time: { value: 0 } };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('void main() {', 'varying vec3 vWPos;\nvarying vec3 vWNor;\nvoid main() {')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vWNor = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'uniform sampler2D detailMap;\nuniform float time;\nvarying vec3 vWPos;\nvarying vec3 vWNor;\nvoid main() {')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 n = normalize(vWNor);
          float dist = length(vWPos - cameraPosition);
          float near = 1.0 - smoothstep(25.0, 160.0, dist);
          // big soft blotches everywhere (breaks up flat colour far away)
          float blot = texture2D(detailMap, vWPos.xz * 0.006).g;
          diffuseColor.rgb *= 0.86 + 0.28 * blot;
          // close up: fine speckle on the ground, streaky rock on cliffs (triplanar)
          float fine = texture2D(detailMap, vWPos.xz * 0.31).r * 0.6 + texture2D(detailMap, vWPos.xz * 0.077).r * 0.4;
          vec3 w = abs(n);
          float sx = texture2D(detailMap, vec2(vWPos.z * 0.055, vWPos.y * 0.075)).b;
          float sz = texture2D(detailMap, vec2(vWPos.x * 0.055, vWPos.y * 0.075)).b;
          float side = (sx * w.x + sz * w.z) / max(w.x + w.z, 0.001);
          float steep = 1.0 - smoothstep(0.62, 0.86, n.y);
          float d = mix(0.78 + 0.44 * fine, 0.7 + 0.6 * side, steep);
          diffuseColor.rgb *= mix(1.0, d, near * 0.85 + 0.15);
          // foam where the water laps the shore
          float wave = 0.12 * sin(time * 0.9 + vWPos.x * 0.05 + vWPos.z * 0.04);
          float band = 1.0 - smoothstep(0.0, 0.32, abs(vWPos.y - wave - 0.04));
          float froth = smoothstep(0.35, 0.75, texture2D(detailMap, vWPos.xz * 0.11 + vec2(time * 0.02, 0.0)).r + band * 0.4);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 0.98), band * froth * 0.85 * step(-1.0, vWPos.y));
        }`,
      );
  };
  m.customProgramCacheKey = () => 'wr-terrain-v2';
  return m;
}

export function createTerrain({ worker }) {
  const group = new Group();
  group.name = 'terrain';
  const material = terrainMaterial();
  const index = buildIndex();
  const tiles = new Map(); // key -> { mesh, used, level }
  const queue = []; // { key, x0, z0, size, d }
  const queued = new Set();
  const inflight = new Set();
  let frame = 0;
  let viewDist = 2200;
  let split = 1.15;
  let built = 0;

  worker.addEventListener('message', (e) => {
    const m = e.data;
    if (m.type !== 'tile') return;
    inflight.delete(m.key);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(m.pos, 3));
    g.setAttribute('normal', new BufferAttribute(m.nor, 3));
    g.setAttribute('color', new BufferAttribute(m.col, 3));
    g.setIndex(index);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    const mesh = new Mesh(g, material);
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    group.add(mesh);
    tiles.set(m.key, { mesh, used: frame, level: m.level });
    built++;
  });

  const keyOf = (level, ix, iz) => `${level}:${ix}:${iz}`;

  function request(level, ix, iz, x0, z0, size, d) {
    const key = keyOf(level, ix, iz);
    if (tiles.has(key) || inflight.has(key) || queued.has(key)) return;
    queued.add(key);
    queue.push({ key, level, x0, z0, size, d });
  }

  // how far the camera is from a tile's square (flat), plus a bit for its height ABOVE the ground
  // (not its height above the sea: standing on a 1 km mountain, the tiles under your feet must
  // still be the finest ones, the same 1 m triangles you stand on)
  let cx = 0;
  let cz = 0;
  let cy = 0; // camera height above the ground
  let top = 7;
  function dist(x0, z0, size) {
    const dx = Math.max(x0 - cx, 0, cx - (x0 + size));
    const dz = Math.max(z0 - cz, 0, cz - (z0 + size));
    return Math.hypot(dx, dz, Math.max(0, cy - 110) * 0.5);
  }

  const show = [];
  const wantSplit = (level, x0, z0, size) => level < top && dist(x0, z0, size) < size * split;
  const has = (level, ix, iz) => tiles.has(keyOf(level, ix, iz));

  // can this square be drawn without holes?
  function ready(level, ix, iz, x0, z0, size) {
    if (dist(x0, z0, size) > viewDist + size) return true; // too far: nothing to draw
    if (wantSplit(level, x0, z0, size)) {
      const h = size / 2;
      let all = true;
      for (let q = 0; q < 4; q++) {
        const qx = q & 1;
        const qz = q >> 1;
        if (!ready(level + 1, ix * 2 + qx, iz * 2 + qz, x0 + qx * h, z0 + qz * h, h)) all = false;
      }
      return all || has(level, ix, iz);
    }
    if (has(level, ix, iz)) return true;
    for (let q = 0; q < 4; q++) if (!has(level + 1, ix * 2 + (q & 1), iz * 2 + (q >> 1))) return false;
    return true;
  }

  // draw = false: only ask the worker for tiles (used under a coarser stand-in tile)
  function visit(level, ix, iz, x0, z0, size, draw) {
    const d = dist(x0, z0, size);
    if (d > viewDist + size) return;
    const key = keyOf(level, ix, iz);
    if (wantSplit(level, x0, z0, size)) {
      const h = size / 2;
      let all = true;
      for (let q = 0; q < 4; q++) {
        const qx = q & 1;
        const qz = q >> 1;
        if (!ready(level + 1, ix * 2 + qx, iz * 2 + qz, x0 + qx * h, z0 + qz * h, h)) all = false;
      }
      const standIn = !all && tiles.has(key);
      if (standIn && draw) show.push(key); // children still being built: draw this coarser tile meanwhile
      for (let q = 0; q < 4; q++) {
        const qx = q & 1;
        const qz = q >> 1;
        visit(level + 1, ix * 2 + qx, iz * 2 + qz, x0 + qx * h, z0 + qz * h, h, draw && !standIn);
      }
      return;
    }
    if (tiles.has(key)) {
      if (draw) show.push(key);
      return;
    }
    request(level, ix, iz, x0, z0, size, d);
    // merging: the 4 finer tiles are still here, keep them until this one arrives
    if (!draw) return;
    let kids = true;
    for (let q = 0; q < 4; q++) if (!has(level + 1, ix * 2 + (q & 1), iz * 2 + (q >> 1))) kids = false;
    if (kids) for (let q = 0; q < 4; q++) show.push(keyOf(level + 1, ix * 2 + (q & 1), iz * 2 + (q >> 1)));
  }

  function update(camX, camY, camZ) {
    frame++;
    cx = camX;
    cy = camY - Math.max(heightAt(camX, camZ), SEA);
    cz = camZ;
    top = maxLevel();
    for (const t of tiles.values()) t.mesh.visible = false;
    show.length = 0;
    queue.length = 0;
    queued.clear();
    visit(0, 0, 0, -WORLD.half, -WORLD.half, WORLD.size, true);
    for (const k of show) {
      const t = tiles.get(k);
      t.mesh.visible = true;
      t.used = frame;
    }
    // send the nearest requests to the worker
    queue.sort((a, b) => a.d - b.d);
    for (const q of queue) {
      if (inflight.size >= MAX_INFLIGHT) break;
      inflight.add(q.key);
      worker.postMessage({ type: 'tile', key: q.key, level: q.level, x0: q.x0, z0: q.z0, size: q.size });
    }
    // forget tiles we haven't drawn for a while
    if (tiles.size > KEEP) {
      const old = [...tiles.entries()].filter(([, t]) => !t.mesh.visible).sort((a, b) => a[1].used - b[1].used);
      for (let i = 0; i < old.length && tiles.size > KEEP; i++) {
        const [k, t] = old[i];
        group.remove(t.mesh);
        t.mesh.geometry.dispose();
        tiles.delete(k);
      }
    }
  }

  return {
    group,
    material,
    update,
    // true once everything near the camera is built (loading screen waits for this)
    ready: () => ready(0, 0, 0, -WORLD.half, -WORLD.half, WORLD.size),
    stats: () => ({ tiles: tiles.size, drawn: show.length, inflight: inflight.size, built }),
    setViewDistance(d) {
      viewDist = d;
    },
    setDetail(k) {
      split = k;
    },
  };
}
