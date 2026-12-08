// =============================================================
//  HERO — the runner's animation (turns player state into a pose)
// =============================================================
//  Climbing: hands and feet grip real spots on the rock and step in
//  diagonal pairs (left hand + right foot, then right hand + left
//  foot), like a real climber. You see the runner's back (and the post
//  satchel) while they face the wall.
//  On ledges: walk cycle, idle breathing, turning to face you.
//  Air: tuck on the way up, flail on the way down, spread the Wingcloak.
//  Rope / fixed line: hands on the rope, legs dangling and swinging.
//  Scarf tails swing on springs. Blinks.
// =============================================================

import { BODY } from '../core/player.js';
import { linePoint } from '../core/rope.js';
import { drawFolk } from './folk.js';

export const HERO_LOOK = {
  body: '#2f8f9d',
  skin: '#f1c9a5',
  hat: 'hood',
  hood: '#f2b84b',
  hair: '#5b3b28',
  scarf: '#d9483b',
  pants: '#3b4256',
  boots: '#6b4430',
  cloak: '#6e4fa3',
};

const REST = [
  [-0.21, 0.6],
  [0.21, 0.6],
  [-0.15, -0.45],
  [0.15, -0.45],
];
const ROOT = [
  [-0.15, 0.31],
  [0.15, 0.31],
  [-0.09, -0.03],
  [0.09, -0.03],
];
const REACH = [0.43, 0.43, 0.52, 0.52];

const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

export function createHeroAnim() {
  const limbs = [];
  for (let i = 0; i < 4; i++) limbs.push({ x: 0, y: 0, fx: 0, fy: 0, tx: 0, ty: 0, t: 1, dur: 0.12 });
  return {
    limbs,
    pose: {
      x: 0, y: 0, lean: 0, facing: 0.6, view: 'front',
      hands: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
      feet: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
      blink: 0, mouth: 'smile', eyeX: 0, eyeY: 0, scale: 1, satchel: true, scarf: [], cloak: 0, headX: 0, headY: 0,
    },
    state: '',
    walk: 0,
    idleT: 0,
    blinkT: 2,
    blinkK: 0,
    facing: 0.6,
    lean: 0,
    cloak: 0,
    vx: 0,
    vy: 0,
    lx: 0,
    ly: 0,
    scarf: [
      { x: 0, y: 0, ox: 0, oy: 0 },
      { x: 0, y: 0, ox: 0, oy: 0 },
      { x: 0, y: 0, ox: 0, oy: 0 },
    ],
    events: [],
    init: false,
  };
}

function holdSpot(W, x, y, out) {
  if (W.hold(x, y) > 0) {
    out[0] = x;
    out[1] = y;
    return;
  }
  for (const r of [0.08, 0.16, 0.24]) {
    for (let a = 0; a < 8; a++) {
      const ax = x + Math.cos((a / 8) * Math.PI * 2) * r;
      const ay = y + Math.sin((a / 8) * Math.PI * 2) * r;
      if (W.hold(ax, ay) > 0) {
        out[0] = ax;
        out[1] = ay;
        return;
      }
    }
  }
  out[0] = x;
  out[1] = y;
}

const spot = [0, 0];

