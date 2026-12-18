// =============================================================
//  NEON BAY — the map, as plain data (no DOM)
// =============================================================
//  An original flat night city, about 2.9 × 2.9 km.
//   • a street grid: 25 north–south + 25 east–west streets with
//     varied block sizes; every 4th one is a wide AVENUE, the
//     outermost ones are the RING ROAD
//   • districts: Harbour (north, by the sea), Downtown (glass towers
//     round Prism Plaza), the Neon Market (west, dense + bright),
//     Midtown (apartments), Lantern Park (south-west) and the Works
//     (south-east: warehouses, the Drift Lot + the Tower Loop)
//   • the Quay: a wavy sea wall along the whole north edge
//
//  Solid shapes (collisions):
//   box    { type:'box', x, z, hx, hz, rot, kind, … }   (rot = turn around y, radians)
//   circle { type:'circle', x, z, r, kind }
//  Buildings are boxes with kind 'bldg' + h (height), style, seed,
//  district (the renderer reads these).
//  Blocks (the raised sidewalk squares between streets) are listed in
//  track.blocks; you can drive on sidewalks (the car view rides up).
//  Props (lamps, bins, cones…) can be knocked flying: track.props.
// =============================================================

export const CELL = 20; // broadphase grid cell size
export const HALF = 1440; // centre lines of the ring road (±)
export const WALL = 1468; // inner face of the east / west / south boundary walls
export const SIDEWALK = 5; // m from the curb to the buildings

