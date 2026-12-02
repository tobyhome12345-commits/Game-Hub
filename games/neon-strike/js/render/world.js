// =============================================================
//  WORLD LOOKS — turns the height grid into a neon city at night
// =============================================================
//  Lighting is "baked": when the map loads, we work out how much
//  neon light hits every corner of every surface and store it as a
//  colour. While playing, the GPU just paints those colours — no
//  real-time lights needed, which keeps laptops cool.
//  Surfaces get their own drawn-by-code textures (floor tiles, wall
//  panels, crates, metal grating) and bright top edges so blocks
//  don't look like plain boxes. Decorations live in decor.js.
// =============================================================

import {
  Scene, FogExp2, Color, Group, Mesh, Points, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial,
  PointsMaterial, CanvasTexture, SphereGeometry, CircleGeometry, CylinderGeometry, RingGeometry, InstancedMesh,
  Object3D, HemisphereLight, DirectionalLight, RepeatWrapping, SRGBColorSpace, AdditiveBlending, BackSide,
  DoubleSide, BufferAttribute,
} from 'three';
import { K } from '../map.js';
import { buildDecor } from './decor.js';

export const NEON = {
  cyan: '#22e5ff',
  pink: '#ff3d9a',
  violet: '#a35bff',
  yellow: '#ffd23f',
  orange: '#ff8a2b',
  green: '#3dff9a',
  A: '#22d3ee', // team A (north)
  B: '#ff3d71', // team B (south)
};

const ALBEDO = {
  [K.STREET]: '#262842',
  [K.PLAZA]: '#2f3252',
  [K.BASE]: '#22263c',
  [K.ROOF]: '#2c2746',
  [K.BUILD]: '#1d1e33',
  [K.TOWER]: '#15162a',
  [K.CRATE]: '#3d3360',
  [K.STALL]: '#4b2f45',
  [K.KIOSK]: '#29405a',
  [K.LOWWALL]: '#363a63',
  [K.PILLAR]: '#2b2f52',
  [K.RAMP]: '#34385c',
  [K.PLATFORM]: '#33386a',
  [K.WALL]: '#272a48',
  [K.DOCK]: '#3a3452',
};

// which surface texture each kind of block uses
const SURF = { floor: 0, wall: 1, crate: 2, metal: 3 };
const GROUND = new Set([K.STREET, K.PLAZA, K.BASE, K.DOCK]);
function surfaceOf(k, top) {
  if (k === K.CRATE || k === K.STALL || k === K.KIOSK) return SURF.crate;
  if (k === K.RAMP || k === K.PLATFORM) return SURF.metal;
  if (top && GROUND.has(k)) return SURF.floor;
  return SURF.wall;
}

// ---------------------------------------------------------------
//  Light baking helpers
// ---------------------------------------------------------------
function makeLightBins(map) {
  // sample every neon strip every ~2 m (+ signs) into a coarse grid
  const lights = [];
  const col = new Color();
  for (const s of map.strips) {
    const y1 = s.y1 ?? s.y;
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0, y1 - s.y);
    const n = Math.max(1, Math.round(len / 2));
    col.set(NEON[s.c]);
    const high = s.y > 8;
    const floorLine = s.y < 0.1 && y1 < 0.1;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      lights.push({
        x: s.x0 + (s.x1 - s.x0) * t, y: s.y + (y1 - s.y) * t + (floorLine ? 0.6 : 0), z: s.z0 + (s.z1 - s.z0) * t,
        r: col.r, g: col.g, b: col.b,
        R: high ? 14 : floorLine ? 3.5 : 9, I: high ? 0.6 : floorLine ? 0.6 : 1,
      });
    }
  }
  for (const s of map.signs) {
    col.set(NEON[s.c]);
    lights.push({ x: s.x, y: s.y, z: s.z, r: col.r, g: col.g, b: col.b, R: 10, I: 1.1 });
  }
  for (const p of map.pads) {
    col.set(NEON.green);
    lights.push({ x: p.x, y: map.heightAt(p.x, p.z) + 0.3, z: p.z, r: col.r, g: col.g, b: col.b, R: 5, I: 0.9 });
  }
  const BIN = 8;
  const bins = new Map();
  for (const L of lights) {
    const bi = Math.floor(L.x / BIN);
    const bj = Math.floor(L.z / BIN);
    for (let dj = -2; dj <= 2; dj++)
      for (let di = -2; di <= 2; di++) {
        const key = (bi + di) * 1000 + (bj + dj);
        if (!bins.has(key)) bins.set(key, []);
        bins.get(key).push(L);
      }
  }
  return (x, z) => bins.get(Math.floor(x / BIN) * 1000 + Math.floor(z / BIN)) || [];
}

