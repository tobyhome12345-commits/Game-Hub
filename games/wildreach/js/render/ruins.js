// =============================================================
//  RUINS — old stonework, built brick by brick
// =============================================================
//  Every ruin block in the world (core/world.js) is a plain box for
//  physics. Here we dress each box up:
//  - walls, towers, plinths, pillars: courses of chunky bevelled
//    bricks with dark mortar in the gaps, moss on top, ivy streaks
//    hanging down and the odd lichen-spotted stone
//  - standing stones, the Waystone and rubble: rough chipped rock
//  - columns: round, fluted, with a square base and top
//  RULE: everything sits INSIDE its collision box (never sticks out),
//  so what you see is exactly what you can stand on and climb.
//  It's all ONE mesh (one draw call) with the terrain's material.
// =============================================================

import { BufferGeometry, Float32BufferAttribute, Mesh, BoxGeometry, CylinderGeometry, Color, Vector3 } from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash2, simplex2 } from '../core/noise.js';

// camp props are boxes too, but camp.js draws those
export const CAMP_KINDS = new Set(['tent', 'crate', 'barrel', 'bench', 'sign', 'board']);

const C = (hex) => new Color(hex); // already linear
const PAL = {
  stone: C('#a39b8b'),
  stoneCool: C('#8f9092'),
  waystone: C('#5f6672'),
  mortar: C('#4d473e'),
  moss: C('#5a7a32'),
  mossDark: C('#3f5d26'),
  ivy: C('#355f25'),
  lichen: C('#c7b965'),
  crust: C('#d9d6c8'),
  dirt: C('#4b4031'),
  snow: C('#e4ebf2'),
};
let SNOW = 0; // snowy regions: snow caps instead of moss and ivy (buildRuins option)
// brick course height + brick length range per kind of block
const SPEC = {
  tower: { course: 0.5, len: [0.75, 1.25], ivy: 1 },
  wall: { course: 0.42, len: [0.6, 1.1], ivy: 1 },
  plinth: { course: 0.4, len: [0.8, 1.4], ivy: 0.4 },
  battlement: { course: 0.37, len: [0.5, 0.8], ivy: 0.3 },
  pillar: { course: 0.45, len: [0.5, 1.0], ivy: 0.6 },
  lintel: { course: 0.4, len: [0.9, 1.6], ivy: 0.2 },
  altar: { course: 0.28, len: [0.4, 0.7], ivy: 0 },
};

const tmp = new Color();
const n01 = (x, y, s) => 0.5 + 0.5 * simplex2(x, y, s);

function Builder() {
  const pos = [];
  const nor = [];
  const col = [];
  return {
    pos,
    nor,
    col,
    // one triangle; colour fn(world point, world normal) -> Color
    tri(a, b, c, n, colorFn) {
      for (const p of [a, b, c]) {
        pos.push(p[0], p[1], p[2]);
        nor.push(n[0], n[1], n[2]);
        const k = colorFn(p, n);
        col.push(k.r, k.g, k.b);
      }
    },
    quad(a, b, c, d, n, colorFn) {
      this.tri(a, b, c, n, colorFn);
      this.tri(a, c, d, n, colorFn);
    },
    // add an existing geometry (already in world space), coloured per vertex
    geo(g, colorFn) {
      const P = g.attributes.position;
      const N = g.attributes.normal;
      const p = [0, 0, 0];
      const n = [0, 0, 0];
      for (let i = 0; i < P.count; i++) {
        p[0] = P.getX(i);
        p[1] = P.getY(i);
        p[2] = P.getZ(i);
        n[0] = N.getX(i);
        n[1] = N.getY(i);
        n[2] = N.getZ(i);
        pos.push(p[0], p[1], p[2]);
        nor.push(n[0], n[1], n[2]);
        const k = colorFn(p, n, i);
        col.push(k.r, k.g, k.b);
      }
    },
  };
}

// block-local → world helpers
const frame = (b) => ({
  P: (l) => [b.x + l[0] * b.cos + l[2] * b.sin, b.y + l[1], b.z - l[0] * b.sin + l[2] * b.cos],
  N: (n) => [n[0] * b.cos + n[2] * b.sin, n[1], -n[0] * b.sin + n[2] * b.cos],
});

