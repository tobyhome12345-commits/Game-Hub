// =============================================================
//  BUILD — turns the map (core/hold.js) into the 3D Hold
// =============================================================
//  Everything is made by code and merged into a handful of big
//  meshes (one per material):
//    stairs   – the Coil: treads with yellow nosing, risers, landings,
//               the smooth underside and the outer stringer
//    metal    – railings, posts, gates, bridges' struts, pipes
//    concrete – the shaft wall (with door holes), the column, rooms
//    props    – furniture, crates, doors, generators
//    glow     – lamp bulbs, lit windows, vents (not lit by lights)
//    labels   – signs, level numbers, posters (one atlas texture)
//  The collision boxes in hold.js carry a `look`, and this file draws
//  each one from the SAME numbers, so what you see is what you hit.
// =============================================================

import {
  Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, PointLight, HemisphereLight, BufferGeometry,
  Float32BufferAttribute, Points, PointsMaterial, AdditiveBlending, PlaneGeometry, DoubleSide, Object3D,
} from 'three';
import { Mesher, rgb, shade, mix, cross, norm } from './mesher.js';
import { plate, concrete, atlas, glowDisc } from './textures.js';
import { labelItems } from './labels.js';
import { HOLD, FLOOR_Y, T_LO, T_HI, helixY, axisOf, levelName } from '../core/hold.js';

const { P, A, LW, STEPS: N, R_IN, R_OUT, R_WALL, BW, DOOR, K_LO, K_HI } = HOLD;
const TOP_Y = K_HI * P + 36;
const C = {
  metal: rgb('#77716a'),
  metalDark: rgb('#3e3b38'),
  stripe: rgb('#b8963a'),
  under: rgb('#3a3735'),
  rail: rgb('#4c4f54'),
  concrete: rgb('#66625c'),
  concreteDark: rgb('#4a4743'),
  band: rgb('#8a5428'),
  column: rgb('#56585d'),
  flatWall: rgb('#8f7c68'),
  flatFloor: rgb('#5d4836'),
  ceil: rgb('#4c4642'),
  storeWall: rgb('#5d666b'),
  storeFloor: rgb('#4e4d4a'),
  wood: rgb('#7a5636'),
  woodDark: rgb('#553b25'),
  door: rgb('#47505a'),
  steel: rgb('#5d6268'),
  crate: rgb('#80603a'),
  cream: rgb('#d9d0bd'),
};
const UP = [0, 1, 0];
const P3 = (t, r, y) => [Math.cos(t) * r, y, Math.sin(t) * r];

