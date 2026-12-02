// =============================================================
//  WORLD LOOKS — turns the height grid into a neon city at night
// =============================================================
//  Lighting is "baked": when the map loads, we work out how much
//  neon light hits every corner of every surface and store it as a
//  colour. While playing, the GPU just paints those colours — no
//  real-time lights needed, which keeps laptops cool.
//  The blocks themselves are built in blocks.js (rounded corners,
//  bevelled edges, shop fronts, containers...) and painted with the
//  textures in surfaces.js — the whole city is ONE mesh.
//  Decorations live in decor.js.
// =============================================================

import {
  Scene, FogExp2, Color, Group, Mesh, Points, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial,
  PointsMaterial, CanvasTexture, SphereGeometry, CircleGeometry, CylinderGeometry, RingGeometry, InstancedMesh,
  Object3D, HemisphereLight, DirectionalLight, RepeatWrapping, SRGBColorSpace, AdditiveBlending, BackSide,
  DoubleSide, BufferAttribute,
} from 'three';
import { buildDecor } from './decor.js';
import { surfaceBuilder, surfaceMaterial, L, TILE } from './surfaces.js';
import { buildBlocks } from './blocks.js';
import { buildArchitecture } from './architecture.js';
import { buildGroundDetail } from './ground.js';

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
//  Small glow textures (the city's surfaces live in surfaces.js)
// ---------------------------------------------------------------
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
  const scene = new Scene();
  scene.background = new Color('#0b0a1d');
  scene.fog = new FogExp2('#140f2e', 0.0105);

  // characters/pickups use real (cheap) lights; the map is pre-baked
  scene.add(new HemisphereLight('#a9b8ff', '#3a2a55', 1.8));
  const moon = new DirectionalLight('#d9e0ff', 1.4);
  moon.position.set(MOON.x, MOON.y, MOON.z);
  scene.add(moon);

  const near = makeLightBins(map);
  const glow = glowTexture();
  const tmp = [0, 0, 0];
  const isTower = (i, j) => !map.inside(i, j) || map.cellHeight(i, j, i + 0.5, j + 0.5) > 30;
  // tower skyline heights vary per block so the edge isn't a flat wall
  const towerTop = (i, j) => 30 + (((Math.floor(i / 7) * 73856093) ^ (Math.floor(j / 7) * 19349663)) >>> 0) % 38;

  // baked light at a point (albedo applied by the caller) — also used by decorations
  function lightAt(x, y, z, nx, ny, nz, out = [0, 0, 0]) {
    bake(out, near(x, z), x, y, z, nx, ny, nz, 1);
    return out;
  }
  function bakeAt(x, y, z, nx, ny, nz, ao, albedo, out) {
    bake(tmp, near(x, z), x, y, z, nx, ny, nz, ao);
    out[0] = albedo.r * tmp[0];
    out[1] = albedo.g * tmp[1];
    out[2] = albedo.b * tmp[2];
    return out;
  }

  // ---------- the whole city in ONE mesh: rounded, bevelled blocks + towers ----------
  const surf = surfaceBuilder();
  const blocks = buildBlocks(map, surf, { bake: bakeAt, towerTop, isTower, teamA: NEON.A, teamB: NEON.B });
  buildArchitecture(map, surf, { faces: blocks.faces, regions: blocks.regions, bake: bakeAt });

  // neon strips that end at a rounded corner are pulled back so they don't float
  const trimEnd = (x, z, ox, oz, y) => {
    for (const c of blocks.corners) {
      if (Math.abs(c.x - x) < 0.35 && Math.abs(c.z - z) < 0.35 && c.top > y - 0.6) {
        const len = Math.hypot(ox - x, oz - z) || 1;
        return [x + ((ox - x) / len) * c.r, z + ((oz - z) / len) * c.r];
      }
    }
    return [x, z];
  };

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
  for (const st of map.strips) {
    sc.set(NEON[st.c]);
    const y1 = st.y1 ?? st.y;
    let { x0, z0, x1, z1 } = st;
    if (Math.abs(y1 - st.y) < 0.01) {
      [x0, z0] = trimEnd(st.x0, st.z0, st.x1, st.z1, st.y);
      [x1, z1] = trimEnd(st.x1, st.z1, st.x0, st.z0, st.y);
    }
    addBar(x0, st.y, z0, x1, y1, z1, sc);
    const len = Math.hypot(x1 - x0, z1 - z0, y1 - st.y);
    const n = Math.max(1, Math.round(len / 1.6));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      addHalo(x0 + (x1 - x0) * t, st.y + (y1 - st.y) * t + 0.05, z0 + (z1 - z0) * t, sc, 0.5);
    }
  }

  // ---------- jump pads: holo pads with spinning rings and a beam ----------
  const padColor = new Color(arena ? NEON.green : '#3a4a5a');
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
      surf.tri(
        [p.x, y + 0.004, p.z], [p.x + Math.cos(a1) * 0.8, y + 0.004, p.z + Math.sin(a1) * 0.8], [p.x + Math.cos(a0) * 0.8, y + 0.004, p.z + Math.sin(a0) * 0.8],
        plate, plate, plate, [0, 0], [0, 0], [0, 0], L.PLAIN,
      );
    }
    if (arena) addHalo(p.x, y + 0.4, p.z, padColor, 1.2);
  }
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
  makeSkyline(surf);
  scene.add(new Mesh(surf.build(), surfaceMaterial()));
  const sky = makeSky();
  scene.add(sky);

  // ---------- decorations, wet reflections, sky extras ----------
  buildGroundDetail(map, { extras, lightAt, NEON });
  const decor = buildDecor(map, { scene, extras, sky, lightAt, NEON, towerTop, isTower });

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

function makeSkyline(b) {
  // far-away towers all around the map (part of the one city mesh)
  let s = 1337;
  const rnd2 = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const [tw, th] = TILE[L.TOWER];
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
      b.quad([ax, y0, az], [bx, y0, bz], [bx, h, bz], [ax, h, az], c, c, c, c, [0, 0], [len / tw, 0], [len / tw, h / th], [0, h / th], L.TOWER);
    }
  }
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