// how mossy / ivy-covered / dirty a stone is at a world point
function weather(p, n, b, base, ivyAmt) {
  const top = b.y + b.hy;
  const ground = b.y - b.hy + 0.45;
  const out = tmp.copy(base);
  // dirt splashed up from the ground
  const low = Math.max(0, Math.min(1, (p[1] - ground) / 0.9));
  out.lerp(PAL.dirt, (1 - low) * 0.45);
  // moss: thick on tops, creeping down from the top edge, more on the shady north side
  const blot = n01(p[0] * 0.9 + p[1] * 0.3, p[2] * 0.9 - p[1] * 0.2, 31);
  if (SNOW) {
    // snow settles on tops and drifts against the bottom; a little frost creeps down from the top edge
    const fromTop = Math.max(0, 1 - (top - p[1]) / 0.6);
    const s = n[1] > 0.5 ? 0.82 + 0.15 * blot : fromTop * fromTop * 0.55 * blot + (1 - low) * 0.5 * (0.5 + 0.5 * blot);
    return out.lerp(PAL.snow, Math.min(0.97, s * SNOW));
  }
  let m;
  if (n[1] > 0.5) m = 0.35 + 0.6 * blot;
  else {
    const fromTop = Math.max(0, 1 - (top - p[1]) / 1.1);
    m = fromTop * fromTop * (0.3 + 0.7 * blot) * 0.85 + Math.max(0, -n[2]) * 0.22 * blot + (1 - low) * 0.25 * blot;
  }
  if (m > 0.02) out.lerp(blot > 0.55 ? PAL.moss : PAL.mossDark, Math.min(0.92, m));
  // ivy hanging down in streaks from the top of walls
  if (ivyAmt > 0 && n[1] < 0.5) {
    const along = p[0] * 0.7 + p[2] * 0.7;
    const streak = Math.max(0, simplex2(along / 1.3, 7.1, 32)) * 1.6;
    const reach = Math.max(0, 1 - (top - p[1]) / (1.2 + 3.5 * n01(along / 3, 1.3, 33)));
    const iv = Math.min(1, streak * reach * ivyAmt * 1.5);
    if (iv > 0.25) out.lerp(PAL.ivy, Math.min(0.95, (iv - 0.25) * 2.2)).multiplyScalar(0.85 + 0.3 * hash2(Math.round(p[0] * 9), Math.round(p[1] * 9) + Math.round(p[2] * 9), 34));
  }
  return out;
}

// ---------------------------------------------------------------
//  brick blocks
// ---------------------------------------------------------------
const FACES = [
  // [normal, u, v] in the block's frame (v = up on the sides)
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
];
const axis = (v) => (v[0] ? 0 : v[1] ? 1 : 2);

function brickBlock(B, b) {
  const spec = SPEC[b.kind] || SPEC.wall;
  const F = frame(b);
  const ext = [b.hx, b.hy, b.hz];
  const r0 = hash2(b.id, 7, 3);
  const base = r0 < 0.5 ? PAL.stone : PAL.stoneCool;
  const MORTAR = 0.055;
  // the mortar core: a box a little smaller than the collision box
  for (const [n, u, v] of FACES) {
    const en = ext[axis(n)] - MORTAR;
    const eu = ext[axis(u)] - MORTAR * 0.5;
    const ev = ext[axis(v)] - MORTAR * 0.5;
    const L = (su, sv) => F.P([0, 1, 2].map((k) => n[k] * en + u[k] * su * eu + v[k] * sv * ev));
    const wn = F.N(n);
    B.quad(L(-1, -1), L(1, -1), L(1, 1), L(-1, 1), wn, (p) => weather(p, wn, b, PAL.mortar, 0).multiplyScalar(0.8));
  }
  // bricks, face by face, course by course
  for (const [n, u, v] of FACES) {
    const isTop = n[1] > 0.5;
    const en = ext[axis(n)];
    const eu = ext[axis(u)];
    const ev = ext[axis(v)];
    const wn = F.N(n);
    const fi = axis(n) * 2 + (n[axis(n)] > 0 ? 1 : 0);
    const ch = isTop ? spec.course * 1.4 : spec.course;
    const rows = Math.max(1, Math.round((2 * ev) / ch));
    const rh = (2 * ev) / rows;
    for (let r = 0; r < rows; r++) {
      const v0 = -ev + r * rh;
      const v1 = v0 + rh;
      const rnd = (k) => hash2(b.id * 31 + fi * 7 + k, r, 40);
      let uu = -eu - rnd(1) * spec.len[0] * (r % 2 ? 1 : 0.4);
      let k = 0;
      while (uu < eu) {
        const len = spec.len[0] + (spec.len[1] - spec.len[0]) * rnd(10 + k);
        const u0 = Math.max(-eu, uu);
        const u1 = Math.min(eu, uu + len);
        uu += len;
        k++;
        if (u1 - u0 < 0.1) continue;
        // a missing brick now and then on the old walls
        if (!isTop && rnd(50 + k) < 0.025 && r > 0 && r < rows - 1 && u0 > -eu && u1 < eu) continue;
        const h = rnd(80 + k);
        const tint = tmp.copy(base).multiplyScalar(0.8 + 0.32 * h);
        if (h > 0.9) tint.lerp(PAL.lichen, 0.3);
        else if (h < 0.08) tint.lerp(PAL.crust, 0.25);
        const brickCol = tint.clone();
        brick(B, F, n, u, v, wn, en, u0, u1, v0, v1, rnd(90 + k), (p, nn) => weather(p, nn, b, brickCol, spec.ivy));
      }
    }
  }
}

