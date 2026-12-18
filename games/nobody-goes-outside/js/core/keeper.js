// =============================================================
//  THE KEEPER — a guard with a lamp who walks a beat (DOM-free)
// =============================================================
//  No cheating on information: the Keeper only knows EXACTLY where
//  you are when it SEES you (line of sight from its eyes). Noises
//  (footsteps, landings) only give it a guess a metre or two off.
//
//  Notice meter (K.spot, 0 … 1): fills while it can see you.
//    • faster: close, in its lamp beam, under a lamp, walking/running
//    • slower: far, in the dark, crouched, standing still, edge of view
//    • behind it: only if you're very close and standing up
//  "?" at KEEPER.huh → it stops and looks (lamp and all) at where it
//  saw / heard you, and may walk a few metres along its beat to check.
//  "!" at 1 → caught.
// =============================================================

import { patrolAt, lineOfSight, lightAt } from './hold.js';

export const KEEPER = {
  walk: 1.6,
  check: 1.25, // walking speed when going to look at something
  turn: 2.6, // rad/s
  turnAlert: 4.5,
  eye: 1.62,
  fov: 0.95, // half-angle of clear sight (rad)
  side: 1.45, // half-angle of the corner of its eye
  beam: 0.3, // lamp beam half-angle
  beamRange: 20,
  fill: 1.6, // notice speed (per second, before the factors below)
  decay: 0.3, // how fast the meter empties when it can't see you
  huh: 0.4, // "?" — stop and look
  hold: 3.2, // keeps looking this long after the last clue
  investigate: 6, // walks at most this far along its beat to check
  hearErr: 1.6, // a heard guess can be this far off
};

export function createKeeper(L, rng = Math.random) {
  const path = L.patrol;
  const p0 = patrolAt(path, 0);
  const K = {
    path,
    rng,
    s: 0,
    leg: 0, // index into path.order (which stop it's heading for)
    x: p0.x, y: p0.y, z: p0.z,
    yaw: 0, pitch: -0.2,
    state: 'wait', // wait | walk | look | check
    t: path.stops[0].wait,
    stopT: 0,
    spot: 0,
    seen: false, // could see you this step
    beamOn: false, // you're in its lamp beam (and it can see you)
    guess: null, // where it thinks something is
    lastClue: 0,
    checkS: 0,
    moving: false,
    speed: 0,
    events: [],
    time: 0,
  };
  const st = path.stops[0];
  faceTo(K, st.look.x, st.look.y + st.lift, st.look.z, 99);
  return K;
}

const wrap = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

export function lookDir(K) {
  const cp = Math.cos(K.pitch);
  return { x: -Math.sin(K.yaw) * cp, y: Math.sin(K.pitch), z: -Math.cos(K.yaw) * cp };
}

// Turn yaw + pitch toward a point, at most `rate` rad/s
function faceTo(K, x, y, z, rate, dt = 1) {
  const dx = x - K.x, dz = z - K.z, dy = y - (K.y + KEEPER.eye);
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.max(-0.9, Math.min(0.7, Math.atan2(dy, Math.hypot(dx, dz))));
  const max = rate * dt;
  const dyaw = wrap(yaw - K.yaw);
  K.yaw = wrap(K.yaw + Math.max(-max, Math.min(max, dyaw)));
  K.pitch += Math.max(-max, Math.min(max, pitch - K.pitch));
  return Math.abs(dyaw) < 0.05;
}

function stopOf(K) {
  return K.path.stops[K.path.order[K.leg]];
}

function moveAlong(K, target, speed, dt) {
  const d = target - K.s;
  const step = Math.min(Math.abs(d), speed * dt);
  K.s += Math.sign(d) * step;
  const p = patrolAt(K.path, K.s);
  K.x = p.x; K.y = p.y; K.z = p.z;
  K.moving = step > 1e-4;
  K.speed = step / dt;
  return { arrived: Math.abs(target - K.s) < 1e-3, p, dir: Math.sign(d) };
}

// How fast the meter fills this instant (0 = can't see you)
export function noticeRate(K, p, L) {
  const D = lookDir(K);
  const ex = K.x, ey = K.y + KEEPER.eye, ez = K.z;
  const crouch = p.crouchK > 0.5;
  const pts = [
    [p.x, p.y + (crouch ? 0.95 : 1.5), p.z],
    [p.x, p.y + (crouch ? 0.55 : 0.95), p.z],
  ];
  let best = 0;
  let beam = false;
  const sp = Math.hypot(p.vx, p.vz);
  const move = sp < 0.3 ? 0.55 : sp > 4 ? 1.5 : 1;
  for (const [tx, ty, tz] of pts) {
    const dx = tx - ex, dy = ty - ey, dz = tz - ez;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.01 || d > 30) continue;
    const ang = Math.acos(Math.max(-1, Math.min(1, (dx * D.x + dy * D.y + dz * D.z) / d)));
    const inBeam = ang < KEEPER.beam && d < KEEPER.beamRange;
    let view = ang < KEEPER.fov ? 1 : ang < KEEPER.side ? 0.3 : d < 2.2 && !crouch ? 0.4 : 0;
    if (!view) continue;
    if (!lineOfSight(L, ex, ey, ez, tx, ty, tz)) continue;
    const light = inBeam ? 1 : Math.max(0.1, lightAt(L, tx, ty, tz));
    const range = 3 + light * 20;
    if (d > range) continue;
    let r = KEEPER.fill * (1 - d / range) + 0.15;
    r *= view;
    if (inBeam) r *= 1.8;
    if (crouch) r *= 0.5;
    r *= move;
    if (r > best) best = r;
    if (inBeam) beam = true;
  }
  return { rate: best, beam };
}

