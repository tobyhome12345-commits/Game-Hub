// =============================================================
//  WORLD — the hand-placed things in Hearthmeadow
// =============================================================
//  Ruins are solid blocks (boxes that can turn around Y). You can
//  stand on them and climb their walls. Sky Shards are the five
//  collectibles. The Waystone is where you start and respawn.
//  No DOM here: the player code, the bots and the renderer all read it.
// =============================================================

import { heightAt, groundHeight, START, SPOTS, cliffZ } from './terrain.js';

const L = (lx, lz) => ({ x: START.x + lx, z: START.z + lz });

function block(list, { x, z, w, h, d, yaw = 0, sink = 0.5, y = null, kind = 'stone', climb = true }) {
  const hx = w / 2;
  const hz = d / 2;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  let base = y;
  if (base === null) {
    // rest on the lowest ground under the footprint, sunk in a little
    base = Infinity;
    for (const [a, b] of [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz], [0, 0]]) base = Math.min(base, groundHeight(x + a * c + b * s, z - a * s + b * c));
    base -= sink;
  }
  const hy = h / 2;
  const b = { x, y: base + hy, z, hx, hy, hz, yaw, cos: c, sin: s, r: Math.hypot(hx, hz), kind, climb, id: list.length };
  list.push(b);
  return b;
}

export function createWorld() {
  const boxes = [];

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

  // spawn: just south of the Waystone, looking north at the cliff
  const spawn = { x: ws.x + 3.2, z: ws.z + 3.6, yaw: 0.25 };

  return {
    boxes,
    shards,
    waystone,
    spawn,
    tower,
    trunks: null, // set by the plants module (tree trunks you bump into)
  };
}