// one bevelled brick: a front face (inset a little) and 4 slanted sides back into the mortar
function brick(B, F, n, u, v, wn, en, u0, u1, v0, v1, r, colorFn) {
  const g = 0.02;
  const bv = Math.min(0.035, (u1 - u0) * 0.2, (v1 - v0) * 0.2);
  const dO = en - 0.003 - 0.024 * r; // front: never outside the box
  const dB = dO - 0.05;
  const L = (uu, vv, d) => F.P([0, 1, 2].map((k) => n[k] * d + u[k] * uu + v[k] * vv));
  const fa = [u0 + g + bv, v0 + g + bv];
  const fb = [u1 - g - bv, v1 - g - bv];
  const ba = [u0 + g, v0 + g];
  const bb = [u1 - g, v1 - g];
  const F00 = L(fa[0], fa[1], dO);
  const F10 = L(fb[0], fa[1], dO);
  const F11 = L(fb[0], fb[1], dO);
  const F01 = L(fa[0], fb[1], dO);
  const B00 = L(ba[0], ba[1], dB);
  const B10 = L(bb[0], ba[1], dB);
  const B11 = L(bb[0], bb[1], dB);
  const B01 = L(ba[0], bb[1], dB);
  B.quad(F00, F10, F11, F01, wn, colorFn);
  const side = (a, b2, c, d, du, dv) => {
    const sn = F.N([0, 1, 2].map((k) => n[k] * 0.7 + (u[k] * du + v[k] * dv) * 0.7));
    B.quad(a, b2, c, d, sn, colorFn);
  };
  side(B00, B10, F10, F00, 0, -1); // bottom edge
  side(F01, F11, B11, B01, 0, 1); // top edge
  side(B01, B00, F00, F01, -1, 0); // left edge
  side(F10, B10, B11, F11, 1, 0); // right edge
}

// ---------------------------------------------------------------
//  rough stones: standing stones, the Waystone, rubble
// ---------------------------------------------------------------
function roughStone(B, b) {
  const F = frame(b);
  const r0 = hash2(b.id, 7, 3);
  const isStanding = b.kind === 'standing' || b.kind === 'waystone';
  const seg = [3, Math.max(2, Math.round(b.hy * 2.2)), 2];
  let g = new BoxGeometry(b.hx * 2, b.hy * 2, b.hz * 2, seg[0], seg[1], seg[2]);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const P = g.attributes.position;
  const v = new Vector3();
  const slant = isStanding ? 0.12 + 0.25 * r0 : 0;
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    const t = (v.y + b.hy) / (2 * b.hy);
    // standing stones taper toward a slanted, weathered top (the Waystone a little less)
    if (isStanding) {
      const taper = 1 - 0.2 * t;
      v.x *= taper;
      v.z *= taper;
      if (t > 0.99) v.y -= slant * (1 + v.x / (b.hx * 0.8)) * (b.kind === 'waystone' ? 0.4 : 1);
    }
    // round off the corners and chip the faces: only ever INWARD
    const ex = Math.abs(v.x) / b.hx;
    const ez = Math.abs(v.z) / b.hz;
    const corner = Math.max(0, ex + ez - 1.55) * 0.5;
    const chip = 0.02 + 0.07 * n01(v.x * 2.3 + b.id, v.y * 2.3 + v.z * 1.7, 50 + b.id) + corner;
    const len = Math.hypot(v.x / b.hx, (v.y / b.hy) * 0.5, v.z / b.hz) || 1;
    const k = Math.max(0.55, 1 - chip / Math.max(0.2, Math.min(b.hx, b.hz)) / len);
    v.x *= k;
    v.z *= k;
    if (t > 0.99) v.y -= chip * 0.6;
    P.setXYZ(i, v.x, v.y, v.z);
  }
  g = g.toNonIndexed();
  // into world space
  const Pw = g.attributes.position;
  for (let i = 0; i < Pw.count; i++) {
    const w = F.P([Pw.getX(i), Pw.getY(i), Pw.getZ(i)]);
    Pw.setXYZ(i, w[0], w[1], w[2]);
  }
  g.computeVertexNormals(); // flat facets: looks like split rock
  const base = b.kind === 'waystone' ? PAL.waystone : PAL.stoneCool;
  B.geo(g, (p, n) => {
    const c = tmp.copy(base).multiplyScalar(0.82 + 0.3 * n01(p[0] * 1.7, p[1] * 1.7 + p[2], 60 + b.id));
    // lichen spots and pale crusts
    const li = n01(p[0] * 2.6 + p[2] * 1.1, p[1] * 2.6, 61);
    if (li > 0.72) c.lerp(PAL.lichen, (li - 0.72) * 2.2);
    else if (li < 0.2) c.lerp(PAL.crust, (0.2 - li) * 2.5);
    return weather(p, n, b, c, 0);
  });
}

