// =============================================================
//  PLAYER — how the climber moves (fixed 60 steps a second)
// =============================================================
//  States:
//    stand   on a ledge or deck: walk, jump, start climbing, climb down
//    climb   holding the rock: move any way the rock allows, uses grip
//    air     jumping / lunging / falling / gliding (rope can catch you)
//    hang    hanging on your rope: pump to swing, climb or lower the rope,
//            jump to let go and fling yourself
//    line    holding a fixed rope: slide along it, no grip used
//    mantle  pulling up onto a ledge
//    down    a hard landing (stumble or knocked flat for a moment)
//
//  p.x, p.y is the climber's hips. Feet are BODY.FOOT below, hands
//  BODY.HAND above (that's the point that must be on climbable rock).
//  Every number that changes the feel lives in TUNING.
//
//  DOM-free: tools/ bots run it in Node.
// =============================================================

import { ROCK, CLOUDSEA } from './wall.js';
import { touchLoose } from './hazards.js';
import { nearestLine, linePoint, linesAt } from './rope.js';

export const BODY = { FOOT: 0.5, HAND: 0.36, R: 0.26 };

export const TUNING = {
  g: 24, // gravity (m/s²)
  maxFall: 40,
  walk: 3.6,
  walkAcc: 32,
  jumpV: 8.2, // jump from a ledge (≈ 1.4 m)
  airMax: 4.8,
  airAcc: 12,
  coyote: 0.11, // jump just after walking off an edge
  jumpBuffer: 0.13, // jump pressed just before landing still counts

  climbUp: 2.0,
  climbSide: 2.3,
  climbDown: 2.8,
  crackMul: 1.4, // cracks are quick
  ladderMul: 1.6,

  drainIdle: 2.0, // grip used per second just hanging on
  drainMove: 5.0, // ...and while moving
  crackDrain: 0.5,
  mossDrain: 2.4, // wet moss eats grip
  glovesMoss: 1.3, // ...less with Gecko Gloves
  heavyDrain: 1.4, // carrying a heavy parcel
  regenStand: 45, // grip back per second on a ledge
  regenHang: 9, // ...hanging on your rope (rest your fingers!)
  regenLine: 6,

  lungeUp: 7.4,
  lungeSide: 6.2,
  lungeSideUp: 4.8,
  lungeCost: 8,
  bootsMul: 1.18, // Spring Boots

  catchSpeed: 8.5, // fall slower than this and you can grab the rock
  glovesCatch: 12,
  catchCost: 4, // grip used to catch yourself (+ speed × 1.5)
  grabCd: 0.16, // after a lunge, can't re-grab for a moment

  ropeSlack: 0.6,
  pump: 5.8, // swing pumping
  ropeClimb: 1.7,
  ropeLower: 2.8,
  ropeMin: 1.0,

  lineSpeed: 3.6,
  lineSlide: 1.5, // extra speed sliding down steep lines

  glideFall: 2.0, // Wingcloak
  glideSpeed: 7.5,

  stumble: 14, // landing speed for a stumble
  ko: 21, // ...for getting knocked flat
  fragile: 12.5, // fragile parcels break on landings harder than this
  ropeFragile: 18,
  fallOut: 64, // fall further than this with no rope = the updraft moths come
};

const T = TUNING;
const { FOOT, HAND } = BODY;

export function baseStats() {
  return { gripMax: 100, ropeMax: 12, rack: 3, satchel: 2, gloves: false, boots: false, cloak: false };
}

export function createPlayer(x, y, stats = baseStats()) {
  return {
    x, y, vx: 0, vy: 0,
    px: x, py: y, // last step (for drawing between steps)
    offX: 0, offY: 0, // eased offsets so snaps don't pop on screen
    state: 'air', stateT: 0, t: 0,
    ledge: null,
    grip: stats.gripMax,
    st: stats,
    facing: 1,
    moving: 0,
    holdType: ROCK.ROUGH,
    coyote: 0, jumpBuf: 0,
    grabCd: 0, lineCd: 0,
    dropLedge: null, dropT: 0,
    downHold: 0, downT: 0, downKind: '',
    fallTop: y,
    clip: null, ropeL: 0, taut: false,
    line: null, lineS: 0, lineV: 0,
    mantle: null,
    gliding: false,
    heavy: false,
    slipWarned: false,
    events: [],
  };
}