const MOON = { x: 0.35, y: 0.82, z: 0.45 };
function bake(out, near, x, y, z, nx, ny, nz, ao) {
  // night ambient + soft moonlight
  const moon = Math.max(0, nx * MOON.x + ny * MOON.y + nz * MOON.z);
  let r = 0.22 + moon * 0.2;
  let g = 0.21 + moon * 0.22;
  let b = 0.36 + moon * 0.34;
  for (const L of near) {
    const dx = L.x - x;
    const dy = L.y - y;
    const dz = L.z - z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-3;
    if (d > L.R) continue;
    const f = (1 - d / L.R) ** 2;
    const facing = Math.max(0, (dx * nx + dy * ny + dz * nz) / d) * 0.75 + 0.25;
    const k = L.I * f * facing * 3.4;
    r += L.r * k;
    g += L.g * k;
    b += L.b * k;
  }
  out[0] = r * ao;
  out[1] = g * ao;
  out[2] = b * ao;
}

// ---------------------------------------------------------------
//  Textures (drawn with code, no image files). They are light grey
//  so the baked neon colour shows through; they add the detail.
// ---------------------------------------------------------------
let seed = 99;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function canvasTex(size, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const grime = (x, s, n, a = 0.1) => {
  for (let k = 0; k < n; k++) {
    const r = 4 + rnd() * s * 0.08;
    const cx = rnd() * s;
    const cy = rnd() * s;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(30,25,50,${a * rnd()})`);
    g.addColorStop(1, 'rgba(30,25,50,0)');
    x.fillStyle = g;
    x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
};

// 2 x 2 floor tiles per texture (texture = 2 m, so tiles are 1 m)
function floorTexture() {
  return canvasTex(256, (x, s) => {
    x.fillStyle = '#9d9db0';
    x.fillRect(0, 0, s, s);
    for (let ty = 0; ty < 2; ty++)
      for (let tx = 0; tx < 2; tx++) {
        const v = 222 + Math.floor(rnd() * 26);
        x.fillStyle = `rgb(${v},${v},${v + 8})`;
        x.fillRect(tx * 128 + 3, ty * 128 + 3, 122, 122);
        // bevel: light top-left edge, dark bottom-right edge
        x.fillStyle = 'rgba(255,255,255,0.55)';
        x.fillRect(tx * 128 + 3, ty * 128 + 3, 122, 2);
        x.fillRect(tx * 128 + 3, ty * 128 + 3, 2, 122);
        x.fillStyle = 'rgba(70,70,100,0.35)';
        x.fillRect(tx * 128 + 3, ty * 128 + 123, 122, 2);
        x.fillRect(tx * 128 + 123, ty * 128 + 3, 2, 122);
        // inner panel line
        x.strokeStyle = 'rgba(120,120,150,0.25)';
        x.strokeRect(tx * 128 + 18, ty * 128 + 18, 92, 92);
      }
    grime(x, s, 40, 0.16);
    // speckles
    for (let k = 0; k < 400; k++) {
      x.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '60,60,90'},${rnd() * 0.12})`;
      x.fillRect(rnd() * s, rnd() * s, 2, 2);
    }
    // a little crack
    x.strokeStyle = 'rgba(60,60,90,0.35)';
    x.beginPath();
    let cx = 150;
    let cy = 30;
    x.moveTo(cx, cy);
    for (let k = 0; k < 6; k++) x.lineTo((cx += 6 + rnd() * 8), (cy += rnd() * 14 - 4));
    x.stroke();
  });
}

// concrete / metal wall panels (texture = 2 m)
function wallTexture() {
  return canvasTex(256, (x, s) => {
    x.fillStyle = '#d6d6e2';
    x.fillRect(0, 0, s, s);
    for (let py = 0; py < 2; py++)
      for (let px = 0; px < 2; px++) {
        const v = 205 + Math.floor(rnd() * 40);
        x.fillStyle = `rgb(${v},${v},${v + 10})`;
        x.fillRect(px * 128 + 2, py * 128 + 2, 124, 124);
        x.fillStyle = 'rgba(255,255,255,0.4)';
        x.fillRect(px * 128 + 2, py * 128 + 2, 124, 2);
        x.fillStyle = 'rgba(60,60,90,0.4)';
        x.fillRect(px * 128 + 2, py * 128 + 124, 124, 2);
        // rivets
        x.fillStyle = 'rgba(90,90,120,0.5)';
        for (const [rx, ry] of [[8, 8], [118, 8], [8, 118], [118, 118]]) x.fillRect(px * 128 + rx, py * 128 + ry, 3, 3);
      }
    // grime streaks running down
    for (let k = 0; k < 26; k++) {
      const gx = rnd() * s;
      const gy = rnd() * s;
      const g = x.createLinearGradient(0, gy, 0, gy + 40 + rnd() * 60);
      g.addColorStop(0, 'rgba(40,35,60,0.18)');
      g.addColorStop(1, 'rgba(40,35,60,0)');
      x.fillStyle = g;
      x.fillRect(gx, gy, 2 + rnd() * 5, 100);
    }
    grime(x, s, 20, 0.12);
  });
}

