// =============================================================
//  FOX — the shy fox at the forest edge, then your friend (no DOM)
// =============================================================
//  Wild: it lives in a den at the western forest edge and potters about
//  near it. It notices you within `notice` m. Walk or run at it and it
//  bolts home. Crouch, keep still-ish and carry berries (picked from any
//  bush with E) and it comes to see you, sitting down a little closer on
//  each visit (`visit`). Toss it a berry (E): it eats, then trots home.
//  The third time it eats from your hand, and trusts you.
//
//  Friend: it trots after you, sits when you stop (lies down after a
//  while), can be petted (E), waits at the foot of anything you climb,
//  and pops back near you (out of sight) if it's left far behind. Gloom
//  creatures never notice it; when one is fighting near you it runs off
//  and hides (it never gets hurt).
//
//  Sun Seeds: a friend fox smells any buried seed (world.seeds) within
//  `seeds.smell` m, runs over and digs it up (F.dug); main.js lets you
//  pick it up. Growl: gloom creatures close ahead of you (or very
//  close) make it stop, face them and growl (once per camp a while).
//
//  Everything here is plain data + numbers so Node bots can run it.
//  Events (F.events): foxNotice, foxFlee, foxCome, foxEat, foxTrust {n},
//  foxFriend, foxPet, foxPop, foxHide, berries {n}, berryLand,
//  foxSmell, foxDig, seedDug {id}, foxGrowl {cx, cz}.
// =============================================================

import { groundHeight, START } from './terrain.js';
import { scatterCached, K as SK, TREE_TILE } from './plants.js';
import { rng, standable, steerTo, walk, spotNear } from './walker.js';

