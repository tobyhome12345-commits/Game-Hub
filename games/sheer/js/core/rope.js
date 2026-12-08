// =============================================================
//  ROPES — pitons, your active rope, and fixed lines
// =============================================================
//  piton  = a metal spike in the wall. Yours ('me') or the Ledgepost's ('post').
//  line   = a fixed rope tied between two pitons. You can hang on it and
//           move along it without using grip. Yours stay on the wall forever
//           (saved), so your old routes become shortcuts.
//  The rope from your harness to the piton you're clipped to (p.clip) is
//  handled in player.js (it's a "max length" rope: it catches falls and
//  you swing on it like a pendulum).
//
//  DOM-free.
// =============================================================

import { POST_LINES } from './places.js';

export function createRopes() {
  return { pitons: new Map(), lines: [], next: 1, ver: 0, fixed: new Set() };
}

export function addPiton(R, x, y, owner = 'me', id = null) {
  const pid = id || 'p' + R.next++;
  R.pitons.set(pid, { id: pid, x, y, owner });
  R.ver++;
  return pid;
}

export function addLine(R, a, b, owner = 'me', id = null) {
  const A = R.pitons.get(a);
  const B = R.pitons.get(b);
  if (!A || !B || a === b) return null;
  if (R.lines.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) return null;
  const len = Math.hypot(B.x - A.x, B.y - A.y);
  if (len < 0.4) return null;
  // how much it sags in the middle (steep lines hardly sag)
  const flat = Math.abs(B.x - A.x) / len;
  const line = {
    id: id || 'l' + R.next++,
    a, b, owner,
    ax: A.x, ay: A.y, bx: B.x, by: B.y,
    len,
    sag: Math.min(1.1, len * 0.03) * flat,
  };
  R.lines.push(line);
  R.ver++;
  return line;
}

export function removePiton(R, id) {
  R.pitons.delete(id);
  R.lines = R.lines.filter((l) => l.a !== id && l.b !== id);
  R.ver++;
}

export const myPitons = (R) => {
  let n = 0;
  for (const p of R.pitons.values()) if (p.owner === 'me') n++;
  return n;
};

// a point along a line (s = 0 at a, 1 at b), with sag
export function linePoint(L, s, out = { x: 0, y: 0 }) {
  out.x = L.ax + (L.bx - L.ax) * s;
  out.y = L.ay + (L.by - L.ay) * s - L.sag * 4 * s * (1 - s);
  return out;
}

const tmpP = { x: 0, y: 0 };
// closest line to a point (within r): { line, s, d }
export function nearestLine(R, x, y, r, skip = null) {
  let best = null;
  for (const L of R.lines) {
    if (L === skip) continue;
    const minx = Math.min(L.ax, L.bx) - r;
    const maxx = Math.max(L.ax, L.bx) + r;
    const miny = Math.min(L.ay, L.by) - L.sag - r;
    const maxy = Math.max(L.ay, L.by) + r;
    if (x < minx || x > maxx || y < miny || y > maxy) continue;
    const dx = L.bx - L.ax;
    const dy = L.by - L.ay;
    let s = ((x - L.ax) * dx + (y - L.ay) * dy) / (L.len * L.len);
    s = s < 0 ? 0 : s > 1 ? 1 : s;
    // refine once against the sagged curve
    linePoint(L, s, tmpP);
    const d = Math.hypot(x - tmpP.x, y - tmpP.y);
    if (d <= r && (!best || d < best.d)) best = { line: L, s, d };
  }
  return best;
}

export function nearestPiton(R, x, y, r, owner = null) {
  let best = null;
  let bd = r;
  for (const p of R.pitons.values()) {
    if (owner && p.owner !== owner) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

// lines that end at a piton
export const linesAt = (R, id) => R.lines.filter((l) => l.a === id || l.b === id);

// ---------- the public Post Lines ----------
export const postId = (line, i) => `${line.id}:${i}`;

export function setupPostLines(R) {
  for (const PL of POST_LINES) {
    PL.posts.forEach(([x, y], i) => addPiton(R, x, y, 'post', postId(PL, i)));
    for (let i = 0; i < PL.posts.length - 1; i++) {
      if (i === PL.broken && !R.fixed.has(PL.id)) continue;
      addLine(R, postId(PL, i), postId(PL, i + 1), 'post', `${PL.id}#${i}`);
    }
  }
}

export function fixPostLine(R, id) {
  const PL = POST_LINES.find((l) => l.id === id);
  if (!PL || R.fixed.has(id)) return false;
  R.fixed.add(id);
  addLine(R, postId(PL, PL.broken), postId(PL, PL.broken + 1), 'post', `${PL.id}#${PL.broken}`);
  return true;
}

// ---------- save / load your own pitons + lines ----------
export function saveRopes(R) {
  const pitons = [];
  for (const p of R.pitons.values()) if (p.owner === 'me') pitons.push([p.id, +p.x.toFixed(2), +p.y.toFixed(2)]);
  const lines = R.lines.filter((l) => l.owner === 'me').map((l) => [l.a, l.b]);
  return { pitons, lines, next: R.next, fixed: [...R.fixed] };
}

export function loadRopes(R, data) {
  if (!data) return;
  for (const id of data.fixed || []) fixPostLine(R, id);
  for (const [id, x, y] of data.pitons || []) addPiton(R, x, y, 'me', id);
  for (const [a, b] of data.lines || []) addLine(R, a, b, 'me');
  R.next = Math.max(R.next, data.next || 1);
}
