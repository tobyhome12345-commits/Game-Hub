// =============================================================
//  BOT BRAIN — how the Neon Strike bots see, think, move and aim
// =============================================================
//  Every bot runs the same loop every physics step:
//    1. PERCEIVE  — vision cone + line of sight with a NOTICE METER
//                   (far away, edge of view, standing still or
//                   crouched = slower to spot), hearing, getting hit,
//                   teammates' callouts, grenades they saw or heard.
//                   Sounds, hits and callouts only give a ROUGH GUESS
//                   of where an enemy is — never their exact spot.
//    2. DECIDE    — score every option (attack, hunt, heal, grab
//                   power weapons, take cover, flank, support the
//                   player, roam, dodge grenades…) and do the best
//    3. MOVE      — follow A* paths with jumps/pads, strafe, slide,
//                   dash, hide-and-peek from cover, avoid teammates,
//                   get unstuck
//    4. AIM+SHOOT — pre-aim corners while walking, then human-like
//                   aim: reaction time, error that settles, leading
//                   targets, headshots, recoil control, bursts,
//                   reloads, weapon swaps, grenades
//  Difficulty only changes SKILL numbers, never health or damage.
// =============================================================

import { createNav, findCoverSpots, EDGE } from './nav.js';
import { WEAPONS, GRENADE, currentId } from './weapons.js';
import { eyeHeight, bodyHeight, STYLES } from './movement.js';

//  reaction   seconds from "spotted you" to first shot (before random ±25%)
//  aimErr     how far off a fresh aim starts (radians); settle = how fast it fixes it
//  turn       max turn speed (radians/s); lead = aims ahead of runners (0..1)
//  bodyAim    where on the body they aim (fraction of height: 0.53 = chest, lower = belly)
//  head       chance to go for the head; headOnly = chance to shoot at a head
//             that's the ONLY visible part (beginners aim where the body "should" be)
//  ads        how often they aim down sights; adsRange = from how far (m) with non-scoped guns
//  recoilComp how well recoil is pulled down; tolerance = how on-target before firing
//  notice     how fast enemies get spotted (notice meter fill per second, centre of view, 20 m)
//  hearErr    sound guess error per metre of distance
//  hurtErr    how far off (radians) the "I got shot from over there" guess can be
//  preaim     chance to aim at corners while walking; placeErr = sloppy crosshair height (m)
//  peekSpeed  how quickly they pop back out of cover
//  jukeIQ     smart bots only hop/dash when it helps (close fights, under fire)
export const SKILL = {
  easy: {
    reaction: 0.85, aimErr: 0.15, settle: 0.75, turn: 2.4, lead: 0, bodyAim: 0.45, head: 0.04, headOnly: 0.3,
    grenade: 0.12, flank: 0.1, juke: 0.35, recoilComp: 0.1, tolerance: 1.3, ads: 0.1, adsRange: 22,
    notice: 1.4, hearErr: 0.35, hurtErr: 0.5, preaim: 0.25, placeErr: 0.45, peekSpeed: 0.8, jukeIQ: 0,
  },
  normal: {
    reaction: 0.4, aimErr: 0.095, settle: 1.6, turn: 5, lead: 0.6, bodyAim: 0.53, head: 0.18, headOnly: 0.75,
    grenade: 0.45, flank: 0.35, juke: 0.7, recoilComp: 0.5, tolerance: 1.05, ads: 0.5, adsRange: 18,
    notice: 5, hearErr: 0.24, hurtErr: 0.3, preaim: 0.65, placeErr: 0.22, peekSpeed: 1, jukeIQ: 0.5,
  },
  hard: {
    reaction: 0.18, aimErr: 0.045, settle: 3.4, turn: 9.5, lead: 0.7, bodyAim: 0.53, head: 0.5, headOnly: 1,
    grenade: 0.75, flank: 0.6, juke: 0.8, recoilComp: 0.75, tolerance: 1, ads: 0.65, adsRange: 8,
    notice: 8.5, hearErr: 0.12, hurtErr: 0.14, preaim: 0.95, placeErr: 0.05, peekSpeed: 1.25, jukeIQ: 1,
  },
};

export const PERSONAS = {
  aggressive: { aggro: 0.95, caution: 0.2, range: [4, 12], weapon: ['shotgun', 'smg'], mobility: 0.8, flanker: true },
  cautious: { aggro: 0.4, caution: 0.85, range: [16, 32], weapon: ['rifle'], mobility: 0.4 },
  sniper: { aggro: 0.45, caution: 0.6, range: [18, 50], weapon: ['marksman'], mobility: 0.3, high: true },
  runner: { aggro: 0.75, caution: 0.35, range: [8, 20], weapon: ['smg', 'rifle'], mobility: 1 },
};

const TAUNTS = ['GG', 'Too slow!', 'Pew pew!', 'Nice try!', 'Outplayed!', 'Boom!', 'Gotcha!', 'Easy!'];
const DEATH_LINES = ['Lucky shot!', "I'll be back!", 'Rematch!', 'Lag!', 'Ouch.'];

const TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.round(a / TAU);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// spots worth hanging around when nothing is happening
const HOTSPOTS = [
  [52, 52], [52, 30], [52, 74], [12, 36], [92, 68], [86, 34], [18, 70], [30, 30], [74, 74],
  [40, 46], [64, 58], [92, 18], [12, 86], [52, 12], [52, 92], [9, 30], [95, 74], [28, 60], [76, 44],
];
const HIGH_SPOTS = [[9, 36], [95, 68], [52, 52], [12, 44], [92, 60], [97, 35], [7, 69]];