// the sea wall along the north: z of its inner face at x
export function quayZ(x) {
  return -1484 + 12 * Math.sin(x / 95 + 0.5) + 5 * Math.sin(x / 41 + 1.3);
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// ---------- street names (original) ----------
const NS_NAMES = ['Kestrel', 'Lumen', 'Harbor', 'Juniper', 'Cobalt', 'Marlow', 'Saffron', 'Orchid', 'Vesper', 'Tidewater', 'Quill', 'Ember', 'Central', 'Nimbus', 'Larkspur', 'Indigo', 'Cypress', 'Halcyon', 'Rook', 'Willow', 'Sable', 'Aster', 'Fennel', 'Granite', 'Beacon'];
const EW_NAMES = ['Harbour', 'Anchor', 'Pier', 'Lantern', 'Copper', 'Silk', 'Neon', 'Comet', 'Velvet', 'Prism', 'Glass', 'Signal', 'Arcade', 'Moon', 'Static', 'Ivy', 'Thunder', 'Coral', 'Falcon', 'Mercury', 'Echo', 'Drift', 'Foundry', 'Rivet', 'Ring'];

export const DISTRICTS = {
  harbour: { name: 'Harbour', color: '#22e5ff' },
  downtown: { name: 'Downtown', color: '#a35bff' },
  market: { name: 'Neon Market', color: '#ff3d9a' },
  midtown: { name: 'Midtown', color: '#ffd23f' },
  park: { name: 'Lantern Park', color: '#3dff9a' },
  works: { name: 'The Works', color: '#ff8a2b' },
};

// prop kinds: radius (m), mass (kg), drag (1/s)
export const PROPS = {
  cone: { r: 0.28, m: 6, drag: 2.2 },
  bin: { r: 0.34, m: 22, drag: 3 },
  bench: { r: 0.55, m: 45, drag: 4 },
  hydrant: { r: 0.2, m: 45, drag: 5 },
  lamp: { r: 0.18, m: 110, drag: 6 },
  signal: { r: 0.2, m: 140, drag: 6 },
  sign: { r: 0.14, m: 25, drag: 4 },
  vend: { r: 0.6, m: 180, drag: 6 },
  barrel: { r: 0.32, m: 30, drag: 3 },
};

// ---------- the street grid ----------
function makeLines(seed, names, kind) {
  const r = rng(seed);
  const n = 24;
  const gaps = [];
  for (let i = 0; i < n; i++) gaps.push(100 + Math.floor(r() * 5) * 9);
  const sum = gaps.reduce((a, b) => a + b, 0);
  const lines = [];
  let p = -HALF;
  for (let i = 0; i <= n; i++) {
    const avenue = i === 0 || i === n || i % 4 === 0;
    const ring = i === 0 || i === n;
    lines.push({
      at: Math.round(p * 10) / 10,
      w: ring ? 34 : avenue ? 30 : 20,
      avenue,
      ring,
      name: ring ? (kind === 'ns' ? (i === 0 ? 'West Ring Road' : 'East Ring Road') : i === 0 ? 'Harbour Drive' : 'South Ring Road') : names[i] + (avenue ? (kind === 'ns' ? ' Avenue' : ' Boulevard') : kind === 'ns' ? ' Street' : ' Road'),
    });
    if (i < n) p += (gaps[i] / sum) * HALF * 2;
  }
  return lines;
}

function buildTrack() {
  const X = makeLines(11, NS_NAMES, 'ns'); // north–south streets (x = const)
  const Z = makeLines(29, EW_NAMES, 'ew'); // east–west streets (z = const)
  const nx = X.length - 1;
  const nz = Z.length - 1;
  const shapes = [];
  const props = [];
  const blocks = [];
  const R = rng(2024);
  const box = (x, z, hx, hz, kind, rot = 0, extra) => {
    const s = { type: 'box', x, z, hx, hz, rot, kind, ...extra };
    shapes.push(s);
    return s;
  };
  const circle = (x, z, r, kind, extra) => shapes.push({ type: 'circle', x, z, r, kind, ...extra });
  const prop = (kind, x, z, rot = 0, extra) => props.push({ kind, x, z, rot, ...extra });

  // ---- special places (cell indices) ----
  const nearest = (L, v) => L.reduce((b, l, i) => (Math.abs(l.at - v) < Math.abs(L[b].at - v) ? i : b), 0);
  const pk = nearest(X, 0);
  const pj = nearest(Z, -120);
  const plaza = { x: X[pk].at, z: Z[pj].at, r: 24 };
  const isPlaza = (i, j) => (i === pk - 1 || i === pk) && (j === pj - 1 || j === pj);
  const lot = { i0: nx - 4, j0: nz - 4 }; // Drift Lot = 2 × 2 cells
  const isLot = (i, j) => i >= lot.i0 && i <= lot.i0 + 1 && j >= lot.j0 && j <= lot.j0 + 1;
  const tower = { i: nx - 7, j: nz - 6 };
  const districtOf = (i, j) => {
    if (j <= 2) return 'harbour';
    if (i <= 6 && j >= nz - 6) return 'park';
    if (i >= nx - 8 && j >= nz - 9) return 'works';
    if (i >= 3 && i <= 8 && j >= 3 && j <= 14) return 'market';
    if (i >= 9 && i <= 15 && j >= 4 && j <= 14) return 'downtown';
    return 'midtown';
  };

  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const x0 = X[i].at + X[i].w / 2;
      const x1 = X[i + 1].at - X[i + 1].w / 2;
      const z0 = Z[j].at + Z[j].w / 2;
      const z1 = Z[j + 1].at - Z[j + 1].w / 2;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const hx = (x1 - x0) / 2;
      const hz = (z1 - z0) / 2;
      const district = districtOf(i, j);
      let type = 'city';
      if (isPlaza(i, j)) type = 'plaza';
      else if (isLot(i, j)) type = 'lot';
      else if (i === tower.i && j === tower.j) type = 'tower';
      else if (district === 'park') type = 'park';
      else if (district === 'harbour') type = j === 0 ? 'quay' : (i + j) % 3 === 0 ? 'warehouse' : (i * 7 + j) % 5 === 0 ? 'parking' : 'yard';
      else if (district === 'midtown' && R() < 0.06) type = 'parking';
      else if (district === 'works' && R() < 0.35) type = 'yard';
      const b = { i, j, x0, x1, z0, z1, cx, cz, hx, hz, type, district, seed: Math.floor(R() * 1e6) };
      blocks.push(b);
      fillBlock(b);
    }
  }

  // ---------- what's in a block ----------
  function fillBlock(b) {
    const r = rng(b.seed);
    const { cx, cz, hx, hz, x0, x1, z0, z1, district, type } = b;
    const ix = hx - SIDEWALK; // building area half sizes
    const iz = hz - SIDEWALK;
    if (type === 'city' || type === 'warehouse') {
      // alleys: split the block in two (shortcuts!)
      const alley = type === 'city' && r() < (district === 'market' ? 0.45 : 0.2) ? 9 : 0;
      const along = hx > hz ? 'x' : 'z';
      const parts = [];
      if (alley) {
        const k = 0.35 + r() * 0.3;
        if (along === 'x') {
          const a = (ix * 2 - alley) * k;
          const bw = ix * 2 - alley - a;
          parts.push([cx - ix + a / 2, cz, a / 2, iz], [cx + ix - bw / 2, cz, bw / 2, iz]);
          b.alley = { x: cx - ix + a + alley / 2, z: cz, hx: alley / 2, hz: hz, dir: 'z' };
        } else {
          const a = (iz * 2 - alley) * k;
          const bw = iz * 2 - alley - a;
          parts.push([cx, cz - iz + a / 2, ix, a / 2], [cx, cz + iz - bw / 2, ix, bw / 2]);
          b.alley = { x: cx, z: cz - iz + a + alley / 2, hx: hx, hz: alley / 2, dir: 'x' };
        }
      } else parts.push([cx, cz, ix, iz]);
      // each part → a row of 1–4 touching buildings (different heights / looks)
      for (const [px, pz, phx, phz] of parts) {
        const long = phx > phz ? 'x' : 'z';
        const len = (long === 'x' ? phx : phz) * 2;
        const n = type === 'warehouse' ? 1 : Math.max(1, Math.min(4, Math.round(len / (district === 'downtown' ? 55 : 34) + (r() - 0.5))));
        const cuts = [0];
        for (let k = 1; k < n; k++) cuts.push(k / n + (r() - 0.5) * (0.5 / n));
        cuts.push(1);
        for (let k = 0; k < n; k++) {
          const a = cuts[k];
          const c = cuts[k + 1];
          let bx, bz, bhx, bhz;
          if (long === 'x') {
            bx = px - phx + (a + c) * phx;
            bz = pz;
            bhx = (c - a) * phx;
            bhz = phz;
          } else {
            bx = px;
            bz = pz - phz + (a + c) * phz;
            bhx = phx;
            bhz = (c - a) * phz;
          }
          box(bx, bz, bhx, bhz, 'bldg', 0, building(district, type, r, bhx, bhz));
        }
      }
    } else if (type === 'plaza') {
      // open square (no buildings): the island sits on the crossing between the 4 cells
    } else if (type === 'park') {
      // trees (solid) + a pond + paths; drivable grass
      b.pond = r() < 0.4 ? { x: cx + (r() - 0.5) * hx, z: cz + (r() - 0.5) * hz, r: 9 + r() * 7 } : null;
      if (b.pond) circle(b.pond.x, b.pond.z, b.pond.r, 'pond');
      const n = Math.floor((hx * hz) / 260);
      const placed = [];
      for (let k = 0; k < n; k++) {
        const tx = cx + (r() * 2 - 1) * (hx - 8);
        const tz = cz + (r() * 2 - 1) * (hz - 8);
        if (b.pond && Math.hypot(tx - b.pond.x, tz - b.pond.z) < b.pond.r + 4) continue;
        if (Math.abs(tx - cx) < 4 || Math.abs(tz - cz) < 4) continue; // keep the cross paths clear
        if (placed.some(([px, pz]) => Math.hypot(px - tx, pz - tz) < 7)) continue;
        placed.push([tx, tz]);
        circle(tx, tz, 0.45, 'tree', { variant: r() < 0.55 ? 1 : 0, s: 0.85 + r() * 0.5 });
      }
      // lanterns along the paths
      for (let t = -hx + 10; t < hx - 6; t += 22) prop('lamp', cx + t, cz + 2.2, Math.PI / 2, { style: 'lantern' });
      for (let t = -hz + 10; t < hz - 6; t += 22) prop('lamp', cx + 2.2, cz + t, 0, { style: 'lantern' });
    } else if (type === 'lot') {
      // the Drift Lot: everything happens across the 2 × 2 cells (added once below)
    } else if (type === 'tower') {
      circle(cx, cz, Math.min(hx, hz) - 14, 'tower');
      b.tower = Math.min(hx, hz) - 14;
    } else if (type === 'yard' || type === 'quay') {
      // container stacks in rows, with lanes between (great for sliding)
      const cl = 6.1; // half length of a 40 ft box
      const cw = 1.22;
      const lane = 13;
      if (type === 'quay') {
        // cranes on the quay: 4 legs each
        for (let x = cx - hx + 20; x < cx + hx - 20; x += 46) {
          for (const dx of [-6, 6]) for (const dz of [-8, 8]) circle(x + dx, cz + dz, 0.9, 'crane', { cx: x, cz });
        }
      } else {
        const rows = [];
        for (let z = z0 + SIDEWALK + 8; z < z1 - SIDEWALK - 6; z += cw * 2 * 2 + lane) rows.push(z);
        for (const z of rows) {
          for (let x = x0 + SIDEWALK + 10; x < x1 - SIDEWALK - 10; x += cl * 2 + 2.4 + (r() < 0.2 ? 16 : 0)) {
            if (r() < 0.15) continue;
            const stack = 1 + Math.floor(r() * 3);
            const s = box(x + cl, z + cw * 2, cl, cw * 2, 'container', 0, { stack, seed: Math.floor(r() * 1e6), h: stack * 2.6 });
            void s;
          }
        }
      }
    } else if (type === 'parking') {
      // rows of parked cars (solid)
      for (let z = z0 + SIDEWALK + 6; z < z1 - SIDEWALK - 4; z += 16) {
        for (let x = x0 + SIDEWALK + 3; x < x1 - SIDEWALK - 3; x += 2.9) {
          if (r() < 0.35) continue;
          box(x, z, 1.0, 2.25, 'parked', 0, { seed: Math.floor(r() * 1e6), flip: r() < 0.5 });
        }
      }
    }
    if (type !== 'lot' && type !== 'plaza') sidewalkProps(b, r);
  }

  // building looks by district
  function building(district, type, r, bhx, bhz) {
    const big = Math.min(bhx, bhz);
    let h;
    let style;
    if (type === 'warehouse' || district === 'works') {
      h = 9 + r() * 12;
      style = 5;
    } else if (district === 'downtown') {
      h = 50 + Math.pow(r(), 1.3) * 190;
      style = r() < 0.7 ? 1 : 3;
    } else if (district === 'market') {
      h = 12 + Math.pow(r(), 1.5) * 38;
      style = r() < 0.75 ? 2 : 3;
    } else if (district === 'harbour') {
      h = 10 + r() * 14;
      style = 5;
    } else {
      h = 18 + Math.pow(r(), 1.4) * 62;
      style = r() < 0.6 ? 2 : r() < 0.5 ? 3 : 1;
    }
    h = Math.round(h);
    const shops = style !== 5; // ground-floor shop fronts
    // tall towers sit on a wider podium
    const podium = style === 1 && h > 90 && big > 14 ? { h: 14 + Math.floor(r() * 3) * 4, inset: 3 + r() * Math.min(8, big * 0.25) } : null;
    return { h, style, shops, podium, district, seed: Math.floor(r() * 1e6), hue: Math.floor(r() * 6) };
  }

  // lamps, trees, bins, benches… along a block's 4 edges
  function sidewalkProps(b, r) {
    const { x0, x1, z0, z1, district, type } = b;
    const trees = district === 'market' ? 0.8 : district === 'midtown' || district === 'park' ? 0.9 : district === 'downtown' ? 0.5 : 0.1;
    // edges as (start, direction, length, outward normal)
    const edges = [
      [x0, z0, 1, 0, x1 - x0, 0, -1], // north edge, street to the north
      [x1, z0, 0, 1, z1 - z0, 1, 0], // east
      [x1, z1, -1, 0, x1 - x0, 0, 1], // south
      [x0, z1, 0, -1, z1 - z0, -1, 0], // west
    ];
    edges.forEach(([sx, sz, dx, dz, len, ox, oz], e) => {
      const inX = -ox; // inward
      const inZ = -oz;
      const at = (t, d) => [sx + dx * t + inX * d, sz + dz * t + inZ * d];
      const face = Math.atan2(ox, oz); // prop "front" faces the street
      if (b.alley && ((b.alley.dir === 'z' && dz === 0) || (b.alley.dir === 'x' && dx === 0))) {
        // (the alley mouth: leave a gap) — handled by skipping near it below
      }
      const skip = (px, pz) => b.alley && Math.abs(px - b.alley.x) < b.alley.hx + 1.5 && Math.abs(pz - b.alley.z) < b.alley.hz + 1.5;
      const off = (e % 2) * 18;
      for (let t = 9 + off; t < len - 8; t += 36) {
        const [px, pz] = at(t, 1.0);
        if (!skip(px, pz)) prop('lamp', px, pz, face, { style: district === 'park' ? 'lantern' : 'street' });
        if (trees && r() < trees) {
          const [tx, tz] = at(t + 18, 1.3);
          if (t + 18 < len - 8 && !skip(tx, tz)) circle(tx, tz, 0.4, 'tree', { variant: district === 'market' || (district === 'park' && r() < 0.5) ? 1 : r() < 0.2 ? 1 : 0, s: 0.8 + r() * 0.35, street: true });
        }
      }
      if (type === 'city' || type === 'park') {
        if (r() < 0.6) {
          const [px, pz] = at(len * (0.3 + r() * 0.4), 0.9);
          if (!skip(px, pz)) prop('bin', px, pz, face);
        }
        if (r() < 0.35) {
          const [px, pz] = at(len * (0.2 + r() * 0.6), 2.4);
          if (!skip(px, pz)) prop('bench', px, pz, face);
        }
        if ((district === 'market' || district === 'downtown') && r() < 0.5) {
          const [px, pz] = at(len * (0.15 + r() * 0.7), SIDEWALK - 0.75);
          if (!skip(px, pz)) prop('vend', px, pz, face, { hue: Math.floor(r() * 6) });
        }
      }
      if (e === Math.floor(b.seed % 4) && r() < 0.7) {
        const [px, pz] = at(len * (0.2 + r() * 0.6), 0.7);
        if (!skip(px, pz)) prop('hydrant', px, pz, face);
      }
    });
    // corners: signals at avenue crossings, a street-name sign otherwise
    const corners = [
      [x0, z0, 1, 1, b.i, b.j],
      [x1, z0, -1, 1, b.i + 1, b.j],
      [x1, z1, -1, -1, b.i + 1, b.j + 1],
      [x0, z1, 1, -1, b.i, b.j + 1],
    ];
    for (const [cx, cz, sx, sz, li, lj] of corners) {
      const av = X[li].avenue || Z[lj].avenue;
      if (av) prop('signal', cx + sx * 1.1, cz + sz * 1.1, Math.atan2(-sx, -sz));
      else if (r() < 0.5) prop('sign', cx + sx * 1.0, cz + sz * 1.0, Math.atan2(-sx, -sz), { ns: X[li].name, ew: Z[lj].name });
    }
  }

  // ---- Prism Plaza: island + fountain + planters ----
  circle(plaza.x, plaza.z, plaza.r, 'island');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) circle(plaza.x + sx * 58, plaza.z + sz * 50, 4.5, 'planter');

  // ---- the Drift Lot ----
  const L0 = blocks.find((b) => b.i === lot.i0 && b.j === lot.j0);
  const L1 = blocks.find((b) => b.i === lot.i0 + 1 && b.j === lot.j0 + 1);
  const lotC = { x: (L0.x0 + L1.x1) / 2, z: (L0.z0 + L1.z1) / 2, hx: (L1.x1 - L0.x0) / 2, hz: (L1.z1 - L0.z0) / 2 };
  box(lotC.x - lotC.hx * 0.45, lotC.z + lotC.hz * 0.4, 14, 2.5, 'barrier', Math.PI / 4);
  box(lotC.x + lotC.hx * 0.45, lotC.z - lotC.hz * 0.4, 14, 2.5, 'barrier', -Math.PI / 4);
  for (let x = lotC.x - lotC.hx * 0.7; x <= lotC.x + lotC.hx * 0.7; x += 16) prop('cone', x, lotC.z);
  for (const [cx, cz, rr, n] of [[lotC.x - lotC.hx * 0.45, lotC.z - lotC.hz * 0.45, 12, 14], [lotC.x + lotC.hx * 0.45, lotC.z + lotC.hz * 0.45, 12, 14], [lotC.x, lotC.z, 5, 8]]) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      prop('cone', cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
    }
  }
  // light towers round the lot
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]]) prop('lamp', lotC.x + sx * (lotC.hx - 3), lotC.z + sz * (lotC.hz - 3), Math.atan2(-sx, -sz), { style: 'flood' });

  // ---- the Chicane: barriers zig-zag across a Midtown street ----
  const cz = Z[18].at;
  const chicane = { z: cz, x0: X[2].at + 30, x1: X[3].at - 30 };
  for (let x = chicane.x0, k = 0; x < chicane.x1; x += 14, k++) box(x, cz + (k % 2 ? 1 : -1) * (Z[18].w / 2 - 4.5), 0.5, 4.5, 'barrier');

  // ---- road works: cones + a barrier on a few streets ----
  const works = rng(77);
  for (let k = 0; k < 10; k++) {
    const ns = works() < 0.5;
    const L = ns ? X : Z;
    const li = 2 + Math.floor(works() * (L.length - 4));
    if (L[li].avenue) continue;
    const other = ns ? Z : X;
    const oi = 1 + Math.floor(works() * (other.length - 3));
    const t0 = other[oi].at + other[oi].w / 2 + 20;
    const side = works() < 0.5 ? -1 : 1;
    const lane = L[li].at + side * (L[li].w / 4);
    for (let t = 0; t < 40; t += 5) {
      const [px, pz] = ns ? [lane - side * 2.5, t0 + t] : [t0 + t, lane - side * 2.5];
      prop('cone', px, pz);
    }
    const [bx, bz] = ns ? [lane, t0 + 20] : [t0 + 20, lane];
    box(bx, bz, ns ? 1.6 : 14, ns ? 14 : 1.6, 'barrier', 0, { works: true });
  }

  // ---- boundary: east / west / south walls ----
  const W = 3;
  const span = WALL + 2 * W;
  box(WALL + W, 0, W, span, 'wall'); // east
  box(-WALL - W, 0, W, span, 'wall'); // west
  box(0, WALL + W, span, W, 'wall'); // south
  // north: the sea wall, a chain of short segments following quayZ
  const seg = 16;
  for (let x0 = -WALL - 8; x0 < WALL + 8; x0 += seg) {
    const x1 = x0 + seg;
    const z0 = quayZ(x0);
    const z1 = quayZ(x1);
    const len = Math.hypot(x1 - x0, z1 - z0);
    const rot = -Math.atan2(z1 - z0, x1 - x0);
    const nx = (z1 - z0) / len;
    const nz = -(x1 - x0) / len;
    box((x0 + x1) / 2 + nx * W, (z0 + z1) / 2 + nz * W, len / 2 + 0.6, W, 'sea', rot);
  }
  // bollards + lamps along the quay promenade
  for (let x = -WALL + 20; x < WALL - 20; x += 40) prop('lamp', x, quayZ(x) + 1.5, 0, { style: 'street' }); // arm reaches over the road (+z)

  // keep props off solid shapes (trees, containers…) — drop any that overlap
  const T = makeTrack(shapes, [], {});
  const clear = props.filter((p) => !blocked(T, p.x, p.z, PROPS[p.kind].r + 0.05));

  const spawn = { x: X[pk].at, z: Z[pj + 2].at, h: Math.PI };
  return makeTrack(shapes, clear, {
    spawn,
    name: 'Neon Bay',
    X,
    Z,
    blocks,
    plaza,
    lotC,
    chicane,
    tower,
  });
}