const ev = (p, type, extra) => p.events.push(extra ? { type, ...extra } : { type });

function setState(p, s) {
  if (p.state === s) return;
  p.state = s;
  p.stateT = 0;
  if (s !== 'air') p.gliding = false;
}

// keep the drawn position smooth when we snap
function eased(p, ox, oy) {
  p.offX += ox - p.x;
  p.offY += oy - p.y;
}

const approach = (v, t, d) => (v < t ? Math.min(v + d, t) : Math.max(v - d, t));

const scratch = [];

// a ledge the feet cross while moving down from y0 to y1
function ledgeCross(W, x, y0, y1, ignore) {
  const ls = W.ledges(x - 0.6, y1 - 0.1, x + 0.6, y0 + 0.1, scratch);
  let best = null;
  for (const L of ls) {
    if (L === ignore) continue;
    if (x < L.x0 + 0.04 || x > L.x1 - 0.04) continue;
    if (L.y <= y0 + 0.001 && L.y >= y1 && (!best || L.y > best.y)) best = L;
  }
  return best;
}

function pitonOf(p, W) {
  if (!p.clip) return null;
  const pt = W.R.pitons.get(p.clip);
  if (!pt) p.clip = null;
  return pt;
}

// your rope can't stretch: keep a point within reach of the piton
function ropeOk(p, W, x, y) {
  const pt = pitonOf(p, W);
  if (!pt) return true;
  return Math.hypot(x - pt.x, y - pt.y) <= p.st.ropeMax + 1e-6;
}

// start falling / jumping
function toAir(p, W) {
  setState(p, 'air');
  p.ledge = null;
  p.fallTop = p.y;
  const pt = pitonOf(p, W);
  if (pt) p.ropeL = Math.min(p.st.ropeMax, Math.hypot(p.x - pt.x, p.y - pt.y) + T.ropeSlack);
}

function standOn(p, L, impact) {
  setState(p, 'stand');
  p.ledge = L;
  p.y = L.y + FOOT;
  p.vy = 0;
  p.gliding = false;
  if (impact > T.ko) {
    setState(p, 'down');
    p.downT = 1.6;
    p.downKind = 'ko';
    p.vx = 0;
    ev(p, 'ko', { impact });
  } else if (impact > T.stumble) {
    setState(p, 'down');
    p.downT = 0.45;
    p.downKind = 'stumble';
    p.vx *= 0.3;
    ev(p, 'stumble', { impact });
  } else ev(p, 'land', { impact });
  if (p.jumpBuf > 0 && p.state === 'stand') {
    p.jumpBuf = 0;
    jump(p);
  }
}

function jump(p) {
  p.vy = T.jumpV * (p.st.boots ? 1.08 : 1);
  setState(p, 'air');
  p.ledge = null;
  p.fallTop = p.y;
  p.grabCd = 0.22;
  ev(p, 'jump');
}

// can the climber grab the rock right now? (needs a direction or jump held, and not pressing down)
function wantsGrab(inp) {
  return inp.ay > -0.5 && (inp.ay > 0.3 || Math.abs(inp.ax) > 0.3 || inp.jump);
}

function tryGrabRock(p, inp, W) {
  if (p.grabCd > 0 || p.grip < 3 || !wantsGrab(inp)) return false;
  const t = W.hold(p.x, p.y + HAND);
  if (t <= 0) return false;
  const speed = Math.hypot(p.vx, p.vy);
  const limit = p.st.gloves ? T.glovesCatch : T.catchSpeed;
  if (speed > limit) {
    if (!p.slipWarned) ev(p, 'tooFast', { speed });
    p.slipWarned = true;
    return false;
  }
  setState(p, 'climb');
  p.grip -= T.catchCost + speed * 1.5;
  p.vx = p.vy = 0;
  p.holdType = t;
  ev(p, 'grab', { speed });
  return true;
}

export function grabLine(p, W) {
  return tryGrabLine(p, W, 1.1);
}

