// =============================================================
//  HAZARDS — loose rock, rockfalls ("the Shedding") and gusts
// =============================================================
//  Loose rock: grab it and it shakes, then crumbles away (and comes
//  back a while later). Rockfalls: in the Shedding, rocks tumble down
//  the wall. A dusty trickle + a rumble warn you first. Gusts: windy
//  spots blow you sideways (hold on tight!).
//
//  DOM-free. Randomness comes from the rng you pass in, so tests can
//  repeat a run exactly.
// =============================================================

import { zoneWeights, ledgesIn } from './wall.js';

export const CRUMBLE = { cell: 0.8, shake: 0.75, back: 30 };
export const FALL = { warn: 1.25, g: 24, max: 26, r: 0.42 };

export function createHazards() {
  return {
    crumble: new Map(),
    rocks: [],
    spawnT: 2,
    gust: { phase: 'idle', t: 5, dir: 1, power: 0, force: 0 },
    events: [],
  };
}

const keyOf = (x, y) => Math.floor(x / CRUMBLE.cell) + ',' + Math.floor(y / CRUMBLE.cell);

export function touchLoose(H, x, y) {
  const k = keyOf(x, y);
  if (H.crumble.has(k)) return;
  const cx = (Math.floor(x / CRUMBLE.cell) + 0.5) * CRUMBLE.cell;
  const cy = (Math.floor(y / CRUMBLE.cell) + 0.5) * CRUMBLE.cell;
  H.crumble.set(k, { x: cx, y: cy, t: 0, gone: false });
  H.events.push({ type: 'shake', x: cx, y: cy });
}

export function isGone(H, x, y) {
  const c = H.crumble.get(keyOf(x, y));
  return !!(c && c.gone);
}

const ledgeTmp = [];

// how windy / crumbly it is where you are
export function windAt(x, y) {
  return Math.max(zoneWeights(x, y).wind, Math.min(1, Math.max(0, (y - 260) / 220)));
}

export function stepHazards(H, dt, p, rng) {
  // ---- loose rock ----
  for (const [k, c] of H.crumble) {
    c.t += dt;
    if (!c.gone && c.t > CRUMBLE.shake) {
      c.gone = true;
      H.events.push({ type: 'crumble', x: c.x, y: c.y });
    }
    if (c.gone && c.t > CRUMBLE.back) H.crumble.delete(k);
  }

  // ---- rockfalls (only in the Shedding) ----
  const shed = zoneWeights(p.x, p.y + 8).shed;
  if (shed > 0.05) {
    H.spawnT -= dt * shed;
    if (H.spawnT <= 0) {
      H.spawnT = 1.6 + rng() * 3;
      const x = p.x + (rng() * 2 - 1) * 11 + p.vx * 0.6;
      const r = FALL.r * (0.7 + rng() * 0.8);
      H.rocks.push({ x, y: p.y + 15, vx: 0, vy: 0, r, warn: FALL.warn, spin: rng() * 6, bounces: 0, id: Math.floor(rng() * 1e9) });
      H.events.push({ type: 'rockWarn', x, y: p.y + 15 });
    }
  }
  for (let i = H.rocks.length - 1; i >= 0; i--) {
    const k = H.rocks[i];
    if (k.warn > 0) {
      k.warn -= dt;
      continue;
    }
    const oy = k.y;
    k.vy = Math.max(-FALL.max, k.vy - FALL.g * dt);
    k.x += k.vx * dt;
    k.y += k.vy * dt;
    k.spin += dt * (3 + Math.abs(k.vx));
    // bounce off ledges
    if (k.vy < 0) {
      for (const L of ledgesIn(k.x - 0.2, k.y - 0.2, k.x + 0.2, oy + 0.2, ledgeTmp)) {
        if (k.x > L.x0 && k.x < L.x1 && oy - k.r >= L.y && k.y - k.r < L.y) {
          k.y = L.y + k.r;
          k.vy = 5 + rng() * 3;
          k.vx = (rng() < 0.5 ? -1 : 1) * (1.5 + rng() * 2.5);
          k.bounces++;
          H.events.push({ type: 'rockBounce', x: k.x, y: L.y });
          break;
        }
      }
    }
    // hit the climber?
    if (!k.hit && Math.hypot(k.x - p.x, k.y - (p.y + 0.15)) < k.r + 0.42) {
      k.hit = true;
      H.events.push({ type: 'rockHit', x: k.x, y: k.y, dir: p.x >= k.x ? 1 : -1 });
    }
    if (k.y < p.y - 40 || k.bounces > 3) {
      if (k.bounces > 3) H.events.push({ type: 'rockBreak', x: k.x, y: k.y });
      H.rocks.splice(i, 1);
    }
  }

  // ---- gusts ----
  const G = H.gust;
  const w = windAt(p.x, p.y);
  G.t -= dt;
  if (G.phase === 'idle') {
    G.force = 0;
    if (w > 0.05 && G.t <= 0) {
      G.phase = 'warn';
      G.t = 1.3;
      G.dir = rng() < 0.5 ? -1 : 1;
      G.power = w;
      H.events.push({ type: 'gustWarn', dir: G.dir, power: w });
    } else if (w <= 0.05) G.t = Math.max(G.t, 3);
  } else if (G.phase === 'warn') {
    if (G.t <= 0) {
      G.phase = 'blow';
      G.t = 2.6;
      H.events.push({ type: 'gust', dir: G.dir, power: G.power });
    }
  } else {
    const k = Math.min(1, (2.6 - G.t) * 3, G.t * 2);
    G.force = G.dir * G.power * Math.max(0, k);
    if (G.t <= 0) {
      G.phase = 'idle';
      G.force = 0;
      G.t = (5 + rng() * 6) / Math.max(0.35, w);
    }
  }
}
