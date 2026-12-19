// =============================================================
//  THE SPIRE — Level 1: one giant tower, climbed from the inside
// =============================================================
//  A round tower (a real cylinder wall, C.cyl) with an obby that
//  spirals up round the inside. Fall well below where you last
//  stood and you go ALL the way back to the bottom (C.fallReset).
//  It's meant to be tall but very easy: wide platforms, small
//  gaps, low steps.
//
//  The route is built by code from a fixed seed, out of SECTIONS
//  (hops, stones, zig-zag, walkways with vaults / a slide roof,
//  ledges, a wall climb, launch pads, wall runs round the tower
//  wall, rest stops). Each platform is an axis-aligned box placed
//  on the spiral: angle th (radians), radius rho from the middle.
//
//  Every platform also adds a "leg" ({ x, y, z, act }) so the route
//  bot in tools/routetest.mjs can play the whole climb.
// =============================================================

const TOWER_R = 13; // inside radius of the wall
const PATH_R = 8.5; // normal path radius
const WALL_R = 10.8; // path radius for wall-run pads (close to the wall)
const THICK = 0.8; // platform thickness
const TARGET = 200; // climb at least this high, then the summit
const HEAD = 4.0; // headroom kept between a platform and anything from the lap above

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSpire(seed = 11) {
  const rnd = rng(seed);
  const R = (a, b) => a + (b - a) * rnd();
  const boxes = [];
  const legs = [];
  const panels = []; // glowing strips on the wall where you should wall-run: { th0, th1, y0, y1 }

  const box = (x0, y0, z0, x1, y1, z1, kind = 'rock') => {
    const b = { id: boxes.length, x0, y0, z0, x1, y1, z1, kind, th };
    boxes.push(b);
    return b;
  };

  // ---------- the cursor: the platform you're standing on ----------
  let th = 0;
  let y = 0;
  let rho = PATH_R;
  let half = 1.6;

  const at = (t, r) => ({ x: Math.cos(t) * r, z: Math.sin(t) * r });
  function pad(t, r, top, size, kind = 'rock', thick = THICK) {
    const c = at(t, r);
    return box(c.x - size / 2, top - thick, c.z - size / 2, c.x + size / 2, top, c.z + size / 2, kind);
  }
  // how much higher a box with this footprint + bottom must go to keep
  // HEAD m of room above everything from the laps below
  function headNeed(t, r, size, bottom) {
    const c = at(t, r);
    const h = size / 2;
    let need = 0;
    for (let i = 1; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.th > t - Math.PI * 1.2) continue; // this lap's own path (only laps below count)
      if (b.x0 < c.x + h && b.x1 > c.x - h && b.z0 < c.z + h && b.z1 > c.z - h && b.y1 < bottom + HEAD + 2) need = Math.max(need, b.y1 + HEAD - bottom);
    }
    return need;
  }
  // a curb of small blocks hugging the wall beside a platform, so there's
  // no slot between the platform and the wall to fall down
  function curb(t, r, top, size) {
    const cr = TOWER_R - 0.55;
    const span = size / 2 / r + 0.05;
    for (let a = t - span; a <= t + span + 1e-6; a += 0.025) {
      const c = at(a, cr);
      box(c.x - 0.3, top - THICK, c.z - 0.3, c.x + 0.3, top, c.z + 0.3);
    }
  }
  let bumps = 0;
  let squeezed = 0;
  // next platform: `gap` m of air edge to edge (negative = they overlap), `rise` m up
  function next(gap, rise, size, r = PATH_R, o = {}) {
    const thick = o.thick ?? THICK;
    // try the planned radius, then a little in / out, then a small extra step up
    const maxBump = o.bump ?? (gap > 0.5 ? 0.35 : 0);
    let best = null;
    for (const rr of [r, r - 1.2, r + 1.2, r - 2.2]) {
      if (o.fixed && rr !== r) continue;
      if (rr + (size / 2) * Math.SQRT2 > TOWER_R - 0.2 || rr - size / 2 < 2) continue;
      const d = half + gap + size / 2;
      const cos = (rho * rho + rr * rr - d * d) / (2 * rho * rr);
      const t = th + Math.acos(Math.max(-1, Math.min(1, cos)));
      const need = headNeed(t, rr, size, y + rise - thick);
      if (need <= maxBump) {
        best = { t, rr, bump: need };
        break;
      }
      if (!best || need < best.need) best = { t, rr, bump: Math.min(need, maxBump), need };
    }
    if (best.need > maxBump) squeezed++;
    if (best.bump > 0) bumps++;
    th = best.t;
    r = best.rr;
    y += rise + best.bump;
    rho = r;
    half = size / 2;
    const b = pad(th, r, y, size, o.kind, thick);
    const c = at(th, r);
    legs.push({ x: c.x, y, z: c.z, size, act: o.act || null, box: b.id });
    return b;
  }

  // ---------- sections (all easy) ----------
  const SECTIONS = {
    hops() {
      const n = 3 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) next(R(1.4, 2.0), R(0.7, 1.0), 3);
    },
    stones() {
      const n = 4 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) next(R(1.3, 1.8), R(0.5, 0.8), 2.3);
    },
    zigzag() {
      for (let i = 0; i < 4; i++) next(1.5, 0.8, 2.6, i % 2 ? PATH_R - 1.4 : PATH_R + 1.4, { fixed: true, bump: 0.3 });
      next(1.4, 0.4, 3, PATH_R);
    },
    vaults() {
      next(1.4, 0.5, 3.4);
      for (let i = 0; i < 3; i++) {
        next(-0.4, 0, 3.4);
        // a low block in the middle: run into it to vault
        const c = at(th, rho);
        box(c.x - 0.9, y, c.z - 0.9, c.x + 0.9, y + 1.0, c.z + 0.9);
      }
      next(-0.4, 0, 3.4);
    },
    slide() {
      next(1.4, 0.5, 3.4);
      next(-0.4, 0, 3.4);
      next(-0.4, 0, 3.4, PATH_R, { act: 'slide' });
      // the low roof over this one: slide under it
      const c = at(th, rho);
      box(c.x - 1.7, y + 1.1, c.z - 1.7, c.x + 1.7, y + 2.5, c.z + 1.7);
      next(-0.4, 0, 3.4, PATH_R, { act: 'stand' });
    },
    ledge() {
      next(1.4, 0.5, 3.2);
      // a block to jump at, grab and climb
      next(0, 2.2, 3.2, PATH_R, { kind: 'climb', thick: 2.2 + THICK, act: 'climb' });
    },
    climb() {
      next(1.4, 0.4, 3.4);
      next(0, 3.6, 3.2, PATH_R, { kind: 'climb', thick: 3.6 + THICK, act: 'climb' });
    },
    launch() {
      next(1.4, 0.4, 3);
      next(1.0, 0, 2.4, PATH_R, { kind: 'pad', act: 'pad' });
      next(2.8, 3.6, 3.8);
    },
    wallrun() {
      next(1.5, 0.4, 2.8, WALL_R, { fixed: true, bump: 0.6 });
      curb(th, WALL_R, y, 2.8);
      const th0 = th;
      const y0 = y;
      next(4.4, -0.2, 2.8, WALL_R, { act: 'wallrun', fixed: true, bump: 0.3 });
      curb(th, WALL_R, y, 2.8);
      panels.push({ th0, th1: th, y0: y0 - 0.4, y1: y0 + 3.2 });
      next(1.4, 0.4, 3.4, PATH_R);
    },
    rest() {
      next(1.4, 0.4, 4.2);
    },
  };
  // a gentle mix; the first few are the easiest
  const ORDER = ['hops', 'stones', 'hops', 'ledge', 'zigzag', 'vaults', 'rest'];
  const MIX = ['hops', 'stones', 'zigzag', 'vaults', 'slide', 'ledge', 'climb', 'launch', 'wallrun', 'hops', 'stones', 'ledge'];

  // floor of the tower (you start here)
  box(-TOWER_R - 1, -2, -TOWER_R - 1, TOWER_R + 1, 0, TOWER_R + 1);
  const start = at(0, PATH_R);

  const sections = [];
  let last = '';
  let i = 0;
  while (y < TARGET) {
    let name = ORDER[i] ?? MIX[Math.floor(rnd() * MIX.length)];
    if (name === last) name = 'hops';
    if (i > 6 && i % 7 === 6) name = 'rest';
    sections.push({ name, from: legs.length, y });
    SECTIONS[name]();
    last = name;
    i++;
  }
  // the summit: a big platform, then the top flag
  next(1.4, 0.5, 4.2);
  const top = at(th, rho);

  const checkpoints = [
    { x: start.x, y: 0, z: start.z, yaw: 0, name: 'The Spire', tip: "One huge tower, easy jumps. But fall, and it's back to the bottom!", move: 'tower' },
    { x: top.x, y, z: top.z, yaw: 0, name: 'Top of the Spire', tip: 'You climbed the whole tower!', move: 'finish', finish: true },
  ];

  return {
    id: 'spire',
    boxes,
    checkpoints,
    stages: [],
    legs,
    sections,
    panels,
    report: { bumps, squeezed },
    top: y,
    cyl: { x: 0, z: 0, r: TOWER_R, y0: -2, y1: y + 14 },
    fallReset: 4.5,
    killY: -30,
  };
}