function tryGrabLine(p, W, r) {
  if (p.lineCd > 0) return false;
  const hit = nearestLine(W.R, p.x, p.y + HAND, r);
  if (!hit) return false;
  const ox = p.x;
  const oy = p.y;
  p.line = hit.line;
  p.lineS = hit.s;
  p.lineV = 0;
  p.clip = null; // you clip onto the fixed line instead
  setState(p, 'line');
  const pos = linePoint(hit.line, hit.s);
  p.x = pos.x;
  p.y = pos.y - HAND - 0.04;
  eased(p, ox, oy);
  p.vx = p.vy = 0;
  ev(p, 'grabLine');
  return true;
}

// =============================================================
export function stepPlayer(p, inp, W, dt) {
  p.px = p.x;
  p.py = p.y;
  p.t += dt;
  p.stateT += dt;
  if (p.grabCd > 0) p.grabCd -= dt;
  if (p.lineCd > 0) p.lineCd -= dt;
  if (p.dropT > 0) p.dropT -= dt;
  else p.dropLedge = null;
  if (p.jumpBuf > 0) p.jumpBuf -= dt;
  if (Math.abs(inp.ax) > 0.25) p.facing = Math.sign(inp.ax);
  // ease visual offsets back to zero
  const k = Math.exp(-12 * dt);
  p.offX *= k;
  p.offY *= k;

  switch (p.state) {
    case 'stand': standStep(p, inp, W, dt); break;
    case 'climb': climbStep(p, inp, W, dt); break;
    case 'air': airStep(p, inp, W, dt); break;
    case 'hang': hangStep(p, inp, W, dt); break;
    case 'line': lineStep(p, inp, W, dt); break;
    case 'mantle': mantleStep(p, dt); break;
    case 'down': downStep(p, dt); break;
    default: break; // 'frozen' (talking, resting...)
  }
  if (p.grip > p.st.gripMax) p.grip = p.st.gripMax;
  if (p.grip < 0) p.grip = 0;
  p.taut = p.state === 'hang';
}

// ---------- on a ledge ----------
function standStep(p, inp, W, dt) {
  const L = p.ledge;
  p.grip += T.regenStand * dt;
  p.slipWarned = false;
  p.vx = approach(p.vx, inp.ax * T.walk, T.walkAcc * dt);
  let nx = p.x + p.vx * dt;
  if (!ropeOk(p, W, nx, p.y)) {
    nx = p.x;
    p.vx = 0;
  }
  p.moving = Math.abs(p.vx) / T.walk;

  // jump / drop through
  if (inp.jumpP) {
    if (inp.ay < -0.5) {
      dropThrough(p, W, L);
      return;
    }
    jump(p);
    return;
  }

  // walked off the end?
  if (nx < L.x0 || nx > L.x1) {
    // another ledge right next to this one at the same height?
    const next = W.ledges(nx - 0.2, L.y - 0.35, nx + 0.2, L.y + 0.35, scratch).find((o) => o !== L && nx >= o.x0 && nx <= o.x1);
    if (next) {
      p.ledge = next;
      p.x = nx;
      const oy = p.y;
      p.y = next.y + FOOT;
      eased(p, p.x, oy);
    } else {
      p.x = nx;
      toAir(p, W);
      p.vy = 0;
      p.coyote = T.coyote;
      return;
    }
  } else p.x = nx;
  p.y = p.ledge.y + FOOT;

  // up: start climbing the rock above
  if (inp.ay > 0.6 && W.hold(p.x, p.y + HAND + 0.12) > 0 && ropeOk(p, W, p.x, p.y + 0.12)) {
    setState(p, 'climb');
    p.ledge = null;
    p.y += 0.12;
    p.vx = 0;
    ev(p, 'grab', { speed: 0 });
    return;
  }
  // down: climb down over the edge (or hop off if there's nothing to hold)
  if (inp.ay < -0.6) {
    p.downHold += dt;
    if (p.downHold > 0.14) {
      p.downHold = 0;
      const y = L.y - 0.32 - HAND;
      if (W.hold(p.x, y + HAND) > 0 && ropeOk(p, W, p.x, y)) {
        const ox = p.x;
        const oy = p.y;
        p.y = y;
        eased(p, ox, oy);
        setState(p, 'climb');
        p.ledge = null;
        ev(p, 'grab', { speed: 0 });
      } else dropThrough(p, W, L);
    }
  } else p.downHold = 0;
}