export function createAI(sim, { difficulty = 'normal' } = {}) {
  const map = sim.map;
  const style = STYLES[sim.style];
  const nav = createNav(map, { jumpUp: sim.style === 'arena' ? 2.1 : 1.05, pads: style.pads ? map.pads : null });
  const covers = findCoverSpots(map);
  const skill = SKILL[difficulty];
  const R = sim.random;
  let pathBudget = 0;

  const eye = { x: 0, y: 0, z: 0 };

  // ---------------- setup ----------------
  function init(bot) {
    const persona = PERSONAS[bot.personality] || PERSONAS.cautious;
    bot.ai = {
      persona,
      memory: new Map(),
      spot: new Map(), // notice meter per enemy (0..1)
      callouts: [], // teammates' shouts on their way to us
      calledAt: new Map(),
      heard: new WeakSet(),
      nades: new WeakMap(), // grenades we know about → when we react
      lastPerceive: sim.time,
      target: null,
      visible: false,
      visibleSince: 0,
      reactAt: 0,
      headOnlyOk: true,
      errX: 0,
      errY: 0,
      goal: null,
      goalType: 'roam',
      path: null,
      pathIdx: 0,
      repathAt: 0,
      thinkAt: R() * 0.3,
      perceiveAt: R() * 0.2,
      jukeDir: R() < 0.5 ? -1 : 1,
      jukeAt: 0,
      burst: 0,
      burstPause: 0,
      lastPos: { x: 0, z: 0, t: 0 },
      stuck: 0,
      jumpedFor: -1,
      peekAt: 0,
      coverPeek: null, // hide / peek cycle while in cover
      coverSince: 0,
      lookPt: null, // corner we're pre-aiming
      lookUntil: 0,
      grenadeAt: 4 + R() * 6,
      roamAt: 0,
      hurtFrom: null,
      hurtTime: -99,
      lastHp: 100,
      wantsPower: true,
      chosenWeaponAt: 0,
      fireHold: 0,
      adsDecideAt: 0,
      adsWant: false,
      lastClearShot: 0,
      attackSince: 0,
      idleSince: 0,
      idleX: 0,
      idleZ: 0,
    };
  }

  // ---------------- 1. PERCEPTION ----------------
  function memOf(bot, enemy) {
    let m = bot.ai.memory.get(enemy.id);
    if (!m) {
      m = { x: 0, y: 0, z: 0, vx: 0, vz: 0, time: -99, seen: false, part: 'chest', err: 0, centre: 1, expected: false };
      bot.ai.memory.set(enemy.id, m);
    }
    return m;
  }

  // we SAW them: exact position and movement
  function remember(bot, enemy, part = 'chest') {
    const m = memOf(bot, enemy);
    m.part = part;
    m.x = enemy.m.pos.x;
    m.y = enemy.m.pos.y;
    m.z = enemy.m.pos.z;
    m.vx = enemy.m.vel.x;
    m.vz = enemy.m.vel.z;
    m.time = sim.time;
    m.seen = true;
    m.err = 0;
  }

  // we only HEARD / FELT / WERE TOLD: a rough guess, off by up to `jitter` metres
  function rememberGuess(bot, enemy, x, y, z, jitter, time = sim.time, err = jitter) {
    const m = memOf(bot, enemy);
    const a = R() * TAU;
    const r = jitter * Math.sqrt(R());
    m.x = clamp(x + Math.cos(a) * r, 1, map.W - 1);
    m.z = clamp(z + Math.sin(a) * r, 1, map.D - 1);
    m.y = y;
    m.vx = m.vz = 0;
    m.time = time;
    m.seen = false;
    m.part = 'chest';
    m.err = err;
  }

  const see = { part: 'chest', dist: 0, centre: 1, cone: true };
  function canSee(bot, o) {
    sim.eye(bot, eye);
    const dx = o.m.pos.x - eye.x;
    const dz = o.m.pos.z - eye.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 75) return null;
    // vision cone (110°). Behind you: only someone close who isn't sneaking (crouched)
    const fx = -Math.sin(bot.m.yaw);
    const fz = -Math.cos(bot.m.yaw);
    const cos = (dx * fx + dz * fz) / (dist || 1);
    const cone = cos >= 0.57;
    if (!cone && (dist > 4 || o.m.crouching)) return null;
    const oy = o.m.pos.y;
    let part = null;
    if (map.los(eye.x, eye.y, eye.z, o.m.pos.x, oy + bodyHeight(o.m) * 0.53, o.m.pos.z)) part = 'chest';
    else if (map.los(eye.x, eye.y, eye.z, o.m.pos.x, oy + eyeHeight(o.m) + 0.03, o.m.pos.z)) part = 'head';
    if (!part) return null;
    see.part = part;
    see.dist = dist;
    see.cone = cone;
    see.centre = cone ? (cos - 0.57) / 0.43 : 0; // 1 = dead centre, 0 = edge of view
    return see;
  }

  // how fast the notice meter fills (per second) for this enemy right now
  function noticeRate(o, v, expected) {
    let r = skill.notice;
    r *= v.cone ? 0.3 + 0.7 * v.centre : 0.3; // edge of view is slow
    r *= v.dist < 5 ? 4 : clamp(30 / (v.dist + 10), 0.35, 1.6); // far away is slow
    const om = o.m;
    const speed = Math.hypot(om.vel.x, om.vel.z);
    if (!om.onGround) r *= 1.3; // jumping catches the eye
    else if (speed > 5.5) r *= 1.4; // so does running
    else if (speed < 0.5) r *= 0.6; // standing still is sneaky
    if (om.crouching) r *= 0.75;
    if (sim.time - o.lastShotTime < 0.4) r *= 2.5; // muzzle flash!
    if (v.part === 'head') r *= 0.6; // just a head over cover
    if (expected) r *= 2.2; // we were looking for them
    return r;
  }

  function perceive(bot) {
    const ai = bot.ai;
    const tick = clamp(sim.time - ai.lastPerceive, 0.05, 0.5);
    ai.lastPerceive = sim.time;
    const hurt = sim.time - ai.hurtTime < 1.5;

    // teammates' callouts arrive a moment later, and a little off
    for (let i = ai.callouts.length - 1; i >= 0; i--) {
      const c = ai.callouts[i];
      if (sim.time < c.at) continue;
      ai.callouts.splice(i, 1);
      if (!c.o.alive) continue;
      const m = ai.memory.get(c.o.id);
      if (m && m.time >= c.t) continue; // we already know something newer
      rememberGuess(bot, c.o, c.x, c.y, c.z, 2 + R() * 1.5, c.t);
    }

    // eyes: fill the notice meter; only a full meter means "I see you"
    for (const o of sim.actors) {
      if (!o.alive || !sim.enemies(bot, o)) {
        ai.spot.delete(o.id);
        continue;
      }
      const v = canSee(bot, o);
      if (!v) {
        const s = ai.spot.get(o.id);
        if (s) ai.spot.set(o.id, Math.max(0, s - tick * 0.5));
        continue;
      }
      const m = ai.memory.get(o.id);
      const tracking = m && m.seen && sim.time - m.time < 0.6; // still following them
      let expected = false;
      if (!tracking) {
        expected = hurt || !!(m && sim.time - m.time < 4 && Math.hypot(m.x - o.m.pos.x, m.z - o.m.pos.z) < Math.max(6, m.err * 1.2));
        const s = (ai.spot.get(o.id) || 0) + tick * noticeRate(o, v, expected);
        ai.spot.set(o.id, Math.min(1, s));
        if (s < 1) continue;
      }
      const centre = v.cone ? v.centre : 0;
      remember(bot, o, v.part);
      if (!tracking) {
        const mm = ai.memory.get(o.id);
        mm.centre = centre;
        mm.expected = expected;
      }
      // shout it out to teammates (they hear it a moment later)
      if (sim.rules.teams) {
        for (const mate of sim.actors) {
          if (mate === bot || !mate.isBot || !mate.alive || mate.team !== bot.team) continue;
          if (!mate.ai.memory) init(mate);
          if (sim.time - (mate.ai.calledAt.get(o.id) ?? -99) < 0.8) continue;
          const known = mate.ai.memory.get(o.id);
          if (known && known.seen && sim.time - known.time < 0.5) continue; // they can see them too
          mate.ai.calledAt.set(o.id, sim.time);
          mate.ai.callouts.push({ o, x: o.m.pos.x, y: o.m.pos.y, z: o.m.pos.z, t: sim.time, at: sim.time + 0.4 + R() * 0.5 });
        }
      }
    }

    // ears: gunshots, explosions, running feet — a rough idea of where
    for (const n of sim.noises) {
      if (ai.heard.has(n)) continue;
      ai.heard.add(n);
      const a = n.actor;
      if (!a || a === bot || !a.alive || !sim.enemies(bot, a)) continue;
      const d = Math.hypot(n.x - bot.m.pos.x, n.z - bot.m.pos.z);
      if (d > n.radius) continue;
      const boom = n.kind === 'boom'; // you hear the blast, not who threw it
      const err = (boom ? 6 : n.kind === 'step' ? 1 : 1.5) + d * skill.hearErr * (boom ? 1.5 : 1);
      const m = ai.memory.get(a.id);
      const age = m ? sim.time - m.time : 99;
      if (m && m.seen && age < 1.5) continue; // eyes beat ears
      if (m && age < 0.8 && err > m.err * 0.6) continue; // nothing much new
      rememberGuess(bot, a, n.x, n.y ?? bot.m.pos.y, n.z, err);
    }

    // getting shot: you feel which way it came from, roughly (like the player's damage arrow)
    if (bot.lastHitBy && bot.lastHitTime > ai.hurtTime && bot.lastHitBy !== bot) {
      ai.hurtTime = bot.lastHitTime;
      const o = (ai.hurtFrom = bot.lastHitBy);
      const m = ai.memory.get(o.id);
      if (o.alive && !(m && m.seen && sim.time - m.time < 0.6)) {
        const dx = o.m.pos.x - bot.m.pos.x;
        const dz = o.m.pos.z - bot.m.pos.z;
        const d = Math.hypot(dx, dz);
        const ang = Math.atan2(dz, dx) + (R() - 0.5) * 2 * skill.hurtErr;
        const dd = d * (0.7 + R() * 0.6);
        rememberGuess(bot, o, bot.m.pos.x + Math.cos(ang) * dd, o.m.pos.y, bot.m.pos.z + Math.sin(ang) * dd, 0, sim.time, 2 + d * 0.3);
      }
      ai.errX += (R() - 0.5) * 0.08; // flinch throws your aim off a little
      ai.errY += (R() - 0.5) * 0.06;
    }

    // grenades: only ones we see, hear clink nearby, or that land at our feet
    for (const p of sim.projectiles) {
      if (p.kind !== 'grenade' || ai.nades.has(p)) continue;
      const d = Math.hypot(p.x - bot.m.pos.x, p.z - bot.m.pos.z);
      if (d > 25) continue;
      let noticed = p.owner === bot || d < 3 || (p.bouncedAt !== undefined && sim.time - p.bouncedAt < 0.6 && d < 14);
      if (!noticed) {
        sim.eye(bot, eye);
        const cos = ((p.x - eye.x) * -Math.sin(bot.m.yaw) + (p.z - eye.z) * -Math.cos(bot.m.yaw)) / (d || 1);
        noticed = cos >= 0.57 && map.los(eye.x, eye.y, eye.z, p.x, p.y + 0.1, p.z);
      }
      if (noticed) ai.nades.set(p, sim.time + (p.owner === bot ? 0 : skill.reaction * 0.6));
    }

    // forget old stuff
    for (const [id, m] of ai.memory) {
      const o = sim.actors[id];
      if (!o.alive || sim.time - m.time > 10) ai.memory.delete(id);
    }
  }

  function pickTarget(bot) {
    const ai = bot.ai;
    let best = null;
    let bestScore = -Infinity;
    for (const [id, m] of ai.memory) {
      const o = sim.actors[id];
      if (!o.alive) continue;
      const vis = m.seen && sim.time - m.time < 0.35;
      const d = Math.hypot(m.x - bot.m.pos.x, m.z - bot.m.pos.z);
      let score = (vis ? 100 : 0) - d * 0.8 - (sim.time - m.time) * 6;
      if (o === ai.target) score += 15; // don't flip-flop
      if (o === ai.hurtFrom && sim.time - ai.hurtTime < 3) score += 25; // shoot back!
      if (o.hp < 40) score += 10;
      if (o.protect > 0) score -= 40;
      if (score > bestScore) {
        bestScore = score;
        best = o;
      }
    }
    if (best !== ai.target) {
      ai.target = best;
      ai.visibleSince = sim.time;
      // fresh target = fresh aim error (people miss left/right more than up/down,
      // and not always high — a high start "sweeps" down through the head)
      const e = skill.aimErr * (1.2 + R() * 0.6);
      ai.errX = (R() < 0.5 ? -1 : 1) * e;
      ai.errY = (R() - 0.5) * e * 0.7;
    }
    const m = best ? ai.memory.get(best.id) : null;
    const nowVisible = !!(m && m.seen && sim.time - m.time < 0.35);
    if (nowVisible && !ai.visible) {
      // reaction time before shooting: longer if they popped up at the edge of view,
      // shorter if we were expecting them there
      ai.visibleSince = sim.time;
      let react = skill.reaction * (0.75 + R() * 0.5) * (1 + 0.35 * (1 - m.centre));
      if (m.expected) react *= 0.75;
      ai.reactAt = sim.time + react;
      ai.headOnlyOk = R() < skill.headOnly;
    }
    ai.visible = nowVisible;
  }

  // ---------------- 2. DECISIONS ----------------
  function nearestPickup(bot, types, maxD) {
    let best = null;
    let bd = maxD;
    for (const p of sim.pickups) {
      if (!p.active || !types.includes(p.type)) continue;
      const d = Math.hypot(p.x - bot.m.pos.x, p.z - bot.m.pos.z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  // a spot behind something tall, between us and where we THINK the threat is
  function findCover(bot, threat) {
    let best = null;
    let bestScore = Infinity;
    const bx = bot.m.pos.x;
    const bz = bot.m.pos.z;
    const ty = threat.y + 1.5;
    let checked = 0;
    for (const c of covers) {
      const d = Math.hypot(c.x - bx, c.z - bz);
      if (d > 14 || d < 1) continue;
      const td = Math.hypot(c.x - threat.x, c.z - threat.z);
      if (td < 6) continue;
      // the wall should be between the cover spot and the threat
      const toT = { x: threat.x - c.x, z: threat.z - c.z };
      if (toT.x * c.wx + toT.z * c.wz < 0) continue;
      if (++checked > 30) break;
      if (map.los(threat.x, ty, threat.z, c.x, c.y + (c.tall ? 1.4 : 0.9), c.z)) continue;
      const score = d - td * 0.15;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  function flankPoint(bot, t) {
    // a spot ~14 m from the target, off to the side of our current angle, with line of sight
    const dx = bot.m.pos.x - t.x;
    const dz = bot.m.pos.z - t.z;
    const base = Math.atan2(dz, dx);
    for (let k = 0; k < 6; k++) {
      const ang = base + (R() < 0.5 ? -1 : 1) * (0.9 + R() * 0.8);
      const r = 10 + R() * 8;
      const x = clamp(t.x + Math.cos(ang) * r, 5, 99);
      const z = clamp(t.z + Math.sin(ang) * r, 5, 99);
      const y = map.heightAt(x, z);
      if (y > 6) continue;
      if (map.los(x, y + 1.5, z, t.x, t.y + 1.2, t.z)) return { x, z };
    }
    return null;
  }

  function supportPlayer(bot) {
    if (!sim.rules.teams) return null;
    return sim.actors.find((a) => !a.isBot && a.alive && a.team === bot.team) || null;
  }

  function decide(bot) {
    const ai = bot.ai;
    const P = ai.persona;
    const t = ai.target;
    const tm = t ? ai.memory.get(t.id) : null;
    const hp = bot.hp + bot.armor * 0.5;
    const options = [];
    const add = (type, u, goal) => options.push({ type, u, goal });

    // dodge live grenades we know about — top priority
    for (const p of sim.projectiles) {
      if (p.kind !== 'grenade' || p.life > 1.8) continue;
      const known = ai.nades.get(p);
      if (known === undefined || sim.time < known) continue;
      const d = Math.hypot(p.x - bot.m.pos.x, p.z - bot.m.pos.z);
      if (d < GRENADE.radius + 1) {
        const ax = bot.m.pos.x - p.x;
        const az = bot.m.pos.z - p.z;
        const l = Math.hypot(ax, az) || 1;
        add('evade', 3, { x: clamp(bot.m.pos.x + (ax / l) * 8, 5, 99), z: clamp(bot.m.pos.z + (az / l) * 8, 5, 99) });
      }
    }

    if (t && ai.visible) {
      const d = Math.hypot(tm.x - bot.m.pos.x, tm.z - bot.m.pos.z);
      if (ai.goalType !== 'attack') ai.attackSince = sim.time;
      const noShot = sim.time - Math.max(ai.lastClearShot, ai.attackSince) > 2.5;
      add('attack', 0.8 + P.aggro * 0.4 - (hp < 40 ? 0.5 * P.caution : 0) - (noShot ? 0.6 : 0), null);
      if (noShot) {
        // can see them but can't hit them (bad angle / too far): move!
        const f = R() < 0.5 ? flankPoint(bot, tm) : null;
        add(f ? 'flank' : 'push', 0.85, f || { x: tm.x, z: tm.z });
      }
      // hurt: find cover (or a better spot, if we got hit while HIDING — this one isn't working;
      // getting tagged while peeking is normal and the hold option below keeps us here)
      if (hp < 45 && ai.hurtTime > sim.time - 2 && (!ai.coverPeek || ai.coverPeek.exposed)) {
        const c = findCover(bot, tm);
        if (c) add('cover', 0.75 + P.caution * 0.5 + (hp < 25 ? 0.3 : 0), { x: c.x, z: c.z, wx: c.wx, wz: c.wz, tall: c.tall, cover: true });
      }
      // too far for my gun: close the distance (shotgunners sneak round the side)
      if (d > P.range[1] * 1.4 && P.aggro > 0.6) {
        const f = P.flanker && d > 18 ? flankPoint(bot, tm) : null;
        add(f ? 'flank' : 'push', 0.7 + (f ? 0.35 : 0), f || { x: tm.x, z: tm.z });
      }
    } else if (t && tm && sim.time - tm.time < 9) {
      const age = sim.time - tm.time;
      const there = Math.hypot(tm.x - bot.m.pos.x, tm.z - bot.m.pos.z) < 3;
      if (there) {
        // they're not here any more: search nearby (wider if we only had a rough guess)
        if (!ai.searchSpot || Math.hypot(ai.searchSpot.x - bot.m.pos.x, ai.searchSpot.z - bot.m.pos.z) < 2) {
          const spread = Math.max(18, tm.err * 2.2);
          ai.searchSpot = { x: clamp(tm.x + (R() - 0.5) * spread, 5, 99), z: clamp(tm.z + (R() - 0.5) * spread, 5, 99) };
        }
        add('search', 0.5 + P.aggro * 0.2 - age * 0.03, ai.searchSpot);
      } else add('hunt', 0.55 + P.aggro * 0.25 - age * 0.03, { x: tm.x, z: tm.z });
      if (R() < skill.flank + (P.flanker ? 0.3 : 0) && age < 4) {
        const f = flankPoint(bot, tm);
        if (f) add('flank', 0.6 + skill.flank * 0.3, f);
      }
    }

    // already tucked in cover: stay a while (peeking out) while we heal up
    if (ai.goalType === 'cover' && ai.goal?.cover && sim.time - ai.coverSince < 7 && hp < 75 && tm && sim.time - tm.time < 8) {
      add('cover', 0.95 + P.caution * 0.4, ai.goal);
    }

    // pickups (hiding in cover? only dash out for health that's close by)
    if (hp < 60) {
      const h = nearestPickup(bot, ['health'], 45);
      const farFromCover = h && ai.goalType === 'cover' && ai.coverPeek && Math.hypot(h.x - bot.m.pos.x, h.z - bot.m.pos.z) > 12;
      if (h) add('heal', 0.55 + (60 - hp) / 60 + P.caution * 0.2 - (ai.visible ? 0.25 : 0) - (farFromCover ? 0.35 : 0), { x: h.x, z: h.z });
    }
    if (bot.armor < 50) {
      const a = nearestPickup(bot, ['armor'], 38);
      if (a) add('armor', 0.5 + (ai.visible ? -0.3 : 0), { x: a.x, z: a.z });
    }
    if (!bot.arsenal.slots[2]) {
      const pw = nearestPickup(bot, ['rail', 'nova'], 50);
      if (pw) add('power', 0.55 + P.aggro * 0.15 - (ai.visible ? 0.3 : 0), { x: pw.x, z: pw.z });
    }
    const prim = bot.arsenal.slots[0];
    const pa = bot.arsenal.ammo[prim];
    if (pa.reserve + pa.mag < WEAPONS[prim].mag * 1.5) {
      const am = nearestPickup(bot, ['ammo'], 50);
      if (am) add('ammo', 0.65 - (ai.visible ? 0.2 : 0), { x: am.x, z: am.z });
    }

    // stick with the human teammate (2v2)
    const buddy = supportPlayer(bot);
    if (buddy && !ai.visible) {
      const d = Math.hypot(buddy.m.pos.x - bot.m.pos.x, buddy.m.pos.z - bot.m.pos.z);
      if (d > 12) add('support', 0.5 + Math.min(0.3, (d - 12) / 40), { x: buddy.m.pos.x, z: buddy.m.pos.z });
    }

    // nothing to do: roam somewhere interesting
    if (!ai.goal || ai.goalType !== 'roam' || sim.time > ai.roamAt) {
      const spots = P.high && R() < 0.6 ? HIGH_SPOTS : HOTSPOTS;
      const s = spots[(R() * spots.length) | 0];
      add('roam', 0.25, { x: s[0] + (R() - 0.5) * 4, z: s[1] + (R() - 0.5) * 4, fresh: true });
    } else {
      add('roam', 0.25, ai.goal);
    }

    options.sort((a, b) => b.u - a.u);
    const pick = options[0];
    if (pick.type === 'roam' && pick.goal?.fresh) ai.roamAt = sim.time + 8 + R() * 8;
    setGoal(bot, pick.type, pick.goal);
  }

  function setGoal(bot, type, goal) {
    const ai = bot.ai;
    const changed = type !== ai.goalType || !goal !== !ai.goal || (goal && ai.goal && Math.hypot(goal.x - ai.goal.x, goal.z - ai.goal.z) > 3);
    ai.goalType = type;
    ai.goal = goal;
    if (changed) {
      ai.path = null;
      ai.repathAt = 0;
      ai.coverPeek = null;
      if (type === 'cover') ai.coverSince = sim.time;
    }
  }

  // ---------------- 3. MOVEMENT ----------------
  function ensurePath(bot) {
    const ai = bot.ai;
    if (!ai.goal) return;
    if (ai.path && sim.time < ai.repathAt) return;
    if (pathBudget <= 0) return;
    pathBudget--;
    // standing goal for moving targets: refresh often
    ai.path = nav.findPath(bot.m.pos.x, bot.m.pos.z, ai.goal.x, ai.goal.z);
    ai.pathIdx = 0;
    ai.jumpedFor = -1;
    ai.repathAt = sim.time + (['support', 'hunt', 'push'].includes(ai.goalType) ? 1.2 : 3);
    if (!ai.path) {
      // unreachable goal: give up on it
      ai.goal = null;
      ai.roamAt = 0;
    }
  }

  function followPath(bot, out) {
    const ai = bot.ai;
    const path = ai.path;
    out.x = out.z = 0;
    out.jump = false;
    if (!path || ai.pathIdx >= path.length) return false;
    const m = bot.m;
    let wp = path[ai.pathIdx];
    let dx = wp.x - m.pos.x;
    let dz = wp.z - m.pos.z;
    let d = Math.hypot(dx, dz);
    const last = ai.pathIdx === path.length - 1;
    if (d < (last ? 0.6 : 0.75)) {
      ai.pathIdx++;
      if (ai.pathIdx >= path.length) return false;
      wp = path[ai.pathIdx];
      dx = wp.x - m.pos.x;
      dz = wp.z - m.pos.z;
      d = Math.hypot(dx, dz);
    }
    out.x = dx / (d || 1);
    out.z = dz / (d || 1);
    // jump up ledges
    if (wp.type === EDGE.JUMP && d < 1.4) {
      if (ai.jumpedFor !== ai.pathIdx && m.onGround) {
        out.jump = true;
        ai.jumpedFor = ai.pathIdx;
      } else if (!m.onGround && m.vel.y < 1.5 && m.pos.y + 0.4 < map.heightAt(wp.x, wp.z)) {
        out.jump = true; // double jump (Arena)
      }
    }
    return true;
  }

  // keep bots from bumping into each other
  function separation(bot, out) {
    for (const o of sim.actors) {
      if (o === bot || !o.alive) continue;
      const dx = bot.m.pos.x - o.m.pos.x;
      const dz = bot.m.pos.z - o.m.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 1.6 && d2 > 1e-4) {
        const d = Math.sqrt(d2);
        out.x += (dx / d) * (1.3 - d) * 1.5;
        out.z += (dz / d) * (1.3 - d) * 1.5;
      }
    }
  }

  // is it safe to step this way? (no wall, no big drop)
  function safeDir(bot, x, z) {
    const px = bot.m.pos.x + x * 1.1;
    const pz = bot.m.pos.z + z * 1.1;
    if (map.overlaps(px, pz, 0.4, bot.m.pos.y)) return false;
    return map.heightAt(px, pz) > bot.m.pos.y - 1.8;
  }

  // ---- cover: hide (crouch + reload), then peek out for a moment, repeat ----
  function hideTime(bot) {
    return ((0.9 + R() * 1.1) * (0.8 + bot.ai.persona.caution * 0.4)) / skill.peekSpeed;
  }

  // tall cover: lean out to whichever side can see the threat
  function pickPeekSide(bot, g, pk) {
    pk.sx = pk.sz = 0;
    if (!g.tall) return; // low cover: just stand up and look over it
    const ai = bot.ai;
    const tm = ai.target ? ai.memory.get(ai.target.id) : null;
    const y = bot.m.pos.y;
    const first = R() < 0.5 ? -1 : 1;
    let fallback = null;
    for (const s of [first, -first]) {
      const sx = -g.wz * s;
      const sz = g.wx * s;
      const ox = g.x + sx * 1.1;
      const oz = g.z + sz * 1.1;
      if (map.overlaps(ox, oz, 0.4, y) || Math.abs(map.heightAt(ox, oz) - y) > map.STEP) continue;
      if (!tm || map.los(ox, y + 1.55, oz, tm.x, tm.y + 1.2, tm.z)) {
        pk.sx = sx;
        pk.sz = sz;
        return;
      }
      fallback = fallback || [sx, sz];
    }
    if (fallback) [pk.sx, pk.sz] = fallback;
  }

  const coverMove = { x: 0, z: 0 };
  function coverStep(bot, g, moving) {
    const ai = bot.ai;
    const m = bot.m;
    const inp = bot.input;
    const dg = Math.hypot(g.x - m.pos.x, g.z - m.pos.z);
    let pk = ai.coverPeek;
    if (!pk || Math.hypot(pk.gx - g.x, pk.gz - g.z) > 1) {
      if (dg > 1 && (moving || dg > 2.5)) return null; // still on the way there
      pk = ai.coverPeek = { gx: g.x, gz: g.z, phase: 'hide', until: sim.time + hideTime(bot), start: sim.time, hp: bot.hp, sx: 0, sz: 0, exposed: false };
    }
    coverMove.x = coverMove.z = 0;
    const ars = bot.arsenal;
    const id = currentId(ars);
    const ammo = ars.ammo[id];
    if (pk.phase === 'hide') {
      inp.crouch = true;
      // shot while ducked down (after a moment to get low)? this cover isn't hiding us
      if (bot.hp < pk.hp - 0.5 && sim.time - pk.start > 0.4) pk.exposed = true;
      if (ammo.mag < WEAPONS[id].mag && ammo.reserve > 0) inp.reload = true;
      if (dg > 0.35) {
        // slip back in behind the wall
        coverMove.x = (g.x - m.pos.x) / dg;
        coverMove.z = (g.z - m.pos.z) / dg;
      }
      if (sim.time > pk.until && ars.reloading <= 0 && ars.switching <= 0 && ammo.mag > 0) {
        pk.phase = 'peek';
        pk.start = sim.time;
        pk.until = sim.time + 0.6 + R() * 0.7;
        pk.hp = bot.hp;
        pickPeekSide(bot, g, pk);
      }
      return coverMove;
    }
    // peeking: stand up / lean out; stay a little longer while trading shots
    if (ai.visible && sim.time - ai.lastClearShot < 0.3) pk.until = Math.max(pk.until, Math.min(sim.time + 0.3, pk.start + 1.6));
    if (bot.hp < pk.hp - 0.5 || sim.time > pk.until) {
      // got hit, or done looking: duck back down
      pk.phase = 'hide';
      pk.start = sim.time;
      pk.hp = bot.hp;
      pk.until = sim.time + hideTime(bot);
      inp.crouch = true;
      return coverMove;
    }
    inp.crouch = false;
    if (pk.sx || pk.sz) {
      const tx = g.x + pk.sx * 1.1;
      const tz = g.z + pk.sz * 1.1;
      const d = Math.hypot(tx - m.pos.x, tz - m.pos.z);
      if (d > 0.2) {
        coverMove.x = (tx - m.pos.x) / d;
        coverMove.z = (tz - m.pos.z) / d;
      }
    }
    return coverMove;
  }

  // ---------------- 4. AIM + SHOOT ----------------
  function chooseWeapon(bot, dist) {
    const ars = bot.arsenal;
    if (sim.time < bot.ai.chosenWeaponAt) return;
    bot.ai.chosenWeaponAt = sim.time + 0.6;
    const has = (s) => ars.slots[s] && (ars.ammo[ars.slots[s]].mag > 0 || ars.ammo[ars.slots[s]].reserve > 0);
    let want = 0;
    const power = ars.slots[2];
    if (power && has(2)) {
      if (power === 'rail') want = 2;
      else if (power === 'nova' && dist > 6 && dist < 40) want = 2;
    }
    const prim = ars.slots[0];
    if (want === 0) {
      const ammo = ars.ammo[prim];
      // primary empty mid-fight: pistol is faster than reloading
      if (ammo.mag === 0 && bot.ai.visible && dist < 30) want = 1;
      else if (prim === 'shotgun' && dist > 18) want = 1;
      else if (!has(0)) want = 1;
    }
    if (want !== ars.current) bot.input.slot = want;
  }

  // ---- pre-aim: when nobody's in sight, aim where enemies would pop out ----
  const rayHit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
  const FAN = 12;
  const fanD = new Float32Array(FAN + 1);
  const rayLen = (yaw, max) => (map.raycast(eye.x, eye.y, eye.z, -Math.sin(yaw), 0, -Math.cos(yaw), max, rayHit) ? rayHit.t : max);

  function checkAngles(bot, baseYaw, sprinting) {
    const ai = bot.ai;
    sim.eye(bot, eye);
    const span = sprinting ? 1.13 : 1.57; // ±65° while sprinting (so we can still sprint), else ±90°
    const step = (2 * span) / FAN;
    for (let k = 0; k <= FAN; k++) fanD[k] = rayLen(baseYaw - span + k * step, 45);
    // an enemy we heard or saw a while ago? check their side first
    let memYaw = null;
    for (const m of ai.memory.values()) {
      if (sim.time - m.time < 10) {
        memYaw = Math.atan2(-(m.x - eye.x), -(m.z - eye.z));
        break;
      }
    }
    // corners = a short ray right next to a much longer one (open space behind a wall edge)
    let best = null;
    let bestScore = -Infinity;
    for (let k = 0; k < FAN; k++) {
      const a = fanD[k];
      const b = fanD[k + 1];
      const near = Math.min(a, b);
      const far = Math.max(a, b);
      if (!(far > near * 1.8 && far - near > 6 && near > 1.5 && near < 30)) continue;
      let yN = baseYaw - span + (a < b ? k : k + 1) * step;
      let yF = baseYaw - span + (a < b ? k + 1 : k) * step;
      const mid = (yN + yF) / 2; // one extra ray to find the edge more exactly
      if (rayLen(mid, 45) > near * 1.5) yF = mid;
      else yN = mid;
      const yaw = yF * 0.7 + yN * 0.3; // just past the corner
      let score = 1.5 - Math.abs(wrap(yaw - baseYaw)) * 0.6 - near * 0.02 + R() * 0.4;
      if (memYaw !== null && Math.abs(wrap(yaw - memYaw)) < 0.6) score += 0.8;
      if (score > bestScore) {
        bestScore = score;
        best = { yaw, r: near + 1.5 };
      }
    }
    if (!best) {
      // no corners: watch the longest open line near where we're heading
      let bk = FAN / 2;
      for (let k = FAN / 2 - 3; k <= FAN / 2 + 3; k++) if (fanD[k] > fanD[bk]) bk = k;
      best = { yaw: baseYaw - span + bk * step, r: Math.min(fanD[bk], 25) };
    }
    const x = clamp(eye.x - Math.sin(best.yaw) * best.r, 1, map.W - 1);
    const z = clamp(eye.z - Math.cos(best.yaw) * best.r, 1, map.D - 1);
    // head height of someone standing there (sloppier bots aim a bit low)
    const y = clamp(map.heightAt(x, z) + 1.55, eye.y - 3, eye.y + 3) + (R() - 0.65) * skill.placeErr * 2;
    return { x, y, z };
  }

  function planLook(bot) {
    const ai = bot.ai;
    ai.lookUntil = sim.time + 0.7 + R() * 0.6;
    ai.lookPt = null;
    if (R() >= skill.preaim) return; // just look where we're walking
    let yaw = bot.m.yaw;
    if (ai.path && ai.pathIdx < ai.path.length) {
      const wp = ai.path[ai.pathIdx];
      const dx = wp.x - bot.m.pos.x;
      const dz = wp.z - bot.m.pos.z;
      if (dx * dx + dz * dz > 0.25) yaw = Math.atan2(-dx, -dz);
    }
    ai.lookPt = checkAngles(bot, yaw, bot.input.sprint);
  }

  function aimAndShoot(bot, dt) {
    const ai = bot.ai;
    const inp = bot.input;
    const t = ai.target;
    const m = bot.m;
    inp.fire = false;
    inp.aim = false;
    const tm = t ? ai.memory.get(t.id) : null;
    sim.eye(bot, eye);

    // where should we look?
    let lx;
    let ly;
    let lz;
    const age = tm ? sim.time - tm.time : 99;
    if (t && tm && (ai.visible || age < 3 || (ai.goalType === 'cover' && age < 8))) {
      const dist = Math.hypot(tm.x - eye.x, tm.z - eye.z);
      const w = WEAPONS[currentId(bot.arsenal)];
      // lead moving targets (bullets are instant, but humans react late)
      let lead = skill.lead * 0.12;
      if (w.rocket) lead = (dist / w.rocket.speed) * (0.5 + skill.lead * 0.5);
      const visibleNow = ai.visible;
      const tx = (visibleNow ? t.m.pos.x : tm.x) + tm.vx * lead;
      const tz = (visibleNow ? t.m.pos.z : tm.z) + tm.vz * lead;
      const ty = visibleNow ? t.m.pos.y : tm.y;
      // aim at whatever part we can actually see (only the head pokes over cover? good bots aim
      // there; beginners aim where the body "should" be — at the cover — and hold fire)
      const headOnly = tm.part === 'head';
      const head = (ai.wantHead ?? false) || (headOnly && ai.headOnlyOk);
      const aimH = w.rocket && !headOnly ? 0.3 : head ? eyeHeight(t.m) + 0.03 : headOnly ? eyeHeight(t.m) - 0.3 : bodyHeight(t.m) * skill.bodyAim;
      lx = tx;
      ly = ty + aimH;
      lz = tz;
      if (!visibleNow) ly = tm.y + 1.4;
      chooseWeapon(bot, dist);
      // scope / ADS at range (decided every ~1.5 s so it doesn't flicker)
      if (sim.time > ai.adsDecideAt) {
        ai.adsDecideAt = sim.time + 1 + R();
        ai.adsWant = R() < skill.ads + (w.scope ? 0.3 : 0);
      }
      inp.aim = visibleNow && ai.adsWant && dist > (w.scope ? 12 : skill.adsRange);
      ai.lookUntil = 0; // re-check corners as soon as the fight's over
    } else {
      if (sim.time > ai.lookUntil) planLook(bot);
      if (ai.lookPt) {
        // pre-aim the corner an enemy would pop out of
        lx = ai.lookPt.x;
        ly = ai.lookPt.y;
        lz = ai.lookPt.z;
      } else if (ai.path && ai.pathIdx < ai.path.length) {
        // look where we're going
        const wp = ai.path[Math.min(ai.pathIdx + 1, ai.path.length - 1)];
        lx = wp.x;
        lz = wp.z;
        ly = map.heightAt(wp.x, wp.z) + 1.6;
      } else {
        // look around a bit
        lx = eye.x - Math.sin(m.yaw + Math.sin(sim.time * 0.7 + bot.id) * 0.8) * 10;
        lz = eye.z - Math.cos(m.yaw + Math.sin(sim.time * 0.7 + bot.id) * 0.8) * 10;
        ly = eye.y;
      }
    }

    // aim error settles while tracking; moving makes it wobble
    const settle = Math.exp(-skill.settle * dt * (ai.visible ? 1 : 0.3));
    ai.errX *= settle;
    ai.errY *= settle;
    const wobble = (Math.hypot(m.vel.x, m.vel.z) / 9) * 0.012 + (m.onGround ? 0 : 0.02);
    ai.errX += (R() - 0.5) * wobble;
    ai.errY += (R() - 0.5) * wobble * 0.7;

    const dx = lx - eye.x;
    const dy = ly - eye.y;
    const dz = lz - eye.z;
    const flat = Math.hypot(dx, dz);
    const wantYaw = Math.atan2(-dx, -dz) + ai.errX;
    // counter the gun's recoil (better bots pull down harder)
    const wantPitch = Math.atan2(dy, flat) + ai.errY - bot.recoil.p * skill.recoilComp;
    const dYaw = wrap(wantYaw - m.yaw);
    const dPitch = wantPitch - m.pitch;
    const maxTurn = skill.turn * dt * (ai.visible ? 1 : 0.6);
    // smooth but capped turning (fast flicks get slower near the target)
    m.yaw += clamp(dYaw * Math.min(1, dt * 12), -maxTurn, maxTurn);
    m.pitch = clamp(m.pitch + clamp(dPitch * Math.min(1, dt * 12), -maxTurn, maxTurn), -1.4, 1.4);

    if (!t || !ai.visible || !tm) return;
    if (sim.time < ai.reactAt) return;
    if (t.protect > 0) return; // no point shooting spawn-protected players
    const dist = Math.hypot(tm.x - eye.x, tm.z - eye.z);

    // melee if they're right in our face
    if (dist < 1.9 && bot.arsenal.meleeCd <= 0 && R() < 0.15) {
      inp.melee = true;
      return;
    }

    // only shoot when roughly on target (target size shrinks with distance)
    const offYaw = Math.abs(wrap(Math.atan2(-dx, -dz) - m.yaw));
    const offPitch = Math.abs(Math.atan2(dy, flat) - m.pitch);
    const size = Math.atan2(0.55, Math.max(1, Math.hypot(flat, dy))) * 2.2 * skill.tolerance;
    if (offYaw > size + 0.02 || offPitch > size * 1.3 + 0.02) return;

    const w = WEAPONS[currentId(bot.arsenal)];
    const ammo = bot.arsenal.ammo[currentId(bot.arsenal)];
    if (w.rocket && dist < 5) return; // don't blow yourself up
    // is the bullet's path actually clear? (don't waste ammo on walls)
    if (!map.los(eye.x, eye.y, eye.z, lx, ly, lz)) return;
    // bursts with automatic weapons at range
    if (w.auto && dist > 22) {
      if (sim.time < ai.burstPause) return;
      ai.burst++;
      if (ai.burst > 4 + ((R() * 4) | 0)) {
        ai.burst = 0;
        ai.burstPause = sim.time + 0.2 + R() * 0.35;
        return;
      }
    }
    // semi-auto: tap the trigger (release between shots)
    if (!w.auto) {
      ai.fireHold = ai.fireHold ? 0 : 1;
      if (!ai.fireHold) return;
    }
    if (ammo.mag > 0) inp.fire = true;
    ai.lastClearShot = sim.time;
    // decide head or body for the next shot
    ai.wantHead = R() < skill.head;
  }

  // ---------------- grenades ----------------
  function maybeGrenade(bot) {
    const ai = bot.ai;
    if (sim.time < ai.grenadeAt || bot.arsenal.grenades <= 0 || !ai.target) return false;
    const tm = ai.memory.get(ai.target.id);
    if (!tm) return false;
    const d = Math.hypot(tm.x - bot.m.pos.x, tm.z - bot.m.pos.z);
    const hidden = !ai.visible && sim.time - tm.time < 3;
    // a group of enemies (that we know about) close together is a great target
    let group = 0;
    for (const m of ai.memory.values()) if (sim.time - m.time < 3 && Math.hypot(m.x - tm.x, m.z - tm.z) < 4) group++;
    if (!((hidden || group >= 2) && d > 8 && d < 26)) return false;
    if (R() > skill.grenade) {
      ai.grenadeAt = sim.time + 4;
      return false;
    }
    // throw in an arc toward them
    const yaw = Math.atan2(-(tm.x - bot.m.pos.x), -(tm.z - bot.m.pos.z));
    bot.m.yaw = yaw + (R() - 0.5) * 0.15;
    bot.m.pitch = clamp(0.15 + d * 0.018, 0.15, 0.7);
    bot.input.grenade = true;
    ai.grenadeAt = sim.time + 7 + R() * 6;
    return true;
  }

  // ---------------- the per-step think ----------------
  const move = { x: 0, z: 0, jump: false };
  function think(bot, dt) {
    if (!bot.ai.memory) init(bot);
    const ai = bot.ai;
    const inp = bot.input;
    const m = bot.m;

    // perception every ~0.2 s (staggered)
    if (sim.time >= ai.perceiveAt) {
      ai.perceiveAt = sim.time + 0.18 + R() * 0.06;
      perceive(bot);
      pickTarget(bot);
    }
    // decisions every ~0.3 s
    if (sim.time >= ai.thinkAt) {
      ai.thinkAt = sim.time + 0.28 + R() * 0.12;
      decide(bot);
    }

    // just respawned / killed someone: drop the old target if it's gone
    if (ai.target && !ai.target.alive) {
      ai.target = null;
      ai.visible = false;
    }

    // idle guard: standing around too long out of combat? find something to do
    if (Math.hypot(m.pos.x - ai.idleX, m.pos.z - ai.idleZ) > 1.5 || ai.visible) {
      ai.idleX = m.pos.x;
      ai.idleZ = m.pos.z;
      ai.idleSince = sim.time;
    } else if (sim.time - ai.idleSince > 4 && ai.goalType !== 'cover') {
      ai.idleSince = sim.time;
      const s2 = HOTSPOTS[(R() * HOTSPOTS.length) | 0];
      setGoal(bot, 'roam', { x: s2[0], z: s2[1] });
      ai.roamAt = sim.time + 10;
      ai.thinkAt = sim.time + 1.5;
    }

    ensurePath(bot);
    const moving = followPath(bot, move);
    inp.jump = move.jump;
    inp.sprint = false;
    inp.crouch = false;
    inp.dash = false;

    let mx = move.x;
    let mz = move.z;
    const t = ai.target;
    const tmem = t ? ai.memory.get(t.id) : null;
    // keep fighting through short "ducked out of view" moments
    const fighting = t && tmem && (ai.visible || (ai.goalType === 'attack' && sim.time - tmem.time < 1.2));
    const inCover = ai.goalType === 'cover' && ai.goal?.cover ? coverStep(bot, ai.goal, moving) : null;
    if (inCover) {
      // hiding / peeking (coverStep set crouch + reload)
      mx = inCover.x;
      mz = inCover.z;
    } else if (fighting && (ai.goalType === 'attack' || (ai.goalType === 'push' && !moving))) {
      // combat footwork: keep a good distance and juke side to side
      const tm = tmem;
      const dx = tm.x - m.pos.x;
      const dz = tm.z - m.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      const [near, far] = ai.persona.range;
      let fwd = d > far ? 1 : d < near ? -0.5 : 0;
      if (ai.goalType === 'push' || !ai.visible) fwd = 1; // lost sight for a moment: press in
      if (sim.time > ai.jukeAt) {
        ai.jukeDir = R() < 0.65 ? -ai.jukeDir : ai.jukeDir;
        ai.jukeAt = sim.time + (0.35 + R() * 0.9) / (0.5 + skill.juke);
        // arena bots love to jump, dash and slide — but smart ones don't hop while
        // lining up a long shot (jumping wrecks your aim); beginners hop anywhere
        const hopOk = d < 15 || sim.time - ai.hurtTime < 1 || R() >= skill.jukeIQ;
        if (hopOk) {
          if (style.dash && R() < 0.25 * skill.juke * ai.persona.mobility) inp.dash = true;
          else if (R() < 0.18 * skill.juke * (style.doubleJumpV ? 1.6 : 0.6)) inp.jump = true;
        }
      }
      const sx = (-dz / d) * ai.jukeDir * skill.juke;
      const sz = (dx / d) * ai.jukeDir * skill.juke;
      mx = (dx / d) * fwd + sx;
      mz = (dz / d) * fwd + sz;
      // try the move we want, then simpler ones, until one is safe
      const fx = (dx / d) * fwd;
      const fz = (dz / d) * fwd;
      const tries = [[fx + sx, fz + sz], [fx - sx, fz - sz], [sx, sz], [-sx, -sz], [-fx * 0.6, -fz * 0.6]];
      let ok = false;
      for (const [tx, tz] of tries) {
        if ((tx || tz) && safeDir(bot, tx, tz)) {
          mx = tx;
          mz = tz;
          ok = true;
          break;
        }
      }
      if (!ok) {
        mx = mz = 0;
        // boxed in: let the pathfinder walk us around toward them
        if (fwd > 0) setGoal(bot, 'push', { x: tm.x, z: tm.z });
      }
      if (ok && mx * sx + mz * sz < 0) ai.jukeDir = -ai.jukeDir;
      // crouch-peek when standing still at range (Tactical)
      if (!style.dash && d > 18 && R() < 0.02) ai.peekAt = sim.time + 0.6;
      inp.crouch = sim.time < ai.peekAt;
    } else if (moving) {
      inp.sprint = !fighting && ai.goalType !== 'support';
      // slide into the action now and then (Arena)
      if (style.slide && inp.sprint && Math.hypot(m.vel.x, m.vel.z) > 8 && R() < 0.004 * ai.persona.mobility) inp.crouch = true;
    }

    const sep = { x: mx, z: mz };
    separation(bot, sep);
    mx = sep.x;
    mz = sep.z;

    // world direction -> local stick input (mx = right, mz = forward)
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    const s = Math.sin(m.yaw);
    const c = Math.cos(m.yaw);
    inp.mz = mx * -s + mz * -c;
    inp.mx = mx * c + mz * -s;
    if (!inp.sprint) {
      // can only sprint forward
    } else if (inp.mz < 0.3) inp.sprint = false;

    // stuck? (wanted to move but didn't)
    if (sim.time - ai.lastPos.t > 1) {
      const moved = Math.hypot(m.pos.x - ai.lastPos.x, m.pos.z - ai.lastPos.z);
      if (len > 0.3 && moved < 0.35 && fighting) {
        // pushing into something mid-fight: change direction and hop
        ai.jukeDir = -ai.jukeDir;
        inp.jump = true;
      } else if (len > 0.3 && moved < 0.35 && !fighting && !inCover) {
        ai.stuck++;
        inp.jump = true;
        ai.repathAt = 0;
        if (ai.stuck >= 3) {
          ai.goal = null;
          ai.roamAt = 0;
          ai.path = null;
          ai.stuck = 0;
        }
      } else if (moved > 1) ai.stuck = 0;
      ai.lastPos.x = m.pos.x;
      ai.lastPos.z = m.pos.z;
      ai.lastPos.t = sim.time;
    }

    if (!maybeGrenade(bot)) aimAndShoot(bot, dt);

    // reload when things are quiet
    const id = currentId(bot.arsenal);
    const am = bot.arsenal.ammo[id];
    if (!ai.visible && am.mag < WEAPONS[id].mag * 0.5 && am.reserve > 0) inp.reload = true;
    // pistol out with nobody around? swap back to the main gun
    if (!ai.visible && bot.arsenal.current === 1 && bot.arsenal.ammo[bot.arsenal.slots[0]].mag + bot.arsenal.ammo[bot.arsenal.slots[0]].reserve > 0) inp.slot = 0;
  }

  function beginStep() {
    pathBudget = 3; // A* searches allowed per physics step (keeps frames smooth)
  }

  // trash talk
  function onKill(killer, victim) {
    const out = [];
    if (killer && killer.isBot && killer !== victim && R() < 0.22) out.push({ actor: killer, text: TAUNTS[(R() * TAUNTS.length) | 0] });
    if (victim && victim.isBot && R() < 0.12) out.push({ actor: victim, text: DEATH_LINES[(R() * DEATH_LINES.length) | 0] });
    return out;
  }

  return { think, beginStep, onKill, nav };
}
