// =============================================================
//  ACTIONS — pitons: hammer one in, clip, unclip, pick it back up
// =============================================================
//  F  = hammer a piton in where your hands are. You clip onto it.
//       If you were clipped to another piton, a FIXED LINE is tied
//       between them (it stays on the wall forever = your own route).
//  R  = unclip (climb free).
//  E  = clip onto a piton you're next to.
//  hold E = pull your piton back out (its lines come down too).
//
//  DOM-free.
// =============================================================

import { ROCK } from './wall.js';
import { addPiton, addLine, removePiton, myPitons, linesAt, nearestPiton } from './rope.js';
import { BODY } from './player.js';

export const PITON = { reach: 0.62, gap: 0.45, near: 1.0, hold: 0.55 };

export const pitonsLeft = (p, W) => p.st.rack - myPitons(W.R);

// where a new piton would go (beside your hands)
export function pitonSpot(p, out = { x: 0, y: 0 }) {
  out.x = p.x + p.facing * 0.12;
  out.y = p.y + (p.state === 'stand' ? PITON.reach : BODY.HAND + 0.1);
  return out;
}

const tmp = { x: 0, y: 0 };

// can a piton go in here? -> '' (yes) or the reason it can't
export function pitonBlock(p, W) {
  if (!['climb', 'stand', 'hang'].includes(p.state)) return 'busy';
  if (pitonsLeft(p, W) <= 0) return 'empty';
  const s = pitonSpot(p, tmp);
  const t = W.hold(s.x, s.y);
  if (t === ROCK.LADDER) return 'ladder';
  if (t <= 0) return 'rock';
  if (t === ROCK.LOOSE) return 'loose';
  if (nearestPiton(W.R, s.x, s.y, PITON.gap)) return 'close';
  return '';
}

export function placePiton(p, W) {
  const why = pitonBlock(p, W);
  if (why) return { ok: false, why };
  const s = pitonSpot(p, tmp);
  const prev = p.clip && W.R.pitons.get(p.clip);
  const id = addPiton(W.R, s.x, s.y, 'me');
  let line = null;
  if (prev) line = addLine(W.R, prev.id, id, 'me');
  p.clip = id;
  p.ropeL = Math.min(p.st.ropeMax, Math.hypot(p.x - s.x, p.y - s.y) + 0.6);
  return { ok: true, id, line, x: s.x, y: s.y };
}

export function unclip(p) {
  if (!p.clip) return false;
  p.clip = null;
  if (p.state === 'hang') {
    p.state = 'air';
    p.stateT = 0;
    p.fallTop = p.y;
  }
  return true;
}

// the piton next to your hands (any owner)
export function pitonNear(p, W) {
  return nearestPiton(W.R, p.x, p.y + BODY.HAND, PITON.near);
}

export function clipTo(p, W, id) {
  const pt = W.R.pitons.get(id);
  if (!pt) return false;
  const d = Math.hypot(p.x - pt.x, p.y - pt.y);
  if (d > p.st.ropeMax) return false;
  p.clip = id;
  p.ropeL = Math.min(p.st.ropeMax, d + 0.6);
  return true;
}

// pull your own piton out (returns how many of your lines came down)
export function pickUpPiton(p, W, id) {
  const pt = W.R.pitons.get(id);
  if (!pt || pt.owner !== 'me') return -1;
  const lines = linesAt(W.R, id);
  if (p.line && lines.includes(p.line)) {
    p.line = null;
    p.state = 'air';
    p.stateT = 0;
    p.fallTop = p.y;
  }
  if (p.clip === id) unclip(p);
  removePiton(W.R, id);
  return lines.length;
}