// x, y = where to draw the hips this frame (already smoothed)
export function updateHero(A, p, W, dt, x, y, gust = 0) {
  const P = A.pose;
  if (!A.init) {
    A.init = true;
    A.lx = x;
    A.ly = y;
    for (let i = 0; i < 4; i++) {
      A.limbs[i].x = x + REST[i][0];
      A.limbs[i].y = y + REST[i][1];
    }
    for (const s of A.scarf) {
      s.x = s.ox = x;
      s.y = s.oy = y + 0.3;
    }
  }
  // drawn velocity (smoothed)
  const ivx = (x - A.lx) / Math.max(dt, 1e-3);
  const ivy = (y - A.ly) / Math.max(dt, 1e-3);
  A.lx = x;
  A.ly = y;
  const k = 1 - Math.exp(-dt * 14);
  A.vx += (Math.max(-20, Math.min(20, ivx)) - A.vx) * k;
  A.vy += (Math.max(-40, Math.min(40, ivy)) - A.vy) * k;
  const st = p.state;
  const changed = st !== A.state;
  if (changed) {
    A.prevState = A.state;
    A.state = st;
    A.stateT = 0;
  }
  A.stateT = (A.stateT || 0) + dt;
  A.events.length = 0;

  // blink
  A.blinkT -= dt;
  if (A.blinkT < 0) {
    A.blinkK = 1;
    A.blinkT = 2 + Math.random() * 3.5;
  }
  A.blinkK = Math.max(0, A.blinkK - dt * 8);
  P.blink = A.blinkK > 0 ? 1 : 0;

  P.x = x;
  P.y = y;
  P.cloak = 0;
  P.headX = 0;
  P.headY = 0;
  P.eyeY = 0;
  let targetLean = 0;
  let targetFacing = A.facing;
  const t = performance.now() / 1000;

  if (st === 'climb') {
    P.view = 'back';
    // limb stepping in diagonal pairs
    const lead = 0.17;
    const ideal = (i) => [x + REST[i][0] + A.vx * lead, y + REST[i][1] + A.vy * lead];
    const stepping = (i) => A.limbs[i].t < 1;
    if (changed) {
      // reach for holds from wherever the limbs were
      for (let i = 0; i < 4; i++) startStep(A, W, i, ideal(i), 0.16);
    }
    const speed = Math.hypot(A.vx, A.vy);
    const dur = Math.max(0.09, 0.16 - speed * 0.025);
    for (const [a, b] of [
      [0, 3],
      [1, 2],
    ]) {
      const other = a === 0 ? [1, 2] : [0, 3];
      if (stepping(a) || stepping(b) || stepping(other[0]) || stepping(other[1])) continue;
      const ia = ideal(a);
      const ib = ideal(b);
      const need = Math.max(Math.hypot(A.limbs[a].x - ia[0], A.limbs[a].y - ia[1]), Math.hypot(A.limbs[b].x - ib[0], A.limbs[b].y - ib[1]));
      if (need > 0.22) {
        startStep(A, W, a, ia, dur);
        startStep(A, W, b, ib, dur);
        // the pair furthest behind goes first next time
      }
    }
    // never over-reach: snap a limb that's way out
    for (let i = 0; i < 4; i++) {
      const L = A.limbs[i];
      const rx = x + ROOT[i][0];
      const ry = y + ROOT[i][1];
      if (!stepping(i) && Math.hypot(L.x - rx, L.y - ry) > REACH[i] + 0.25) startStep(A, W, i, ideal(i), 0.08);
    }
    stepLimbs(A, dt);
    P.hands[0].x = A.limbs[0].x;
    P.hands[0].y = A.limbs[0].y;
    P.hands[1].x = A.limbs[1].x;
    P.hands[1].y = A.limbs[1].y;
    P.feet[0].x = A.limbs[2].x;
    P.feet[0].y = A.limbs[2].y;
    P.feet[1].x = A.limbs[3].x;
    P.feet[1].y = A.limbs[3].y;
    targetLean = Math.max(-0.25, Math.min(0.25, A.vx * 0.06));
    P.headX = Math.max(-0.05, Math.min(0.05, A.vx * 0.02));
    P.mouth = p.grip < p.st.gripMax * 0.3 ? 'grit' : 'flat';
  } else if (st === 'hang' || st === 'line') {
    P.view = 'back';
    let ux = 0;
    let uy = 1;
    let hx0;
    let hy0;
    let hx1;
    let hy1;
    if (st === 'hang' && p.clip && W.R.pitons.get(p.clip)) {
      const pt = W.R.pitons.get(p.clip);
      const d = Math.hypot(pt.x - x, pt.y - y) || 1;
      ux = (pt.x - x) / d;
      uy = (pt.y - y) / d;
      hx0 = x + ux * 0.6 - uy * 0.02;
      hy0 = y + uy * 0.6 + ux * 0.02;
      hx1 = x + ux * 0.76 + uy * 0.02;
      hy1 = y + uy * 0.76 - ux * 0.02;
    } else if (p.line) {
      const L = p.line;
      const a = linePoint(L, Math.max(0, p.lineS - 0.12 / L.len));
      const b = linePoint(L, Math.min(1, p.lineS + 0.12 / L.len));
      hx0 = a.x;
      hy0 = a.y;
      hx1 = b.x;
      hy1 = b.y;
      if (hx0 > hx1) [hx0, hy0, hx1, hy1] = [hx1, hy1, hx0, hy0];
      const mx = (hx0 + hx1) / 2;
      const my = (hy0 + hy1) / 2;
      const d = Math.hypot(mx - x, my - y) || 1;
      ux = (mx - x) / d;
      uy = (my - y) / d;
    } else {
      hx0 = x - 0.1;
      hy0 = y + 0.7;
      hx1 = x + 0.1;
      hy1 = y + 0.7;
    }
    P.hands[0].x = hx0;
    P.hands[0].y = hy0;
    P.hands[1].x = hx1;
    P.hands[1].y = hy1;
    targetLean = Math.atan2(ux, uy) * 0.85;
    // legs dangle and trail the swing
    const lagx = -A.vx * 0.05;
    const kick = Math.sin(t * 3.2) * 0.04;
    P.feet[0].x = x - ux * 0.46 - 0.1 + lagx + kick;
    P.feet[0].y = y - uy * 0.46;
    P.feet[1].x = x - ux * 0.46 + 0.1 + lagx - kick;
    P.feet[1].y = y - uy * 0.44;
    P.mouth = 'flat';
    resetLimbs(A, P);
  } else if (st === 'mantle') {
    P.view = 'back';
    const m = p.mantle;
    const ly = m ? m.L.y : y + 0.5;
    P.hands[0].x = x - 0.22;
    P.hands[0].y = ly + 0.04;
    P.hands[1].x = x + 0.22;
    P.hands[1].y = ly + 0.04;
    const kk = m ? Math.min(1, m.t / m.dur) : 1;
    P.feet[0].x = x - 0.16;
    P.feet[0].y = Math.max(ly, y - 0.45 + kk * 0.2);
    P.feet[1].x = x + 0.16;
    P.feet[1].y = Math.max(ly, y - 0.42 + Math.sin(kk * 9) * 0.06);
    targetLean = 0;
    resetLimbs(A, P);
  } else if (st === 'air') {
    P.view = 'front';
    const up = A.vy > 0.5;
    const flail = Math.sin(t * 15);
    if (p.gliding) {
      A.cloak = Math.min(1, A.cloak + dt * 6);
      P.hands[0].x = x - 0.56;
      P.hands[0].y = y + 0.36;
      P.hands[1].x = x + 0.56;
      P.hands[1].y = y + 0.36;
      P.feet[0].x = x - 0.07 - A.vx * 0.03;
      P.feet[0].y = y - 0.48;
      P.feet[1].x = x + 0.07 - A.vx * 0.03;
      P.feet[1].y = y - 0.47;
      targetLean = A.vx * 0.05;
      P.mouth = 'smile';
    } else if (up) {
      P.hands[0].x = x - 0.24;
      P.hands[0].y = y + 0.78;
      P.hands[1].x = x + 0.24;
      P.hands[1].y = y + 0.78;
      P.feet[0].x = x - 0.13;
      P.feet[0].y = y - 0.3;
      P.feet[1].x = x + 0.13;
      P.feet[1].y = y - 0.34;
      targetLean = A.vx * 0.04;
      P.mouth = 'open';
    } else {
      const fast = Math.min(1, -A.vy / 14);
      P.hands[0].x = x - 0.34;
      P.hands[0].y = y + 0.52 + flail * 0.1 * fast;
      P.hands[1].x = x + 0.34;
      P.hands[1].y = y + 0.52 - flail * 0.1 * fast;
      P.feet[0].x = x - 0.16 + flail * 0.05 * fast;
      P.feet[0].y = y - 0.44;
      P.feet[1].x = x + 0.16 - flail * 0.05 * fast;
      P.feet[1].y = y - 0.46;
      targetLean = A.vx * 0.03;
      P.mouth = fast > 0.4 ? 'o' : 'open';
    }
    if (Math.abs(A.vx) > 0.5) targetFacing = Math.sign(A.vx) * 0.7;
    resetLimbs(A, P);
  } else if (st === 'down') {
    P.view = 'front';
    const ko = p.downKind === 'ko';
    const gy = y - BODY.FOOT;
    if (ko) {
      // flat on the ledge
      const side = A.facing >= 0 ? 1 : -1;
      P.y = gy + 0.17;
      targetLean = side * 1.5;
      P.hands[0].x = x + side * 0.55;
      P.hands[0].y = gy + 0.05;
      P.hands[1].x = x + side * 0.2;
      P.hands[1].y = gy + 0.04;
      P.feet[0].x = x - side * 0.5;
      P.feet[0].y = gy + 0.05;
      P.feet[1].x = x - side * 0.48;
      P.feet[1].y = gy + 0.12;
      P.blink = 1;
      P.mouth = 'flat';
    } else {
      P.y = y - 0.12;
      P.hands[0].x = x - 0.16;
      P.hands[0].y = gy + 0.32;
      P.hands[1].x = x + 0.16;
      P.hands[1].y = gy + 0.32;
      P.feet[0].x = x - 0.14;
      P.feet[0].y = gy + 0.02;
      P.feet[1].x = x + 0.14;
      P.feet[1].y = gy + 0.02;
      targetLean = (A.facing >= 0 ? 1 : -1) * 0.3;
      P.mouth = 'o';
    }
    resetLimbs(A, P);
  } else {
    // standing / walking on a ledge (also 'frozen' while talking)
    P.view = 'front';
    const gy = y - BODY.FOOT;
    const spd = Math.abs(A.vx);
    const move = Math.min(1, spd / 3);
    const step0 = Math.floor(A.walk / Math.PI);
    A.walk += spd * dt * 6.2;
    const ph = A.walk;
    if (spd > 0.6 && Math.floor(A.walk / Math.PI) !== step0) A.events.push({ type: 'step' });
    if (spd > 0.3) {
      targetFacing = Math.sign(A.vx) * 0.75;
      A.idleT = 0;
    } else {
      A.idleT += dt;
      if (A.idleT > 2.5 && st !== 'frozen') targetFacing = A.facing * 0.2;
    }
    const fs = targetFacing >= 0 ? 1 : -1;
    for (let i = 0; i < 2; i++) {
      const o = i === 0 ? Math.PI : 0;
      const sw = Math.sin(ph + o);
      P.feet[i].x = x + (i === 0 ? -0.09 : 0.09) + sw * 0.2 * move * fs;
      P.feet[i].y = gy + Math.max(0, Math.cos(ph + o)) * 0.1 * move;
      P.hands[i].x = x + (i === 0 ? -0.27 : 0.27) - sw * 0.16 * move * fs;
      P.hands[i].y = y + 0.04 + Math.abs(sw) * 0.04 * move;
    }
    const bob = Math.abs(Math.cos(ph)) * 0.035 * move + Math.sin(t * 2.1) * 0.008;
    P.y = y - 0.02 + bob;
    targetLean = A.vx * 0.035;
    P.mouth = 'smile';
    if (st === 'frozen') targetFacing = A.talkFacing ?? targetFacing;
    resetLimbs(A, P);
  }

  A.facing += (targetFacing - A.facing) * (1 - Math.exp(-dt * 10));
  P.facing = A.facing;
  A.lean += (targetLean - A.lean) * (1 - Math.exp(-dt * (st === 'down' ? 6 : 12)));
  P.lean = A.lean;
  if (!p.gliding) A.cloak = Math.max(0, A.cloak - dt * 5);
  P.cloak = p.st.cloak ? A.cloak : 0;
  P.eyeX = Math.max(-1, Math.min(1, A.vx * 0.3));

  // ---- scarf tails (springy) ----
  const nx = P.x + Math.sin(P.lean) * 0.39;
  const ny = P.y + Math.cos(P.lean) * 0.39;
  let px = nx;
  let py = ny;
  const segs = A.scarf;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const vx = (s.x - s.ox) * 0.9;
    const vy = (s.y - s.oy) * 0.9;
    s.ox = s.x;
    s.oy = s.y;
    s.x += vx + (gust * 2.2 - A.vx * 0.012) * dt * 3;
    s.y += vy - 3.5 * dt * dt;
    // keep the segment length
    const dx = s.x - px;
    const dy = s.y - py;
    const d = Math.hypot(dx, dy) || 1e-6;
    const len = 0.13;
    s.x = px + (dx / d) * len;
    s.y = py + (dy / d) * len;
    if (Math.hypot(s.x - nx, s.y - ny) > 1) {
      s.x = s.ox = nx;
      s.y = s.oy = ny - (i + 1) * 0.12;
    }
    px = s.x;
    py = s.y;
  }
  // tails start off to the back-side of the neck
  P.scarf = segs;
  return P;
}