// crate faces (texture = 1 m): frame, cross brace, stencil
function crateTexture() {
  return canvasTex(256, (x, s) => {
    x.fillStyle = '#cfcfdc';
    x.fillRect(0, 0, s, s);
    x.fillStyle = '#e6e6ef';
    x.fillRect(22, 22, s - 44, s - 44);
    x.strokeStyle = 'rgba(80,80,110,0.55)';
    x.lineWidth = 3;
    x.strokeRect(22, 22, s - 44, s - 44);
    x.strokeRect(4, 4, s - 8, s - 8);
    x.lineWidth = 14;
    x.strokeStyle = 'rgba(150,150,175,0.6)';
    x.beginPath();
    x.moveTo(30, 30);
    x.lineTo(s - 30, s - 30);
    x.stroke();
    // stencil
    x.font = '900 34px system-ui, sans-serif';
    x.fillStyle = 'rgba(70,70,110,0.45)';
    x.textAlign = 'center';
    x.fillText('NX-07', s / 2, s - 46);
    // corner hazard stripes
    x.save();
    x.beginPath();
    x.rect(s - 60, 0, 60, 26);
    x.clip();
    for (let k = -2; k < 8; k++) {
      x.fillStyle = k % 2 ? 'rgba(255,210,63,0.55)' : 'rgba(40,40,60,0.55)';
      x.beginPath();
      x.moveTo(s - 60 + k * 12, 26);
      x.lineTo(s - 60 + k * 12 + 12, 26);
      x.lineTo(s - 60 + k * 12 + 38, 0);
      x.lineTo(s - 60 + k * 12 + 26, 0);
      x.fill();
    }
    x.restore();
    grime(x, s, 14, 0.14);
  });
}

// metal grating (texture = 1 m)
function metalTexture() {
  return canvasTex(128, (x, s) => {
    x.fillStyle = '#cdd0de';
    x.fillRect(0, 0, s, s);
    x.fillStyle = 'rgba(60,60,90,0.45)';
    for (let r = 0; r < 8; r++)
      for (let c = 0; c < 4; c++) x.fillRect(c * 32 + 4 + (r % 2) * 16 - 8, r * 16 + 5, 20, 5);
    x.strokeStyle = 'rgba(255,255,255,0.35)';
    x.strokeRect(1, 1, s - 2, s - 2);
    grime(x, s, 8, 0.12);
  });
}

// tower windows: 1.5 m windows with frames, some lit, some with blinds
function windowTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const x = c.getContext('2d');
  x.fillStyle = '#0a0b18';
  x.fillRect(0, 0, 512, 1024);
  const tints = ['#7ff3ff', '#ff7ac8', '#ffe08a', '#c9b5ff', '#e8f0ff', '#ffb27a'];
  for (let row = 0; row < 32; row++) {
    // floor slab
    x.fillStyle = '#15172b';
    x.fillRect(0, row * 32 + 28, 512, 4);
    if (rnd() < 0.08) {
      x.fillStyle = rnd() < 0.5 ? '#3a1a5a' : '#12405a';
      x.fillRect(0, row * 32 + 29, 512, 2);
    }
    const litFloor = rnd() < 0.35; // whole office floors tend to be lit together
    for (let col = 0; col < 16; col++) {
      const lit = rnd() < (litFloor ? 0.7 : 0.18);
      const wx = col * 32 + 3;
      const wy = row * 32 + 4;
      if (!lit) {
        x.fillStyle = rnd() < 0.5 ? '#111327' : '#0e1022';
        x.fillRect(wx, wy, 26, 22);
        continue;
      }
      const tint = tints[(rnd() * tints.length) | 0];
      const g = x.createLinearGradient(0, wy, 0, wy + 22);
      g.addColorStop(0, tint);
      g.addColorStop(1, '#1a1830');
      x.globalAlpha = 0.35 + rnd() * 0.5;
      x.fillStyle = g;
      x.fillRect(wx, wy, 26, 22);
      // blinds
      if (rnd() < 0.3) {
        x.fillStyle = 'rgba(10,10,25,0.5)';
        for (let b = 0; b < 4; b++) x.fillRect(wx, wy + 2 + b * 5, 26, 2);
      }
      x.globalAlpha = 1;
      x.fillStyle = '#0a0b18';
      x.fillRect(wx + 12, wy, 2, 22); // mullion
    }
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

function beamTexture() {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 64;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 64, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 8, 64);
  return new CanvasTexture(c);
}