function dropThrough(p, W, L) {
  toAir(p, W);
  p.vy = -1;
  p.dropLedge = L;
  p.dropT = 0.3;
  p.grabCd = 0.25;
}

// ---------- on the rock ----------
function climbStep(p, inp, W, dt) {
  const here = W.hold(p.x, p.y + HAND);
  if (here <= 0) {
    // the rock crumbled (or a ladder ended)
    toAir(p, W);
    p.grabCd = 0.35;
    ev(p, 'slip', { why: 'gone' });
    return;
  }
  p.holdType = here;
  if (here === ROCK.LOOSE) touchLoose(W.H, p.x, p.y + HAND);

  let ax = inp.ax;
  let ay = inp.ay;
  const len = Math.hypot(ax, ay);
  if (len > 1) {
    ax /= len;
    ay /= len;
  }
  let mul = here === ROCK.CRACK ? T.crackMul : here === ROCK.LADDER ? T.ladderMul : 1;
  if (p.heavy) mul *= 0.85;
  const vx = ax * T.climbSide * mul;
  const vy = ay * (ay > 0 ? T.climbUp : T.climbDown) * mul;
  let nx = p.x + vx * dt;
  let ny = p.y + vy * dt;

  const ok = (x, y) => W.hold(x, y + HAND) > 0 && ropeOk(p, W, x, y);
  if (!ok(nx, ny)) {
    if (vx !== 0 && ok(nx, p.y)) ny = p.y;
    else if (vy !== 0 && ok(p.x, ny)) nx = p.x;
    else {
      nx = p.x;
      ny = p.y;
    }
  }
  const moved = Math.hypot(nx - p.x, ny - p.y) / dt;
  p.moving = Math.min(1, moved / 2);

  // climbing up into a ledge: pull up onto it
  if (ny > p.y || (vy > 0 && ny === p.y)) {
    const ls = W.ledges(nx - 0.6, p.y, nx + 0.6, p.y + 1.2, scratch);
    for (const L of ls) {
      if (nx < L.x0 + 0.1 || nx > L.x1 - 0.1) continue;
      if (L.y > p.y + 0.1 && L.y <= p.y + 0.78 && vy > 0) {
        const tx = Math.min(L.x1 - 0.25, Math.max(L.x0 + 0.25, nx));
        if (!ropeOk(p, W, tx, L.y + FOOT)) continue;
        setState(p, 'mantle');
        p.mantle = { x0: p.x, y0: p.y, x1: tx, y1: L.y + FOOT, t: 0, dur: 0.36, L };
        ev(p, 'mantle');
        return;
      }
    }
  }
  // climbing down onto a ledge: stand on it
  if (ny < p.y) {
    const L = ledgeCross(W, nx, p.y - FOOT, ny - FOOT, null);
    if (L) {
      p.x = nx;
      standOn(p, L, 0);
      return;
    }
  }
  p.x = nx;
  p.y = ny;

  // grip
  let drain = (p.moving > 0.1 ? T.drainMove : T.drainIdle);
  if (here === ROCK.CRACK) drain *= T.crackDrain;
  else if (here === ROCK.MOSS) drain *= p.st.gloves ? T.glovesMoss : T.mossDrain;
  else if (here === ROCK.LADDER) drain = 0;
  if (p.heavy) drain *= T.heavyDrain;
  if (W.gust()) drain *= 1 + 1.5 * Math.abs(W.gust());
  p.grip -= drain * dt;
  if (p.grip <= 0) {
    p.grip = 0;
    toAir(p, W);
    p.vy = -0.5;
    p.grabCd = 0.9;
    ev(p, 'slip', { why: 'grip' });
    return;
  }

  // jump: lunge (or let go if pressing down)
  if (inp.jumpP) {
    if (inp.ay < -0.5) {
      toAir(p, W);
      p.vy = -0.6;
      p.grabCd = 0.3;
      ev(p, 'letGo');
      return;
    }
    let dx = inp.ax;
    let dy = inp.ay;
    if (Math.hypot(dx, dy) < 0.3) {
      dx = 0;
      dy = 1;
    }
    const a = Math.atan2(dy, dx);
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const b = p.st.boots ? T.bootsMul : 1;
    // straight up = tall lunge; sideways = long, lower lunge
    p.vx = ux * T.lungeSide * b;
    p.vy = (uy >= 0 ? T.lungeSideUp + uy * (T.lungeUp - T.lungeSideUp) : T.lungeSideUp * 0.4 + uy * 2) * b;
    if (Math.abs(ux) < 0.2) p.vx = ux * 2;
    p.grip -= T.lungeCost;
    toAir(p, W);
    p.grabCd = T.grabCd;
    ev(p, 'lunge');
    return;
  }
  // use: grab a fixed line near your hands
  if (inp.useP && tryGrabLine(p, W, 1.0)) return;
}

