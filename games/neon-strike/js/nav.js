// =============================================================
//  NAVIGATION — how bots find their way around Neon District
// =============================================================
//  Every walkable 1 m cell is a node. Edges connect neighbours you
//  can walk/step to, drop down to, jump up to (if your movement
//  style can jump that high) or reach with a jump pad (Arena).
//  A* finds the cheapest route; "string pulling" then straightens
//  it so bots move smoothly instead of zig-zagging cell to cell.
// =============================================================

import { STEP } from './map.js';

const DIRS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];
export const EDGE = { WALK: 0, DROP: 1, JUMP: 2, PAD: 3 };

export function createNav(map, { jumpUp, pads }) {
  const { W, D } = map;
  const N = W * D;

  // surface height of a cell at a point on its border
  const hAt = (i, j, x, z) => map.cellHeight(i, j, x, z);

  // cells hugging a wall cost a bit more, so routes stay in the open
  const wallCost = new Float32Array(N);
  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      const own = hAt(i, j, i + 0.5, j + 0.5);
      let near = 0;
      for (const [di, dj] of DIRS) {
        if (hAt(i + di, j + dj, i + 0.5 + di * 0.5, j + 0.5 + dj * 0.5) > own + STEP) near = 1;
      }
      wallCost[map.idx(i, j)] = near ? 0.6 : 0;
    }

  // ---------- build the edges (compressed arrays = fast + light) ----------
  const start = new Int32Array(N + 1);
  const to = [];
  const cost = [];
  const type = [];

  function edgeBetween(i, j, di, dj) {
    const i2 = i + di;
    const j2 = j + dj;
    if (!map.inside(i2, j2)) return -1;
    // point on the shared border (edge midpoint or corner)
    const bx = i + 0.5 + di * 0.5;
    const bz = j + 0.5 + dj * 0.5;
    const ha = hAt(i, j, bx, bz);
    const hb = hAt(i2, j2, bx, bz);
    const d = hb - ha;
    if (d <= STEP) return d < -STEP ? EDGE.DROP : EDGE.WALK;
    if (d <= jumpUp && (di === 0 || dj === 0)) return EDGE.JUMP;
    return -1;
  }

  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      const c = map.idx(i, j);
      start[c] = to.length;
      if (hAt(i, j, i + 0.5, j + 0.5) > 30) continue; // tower tops: never go there
      for (const [di, dj] of DIRS) {
        let t = edgeBetween(i, j, di, dj);
        if (t < 0) continue;
        if (di !== 0 && dj !== 0) {
          // diagonals only when both side steps are plain walks (no corner cutting)
          if (t !== EDGE.WALK) continue;
          if (edgeBetween(i, j, di, 0) !== EDGE.WALK || edgeBetween(i, j, 0, dj) !== EDGE.WALK) continue;
          if (edgeBetween(i + di, j, 0, dj) !== EDGE.WALK || edgeBetween(i, j + dj, di, 0) !== EDGE.WALK) continue;
        }
        const n = map.idx(i + di, j + dj);
        const len = di !== 0 && dj !== 0 ? Math.SQRT2 : 1;
        let k = len * (1 + wallCost[n]);
        if (t === EDGE.DROP) k += 1.2;
        if (t === EDGE.JUMP) k += 2.5;
        to.push(n);
        cost.push(k);
        type.push(t);
      }
      // jump pads (Arena)
      if (pads) {
        for (const p of pads) {
          if (Math.floor(p.x) === i && Math.floor(p.z) === j) {
            to.push(map.idx(Math.floor(p.tx), Math.floor(p.tz)));
            cost.push(4 + Math.hypot(p.tx - p.x, p.tz - p.z) * 0.3);
            type.push(EDGE.PAD);
          }
        }
      }
    }
  start[N] = to.length;
  const eTo = Int32Array.from(to);
  const eCost = Float32Array.from(cost);
  const eType = Uint8Array.from(type);

  // ---------- A* with a binary heap ----------
  const g = new Float32Array(N);
  const came = new Int32Array(N);
  const cameType = new Uint8Array(N);
  const seen = new Uint32Array(N);
  const closed = new Uint32Array(N);
  let stamp = 0;
  const heapNode = new Int32Array(N * 2);
  const heapF = new Float32Array(N * 2);
  let heapSize = 0;

  function push(n, f) {
    let k = heapSize++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapF[p] <= f) break;
      heapNode[k] = heapNode[p];
      heapF[k] = heapF[p];
      k = p;
    }
    heapNode[k] = n;
    heapF[k] = f;
  }
  function pop() {
    const top = heapNode[0];
    const n = heapNode[--heapSize];
    const f = heapF[heapSize];
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= heapSize) break;
      if (c + 1 < heapSize && heapF[c + 1] < heapF[c]) c++;
      if (heapF[c] >= f) break;
      heapNode[k] = heapNode[c];
      heapF[k] = heapF[c];
      k = c;
    }
    heapNode[k] = n;
    heapF[k] = f;
    return top;
  }

  const octile = (a, b) => {
    const ax = a % W;
    const az = (a / W) | 0;
    const dx = Math.abs(ax - (b % W));
    const dz = Math.abs(az - ((b / W) | 0));
    return dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz);
  };

  // Returns a list of cell indices from start to goal (or null)
  function searchCells(sc, gc, maxExpand = 12000) {
    stamp++;
    heapSize = 0;
    g[sc] = 0;
    seen[sc] = stamp;
    came[sc] = -1;
    push(sc, octile(sc, gc));
    let expanded = 0;
    while (heapSize > 0) {
      const c = pop();
      if (closed[c] === stamp) continue;
      closed[c] = stamp;
      if (c === gc) {
        const out = [];
        for (let n = c; n !== -1; n = came[n]) out.push(n);
        return out.reverse();
      }
      if (++expanded > maxExpand) return null;
      for (let e = start[c]; e < start[c + 1]; e++) {
        const n = eTo[e];
        if (closed[n] === stamp) continue;
        const ng = g[c] + eCost[e];
        if (seen[n] !== stamp || ng < g[n]) {
          seen[n] = stamp;
          g[n] = ng;
          came[n] = c;
          cameType[n] = eType[e];
          push(n, ng + octile(n, gc));
        }
      }
    }
    return null;
  }

  // nearest cell that has any way out (so a bot standing on a weird spot still paths)
  function cellOf(x, z) {
    const i = Math.max(0, Math.min(W - 1, Math.floor(x)));
    const j = Math.max(0, Math.min(D - 1, Math.floor(z)));
    return map.idx(i, j);
  }

  // Can a character walk in a straight line from a to b (no jumps)?
  function walkable(ax, az, bx, bz, r = 0.42) {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    const n = Math.max(1, Math.ceil(len / 0.3));
    let prevH = map.heightAt(ax, az);
    for (let k = 1; k <= n; k++) {
      const x = ax + (dx * k) / n;
      const z = az + (dz * k) / n;
      const hh = map.heightAt(x, z);
      if (hh > prevH + STEP * 0.9) return false; // a step too tall
      if (hh < prevH - STEP) return false; // don't plan to fall off things mid-line
      if (map.overlaps(x, z, r, hh)) return false;
      prevH = hh;
    }
    return true;
  }

  // Full path as smooth waypoints [{x, z, type}] (type = how to reach it)
  function findPath(sx, sz, tx, tz) {
    const sc = cellOf(sx, sz);
    const gc = cellOf(tx, tz);
    const cells = searchCells(sc, gc);
    if (!cells) return null;
    const pts = cells.map((c, k) => ({
      x: (c % W) + 0.5,
      z: ((c / W) | 0) + 0.5,
      type: k === 0 ? EDGE.WALK : cameType[c],
    }));
    // the exact goal point instead of its cell centre
    if (pts.length) {
      pts[pts.length - 1].x = tx;
      pts[pts.length - 1].z = tz;
    }
    // string pulling: skip waypoints we can walk straight past
    const out = [];
    let a = { x: sx, z: sz };
    let k = 1;
    while (k < pts.length) {
      let far = k;
      // a jump/pad/drop waypoint must be visited, never skipped
      if (pts[k].type === EDGE.WALK) {
        while (
          far + 1 < pts.length &&
          pts[far + 1].type === EDGE.WALK &&
          walkable(a.x, a.z, pts[far + 1].x, pts[far + 1].z)
        )
          far++;
      }
      out.push(pts[far]);
      a = pts[far];
      k = far + 1;
    }
    return out;
  }

  // flood fill: which cells can you reach from (x, z)?
  function reachableFrom(x, z) {
    const seenR = new Uint8Array(N);
    const q = [cellOf(x, z)];
    seenR[q[0]] = 1;
    while (q.length) {
      const c = q.pop();
      for (let e = start[c]; e < start[c + 1]; e++) {
        const n = eTo[e];
        if (!seenR[n]) {
          seenR[n] = 1;
          q.push(n);
        }
      }
    }
    return seenR;
  }

  return { findPath, walkable, reachableFrom, cellOf, edges: eTo.length };
}

// =============================================================
//  COVER SPOTS — places next to something tall you can hide behind
// =============================================================
export function findCoverSpots(map) {
  const spots = [];
  const { W, D } = map;
  for (let j = 1; j < D - 1; j++)
    for (let i = 1; i < W - 1; i++) {
      const own = map.cellHeight(i, j, i + 0.5, j + 0.5);
      if (own > 30) continue;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nb = map.cellHeight(i + di, j + dj, i + 0.5 + di, j + 0.5 + dj);
        if (nb - own >= 1.05 && nb - own < 30) {
          spots.push({ x: i + 0.5, z: j + 0.5, y: own, wx: di, wz: dj, tall: nb - own >= 1.8 });
          break;
        }
      }
    }
  return spots;
}