export function buildWorld(L, opts = {}) {
  const group = new Group();
  const tex = { plate: plate(), concrete: concrete() };
  const labels = atlas(labelItems());

  const mats = {
    stairs: new MeshStandardMaterial({ vertexColors: true, map: tex.plate, roughness: 0.62, metalness: 0.2 }),
    metal: new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }),
    concrete: new MeshStandardMaterial({ vertexColors: true, map: tex.concrete, roughness: 0.95, metalness: 0 }),
    props: new MeshStandardMaterial({ vertexColors: true, map: tex.concrete, roughness: 0.8, metalness: 0.05 }),
    glow: new MeshBasicMaterial({ vertexColors: true }),
    labels: new MeshStandardMaterial({
      map: labels.tex, transparent: true, alphaTest: 0.04, roughness: 0.9, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
  };

  const st = new Mesher(1.6, 3); // stairs + landings + bridges' floors
  const mt = new Mesher(1, 5); // railings & metalwork
  const cc = new Mesher(4, 7); // concrete
  const pr = new Mesher(1.2, 9); // props
  const gl = new Mesher(1, 13); // glowing bits
  const lb = { pos: [], nor: [], uv: [] }; // labels

  // ---------- labels ----------
  function labelQuad(id, a, b, c, d, n, u0, u1) {
    const R = labels.rects[id];
    const U0 = R.u0 + (R.u1 - R.u0) * (u0 ?? 0), U1 = R.u0 + (R.u1 - R.u0) * (u1 ?? 1);
    // a = bottom-left, b = bottom-right, c = top-right, d = top-left
    for (const [p, u, v] of [[a, U0, R.v0], [b, U1, R.v0], [c, U1, R.v1], [a, U0, R.v0], [c, U1, R.v1], [d, U0, R.v1]]) {
      lb.pos.push(p[0], p[1], p[2]);
      lb.nor.push(n[0], n[1], n[2]);
      lb.uv.push(u, v);
    }
  }
  // a flat label: centre, which way it faces, which way is "up" on it
  function flatLabel(id, c, n, w, h, up = [0, 1, 0]) {
    const r = cross(up, n);
    const hw = w / 2, hh = h / 2;
    const P = (x, y) => [c[0] + r[0] * x + up[0] * y, c[1] + r[1] * x + up[1] * y, c[2] + r[2] * x + up[2] * y];
    labelQuad(id, P(-hw, -hh), P(hw, -hh), P(hw, hh), P(-hw, hh), n);
  }
  // a label bent round a cylinder (inward = on the shaft wall, seen from inside)
  function curvedLabel(id, ang, y, w, h, r, inward = true, strips = 10) {
    const half = w / r / 2;
    for (let i = 0; i < strips; i++) {
      const f0 = i / strips, f1 = (i + 1) / strips;
      const a0 = inward ? ang - half + 2 * half * f0 : ang + half - 2 * half * f0;
      const a1 = inward ? ang - half + 2 * half * f1 : ang + half - 2 * half * f1;
      const am = (a0 + a1) / 2;
      const n = inward ? [-Math.cos(am), 0, -Math.sin(am)] : [Math.cos(am), 0, Math.sin(am)];
      labelQuad(id, P3(a0, r, y - h / 2), P3(a1, r, y - h / 2), P3(a1, r, y + h / 2), P3(a0, r, y + h / 2), n, f0, f1);
    }
  }

  // ---------- the Coil ----------
  const dT = (A - LW) / N;
  for (let k = K_LO; k <= K_HI; k++) {
    // landing
    const y = k * P;
    const t0 = k * A - LW / 2, t1 = k * A + LW / 2;
    for (let i = 0; i < 6; i++) {
      const a = t0 + ((t1 - t0) * i) / 6, b = t0 + ((t1 - t0) * (i + 1)) / 6;
      st.quad(P3(a, R_IN, y), P3(a, R_OUT, y), P3(b, R_OUT, y), P3(b, R_IN, y), UP, st.grime(shade(C.metal, 0.92), 0.12));
      const m = (a + b) / 2;
      st.quad(P3(a, R_OUT, y - 0.22), P3(b, R_OUT, y - 0.22), P3(b, R_OUT, y), P3(a, R_OUT, y), [Math.cos(m), 0, Math.sin(m)], C.metalDark);
    }
    if (k > K_LO) {
      const yPrev = y - P / (N + 1);
      st.quad(P3(t0, R_IN, yPrev), P3(t0, R_OUT, yPrev), P3(t0, R_OUT, y), P3(t0, R_IN, y), [Math.sin(t0), 0, -Math.cos(t0)], shade(C.metalDark, 1.2));
    }
    if (k === K_HI) break;
    // the steps up to the next landing
    for (let j = 0; j < N; j++) {
      const ta = k * A + LW / 2 + j * dT, tb = ta + dT;
      const yt = k * P + ((j + 1) / (N + 1)) * P;
      const yp = k * P + (j / (N + 1)) * P;
      const cuts = [ta, ta + dT * 0.14, ta + dT * 0.57, tb];
      for (let i = 0; i < 3; i++) {
        const col = i === 0 ? st.grime(C.stripe, 0.2) : st.grime(C.metal, 0.16);
        st.quad(P3(cuts[i], R_IN, yt), P3(cuts[i], R_OUT, yt), P3(cuts[i + 1], R_OUT, yt), P3(cuts[i + 1], R_IN, yt), UP, col);
        const m = (cuts[i] + cuts[i + 1]) / 2;
        st.quad(P3(cuts[i], R_OUT, yt - 0.22), P3(cuts[i + 1], R_OUT, yt - 0.22), P3(cuts[i + 1], R_OUT, yt), P3(cuts[i], R_OUT, yt), [Math.cos(m), 0, Math.sin(m)], C.metalDark);
      }
      st.quad(P3(ta, R_IN, yp), P3(ta, R_OUT, yp), P3(ta, R_OUT, yt), P3(ta, R_IN, yt), [Math.sin(ta), 0, -Math.cos(ta)], st.grime(shade(C.metalDark, 1.25), 0.1));
    }
  }
  // underside + outer stringer, as one smooth ribbon
  const openAt = (t) => {
    const k = Math.round(t / A);
    if (k <= K_LO || k > K_HI) return false;
    return Math.abs(t - k * A) < Math.asin((BW / 2 + 0.03) / (R_OUT - 0.04));
  };
  {
    const dt = 0.05;
    for (let t = T_LO; t < T_HI - 1e-6; t += dt) {
      const ta = t, tb = Math.min(T_HI, t + dt);
      const ya = helixY(ta) - 0.42, yb = helixY(tb) - 0.42;
      st.quad(P3(ta, R_IN, ya), P3(ta, R_OUT + 0.03, ya), P3(tb, R_OUT + 0.03, yb), P3(tb, R_IN, yb), [0, -1, 0], C.under);
      const sa = helixY(ta) + (openAt(ta) ? -0.03 : 0.1), sb = helixY(tb) + (openAt(tb) ? -0.03 : 0.1);
      const m = (ta + tb) / 2;
      st.quad(P3(ta, R_OUT + 0.03, ya - 0.13), P3(tb, R_OUT + 0.03, yb - 0.13), P3(tb, R_OUT + 0.03, sb), P3(ta, R_OUT + 0.03, sa), [Math.cos(m), 0, Math.sin(m)], st.grime(shade(C.metalDark, 1.1), 0.08));
      st.quad(P3(ta, R_OUT - 0.02, ya - 0.13), P3(tb, R_OUT - 0.02, yb - 0.13), P3(tb, R_OUT + 0.03, yb - 0.13), P3(ta, R_OUT + 0.03, ya - 0.13), [0, -1, 0], C.metalDark);
    }
  }
  // handrail + posts (gaps where bridges join)
  {
    const rr = R_OUT - 0.05;
    let run = [], mid = [];
    const flush = () => {
      if (run.length > 1) {
        mt.tube(run, 0.035, 6, C.rail);
        mt.tube(mid, 0.02, 5, shade(C.rail, 0.85));
      }
      run = [];
      mid = [];
    };
    for (let t = T_LO + 0.02; t < T_HI; t += 0.06) {
      if (openAt(t)) {
        flush();
        continue;
      }
      const y = helixY(t);
      run.push(P3(t, rr, y + 1.0));
      mid.push(P3(t, rr, y + 0.52));
    }
    flush();
    for (let t = T_LO + 0.05; t < T_HI; t += 0.3) {
      if (openAt(t)) continue;
      const p = P3(t, rr, 0);
      mt.ybox(p[0], p[2], helixY(t) - 0.05, helixY(t) + 1.0, t, 0.022, 0.022, C.rail, 0);
    }
  }

  // ---------- the column ----------
  cc.cyl(0, 0, FLOOR_Y, TOP_Y, R_IN, 40, C.column, { caps: false });
  for (let k = K_LO; k <= K_HI + 5; k++) {
    const y = k * P;
    mt.cyl(0, 0, y + 2.05, y + 2.18, R_IN + 0.05, 40, C.metalDark, { caps: true });
    mt.cyl(0, 0, y - 0.6, y - 0.45, R_IN + 0.04, 40, C.metalDark, { caps: true });
    if (k <= K_HI) {
      // a caged lamp facing each landing
      const a = k * A;
      const p = P3(a, R_IN + 0.12, y + 2.4);
      pr.ybox(p[0], p[2], y + 2.3, y + 2.52, a, 0.12, 0.16, C.metalDark, 0);
      const q = P3(a, R_IN + 0.24, y + 2.4);
      gl.ybox(q[0], q[2], y + 2.34, y + 2.46, a, 0.03, 0.1, [2.6, 1.7, 0.9], 0);
    }
  }
  // painted arrows on the column
  curvedLabel('down', 0.05, 1.3, 0.9, 0.55, R_IN + 0.01, false, 6);
  curvedLabel('greens', A + 0.05, P + 1.3, 0.9, 0.55, R_IN + 0.01, false, 6);
  curvedLabel('greens', 2 * A + 0.05, 2 * P + 1.3, 0.9, 0.55, R_IN + 0.01, false, 6);

  // ---------- the shaft wall ----------
  {
    const SEG = 120;
    const doorAt = new Map(); // level → segment index of its door's left edge
    for (const b of L.bridges) {
      let a = b.a % (Math.PI * 2);
      if (a < 0) a += Math.PI * 2;
      doorAt.set(b.k, Math.round((a / (Math.PI * 2)) * SEG) - 1);
    }
    const ring = (y0, y1, col, k, hole) => {
      const d = doorAt.get(k);
      for (let i = 0; i < SEG; i++) {
        if (hole && d !== undefined && (i === ((d + SEG) % SEG) || i === ((d + 1 + SEG) % SEG))) continue;
        const a0 = (i / SEG) * Math.PI * 2, a1 = ((i + 1) / SEG) * Math.PI * 2;
        const n0 = [-Math.cos(a0), 0, -Math.sin(a0)], n1 = [-Math.cos(a1), 0, -Math.sin(a1)];
        cc.quadSmooth(P3(a0, R_WALL, y0), P3(a1, R_WALL, y0), P3(a1, R_WALL, y1), P3(a0, R_WALL, y1), n0, n1, n1, n0, cc.grime(col, 0.08));
      }
    };
    for (let k = K_LO; k <= K_HI + 5; k++) {
      const y = k * P;
      const bottom = k === K_LO ? FLOOR_Y - 0.5 : y - 0.3;
      ring(bottom, y + 0.9, C.concreteDark, k, true);
      ring(y + 0.9, y + 1.12, C.band, k, true);
      ring(y + 1.12, y + 2.3, C.concrete, k, true);
      ring(y + 2.3, y + P - 0.3, shade(C.concrete, 1.06), k, false);
      // a ledge round each level, just under the floor line
      for (let i = 0; i < SEG; i++) {
        const a0 = (i / SEG) * Math.PI * 2, a1 = ((i + 1) / SEG) * Math.PI * 2;
        cc.quad(P3(a0, R_WALL - 0.16, y - 0.06), P3(a1, R_WALL - 0.16, y - 0.06), P3(a1, R_WALL, y - 0.06), P3(a0, R_WALL, y - 0.06), UP, C.concreteDark);
        const n = [-Math.cos(a0), 0, -Math.sin(a0)];
        cc.quad(P3(a0, R_WALL - 0.16, y - 0.36), P3(a1, R_WALL - 0.16, y - 0.36), P3(a1, R_WALL - 0.16, y - 0.06), P3(a0, R_WALL - 0.16, y - 0.06), n, shade(C.concreteDark, 0.9));
      }
    }
    // the shaft floor (machine floor) and its glow
    cc.disc(0, FLOOR_Y, 0, R_WALL, 64, shade(C.concreteDark, 0.8));
  }

  // ---------- each level: door, frame, number, lamp, struts ----------
  const rand = (() => {
    let s = 99;
    return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  })();
  for (const b of L.bridges) {
    const y = b.y;
    const { ax, az } = b;
    const W = (s, w, yy) => [s * ax - w * az, yy, s * az + w * ax];
    const abox = (m, s0, s1, w0, w1, y0, y1, col, amt) => {
      const p = W(s0, w0, 0), q = W(s1, w1, 0);
      m.box(Math.min(p[0], q[0]), Math.max(p[0], q[0]), y0, y1, Math.min(p[2], q[2]), Math.max(p[2], q[2]), col, {}, amt);
    };
    // door frame
    abox(pr, R_WALL - 0.12, R_WALL + 0.05, -DOOR - 0.14, -DOOR, y, y + 2.32, C.steel);
    abox(pr, R_WALL - 0.12, R_WALL + 0.05, DOOR, DOOR + 0.14, y, y + 2.32, C.steel);
    abox(pr, R_WALL - 0.12, R_WALL + 0.05, -DOOR - 0.14, DOOR + 0.14, y + 2.2, y + 2.36, C.steel);
    abox(cc, R_WALL - 0.02, R_WALL + 0.3, -DOOR - 0.05, DOOR + 0.05, y + 2.2, y + 2.6, C.concreteDark);
    abox(cc, R_WALL + 0.02, R_WALL + 0.3, -DOOR - 0.05, -DOOR, y, y + 2.6, C.concreteDark);
    abox(cc, R_WALL + 0.02, R_WALL + 0.3, DOOR, DOOR + 0.05, y, y + 2.6, C.concreteDark);
    // lamp over the door
    abox(pr, R_WALL - 0.45, R_WALL - 0.02, -0.18, 0.18, y + 2.6, y + 2.72, C.metalDark, 0);
    abox(gl, R_WALL - 0.4, R_WALL - 0.1, -0.12, 0.12, y + 2.55, y + 2.6, [2.4, 1.6, 0.85], 0);
    // supports under the bridge
    for (const w of [-0.9, 0.9]) {
      const s0 = R_WALL - 0.05, s1 = R_OUT + 2.6;
      const p0 = W(s0, w, y - 1.9), p1 = W(s1, w, y - 0.25);
      const d = norm([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
      void d;
      mt.tube([p0, p1], 0.07, 6, C.metalDark);
    }
    // painted level number beside the door
    const off = 1.9 / R_WALL;
    curvedLabel(`lvl${levelName(b.k)}`, b.a + off, y + 1.45, 1.15, 0.67, R_WALL - 0.02, true, 6);
  }

  // ---------- room boxes (walls, floors, furniture, bridges, rails) ----------
  for (const b of L.boxes) {
    const flat = b.y0 < 4 && b.y1 < 4 && b.x0 > 12;
    switch (b.look) {
      case 'wall':
        cc.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, flat ? C.flatWall : C.storeWall, {}, 0.05);
        break;
      case 'ceil':
        cc.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, C.ceil, {}, 0.04);
        break;
      case 'floorFlat':
        floorBoards(b);
        break;
      case 'floorStore':
        st.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, C.storeFloor, {}, 0.05);
        break;
      case 'bridge':
        st.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, shade(C.metal, 0.95), {}, 0.08);
        break;
      case 'rail':
        bridgeRail(b);
        break;
      case 'door':
        doorSlab(b);
        break;
      case 'flatDoor':
        break; // a separate moving mesh
      case 'counter':
        counter(b);
        break;
      case 'cupboard':
        pr.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, C.woodDark);
        pr.box(b.x0 + 0.03, (b.x0 + b.x1) / 2 - 0.01, b.y0 + 0.04, b.y1 - 0.04, b.z1, b.z1 + 0.015, C.wood);
        pr.box((b.x0 + b.x1) / 2 + 0.01, b.x1 - 0.03, b.y0 + 0.04, b.y1 - 0.04, b.z1, b.z1 + 0.015, C.wood);
        break;
      case 'table':
        table(b);
        break;
      case 'chair':
        chair(b, false);
        break;
      case 'chairDown':
        chair(b, true);
        break;
      case 'shelf':
        shelf(b, flat);
        break;
      case 'armchair':
        armchair(b);
        break;
      case 'bed':
        bed(b, rgb('#8a3d33'), true);
        break;
      case 'bedDad':
        bed(b, rgb('#4d5a6b'), false);
        break;
      case 'desk':
        desk(b);
        break;
      case 'locker':
        locker(b);
        break;
      case 'crate':
        crate(b);
        break;
      case 'bench':
        bench(b);
        break;
    }
  }

  function floorBoards(b) {
    // linoleum tiles
    const T = 0.6;
    for (let x = b.x0; x < b.x1 - 1e-6; x += T) {
      for (let z = b.z0; z < b.z1 - 1e-6; z += T) {
        const odd = (Math.round((x - b.x0) / T) + Math.round((z - b.z0) / T)) % 2;
        const col = pr.grime(odd ? C.flatFloor : shade(C.flatFloor, 0.82), 0.1);
        pr.quad([x, b.y1, z], [Math.min(b.x1, x + T), b.y1, z], [Math.min(b.x1, x + T), b.y1, Math.min(b.z1, z + T)], [x, b.y1, Math.min(b.z1, z + T)], UP, col);
      }
    }
    pr.box(b.x0, b.x1, b.y0, b.y1 - 0.002, b.z0, b.z1, C.flatFloor, { top: true });
  }

  function bridgeRail(b) {
    const alongX = b.x1 - b.x0 > b.z1 - b.z0;
    const y = b.y0;
    const c0 = alongX ? b.x0 : b.z0, c1 = alongX ? b.x1 : b.z1;
    const w = alongX ? (b.z0 + b.z1) / 2 : (b.x0 + b.x1) / 2;
    const at = (c, yy) => (alongX ? [c, yy, w] : [w, yy, c]);
    mt.tube([at(c0, y + 1.0), at(c1, y + 1.0)], 0.035, 6, C.rail);
    mt.tube([at(c0, y + 0.52), at(c1, y + 0.52)], 0.02, 5, shade(C.rail, 0.85));
    // kick plate
    const k0 = at(c0, 0), k1 = at(c1, 0);
    mt.box(Math.min(k0[0], k1[0]) - (alongX ? 0 : 0.012), Math.max(k0[0], k1[0]) + (alongX ? 0 : 0.012), y, y + 0.12, Math.min(k0[2], k1[2]) - (alongX ? 0.012 : 0), Math.max(k0[2], k1[2]) + (alongX ? 0.012 : 0), C.metalDark, {}, 0);
    const n = Math.max(2, Math.round((c1 - c0) / 1.15));
    for (let i = 0; i <= n; i++) {
      const c = c0 + ((c1 - c0) * i) / n;
      const p = at(c, 0);
      mt.box(p[0] - 0.025, p[0] + 0.025, y, y + 1.0, p[2] - 0.025, p[2] + 0.025, C.rail, {}, 0);
    }
  }

  function doorSlab(b) {
    pr.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, C.door, {}, 0.12);
    // little window + a light behind some of them
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const alongX = b.x1 - b.x0 > b.z1 - b.z0;
    const lit = rand() < 0.6;
    const col = lit ? [1.8, 1.15, 0.55] : [0.05, 0.06, 0.07];
    if (alongX) gl.box(cx - 0.15, cx + 0.15, b.y0 + 1.45, b.y0 + 1.75, b.z0 - 0.005, b.z1 + 0.005, col, {}, 0);
    else gl.box(b.x0 - 0.005, b.x1 + 0.005, b.y0 + 1.45, b.y0 + 1.75, cz - 0.15, cz + 0.15, col, {}, 0);
  }

  function counter(b) {
    pr.box(b.x0, b.x1, b.y0, b.y1 - 0.05, b.z0, b.z1 - 0.02, C.woodDark);
    pr.box(b.x0 - 0.02, b.x1 + 0.02, b.y1 - 0.05, b.y1, b.z0, b.z1 + 0.02, rgb('#a59c8c'), {}, 0.04);
    // cupboard doors
    for (let x = b.x0 + 0.05; x < b.x1 - 0.3; x += 0.6) pr.box(x, x + 0.55, b.y0 + 0.1, b.y1 - 0.12, b.z1 - 0.02, b.z1, C.wood, {}, 0.06);
    // stove
    pr.box(16.45, 17.35, b.y1, b.y1 + 0.03, b.z0 + 0.05, b.z1 - 0.05, rgb('#2a2a2c'), {}, 0);
    for (const [x, z] of [[16.7, -3.85], [17.1, -3.55], [16.7, -3.55], [17.1, -3.85]]) pr.disc(x, b.y1 + 0.035, z, 0.09, 10, rgb('#141414'));
    // sink
    pr.box(14.6, 15.3, b.y1 - 0.001, b.y1 + 0.005, b.z0 + 0.08, b.z1 - 0.08, rgb('#8d9094'), {}, 0);
    pr.box(14.9, 14.95, b.y1, b.y1 + 0.3, b.z0 + 0.03, b.z0 + 0.08, rgb('#8d9094'), {}, 0);
    // tins
    pr.cyl(15.6, -3.8, b.y1, b.y1 + 0.18, 0.06, 10, rgb('#a33a2a'));
    pr.cyl(15.78, -3.82, b.y1, b.y1 + 0.14, 0.055, 10, rgb('#3a6a8a'));
  }

  function table(b) {
    pr.box(b.x0, b.x1, b.y1 - 0.06, b.y1, b.z0, b.z1, C.wood, {}, 0.06);
    for (const [x, z] of [[b.x0 + 0.05, b.z0 + 0.05], [b.x1 - 0.1, b.z0 + 0.05], [b.x0 + 0.05, b.z1 - 0.1], [b.x1 - 0.1, b.z1 - 0.1]]) pr.box(x, x + 0.05, b.y0, b.y1 - 0.06, z, z + 0.05, C.woodDark, {}, 0);
    // a mug and an upset plate
    pr.cyl(15.6, 0.8, b.y1, b.y1 + 0.1, 0.045, 10, rgb('#d8d2c4'));
    pr.disc(16.15, b.y1 + 0.004, 1.2, 0.13, 14, rgb('#cfc8b8'));
  }

  function chair(b, down) {
    if (!down) {
      pr.box(b.x0, b.x1, b.y1 - 0.05, b.y1, b.z0, b.z1, C.wood);
      for (const [x, z] of [[b.x0, b.z0], [b.x1 - 0.04, b.z0], [b.x0, b.z1 - 0.04], [b.x1 - 0.04, b.z1 - 0.04]]) pr.box(x, x + 0.04, b.y0, b.y1 - 0.05, z, z + 0.04, C.woodDark, {}, 0);
      pr.box(b.x0, b.x0 + 0.05, b.y1, b.y1 + 0.5, b.z0, b.z1, C.wood);
    } else {
      // knocked over: seat on its edge, back flat on the floor
      pr.box(b.x0, b.x0 + 0.5, 0, 0.05, b.z0, b.z1, C.wood);
      pr.box(b.x0 + 0.48, b.x0 + 0.53, 0, 0.45, b.z0, b.z1, C.wood);
      pr.box(b.x0 + 0.53, b.x1, 0.38, 0.42, b.z0, b.z0 + 0.04, C.woodDark, {}, 0);
      pr.box(b.x0 + 0.53, b.x1, 0.03, 0.07, b.z1 - 0.04, b.z1, C.woodDark, {}, 0);
    }
  }

  function shelf(b, flat) {
    const col = flat ? C.wood : C.steel;
    const facePlusZ = b.z1 < 5 && b.z0 > 3; // flat shelf on the south wall faces -z
    pr.box(b.x0, b.x0 + 0.05, b.y0, b.y1, b.z0, b.z1, col);
    pr.box(b.x1 - 0.05, b.x1, b.y0, b.y1, b.z0, b.z1, col);
    if (!flat) {
      pr.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z0 + 0.04, col);
      pr.box(b.x0, b.x1, b.y0, b.y1, b.z1 - 0.04, b.z1, col);
    }
    const boards = flat ? [0.05, 0.65, 1.3, 1.86] : [0.1, 0.75, 1.4, 2.05, 2.15];
    for (const y of boards) pr.box(b.x0, b.x1, b.y0 + y - 0.035, b.y0 + y, b.z0, b.z1, col, {}, 0.05);
    // stuff on the shelves
    const colors = ['#8a3d33', '#3e5a7a', '#6b8a4a', '#b08a3a', '#5a4a6a', '#7a7066', '#9a5a2a'].map(rgb);
    for (let s = 0; s < boards.length - 1; s++) {
      const y = b.y0 + boards[s];
      if (flat) {
        let x = b.x0 + 0.08;
        while (x < b.x1 - 0.2) {
          const w = 0.04 + rand() * 0.06, h = 0.18 + rand() * 0.14;
          if (rand() < 0.75) pr.box(x, x + w, y, y + h, facePlusZ ? 3.68 : b.z0, facePlusZ ? 3.68 + 0.22 : b.z0 + 0.22, colors[Math.floor(rand() * colors.length)], {}, 0.1);
          x += w + 0.01 + (rand() < 0.15 ? 0.2 : 0);
        }
      } else {
        let z = b.z0 + 0.1;
        while (z < b.z1 - 0.3) {
          const d = 0.25 + rand() * 0.3, h = 0.2 + rand() * 0.3;
          if (rand() < 0.7) {
            const c = rand() < 0.6 ? rgb('#8a6a42') : colors[Math.floor(rand() * colors.length)];
            pr.box(b.x0 + 0.06, b.x1 - 0.06, y, y + h, z, z + d, c, {}, 0.12);
          }
          z += d + 0.05;
        }
      }
    }
  }

  function armchair(b) {
    const col = rgb('#6a4a3a');
    pr.box(b.x0 + 0.15, b.x1, b.y0, 0.42, b.z0 + 0.12, b.z1 - 0.12, col);
    pr.box(b.x0, b.x0 + 0.2, b.y0, b.y1, b.z0, b.z1, shade(col, 0.9));
    pr.box(b.x0 + 0.15, b.x1, b.y0, 0.62, b.z0, b.z0 + 0.15, shade(col, 0.95));
    pr.box(b.x0 + 0.15, b.x1, b.y0, 0.62, b.z1 - 0.15, b.z1, shade(col, 0.95));
    pr.box(b.x0 + 0.25, b.x1 - 0.05, 0.42, 0.5, b.z0 + 0.15, b.z1 - 0.15, rgb('#7a5644'));
  }

  function bed(b, blanket, kit) {
    pr.box(b.x0, b.x1, b.y0, 0.28, b.z0, b.z1, C.woodDark);
    pr.box(b.x0 + 0.04, b.x1 - 0.04, 0.28, 0.44, b.z0 + 0.04, b.z1 - 0.04, rgb('#cfc6b4'), {}, 0.04);
    // blanket, pushed back where Kit got up
    if (kit) {
      pr.box(b.x0 + 0.02, b.x0 + 1.2, 0.4, 0.5, b.z0 + 0.02, b.z1 - 0.3, blanket);
      pr.box(b.x0 + 0.5, b.x0 + 1.4, 0.38, 0.47, b.z1 - 0.32, b.z1 - 0.02, shade(blanket, 0.9));
    } else pr.box(b.x0 + 0.02, b.x1 - 0.45, 0.4, 0.5, b.z0 + 0.02, b.z1 - 0.02, blanket);
    pr.box(b.x1 - 0.45, b.x1 - 0.08, 0.44, 0.56, b.z0 + 0.15, b.z1 - 0.15, rgb('#e6e0d2'), {}, 0.03);
    pr.box(b.x1 - 0.06, b.x1, b.y0, 0.9, b.z0, b.z1, C.woodDark);
  }

  function desk(b) {
    pr.box(b.x0, b.x1, b.y1 - 0.04, b.y1, b.z0, b.z1, C.wood);
    pr.box(b.x0, b.x0 + 0.04, b.y0, b.y1 - 0.04, b.z0, b.z0 + 0.04, C.woodDark, {}, 0);
    pr.box(b.x1 - 0.04, b.x1, b.y0, b.y1 - 0.04, b.z0, b.z0 + 0.04, C.woodDark, {}, 0);
    pr.box(b.x1 - 0.45, b.x1, b.y0 + 0.3, b.y1 - 0.04, b.z0 + 0.04, b.z1 - 0.05, C.woodDark, {}, 0.04);
    pr.box(b.x0, b.x0 + 0.04, b.y0, b.y1 - 0.04, b.z1 - 0.04, b.z1, C.woodDark, {}, 0);
    // desk lamp (the light is in hold.js)
    pr.cyl(19.15, -0.35, b.y1, b.y1 + 0.03, 0.08, 10, C.metalDark);
    pr.box(19.13, 19.17, b.y1, b.y1 + 0.38, -0.37, -0.33, C.metalDark, {}, 0);
    pr.cyl(19.15, -0.45, b.y1 + 0.3, b.y1 + 0.42, 0.1, 10, rgb('#2f4a3a'), { caps: true });
    gl.disc(19.15, b.y1 + 0.299, -0.45, 0.08, 10, [2.4, 1.7, 1.0], false);
  }

  function locker(b) {
    pr.box(b.x0, b.x1, b.y0, b.y1, b.z0 + 0.03, b.z1, rgb('#56606a'));
    pr.box(b.x0 + 0.04, b.x1 - 0.04, b.y0 + 0.05, b.y1 - 0.05, b.z0 + 0.02, b.z0 + 0.05, rgb('#1d1f22'), {}, 0);
    // door hanging open
    pr.ybox(b.x0 - 0.18, b.z0 - 0.2, b.y0 + 0.03, b.y1 - 0.03, Math.PI / 2 + 0.6, 0.33, 0.015, rgb('#5f6a74'), 0);
  }

  function crate(b) {
    pr.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, C.crate, {}, 0.12);
    const e = 0.04;
    const dark = shade(C.crate, 0.7);
    for (const [x, z] of [[b.x0, b.z0], [b.x1 - e, b.z0], [b.x0, b.z1 - e], [b.x1 - e, b.z1 - e]]) pr.box(x - 0.005, x + e + 0.005, b.y0, b.y1, z - 0.005, z + e + 0.005, dark, {}, 0);
    pr.box(b.x0 - 0.005, b.x1 + 0.005, b.y1 - e, b.y1 + 0.004, b.z0 - 0.005, b.z1 + 0.005, dark, { bottom: true }, 0);
    pr.box(b.x0 - 0.005, b.x1 + 0.005, (b.y0 + b.y1) / 2 - 0.03, (b.y0 + b.y1) / 2 + 0.03, b.z0 - 0.006, b.z1 + 0.006, dark, { top: true, bottom: true }, 0);
  }

  function bench(b) {
    pr.box(b.x0, b.x1, b.y1 - 0.08, b.y1, b.z0, b.z1, rgb('#5a4a3a'));
    for (const x of [b.x0 + 0.05, b.x1 - 0.12]) pr.box(x, x + 0.07, b.y0, b.y1 - 0.08, b.z0 + 0.05, b.z1 - 0.05, C.steel, {}, 0);
    pr.box(b.x0 + 0.3, b.x0 + 0.55, b.y1, b.y1 + 0.18, b.z0 + 0.05, b.z0 + 0.3, C.steel);
    pr.cyl(0.4, 19.2, b.y1, b.y1 + 0.05, 0.12, 12, rgb('#8a2a20'));
  }

  // ---------- Kit's flat: the little things ----------
  // ceiling lamp
  pr.box(15.79, 15.81, 2.45, 2.7, -0.01, 0.01, C.metalDark, {}, 0);
  pr.cyl(15.8, 0, 2.38, 2.48, 0.22, 14, rgb('#3e5a4a'), { caps: false });
  gl.disc(15.8, 2.39, 0, 0.12, 10, [3, 2.2, 1.3], false);
  // pipes along the ceiling
  mt.tube([[13.3, 2.55, 3.7], [22, 2.55, 3.7]], 0.06, 8, rgb('#6b4a35'));
  mt.tube([[13.3, 2.6, 3.45], [18.4, 2.6, 3.45]], 0.04, 8, rgb('#4f5a52'));
  // radio
  pr.box(14.3, 14.75, 1.86, 2.1, 3.68, 3.92, rgb('#5a3a2a'));
  gl.box(14.38, 14.58, 1.95, 2.02, 3.675, 3.68, [1.6, 1.1, 0.4], {}, 0);
  // labels
  flatLabel('clock', [17.95, 1.85, -3.995], [0, 0, 1], 0.46, 0.46);
  flatLabel('poster', [13.305, 1.55, -2.35], [1, 0, 0], 0.62, 0.88);
  flatLabel('frame', [15.5, 2.04, 3.71], [0, 0, -1], 0.2, 0.25);
  flatLabel('calendar', [18.395, 1.5, 0.9], [-1, 0, 0], 0.32, 0.4);
  flatLabel('drawing', [19.1, 0.762, -0.55], [0, 1, 0], 0.36, 0.27, [-1, 0, 0]);
  flatLabel('paperA', [16.9, 0.003, -0.6], [0, 1, 0], 0.22, 0.28, norm([0.4, 0, -1]));
  flatLabel('paperB', [17.3, 0.004, 0.3], [0, 1, 0], 0.22, 0.28, norm([-0.7, 0, -1]));
  flatLabel('paperA', [14.9, 0.005, 2.1], [0, 1, 0], 0.22, 0.28, norm([1, 0, 0.3]));
  flatLabel('paperB', [20.2, 0.003, 2.0], [0, 1, 0], 0.22, 0.28, norm([0.2, 0, 1]));
  // the name plate by the front door (outside, on the shaft wall)
  curvedLabel('ashby', 0.085, 1.55, 0.5, 0.16, R_WALL - 0.02, true, 3);

  // ---------- Stores 87: the little things ----------
  pr.cyl(0, 16.4, 8.45, 8.7, 0.03, 6, C.metalDark);
  pr.cyl(0, 16.4, 8.35, 8.46, 0.25, 14, rgb('#3e4a5a'), { caps: false });
  gl.disc(0, 8.36, 16.4, 0.13, 10, [3, 2.3, 1.4], false);
  pr.cyl(2.9, 18.6, 6, 6.9, 0.32, 14, rgb('#3a5a6a'));
  pr.cyl(-0.2, 14.6, 6, 6.8, 0.3, 14, rgb('#7a3a2a'));
  mt.tube([[-4, 8.4, 19.2], [4, 8.4, 19.2]], 0.08, 8, rgb('#4f5a52'));
  flatLabel('schedule', [1.5, 7.45, 13.305], [0, 0, 1], 0.3, 0.38);
  curvedLabel('stores', Math.PI / 2, 8.35 + 0.15, 1.3, 0.37, R_WALL - 0.02, true, 4);
  curvedLabel('pump', Math.PI + 0.13, 2 * P + 1.6, 1.0, 0.34, R_WALL - 0.02, true, 4);
  // murals across the shaft from Kit's door
  curvedLabel('rule', Math.PI, 3.3, 7.4, 1.73, R_WALL - 0.03, true, 20);
  curvedLabel('works', -Math.PI / 2 + 0.2, 3.0, 6, 0.88, R_WALL - 0.03, true, 16);

  // ---------- the gates across the stair ----------
  for (const g of L.segs) {
    const ang = Math.atan2(g.z1 - g.z0, g.x1 - g.x0);
    const len = Math.hypot(g.x1 - g.x0, g.z1 - g.z0);
    const y = helixY(g.t) - 0.02;
    const at = (u) => [g.x0 + ((g.x1 - g.x0) * u) / len, g.z0 + ((g.z1 - g.z0) * u) / len];
    const yel = rgb('#b8962f');
    for (const u of [0.05, len - 0.05]) {
      const [x, z] = at(u);
      mt.ybox(x, z, y, y + 3.0, ang, 0.06, 0.06, yel, 0);
    }
    for (const yy of [y + 0.08, y + 1.35, y + 2.9]) {
      const [x, z] = at(len / 2);
      mt.ybox(x, z, yy - 0.04, yy + 0.04, ang, len / 2, 0.04, yel, 0);
    }
    for (let u = 0.2; u < len - 0.1; u += 0.16) {
      const [x, z] = at(u);
      mt.ybox(x, z, y, y + 2.9, ang, 0.014, 0.014, C.rail, 0);
    }
    // the sign faces whoever walks up to it
    const up = g.id === 'gateUp';
    const tn = up ? [Math.sin(g.t), 0, -Math.cos(g.t)] : [-Math.sin(g.t), 0, Math.cos(g.t)];
    const [cx, cz] = at(len / 2);
    flatLabel(up ? 'lockdown' : 'closed', [cx + tn[0] * 0.06, y + 1.75, cz + tn[2] * 0.06], tn, 1.25, 0.42);
    pr.ybox(cx, cz, y + 1.5, y + 2.0, ang, 0.66, 0.02, C.metalDark, 0);
    // a big padlock
    const [lx, lz] = at(len * 0.72);
    pr.ybox(lx + tn[0] * 0.07, lz + tn[2] * 0.07, y + 1.1, y + 1.28, ang, 0.08, 0.04, rgb('#9a7a3a'), 0);
    if (up) {
      const [rx, rz] = at(len * 0.5);
      gl.ybox(rx, rz, y + 2.98, y + 3.12, ang, 0.1, 0.1, [3, 0.35, 0.25], 0);
    }
  }

  // ---------- windows, pipes and far-off lamps on the shaft wall ----------
  const doorAngles = (k) => L.bridges.filter((b) => Math.abs(b.k - k) < 1).map((b) => b.a);
  const angDist = (a, b) => {
    let d = (((a - b) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return Math.min(d, Math.PI * 2 - d);
  };
  for (let k = K_LO; k <= K_HI + 5; k++) {
    const y = k * P;
    const doors = doorAngles(k);
    for (let i = 0; i < 11; i++) {
      const a = ((i + 0.2 + rand() * 0.6) / 11) * Math.PI * 2;
      if (doors.some((d) => angDist(a, d) < 0.34)) continue;
      if (k === 0 && (angDist(a, Math.PI) < 0.42 || angDist(a, -Math.PI / 2 + 0.2) < 0.36)) continue;
      if (k === 1 && angDist(a, Math.PI / 2) < 0.4) continue;
      const lit = rand() < 0.55;
      const w = 0.55 + rand() * 0.4;
      const yy = y + 1.25 + rand() * 0.5;
      const col = lit ? [1.3 + rand() * 0.6, 0.7 + rand() * 0.3, 0.25] : [0.04, 0.045, 0.05];
      const hw = w / R_WALL / 2;
      const r = R_WALL - 0.01;
      gl.quad(P3(a - hw, r, yy), P3(a + hw, r, yy), P3(a + hw, r, yy + 0.32), P3(a - hw, r, yy + 0.32), [-Math.cos(a), 0, -Math.sin(a)], col);
      // a frame (sill, top, sides) and bars, so it reads as a window and not a floating card
      const f = R_WALL - 0.04;
      const n = [-Math.cos(a), 0, -Math.sin(a)];
      const fw = 0.05 / R_WALL; // frame width as an angle
      const bar = (a0, a1, y0, y1) => mt.quad(P3(a0, f, y0), P3(a1, f, y0), P3(a1, f, y1), P3(a0, f, y1), n, C.metalDark);
      bar(a - hw - fw, a + hw + fw, yy - 0.07, yy);
      bar(a - hw - fw, a + hw + fw, yy + 0.32, yy + 0.37);
      bar(a - hw - fw, a - hw, yy, yy + 0.32);
      bar(a + hw, a + hw + fw, yy, yy + 0.32);
      const bw = 0.022 / R_WALL;
      for (let j = 1; j < 3; j++) {
        const am = a - hw + (2 * hw * j) / 3;
        bar(am - bw, am + bw, yy, yy + 0.32);
      }
      bar(a - hw, a + hw, yy + 0.15, yy + 0.17);
      // a blind pulled half down in some lit ones
      if (lit && rand() < 0.4) {
        const yb = yy + 0.12 + rand() * 0.12;
        gl.quad(P3(a - hw, r - 0.005, yb), P3(a + hw, r - 0.005, yb), P3(a + hw, r - 0.005, yy + 0.32), P3(a - hw, r - 0.005, yy + 0.32), n, [col[0] * 0.35, col[1] * 0.3, col[2] * 0.3]);
      }
    }
  }
  {
    const pipes = [
      [0.42, 0.22, '#6b4a35'], [0.62, 0.12, '#4f5a52'], [1.25, 0.3, '#3d4046'], [2.2, 0.18, '#6b4a35'],
      [2.55, 0.12, '#4f5a52'], [3.95, 0.26, '#3d4046'], [4.2, 0.14, '#6b4a35'], [5.2, 0.2, '#4f5a52'], [5.75, 0.3, '#6b4a35'],
    ];
    for (const [a, r, col] of pipes) {
      const rr = R_WALL - r - 0.12;
      const p = P3(a, rr, 0);
      mt.cyl(p[0], p[2], FLOOR_Y, TOP_Y, r, 10, rgb(col), { caps: false });
      for (let k = K_LO; k <= K_HI + 5; k++) {
        const q = P3(a, R_WALL - 0.12, 0);
        mt.ybox(q[0], q[2], k * P + 1.0, k * P + 1.12, a, r + 0.12, r + 0.04, C.metalDark, 0);
      }
    }
  }

  // ---------- the machine floor far below ----------
  {
    const y = FLOOR_Y;
    for (const [a, r] of [[0.75, 8.6], [2.35, 8.4], [3.9, 8.8], [5.5, 8.5]]) {
      const p = P3(a, r, 0);
      pr.ybox(p[0], p[2], y, y + 2.8, a + Math.PI / 2, 2.2, 1.3, rgb('#5a4a3a'), 0.1);
      pr.cyl(p[0], p[2], y + 2.8, y + 4.4, 0.7, 14, rgb('#4a4c52'));
      const q = P3(a, r - 1.31, 0);
      gl.ybox(q[0], q[2], y + 0.8, y + 1.6, a + Math.PI / 2, 1.6, 0.02, [3.2, 1.2, 0.25], 0);
    }
  }

  // ---------- turn it all into meshes ----------
  const add = (m, mat, cast) => {
    if (m.empty) return null;
    const mesh = new Mesh(m.geometry(), mat);
    mesh.castShadow = !!cast;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  add(st, mats.stairs, true);
  add(mt, mats.metal, true);
  add(cc, mats.concrete, false);
  add(pr, mats.props, true);
  const glowMesh = add(gl, mats.glow, false);
  if (glowMesh) glowMesh.receiveShadow = false;
  {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(lb.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(lb.nor, 3));
    g.setAttribute('uv', new Float32BufferAttribute(lb.uv, 2));
    const m = new Mesh(g, mats.labels);
    m.receiveShadow = true;
    m.renderOrder = 1;
    group.add(m);
  }

  // ---------- Kit's front door (it swings open) ----------
  const flatDoor = new Object3D();
  {
    const d = L.flatDoor;
    flatDoor.position.set(d.x0 + 0.06, d.y0, d.z0);
    const m = new Mesher(1, 17);
    const w = d.z1 - d.z0;
    m.box(-0.05, 0.05, 0, 2.2, 0, w, C.door, {}, 0.1);
    m.box(-0.065, -0.05, 0.25, 1.0, 0.12, w - 0.12, shade(C.door, 0.85), {}, 0);
    m.box(-0.065, -0.05, 1.15, 1.95, 0.12, w - 0.12, shade(C.door, 0.85), {}, 0);
    m.box(-0.12, -0.05, 1.0, 1.06, w - 0.22, w - 0.1, rgb('#b9a77a'), {}, 0);
    m.box(0.05, 0.12, 1.0, 1.06, w - 0.22, w - 0.1, rgb('#b9a77a'), {}, 0);
    const mesh = new Mesh(m.geometry(), mats.props);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    flatDoor.add(mesh);
    group.add(flatDoor);
  }

  // ---------- lights ----------
  const hemi = new HemisphereLight('#8090b0', '#3a2414', 0.55);
  group.add(hemi);
  const lights = [];
  for (const l of L.lamps) {
    const base = l.glow ? 260 : l.red ? 5 : (l.room === 0 ? 17 : 11) * l.i; // Kit's flat is homier
    const light = new PointLight(l.color, base, l.glow ? 42 : l.r * 1.7, 2);
    light.position.set(l.x, l.y, l.z);
    group.add(light);
    lights.push({ light, lamp: l, base });
  }

  // ---------- the far-off light up top, the glow down below, dust ----------
  {
    const top = new Mesh(new PlaneGeometry(26, 26), new MeshBasicMaterial({
      map: glowDisc('rgba(190,255,200,1)'), transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, opacity: 0.55, side: DoubleSide,
    }));
    top.rotation.x = Math.PI / 2;
    top.position.y = TOP_Y + 30;
    group.add(top);
    const low = new Mesh(new PlaneGeometry(22, 22), new MeshBasicMaterial({
      map: glowDisc('rgba(255,140,60,1)'), transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0.6,
    }));
    low.rotation.x = -Math.PI / 2;
    low.position.y = FLOOR_Y + 0.08;
    group.add(low);
  }
  const dust = makeDust();
  group.add(dust.points);

  return {
    group,
    flatDoor,
    lights,
    hemi,
    dust,
    mats,
    labelsCanvas: labels.canvas,
    // flicker the lamps a little (and an optional "night" dimmer for the intro)
    update(time, night = 0) {
      for (const it of lights) {
        const l = it.lamp;
        let k = 1;
        if (l.red) k = 0.6 + 0.4 * Math.sin(time * 5.5);
        else if (!l.glow) k = 0.96 + 0.04 * Math.sin(time * 13 + l.x * 3) * Math.sin(time * 3.1 + l.z);
        if (night && l.room === 0) k *= 1 - night * 0.93;
        it.light.intensity = it.base * k * (l.off ? 0 : 1);
      }
      hemi.intensity = 0.55 * (1 - night * 0.6);
    },
  };
}

// ---------- floating dust that wraps round the camera ----------
function makeDust() {
  const n = 900;
  const box = 16;
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (Math.random() - 0.5) * box;
    pos[i * 3 + 1] = (Math.random() - 0.5) * box;
    pos[i * 3 + 2] = (Math.random() - 0.5) * box;
    seed[i] = Math.random() * 100;
  }
  const geo = new BufferGeometry();
  const attr = new Float32BufferAttribute(pos, 3);
  geo.setAttribute('position', attr);
  const mat = new PointsMaterial({ color: '#ffd9a8', size: 0.028, transparent: true, opacity: 0.45, blending: AdditiveBlending, depthWrite: false });
  const points = new Points(geo, mat);
  points.frustumCulled = false;
  const base = Float32Array.from(pos);
  return {
    points,
    update(cam, t) {
      const a = attr.array;
      for (let i = 0; i < n; i++) {
        const s = seed[i];
        let x = base[i * 3] + Math.sin(t * 0.13 + s) * 0.6;
        let y = base[i * 3 + 1] + ((t * 0.05 + s) % box);
        let z = base[i * 3 + 2] + Math.cos(t * 0.11 + s * 1.3) * 0.6;
        // wrap into a box round the camera
        x = cam.x + ((((x - cam.x) % box) + box * 1.5) % box) - box / 2;
        y = cam.y + ((((y - cam.y) % box) + box * 1.5) % box) - box / 2;
        z = cam.z + ((((z - cam.z) % box) + box * 1.5) % box) - box / 2;
        a[i * 3] = x;
        a[i * 3 + 1] = y;
        a[i * 3 + 2] = z;
      }
      attr.needsUpdate = true;
    },
  };
}

void mix;