// ---------------------------------------------------------------
//  Mesh builder helper (non-indexed triangles with colour + uv)
// ---------------------------------------------------------------
export function builder() {
  const pos = [];
  const col = [];
  const uv = [];
  return {
    pos,
    col,
    uv,
    // quad a,b,c,d (counter-clockwise when seen from the front)
    quad(a, b, c, d, ca, cb, cc, cd, ua, ub, uc, ud) {
      for (const [p, cl, u] of [[a, ca, ua], [b, cb, ub], [c, cc, uc], [a, ca, ua], [c, cc, uc], [d, cd, ud]]) {
        pos.push(p[0], p[1], p[2]);
        col.push(cl[0], cl[1], cl[2]);
        uv.push(u[0], u[1]);
      }
    },
    build() {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new Float32BufferAttribute(col, 3));
      g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
      g.computeBoundingSphere();
      return g;
    },
  };
}

// =============================================================
export function buildWorld(map, { arena = true } = {}) {
  seed = 99; // same textures every time
  const scene = new Scene();
  scene.background = new Color('#0b0a1d');
  scene.fog = new FogExp2('#140f2e', 0.0105);

  // characters/pickups use real (cheap) lights; the map is pre-baked
  scene.add(new HemisphereLight('#a9b8ff', '#3a2a55', 1.8));
  const moon = new DirectionalLight('#d9e0ff', 1.4);
  moon.position.set(MOON.x, MOON.y, MOON.z);
  scene.add(moon);

  const near = makeLightBins(map);
  const windows = windowTexture();
  const glow = glowTexture();
  const textures = [floorTexture(), wallTexture(), crateTexture(), metalTexture()];
  const uvScale = [0.5, 0.5, 1, 1];

  // ---------- the map surfaces: one mesh per surface type ----------
  const surf = textures.map(() => builder());
  const facade = builder();
  const tmp = [0, 0, 0];
  const base = new Color();
  const { W, D } = map;
  const H = (i, j, x, z) => map.cellHeight(i, j, x, z);
  const isTower = (i, j) => !map.inside(i, j) || map.cellHeight(i, j, i + 0.5, j + 0.5) > 30;

  // tower skyline heights vary per block so the edge isn't a flat wall
  const towerTop = (i, j) => 30 + (((Math.floor(i / 7) * 73856093) ^ (Math.floor(j / 7) * 19349663)) >>> 0) % 38;

  function colorAt(k, x, y, z, nx, ny, nz, ao, out) {
    base.set(ALBEDO[k] ?? '#2a2a40');
    bake(tmp, near(x, z), x, y, z, nx, ny, nz, ao);
    out[0] = base.r * tmp[0];
    out[1] = base.g * tmp[1];
    out[2] = base.b * tmp[2];
    return out;
  }
  // for decorations: baked light at a point (albedo applied by the caller)
  function lightAt(x, y, z, nx, ny, nz, out = [0, 0, 0]) {
    bake(out, near(x, z), x, y, z, nx, ny, nz, 1);
    return out;
  }

  // team-coloured base floors
  const baseTint = (z) => (z < 52 ? new Color(NEON.A) : new Color(NEON.B));
  const edges = []; // top edges of raised blocks: [x0, y0, z0, x1, y1, z1, nx, nz, kind]

  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      const c = map.idx(i, j);
      const k = map.kind[c];
      const tower = isTower(i, j);
      // ---- top face ----
      if (!tower) {
        const corners = [
          [i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j],
        ].map(([x, z]) => [x, H(i, j, x, z), z]);
        const ramp = map.rx[c] !== 0 || map.rz[c] !== 0;
        const nInv = 1 / Math.sqrt(map.rx[c] ** 2 + 1 + map.rz[c] ** 2);
        const cols = corners.map(([x, y, z]) => {
          // cheap ambient occlusion: darker where taller cells are close
          let ao = 1;
          for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
            const hh = H(Math.floor(x) + di, Math.floor(z) + dj, x, z);
            if (hh > y + 0.6) ao -= 0.16;
          }
          const out = colorAt(k, x, y, z, -map.rx[c] * nInv, nInv, -map.rz[c] * nInv, Math.max(0.45, ao), [0, 0, 0]);
          if (k === K.BASE) {
            const t = baseTint(z);
            out[0] = out[0] * 0.7 + t.r * 0.08;
            out[1] = out[1] * 0.7 + t.g * 0.08;
            out[2] = out[2] * 0.7 + t.b * 0.08;
          }
          return out;
        });
        const sf = surfaceOf(k, true);
        const s = uvScale[sf] * (ramp && sf === SURF.wall ? 2 : 1);
        const uvs = corners.map(([x, , z]) => [x * s, z * s]);
        surf[sf].quad(corners[0], corners[1], corners[2], corners[3], cols[0], cols[1], cols[2], cols[3], uvs[0], uvs[1], uvs[2], uvs[3]);
      }
      // ---- side faces toward lower neighbours ----
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di;
        const nj = j + dj;
        if (!map.inside(ni, nj) || isTower(ni, nj)) continue;
        // the shared edge's two end points
        let a;
        let b;
        if (di === 1) { a = [i + 1, j + 1]; b = [i + 1, j]; }
        else if (di === -1) { a = [i, j]; b = [i, j + 1]; }
        else if (dj === 1) { a = [i, j + 1]; b = [i + 1, j + 1]; }
        else { a = [i + 1, j]; b = [i, j]; }
        const topA = tower ? towerTop(i, j) : H(i, j, a[0], a[1]);
        const topB = tower ? towerTop(i, j) : H(i, j, b[0], b[1]);
        const botA = H(ni, nj, a[0], a[1]);
        const botB = H(ni, nj, b[0], b[1]);
        if (topA <= botA + 0.01 && topB <= botB + 0.01) continue;
        // u runs left -> right as seen from outside, so stencils aren't mirrored
        const along = (x, z) => (di === 1 ? -z : di === -1 ? z : dj === 1 ? x : -x);
        if (tower) {
          const col = (y) => {
            const f = Math.min(1, 0.55 + y / 60);
            return [f, f, f];
          };
          const ua = along(a[0], a[1]) / 24;
          const ub = along(b[0], b[1]) / 24;
          facade.quad(
            [a[0], botA, a[1]], [b[0], botB, b[1]], [b[0], topB, b[1]], [a[0], topA, a[1]],
            col(botA), col(botB), col(topB), col(topA),
            [ua, botA / 48], [ub, botB / 48], [ub, topB / 48], [ua, topA / 48],
          );
        } else {
          const sf = surfaceOf(k, false);
          const us = uvScale[sf];
          // split tall walls so light pools look right
          const steps = Math.max(1, Math.ceil(Math.max(topA - botA, topB - botB) / 2.5));
          for (let s = 0; s < steps; s++) {
            const t0 = s / steps;
            const t1 = (s + 1) / steps;
            const yA0 = botA + (topA - botA) * t0;
            const yA1 = botA + (topA - botA) * t1;
            const yB0 = botB + (topB - botB) * t0;
            const yB1 = botB + (topB - botB) * t1;
            const nrm = [di, 0, dj];
            // darker at the foot of the wall (contact shadow)
            const ao0 = s === 0 ? 0.62 : 0.9;
            const cA0 = colorAt(k, a[0], yA0, a[1], ...nrm, ao0, [0, 0, 0]);
            const cB0 = colorAt(k, b[0], yB0, b[1], ...nrm, ao0, [0, 0, 0]);
            const cB1 = colorAt(k, b[0], yB1, b[1], ...nrm, 1, [0, 0, 0]);
            const cA1 = colorAt(k, a[0], yA1, a[1], ...nrm, 1, [0, 0, 0]);
            const ua = along(a[0], a[1]) * us;
            const ub = along(b[0], b[1]) * us;
            surf[sf].quad(
              [a[0], yA0, a[1]], [b[0], yB0, b[1]], [b[0], yB1, b[1]], [a[0], yA1, a[1]],
              cA0, cB0, cB1, cA1,
              [ua, yA0 * us], [ub, yB0 * us], [ub, yB1 * us], [ua, yA1 * us],
            );
          }
          edges.push([a[0], topA, a[1], b[0], topB, b[1], di, dj, k]);
        }
      }
    }

  const matFor = (t) => new MeshBasicMaterial({ vertexColors: true, map: t });
  surf.forEach((b, n) => {
    if (b.pos.length) scene.add(new Mesh(b.build(), matFor(textures[n])));
  });
  scene.add(new Mesh(facade.build(), new MeshBasicMaterial({ vertexColors: true, map: windows })));

  // ---------- bright top edges ("bevels" that catch the light) ----------
  const edgeB = builder();
  const e0 = [0, 0, 0];
  const e1 = [0, 0, 0];
  const hz = new Color(NEON.yellow);
  for (const [ax, ay, az, bx, by, bz, di, dj, k] of edges) {
    const W1 = 0.05; // strip height on the wall
    const T1 = 0.05; // strip depth on the top
    colorAt(k, ax, ay, az, di, 0.7, dj, 1.9, e0);
    colorAt(k, bx, by, bz, di, 0.7, dj, 1.9, e1);
    for (const e of [e0, e1]) for (let q = 0; q < 3; q++) e[q] += 0.05;
    if (k === K.PLATFORM || k === K.RAMP) {
      // safety-yellow lip on platforms and ramps
      for (const e of [e0, e1]) {
        e[0] = hz.r * 0.5;
        e[1] = hz.g * 0.5;
        e[2] = hz.b * 0.5;
      }
    }
    const o = 0.004; // tiny push out to avoid flicker
    edgeB.quad(
      [ax + di * o, ay - W1, az + dj * o], [bx + di * o, by - W1, bz + dj * o], [bx + di * o, by + o, bz + dj * o], [ax + di * o, ay + o, az + dj * o],
      e0, e1, e1, e0, [0, 0], [1, 0], [1, 1], [0, 1],
    );
    edgeB.quad(
      [ax, ay + o, az], [bx, by + o, bz], [bx - di * T1, by + o, bz - dj * T1], [ax - di * T1, ay + o, az - dj * T1],
      e0, e1, e1, e0, [0, 0], [1, 0], [1, 1], [0, 1],
    );
  }
  scene.add(new Mesh(edgeB.build(), new MeshBasicMaterial({ vertexColors: true })));

  // ---------- neon strips + glow halos ----------
  const strip = builder();
  const halo = { pos: [], col: [] };
  const sc = new Color();
  const T = 0.07; // strip thickness
  const addBar = (x0, y0, z0, x1, y1, z1, color, k = 1.6) => {
    // a thin box along a line (only 4 long sides are needed)
    const c = [color.r * k, color.g * k, color.b * k];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const horiz = Math.abs(dx) + Math.abs(dz) > 0.01;
    const ox = horiz ? (Math.abs(dz) > Math.abs(dx) ? T : 0) : T;
    const oz = horiz ? (Math.abs(dx) >= Math.abs(dz) ? T : 0) : 0;
    const p = (x, y, z) => [x, y, z];
    const sides = horiz
      ? [[[0, -T, 0], [0, T, 0]], [[-ox, 0, -oz], [ox, 0, oz]]]
      : [[[-T, 0, 0], [T, 0, 0]], [[0, 0, -T], [0, 0, T]]];
    for (const [u, v] of sides) {
      strip.quad(
        p(x0 + u[0], y0 + u[1], z0 + u[2]), p(x1 + u[0], y1 + u[1], z1 + u[2]),
        p(x1 + v[0], y1 + v[1], z1 + v[2]), p(x0 + v[0], y0 + v[1], z0 + v[2]),
        c, c, c, c, [0, 0], [1, 0], [1, 1], [0, 1],
      );
    }
  };
  const addHalo = (x, y, z, color, size = 1) => {
    halo.pos.push(x, y, z);
    halo.col.push(color.r * size, color.g * size, color.b * size);
  };
  for (const s of map.strips) {
    sc.set(NEON[s.c]);
    const y1 = s.y1 ?? s.y;
    addBar(s.x0, s.y, s.z0, s.x1, y1, s.z1, sc);
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0, y1 - s.y);
    const n = Math.max(1, Math.round(len / 1.6));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      addHalo(s.x0 + (s.x1 - s.x0) * t, s.y + (y1 - s.y) * t + 0.05, s.z0 + (s.z1 - s.z0) * t, sc, 0.5);
    }
  }

  // ---------- jump pads: holo pads with spinning rings and a beam ----------
  const padColor = new Color(arena ? NEON.green : '#3a4a5a');
  const padBase = builder();
  for (const p of map.pads) {
    const y = map.heightAt(p.x, p.z) + 0.02;
    const segs = 24;
    // static outer ring + hexagon plate
    for (let k = 0; k < segs; k++) {
      const a0 = (k / segs) * Math.PI * 2;
      const a1 = ((k + 1) / segs) * Math.PI * 2;
      addBar(p.x + Math.cos(a0) * 0.85, y, p.z + Math.sin(a0) * 0.85, p.x + Math.cos(a1) * 0.85, y, p.z + Math.sin(a1) * 0.85, padColor, arena ? 1.6 : 0.8);
    }
    const plate = [0.09, 0.1, 0.16];
    for (let k = 0; k < 6; k++) {
      const a0 = (k / 6) * Math.PI * 2;
      const a1 = ((k + 1) / 6) * Math.PI * 2;
      padBase.quad(
        [p.x, y, p.z], [p.x + Math.cos(a1) * 0.8, y, p.z + Math.sin(a1) * 0.8], [p.x + Math.cos(a0) * 0.8, y, p.z + Math.sin(a0) * 0.8], [p.x, y, p.z],
        plate, plate, plate, plate, [0, 0], [0, 0], [0, 0], [0, 0],
      );
    }
    if (arena) addHalo(p.x, y + 0.4, p.z, padColor, 1.2);
  }
  scene.add(new Mesh(padBase.build(), new MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
  const stripMat = new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false, side: DoubleSide });
  scene.add(new Mesh(strip.build(), stripMat));
  const hg = new BufferGeometry();
  hg.setAttribute('position', new Float32BufferAttribute(halo.pos, 3));
  hg.setAttribute('color', new Float32BufferAttribute(halo.col, 3));
  const halos = new Points(
    hg,
    new PointsMaterial({ size: 3.2, map: glow, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false }),
  );
  scene.add(halos);

  // spinning pad rings + upward beams (arena only)
  const extras = new Group(); // nice-to-have things that Low graphics hides
  scene.add(extras);
  const dummy = new Object3D();
  let padRings = null;
  let padBeams = null;
  if (arena && map.pads.length) {
    padRings = new InstancedMesh(
      new RingGeometry(0.5, 0.6, 6, 1).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: padColor, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide }),
      map.pads.length * 2,
    );
    padBeams = new InstancedMesh(
      new CylinderGeometry(0.6, 0.75, 3.2, 16, 1, true).translate(0, 1.6, 0),
      new MeshBasicMaterial({ color: padColor.clone().multiplyScalar(0.22), map: beamTexture(), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide }),
      map.pads.length,
    );
    map.pads.forEach((p, n) => {
      dummy.position.set(p.x, map.heightAt(p.x, p.z), p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      padBeams.setMatrixAt(n, dummy.matrix);
    });
    padRings.frustumCulled = padBeams.frustumCulled = false;
    extras.add(padRings, padBeams);
  }

  // ---------- signs (all drawn into one texture) ----------
  scene.add(makeSigns(map.signs));

  // ---------- skyline + sky ----------
  scene.add(makeSkyline(windows));
  const sky = makeSky();
  scene.add(sky);

  // ---------- decorations, wet reflections, sky extras ----------
  const decor = buildDecor(map, { scene, extras, sky, lightAt, NEON, towerTop, isTower, windows });

  let time = 0;
  function update(dt, camera) {
    time += dt;
    if (padRings) {
      map.pads.forEach((p, n) => {
        const y = map.heightAt(p.x, p.z);
        for (let r = 0; r < 2; r++) {
          const t = (time * 0.9 + r * 0.5) % 1; // rings rise and fade
          dummy.position.set(p.x, y + 0.05 + t * 1.6, p.z);
          dummy.rotation.set(0, time * (r ? -1.2 : 1.5), 0);
          dummy.scale.setScalar(1.35 - t * 0.55);
          dummy.updateMatrix();
          padRings.setMatrixAt(n * 2 + r, dummy.matrix);
        }
      });
      padRings.instanceMatrix.needsUpdate = true;
      padRings.material.opacity = 1;
    }
    decor.update(dt, time, camera);
  }

  // Low graphics hides the extras (decorations, wet streaks, smog, searchlights...)
  return {
    scene, sky, halos, extras, update, decor,
    setDetail(on) {
      halos.visible = extras.visible = decor.skyExtras.visible = on;
    },
  };
}