export const FOX = {
  r: 0.24, // body radius (for walking round things)
  den: { x: -106, z: -24 }, // local (Hearthmeadow) coords: the western forest edge
  home: 9, // m it potters about round its den while wild
  speed: { walk: 1.25, trot: 3.3, run: 6.2, sprint: 10.5 },
  accel: 24,
  turn: 8, // rad/s
  // ---- befriending ----
  notice: 22, // m: it notices you (a fox sees and hears well)
  bolt: 8, // you upright (not crouched) this close = it bolts home
  boltRun: 15, // you running this close = it bolts home
  calmSpeed: 2.8, // crouched and slower than this = calm
  visit: [6.5, 3.8, 1.25], // how far from you it dares sit, on visits 1, 2 and 3
  crowd: 0.55, // walk closer than visit × this and it backs off home
  rest: 6, // s it stays home after a visit, or after being scared
  patience: 35, // s it waits for a berry before giving up
  trust: 3, // visits to be friends
  eat: 1.6, // s munching a berry
  // ---- berries ----
  berries: { max: 6, per: 2, reach: 1.0 }, // reach: m past the bush's edge
  // ---- friend ----
  follow: { slot: 2.6, close: 1.15, stop: 0.7, pop: 38, popAfter: 2.5, stuck: 5, ledge: 2.5, cutOff: 4 },
  sit: 1.2, // s after you stop, it sits
  lie: 16, // s sitting, it lies down
  // ---- Sun Seeds ----
  seeds: { smell: 14, dig: 2.4, giveUp: 16, far: 40, retry: 20 },
  // ---- the growl: a gloom creature within `r` m of you and you're heading its way (or within `near` m) ----
  growl: { r: 26, near: 14, ahead: 0.5, time: 1.7, again: 40, gap: 6 },
  pet: 1.9, // m: close enough to pet / feed by hand
  petAt: 0.8, // m: it comes this close for a pat
  hide: 26, // m: a gloom creature fighting this close to you = it hides
  hideDist: 13, // m away from the fight it hides
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const L = (x, z) => ({ x: START.x + x, z: START.z + z });
const FIGHT = new Set(['chase', 'windup', 'lunge', 'strike', 'exposed', 'recover', 'hurt']);

// ---------------------------------------------------------------
//  Setup + save
// ---------------------------------------------------------------
export function foxDen(world) {
  const d = world.foxDen || L(FOX.den.x, FOX.den.z); // (a region can put its own den somewhere)
  return spotNear(world, d.x, d.z, 0.6, 10) || d;
}

export function createFox(world, save = {}, seed = 3) {
  const den = foxDen(world);
  const F = {
    world,
    den,
    rand: rng(seed),
    time: 0,
    events: [],
    trust: save.trust || 0,
    friend: !!save.friend,
    name: save.name || 'Pip',
    berries: save.berries || 0,
    picked: new Set(), // bushes already picked (this visit to the island)
    dug: new Set(save.dug || []), // Sun Seeds dug up
    skip: {}, // seed id → time it can try again (couldn't get there)
    growled: {}, // camp id → when it last growled about it
    growlGap: 0,
    flying: null, // a tossed berry in the air
    landed: null, // ... and where it landed
    canPop: () => true, // main.js: "is this spot out of the camera's view?"
    fox: null,
  };
  F.fox = {
    x: den.x, y: groundHeight(den.x, den.z), z: den.z,
    px: 0, py: 0, pz: 0, pyaw: 0,
    vx: 0, vz: 0, yaw: 0, steer: 0, side: 1, steerT: 0,
    state: 'roam', t: 0, goal: null, idle: 0, restUntil: 0, stuck: 0, popT: 0, stillT: 0, sitAt: null, calmT: 0, quietT: 0,
    hideAt: null, fightT: 0, cutT: 0, seed: null, growlAt: null,
    hy: 0.15, // (rocks are checked low down: it's a small animal, a low rock's top is narrow)
    anim: { speed: 0, sit: 0, lie: 0, cower: 0, eat: 0, happy: 0, alert: 0, sniff: 0, dig: 0, growl: 0, look: { x: 0, y: 0, z: 0 }, looking: false },
  };
  const f = F.fox;
  f.yaw = 1.2;
  Object.assign(f, { px: f.x, py: f.y, pz: f.z, pyaw: f.yaw });
  return F;
}

export function foxSave(F) {
  return { trust: F.trust, friend: F.friend, name: F.name, berries: F.berries, dug: [...F.dug] };
}

// put the fox down at (x, z) (a friend after a knock-out, or for tests)
export function placeFox(F, x, z) {
  const f = F.fox;
  const s = spotNear(F.world, x, z, FOX.r, 8) || { x, z };
  f.x = f.px = s.x;
  f.z = f.pz = s.z;
  f.y = f.py = groundHeight(s.x, s.z);
  f.vx = f.vz = 0;
  f.goal = null;
  f.stuck = f.popT = 0;
  set(f, F.friend ? 'sit' : 'roam');
}

// ---------------------------------------------------------------
//  Berry bushes: every bush has a few berries; picking takes them (for this visit)
// ---------------------------------------------------------------
export function berryBush(F, x, z) {
  let best = null;
  let bd = Infinity;
  const tx0 = Math.floor((x - 3) / TREE_TILE);
  const tx1 = Math.floor((x + 3) / TREE_TILE);
  const tz0 = Math.floor((z - 3) / TREE_TILE);
  const tz1 = Math.floor((z + 3) / TREE_TILE);
  for (let tz = tz0; tz <= tz1; tz++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const it = scatterCached(tx, tz);
      for (let i = 0; i < it.length; i += 7) {
        if (it[i + 5] !== SK.bush) continue;
        const bx = it[i];
        const bz = it[i + 2];
        const s = it[i + 3];
        const d = Math.hypot(bx - x, bz - z) - 0.68 * s;
        if (d > FOX.berries.reach || d >= bd) continue;
        const key = `${Math.round(bx * 10)},${Math.round(bz * 10)}`;
        if (F.picked.has(key)) continue;
        bd = d;
        best = { x: bx, y: it[i + 1], z: bz, s, key };
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------
//  What E does here (main.js shows it as a hint; bots press it)
// ---------------------------------------------------------------
export function foxPrompt(F, p) {
  if (p.state !== 'ground' || (p.act && p.act.kind !== 'aim')) return null;
  const f = F.fox;
  const d = Math.hypot(f.x - p.pos.x, f.z - p.pos.z);
  if (F.friend) {
    if (d < FOX.pet && (f.state === 'follow' || f.state === 'sit' || f.state === 'lie' || f.state === 'pet') && Math.abs(f.y - p.pos.y) < 1) return { kind: 'pet', label: `Pet ${F.name}` };
  } else if (f.state === 'wait' && F.berries > 0 && !F.flying && !F.landed) {
    if (F.trust >= FOX.trust - 1) {
      if (d < FOX.pet + 0.5) return { kind: 'feed', label: 'Offer a berry from your hand' };
    } else if (d < FOX.visit[F.trust] + 3) return { kind: 'toss', label: 'Toss it a berry' };
  }
  if (F.berries < FOX.berries.max) {
    const b = berryBush(F, p.pos.x, p.pos.z);
    if (b) return { kind: 'berry', label: 'Pick berries', bush: b };
  }
  return null;
}

// do it: starts the player's move (the starters come from actions.js, passed in so this stays light)
export function foxUse(F, p, prompt, A) {
  const f = F.fox;
  if (!prompt) return false;
  if (prompt.kind === 'berry') {
    if (!A.startUse(p, prompt.bush.x, prompt.bush.z, 0.7, { at: { x: prompt.bush.x, y: prompt.bush.y + 0.45, z: prompt.bush.z }, berry: prompt.bush.key, keepSneak: true })) return false;
    return true;
  }
  if (prompt.kind === 'toss') {
    // it lands just in front of the fox, on your side
    const dx = p.pos.x - f.x;
    const dz = p.pos.z - f.z;
    const d = Math.hypot(dx, dz) || 1;
    const k = Math.min(0.7, d * 0.3);
    return A.startToss(p, f.x + (dx / d) * k, f.z + (dz / d) * k);
  }
  if (prompt.kind === 'feed') {
    if (!A.startUse(p, f.x, f.z, 1.3, { feed: true, keepSneak: true })) return false;
    return true;
  }
  if (prompt.kind === 'pet') {
    if (!A.startUse(p, f.x, f.z, 1.5, { pet: true, keepSneak: true })) return false;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------
//  The step (60 Hz, after the player)
// ---------------------------------------------------------------
function set(f, state) {
  if (f.state === state) return;
  f.state = state;
  f.t = 0;
  f.goal = null;
  f.stuck = 0;
}

export function stepFox(F, p, dt, G = null) {
  const f = F.fox;
  F.time += dt;
  f.t += dt;
  f.px = f.x;
  f.py = f.y;
  f.pz = f.z;
  f.pyaw = f.yaw;
  // picking berries: the hand gets to the bush partway through
  const a = p.act;
  if (a && a.kind === 'use' && a.berry && !a.done && a.t >= 0.32) {
    a.done = true;
    if (!F.picked.has(a.berry)) {
      F.picked.add(a.berry);
      F.berries = Math.min(FOX.berries.max, F.berries + FOX.berries.per);
      F.events.push({ type: 'berries', n: F.berries });
    }
  }
  for (const k of p.strikes) if (k.kind === 'berry') launch(F, k);
  stepBerry(F, dt);

  const dx = p.pos.x - f.x;
  const dz = p.pos.z - f.z;
  const d = Math.hypot(dx, dz);
  // (a wild fox far away just snoozes in its den: nothing to work out)
  if (!F.friend && d > 160) {
    f.anim.speed = 0;
    return;
  }
  const ps = Math.hypot(p.vel.x, p.vel.z);
  F.G = G || { list: [] };
  if (F.friend) friend(F, p, dt, d, ps, G);
  else wild(F, p, dt, d, ps);
  // the head follows what it's looking at
  const an = f.anim;
  an.speed = Math.hypot(f.vx, f.vz);
}

// head toward f.goal at `speed`, stopping within `stop` m; faces where it goes (or `face`)
function go(F, f, dt, speed, stop, face = null) {
  const world = F.world;
  if (!f.goal) {
    speed = 0;
  } else {
    const gx = f.goal.x - f.x;
    const gz = f.goal.z - f.z;
    const gd = Math.hypot(gx, gz);
    if (gd < stop) speed = 0;
    else {
      // slow down near the end
      speed = Math.min(speed, 0.6 + (gd - stop) * 2.2);
      f.steerT -= dt;
      if (f.steerT <= 0) {
        f.steerT = 0.2;
        steerTo(world, f, Math.atan2(-gx, -gz), FOX.r, Math.min(2.4, gd));
      }
    }
  }
  let moved = 0;
  if (speed > 0 || Math.hypot(f.vx, f.vz) > 0.02) {
    // (coming to a stop goes through walk() too, so it's still kept out of rocks and trees)
    moved = walk(world, f, dt, speed, speed === 0 ? 10 : FOX.accel, FOX.r);
  }
  // stuck? (wanting to move but hardly moving)
  if (speed > 0.8 && moved < speed * dt * 0.25) f.stuck += dt;
  else f.stuck = Math.max(0, f.stuck - dt * 2);
  // facing: where it's going, or what it's looking at when still
  const sp = Math.hypot(f.vx, f.vz);
  let want = null;
  if (sp > 0.3) want = Math.atan2(-f.vx, -f.vz);
  else if (face) want = Math.atan2(-(face.x - f.x), -(face.z - f.z));
  if (want !== null) {
    const dy = wrap(want - f.yaw);
    const mx = FOX.turn * dt * (sp > 0.3 ? 1.4 : 1);
    f.yaw = wrap(f.yaw + clamp(dy, -mx, mx));
  }
  return sp;
}

function lookAt(f, x, y, z) {
  f.anim.looking = true;
  f.anim.look.x = x;
  f.anim.look.y = y;
  f.anim.look.z = z;
}

// a random standable spot round (x, z), radius R (null if none found)
function wanderSpot(F, x, z, R) {
  for (let i = 0; i < 8; i++) {
    const a = F.rand() * Math.PI * 2;
    const r = R * Math.sqrt(F.rand());
    const sx = x + Math.sin(a) * r;
    const sz = z + Math.cos(a) * r;
    if (standable(F.world, sx, sz, FOX.r + 0.1) && Math.abs(groundHeight(sx, sz) - F.fox.y) < 3) return { x: sx, z: sz };
  }
  return null;
}

// ---------------------------------------------------------------
//  Wild: shy, curious, hungry
// ---------------------------------------------------------------
function wild(F, p, dt, d, ps) {
  const f = F.fox;
  const an = f.anim;
  const onGround = p.state === 'ground';
  const calm = onGround && p.sneak && ps < FOX.calmSpeed;
  const running = ps > FOX.speed.run - 0.3;
  const scary = d < FOX.notice && ((running && d < FOX.boltRun) || (!calm && d < FOX.bolt) || p.act && (p.act.kind === 'swing' || p.act.kind === 'burst' || p.act.kind === 'roll'));
  an.looking = false;
  an.alert += ((d < FOX.notice && f.state !== 'flee' ? 1 : 0) - an.alert) * (1 - Math.exp(-dt * 4));
  const want = FOX.visit[Math.min(F.trust, FOX.visit.length - 1)];
  const toDen = () => {
    f.goal = { x: F.den.x, z: F.den.z };
  };
  switch (f.state) {
    case 'roam': {
      an.sit += ((f.idle > 0 && f.sitHere ? 1 : 0) - an.sit) * (1 - Math.exp(-dt * 5));
      an.sniff += ((f.idle > 0 && !f.sitHere ? 1 : 0) - an.sniff) * (1 - Math.exp(-dt * 4));
      if (d < FOX.notice) lookAt(f, p.pos.x, p.pos.y + 1.2, p.pos.z);
      if (scary) {
        set(f, 'flee');
        F.events.push({ type: 'foxFlee', x: f.x, z: f.z });
        break;
      }
      if (d < FOX.notice && calm && F.berries > 0 && F.time > f.restUntil) {
        f.calmT += dt;
        // (it watches you for a moment first)
        if (f.calmT > 1.2) {
          set(f, 'come');
          F.events.push({ type: 'foxCome', x: f.x, z: f.z, visit: F.trust + 1 });
        }
      } else f.calmT = 0;
      if (f.idle > 0) {
        f.idle -= dt;
        go(F, f, dt, 0, 1, d < FOX.notice ? p.pos : null);
        break;
      }
      if (!f.goal) {
        f.goal = wanderSpot(F, F.den.x, F.den.z, FOX.home) || { x: F.den.x, z: F.den.z };
      }
      go(F, f, dt, FOX.speed.walk, 0.5);
      if (Math.hypot(f.goal.x - f.x, f.goal.z - f.z) < 0.6 || f.stuck > 2) {
        f.goal = null;
        f.idle = 2 + F.rand() * 4;
        f.sitHere = F.rand() < 0.45;
      }
      break;
    }
    case 'come': {
      // up to `want` m from you (on its side), then sit and wait
      an.sit += (0 - an.sit) * (1 - Math.exp(-dt * 8));
      an.sniff = Math.max(0, an.sniff - dt * 3);
      lookAt(f, p.pos.x, p.pos.y + 1.2, p.pos.z);
      if (scary || F.berries <= 0) {
        set(f, scary ? 'flee' : 'leave');
        if (scary) F.events.push({ type: 'foxFlee', x: f.x, z: f.z });
        break;
      }
      if (!calm) f.quietT += dt;
      else f.quietT = 0;
      if (d > FOX.notice + 8) {
        set(f, 'roam');
        break;
      }
      const ux = (f.x - p.pos.x) / (d || 1);
      const uz = (f.z - p.pos.z) / (d || 1);
      if (!f.goal || f.t % 0.5 < dt) {
        const s = spotNear(F.world, p.pos.x + ux * want, p.pos.z + uz * want, FOX.r, 3);
        if (s) f.goal = s;
      }
      // (shy: it creeps in slowly)
      go(F, f, dt, FOX.speed.walk * 0.9, 0.35, p.pos);
      if (f.goal && Math.hypot(f.goal.x - f.x, f.goal.z - f.z) < 0.45 && Math.hypot(f.vx, f.vz) < 0.3) set(f, 'wait');
      else if (f.stuck > 3 || f.t > 25) set(f, 'wait'); // (as close as it can get)
      break;
    }
    case 'wait': {
      // sitting, ears up, watching you (and your berries)
      an.sit += (1 - an.sit) * (1 - Math.exp(-dt * 5));
      lookAt(f, p.pos.x, p.pos.y + (p.sneak ? 0.8 : 1.3), p.pos.z);
      go(F, f, dt, 0, 1, p.pos);
      const feeding = p.act && p.act.kind === 'use' && p.act.feed;
      if (feeding && d < FOX.pet + 0.8) {
        set(f, 'nibble');
        break;
      }
      if (F.landed) {
        set(f, 'fetch');
        break;
      }
      if (F.flying) break;
      if (scary || d < want * FOX.crowd) {
        set(f, 'flee');
        F.events.push({ type: 'foxFlee', x: f.x, z: f.z });
        break;
      }
      if (d > want + 6 || f.t > FOX.patience || F.berries <= 0) set(f, 'leave');
      break;
    }
    case 'fetch': {
      // to the berry, then eat it
      an.sit = Math.max(0, an.sit - dt * 4);
      if (!F.landed) {
        set(f, 'wait');
        break;
      }
      f.goal = F.landed;
      go(F, f, dt, FOX.speed.walk * 1.4, 0.32);
      lookAt(f, F.landed.x, F.landed.y, F.landed.z);
      if (Math.hypot(F.landed.x - f.x, F.landed.z - f.z) < 0.45 || f.t > 6) {
        F.landed = null;
        set(f, 'eat');
        F.events.push({ type: 'foxEat', x: f.x, z: f.z });
      }
      break;
    }
    case 'nibble': {
      // feeding from your hand: it steps right up to it
      const ux = (f.x - p.pos.x) / (d || 1);
      const uz = (f.z - p.pos.z) / (d || 1);
      f.goal = { x: p.pos.x + ux * 0.62, z: p.pos.z + uz * 0.62 };
      go(F, f, dt, FOX.speed.walk, 0.12, p.pos);
      lookAt(f, p.pos.x - ux * 0.0, p.pos.y + 0.5, p.pos.z);
      an.sit = Math.max(0, an.sit - dt * 4);
      if (f.t > 0.5) {
        F.berries = Math.max(0, F.berries - 1);
        set(f, 'eat');
        F.events.push({ type: 'foxEat', x: f.x, z: f.z, hand: true });
      }
      break;
    }
    case 'eat': {
      an.eat = 1;
      go(F, f, dt, 0, 1);
      if (f.t > FOX.eat) {
        an.eat = 0;
        F.trust = Math.min(FOX.trust, F.trust + 1);
        F.events.push({ type: 'foxTrust', n: F.trust });
        if (F.trust >= FOX.trust) {
          F.friend = true;
          set(f, 'sit');
          f.sitAt = { x: p.pos.x, z: p.pos.z };
          an.happy = 2.5;
          F.events.push({ type: 'foxFriend' });
        } else set(f, 'leave');
      }
      break;
    }
    case 'leave':
    case 'flee': {
      // home: trotting (after a visit) or bolting (scared)
      an.sit = Math.max(0, an.sit - dt * 5);
      an.sniff = 0;
      toDen();
      const sp = f.state === 'flee' ? FOX.speed.sprint : FOX.speed.trot;
      go(F, f, dt, sp, 0.8);
      if (Math.hypot(F.den.x - f.x, F.den.z - f.z) < 1.2 || f.stuck > 4) {
        f.restUntil = F.time + FOX.rest * (f.state === 'flee' ? 1.5 : 1);
        f.idle = 3;
        f.sitHere = true;
        set(f, 'roam');
      }
      break;
    }
    default:
      set(f, 'roam');
  }
}

// ---------------------------------------------------------------
//  Friend: follow, sit, lie down, be petted, hide from fights, catch up
// ---------------------------------------------------------------
function friend(F, p, dt, d, ps, G) {
  const f = F.fox;
  const an = f.anim;
  an.alert = Math.max(0, an.alert - dt);
  an.happy = Math.max(0, an.happy - dt);
  an.eat = 0;
  an.looking = false;
  const onGround = p.state === 'ground';
  // a fight near you? (any gloom creature fighting / chasing within `hide` m)
  let foe = null;
  if (G) {
    let bd = FOX.hide;
    for (const c of G.list) {
      if (c.dead || !c.camp.active || !FIGHT.has(c.state)) continue;
      const cd = Math.hypot(c.x - p.pos.x, c.z - p.pos.z);
      if (cd < bd) {
        bd = cd;
        foe = c;
      }
    }
  }
  if (foe) f.fightT = 3;
  else f.fightT = Math.max(0, f.fightT - dt);
  if (f.fightT > 0 && f.state !== 'hide') {
    set(f, 'hide');
    F.events.push({ type: 'foxHide', x: f.x, z: f.z });
  }
  // the player petting it / standing still
  const petting = p.act && p.act.kind === 'use' && p.act.pet;
  if (ps < 0.4 && onGround) f.stillT += dt;
  else f.stillT = 0;

  // you're up on a ledge (or down a cliff) it can't walk to: after a while it finds its own way up (a pop)
  if (onGround && Math.abs(p.pos.y - f.y) > FOX.follow.ledge && d < 30) f.cutT += dt;
  else f.cutT = 0;
  // left far behind (or stuck, or cut off): pop back near you where you can't see it
  if (f.state !== 'hide' && onGround && (d > FOX.follow.pop || (f.stuck > FOX.follow.stuck && d > 4) || f.cutT > FOX.follow.cutOff)) {
    f.popT += dt;
    if (f.popT > FOX.follow.popAfter || f.stuck > FOX.follow.stuck || f.cutT > FOX.follow.cutOff) {
      // (somewhere you can't see it; if there's nowhere like that for a long while, anywhere near you)
      const anywhere = f.popT > FOX.follow.popAfter + 8;
      if (popNear(F, p, anywhere)) {
        F.events.push({ type: 'foxPop', x: f.x, z: f.z, seen: anywhere });
        f.popT = 0;
      }
    }
  } else f.popT = 0;

  // a gloom creature close ahead: stop and growl at it
  if (G && (f.state === 'follow' || f.state === 'sit' || f.state === 'lie' || f.state === 'seek') && F.time > F.growlGap) {
    const c = growlAt(F, p);
    if (c) {
      set(f, 'growl');
      f.growlAt = { x: c.x, y: c.y, z: c.z };
      F.growled[c.camp.id] = F.time;
      F.growlGap = F.time + FOX.growl.gap;
      F.events.push({ type: 'foxGrowl', x: f.x, z: f.z, cx: c.x, cz: c.z, camp: c.camp.id });
    }
  }
  // a Sun Seed nearby: off it goes to dig it up
  if ((f.state === 'follow' || f.state === 'sit' || f.state === 'lie') && f.t > 0.4 && (F.time * 4) % 1 < dt * 4) {
    const s = smellSeed(F, p);
    if (s) {
      set(f, 'seek');
      f.seed = s;
      F.events.push({ type: 'foxSmell', x: f.x, z: f.z, id: s.id });
    }
  }
  an.dig = Math.max(0, an.dig - dt * 4);
  an.growl = Math.max(0, an.growl - dt * 3);

  switch (f.state) {
    case 'growl': {
      an.sit = Math.max(0, an.sit - dt * 5);
      an.lie = Math.max(0, an.lie - dt * 5);
      an.cower += (0.45 - an.cower) * (1 - Math.exp(-dt * 6));
      an.growl = 1;
      an.alert = 1;
      const g = f.growlAt;
      lookAt(f, g.x, g.y + 0.5, g.z);
      go(F, f, dt, 0, 1, g);
      if (f.t > FOX.growl.time) set(f, 'follow');
      break;
    }
    case 'seek': {
      // nose down, off to the seed
      const s = f.seed;
      an.sit = Math.max(0, an.sit - dt * 5);
      an.lie = Math.max(0, an.lie - dt * 5);
      an.cower = Math.max(0, an.cower - dt * 3);
      if (!f.goal) f.goal = spotNear(F.world, s.x, s.z, FOX.r, 2, null) || { x: s.x, z: s.z };
      const gd = Math.hypot(f.goal.x - f.x, f.goal.z - f.z);
      an.sniff += ((gd < 2.5 ? 0.7 : 0) - an.sniff) * (1 - Math.exp(-dt * 6));
      go(F, f, dt, gd > 6 ? FOX.speed.run : gd > 1.5 ? FOX.speed.trot : FOX.speed.walk, 0.3, s);
      if (gd < 0.45) {
        set(f, 'dig');
        f.seed = s;
        F.events.push({ type: 'foxDig', x: s.x, y: s.y, z: s.z, id: s.id });
      } else if (f.t > FOX.seeds.giveUp || f.stuck > 3 || d > FOX.seeds.far) {
        // can't get there (or you've wandered off): try again later
        F.skip[s.id] = F.time + FOX.seeds.retry;
        set(f, 'follow');
      }
      break;
    }
    case 'dig': {
      const s = f.seed;
      an.sniff = Math.max(0, an.sniff - dt * 4);
      an.dig = 1;
      lookAt(f, s.x, s.y, s.z);
      go(F, f, dt, 0, 1, s);
      if (f.t > FOX.seeds.dig) {
        F.dug.add(s.id);
        F.events.push({ type: 'seedDug', x: s.x, y: s.y, z: s.z, id: s.id });
        an.happy = 1.5;
        set(f, 'follow');
      }
      break;
    }
    case 'hide': {
      an.sit = Math.max(0, an.sit - dt * 3);
      an.lie = Math.max(0, an.lie - dt * 3);
      if (foe) {
        // a spot `hideDist` m from you, on the far side from the fight
        if (!f.hideAt || f.t % 1 < dt) {
          let ux = p.pos.x - foe.x;
          let uz = p.pos.z - foe.z;
          const ul = Math.hypot(ux, uz) || 1;
          ux /= ul;
          uz /= ul;
          f.hideAt = spotNear(F.world, p.pos.x + ux * FOX.hideDist, p.pos.z + uz * FOX.hideDist, FOX.r, 6, f) || f.hideAt;
        }
      }
      f.goal = f.hideAt;
      const sp = go(F, f, dt, FOX.speed.sprint, 0.6, p.pos);
      an.cower += ((sp < 0.5 ? 1 : 0) - an.cower) * (1 - Math.exp(-dt * 6));
      lookAt(f, p.pos.x, p.pos.y + 1, p.pos.z);
      if (f.fightT <= 0) {
        an.cower = 0;
        set(f, 'follow');
      }
      break;
    }
    case 'pet': {
      // it trots right up to you for the pat, then sits and leans in
      if (!f.goal) {
        const dx = f.x - p.pos.x;
        const dz = f.z - p.pos.z;
        const dl = Math.hypot(dx, dz) || 1;
        const k = Math.min(dl, FOX.petAt);
        f.goal = spotNear(F.world, p.pos.x + (dx / dl) * k, p.pos.z + (dz / dl) * k, FOX.r, 1, null) || { x: f.x, z: f.z };
      }
      const walking = f.t < 1.2 && Math.hypot(f.goal.x - f.x, f.goal.z - f.z) > 0.1;
      if (walking) an.sit = Math.max(0, an.sit - dt * 6);
      else an.sit += (1 - an.sit) * (1 - Math.exp(-dt * 6));
      an.lie = Math.max(0, an.lie - dt * 3);
      an.happy = Math.max(an.happy, 0.6);
      lookAt(f, p.pos.x, p.pos.y + 1.2, p.pos.z);
      go(F, f, dt, walking ? FOX.speed.walk : 0, 0.08, p.pos);
      if (!petting) {
        set(f, 'sit');
        f.sitAt = { x: p.pos.x, z: p.pos.z };
        f.stillT = FOX.sit;
      }
      break;
    }
    case 'sit':
    case 'lie': {
      an.cower = Math.max(0, an.cower - dt * 3);
      an.sit += (1 - an.sit) * (1 - Math.exp(-dt * 6));
      an.lie += ((f.state === 'lie' ? 1 : 0) - an.lie) * (1 - Math.exp(-dt * 2.5));
      if (f.state === 'sit') lookAt(f, p.pos.x, p.pos.y + 1.3, p.pos.z);
      go(F, f, dt, 0, 1, p.pos);
      if (petting && d < FOX.pet + 0.5) {
        set(f, 'pet');
        an.happy = 2;
        F.events.push({ type: 'foxPet', x: f.x, z: f.z });
        break;
      }
      const moved = f.sitAt ? Math.hypot(p.pos.x - f.sitAt.x, p.pos.z - f.sitAt.z) : 9;
      if (moved > 1.6 || d > 5.5 || !onGround) {
        set(f, 'follow');
        break;
      }
      if (f.state === 'sit' && f.t > FOX.lie) set(f, 'lie');
      break;
    }
    case 'follow':
    default: {
      if (f.state !== 'follow') set(f, 'follow');
      an.cower = Math.max(0, an.cower - dt * 3);
      an.sit = Math.max(0, an.sit - dt * 5);
      an.lie = Math.max(0, an.lie - dt * 3);
      // where to be: a slot behind you and to one side (or the ground under you while you climb / glide / swim)
      let tx;
      let tz;
      if (onGround || p.state === 'air') {
        const yaw = Math.hypot(p.vel.x, p.vel.z) > 0.5 ? Math.atan2(-p.vel.x, -p.vel.z) : p.yaw;
        const bx = Math.sin(yaw);
        const bz = Math.cos(yaw);
        const sx = Math.cos(yaw) * f.side * 0.55;
        const sz = -Math.sin(yaw) * f.side * 0.55;
        // (you've stopped: it comes right up beside you, close enough for a pat)
        const slot = f.stillT > 0.5 ? FOX.follow.close : FOX.follow.slot;
        tx = p.pos.x + (bx + sx) * slot;
        tz = p.pos.z + (bz + sz) * slot;
      } else {
        tx = p.pos.x;
        tz = p.pos.z;
      }
      if (!f.goal || f.t % 0.3 < dt) {
        const s = spotNear(F.world, tx, tz, FOX.r, 5, null);
        f.goal = s || { x: tx, z: tz };
      }
      const gd = Math.hypot(f.goal.x - f.x, f.goal.z - f.z);
      // as fast as it needs: walk, trot, run, sprint to catch up
      const sp = gd > 12 ? FOX.speed.sprint : gd > 5 ? Math.max(FOX.speed.run, ps * 1.15) : gd > 1.5 ? Math.max(FOX.speed.trot, ps * 1.05) : Math.max(FOX.speed.walk, ps);
      go(F, f, dt, sp, f.stillT > 0.5 ? 0.25 : FOX.follow.stop, p.pos);
      if (d < 6) lookAt(f, p.pos.x, p.pos.y + 1.3, p.pos.z);
      // you've stopped: it sits down by you
      if (f.stillT > FOX.sit && d < 5 && Math.hypot(f.vx, f.vz) < 0.4) {
        set(f, 'sit');
        f.sitAt = { x: p.pos.x, z: p.pos.z };
      }
      if (petting && d < FOX.pet + 0.5) {
        set(f, 'pet');
        an.happy = 2;
        F.events.push({ type: 'foxPet', x: f.x, z: f.z });
      }
      break;
    }
  }
}

// the nearest undug Sun Seed it can smell (near it or near you, about level with it)
function smellSeed(F, p) {
  const f = F.fox;
  const seeds = F.world.seeds;
  if (!seeds) return null;
  let best = null;
  let bd = FOX.seeds.smell;
  for (const s of seeds) {
    if (F.dug.has(s.id) || (F.skip[s.id] && F.time < F.skip[s.id])) continue;
    if (Math.abs(s.y - f.y) > 3) continue;
    const d = Math.min(Math.hypot(s.x - f.x, s.z - f.z), Math.hypot(s.x - p.pos.x, s.z - p.pos.z));
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

// a gloom creature worth a growl: close ahead of you (or very close), up and about, not already fighting,
// and its camp not growled about for a while. (The fox's nose, not the creatures' senses: no cheating there.)
function growlAt(F, p) {
  const G2 = FOX.growl;
  const vx = p.vel.x;
  const vz = p.vel.z;
  const vl = Math.hypot(vx, vz);
  let best = null;
  let bd = G2.r;
  for (const c of F.G.list) {
    if (c.dead || !c.camp.active || FIGHT.has(c.state)) continue;
    if (F.growled[c.camp.id] !== undefined && F.time - F.growled[c.camp.id] < G2.again) continue;
    const dx = c.x - p.pos.x;
    const dz = c.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d >= bd) continue;
    const ahead = vl > 0.8 && (dx * vx + dz * vz) / (d * vl) > G2.ahead;
    if (!ahead && d > G2.near) continue;
    bd = d;
    best = c;
  }
  return best;
}

// pop the fox to a standable spot near you that the camera can't see (behind it)
const POP_AT = [0, 0.7, -0.7, 1.3, -1.3, 2.0, -2.0, 2.6, -2.6, Math.PI];
function popNear(F, p, anywhere = false) {
  const f = F.fox;
  const cy = p.input && p.input.camYaw !== undefined ? p.input.camYaw : p.yaw;
  // behind the camera first, then round to the sides and the front
  for (const R of [6.5, 3.5]) for (const off of POP_AT) {
    const a = cy + off;
    const s = spotNear(F.world, p.pos.x + Math.sin(a) * R, p.pos.z + Math.cos(a) * R, FOX.r, 3, p.pos);
    if (!s || (!anywhere && !F.canPop(s.x, groundHeight(s.x, s.z), s.z))) continue;
    f.x = f.px = s.x;
    f.z = f.pz = s.z;
    f.y = f.py = groundHeight(s.x, s.z);
    f.vx = f.vz = 0;
    f.goal = null;
    f.stuck = 0;
    f.yaw = f.pyaw = Math.atan2(-(p.pos.x - s.x), -(p.pos.z - s.z));
    set(f, 'follow');
    return true;
  }
  return false;
}

// ---------------------------------------------------------------
//  A tossed berry: a low arc from the hand to where it was aimed (0.55 s)
// ---------------------------------------------------------------
function launch(F, k) {
  if (F.berries <= 0) return;
  F.berries -= 1;
  const ty = groundHeight(k.tx, k.tz) + 0.04;
  F.flying = { x0: k.x, y0: k.y, z0: k.z, x1: k.tx, y1: ty, z1: k.tz, t: 0, dur: 0.55, x: k.x, y: k.y, z: k.z };
  F.landed = null;
}
function stepBerry(F, dt) {
  const b = F.flying;
  if (!b) return;
  b.t += dt;
  const u = Math.min(1, b.t / b.dur);
  b.x = b.x0 + (b.x1 - b.x0) * u;
  b.z = b.z0 + (b.z1 - b.z0) * u;
  b.y = b.y0 + (b.y1 - b.y0) * u + Math.sin(Math.PI * u) * 0.7;
  if (u >= 1) {
    F.landed = { x: b.x1, y: b.y1, z: b.z1 };
    F.flying = null;
    F.events.push({ type: 'berryLand', x: b.x1, z: b.z1 });
  }
}