// ---------------------------------------------------------------
//  round columns (standing ones, and the fallen 'drum')
// ---------------------------------------------------------------
function column(B, b) {
  const F = frame(b);
  const lying = b.kind === 'drum';
  // the column's own length runs along y (standing) or x (lying)
  const len = lying ? b.hx * 2 : b.hy * 2;
  const rad = (lying ? Math.min(b.hy, b.hz) : Math.min(b.hx, b.hz)) * 0.8;
  const parts = [];
  const broken = !lying && b.hy * 2 < 3.0 && b.hx > 0.4; // short big ones are snapped off
  const capH = 0.22;
  // fluted shaft (12 shallow grooves), slightly narrower at the top
  const shaft = new CylinderGeometry(rad * 0.9, rad, len - capH * (broken ? 1 : 2), 24, Math.max(2, Math.round(len * 1.5)), true);
  {
    const P = shaft.attributes.position;
    const hh = (len - capH * (broken ? 1 : 2)) / 2;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i);
      const z = P.getZ(i);
      const a = Math.atan2(z, x);
      const k = 1 - 0.06 * Math.max(0, Math.cos(a * 12)) ** 2;
      let y = P.getY(i);
      // a snapped, jagged top on broken columns
      if (broken && y > hh - 0.01) y -= 0.05 + 0.25 * n01(x * 5, z * 5, b.id + 70);
      P.setXYZ(i, x * k, y, z * k);
    }
    shaft.translate(0, capH + (len - capH * (broken ? 1 : 2)) / 2 - len / 2, 0);
  }
  parts.push(shaft);
  const slab = (y) => new BoxGeometry(rad * 2.35, capH, rad * 2.35).translate(0, y, 0);
  parts.push(slab(-len / 2 + capH / 2));
  if (!broken) parts.push(slab(len / 2 - capH / 2));
  if (broken) {
    // the broken top: a jagged cap of stone
    const cap = new CylinderGeometry(rad * 0.88, rad * 0.88, 0.01, 24, 1).translate(0, len / 2 - 0.2, 0);
    const P = cap.attributes.position;
    for (let i = 0; i < P.count; i++) P.setY(i, P.getY(i) - 0.15 * n01(P.getX(i) * 5, P.getZ(i) * 5, b.id + 70));
    parts.push(cap);
  }
  for (let g of parts) {
    if (lying) g.rotateZ(Math.PI / 2);
    g = g.index ? g.toNonIndexed() : g;
    const Pw = g.attributes.position;
    for (let i = 0; i < Pw.count; i++) {
      const w = F.P([Pw.getX(i), Pw.getY(i), Pw.getZ(i)]);
      Pw.setXYZ(i, w[0], w[1], w[2]);
    }
    g.computeVertexNormals();
    B.geo(g, (p, n) => weather(p, n, b, tmp.copy(PAL.stone).multiplyScalar(1.05 + 0.1 * n01(p[1] * 3, p[0] + p[2], 71)), 0.3));
  }
}

export function buildRuins(world, material, { snow = 0 } = {}) {
  SNOW = snow;
  const B = Builder();
  for (const b of world.boxes) {
    if (CAMP_KINDS.has(b.kind)) continue;
    if (b.kind === 'standing' || b.kind === 'waystone' || b.kind === 'rubble') roughStone(B, b);
    else if (b.kind === 'column' || b.kind === 'drum') column(B, b);
    else brickBlock(B, b);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(B.pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(B.nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(B.col, 3));
  g.computeBoundingSphere();
  const mesh = new Mesh(g, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'ruins';
  return mesh;
}