// ---------------------------------------------------------------
function makeSigns(signs) {
  const cell = 256;
  const cols = 4;
  const rows = Math.ceil(signs.length / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cell * cols;
  canvas.height = (cell / 4) * rows;
  const x = canvas.getContext('2d');
  x.fillStyle = '#000';
  x.fillRect(0, 0, canvas.width, canvas.height);
  const b = builder();
  signs.forEach((s, n) => {
    const cx = (n % cols) * cell;
    const cy = Math.floor(n / cols) * (cell / 4);
    const color = NEON[s.c];
    x.fillStyle = '#07060f';
    x.fillRect(cx + 2, cy + 2, cell - 4, cell / 4 - 4);
    x.strokeStyle = color;
    x.lineWidth = 3;
    x.shadowColor = color;
    x.shadowBlur = 10;
    x.strokeRect(cx + 6, cy + 6, cell - 12, cell / 4 - 12);
    x.fillStyle = '#ffffff';
    x.font = `900 ${s.text.length > 9 ? 26 : 34}px system-ui, sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.shadowBlur = 14;
    x.fillText(s.text, cx + cell / 2, cy + cell / 8 + 1);
    x.fillStyle = color;
    x.shadowBlur = 4;
    x.fillText(s.text, cx + cell / 2, cy + cell / 8 + 1);
    x.shadowBlur = 0;

    // a quad facing direction `yaw` (yaw 0 faces -z)
    const fx = -Math.sin(s.yaw);
    const fz = -Math.cos(s.yaw);
    const rx = -fz; // right vector
    const rz = fx;
    const hw = s.w / 2;
    const hh = s.h / 2;
    const p = (u, v) => [s.x + rx * u + fx * 0.02, s.y + v, s.z + rz * u + fz * 0.02];
    const u0 = cx / canvas.width;
    const u1 = (cx + cell) / canvas.width;
    const v0 = 1 - (cy + cell / 4) / canvas.height;
    const v1 = 1 - cy / canvas.height;
    const w = [1.3, 1.3, 1.3];
    b.quad(p(-hw, -hh), p(hw, -hh), p(hw, hh), p(-hw, hh), w, w, w, w, [u1, v0], [u0, v0], [u0, v1], [u1, v1]);
  });
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return new Mesh(b.build(), new MeshBasicMaterial({ map: tex, vertexColors: true, toneMapped: false, side: DoubleSide }));
}

function makeSkyline(windows) {
  // far-away towers all around the map (one merged mesh = 1 draw call)
  const b = builder();
  let s = 1337;
  const rnd2 = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 90; k++) {
    const a = (k / 90) * Math.PI * 2 + rnd2() * 0.05;
    const dist = 95 + rnd2() * 130;
    const cx = 52 + Math.cos(a) * dist;
    const cz = 52 + Math.sin(a) * dist;
    const w = 10 + rnd2() * 18;
    const d = 10 + rnd2() * 18;
    const h = 40 + rnd2() * 110;
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const y0 = -5;
    const c = [0.85, 0.85, 0.9];
    const faces = [
      [[x0, z1], [x1, z1]],
      [[x1, z1], [x1, z0]],
      [[x1, z0], [x0, z0]],
      [[x0, z0], [x0, z1]],
    ];
    for (const [[ax, az], [bx, bz]] of faces) {
      const len = Math.hypot(bx - ax, bz - az);
      b.quad([ax, y0, az], [bx, y0, bz], [bx, h, bz], [ax, h, az], c, c, c, c, [0, 0], [len / 24, 0], [len / 24, h / 48], [0, h / 48]);
    }
  }
  return new Mesh(b.build(), new MeshBasicMaterial({ map: windows, vertexColors: true }));
}

function makeSky() {
  const group = new Group();
  const geo = new SphereGeometry(320, 24, 12);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const top = new Color('#05040f');
  const mid = new Color('#1a1040');
  const horizon = new Color('#3b1c5a');
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 320;
    if (t < 0.15) c.copy(horizon).lerp(mid, Math.max(0, t) / 0.15);
    else c.copy(mid).lerp(top, Math.min(1, (t - 0.15) / 0.6));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  const dome = new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
  dome.renderOrder = -2;
  group.add(dome);

  // stars
  const sp = [];
  for (let k = 0; k < 420; k++) {
    const a = Math.random() * Math.PI * 2;
    const e = 0.25 + Math.random() * 1.2;
    sp.push(Math.cos(a) * Math.cos(e) * 300, Math.sin(e) * 300, Math.sin(a) * Math.cos(e) * 300);
  }
  const sg = new BufferGeometry();
  sg.setAttribute('position', new Float32BufferAttribute(sp, 3));
  const stars = new Points(sg, new PointsMaterial({ color: '#cfd8ff', size: 1.3, sizeAttenuation: false, fog: false, depthWrite: false }));
  stars.renderOrder = -1;
  group.add(stars);

  // big moon
  const moon = new Mesh(new CircleGeometry(16, 32), new MeshBasicMaterial({ color: '#e8e4ff', fog: false, depthWrite: false }));
  moon.position.set(MOON.x * 280, MOON.y * 280, MOON.z * 280);
  moon.lookAt(0, 0, 0);
  moon.renderOrder = -1;
  group.add(moon);
  return group;
}
