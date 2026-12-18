// =============================================================
//  CITY — draws the Neon Docks District (simple + cheap on purpose)
// =============================================================
//  Everything static is merged into a handful of meshes:
//   • ground   — dark asphalt plane
//   • walls    — every building / sidewalk / wall / barrier (window texture × vertex colour)
//   • glow     — every neon strip, lane line and sign (unlit, bright → bloom loves it)
//   • sky      — gradient dome + stars + moon (follows the camera)
//   • sea      — dark water north of the quay
//  Cones are one InstancedMesh (they move). Lighting is "baked": the
//  world uses unlit materials, only the car is lit.
// =============================================================

import {
  BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, Group, PlaneGeometry, CanvasTexture,
  RepeatWrapping, SRGBColorSpace, Color, SphereGeometry, BufferAttribute, BackSide, Points, PointsMaterial,
  CircleGeometry, InstancedMesh, ConeGeometry, CylinderGeometry, Object3D, MeshStandardMaterial, LinearMipmapLinearFilter,
} from 'three';
import { LINES, STREET, quayZ } from '../core/track.js';

export const NEON = {
  cyan: '#22e5ff',
  pink: '#ff3d9a',
  violet: '#a35bff',
  yellow: '#ffd23f',
  orange: '#ff8a2b',
  green: '#3dff9a',
};
const NEON_LIST = [NEON.cyan, NEON.pink, NEON.violet, NEON.yellow, NEON.green, NEON.orange];

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// a little mesh builder: boxes / quads with colours (+ uvs for the window texture)
function builder(withUv) {
  const pos = [];
  const col = [];
  const uv = [];
  const quad = (a, b, c, d, color, uvs) => {
    for (const p of [a, b, c, a, c, d]) pos.push(p[0], p[1], p[2]);
    for (let i = 0; i < 6; i++) col.push(color.r, color.g, color.b);
    if (withUv) {
      const u = uvs || [[0.01, 0.99], [0.01, 0.99], [0.01, 0.99], [0.01, 0.99]];
      for (const k of [0, 1, 2, 0, 2, 3]) uv.push(u[k][0], u[k][1]);
    }
  };
  // an upright box: centre (x, z), half sizes (hx, hz), from y0 to y1, turned by rot (same sense as the track)
  // wallUv = metres per texture tile (null = plain)
  const box = (x, z, hx, hz, y0, y1, rot, color, opts = {}) => {
    const ux = Math.cos(rot);
    const uz = -Math.sin(rot);
    const vx = Math.sin(rot);
    const vz = Math.cos(rot);
    const P = (a, b, y) => [x + ux * hx * a + vx * hz * b, y, z + uz * hx * a + vz * hz * b];
    const sides = [
      [[-1, 1], [1, 1], 2 * hx],
      [[1, 1], [1, -1], 2 * hz],
      [[1, -1], [-1, -1], 2 * hx],
      [[-1, -1], [-1, 1], 2 * hz],
    ];
    const side = opts.side || color;
    const tw = opts.tile || 0;
    const off = opts.uOff || 0;
    for (const [[a0, b0], [a1, b1], len] of sides) {
      let uvs = null;
      if (tw) {
        const u0 = off;
        const u1 = off + len / tw;
        const v0 = y0 / tw;
        const v1 = y1 / tw;
        uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      }
      quad(P(a0, b0, y0), P(a1, b1, y0), P(a1, b1, y1), P(a0, b0, y1), side, uvs);
    }
    if (opts.top !== false) quad(P(-1, 1, y1), P(1, 1, y1), P(1, -1, y1), P(-1, -1, y1), opts.topColor || color);
  };
  // a flat strip on the ground (or any height) from (x0, z0) to (x1, z1), w wide
  const strip = (x0, z0, x1, z1, w, y, color) => {
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const nx = (-(z1 - z0) / len) * (w / 2);
    const nz = ((x1 - x0) / len) * (w / 2);
    quad([x0 + nx, y, z0 + nz], [x1 + nx, y, z1 + nz], [x1 - nx, y, z1 - nz], [x0 - nx, y, z0 - nz], color); // (wound to face up)
  };
  // an upright ring / cylinder wall (n sides)
  const ring = (x, z, r, y0, y1, color, n = 32, tile = 0) => {
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      const p0 = [x + Math.cos(a0) * r, z + Math.sin(a0) * r];
      const p1 = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
      let uvs = null;
      if (tile) {
        const seg = (2 * Math.PI * r) / n / tile;
        uvs = [[k * seg, y0 / tile], [(k + 1) * seg, y0 / tile], [(k + 1) * seg, y1 / tile], [k * seg, y1 / tile]];
      }
      quad([p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], color, uvs);
    }
  };
  const disc = (x, z, r, y, color, n = 32) => {
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      for (const p of [[x, y, z], [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r], [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r]]) pos.push(...p);
      for (let i = 0; i < 3; i++) col.push(color.r, color.g, color.b);
      if (withUv) uv.push(0.01, 0.99, 0.01, 0.99, 0.01, 0.99);
    }
  };
  const geometry = () => {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    if (withUv) g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.computeBoundingSphere();
    return g;
  };
  return { quad, box, strip, ring, disc, geometry };
}