// ---------- jumping / falling ----------
function airStep(p, inp, W, dt) {
  if (p.coyote > 0) p.coyote -= dt;
  if (inp.jumpP) {
    if (p.coyote > 0) {
      p.coyote = 0;
      jump(p);
      return;
    }
    p.jumpBuf = T.jumpBuffer;
  }
  p.vy = Math.max(-T.maxFall, p.vy - T.g * dt);
  // glide with the Wingcloak: hold jump while falling
  p.gliding = !!(p.st.cloak && inp.jump && p.vy < 0 && p.stateT > 0.15);
  if (p.gliding) {
    p.vy = approach(p.vy, -T.glideFall, 40 * dt);
    p.vx = approach(p.vx, inp.ax * T.glideSpeed, 9 * dt);
    p.fallTop = p.y; // a glide is never a "fall"
  } else if (Math.abs(inp.ax) > 0.1) p.vx = approach(p.vx, inp.ax * T.airMax, T.airAcc * dt);
  else p.vx = approach(p.vx, 0, 2.5 * dt);
  p.vx += W.gust() * 7 * dt;

  let nx = p.x + p.vx * dt;
  let ny = p.y + p.vy * dt;

  // land on a ledge
  if (p.vy <= 0) {
    const L = ledgeCross(W, nx, p.y - FOOT, ny - FOOT, p.dropLedge);
    if (L) {
      p.x = nx;
      standOn(p, L, -p.vy);
      return;
    }
  }

  // rope: take in slack as you climb past the piton, catch you when it runs out
  const pt = pitonOf(p, W);
  if (pt) {
    const d = Math.hypot(nx - pt.x, ny - pt.y);
    // (only while going up: a belayer can't take in rope during a fall)
    if (p.vy > 0 && d + T.ropeSlack < p.ropeL) p.ropeL = Math.max(T.ropeMin, d + T.ropeSlack);
    if (d > p.ropeL) {
      const ux = (nx - pt.x) / d;
      const uy = (ny - pt.y) / d;
      const fx = nx;
      const fy = ny;
      nx = pt.x + ux * p.ropeL;
      ny = pt.y + uy * p.ropeL;
      // a big correction (the rope was clipped while far away): ease it on screen
      if (d - p.ropeL > 0.25) {
        p.offX += fx - nx;
        p.offY += fy - ny;
      }
      const vr = p.vx * ux + p.vy * uy;
      if (vr > 0) {
        p.vx -= vr * ux;
        p.vy -= vr * uy;
      }
      p.x = nx;
      p.y = ny;
      setState(p, 'hang');
      p.gliding = false;
      if (vr > 3) ev(p, 'ropeCatch', { impact: vr });
      return;
    }
  }
  p.x = nx;
  p.y = ny;
  p.fallTop = Math.max(p.fallTop, p.y);

  // grab a fixed line or the rock
  if (wantsGrab(inp) && tryGrabLine(p, W, 0.5)) return;
  if (tryGrabRock(p, inp, W)) return;

  // fell too far (or into the Cloudsea)
  if ((!pt && p.fallTop - p.y > T.fallOut) || p.y < CLOUDSEA + 2) ev(p, 'out');
}