// broadphase: a grid of CELL-sized squares → which shapes touch each
export function makeTrack(shapes, props = [], info = {}) {
  const grid = new Map();
  const key = (i, j) => i * 100003 + j;
  shapes.forEach((s, idx) => {
    if (s.type === 'box' && !s.corners) {
      s.ux = Math.cos(s.rot || 0);
      s.uz = -Math.sin(s.rot || 0);
      s.vx = Math.sin(s.rot || 0);
      s.vz = Math.cos(s.rot || 0);
      s.corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([a, b]) => [s.x + s.ux * s.hx * a + s.vx * s.hz * b, s.z + s.uz * s.hx * a + s.vz * s.hz * b]);
      s.br = Math.hypot(s.hx, s.hz);
    }
    if (s.type === 'circle') s.br = s.r;
    let x0, x1, z0, z1;
    if (s.type === 'box') {
      const ex = Math.abs(s.ux) * s.hx + Math.abs(s.vx) * s.hz;
      const ez = Math.abs(s.uz) * s.hx + Math.abs(s.vz) * s.hz;
      x0 = s.x - ex;
      x1 = s.x + ex;
      z0 = s.z - ez;
      z1 = s.z + ez;
    } else {
      x0 = s.x - s.r;
      x1 = s.x + s.r;
      z0 = s.z - s.r;
      z1 = s.z + s.r;
    }
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = key(i, j);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(idx);
      }
  });
  const seen = new Uint32Array(shapes.length);
  let stamp = 0;
  const out = [];
  // every shape whose cell overlaps the square (x ± r, z ± r)
  function near(x, z, r) {
    stamp++;
    out.length = 0;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        const list = grid.get(key(i, j));
        if (!list) continue;
        for (const idx of list) {
          if (seen[idx] === stamp) continue;
          seen[idx] = stamp;
          out.push(shapes[idx]);
        }
      }
    return out;
  }
  return { shapes, props, cones: props, near, ...info };
}

