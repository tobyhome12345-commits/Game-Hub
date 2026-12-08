// =============================================================
//  ACTIONS — the Dawnstaff, sneaking, rolling and throwing (no DOM)
// =============================================================
//  One action at a time lives in p.act = { kind, t, dur, ... }:
//    swing   3-hit combo (n = 0, 1, 2); the hit lands at `hit` seconds
//    charge  holding the right button: the staff fills with light
//    burst   letting go of a full charge: a ring of light around you
//    roll    a quick dodge roll (you can't be hurt for a moment)
//    aim     holding R: aiming a stone (the arc shows where it lands)
//    throw   letting go of R: the stone flies
//    hit     flinching after being struck
//    use     reaching down to pick something up
//  stepActions() runs at the start of every player step. It never moves
//  the player itself: it sets how fast you may walk (p.moveMul), an extra
//  push (act.vx / act.vz: rolls and lunges) and which way to face
//  (act.face); stepGround() in player.js does the rest.
//  What actually gets hit is decided elsewhere (combat.js): every
//  swing / burst / stone is pushed to p.strikes on the step it happens.
// =============================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// where a thrown stone starts and how fast it goes, from the camera's aim
export function throwStart(p, T, out = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }) {
  const C = T.combat.throw;
  const yaw = p.input.camYaw;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  // camera pitch 0.28 (the usual, looking a little down) throws at C.elev; look up = higher, further
  const el = clamp(C.elev + (0.28 - (p.input.camPitch ?? 0.28)) * 0.9, -0.25, 1.15);
  out.x = p.pos.x + fx * 0.3 + Math.cos(yaw) * 0.22;
  out.y = p.pos.y + 1.62;
  out.z = p.pos.z + fz * 0.3 - Math.sin(yaw) * 0.22;
  out.vx = fx * Math.cos(el) * C.speed + p.vel.x * 0.4;
  out.vy = Math.sin(el) * C.speed;
  out.vz = fz * Math.cos(el) * C.speed + p.vel.z * 0.4;
  return out;
}

// reach down to pick something up / use something at (x, z): returns false if busy
// extra: more fields for the act (`at` = where the hand goes, world point; `pet` = stroke it;
// `feed`; `keepSneak` = stay crouched, e.g. feeding a shy fox)
export function startUse(p, x, z, dur = 0.7, extra = null) {
  if (p.state !== 'ground' || (p.act && p.act.kind !== 'aim')) return false;
  const yaw = Math.atan2(-(x - p.pos.x), -(z - p.pos.z));
  start(p, 'use', dur, { face: yaw, turn: 12, ...extra });
  if (!extra || !extra.keepSneak) p.sneak = false;
  return true;
}

// a gentle underhand toss of a berry to land at (x, z) (quiet: no stone, no noise; you stay crouched)
export function startToss(p, x, z) {
  if (p.state !== 'ground' || (p.act && p.act.kind !== 'aim')) return false;
  const yaw = Math.atan2(-(x - p.pos.x), -(z - p.pos.z));
  start(p, 'throw', 0.42, { face: yaw, turn: 16, berry: { x, z } });
  p.events.push({ type: 'toss' });
  return true;
}

// unbinding a gloom seal: the Dawnstaff raised toward it while E is held (needs the staff)
export function startChannel(p, x, z) {
  if (p.state !== 'ground' || !p.staff || (p.act && p.act.kind !== 'aim')) return false;
  const yaw = Math.atan2(-(x - p.pos.x), -(z - p.pos.z));
  start(p, 'channel', 99, { face: yaw, turn: 10 });
  p.staffOut = true;
  p.fightAt = p.time;
  return true;
}

function start(p, kind, dur, extra) {
  p.act = { kind, t: 0, dur, vx: 0, vz: 0, face: null, turn: 14, ...extra };
  return p.act;
}

// may we start something new right now?
const free = (p) => !p.act || p.act.kind === 'aim' || p.act.kind === 'charge' || p.act.kind === 'channel' || p.act.kind === 'lower';