// window texture: one tile = 8 × 8 m (4 floors × 4 windows), lit at random
function windowTexture() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#16142c';
  g.fillRect(0, 0, S, S);
  const r = rng(99);
  const cols = 8;
  const rows = 8;
  const cw = S / cols;
  const ch = S / rows;
  for (let j = 0; j < rows; j++) {
    // floor slab line
    g.fillStyle = '#0c0b1a';
    g.fillRect(0, j * ch, S, ch * 0.16);
    for (let i = 0; i < cols; i++) {
      const lit = r();
      let c = '#1d1b38';
      if (lit > 0.55) c = ['#ffd9a0', '#9fe8ff', '#ffb0d8', '#fff1c8', '#c7b3ff'][Math.floor(r() * 5)];
      else if (lit > 0.42) c = '#3a3466';
      g.fillStyle = c;
      g.globalAlpha = lit > 0.55 ? 0.55 + r() * 0.45 : 1;
      g.fillRect(i * cw + cw * 0.18, j * ch + ch * 0.3, cw * 0.64, ch * 0.55);
      g.globalAlpha = 1;
    }
  }
  // a dark corner for roofs / plain parts (uv 0.01, 0.99)
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 6, 6);
  const t = new CanvasTexture(cv);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  t.minFilter = LinearMipmapLinearFilter;
  return t;
}

function asphaltTexture() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#17172a';
  g.fillRect(0, 0, S, S);
  const r = rng(7);
  for (let k = 0; k < 9000; k++) {
    const v = 18 + r() * 26;
    g.fillStyle = `rgb(${v},${v},${v + 14})`;
    g.fillRect(r() * S, r() * S, 1 + r() * 1.5, 1 + r() * 1.5);
  }
  const t = new CanvasTexture(cv);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(95, 95);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function makeSky() {
  const group = new Group();
  const R = 900;
  const geo = new SphereGeometry(R, 24, 12);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const top = new Color('#05040f');
  const mid = new Color('#1a1040');
  const horizon = new Color('#3b1c5a');
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / R;
    if (t < 0.15) c.copy(horizon).lerp(mid, Math.max(0, t) / 0.15);
    else c.copy(mid).lerp(top, Math.min(1, (t - 0.15) / 0.6));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  const dome = new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
  dome.renderOrder = -2;
  group.add(dome);
  const r = rng(3);
  const sp = [];
  for (let k = 0; k < 420; k++) {
    const a = r() * Math.PI * 2;
    const e = 0.2 + r() * 1.2;
    sp.push(Math.cos(a) * Math.cos(e) * 860, Math.sin(e) * 860, Math.sin(a) * Math.cos(e) * 860);
  }
  const sg = new BufferGeometry();
  sg.setAttribute('position', new Float32BufferAttribute(sp, 3));
  const stars = new Points(sg, new PointsMaterial({ color: '#cfd6ff', size: 2, sizeAttenuation: false, fog: false, depthWrite: false }));
  stars.renderOrder = -1;
  group.add(stars);
  const moon = new Mesh(new CircleGeometry(40, 32), new MeshBasicMaterial({ color: new Color('#f3eaff').multiplyScalar(1.4), fog: false, depthWrite: false }));
  moon.position.set(-380, 420, -620);
  moon.lookAt(0, 0, 0);
  moon.renderOrder = -1;
  group.add(moon);
  return group;
}

