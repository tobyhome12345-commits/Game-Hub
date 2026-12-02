// =============================================================
//  BLOCKS — turns the 1 m height grid into smooth-looking solids
// =============================================================
//  The game still walks and shoots on the grid; this only changes
//  the LOOK:
//   • every outside corner of a block is rounded (an arc), and every
//     top edge gets a 45° bevel that catches the light
//   • walls are split into bands so buildings get shop fronts on
//     the ground floor and windows above, walls get poured concrete
//   • crates, containers, stalls and kiosks are textured per object
//     (container doors land on the ends, crates on each crate)
//  Visuals are only ever a few cm SMALLER than the collision, never
//  bigger, so there is nothing you can walk into but not see.
// =============================================================

import { Color } from 'three';
import { K } from '../map.js';
import { L, TILE } from './surfaces.js';
import { floorLayers } from './ground.js';

// [corner radius, top bevel] per block kind
const SHAPE = {
  [K.BUILD]: [0.22, 0.08], [K.WALL]: [0.22, 0.08], [K.ROOF]: [0.22, 0.08], [K.DOCK]: [0.22, 0.08],
  [K.LOWWALL]: [0.15, 0.06], [K.PILLAR]: [0.15, 0.06],
  [K.CRATE]: [0.08, 0.04], [K.STALL]: [0.08, 0.04], [K.KIOSK]: [0.08, 0.04],
  [K.PLATFORM]: [0.1, 0.05], [K.RAMP]: [0, 0.04],
};
const NOSHAPE = [0, 0];
const SEG = 3; // arc segments per rounded corner

// the 4 sides of a cell in "walk around" order: east, north, west, south.
// d = outward normal, a -> b = the edge's end points (left to right seen from outside)
const SIDES = [
  { di: 1, dj: 0, a: [1, 1], b: [1, 0] },
  { di: 0, dj: -1, a: [1, 0], b: [0, 0] },
  { di: -1, dj: 0, a: [0, 0], b: [0, 1] },
  { di: 0, dj: 1, a: [0, 1], b: [1, 1] },
];
// distance along a side, left -> right as seen from outside (so text isn't mirrored)
const alongOf = (s, x, z) => (s.di === 1 ? -z : s.di === -1 ? z : s.dj === 1 ? x : -x);

// albedo (surface colour before light) for walls and floors
const WALL_COL = {
  [K.BUILD]: '#33355a', [K.WALL]: '#363a66', [K.ROOF]: '#383560', [K.DOCK]: '#463f66', [K.LOWWALL]: '#4a4f82',
  [K.PILLAR]: '#3c4170', [K.CRATE]: '#6a5878', [K.STALL]: '#6a4458', [K.KIOSK]: '#36557a', [K.PLATFORM]: '#444a80',
  [K.RAMP]: '#444a80',
};
const TOP_COL = {
  [L.ASPHALT]: '#2c2e48', [L.SIDEWALK]: '#33365a', [L.PLAZA]: '#383c64', [L.BASEFLOOR]: '#2a2e48', [L.ROOFTAR]: '#2e2a46',
  [L.DOCK]: '#3e3858', [L.CONCRETE]: '#454a78', [L.CONTAINER]: '#555', [L.CRATE]: '#6a5878', [L.GRATING]: '#3c4170',
  [L.RAMP]: '#3c4170',
};
const CONTAINER_TINTS = ['#8e3c52', '#36619a', '#33807a', '#9e6634', '#6a7288', '#7a4390'];
const REGION_KINDS = new Set([K.CRATE, K.STALL, K.KIOSK, K.LOWWALL, K.PILLAR, K.PLATFORM, K.DOCK]);