// One 60 Hz step. `p` = the player (or null while you're hidden in a cutscene).
export function stepKeeper(K, p, L, dt) {
  K.events.length = 0;
  K.time += dt;
  const KP = KEEPER;

  // --- senses ---
  K.seen = false;
  K.beamOn = false;
  if (p) {
    const { rate, beam } = noticeRate(K, p, L);
    if (rate > 0) {
      K.seen = true;
      K.beamOn = beam;
      const was = K.spot;
      K.spot = Math.min(1, K.spot + rate * dt);
      K.guess = { x: p.x, y: p.y + 1.1, z: p.z }; // seeing = exact
      K.lastClue = K.time;
      if (was < KP.huh && K.spot >= KP.huh) startLook(K, 'saw');
      if (K.spot >= 1 && was < 1) K.events.push({ type: 'caught' });
    } else {
      K.spot = Math.max(0, K.spot - KP.decay * dt * (K.state === 'look' || K.state === 'check' ? 0.6 : 1));
    }
    // hearing: only a guess
    if (p.noise > 0) {
      const d = Math.hypot(p.x - K.x, p.y - K.y, p.z - K.z);
      if (d < p.noise) {
        const e = KP.hearErr * (0.4 + d / p.noise);
        K.guess = {
          x: p.x + (K.rng() * 2 - 1) * e,
          y: p.y + 1.0,
          z: p.z + (K.rng() * 2 - 1) * e,
        };
        K.lastClue = K.time;
        K.spot = Math.max(K.spot, KP.huh * 0.6);
        if (K.state !== 'look' && K.state !== 'check') startLook(K, 'heard');
      }
    }
  }

  // --- what it's doing ---
  switch (K.state) {
    case 'wait': {
      const st = stopOf(K);
      K.moving = false;
      K.speed = 0;
      K.stopT += dt;
      const sweep = Math.sin(K.stopT * 1.1) * st.sweep;
      const yaw0 = Math.atan2(-(st.look.x - K.x), -(st.look.z - K.z));
      const dx = -Math.sin(yaw0 + sweep), dz = -Math.cos(yaw0 + sweep);
      const h = Math.hypot(st.look.x - K.x, st.look.z - K.z);
      faceTo(K, K.x + dx * h, st.look.y + st.lift, K.z + dz * h, KP.turn, dt);
      K.t -= dt;
      if (K.t <= 0) {
        K.leg = (K.leg + 1) % K.path.order.length;
        K.state = 'walk';
      }
      break;
    }
    case 'walk': {
      const st = stopOf(K);
      const target = K.path.pts[st.i].s;
      const { arrived, p: at, dir } = moveAlong(K, target, KP.walk, dt);
      // look the way it's walking, lamp on the floor a few metres ahead
      const ahead = patrolAt(K.path, K.s + dir * 3.5);
      faceTo(K, ahead.x, ahead.y + 0.2, ahead.z, KP.turn, dt);
      void at;
      if (arrived) {
        K.state = 'wait';
        K.t = st.wait;
        K.stopT = 0;
      }
      break;
    }
    case 'look': {
      K.moving = false;
      K.speed = 0;
      if (K.guess) faceTo(K, K.guess.x, K.guess.y, K.guess.z, KP.turnAlert, dt);
      K.t -= dt;
      if (K.t <= 0) {
        // go and check, if the spot is near its beat
        const s = nearestS(K, K.guess);
        if (Math.abs(s - K.s) > 1.2 && K.time - K.lastClue < 1.5) {
          K.checkS = Math.max(K.s - KP.investigate, Math.min(K.s + KP.investigate, s));
          K.state = 'check';
        } else if (K.time - K.lastClue > KP.hold) {
          K.state = 'walk';
          K.events.push({ type: 'calm' });
        }
      }
      break;
    }
    case 'check': {
      const { arrived } = moveAlong(K, K.checkS, KP.check, dt);
      if (K.guess) faceTo(K, K.guess.x, K.guess.y, K.guess.z, KP.turnAlert, dt);
      if (arrived) {
        K.state = 'look';
        K.t = 1.2;
      }
      if (K.time - K.lastClue > KP.hold + 2) {
        K.state = 'walk';
        K.events.push({ type: 'calm' });
      }
      break;
    }
  }
}

function startLook(K, why) {
  K.state = 'look';
  K.t = 0.9;
  K.events.push({ type: why === 'saw' ? 'huh' : 'heard' });
}

function nearestS(K, g) {
  if (!g) return K.s;
  let best = K.s, bd = Infinity;
  for (const pt of K.path.pts) {
    const d = Math.hypot(pt.x - g.x, pt.y + 1 - g.y, pt.z - g.z);
    if (d < bd) {
      bd = d;
      best = pt.s;
    }
  }
  return best;
}
