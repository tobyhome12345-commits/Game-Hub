// =============================================================
//  BOT BRAIN — how the Neon Strike bots see, think, move and aim
// =============================================================
//  Every bot runs the same loop every physics step:
//    1. PERCEIVE  — vision cone + line of sight, hearing, getting
//                   hit, memory of where enemies were, teammates
//                   sharing what they see
//    2. DECIDE    — score every option (attack, hunt, heal, grab
//                   power weapons, take cover, flank, support the
//                   player, roam, dodge grenades…) and do the best
//    3. MOVE      — follow A* paths with jumps/pads, strafe, slide,
//                   dash, crouch-peek, avoid teammates, get unstuck
//    4. AIM+SHOOT — human-like aim: reaction time, error that
//                   settles, leading targets, headshots, recoil
//                   control, bursts, reloads, weapon swaps, grenades
//  Difficulty only changes SKILL numbers, never health or damage.
// =============================================================

import { createNav, findCoverSpots, EDGE } from './nav.js';
import { WEAPONS, GRENADE, currentId } from './weapons.js';
import { eyeHeight, STYLES } from './movement.js';

export const SKILL = {
  easy: { reaction: 0.75, aimErr: 0.1, settle: 1.1, turn: 3.2, lead: 0, head: 0.04, grenade: 0.12, flank: 0.1, juke: 0.35, recoilComp: 0.2, tolerance: 1.15, ads: 0.2 },
  normal: { reaction: 0.4, aimErr: 0.065, settle: 2.1, turn: 5.8, lead: 0.6, head: 0.18, grenade: 0.45, flank: 0.35, juke: 0.7, recoilComp: 0.55, tolerance: 1.0, ads: 0.55 },
  hard: { reaction: 0.22, aimErr: 0.042, settle: 3.4, turn: 9.5, lead: 1, head: 0.42, grenade: 0.75, flank: 0.6, juke: 1, recoilComp: 0.85, tolerance: 0.9, ads: 0.85 },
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
      target: null,
      visible: false,
      visibleSince: 0,
      reactAt: 0,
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
  function remember(bot, enemy, seen, part = 'chest') {
    let m = bot.ai.memory.get(enemy.id);
    if (!m) bot.ai.memory.set(enemy.id, (m = { x: 0, y: 0, z: 0, vx: 0, vz: 0, time: -99, seen: false, part: 'chest' }));
    m.part = part;
    m.x = enemy.m.pos.x;
    m.y = enemy.m.pos.y;
    m.z = enemy.m.pos.z;
    m.vx = enemy.m.vel.x;
    m.vz = enemy.m.vel.z;
    m.time = sim.time;
    m.seen = seen;
  }

  function canSee(bot, o) {
    sim.eye(bot, eye);
    const dx = o.m.pos.x - eye.x;
    const dz = o.m.pos.z - eye.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 75) return false;
    // vision cone (110°), but very close enemies are always noticed
    const fx = -Math.sin(bot.m.yaw);
    const fz = -Math.cos(bot.m.yaw);
    const cos = (dx * fx + dz * fz) / (dist || 1);
    if (cos < 0.57 && dist > 5) return false;
    const oy = o.m.pos.y;
    if (map.los(eye.x, eye.y, eye.z, o.m.pos.x, oy + 0.95, o.m.pos.z)) return 'chest';
    if (map.los(eye.x, eye.y, eye.z, o.m.pos.x, oy + eyeHeight(o.m) + 0.03, o.m.pos.z)) return 'head';
    return false;
  }

  function perceive(bot) {
    const ai = bot.ai;
    for (const o of sim.actors) {
      if (!o.alive || !sim.enemies(bot, o)) continue;
      const part = canSee(bot, o);
      if (part) {
        remember(bot, o, true, part);
        // teammates hear the callout
        if (sim.rules.teams) {
          for (const mate of sim.actors) {
            if (mate !== bot && mate.isBot && mate.alive && mate.team === bot.team) {
              const mm = mate.ai.memory?.get(o.id);
              if (!mm || sim.time - mm.time > 0.5) remember(mate, o, false);
            }
          }
        }
      }
    }
    // noises (gunshots, explosions, running feet)
    for (const n of sim.noises) {
      if (!n.actor || n.actor === bot || !n.actor.alive || !sim.enemies(bot, n.actor)) continue;
      const d = Math.hypot(n.x - bot.m.pos.x, n.z - bot.m.pos.z);
      if (d > n.radius) continue;
      const m = ai.memory.get(n.actor.id);
      if (!m || sim.time - m.time > 0.8) remember(bot, n.actor, false);
    }
    // getting shot tells you where the shooter is
    if (bot.lastHitBy && bot.lastHitTime > ai.hurtTime && bot.lastHitBy !== bot) {
      ai.hurtTime = bot.lastHitTime;
      ai.hurtFrom = bot.lastHitBy;
      if (bot.lastHitBy.alive) remember(bot, bot.lastHitBy, false);
      ai.errX += (R() - 0.5) * 0.08; // flinch throws your aim off a little
      ai.errY += (R() - 0.5) * 0.06;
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
      // fresh target = fresh aim error
      const e = skill.aimErr * (1.2 + R() * 0.6);
      ai.errX = (R() < 0.5 ? -1 : 1) * e;
      ai.errY = (R() - 0.3) * e;
    }
    const m = best ? ai.memory.get(best.id) : null;
    const nowVisible = !!(m && m.seen && sim.time - m.time < 0.35);
    if (nowVisible && !ai.visible) {
      // reaction time before shooting (longer if they popped up at the edge of view)
      ai.visibleSince = sim.time;
      ai.reactAt = sim.time + skill.reaction * (0.75 + R() * 0.5);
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

  function findCover(bot, threat) {
    let best = null;
    let bestScore = Infinity;
    const bx = bot.m.pos.x;
    const bz = bot.m.pos.z;
    const ty = threat.m.pos.y + 1.5;
    let checked = 0;
    for (const c of covers) {
      const d = Math.hypot(c.x - bx, c.z - bz);
      if (d > 14 || d < 1) continue;
      const td = Math.hypot(c.x - threat.m.pos.x, c.z - threat.m.pos.z);
      if (td < 6) continue;
      // the wall should be between the cover spot and the threat
      const toT = { x: threat.m.pos.x - c.x, z: threat.m.pos.z - c.z };
      if (toT.x * c.wx + toT.z * c.wz < 0) continue;
      if (++checked > 30) break;
      if (map.los(threat.m.pos.x, ty, threat.m.pos.z, c.x, c.y + (c.tall ? 1.4 : 0.9), c.z)) continue;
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

    // dodge live grenades — top priority
    for (const p of sim.projectiles) {
      if (p.kind !== 'grenade' || p.life > 1.8) continue;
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
      if (hp < 45 && ai.hurtTime > sim.time - 2) {
        const c = findCover(bot, t);
        if (c) add('cover', 0.75 + P.caution * 0.5 + (hp < 25 ? 0.3 : 0), { x: c.x, z: c.z });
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
        // they're not here any more: search nearby
        if (!ai.searchSpot || Math.hypot(ai.searchSpot.x - bot.m.pos.x, ai.searchSpot.z - bot.m.pos.z) < 2) {
          ai.searchSpot = { x: clamp(tm.x + (R() - 0.5) * 18, 5, 99), z: clamp(tm.z + (R() - 0.5) * 18, 5, 99) };
        }
        add('search', 0.5 + P.aggro * 0.2 - age * 0.03, ai.searchSpot);
      } else add('hunt', 0.55 + P.aggro * 0.25 - age * 0.03, { x: tm.x, z: tm.z });
      if (R() < skill.flank + (P.flanker ? 0.3 : 0) && age < 4) {
        const f = flankPoint(bot, tm);
        if (f) add('flank', 0.6 + skill.flank * 0.3, f);
      }
    }

    // pickups
    if (hp < 60) {
      const h = nearestPickup(bot, ['health'], 45);
      if (h) add('heal', 0.55 + (60 - hp) / 60 + P.caution * 0.2 - (ai.visible ? 0.25 : 0), { x: h.x, z: h.z });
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
    if (t && tm && (ai.visible || sim.time - tm.time < 3)) {
      const dist = Math.hypot(tm.x - eye.x, tm.z - eye.z);
      const w = WEAPONS[currentId(bot.arsenal)];
      // lead moving targets (bullets are instant, but humans react late)
      let lead = skill.lead * 0.12;
      if (w.rocket) lead = (dist / w.rocket.speed) * (0.5 + skill.lead * 0.5);
      const visibleNow = ai.visible;
      const tx = (visibleNow ? t.m.pos.x : tm.x) + tm.vx * lead;
      const tz = (visibleNow ? t.m.pos.z : tm.z) + tm.vz * lead;
      const ty = visibleNow ? t.m.pos.y : tm.y;
      // aim at whatever part we can actually see (only the head pokes over cover? aim there)
      const head = (ai.wantHead ?? false) || tm.part === 'head';
      const aimH = w.rocket && tm.part === 'chest' ? 0.3 : head ? eyeHeight(t.m) + 0.03 : 0.95;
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
      inp.aim = visibleNow && ai.adsWant && dist > (w.scope ? 12 : 18);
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
    // a group of enemies close together is a great target
    let group = 0;
    for (const o of sim.actors) if (o.alive && sim.enemies(bot, o) && Math.hypot(o.m.pos.x - tm.x, o.m.pos.z - tm.z) < 4) group++;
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
    if (fighting && (ai.goalType === 'attack' || (ai.goalType === 'push' && !moving))) {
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
        // arena bots love to jump, dash and slide
        if (style.dash && R() < 0.25 * skill.juke * ai.persona.mobility) inp.dash = true;
        else if (R() < 0.18 * skill.juke * (style.doubleJumpV ? 1.6 : 0.6)) inp.jump = true;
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
    if (ai.goalType === 'cover' && !moving && ai.goal) {
      // in cover: crouch and reload; pop up to shoot sometimes
      inp.crouch = R() < 0.97;
      if (bot.arsenal.ammo[currentId(bot.arsenal)].mag < WEAPONS[currentId(bot.arsenal)].mag) inp.reload = true;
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
      } else if (len > 0.3 && moved < 0.35 && !fighting) {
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