// ---------- hanging on your rope ----------
function hangStep(p, inp, W, dt) {
  const pt = pitonOf(p, W);
  if (!pt) {
    toAir(p, W);
    return;
  }
  p.grip += T.regenHang * dt;
  p.slipWarned = false;
  // reach for the rock
  if (inp.ay > 0.5 && p.grabCd <= 0 && p.grip > 3) {
    const t = W.hold(p.x, p.y + HAND);
    if (t > 0) {
      setState(p, 'climb');
      p.vx = p.vy = 0;
      p.holdType = t;
      ev(p, 'grab', { speed: 0 });
      return;
    }
  }
  // let go: fling!
  if (inp.jumpP) {
    p.clip = null;
    p.vx *= 1.12;
    p.vy = p.vy * 1.05 + 2;
    setState(p, 'air');
    p.fallTop = p.y;
    p.grabCd = 0.12;
    ev(p, 'fling');
    return;
  }
  p.vy -= T.g * dt;
  const dx = p.x - pt.x;
  const dy = p.y - pt.y;
  const d = Math.hypot(dx, dy) || 1e-6;
  const ux = dx / d;
  const uy = dy / d;
  // pump along the swing (stronger near the bottom, like a playground swing)
  const tx = -uy;
  const ty = ux;
  const pump = T.pump * (0.4 + 0.6 * Math.max(0, -uy));
  p.vx += tx * inp.ax * pump * dt;
  p.vy += ty * inp.ax * pump * dt;
  p.vx += W.gust() * 6 * dt;
  // climb up / lower down the rope
  if (inp.ay > 0.3) p.ropeL = Math.max(T.ropeMin, p.ropeL - T.ropeClimb * inp.ay * dt);
  else if (inp.ay < -0.3) p.ropeL = Math.min(p.st.ropeMax, p.ropeL - T.ropeLower * inp.ay * dt);
  const drag = 1 - 0.1 * dt;
  p.vx *= drag;
  p.vy *= drag;

  let nx = p.x + p.vx * dt;
  let ny = p.y + p.vy * dt;
  const nd = Math.hypot(nx - pt.x, ny - pt.y) || 1e-6;
  if (nd > p.ropeL) {
    const rx = (nx - pt.x) / nd;
    const ry = (ny - pt.y) / nd;
    nx = pt.x + rx * p.ropeL;
    ny = pt.y + ry * p.ropeL;
    const vr = p.vx * rx + p.vy * ry;
    if (vr > 0) {
      p.vx -= vr * rx;
      p.vy -= vr * ry;
    }
  }
  // land on a ledge
  if (ny < p.y) {
    const L = ledgeCross(W, nx, p.y - FOOT, ny - FOOT, p.dropLedge);
    if (L) {
      p.x = nx;
      standOn(p, L, Math.min(-p.vy, 8));
      return;
    }
  }
  p.x = nx;
  p.y = ny;
  p.moving = Math.min(1, Math.hypot(p.vx, p.vy) / 6);
  if (nd < p.ropeL - 0.3) {
    setState(p, 'air');
    p.fallTop = p.y;
  }
}