export function buildBlocks(map, out, { bake, towerTop, isTower, teamA, teamB }) {
  const { W, D } = map;
  const H = (i, j, x, z) => map.cellHeight(i, j, x, z);
  const floors = floorLayers(map);
  const corners = []; // rounded outside corners (for trimming neon strips)
  const faces = []; // every outside wall face (for architecture details)

  // ---------- regions: connected cells of the same kind + height ----------
  const reg = new Int32Array(W * D).fill(-1);
  const regions = [];
  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      const c = map.idx(i, j);
      const k = map.kind[c];
      if (reg[c] >= 0 || !REGION_KINDS.has(k) || isTower(i, j)) continue;
      const h0 = map.h[c];
      const R = { k, i0: i, j0: j, i1: i + 1, j1: j + 1, top: H(i, j, i + 0.5, j + 0.5), id: regions.length };
      const stack = [[i, j]];
      reg[c] = R.id;
      while (stack.length) {
        const [ci, cj] = stack.pop();
        R.i0 = Math.min(R.i0, ci);
        R.j0 = Math.min(R.j0, cj);
        R.i1 = Math.max(R.i1, ci + 1);
        R.j1 = Math.max(R.j1, cj + 1);
        for (const s of SIDES) {
          const ni = ci + s.di;
          const nj = cj + s.dj;
          if (!map.inside(ni, nj)) continue;
          const nc = map.idx(ni, nj);
          if (reg[nc] >= 0 || map.kind[nc] !== k || Math.abs(map.h[nc] - h0) > 0.01) continue;
          reg[nc] = R.id;
          stack.push([ni, nj]);
        }
      }
      const w = R.i1 - R.i0;
      const d = R.j1 - R.j0;
      R.container = k === K.CRATE && R.top >= 2.2 && Math.max(w, d) >= 2;
      R.long = w >= d ? 'x' : 'z';
      R.tint = new Color(R.container ? CONTAINER_TINTS[R.id % CONTAINER_TINTS.length] : WALL_COL[k]);
      if (k === K.CRATE && !R.container) R.tint.lerp(new Color('#8a6a52'), 0.4); // wooden crates
      regions.push(R);
    }

  // ---------- which texture bands a wall gets ----------
  // returns [[y0, y1, layer, vOrigin], ...] (absolute heights)
  function bands(k, R, s, top) {
    if (k === K.BUILD) {
      const cap = Math.max(3.2, top - 1.0);
      return [[-1, 3.2, L.SHOPFRONT, 0], [3.2, cap, L.WINDOWS, 3.2], [cap, 99, L.CONCRETE, 0]];
    }
    if (k === K.ROOF) return [[-1, 3.2, L.SHOPFRONT, 0], [3.2, 99, L.CONCRETE, 0]];
    if (R?.container) {
      const end = (R.long === 'x') === (s.di !== 0);
      return [[-1, 99, end ? L.CONTAINER_DOOR : L.CONTAINER, 0]];
    }
    if (k === K.CRATE) return [[-1, 99, L.CRATE, 0]];
    if (k === K.STALL) return [[-1, 99, L.STALL, 0]];
    if (k === K.KIOSK) return [[-1, 99, L.KIOSK, 0]];
    if (k === K.PLATFORM || k === K.RAMP) return [[-1, 99, L.TRUSS, 0]];
    return [[-1, 99, L.CONCRETE, 0]];
  }
  function topLayer(k, R, c) {
    if (R?.container) return L.CONTAINER;
    if (k === K.CRATE || k === K.STALL) return L.CRATE;
    if (k === K.PLATFORM) return L.GRATING;
    if (k === K.RAMP) return L.RAMP;
    if (k === K.WALL || k === K.LOWWALL || k === K.PILLAR) return L.CONCRETE;
    return floors[c];
  }
  // where texture u starts: per object for props, per world for walls
  function uOrigin(s, R) {
    if (!R || !(R.k === K.CRATE || R.k === K.STALL || R.k === K.KIOSK)) return 0;
    return s.di === 1 ? -R.j1 : s.di === -1 ? R.j0 : s.dj === 1 ? R.i0 : -R.i1;
  }

  // ---------- baking helpers ----------
  const tmpC = new Color();
  const tA = new Color(teamA);
  const tB = new Color(teamB);
  function wallColor(k, R, x, y, z, nx, ny, nz, ao) {
    tmpC.copy(R ? R.tint : (tmpC.set(WALL_COL[k] ?? '#30335a'), tmpC));
    return bake(x, y, z, nx, ny, nz, ao, tmpC, [0, 0, 0]);
  }
  function topColor(k, R, layer, x, y, z, nx, ny, nz, ao) {
    if (R && (R.container || k === K.CRATE || k === K.STALL || k === K.KIOSK)) tmpC.copy(R.tint);
    else tmpC.set(TOP_COL[layer] ?? WALL_COL[k] ?? '#30335a');
    const o = bake(x, y, z, nx, ny, nz, ao, tmpC, [0, 0, 0]);
    if (k === K.BASE) {
      const t = z < 52 ? tA : tB;
      o[0] = o[0] * 0.75 + t.r * 0.07;
      o[1] = o[1] * 0.75 + t.g * 0.07;
      o[2] = o[2] * 0.75 + t.b * 0.07;
    }
    return o;
  }

  // emit one piece of wall between two end points A, B (each with bot/top), split into texture bands
  function wallPiece(k, R, s, ax, az, aBot, aTop, bx, bz, bBot, bTop, nA, nB, uA, uB) {
    for (const [y0, y1, layer, vOrg] of bands(k, R, s, Math.max(aTop, bTop))) {
      const a0 = Math.min(Math.max(y0, aBot), aTop);
      const a1 = Math.min(Math.max(y1, aBot), aTop);
      const b0 = Math.min(Math.max(y0, bBot), bTop);
      const b1 = Math.min(Math.max(y1, bBot), bTop);
      if (a1 - a0 < 0.005 && b1 - b0 < 0.005) continue;
      const [tw, th] = TILE[layer];
      // split tall bands so the baked light pools stay smooth
      const steps = Math.max(1, Math.ceil(Math.max(a1 - a0, b1 - b0) / 2.6));
      for (let q = 0; q < steps; q++) {
        const ya0 = a0 + ((a1 - a0) * q) / steps;
        const ya1 = a0 + ((a1 - a0) * (q + 1)) / steps;
        const yb0 = b0 + ((b1 - b0) * q) / steps;
        const yb1 = b0 + ((b1 - b0) * (q + 1)) / steps;
        const ao = (y, bot) => 0.6 + 0.4 * Math.min(1, (y - bot) / 1.2);
        out.quad(
          [ax, ya0, az], [bx, yb0, bz], [bx, yb1, bz], [ax, ya1, az],
          wallColor(k, R, ax, ya0, az, nA[0], 0, nA[1], ao(ya0, aBot)),
          wallColor(k, R, bx, yb0, bz, nB[0], 0, nB[1], ao(yb0, bBot)),
          wallColor(k, R, bx, yb1, bz, nB[0], 0, nB[1], ao(yb1, bBot)),
          wallColor(k, R, ax, ya1, az, nA[0], 0, nA[1], ao(ya1, aBot)),
          [uA / tw, (ya0 - vOrg) / th], [uB / tw, (yb0 - vOrg) / th], [uB / tw, (yb1 - vOrg) / th], [uA / tw, (ya1 - vOrg) / th],
          layer,
        );
      }
    }
  }
  // the 45° bevel strip from a wall's top edge up to the (inset) top face
  function bevelPiece(k, R, i, j, layer, ax, az, aTop, bx, bz, bTop, nA, nB, bA, bB, uA, uB) {
    const ia = [ax - nA[0] * bA, az - nA[1] * bA];
    const ib = [bx - nB[0] * bB, bz - nB[1] * bB];
    const hiA = H(i, j, ia[0], ia[1]);
    const hiB = H(i, j, ib[0], ib[1]);
    const lift = (c) => [Math.min(1.2, c[0] * 1.3 + 0.03), Math.min(1.2, c[1] * 1.3 + 0.03), Math.min(1.2, c[2] * 1.3 + 0.04)];
    const col = (x, y, z, n) => lift(topColor(k, R, layer, x, y, z, n[0] * 0.7, 0.71, n[1] * 0.7, 1));
    const hz = k === K.PLATFORM || k === K.RAMP;
    const lay = hz ? L.HAZARD : layer;
    const [tw] = TILE[lay];
    out.quad(
      [ax, aTop - bA, az], [bx, bTop - bB, bz], [ib[0], hiB, ib[1]], [ia[0], hiA, ia[1]],
      col(ax, aTop, az, nA), col(bx, bTop, bz, nB), col(ib[0], hiB, ib[1], nB), col(ia[0], hiA, ia[1], nA),
      [uA / tw, 0], [uB / tw, 0], [uB / tw, 1], [uA / tw, 1],
      lay,
    );
  }

  // ---------- every cell ----------
  const face = [null, null, null, null];
  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      const c = map.idx(i, j);
      const k = map.kind[c];

      // ---- the tall tower ring: windows + shops at street level, no rounding ----
      if (isTower(i, j)) {
        if (!map.inside(i, j)) continue;
        for (const s of SIDES) {
          const ni = i + s.di;
          const nj = j + s.dj;
          if (!map.inside(ni, nj) || isTower(ni, nj)) continue;
          const ax = i + s.a[0];
          const az = j + s.a[1];
          const bx = i + s.b[0];
          const bz = j + s.b[1];
          const top = towerTop(i, j);
          const botA = H(ni, nj, ax, az);
          const botB = H(ni, nj, bx, bz);
          const uA = alongOf(s, ax, az);
          const uB = alongOf(s, bx, bz);
          // shop podium
          const pod = Math.max(botA, botB) + 3.2;
          const n = [s.di, s.dj];
          const shopCol = (x, y, z) => bake(x, y, z, s.di, 0, s.dj, 0.6 + 0.4 * Math.min(1, (y - botA) / 1.2), tmpC.set('#2a2c4a'), [0, 0, 0]);
          const [sw, sh] = TILE[L.SHOPFRONT];
          out.quad(
            [ax, botA, az], [bx, botB, bz], [bx, pod, bz], [ax, pod, az],
            shopCol(ax, botA, az), shopCol(bx, botB, bz), shopCol(bx, pod, bz), shopCol(ax, pod, az),
            [uA / sw, (botA - botA) / sh], [uB / sw, (botB - botA) / sh], [uB / sw, (pod - botA) / sh], [uA / sw, (pod - botA) / sh],
            L.SHOPFRONT,
          );
          const f = (y) => {
            const v = Math.min(1, 0.55 + y / 60);
            return [v, v, v];
          };
          const [tw, th] = TILE[L.TOWER];
          out.quad(
            [ax, pod, az], [bx, pod, bz], [bx, top, bz], [ax, top, az],
            f(pod), f(pod), f(top), f(top),
            [uA / tw, pod / th], [uB / tw, pod / th], [uB / tw, top / th], [uA / tw, top / th],
            L.TOWER,
          );
          void n;
          faces.push({ tower: true, i, j, k, di: s.di, dj: s.dj, ax, az, bx, bz, topA: top, topB: top, floorA: botA, floorB: botB, convexA: false, convexB: false, R: null, along: [uA, uB] });
        }
        continue;
      }

      const R = reg[c] >= 0 ? regions[reg[c]] : null;
      const [r, bev] = SHAPE[k] || NOSHAPE;
      const tLayer = topLayer(k, R, c);
      // which sides drop down to a lower neighbour?
      let anyFace = false;
      for (let n = 0; n < 4; n++) {
        const s = SIDES[n];
        const ni = i + s.di;
        const nj = j + s.dj;
        face[n] = null;
        if (!map.inside(ni, nj) || isTower(ni, nj)) continue;
        const ax = i + s.a[0];
        const az = j + s.a[1];
        const bx = i + s.b[0];
        const bz = j + s.b[1];
        const topA = H(i, j, ax, az);
        const topB = H(i, j, bx, bz);
        const botA = H(ni, nj, ax, az);
        const botB = H(ni, nj, bx, bz);
        if (topA <= botA + 0.01 && topB <= botB + 0.01) continue;
        face[n] = { s, n, ni, nj, ax, az, bx, bz, topA, topB, botA, botB,
          bA: Math.min(bev, Math.max(0, topA - botA) * 0.45), bB: Math.min(bev, Math.max(0, topB - botB) * 0.45) };
        anyFace = true;
      }
      // rounded outside corners: corner n sits between side n and side n+1
      const convex = [false, false, false, false];
      if (r > 0)
        for (let n = 0; n < 4; n++) {
          const F = face[n];
          const G = face[(n + 1) % 4];
          convex[n] = !!(F && G && F.topB - F.botB > 0.25 && G.topA - G.botA > 0.25);
        }

      // ---- top face ----
      const ramp = map.rx[c] !== 0 || map.rz[c] !== 0;
      const nInv = 1 / Math.sqrt(map.rx[c] ** 2 + 1 + map.rz[c] ** 2);
      const tn = [-map.rx[c] * nInv, nInv, -map.rz[c] * nInv];
      // ambient occlusion at the 4 grid corners, interpolated for inner points
      const aoC = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([x, z]) => {
        let ao = 1;
        const y = H(i, j, x, z);
        for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) if (H(x + di, z + dj, x, z) > y + 0.6) ao -= 0.16;
        return Math.max(0.45, ao);
      });
      const aoAt = (x, z) => {
        const u = x - i;
        const v = z - j;
        return (aoC[0] * (1 - u) + aoC[1] * u) * (1 - v) + (aoC[2] * (1 - u) + aoC[3] * u) * v;
      };
      const [tw, th] = TILE[tLayer];
      const rotUv = ramp && map.rx[c] !== 0; // ramp ribs run across the slope
      const topUv = (x, z) => {
        let u = x;
        let v = z;
        if (R && (R.container || k === K.CRATE || k === K.STALL)) {
          u = x - R.i0;
          v = z - R.j0;
          if (R.container && R.long === 'z') [u, v] = [v, u];
        }
        if (rotUv) [u, v] = [v, u];
        return [u / tw, v / th];
      };
      const topV = (x, z) => {
        const y = H(i, j, x, z);
        return { p: [x, y, z], c: topColor(k, R, tLayer, x, y, z, tn[0], tn[1], tn[2], aoAt(x, z)), u: topUv(x, z) };
      };
      if (!anyFace) {
        const q = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]].map(([x, z]) => topV(x, z));
        out.quad(q[0].p, q[1].p, q[2].p, q[3].p, q[0].c, q[1].c, q[2].c, q[3].c, q[0].u, q[1].u, q[2].u, q[3].u, tLayer);
        continue;
      }
      // outline of the top face, walking corner by corner (same order as SIDES)
      const ring = [];
      for (let n = 0; n < 4; n++) {
        const F = face[n];
        const G = face[(n + 1) % 4];
        const s = SIDES[n];
        const sn = SIDES[(n + 1) % 4];
        const px = i + s.b[0];
        const pz = j + s.b[1];
        if (convex[n]) {
          const bc = Math.min(F.bB, G.bA);
          const cx = px - s.di * r - sn.di * r;
          const cz = pz - s.dj * r - sn.dj * r;
          const th0 = Math.atan2(s.dj, s.di);
          for (let m = 0; m <= SEG; m++) {
            const t = th0 - (m * Math.PI) / 2 / SEG;
            ring.push([cx + Math.cos(t) * (r - bc), cz + Math.sin(t) * (r - bc)]);
          }
        } else {
          ring.push([px - (F ? s.di * F.bB : 0) - (G ? sn.di * G.bA : 0), pz - (F ? s.dj * F.bB : 0) - (G ? sn.dj * G.bA : 0)]);
        }
      }
      const mid = topV(i + 0.5, j + 0.5);
      const rv = ring.map(([x, z]) => topV(x, z));
      for (let n = 0; n < rv.length; n++) {
        const A = rv[n];
        const B = rv[(n + 1) % rv.length];
        out.tri(mid.p, A.p, B.p, mid.c, A.c, B.c, mid.u, A.u, B.u, tLayer);
      }

      // ---- walls + bevels ----
      for (let n = 0; n < 4; n++) {
        const F = face[n];
        if (!F) continue;
        const s = F.s;
        const nrm = [s.di, s.dj];
        const tx = F.bx - F.ax;
        const tz = F.bz - F.az;
        const aIn = convex[(n + 3) % 4] ? r : 0;
        const bIn = convex[n] ? r : 0;
        const ax = F.ax + tx * aIn;
        const az = F.az + tz * aIn;
        const bx = F.bx - tx * bIn;
        const bz = F.bz - tz * bIn;
        const aTop = H(i, j, ax, az);
        const bTop = H(i, j, bx, bz);
        const aBot = H(F.ni, F.nj, ax, az);
        const bBot = H(F.ni, F.nj, bx, bz);
        const u0 = uOrigin(s, R);
        const uA = alongOf(s, ax, az) - u0;
        const uB = alongOf(s, bx, bz) - u0;
        wallPiece(k, R, s, ax, az, aBot, aTop - F.bA, bx, bz, bBot, bTop - F.bB, nrm, nrm, uA, uB);
        faces.push({
          tower: false, i, j, k, di: s.di, dj: s.dj, ax: F.ax, az: F.az, bx: F.bx, bz: F.bz, topA: F.topA, topB: F.topB,
          floorA: F.botA, floorB: F.botB, convexA: aIn > 0, convexB: bIn > 0, r, R, along: [alongOf(s, F.ax, F.az), alongOf(s, F.bx, F.bz)],
        });
        if (F.bA > 0.002 || F.bB > 0.002) bevelPiece(k, R, i, j, tLayer, ax, az, aTop, bx, bz, bTop, nrm, nrm, F.bA, F.bB, uA, uB);

        // rounded corner at this side's far end
        if (!convex[n]) continue;
        const G = face[(n + 1) % 4];
        const sn = G.s;
        const px = F.bx;
        const pz = F.bz;
        const cx = px - s.di * r - sn.di * r;
        const cz = pz - s.dj * r - sn.dj * r;
        const bot = Math.min(F.botB, G.botA);
        const bc = Math.min(F.bB, G.bA);
        const th0 = Math.atan2(s.dj, s.di);
        corners.push({ x: px, z: pz, r, top: F.topB });
        for (let m = 0; m < SEG; m++) {
          const t0 = th0 - (m * Math.PI) / 2 / SEG;
          const t1 = th0 - ((m + 1) * Math.PI) / 2 / SEG;
          const n0 = [Math.cos(t0), Math.sin(t0)];
          const n1 = [Math.cos(t1), Math.sin(t1)];
          const qx0 = cx + n0[0] * r;
          const qz0 = cz + n0[1] * r;
          const qx1 = cx + n1[0] * r;
          const qz1 = cz + n1[1] * r;
          const top0 = H(i, j, qx0, qz0);
          const top1 = H(i, j, qx1, qz1);
          const arcLen = (r * Math.PI) / 2 / SEG;
          const ua = uB + m * arcLen;
          const ub = uB + (m + 1) * arcLen;
          wallPiece(k, R, s, qx0, qz0, bot, top0 - bc, qx1, qz1, bot, top1 - bc, n0, n1, ua, ub);
          if (bc > 0.002) bevelPiece(k, R, i, j, tLayer, qx0, qz0, top0, qx1, qz1, top1, n0, n1, bc, bc, ua, ub);
        }
      }
    }
  return { corners, regions, faces };
}
