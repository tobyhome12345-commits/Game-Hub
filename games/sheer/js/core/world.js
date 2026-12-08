// =============================================================
//  WORLD — everything the climber can touch, in one place
// =============================================================
//  W.hold(x, y)     what you can grab at a point (ROCK.* type, or NONE)
//  W.ledges(...)    decks + natural ledges in a box
//  W.R              ropes (pitons + fixed lines)
//  W.H              hazards (loose rock, rockfalls, gusts)
//
//  DOM-free.
// =============================================================

import { ROCK, CLOUDSEA, rockAt, ladderAt, ledgesIn } from './wall.js';
import { HOUSES, LAMP } from './places.js';
import { createRopes, setupPostLines } from './rope.js';
import { createHazards, isGone } from './hazards.js';

// houses (and the lamp tower) are bolted on the wall: you can't climb through them
const BLOCKS = HOUSES.map((h) => ({ x0: h.x - h.w / 2 - 0.15, x1: h.x + h.w / 2 + 0.15, y0: h.y + 0.15, y1: h.y + h.h + 0.9 }));
BLOCKS.push({ x0: LAMP.x - 2.3, x1: LAMP.x + 2.3, y0: LAMP.y + 0.2, y1: LAMP.top + 0.6 });

export function blockedAt(x, y) {
  for (const b of BLOCKS) if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) return true;
  return false;
}

export function createWorld() {
  const R = createRopes();
  setupPostLines(R);
  const H = createHazards();
  const W = {
    R,
    H,
    hold(x, y) {
      if (y < CLOUDSEA) return ROCK.NONE;
      if (ladderAt(x, y)) return ROCK.LADDER;
      if (blockedAt(x, y)) return ROCK.NONE;
      const t = rockAt(x, y);
      if (t <= 0) return ROCK.NONE;
      if (t === ROCK.LOOSE && isGone(H, x, y)) return ROCK.NONE;
      return t;
    },
    extra: [], // decks you add yourself (the Portaledge)
    ledges(x0, y0, x1, y1, out) {
      ledgesIn(x0, y0, x1, y1, out);
      for (const L of W.extra) if (L.x1 > x0 && L.x0 < x1 && L.y >= y0 && L.y <= y1) out.push(L);
      return out;
    },
    gust() {
      return H.gust.force;
    },
  };
  return W;
}
