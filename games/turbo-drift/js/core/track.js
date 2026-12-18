// =============================================================
//  NEON DOCKS DISTRICT — the map, as plain data (no DOM)
// =============================================================
//  An original flat night city, about 700 × 700 m:
//   • a grid of streets (24 m wide) every 110 m, city blocks between them
//   • the Plaza in the middle: one big open square round a fountain island
//   • the Drift Lot in the south-east corner: open tarmac, cones, two islands
//   • the Tower Loop (north-west): a round tower to slide round and round
//   • the Quay (north): a long wavy sea wall = a fast sweeper
//   • the Chicane (south-west): barriers that zig-zag across one street
//   • 3 blocks split by narrow alleys (shortcuts!)
//
//  Solid shapes:
//   box    { type:'box', x, z, hx, hz, rot, kind }   (rot = turn around y, radians)
//   circle { type:'circle', x, z, r, kind }
//  kind tells the renderer what to draw: 'block' | 'wall' | 'barrier' | 'tower' | 'island' | 'planter' | 'sea'
//  Cones are separate (they move): { x, z } starting spots.
// =============================================================

export const LINES = [-330, -220, -110, 0, 110, 220, 330]; // street centre lines (both x and z)
export const STREET = 24; // street width
export const EDGE = 345; // inner face of the east / west / south boundary walls
export const CELL = 20; // broadphase grid cell size

// the sea wall along the north: z of its inner face at x
export function quayZ(x) {
  return -358 + 11 * Math.sin(x / 70 + 0.5);
}

function buildTrack() {
  const shapes = [];
  const box = (x, z, hx, hz, kind, rot = 0) => shapes.push({ type: 'box', x, z, hx, hz, rot, kind });
  const circle = (x, z, r, kind) => shapes.push({ type: 'circle', x, z, r, kind });
  const mid = (i) => (LINES[i] + LINES[i + 1]) / 2;
  const blockH = (LINES[1] - LINES[0] - STREET) / 2; // 43

  // ---- city blocks ----
  const removed = (i, j) =>
    (i >= 2 && i <= 3 && j >= 2 && j <= 3) || // Plaza
    (i >= 4 && j >= 4) || // Drift Lot
    (i === 0 && j === 0); // Tower Loop
  const alley = 10;
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 6; j++) {
      if (removed(i, j)) continue;
      const x = mid(i);
      const z = mid(j);
      const split = (i === 1 && j === 4) || (i === 2 && j === 0) ? 'x' : i === 4 && j === 1 ? 'z' : null;
      if (split === 'x') {
        const hx = (2 * blockH - alley) / 4;
        box(x - hx - alley / 2, z, hx, blockH, 'block');
        box(x + hx + alley / 2, z, hx, blockH, 'block');
      } else if (split === 'z') {
        const hz = (2 * blockH - alley) / 4;
        box(x, z - hz - alley / 2, blockH, hz, 'block');
        box(x, z + hz + alley / 2, blockH, hz, 'block');
      } else box(x, z, blockH, blockH, 'block');
    }
  }

  // ---- the Plaza: fountain island + 4 planters ----
  circle(0, 0, 20, 'island');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) circle(sx * 52, sz * 52, 4, 'planter');

  // ---- the Tower Loop ----
  circle(mid(0), mid(0), 30, 'tower');

  // ---- the Drift Lot: two barrier islands ----
  box(175, 285, 14, 2.5, 'barrier', Math.PI / 4);
  box(285, 175, 14, 2.5, 'barrier', -Math.PI / 4);

  // ---- the Chicane on the street z = 220 (west part) ----
  [-310, -285, -260, -195, -170, -145].forEach((x, k) => box(x, 220 + (k % 2 ? 5.5 : -5.5), 0.5, 6.5, 'barrier'));

  // ---- boundary: east / west / south walls ----
  const W = 3;
  box(EDGE + W, -10, W, 380, 'wall'); // east
  box(-EDGE - W, -10, W, 380, 'wall'); // west
  box(0, EDGE + W, EDGE + 2 * W, W, 'wall'); // south
  // ---- north: the sea wall, a chain of short segments following quayZ ----
  const seg = 16;
  for (let x0 = -EDGE - 6; x0 < EDGE + 6; x0 += seg) {
    const x1 = x0 + seg;
    const z0 = quayZ(x0);
    const z1 = quayZ(x1);
    const len = Math.hypot(x1 - x0, z1 - z0);
    const rot = -Math.atan2(z1 - z0, x1 - x0); // box x axis along the segment
    // push the box centre W out (north) of the inner face
    const nx = (z1 - z0) / len;
    const nz = -(x1 - x0) / len;
    box((x0 + x1) / 2 + nx * W, (z0 + z1) / 2 + nz * W, len / 2 + 0.6, W, 'sea', rot);
  }

  // ---- cones in the Drift Lot ----
  const cones = [];
  for (let x = 140; x <= 300; x += 16) cones.push({ x, z: 220 }); // slalom
  for (const [cx, cz, r, n] of [[170, 160, 12, 14], [285, 290, 12, 14], [230, 230, 5, 8]]) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      cones.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
    }
  }

  return makeTrack(shapes, cones, {
    spawn: { x: 0, z: 190, h: Math.PI },
    name: 'Neon Docks District',
  });
}

// broadphase: a grid of CELL-sized squares → which shapes touch each
export function makeTrack(shapes, cones = [], info = {}) {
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
  return { shapes, cones, near, ...info };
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

// a safe place on a street near (x, z), facing along the street (for "R = reset")
export function safeSpot(track, x, z, h = 0) {
  let best = null;
  const lim = LINES[LINES.length - 1];
  const tries = [];
  for (const L of LINES) {
    // along a street running north-south (x = L) and one running east-west (z = L)
    tries.push({ x: L, z: Math.max(-lim, Math.min(lim, z)), ns: true });
    tries.push({ x: Math.max(-lim, Math.min(lim, x)), z: L, ns: false });
  }
  tries.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  for (const t of tries) {
    // walk along the street until a clear spot
    for (let k = 0; k < 40; k++) {
      const off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 6;
      const px = t.ns ? t.x : t.x + off;
      const pz = t.ns ? t.z + off : t.z;
      if (Math.abs(px) > lim + 8 || Math.abs(pz) > lim + 8) continue;
      if (!blocked(track, px, pz, 3.5)) {
        best = { x: px, z: pz };
        break;
      }
    }
    if (best) {
      // face the way along the street closest to the old heading
      const opts = t.ns ? [0, Math.PI] : [Math.PI / 2, -Math.PI / 2];
      const d = (a) => Math.abs(Math.atan2(Math.sin(a - h), Math.cos(a - h)));
      best.h = d(opts[0]) < d(opts[1]) ? opts[0] : opts[1];
      return best;
    }
  }
  return { ...track.spawn };
}

export const TRACK = buildTrack();