function startStep(A, W, i, target, dur) {
  const L = A.limbs[i];
  if (i < 2) holdSpot(W, target[0], target[1], spot);
  else {
    spot[0] = target[0];
    spot[1] = target[1];
  }
  L.fx = L.x;
  L.fy = L.y;
  L.tx = spot[0];
  L.ty = spot[1];
  L.t = 0;
  L.dur = dur;
}

function stepLimbs(A, dt) {
  for (let i = 0; i < 4; i++) {
    const L = A.limbs[i];
    if (L.t >= 1) continue;
    L.t = Math.min(1, L.t + dt / L.dur);
    const e = ease(L.t);
    // a little arc away from the wall/body while reaching
    const bulge = Math.sin(L.t * Math.PI) * 0.05;
    L.x = lerp(L.fx, L.tx, e) + (i % 2 === 0 ? -bulge : bulge);
    L.y = lerp(L.fy, L.ty, e) + bulge * 0.6;
    if (L.t >= 1) {
      L.x = L.tx;
      L.y = L.ty;
      A.events.push({ type: i < 2 ? 'hand' : 'foot', x: L.x, y: L.y });
    }
  }
}

// keep limb anchors following the pose (so the next climb starts from here)
function resetLimbs(A, P) {
  const src = [P.hands[0], P.hands[1], P.feet[0], P.feet[1]];
  for (let i = 0; i < 4; i++) {
    A.limbs[i].x = src[i].x;
    A.limbs[i].y = src[i].y;
    A.limbs[i].t = 1;
  }
}

export function drawHero(ctx, A) {
  drawFolk(ctx, A.pose, HERO_LOOK);
}
