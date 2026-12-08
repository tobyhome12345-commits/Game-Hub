// =============================================================
//  WORLD — the hand-placed things in Hearthmeadow
// =============================================================
//  Ruins are solid blocks (boxes that can turn around Y). You can
//  stand on them and climb their walls. Sky Shards are the five
//  collectibles. The Waystone is where you start and respawn.
//  No DOM here: the player code, the bots and the renderer all read it.
//
//  REGIONS: createWorld() builds the world of the current region
//  (setRegion() in terrain.js). Hearthmeadow is below; other regions
//  live in js/core/regions/<id>/world.js. Every world has the same
//  fields (see finishWorld), so the game and the tools can read any.
// =============================================================

import { heightAt, groundHeight, START, SPOTS, cliffZ, regionId, spot } from './terrain.js';
import { cylCollider } from './colliders.js';
import { block } from './blocks.js';
import { frostpeakWorld } from './regions/frostpeak/world.js';

// To add a region: make js/core/regions/<id>/world.js and list its builder here
const WORLDS = { frostpeak: frostpeakWorld };

// every world has these (empty lists = nothing of that sort there yet)
function finishWorld(w) {
  return {
    region: regionId(),
    boxes: [], // solid blocks: ruins, walls, standing stones (see blocks.js)
    props: [], // round solid things (campfire…)
    shards: [], // Sky Shards to collect
    seeds: [], // Sun Seeds the fox digs up
    places: [], // named landmarks: { name, x, z, r } (a banner the first time you get there)
    keepClear: [], // extra round clearings where nothing grows: { x, z, r }
    camps: [], // (later) campsites
    villages: [], // (later) villages
    herds: [], // (later) where animals live
    camp: null, // the explorer camp (Hearthmeadow only)
    tower: null,
    ...w,
    trunks: null, // set by the plants module: everything solid out in the wild near a spot (+ props)
  };
}

const L = (lx, lz) => ({ x: START.x + lx, z: START.z + lz });

// the camp signpost's arrow boards (top to bottom) and the places they point at
export const SIGNS = [
  { name: 'The Old Watch', spot: 'watch' },
  { name: 'Mirror Lake', spot: 'lake' },
  { name: 'The Needle', spot: 'needle' },
];

// Sun Seeds (local coords): buried round the meadow; a friend fox sniffs them out and digs them up.
// Every spot is dry, flat, walkable from the Waystone and outside every gloom camp (checked by tools/foxtest.mjs).
export const SEED_SPOTS = [[22, 38], [-68, 52], [-48, -82], [75, -95], [130, 75], [150, -40], [14, 190], [-140, -84], [-200, 10]];

