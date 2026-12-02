// =============================================================
//  ARCHITECTURE — the details that make blocks read as buildings
// =============================================================
//  Cornices under the roofline, ledges between floors, pilasters,
//  parapets on the (unreachable) rooftops, copings on walls, caps on
//  low walls, plinths + capitals on pillars, door bars on shipping
//  containers, roof lips on kiosks, bumpers on loading docks and
//  fins up the tall towers.
//  Rule that keeps it glitch-free: nothing sticks out of a wall by
//  more than 0.3 m (a robot is 0.38 m wide from its centre, so it
//  can never touch them), and nothing is placed on a top you can
//  stand on. Everything goes into the one city mesh.
// =============================================================

import { Color } from 'three';
import { K } from '../map.js';
import { L, TILE } from './surfaces.js';

const MAX_OUT = 0.3;

export function buildArchitecture(map, out, { faces, regions, bake }) {
  const col = new Color();
  const tmp = [0, 0, 0];

  // neon signs hang on some walls: keep details from cutting across them
  const signs = map.signs.map((g) => ({ nx: Math.round(-Math.sin(g.yaw)), nz: Math.round(-Math.cos(g.yaw)), x: g.x, z: g.z, hw: g.w / 2 + 0.3, y0: g.y - g.h / 2 - 0.3, y1: g.y + g.h / 2 + 0.3 }));
  function coversSign(f, s0, s1, y0, y1) {
    const tx = f.bx - f.ax;
    const tz = f.bz - f.az;
    for (const g of signs) {
      if (g.nx !== f.di || g.nz !== f.dj) continue;
      if (Math.abs(f.di ? g.x - f.ax : g.z - f.az) > 0.2) continue; // not on this wall's plane
      if (y1 < g.y0 || y0 > g.y1) continue;
      // along-the-wall overlap
      const sa = (g.x - f.ax) * tx + (g.z - f.az) * tz;
      if (s1 > sa - g.hw && s0 < sa + g.hw) return true;
    }
    return false;
  }

  // a box in a wall's own frame: s = metres along the wall (a -> b), o = metres out of the wall, y = height
  function box(f, s0, s1, o0, o1, y0, y1, layer, albedo) {
    o1 = Math.min(o1, MAX_OUT);
    if (s1 <= s0 || o1 <= o0 || y1 <= y0) return;
    if (o1 > 0.02 && coversSign(f, s0, s1, y0, y1)) return;
    const tx = f.bx - f.ax;
    const tz = f.bz - f.az;
    const P = (s, o, y) => [f.ax + tx * s + f.di * o, y, f.az + tz * s + f.dj * o];
    col.set(albedo);
    const [tw, th] = TILE[layer];
    const quad = (a, b, c, d, n, uv) => {
      // make sure the quad faces along n
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const cx = e1[1] * e2[2] - e1[2] * e2[1];
      const cy = e1[2] * e2[0] - e1[0] * e2[2];
      const cz = e1[0] * e2[1] - e1[1] * e2[0];
      if (cx * n[0] + cy * n[1] + cz * n[2] < 0) [b, d] = [d, b];
      const c4 = [a, b, c, d].map((p) => {
        bake(p[0], p[1], p[2], n[0], n[1], n[2], 1, col, tmp);
        return [tmp[0], tmp[1], tmp[2]];
      });
      const u4 = [a, b, c, d].map(uv);
      out.quad(a, b, c, d, c4[0], c4[1], c4[2], c4[3], u4[0], u4[1], u4[2], u4[3], layer);
    };
    const al = (p) => (f.di === 1 ? -p[2] : f.di === -1 ? p[2] : f.dj === 1 ? p[0] : -p[0]);
    const wallUv = (p) => [al(p) / tw, p[1] / th];
    const flatUv = (p) => [p[0] / tw, p[2] / th];
    const n = [f.di, 0, f.dj];
    const t = [tx, 0, tz];
    // front, top, bottom, both ends (the back is inside the wall)
    quad(P(s0, o1, y0), P(s1, o1, y0), P(s1, o1, y1), P(s0, o1, y1), n, wallUv);
    quad(P(s0, o0, y1), P(s0, o1, y1), P(s1, o1, y1), P(s1, o0, y1), [0, 1, 0], flatUv);
    quad(P(s0, o0, y0), P(s1, o0, y0), P(s1, o1, y0), P(s0, o1, y0), [0, -1, 0], flatUv);
    quad(P(s0, o0, y0), P(s0, o1, y0), P(s0, o1, y1), P(s0, o0, y1), [-t[0], 0, -t[2]], wallUv);
    quad(P(s1, o0, y0), P(s1, o0, y1), P(s1, o1, y1), P(s1, o1, y0), t, wallUv);
    if (o0 >= 0) quad(P(s0, o0, y0), P(s0, o0, y1), P(s1, o0, y1), P(s1, o0, y0), [-n[0], 0, -n[2]], wallUv);
  }
  const mod = (v, m) => ((Math.round(v) % m) + m) % m;

  for (const f of faces) {
    const top = Math.min(f.topA, f.topB);
    const floor = Math.max(f.floorA, f.floorB);
    const h = top - floor;
    if (h < 0.3) continue;
    const exA = f.convexA ? 1 : 0;
    const exB = f.convexB ? 1 : 0;

    if (f.tower) {
      // a canopy ledge over the street-level shops + vertical fins up the tower
      box(f, 0, 1, -0.05, 0.28, floor + 3.2, floor + 3.42, L.CONCRETE, '#3a3d62');
      if (mod(f.along[0], 6) === 0) box(f, -0.12, 0.12, -0.05, 0.3, floor + 3.42, top - 0.4, L.CONCRETE, '#2a2c4a');
      continue;
    }
    switch (f.k) {
      case K.BUILD: {
        // cornice under the roofline
        box(f, -0.27 * exA, 1 + 0.27 * exB, -0.25, 0.25, top - 0.55, top - 0.14, L.CONCRETE, '#585e92');
        // ledges between floors (the first one tops the shop fronts)
        for (let y = 3.2; y < top - 0.9; y += 3) {
          if (y < floor + 0.3) continue;
          box(f, -0.14 * exA, 1 + 0.14 * exB, -0.1, 0.12, y - 0.07, y + 0.07, L.CONCRETE, '#4e5488');
        }
        // pilasters every 4 m
        if (!f.convexA && mod(f.along[0], 4) === 0) box(f, -0.18, 0.18, -0.05, 0.1, floor, top - 0.55, L.CONCRETE, '#3f4472');
        // parapet on the roof (nobody can get up there)
        box(f, f.convexA ? f.r : 0, 1 - (f.convexB ? f.r : 0), -0.34, -0.12, f.topA - 0.02, f.topA + 0.55, L.CONCRETE, '#3a3d66');
        if (f.convexB) box(f, 1 - 0.34, 1 - 0.12, -0.34, -0.12, f.topB - 0.02, f.topB + 0.55, L.CONCRETE, '#3a3d66');
        break;
      }
      case K.ROOF:
        // a ledge over the shops; the walkable roof itself stays clear
        if (top - floor > 3.4) box(f, -0.14 * exA, 1 + 0.14 * exB, -0.1, 0.12, floor + 3.13, floor + 3.27, L.CONCRETE, '#4e5488');
        break;
      case K.WALL:
        // coping on top of the base walls (out of reach)
        box(f, -0.1 * exA, 1 + 0.1 * exB, -0.18, 0.08, top - 0.16, top + 0.03, L.CONCRETE, '#5a609a');
        if (mod(f.along[0], 3) === 0 && !f.convexA) box(f, -0.2, 0.2, -0.05, 0.16, floor, top - 0.16, L.CONCRETE, '#3a3e68');
        break;
      case K.LOWWALL:
        box(f, -0.04 * exA, 1 + 0.04 * exB, -0.14, 0.04, top - 0.1, top + 0.02, L.CONCRETE, '#5d64a0');
        break;
      case K.PILLAR:
        box(f, -0.08 * exA, 1 + 0.08 * exB, -0.12, 0.07, floor, floor + 0.35, L.CONCRETE, '#4a4f82');
        box(f, -0.14 * exA, 1 + 0.14 * exB, -0.12, 0.14, top - 0.42, top - 0.1, L.CONCRETE, '#4a4f82');
        break;
      case K.KIOSK:
        // roof lip over the counter (above head height, beside the kiosk)
        box(f, -0.18 * exA, 1 + 0.18 * exB, -0.06, 0.18, top - 0.17, top - 0.03, L.CONCRETE, '#2c3a58');
        break;
      case K.DOCK:
        // rubber bumpers
        box(f, 0.32, 0.68, -0.02, 0.07, floor + 0.25, Math.min(top - 0.1, floor + 0.85), L.HAZARD, '#c8b890');
        break;
      case K.CRATE: {
        const R = f.R;
        if (R?.container) {
          const end = (R.long === 'x') === (f.di !== 0);
          if (end) for (const sx of [0.3, 0.7]) box(f, sx - 0.03, sx + 0.03, -0.02, 0.035, floor + 0.18, top - 0.16, L.PLAIN, '#9aa0b8');
        }
        break;
      }
      default:
    }
  }
  void regions;
}
