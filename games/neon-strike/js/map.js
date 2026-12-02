// =============================================================
//  NEON DISTRICT — the map, stored as a 1 m "height grid"
// =============================================================
//  Every 1×1 m cell has a floor height (ramps also have a slope).
//  That makes collisions rock-solid, bullets cheap to trace, and
//  pathfinding easy for the bots. Nothing in here draws anything,
//  so the test bots can run it in Node.
//
//  Coordinates: x = east, z = south, y = up. Cell (i, j) covers
//  x ∈ [i, i+1), z ∈ [j, j+1). The north half is painted by hand
//  and then rotated 180° onto the south half, so both teams get an
//  identical (fair) side.
// =============================================================

export const W = 104;
export const D = 104;
export const STEP = 0.55; // you can walk up anything this tall
export const K = {
  STREET: 0, PLAZA: 1, BASE: 2, ROOF: 3, BUILD: 4, TOWER: 5, CRATE: 6, STALL: 7,
  KIOSK: 8, LOWWALL: 9, PILLAR: 10, RAMP: 11, PLATFORM: 12, WALL: 13, DOCK: 14,
};

const idx = (i, j) => j * W + i;

export function createMap() {
  const h = new Float32Array(W * D); // height at the cell's north-west corner
  const rx = new Float32Array(W * D); // slope dh/dx (ramps)
  const rz = new Float32Array(W * D); // slope dh/dz (ramps)
  const kind = new Uint8Array(W * D);

  // ---------- painters ----------
  function rect(x0, z0, x1, z1, height, k) {
    for (let j = z0; j < z1; j++)
      for (let i = x0; i < x1; i++) {
        const c = idx(i, j);
        h[c] = height;
        rx[c] = rz[c] = 0;
        kind[c] = k;
      }
  }
  // raise an area relative to what's there (e.g. cover on a roof)
  function add(x0, z0, x1, z1, dh, k) {
    for (let j = z0; j < z1; j++)
      for (let i = x0; i < x1; i++) {
        const c = idx(i, j);
        h[c] += dh;
        kind[c] = k;
      }
  }
  // dir = the direction you walk to go UP: 'N' (-z), 'S' (+z), 'E' (+x), 'W' (-x)
  function ramp(x0, z0, x1, z1, dir, h0, h1, k = K.RAMP) {
    const lenX = x1 - x0;
    const lenZ = z1 - z0;
    for (let j = z0; j < z1; j++)
      for (let i = x0; i < x1; i++) {
        const c = idx(i, j);
        kind[c] = k;
        rx[c] = rz[c] = 0;
        if (dir === 'E') {
          rx[c] = (h1 - h0) / lenX;
          h[c] = h0 + rx[c] * (i - x0);
        } else if (dir === 'W') {
          rx[c] = -(h1 - h0) / lenX;
          h[c] = h0 + (h1 - h0) * (x1 - i) / lenX;
        } else if (dir === 'S') {
          rz[c] = (h1 - h0) / lenZ;
          h[c] = h0 + rz[c] * (j - z0);
        } else {
          rz[c] = -(h1 - h0) / lenZ;
          h[c] = h0 + (h1 - h0) * (z1 - j) / lenZ;
        }
      }
  }

  // =============================================================
  //  THE NORTH HALF (z < 52). The south half is a 180° copy.
  // =============================================================
  rect(0, 0, W, 52, 0, K.STREET);
  rect(36, 21, 68, 52, 0, K.PLAZA);

  // ring of skyscrapers (the edge of the map)
  rect(0, 0, W, 4, 40, K.TOWER);
  rect(0, 0, 4, 52, 40, K.TOWER);
  rect(100, 0, W, 52, 40, K.TOWER);

  // ---- team base (north = team A): walled courtyard ----
  rect(36, 4, 68, 20, 0, K.BASE);
  rect(35, 4, 36, 10, 4.5, K.WALL);
  rect(35, 13, 36, 21, 4.5, K.WALL);
  rect(68, 4, 69, 10, 4.5, K.WALL);
  rect(68, 13, 69, 21, 4.5, K.WALL);
  rect(35, 20, 42, 21, 4.5, K.WALL);
  rect(46, 20, 58, 21, 4.5, K.WALL);
  rect(62, 20, 69, 21, 4.5, K.WALL);
  rect(40, 13, 42, 15, 1.1, K.CRATE);
  rect(62, 13, 64, 15, 1.1, K.CRATE);
  rect(50, 4, 54, 6, 2.2, K.KIOSK); // armory kiosk at the back

  // ---- north-west: alley block + rooftop walkway ----
  rect(10, 8, 26, 16, 9, K.BUILD);
  rect(29, 6, 33, 9, 1.2, K.CRATE);
  rect(4, 24, 15, 48, 3.6, K.ROOF); // rooftop walkway (a low building)
  rect(15, 26, 18, 30, 3.6, K.ROOF); // landing at the top of the ramp
  ramp(15, 30, 18, 42, 'N', 0, 3.6); // long ramp up to the roof
  add(7, 31, 9, 33, 1.1, K.LOWWALL); // cover on the roof
  add(9, 40, 12, 41, 1.1, K.LOWWALL);
  add(4, 24, 15, 25, 1.0, K.LOWWALL); // parapet on the north edge
  rect(20, 24, 22, 26, 1.2, K.CRATE);
  rect(24, 30, 27, 32, 2.4, K.KIOSK); // bus shelter
  rect(28, 38, 33, 39, 1.1, K.LOWWALL);
  rect(19, 49, 22, 51, 1.2, K.CRATE);

  // ---- north-east: market street ----
  rect(74, 7, 88, 15, 9, K.BUILD);
  rect(92, 8, 95, 11, 1.3, K.CRATE); // dumpsters
  rect(74, 24, 79, 32, 7, K.BUILD); // market building (with a walk-through gap)
  rect(74, 35, 79, 44, 7, K.BUILD);
  rect(83, 24, 85, 27, 1.4, K.STALL);
  rect(89, 28, 91, 31, 1.4, K.STALL);
  rect(83, 37, 85, 40, 1.4, K.STALL);
  rect(91, 42, 94, 44, 1.4, K.STALL);
  rect(96, 22, 98, 24, 1.2, K.CRATE);
  rect(96, 24, 97, 25, 2.4, K.CRATE); // stacked crate (arena climb)
  rect(86, 47, 88, 49, 1.2, K.CRATE);
  rect(95, 32, 100, 38, 1.2, K.DOCK); // loading dock
  ramp(91, 32, 95, 38, 'E', 0, 1.2, K.RAMP);

  // ---- the plaza (north half) ----
  rect(47, 47, 57, 52, 1.6, K.PLATFORM); // centre platform
  ramp(50, 40, 54, 47, 'S', 0, 1.6); // north ramp
  ramp(41, 49, 47, 52, 'E', 0, 1.6); // west ramp
  rect(40, 38, 42, 40, 5, K.PILLAR);
  rect(62, 38, 64, 40, 5, K.PILLAR);
  rect(37, 44, 40, 46, 2.2, K.KIOSK);
  rect(64, 29, 67, 31, 2.2, K.KIOSK);
  rect(44, 29, 50, 30, 1.1, K.LOWWALL);
  rect(56, 25, 60, 26, 1.1, K.LOWWALL);
  rect(66, 44, 69, 45, 1.1, K.LOWWALL);

  // ---------- rotate the north half onto the south half ----------
  for (let j = 52; j < D; j++)
    for (let i = 0; i < W; i++) {
      const s = idx(W - 1 - i, D - 1 - j);
      const c = idx(i, j);
      h[c] = h[s] + rx[s] + rz[s];
      rx[c] = -rx[s];
      rz[c] = -rz[s];
      kind[c] = kind[s];
    }

  // ---------- things placed on the map (north half; mirrored below) ----------
  const mirrorPt = (p) => ({ ...p, x: W - p.x, z: D - p.z });

  // jump pads: launch you to (tx, tz). Arena mode only.
  const padsN = [
    { x: 52, z: 10.5, tx: 52, tz: 49.5 }, // base → centre platform
    { x: 22.5, z: 44.5, tx: 9, tz: 36 }, // street → rooftop
  ];
  // pickups
  const pickupsN = [
    { type: 'nova', x: 8, z: 28 },
    { type: 'health', x: 30.5, z: 33.5 },
    { type: 'health', x: 85.5, z: 44.5 },
    { type: 'armor', x: 97.5, z: 35 },
    { type: 'ammo', x: 44.5, z: 35.5 },
    { type: 'ammo', x: 86.5, z: 31.5 },
    { type: 'ammo', x: 12.5, z: 19.5 },
  ];
  // team A spawns (north base); team B gets the mirror copies
  const spawnsA = [
    { x: 40.5, z: 7.5 }, { x: 46.5, z: 8.5 }, { x: 57.5, z: 8.5 }, { x: 63.5, z: 7.5 },
    { x: 48.5, z: 15.5 }, { x: 56.5, z: 15.5 },
  ].map((p) => ({ ...p, yaw: Math.PI }));
  // free-for-all spawns all around
  const ffaN = [
    { x: 6.5, z: 6.5, yaw: Math.PI * 0.75 }, { x: 30.5, z: 13.5, yaw: Math.PI },
    { x: 45.5, z: 11.5, yaw: Math.PI }, { x: 91.5, z: 18.5, yaw: Math.PI * 1.25 },
    { x: 9.5, z: 44.5, yaw: Math.PI * 1.5 }, { x: 87.5, z: 34.5, yaw: Math.PI * 0.5 },
    { x: 33.5, z: 46.5, yaw: Math.PI * 1.5 }, { x: 69.5, z: 36.5, yaw: Math.PI * 0.75 },
  ];

  const pads = [...padsN, ...padsN.map((p) => ({ ...mirrorPt(p), tx: W - p.tx, tz: D - p.tz }))];
  const pickups = [
    ...pickupsN,
    ...pickupsN.map(mirrorPt),
    { type: 'rail', x: 52, z: 52 }, // the big prize: centre of the map
  ].map((p, id) => ({ ...p, id }));
  const spawns = {
    A: spawnsA,
    B: spawnsA.map((p) => ({ ...mirrorPt(p), yaw: 0 })),
    ffa: [...ffaN, ...ffaN.map((p) => ({ ...mirrorPt(p), yaw: p.yaw + Math.PI }))],
  };

  // ---------- neon (for looks + baked lighting) ----------
  // strips: glowing lines. 'A'/'B' = team colours (they swap on the mirror side)
  const stripsN = [
    { x0: 35, z0: 20.5, x1: 42, z1: 20.5, y: 4.55, c: 'A' },
    { x0: 46, z0: 20.5, x1: 58, z1: 20.5, y: 4.55, c: 'A' },
    { x0: 62, z0: 20.5, x1: 69, z1: 20.5, y: 4.55, c: 'A' },
    { x0: 15.05, z0: 25, x1: 15.05, z1: 48, y: 3.65, c: 'violet' },
    { x0: 47, z0: 47, x1: 57, z1: 47, y: 1.65, c: 'cyan' },
    { x0: 47, z0: 47, x1: 47, z1: 52, y: 1.65, c: 'pink' },
    { x0: 79.05, z0: 24, x1: 79.05, z1: 32, y: 5.2, c: 'yellow' },
    { x0: 79.05, z0: 35, x1: 79.05, z1: 44, y: 5.2, c: 'pink' },
    { x0: 26.05, z0: 8, x1: 26.05, z1: 16, y: 6.5, c: 'cyan' },
    { x0: 74, z0: 15.05, x1: 88, z1: 15.05, y: 6.5, c: 'orange' },
    { x0: 4, z0: 22, x1: 35, z1: 22, y: 9.5, c: 'violet' }, // high overhead cable lights
    { x0: 69, z0: 21.5, x1: 100, z1: 21.5, y: 9.5, c: 'cyan' },
    { x0: 36, z0: 4.05, x1: 68, z1: 4.05, y: 7, c: 'A' },
    // trims on props (vertical strips use y → y1)
    { x0: 40, z0: 37.97, x1: 40, z1: 37.97, y: 0, y1: 5, c: 'cyan' },
    { x0: 42.03, z0: 40, x1: 42.03, z1: 40, y: 0, y1: 5, c: 'cyan' },
    { x0: 62, z0: 37.97, x1: 62, z1: 37.97, y: 0, y1: 5, c: 'pink' },
    { x0: 64.03, z0: 40, x1: 64.03, z1: 40, y: 0, y1: 5, c: 'pink' },
    { x0: 37, z0: 46.03, x1: 40, z1: 46.03, y: 2.25, c: 'yellow' },
    { x0: 64, z0: 31.03, x1: 67, z1: 31.03, y: 2.25, c: 'cyan' },
    { x0: 44, z0: 30.03, x1: 50, z1: 30.03, y: 1.13, c: 'violet' },
    { x0: 56, z0: 26.03, x1: 60, z1: 26.03, y: 1.13, c: 'cyan' },
    { x0: 83, z0: 27.03, x1: 85, z1: 27.03, y: 1.45, c: 'orange' },
    { x0: 89, z0: 31.03, x1: 91, z1: 31.03, y: 1.45, c: 'pink' },
    { x0: 83, z0: 40.03, x1: 85, z1: 40.03, y: 1.45, c: 'yellow' },
    { x0: 40, z0: 15.03, x1: 42, z1: 15.03, y: 1.13, c: 'A' },
    { x0: 62, z0: 15.03, x1: 64, z1: 15.03, y: 1.13, c: 'A' },
    { x0: 24, z0: 32.03, x1: 27, z1: 32.03, y: 2.45, c: 'cyan' },
    { x0: 94.97, z0: 32, x1: 94.97, z1: 38, y: 1.23, c: 'yellow' },
    { x0: 10, z0: 16.03, x1: 26, z1: 16.03, y: 3, c: 'pink' },
    { x0: 36.3, z0: 21.3, x1: 36.3, z1: 52, y: 0.03, c: 'violet' }, // floor light lines
    { x0: 67.7, z0: 21.3, x1: 67.7, z1: 52, y: 0.03, c: 'violet' },
    { x0: 36.3, z0: 21.3, x1: 67.7, z1: 21.3, y: 0.03, c: 'A' },
  ];
  const mirrorTeam = (c) => (c === 'A' ? 'B' : c === 'B' ? 'A' : c);
  const strips = [
    ...stripsN,
    ...stripsN.map((s) => ({ ...s, x0: W - s.x0, z0: D - s.z0, x1: W - s.x1, z1: D - s.z1, c: mirrorTeam(s.c) })),
  ];
  // glowing signs on walls: { x, y, z, yaw (facing), w, h, text, c }
  const signsN = [
    { x: 81, y: 6, z: 15.06, yaw: Math.PI, w: 8, h: 2, text: 'NEON DISTRICT', c: 'cyan' },
    { x: 79.06, y: 4.2, z: 28, yaw: -Math.PI / 2, w: 5, h: 1.6, text: 'RAMEN 24/7', c: 'yellow' },
    { x: 79.06, y: 4.2, z: 40, yaw: -Math.PI / 2, w: 5, h: 1.6, text: 'ARCADE', c: 'pink' },
    { x: 18, y: 6, z: 16.06, yaw: Math.PI, w: 7, h: 1.8, text: 'VOLT CAFE', c: 'violet' },
    { x: 52, y: 6.2, z: 4.06, yaw: Math.PI, w: 9, h: 2, text: 'TEAM', c: 'A' },
  ];
  const signs = [
    ...signsN,
    ...signsN.map((s) => ({ ...s, x: W - s.x, z: D - s.z, yaw: s.yaw + Math.PI, c: mirrorTeam(s.c) })),
  ];

  // ---------- queries ----------
  const inside = (i, j) => i >= 0 && j >= 0 && i < W && j < D;

  // height of cell (i,j) at point (x,z) — the point is clamped into the cell
  function cellHeight(i, j, x, z) {
    if (!inside(i, j)) return 999;
    const c = idx(i, j);
    let u = x - i;
    let v = z - j;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    return h[c] + rx[c] * u + rz[c] * v;
  }

  // ground height straight below (x, z)
  function heightAt(x, z) {
    return cellHeight(Math.floor(x), Math.floor(z), x, z);
  }

  // Highest floor a character of radius r standing at feet height `feetY`
  // could be standing on (ignores walls taller than a step).
  function groundUnder(x, z, r, feetY) {
    let best = -1;
    const i0 = Math.floor(x - r);
    const i1 = Math.floor(x + r);
    const j0 = Math.floor(z - r);
    const j1 = Math.floor(z + r);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const cx = x < i ? i : x > i + 1 ? i + 1 : x;
        const cz = z < j ? j : z > j + 1 ? j + 1 : z;
        const dx = x - cx;
        const dz = z - cz;
        if (dx * dx + dz * dz > r * r) continue;
        const hs = cellHeight(i, j, cx, cz);
        if (hs <= feetY + STEP && hs > best) best = hs;
      }
    return best;
  }

  // Push a character (circle radius r at feet height feetY) out of any
  // cell that's too tall to step onto. Mutates p {x, z}. Returns true if moved.
  function collide(p, r, feetY) {
    let moved = false;
    for (let iter = 0; iter < 4; iter++) {
      let pushed = false;
      const i0 = Math.floor(p.x - r);
      const i1 = Math.floor(p.x + r);
      const j0 = Math.floor(p.z - r);
      const j1 = Math.floor(p.z + r);
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const cx = p.x < i ? i : p.x > i + 1 ? i + 1 : p.x;
          const cz = p.z < j ? j : p.z > j + 1 ? j + 1 : p.z;
          if (cellHeight(i, j, cx, cz) <= feetY + STEP) continue;
          let dx = p.x - cx;
          let dz = p.z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          if (d2 > 1e-10) {
            const d = Math.sqrt(d2);
            p.x += (dx / d) * (r - d + 1e-4);
            p.z += (dz / d) * (r - d + 1e-4);
          } else {
            // centre is inside the cell: leave through the nearest side
            const l = p.x - i;
            const rr = i + 1 - p.x;
            const t = p.z - j;
            const b = j + 1 - p.z;
            const m = Math.min(l, rr, t, b);
            if (m === l) p.x = i - r - 1e-4;
            else if (m === rr) p.x = i + 1 + r + 1e-4;
            else if (m === t) p.z = j - r - 1e-4;
            else p.z = j + 1 + r + 1e-4;
          }
          pushed = moved = true;
        }
      if (!pushed) break;
    }
    return moved;
  }

  // Is a character of radius r at (x, z, feetY) overlapping something solid?
  function overlaps(x, z, r, feetY) {
    const i0 = Math.floor(x - r);
    const i1 = Math.floor(x + r);
    const j0 = Math.floor(z - r);
    const j1 = Math.floor(z + r);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const cx = x < i ? i : x > i + 1 ? i + 1 : x;
        const cz = z < j ? j : z > j + 1 ? j + 1 : z;
        const dx = x - cx;
        const dz = z - cz;
        if (dx * dx + dz * dz >= r * r - 1e-6) continue;
        if (cellHeight(i, j, cx, cz) > feetY + STEP) return true;
      }
    return false;
  }

  // Shoot a ray through the grid. dir must be normalised.
  // Fills `out` {t, x, y, z, nx, ny, nz} and returns true on a hit.
  function raycast(ox, oy, oz, dx, dy, dz, maxT, out) {
    let i = Math.floor(ox);
    let j = Math.floor(oz);
    const stepI = dx > 0 ? 1 : -1;
    const stepJ = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tdz = dz !== 0 ? Math.abs(1 / dz) : Infinity;
    let tmx = dx > 0 ? (i + 1 - ox) / dx : dx < 0 ? (i - ox) / dx : Infinity;
    let tmz = dz > 0 ? (j + 1 - oz) / dz : dz < 0 ? (j - oz) / dz : Infinity;
    let t = 0;
    let side = -1;
    for (let guard = 0; guard < 600; guard++) {
      const t1 = Math.min(tmx, tmz, maxT);
      if (!inside(i, j)) return fill(out, t, side, stepI, stepJ, ox, oy, oz, dx, dy, dz, 0, 0);
      // where the ray enters and leaves this cell
      const y0 = oy + dy * t;
      const s0 = cellHeight(i, j, ox + dx * t, oz + dz * t);
      if (y0 <= s0) {
        if (side === -1) return fill(out, t, -2, 0, 0, ox, oy, oz, dx, dy, dz, i, j); // started inside
        return fill(out, t, side, stepI, stepJ, ox, oy, oz, dx, dy, dz, 0, 0);
      }
      const y1 = oy + dy * t1;
      const s1 = cellHeight(i, j, ox + dx * t1, oz + dz * t1);
      const g0 = y0 - s0;
      const g1 = y1 - s1;
      if (g1 <= 0) {
        const th = t + ((t1 - t) * g0) / (g0 - g1);
        return fill(out, th, -2, 0, 0, ox, oy, oz, dx, dy, dz, i, j);
      }
      if (t1 >= maxT) return false;
      if (tmx < tmz) {
        t = tmx;
        tmx += tdx;
        i += stepI;
        side = 0;
      } else {
        t = tmz;
        tmz += tdz;
        j += stepJ;
        side = 1;
      }
    }
    return false;
  }

  function fill(out, t, side, stepI, stepJ, ox, oy, oz, dx, dy, dz, i, j) {
    out.t = t;
    out.x = ox + dx * t;
    out.y = oy + dy * t;
    out.z = oz + dz * t;
    if (side === 0) {
      out.nx = -stepI;
      out.ny = 0;
      out.nz = 0;
    } else if (side === 1) {
      out.nx = 0;
      out.ny = 0;
      out.nz = -stepJ;
    } else {
      // top surface (a ramp tilts it)
      const c = inside(i, j) ? idx(i, j) : 0;
      const a = -rx[c];
      const b = -rz[c];
      const inv = 1 / Math.sqrt(a * a + 1 + b * b);
      out.nx = a * inv;
      out.ny = inv;
      out.nz = b * inv;
    }
    return true;
  }

  // Clear line of sight between two points?
  const losHit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
  function los(ax, ay, az, bx, by, bz) {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-4) return true;
    return !raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.05, losHit);
  }

  return {
    W, D, h, rx, rz, kind, K, STEP,
    pads, pickups, spawns, strips, signs,
    cellHeight, heightAt, groundUnder, collide, overlaps, raycast, los,
    idx, inside,
  };
}