export function createWorld() {
  const id = regionId();
  if (id !== 'hearthmeadow') return finishWorld(WORLDS[id]());
  const boxes = [];
  const props = []; // round solid things that aren't blocks (same shapes as the wild ones, see colliders.js)

  // ---- the Waystone: a ring of standing stones around a rune pillar ----
  const ws = L(SPOTS.waystone.x, SPOTS.waystone.z);
  const waystone = block(boxes, { x: ws.x, z: ws.z, w: 1.3, h: 3.4, d: 1.3, kind: 'waystone', sink: 0.6 });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    if (i === 3) continue; // a gap in the ring, facing south
    const tall = i % 2 ? 2.4 : 3.1;
    block(boxes, { x: ws.x + Math.sin(a) * 7.5, z: ws.z + Math.cos(a) * 7.5, w: 1.0, h: tall, d: 0.6, yaw: a, kind: 'standing', sink: 0.4 });
  }

  // ---- the Old Watch: a ruined tower on top of Sunward Cliff ----
  const tw = L(SPOTS.watch.x, SPOTS.watch.z);
  const plinth = block(boxes, { x: tw.x, z: tw.z, w: 10, h: 1.6, d: 10, yaw: 0.12, kind: 'plinth', sink: 0.8 });
  const towerBase = plinth.y + plinth.hy;
  const tower = block(boxes, { x: tw.x, z: tw.z, w: 6.5, h: 13, d: 6.5, yaw: 0.12, y: towerBase - 0.1, kind: 'tower' });
  const towerTop = tower.y + tower.hy;
  // broken battlements on the top (gaps left for climbing over)
  for (const [ox, oz, w, d] of [[-2.6, -2.6, 1.3, 1.3], [2.6, -2.6, 1.3, 1.3], [-2.6, 2.6, 1.3, 1.3], [0, -2.75, 1.6, 1.0]]) {
    const c = Math.cos(0.12);
    const s = Math.sin(0.12);
    block(boxes, { x: tw.x + ox * c + oz * s, z: tw.z - ox * s + oz * c, w, h: 1.1, d, yaw: 0.12, y: towerTop - 0.05, kind: 'battlement' });
  }
  // fallen stones around its foot
  for (const [ox, oz, w, h, d, yaw] of [[8, 3, 2.2, 1.2, 1.4, 0.7], [-7, 6, 1.6, 1.0, 1.6, 0.2], [6, -8, 2.6, 1.4, 1.2, 1.1], [-9, -4, 1.4, 0.8, 2.0, 0.5]]) {
    block(boxes, { x: tw.x + ox, z: tw.z + oz, w, h, d, yaw, kind: 'rubble', sink: 0.35 });
  }

  // ---- the arch on Mirror Lake's island ----
  const isle = L(SPOTS.isle.x, SPOTS.isle.z);
  const ay = 0.6;
  const ca = Math.cos(ay);
  const sa = Math.sin(ay);
  for (const sx of [-2.4, 2.4]) block(boxes, { x: isle.x + sx * ca, z: isle.z - sx * sa, w: 1.1, h: 4.6, d: 1.1, yaw: ay, kind: 'pillar', sink: 0.5 });
  const pillarTop = Math.max(...boxes.slice(-2).map((b) => b.y + b.hy));
  block(boxes, { x: isle.x, z: isle.z, w: 6.4, h: 0.9, d: 1.4, yaw: ay, y: pillarTop - 0.15, kind: 'lintel' });

  // ---- broken walls out in the meadow (good first climbs) ----
  for (const [lx, lz, w, h, yaw] of [[55, -70, 7, 3.2, 0.5], [62, -76, 3, 2.2, 2.1], [-95, -20, 6, 2.6, -0.3], [-40, 95, 4.5, 1.8, 1.2], [140, -40, 5, 3.6, 0.9]]) {
    const p = L(lx, lz);
    block(boxes, { x: p.x, z: p.z, w, h, d: 0.9, yaw, kind: 'wall', sink: 0.4 });
  }

  // ---- a row of old columns on Mirror Lake's western shore (one has fallen over) ----
  {
    const c0 = L(200, -21);
    const tx = 0.866; // along the shore
    const tz = -0.5;
    const rx = -0.5; // toward the water
    const rz = -0.866;
    [3.8, 2.3, 3.8, 1.3, 3.2].forEach((h, i) => {
      const o = (i - 2) * 3.3;
      block(boxes, { x: c0.x + tx * o, z: c0.z + tz * o, w: 0.9, h, d: 0.9, yaw: 0.52, kind: 'column', sink: 0.3 });
    });
    // the fallen column lies pointing into the lake, and a broken beam lies in the grass
    block(boxes, { x: c0.x + tx * 3.3 - rx * 2.6, z: c0.z + tz * 3.3 - rz * 2.6, w: 3.2, h: 0.84, d: 0.84, yaw: Math.atan2(-rx, -rz) - Math.PI / 2, kind: 'drum', sink: 0.25 });
    block(boxes, { x: c0.x - tx * 4.6 - rx * 2.2, z: c0.z - tz * 4.6 - rz * 2.2, w: 2.6, h: 0.6, d: 0.95, yaw: 0.9, kind: 'lintel', sink: 0.2 });
  }

  // ---- an old archway over the path to the Needle ----
  {
    const a = L(-75, 44);
    const dx = -0.964; // the path's direction here
    const dz = 0.265;
    const yaw = Math.atan2(-dx, -dz) + Math.PI; // the arch's long side runs across the path
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (const o of [-2.6, 2.6]) block(boxes, { x: a.x + o * c, z: a.z - o * s, w: 1.0, h: 4.3, d: 1.0, yaw, kind: 'pillar', sink: 0.4 });
    const top = Math.max(...boxes.slice(-2).map((b) => b.y + b.hy));
    block(boxes, { x: a.x, z: a.z, w: 6.6, h: 0.8, d: 1.15, yaw, y: top - 0.1, kind: 'lintel' });
  }

  // ---- a collapsed little house in the western woods ----
  {
    const hc = L(-152, -92);
    const yaw = 0.3;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const at2 = (ox, oz) => ({ x: hc.x + ox * c + oz * s, z: hc.z - ox * s + oz * c });
    const R = Math.PI / 2;
    for (const [ox, oz, w, h, turn] of [
      [0, -2.6, 6.6, 2.8, 0], // back wall
      [-3.0, 0, 5.0, 1.9, R], // west wall
      [3.0, -1.5, 2.3, 2.3, R], // east wall, broken in two
      [3.0, 1.75, 1.4, 1.1, R],
      [-2.0, 2.6, 2.6, 2.4, 0], // front wall, with a doorway
      [2.15, 2.6, 2.0, 1.5, 0],
    ]) block(boxes, { ...at2(ox, oz), w, h, d: 0.7, yaw: yaw + turn, kind: 'wall', sink: 0.35 });
    block(boxes, { ...at2(0.9, 0.4), w: 1.3, h: 0.55, d: 0.9, yaw: yaw + 0.5, kind: 'rubble', sink: 0.2 });
  }

  // ---- a tiny forest shrine near the Needle ----
  {
    const sh = L(-150, 84);
    const yaw = 0.15;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const base = block(boxes, { x: sh.x, z: sh.z, w: 3.4, h: 0.55, d: 3.0, yaw, kind: 'plinth', sink: 0.25 });
    const y0 = base.y + base.hy - 0.05;
    for (const ox of [-1.15, 1.15]) block(boxes, { x: sh.x + ox * c - 1.0 * s, z: sh.z - ox * s - 1.0 * c, w: 0.55, h: 2.1, d: 0.55, yaw, y: y0, kind: 'column' });
    block(boxes, { x: sh.x - 0.7 * s, z: sh.z - 0.7 * c, w: 1.3, h: 0.85, d: 0.75, yaw, y: y0, kind: 'altar' });
  }

  // ---- the explorer camp: a tent, a campfire, log benches, crates, a barrel, a signpost ----
  const cp = L(SPOTS.camp.x, SPOTS.camp.z);
  const camp = { x: cp.x, z: cp.z, yaw: 0.5 };
  {
    const cy = camp.yaw;
    const c = Math.cos(cy);
    const s = Math.sin(cy);
    const at2 = (ox, oz) => ({ x: cp.x + ox * c + oz * s, z: cp.z - ox * s + oz * c });
    const tent = block(boxes, { ...at2(0, -3.5), w: 2.2, h: 1.65, d: 2.8, yaw: cy, kind: 'tent', sink: 0.05, climb: false });
    // an A-frame: the canvas slopes from the ridge (along the tent) down to the ground on both sides,
    // so its top is a steep roof (you slide off), not a flat table
    tent.roof = { y0: tent.y - tent.hy + 0.05, h: 1.58, w: 1.07 };
    block(boxes, { ...at2(2.15, 0.45), w: 1.7, h: 0.45, d: 0.42, yaw: cy + Math.PI / 2 + 0.25, kind: 'bench', sink: 0.05 });
    block(boxes, { ...at2(-2.05, 0.95), w: 1.7, h: 0.45, d: 0.42, yaw: cy + Math.PI / 2 - 0.35, kind: 'bench', sink: 0.05 });
    const crate = block(boxes, { ...at2(2.55, -2.45), w: 0.8, h: 0.8, d: 0.8, yaw: cy + 0.2, kind: 'crate', sink: 0.03 });
    block(boxes, { ...at2(2.55, -2.45), w: 0.6, h: 0.6, d: 0.6, yaw: cy + 0.65, y: crate.y + crate.hy - 0.01, kind: 'crate' });
    block(boxes, { ...at2(3.35, -1.45), w: 0.6, h: 0.6, d: 0.6, yaw: cy - 0.3, kind: 'crate', sink: 0.03 });
    block(boxes, { ...at2(-2.45, -2.3), w: 0.7, h: 0.95, d: 0.7, yaw: cy, kind: 'barrel', sink: 0.03 });
    const sign = block(boxes, { ...at2(3.7, 2.7), w: 0.24, h: 2.7, d: 0.24, yaw: cy, kind: 'sign', sink: 0.3, climb: false });
    // its arrow boards stick out at head height: each one is solid too (thin boxes)
    const ground = sign.y - sign.hy + 0.3;
    SIGNS.forEach((sg, i) => {
      const t = L(SPOTS[sg.spot].x, SPOTS[sg.spot].z);
      const ang = Math.atan2(-(t.z - sign.z), t.x - sign.x); // the board's +x points at the place
      const y = ground + 2.18 - i * 0.27;
      block(boxes, { x: sign.x + Math.cos(ang) * 0.53, z: sign.z - Math.sin(ang) * 0.53, w: 0.96, h: 0.24, d: 0.07, yaw: ang, y: y - 0.12, kind: 'board', climb: false });
    });
    const f = at2(0, 0.25);
    camp.fire = { x: f.x, y: groundHeight(f.x, f.z), z: f.z };
    camp.sign = sign;
    // the Dawnstaff waits here, leaning on the stacked crates (on the side facing the fire): its foot
    // on the ground, tipped `lean` toward the crates (yaw = the way it tips)
    {
      const ox = 2.55;
      const oz = -2.45;
      const dl = Math.hypot(ox, oz - 0.25);
      const st = at2(ox - (ox / dl) * 0.68, oz - ((oz - 0.25) / dl) * 0.68);
      camp.staff = { x: st.x, y: groundHeight(st.x, st.z), z: st.z, yaw: Math.atan2(-(crate.x - st.x), -(crate.z - st.z)), lean: 0.2 };
    }
    // the campfire: a ring of stones with burning logs. Solid, but not a place to stand
    props.push(cylCollider('fire', f.x, camp.fire.y - 0.05, f.z, 0.8, 0.65, false, 0.42));
  }

  // ---- the five Sky Shards ----
  const at = (p, up = 1.3) => ({ x: p.x, y: heightAt(p.x, p.z) + up, z: p.z });
  // on Sunward Cliff's resting ledge, just east of the path's end
  const ledgeX = 112;
  const cz = cliffZ(ledgeX);
  const ledge = L(ledgeX, (cz.z1 + cz.z2) / 2);
  const shards = [
    { id: 'ledge', name: 'Cliffside Ledge', ...at(ledge) },
    { id: 'needle', name: 'Top of the Needle', ...at(L(SPOTS.needle.x, SPOTS.needle.z)) },
    { id: 'watch', name: 'The Old Watch', x: tw.x, y: towerTop + 1.3, z: tw.z },
    { id: 'isle', name: 'Mirror Lake Arch', ...at(isle, 1.4) },
    { id: 'forest', name: 'Mossback Rock', ...at(L(SPOTS.forestRock.x, SPOTS.forestRock.z)) },
  ];

  const seeds = SEED_SPOTS.map(([lx, lz], i) => {
    const q = L(lx, lz);
    return { id: `seed${i + 1}`, x: q.x, y: groundHeight(q.x, q.z), z: q.z };
  });

  // spawn: just south of the Waystone, looking north at the cliff
  const spawn = { x: ws.x + 3.2, z: ws.z + 3.6, yaw: 0.25 };

  // nothing grows round the Waystone or at the Needle's foot
  const n = spot('needle');
  const keepClear = [{ x: ws.x, z: ws.z, r: 16 }, { x: n.x, z: n.z, r: 12 }];

  return finishWorld({ boxes, shards, seeds, waystone, spawn, tower, camp, props, keepClear });
}