// ---------- on a fixed line ----------
const lp = { x: 0, y: 0 };
function lineStep(p, inp, W, dt) {
  let L = p.line;
  if (!L || !W.R.lines.includes(L)) {
    p.line = null;
    toAir(p, W);
    return;
  }
  p.grip += T.regenLine * dt;
  p.slipWarned = false;
  if (inp.jumpP) {
    const dirx = (L.bx - L.ax) / L.len;
    p.line = null;
    setState(p, 'air');
    p.fallTop = p.y;
    p.vx = inp.ax * 3 + p.lineV * dirx;
    p.vy = inp.ay < -0.5 ? -1 : 4.6;
    p.grabCd = 0.25;
    p.lineCd = 0.45;
    ev(p, inp.ay < -0.5 ? 'letGo' : 'jump');
    return;
  }
  const dirx = (L.bx - L.ax) / L.len;
  const diry = (L.by - L.ay) / L.len;
  let along = inp.ax * dirx + inp.ay * diry;
  // a mostly-vertical line: up/down is all that matters
  along = Math.max(-1, Math.min(1, along * 1.25));
  let speed = T.lineSpeed;
  if (along * diry < 0 && Math.abs(diry) > 0.3) speed *= 1 + T.lineSlide * Math.abs(diry);
  p.lineV = approach(p.lineV, along * speed, 16 * dt);
  let s = p.lineS + (p.lineV * dt) / L.len;
  if (s < 0 || s > 1) {
    // carry on to the next line tied to the same piton
    const end = s < 0 ? L.a : L.b;
    const mdx = Math.sign(p.lineV) * dirx;
    const mdy = Math.sign(p.lineV) * diry;
    let best = null;
    let bestDot = 0.3;
    for (const o of linesAt(W.R, end)) {
      if (o === L) continue;
      const fromA = o.a === end;
      const odx = ((o.bx - o.ax) / o.len) * (fromA ? 1 : -1);
      const ody = ((o.by - o.ay) / o.len) * (fromA ? 1 : -1);
      const dot = odx * mdx + ody * mdy;
      if (dot > bestDot) {
        bestDot = dot;
        best = o;
      }
    }
    if (best) {
      const over = Math.abs(s < 0 ? s : s - 1) * L.len;
      const fromA = best.a === end;
      const dirSign = fromA ? 1 : -1;
      p.line = L = best;
      s = fromA ? over / best.len : 1 - over / best.len;
      p.lineV = Math.abs(p.lineV) * dirSign;
    } else {
      s = s < 0 ? 0 : 1;
      // pushing past the end: let go (drop onto the deck / rock below)
      if (Math.abs(along) > 0.5) {
        p.line = null;
        setState(p, 'air');
        p.fallTop = p.y;
        p.vx = p.lineV * dirx * 0.5;
        p.vy = 0;
        p.lineCd = 0.6;
        p.grabCd = 0.2;
        p.lineV = 0;
        return;
      }
      p.lineV = 0;
    }
  }
  p.lineS = s;
  linePoint(L, s, lp);
  const ny = lp.y - HAND - 0.04;
  // step down onto a ledge you're sliding over
  if (ny < p.y && p.lineV !== 0) {
    const Ld = ledgeCross(W, lp.x, p.y - FOOT, ny - FOOT, null);
    if (Ld) {
      p.line = null;
      p.lineCd = 0.6;
      p.x = lp.x;
      standOn(p, Ld, 0);
      return;
    }
  }
  p.x = lp.x;
  p.y = ny;
  p.moving = Math.min(1, Math.abs(p.lineV) / T.lineSpeed);
}

// ---------- pulling up onto a ledge ----------
function mantleStep(p, dt) {
  const m = p.mantle;
  m.t += dt;
  const k = Math.min(1, m.t / m.dur);
  const e = k * k * (3 - 2 * k);
  // up first, then over
  const ky = Math.min(1, e * 1.4);
  p.x = m.x0 + (m.x1 - m.x0) * e;
  p.y = m.y0 + (m.y1 - m.y0) * ky;
  if (k >= 1) {
    p.mantle = null;
    standOn(p, m.L, 0);
  }
}

function downStep(p, dt) {
  p.downT -= dt;
  p.vx = approach(p.vx, 0, 10 * dt);
  p.grip += T.regenStand * 0.5 * dt;
  if (p.ledge) {
    const nx = p.x + p.vx * dt;
    if (nx > p.ledge.x0 && nx < p.ledge.x1) p.x = nx;
  }
  if (p.downT <= 0) setState(p, 'stand');
}

// knocked off by a falling rock
export function knock(p, W, dir) {
  if (p.state === 'down' || p.state === 'frozen') return;
  p.line = null;
  p.mantle = null;
  toAir(p, W);
  p.vx = dir * 3;
  p.vy = 0.5;
  p.grabCd = 0.55;
  p.lineCd = 0.5;
  ev(p, 'knocked');
}

// put the climber somewhere (respawn, teleport)
export function placeOn(p, W, x, y) {
  p.x = p.px = x;
  p.y = p.py = y + FOOT;
  p.vx = p.vy = 0;
  p.offX = p.offY = 0;
  p.line = null;
  p.mantle = null;
  const L = W.ledges(x - 0.3, y - 0.3, x + 0.3, y + 0.3, []).find((l) => x >= l.x0 && x <= l.x1 && Math.abs(l.y - y) < 0.3);
  if (L) {
    p.ledge = L;
    p.y = L.y + FOOT;
    setState(p, 'stand');
  } else {
    setState(p, W.hold(x, p.y + HAND) > 0 ? 'climb' : 'air');
    p.fallTop = p.y;
  }
  p.grip = p.st.gripMax;
}
