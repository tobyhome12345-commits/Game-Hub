// =============================================================
//  BLOCKS — solid boxes you can stand on and climb (ruins, walls, stones)
// =============================================================
//  A block is a box that can turn around Y. Every region's world uses
//  these (world.boxes); the player, camera and creatures collide with them,
//  and render/ruins.js draws them by `kind`.
// =============================================================

import { groundHeight } from './terrain.js';

export function block(list, { x, z, w, h, d, yaw = 0, sink = 0.5, y = null, kind = 'stone', climb = true }) {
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