// is the point (x, z) inside any solid shape (grown by `pad` m)?
export function blocked(track, x, z, pad = 0) {
  for (const s of track.near(x, z, pad + 1)) {
    if (s.type === 'circle') {
      if (Math.hypot(x - s.x, z - s.z) < s.r + pad) return true;
    } else {
      const dx = x - s.x;
      const dz = z - s.z;
      if (Math.abs(dx * s.ux + dz * s.uz) < s.hx + pad && Math.abs(dx * s.vx + dz * s.vz) < s.hz + pad) return true;
    }
  }
  return false;
}

// inside the drivable world (between the walls and the quay)?
export function inBounds(x, z, pad = 0) {
  return Math.abs(x) < WALL - pad && z < WALL - pad && z > quayZ(x) + pad;
}

// which line (index) of L is the street at v on, if any
function lineAt(L, v, pad = 0) {
  let lo = 0;
  let hi = L.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (L[m].at <= v) lo = m;
    else hi = m;
  }
  for (const i of [lo, hi]) if (Math.abs(v - L[i].at) <= L[i].w / 2 + pad) return i;
  return -1;
}
// the block (cell) a point is in, or null when on a street
export function blockAt(track, x, z) {
  const { X, Z } = track;
  if (!X) return null;
  let i = -1;
  for (let k = 0; k < X.length - 1; k++) if (x >= X[k].at && x < X[k + 1].at) i = k;
  let j = -1;
  for (let k = 0; k < Z.length - 1; k++) if (z >= Z[k].at && z < Z[k + 1].at) j = k;
  if (i < 0 || j < 0) return null;
  const b = track.blocks[i * (Z.length - 1) + j];
  if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) return null;
  return b;
}
// ground height under (x, z) for the car view (sidewalks are raised a little)
export const KERB = 0.14;
export function heightAt(track, x, z) {
  const b = blockAt(track, x, z);
  if (!b) return 0;
  if (b.type === 'lot' || b.type === 'yard' || b.type === 'quay' || b.type === 'parking' || b.type === 'tower') {
    // only the sidewalk ring is raised
    const d = Math.min(x - b.x0, b.x1 - x, z - b.z0, b.z1 - z);
    return d < SIDEWALK && b.type !== 'lot' ? KERB : 0;
  }
  return b.type === 'plaza' ? 0.06 : KERB;
}