export function buildCity(track) {
  const group = new Group();
  const W = builder(true); // walls (window texture)
  const G = builder(false); // glow
  const r = rng(2024);
  const C = (hex, k = 1) => new Color(hex).multiplyScalar(k);
  const neon = () => NEON_LIST[Math.floor(r() * NEON_LIST.length)];

  const walk = C('#24223d'); // sidewalk
  const walkTop = C('#2c2a48');
  for (const s of track.shapes) {
    if (s.kind === 'block') {
      // sidewalk slab = the collision footprint; the curb glows
      W.box(s.x, s.z, s.hx, s.hz, 0, 0.2, 0, walk, { topColor: walkTop });
      const accent = C(neon(), 1.6);
      const y = 0.22;
      const x0 = s.x - s.hx + 0.15;
      const x1 = s.x + s.hx - 0.15;
      const z0 = s.z - s.hz + 0.15;
      const z1 = s.z + s.hz - 0.15;
      G.strip(x0, z0, x1, z0, 0.18, y, accent);
      G.strip(x1, z0, x1, z1, 0.18, y, accent);
      G.strip(x1, z1, x0, z1, 0.18, y, accent);
      G.strip(x0, z1, x0, z0, 0.18, y, accent);
      // buildings: 1–4 on the block, inset from the curb
      const inset = 3.2;
      const bx = s.hx - inset;
      const bz = s.hz - inset;
      const split = r();
      const parts = [];
      if (split < 0.3 || bx < 18 || bz < 18) parts.push([s.x, s.z, bx, bz]);
      else if (split < 0.65) {
        const k = 0.35 + r() * 0.3;
        if (bx > bz) {
          const a = bx * 2 * k;
          parts.push([s.x - bx + a / 2, s.z, a / 2 - 0.8, bz], [s.x - bx + a + (bx * 2 - a) / 2, s.z, (bx * 2 - a) / 2 - 0.8, bz]);
        } else {
          const a = bz * 2 * k;
          parts.push([s.x, s.z - bz + a / 2, bx, a / 2 - 0.8], [s.x, s.z - bz + a + (bz * 2 - a) / 2, bx, (bz * 2 - a) / 2 - 0.8]);
        }
      } else {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push([s.x + (sx * bx) / 2, s.z + (sz * bz) / 2, bx / 2 - 0.8, bz / 2 - 0.8]);
      }
      for (const [px, pz, hx, hz] of parts) {
        const h = 14 + Math.pow(r(), 1.6) * 70;
        const tint = C(['#c9c3ff', '#ffd6e8', '#bfeaff', '#e9e2ff'][Math.floor(r() * 4)], 0.95 + r() * 0.2);
        W.box(px, pz, hx, hz, 0.2, h, 0, tint, { tile: 8, uOff: r() * 7, topColor: C('#141228') });
        // neon: a glowing band near the bottom (shop fronts) + roof rim + corner strips
        const nc = C(neon(), 1.8);
        const y = 3.2 + r() * 1.2;
        G.box(px, pz, hx + 0.12, hz + 0.12, y, y + 0.35, 0, nc, { top: false });
        G.box(px, pz, hx + 0.1, hz + 0.1, h - 0.4, h, 0, C(neon(), 1.4), { top: false });
        if (r() < 0.5) {
          for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) G.box(px + sx * hx, pz + sz * hz, 0.18, 0.18, 4, h - 0.4, 0, C(neon(), 1.2), { top: false });
        }
        // a big sign on one side (sometimes)
        if (r() < 0.45 && h > 22) {
          const side = Math.floor(r() * 4);
          const sw = Math.min(hx, hz) * 0.9;
          const sy = 8 + r() * (h - 18);
          const sc = C(neon(), 2.2);
          const off = 0.25;
          if (side === 0) G.quad([px - sw, sy, pz + hz + off], [px + sw, sy, pz + hz + off], [px + sw, sy + 3, pz + hz + off], [px - sw, sy + 3, pz + hz + off], sc);
          if (side === 1) G.quad([px + sw, sy, pz - hz - off], [px - sw, sy, pz - hz - off], [px - sw, sy + 3, pz - hz - off], [px + sw, sy + 3, pz - hz - off], sc);
          if (side === 2) G.quad([px + hx + off, sy, pz + sw], [px + hx + off, sy, pz - sw], [px + hx + off, sy + 3, pz - sw], [px + hx + off, sy + 3, pz + sw], sc);
          if (side === 3) G.quad([px - hx - off, sy, pz - sw], [px - hx - off, sy, pz + sw], [px - hx - off, sy + 3, pz + sw], [px - hx - off, sy + 3, pz - sw], sc);
        }
      }
    } else if (s.kind === 'wall') {
      W.box(s.x, s.z, s.hx, s.hz, 0, 4, s.rot, C('#2a2746'), { tile: 0, topColor: C('#3a3660') });
      // glowing line along the inner top edges
      G.box(s.x, s.z, s.hx + 0.05, s.hz + 0.05, 3.6, 3.9, s.rot, C(NEON.violet, 1.6), { top: false });
    } else if (s.kind === 'sea') {
      W.box(s.x, s.z, s.hx, s.hz, -1, 1.3, s.rot, C('#2a2a44'), { topColor: C('#3d3b5e') });
      G.box(s.x, s.z, s.hx + 0.04, s.hz + 0.04, 1.0, 1.25, s.rot, C(NEON.cyan, 1.5), { top: false });
    } else if (s.kind === 'barrier') {
      // jersey barrier: grey block with neon stripes
      W.box(s.x, s.z, s.hx, s.hz, 0, 1.0, s.rot, C('#b9b6cc', 0.5), { topColor: C('#5a5770') });
      G.box(s.x, s.z, s.hx + 0.03, s.hz + 0.03, 0.55, 0.75, s.rot, C(NEON.yellow, 1.7), { top: false });
    } else if (s.kind === 'tower') {
      W.ring(s.x, s.z, s.r, 0, 160, C('#cfc8ff'), 40, 8);
      W.disc(s.x, s.z, s.r, 160, C('#141228'), 40);
      for (let y = 10; y < 160; y += 22) G.ring(s.x, s.z, s.r + 0.15, y, y + 0.6, C(y % 44 < 22 ? NEON.pink : NEON.cyan, 1.8), 40);
      G.ring(s.x, s.z, s.r + 0.2, 0.2, 0.55, C(NEON.yellow, 1.6), 40);
    } else if (s.kind === 'island') {
      W.ring(s.x, s.z, s.r, 0, 0.7, C('#3a3660'), 48);
      W.disc(s.x, s.z, s.r, 0.7, C('#1a3a3a'), 48);
      G.ring(s.x, s.z, s.r + 0.05, 0.45, 0.65, C(NEON.cyan, 1.8), 48);
      // a glowing fountain sculpture: rings on a pillar
      W.ring(s.x, s.z, 2.2, 0.7, 14, C('#bfbadf'), 16);
      for (let k = 0; k < 4; k++) G.ring(s.x, s.z, 4 + k * 2.6, 3 + k * 2.4, 3.3 + k * 2.4, C(k % 2 ? NEON.pink : NEON.violet, 1.9), 32);
      G.disc(s.x, s.z, s.r - 1.5, 0.72, C('#0f6a7a', 0.7), 48);
    } else if (s.kind === 'planter') {
      W.ring(s.x, s.z, s.r, 0, 0.8, C('#3a3660'), 20);
      W.disc(s.x, s.z, s.r, 0.8, C('#1b4030'), 20);
      G.ring(s.x, s.z, s.r + 0.04, 0.55, 0.72, C(NEON.green, 1.7), 20);
    }
  }

  // ---- road markings ----
  const half = STREET / 2;
  const lim = LINES[LINES.length - 1];
  const isRoad = (x, z) => !track.shapes.some((s) => s.kind === 'block' && Math.abs(x - s.x) < s.hx + 0.5 && Math.abs(z - s.z) < s.hz + 0.5);
  const dash = C('#d8d4ff', 0.55);
  const inPlaza = (x, z) => Math.abs(x) < 110 + half && Math.abs(z) < 110 + half;
  const inLot = (x, z) => x > 110 - half && z > 110 - half;
  for (const L of LINES) {
    for (let t = -lim; t < lim; t += 6) {
      // north-south street at x = L, then east-west at z = L
      for (const [x0, z0, x1, z1] of [[L, t, L, t + 3], [t, L, t + 3, L]]) {
        const mx = (x0 + x1) / 2;
        const mz = (z0 + z1) / 2;
        // skip intersections, the plaza and the lot
        const nearX = LINES.some((q) => Math.abs(mx - q) < half + 2);
        const nearZ = LINES.some((q) => Math.abs(mz - q) < half + 2);
        if (nearX && nearZ) continue;
        if (inPlaza(mx, mz) || inLot(mx, mz)) continue;
        if (!isRoad(mx, mz)) continue;
        G.strip(x0, z0, x1, z1, 0.22, 0.02, dash);
      }
    }
  }
  // plaza: a big glowing ring round the island + a drift-lot grid
  for (const [rr, col] of [[34, NEON.cyan], [60, NEON.pink]]) {
    const n = 64;
    for (let k = 0; k < n; k += 1) {
      if (k % 2) continue;
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      G.strip(Math.cos(a0) * rr, Math.sin(a0) * rr, Math.cos(a1) * rr, Math.sin(a1) * rr, 0.3, 0.025, C(col, 0.9));
    }
  }
  for (let x = 110; x <= 330; x += 22) G.strip(x, 100, x, 340, 0.12, 0.02, C(NEON.violet, 0.45));
  for (let z = 110; z <= 330; z += 22) G.strip(100, z, 340, z, 0.12, 0.02, C(NEON.violet, 0.45));
  void isRoad;

  // ---- skyline outside the walls (no collision, never reachable) ----
  for (let k = 0; k < 110; k++) {
    const a = (k / 110) * Math.PI * 2 + r() * 0.03;
    const dist = 420 + r() * 220;
    const x = Math.cos(a) * dist;
    const z = Math.sin(a) * dist;
    if (z < -380) {
      if (r() < 0.6) continue; // fewer over the sea (far shore)
    }
    const hx = 10 + r() * 16;
    const hz = 10 + r() * 16;
    const h = 40 + r() * 150;
    W.box(x, z, hx, hz, -2, h, r(), C('#a9a3e0', 0.8), { tile: 8, uOff: r() * 7, topColor: C('#141228') });
    if (r() < 0.6) G.box(x, z, hx + 0.1, hz + 0.1, h - 1, h, 0, C(neon(), 1.4), { top: false });
  }

  // ---- meshes ----
  const winTex = windowTexture();
  const walls = new Mesh(W.geometry(), new MeshBasicMaterial({ map: winTex, vertexColors: true }));
  const glow = new Mesh(G.geometry(), new MeshBasicMaterial({ vertexColors: true, fog: true }));
  const ground = new Mesh(new PlaneGeometry(1600, 1600), new MeshBasicMaterial({ map: asphaltTexture(), color: '#b8b6d0' }));
  ground.rotation.x = -Math.PI / 2;
  ground.material.map.repeat.set(200, 200);
  // sea: north of the quay
  const sea = new Mesh(new PlaneGeometry(1800, 700), new MeshBasicMaterial({ color: '#07142a' }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, 0.01, -370 - 350 + 0);
  // (the ground stops being visible under the sea because the sea sits just above it)
  void quayZ;
  group.add(ground, sea, walls, glow);

  // ---- cones (they move: one InstancedMesh) ----
  const coneGeo = new ConeGeometry(0.26, 0.75, 12, 1, false);
  coneGeo.translate(0, 0.375 + 0.04, 0);
  const base = new CylinderGeometry(0.34, 0.34, 0.06, 4);
  base.rotateY(Math.PI / 4);
  base.translate(0, 0.03, 0);
  const cg = mergeSimple([coneGeo, base]);
  // stripe: vertex colours by height
  const p = cg.attributes.position;
  const cc = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const white = y > 0.36 && y < 0.52;
    const c = white ? C('#ffffff', 1.3) : C(NEON.orange, 1.15);
    cc.set([c.r, c.g, c.b], i * 3);
  }
  cg.setAttribute('color', new BufferAttribute(cc, 3));
  const cones = new InstancedMesh(cg, new MeshBasicMaterial({ vertexColors: true }), Math.max(1, track.cones.length));
  cones.count = track.cones.length;
  cones.frustumCulled = false;
  group.add(cones);
  const tmp = new Object3D();
  function updateCones(list) {
    for (let i = 0; i < list.length; i++) {
      const k = list[i];
      tmp.position.set(k.x, 0, k.z);
      tmp.rotation.set(0, k.ang, 0);
      if (k.down) {
        // knocked over: lie on its side, rolling
        tmp.rotation.set(Math.PI / 2, k.ang, 0, 'YXZ');
        tmp.position.y = 0.26;
      }
      tmp.updateMatrix();
      cones.setMatrixAt(i, tmp.matrix);
    }
    cones.instanceMatrix.needsUpdate = true;
  }

  const sky = makeSky();
  return { group, sky, updateCones, walls, glow, ground };
}

// merge a few non-indexed-or-indexed geometries (position only)
function mergeSimple(list) {
  const pos = [];
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...g.attributes.position.array);
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3));
  return out;
}

// the lit materials (car) get this for reflections
export function carMaterial(color, env) {
  return new MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.32, envMap: env, envMapIntensity: 1.2 });
}