export function stepActions(p, dt, wx, wz, mag, T, useStamina, canUse) {
  const C = T.combat;
  const inp = p.input;
  p.strikes.length = 0;
  p.moveMul = 1;
  const onGround = p.state === 'ground';

  // sneaking (C toggles it); standing up to sprint, climb, swim or glide ends it
  if (inp.sneak) {
    p.sneak = !p.sneak && onGround;
    p.events.push({ type: p.sneak ? 'sneakOn' : 'sneakOff' });
  }
  if (p.sneak && ((inp.sprint && mag > 0.3) || p.state === 'climb' || p.state === 'swim' || p.state === 'glide' || p.state === 'down')) {
    p.sneak = false;
    p.events.push({ type: 'sneakOff' });
  }

  // knocked out / not on the ground: drop whatever we were doing (a flinch can carry on in the air)
  if (p.state === 'down') {
    if (p.act && p.act.kind === 'charge') p.events.push({ type: 'chargeStop' });
    p.act = null;
  } else if (!onGround && p.act && p.act.kind !== 'hit') {
    if (p.act.kind === 'charge') p.events.push({ type: 'chargeStop' });
    p.act = null;
  }

  const want = mag > 0.15 ? Math.atan2(-wx, -wz) : null; // the way the stick points
  const look = Math.atan2(Math.sin(inp.camYaw), Math.cos(inp.camYaw)); // the way the camera looks

  // ---- new actions ----
  if (onGround) {
    // dodge roll: cancels a charge or aim (and the end of a swing)
    const a0 = p.act;
    const late = a0 && a0.kind === 'swing' && a0.t > a0.hit + 0.06;
    // (a roll pressed mid-swing or mid-flinch is remembered for a moment and fires as soon as it can)
    if (inp.roll) p.rollAsk = p.time;
    const wantRoll = p.time - (p.rollAsk ?? -9) < C.roll.buffer;
    if (wantRoll && (free(p) || late) && canUse(p)) {
      p.rollAsk = -9;
      if (a0 && a0.kind === 'charge') p.events.push({ type: 'chargeStop' });
      const yaw = want ?? p.yaw;
      useStamina(p, C.roll.cost);
      start(p, 'roll', C.roll.dur, { yaw, face: yaw, turn: 30 });
      p.safeUntil = p.time + C.roll.safe1;
      p.sneak = false;
      p.events.push({ type: 'roll' });
    }
    // staff swings: a press during a swing (or just after one) carries on the combo
    if (inp.attack && p.staff) {
      const a = p.act;
      if (a && a.kind === 'swing') a.next = true;
      else if (free(p)) {
        if (a && a.kind === 'charge') p.events.push({ type: 'chargeStop' });
        const n = p.time - p.comboEnd < C.comboGap && p.comboN < 2 ? p.comboN + 1 : 0;
        swing(p, n, want ?? look, C);
      }
    } else if (inp.attack && !p.staff && !p.act) p.events.push({ type: 'noStaff' });
    // charge: hold the right button (needs the stamina for the burst up front)
    if (inp.charge && p.staff && !p.act) {
      if (canUse(p) && p.stamina >= C.charge.cost * 0.999) {
        start(p, 'charge', 99, { face: look, turn: 12 });
        p.staffOut = true;
        p.events.push({ type: 'chargeStart' });
      } else if (!p.noStamT || p.time - p.noStamT > 1) {
        p.noStamT = p.time;
        p.events.push({ type: 'noStamina' });
      }
    }
    // aim a stone: hold R
    if (inp.aim && !p.act && p.time - p.thrownAt > C.throw.cool) start(p, 'aim', 99, { face: look, turn: 12 });
  }

  // ---- the action playing now ----
  const a = p.act;
  if (!a) {
    if (p.staffOut && p.time - p.fightAt > C.sheathe) p.staffOut = false;
    return;
  }
  a.t += dt;
  a.vx = a.vz = 0;
  switch (a.kind) {
    case 'swing': {
      const S = C.swings[a.n];
      p.moveMul = C.moveSlow;
      a.face = a.yaw;
      // a short lunge into the swing
      if (a.t > 0.04 && a.t < S.hit + 0.04) {
        a.vx = -Math.sin(a.yaw) * S.lunge;
        a.vz = -Math.cos(a.yaw) * S.lunge;
      }
      if (!a.struck && a.t >= S.hit) {
        a.struck = true;
        p.strikes.push({ kind: 'swing', n: a.n, x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: a.yaw, reach: S.reach, arc: S.arc, dmg: S.dmg, push: S.push });
        p.events.push({ type: 'strike', n: a.n });
      }
      if (a.next && a.t >= S.chain && a.n < 2) {
        swing(p, a.n + 1, want ?? a.yaw, C);
        break;
      }
      if (a.t >= a.dur) {
        p.comboEnd = p.time;
        p.comboN = a.n;
        p.act = null;
      }
      break;
    }
    case 'charge': {
      p.moveMul = C.charge.slow;
      a.face = look;
      p.fightAt = p.time;
      a.level = clamp((a.t - C.charge.min) / (C.charge.full - C.charge.min), 0, 1);
      if (!inp.chargeHeld) {
        p.events.push({ type: 'chargeStop' });
        if (a.t >= C.charge.min && useStamina(p, C.charge.cost)) {
          const k = a.level;
          const R = C.charge;
          start(p, 'burst', R.dur, { face: look, level: k });
          p.strikes.push({ kind: 'burst', x: p.pos.x, y: p.pos.y, z: p.pos.z, r: R.r0 + (R.r1 - R.r0) * k, dmg: R.dmg0 + (R.dmg1 - R.dmg0) * k, push: R.push, level: k });
          p.events.push({ type: 'burst', level: k });
        } else p.act = null;
      }
      break;
    }
    case 'burst':
      p.moveMul = 0.1;
      if (a.t >= a.dur) p.act = null;
      break;
    case 'roll': {
      const R = C.roll;
      p.moveMul = 0;
      // fast at first, slowing as we come up out of it
      const k = a.t < R.dur * 0.6 ? 1 : 1 - ((a.t - R.dur * 0.6) / (R.dur * 0.4)) * 0.55;
      a.vx = -Math.sin(a.yaw) * R.speed * k;
      a.vz = -Math.cos(a.yaw) * R.speed * k;
      if (a.t >= a.dur) p.act = null;
      break;
    }
    case 'aim':
      p.moveMul = C.throw.slow;
      a.face = look;
      if (!inp.aimHeld) {
        start(p, 'throw', C.throw.dur, { face: look, turn: 16 });
        p.events.push({ type: 'throw' });
      }
      break;
    case 'throw':
      p.moveMul = C.throw.slow;
      if (!a.berry) a.face = look;
      if (!a.thrown && a.t >= C.throw.release) {
        a.thrown = true;
        p.thrownAt = p.time;
        if (a.berry) {
          // (from the hand, low and in front: fox.js flies it to where it was tossed)
          const fx = -Math.sin(a.face);
          const fz = -Math.cos(a.face);
          p.strikes.push({ kind: 'berry', x: p.pos.x + fx * 0.35 - fz * 0.2, y: p.pos.y + (p.sneak ? 0.75 : 1.05), z: p.pos.z + fz * 0.35 + fx * 0.2, tx: a.berry.x, tz: a.berry.z });
        } else p.strikes.push({ kind: 'stone', ...throwStart(p, T) });
      }
      if (a.t >= a.dur) p.act = null;
      break;
    case 'hit':
      p.moveMul = 0.25;
      if (a.t >= a.dur) p.act = null;
      break;
    case 'use':
      p.moveMul = 0;
      if (a.t >= a.dur) p.act = null;
      break;
    case 'channel':
      p.moveMul = 0;
      p.fightAt = p.time;
      if (!inp.useHeld) start(p, 'lower', C.lower, { face: a.face, turn: 10 }); // (the staff comes down)
      break;
    case 'lower':
      p.moveMul = 0.4;
      if (a.t >= a.dur) p.act = null;
      break;
    default:
      p.act = null;
  }
}

function swing(p, n, yaw, C) {
  const S = C.swings[n];
  // a nearby enemy roughly that way? turn to it (p.aimHelp is set by the creature sim)
  const h = p.aimHelp;
  if (h) {
    const to = Math.atan2(-(h.x - p.pos.x), -(h.z - p.pos.z));
    if (Math.abs(wrap(to - yaw)) < 1.2 && Math.hypot(h.x - p.pos.x, h.z - p.pos.z) < S.reach + 2.5) yaw = to;
  }
  start(p, 'swing', S.dur, { n, yaw, face: yaw, turn: 22, hit: S.hit });
  p.staffOut = true;
  p.fightAt = p.time;
  p.sneak = false;
  p.events.push({ type: 'swing', n });
}