// where am I? → { district, street } for the HUD
export function whereIs(track, x, z) {
  const { X, Z } = track;
  const i = lineAt(X, x, 2);
  const j = lineAt(Z, z, 2);
  let street = '';
  if (i >= 0 && j >= 0) street = `${X[i].name} & ${Z[j].name}`;
  else if (i >= 0) street = X[i].name;
  else if (j >= 0) street = Z[j].name;
  // district of the nearest block
  let bi = 0;
  for (let k = 0; k < X.length - 1; k++) if (x >= X[k].at) bi = k;
  let bj = 0;
  for (let k = 0; k < Z.length - 1; k++) if (z >= Z[k].at) bj = k;
  const b = track.blocks[bi * (Z.length - 1) + bj];
  let district = b ? b.district : 'midtown';
  if (z < Z[0].at + Z[0].w) district = 'harbour';
  if (!street && b) street = { plaza: 'Prism Plaza', lot: 'The Drift Lot', park: 'Lantern Park', tower: 'Tower Loop', yard: 'Container Yard', quay: 'The Quay', parking: 'Car Park', warehouse: '' }[b.type] || '';
  if (!street && z < Z[0].at) street = 'The Quay';
  return { district, street };
}

// a safe place on a street near (x, z), facing along the street (for "R = reset")
export function safeSpot(track, x, z, h = 0) {
  const { X, Z } = track;
  if (!X) return { ...track.spawn };
  const tries = [];
  const clampT = (v) => Math.max(-HALF, Math.min(HALF, v));
  for (const L of X) tries.push({ x: L.at, z: clampT(z), ns: true });
  for (const L of Z) tries.push({ x: clampT(x), z: L.at, ns: false });
  tries.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  for (const t of tries.slice(0, 8)) {
    for (let k = 0; k < 40; k++) {
      const off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 6;
      const px = t.ns ? t.x : clampT(t.x + off);
      const pz = t.ns ? clampT(t.z + off) : t.z;
      if (!inBounds(px, pz, 4)) continue;
      if (!blocked(track, px, pz, 3.5)) {
        const opts = t.ns ? [0, Math.PI] : [Math.PI / 2, -Math.PI / 2];
        const d = (a) => Math.abs(Math.atan2(Math.sin(a - h), Math.cos(a - h)));
        return { x: px, z: pz, h: d(opts[0]) < d(opts[1]) ? opts[0] : opts[1] };
      }
    }
  }
  return { ...track.spawn };
}

export const TRACK = buildTrack();
