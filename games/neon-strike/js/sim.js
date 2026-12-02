// =============================================================
//  SIMULATION — the whole match: players, bullets, rockets,
//  grenades, pickups, damage, kills, respawns and scoring.
// =============================================================
//  Runs at a fixed 60 steps per second. It never touches the
//  screen; it just leaves "events" (shots, hits, kills…) that the
//  renderer, HUD and sound turn into things you see and hear.
// =============================================================

import { createMover, stepMover, eyeHeight, bodyHeight, BODY } from './movement.js';
import {
  WEAPONS, GRENADE, MELEE, SWITCH_TIME, createArsenal, currentId, falloffMult,
} from './weapons.js';

export const DT = 1 / 60;

export const MODES = {
  '1v1': { label: '1v1', teams: true, limit: 10, time: 300, spawn: 'ffa' },
  '2v2': { label: '2v2', teams: true, limit: 20, time: 420, spawn: 'team' },
  chaos: { label: 'Chaos', teams: false, limit: 20, time: 480, spawn: 'ffa' },
  practice: { label: 'Practice', teams: true, limit: 999, time: 99999, spawn: 'ffa' },
};

const RESPAWN = { health: 15, armor: 25, ammo: 12, rail: 40, nova: 40 };
const RESPAWN_TIME = 3;
const PROTECT_TIME = 1.5;
const REGEN_DELAY = 5;
const REGEN_RATE = 12;

// a little seeded random so test runs are repeatable
function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSim({ map, style = 'arena', mode = '2v2', seed = 1 }) {
  const rules = MODES[mode];
  const random = rng(seed);
  const sim = {
    map, style, mode, rules, random,
    time: 0,
    clock: rules.time,
    actors: [],
    projectiles: [],
    events: [],
    noises: [], // recent sounds the bots can hear
    score: { A: 0, B: 0 },
    over: null,
    pickups: map.pickups.map((p) => ({ ...p, y: map.heightAt(p.x, p.z), active: true, respawnIn: 0 })),
    ai: null, // the bot brain plugs in here
  };

  // ---------------------------------------------------------------
  //  Actors (the player and bots share everything)
  // ---------------------------------------------------------------
  sim.addActor = ({ name, team = null, isBot = true, color = '#ffffff', loadout = 'rifle', personality = null }) => {
    const a = {
      id: sim.actors.length,
      name, team, isBot, color, loadout, personality,
      m: createMover(),
      hp: 100, armor: 0, alive: false, respawnIn: 0.01, protect: 0,
      arsenal: createArsenal(loadout),
      input: blankInput(),
      recoil: { p: 0, y: 0 },
      ads: 0,
      stats: { kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, headshots: 0, streak: 0, best: 0 },
      lastHitBy: null, lastHitTime: -99, lastShotTime: -99,
      killer: null,
      flinch: 0,
      ai: {},
    };
    sim.actors.push(a);
    return a;
  };

  sim.enemies = (a, b) => a !== b && (!rules.teams || a.team !== b.team);

  sim.eye = (a, out) => {
    out.x = a.m.pos.x;
    out.y = a.m.pos.y + eyeHeight(a.m);
    out.z = a.m.pos.z;
    return out;
  };
  sim.aimDir = (a, out) => {
    const yaw = a.m.yaw + a.recoil.y;
    const pitch = a.m.pitch + a.recoil.p;
    const cp = Math.cos(pitch);
    out.x = -Math.sin(yaw) * cp;
    out.y = Math.sin(pitch);
    out.z = -Math.cos(yaw) * cp;
    return out;
  };

  // ---------------------------------------------------------------
  //  Spawning: pick a spot far from (and hidden from) enemies
  // ---------------------------------------------------------------
  function spawnPoints(a) {
    if (rules.spawn === 'team' && a.team) return map.spawns[a.team];
    return map.spawns.ffa;
  }
  function spawn(a) {
    const pts = spawnPoints(a);
    let best = null;
    let bestScore = -Infinity;
    for (const p of pts) {
      let near = 99;
      let seen = 0;
      let blocked = false;
      for (const o of sim.actors) {
        if (o === a || !o.alive) continue;
        const d = Math.hypot(o.m.pos.x - p.x, o.m.pos.z - p.z);
        if (d < 1.2) blocked = true; // someone standing right there
        if (!sim.enemies(a, o)) continue;
        near = Math.min(near, d);
        if (d < 45 && map.los(o.m.pos.x, o.m.pos.y + 1.6, o.m.pos.z, p.x, map.heightAt(p.x, p.z) + 1.5, p.z)) seen++;
      }
      if (blocked) continue;
      const score = Math.min(near, 40) - seen * 25 + random() * 6;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    best = best || pts[(random() * pts.length) | 0];
    const m = a.m;
    m.pos.x = best.x;
    m.pos.z = best.z;
    m.pos.y = map.heightAt(best.x, best.z);
    m.vel.x = m.vel.y = m.vel.z = 0;
    m.yaw = best.yaw ?? 0;
    m.pitch = 0;
    m.onGround = true;
    m.crouching = false;
    m.crouchAmt = 0;
    m.sliding = m.dashing = m.dashCd = 0;
    a.hp = 100;
    a.armor = 0;
    a.alive = true;
    a.protect = PROTECT_TIME;
    a.arsenal = createArsenal(a.loadout);
    a.recoil.p = a.recoil.y = 0;
    a.lastHitBy = null;
    a.killer = null;
    a.input = blankInput();
    sim.events.push({ type: 'spawn', actor: a });
  }
  sim.spawn = spawn;

  // ---------------------------------------------------------------
  //  Damage + kills
  // ---------------------------------------------------------------
  function damage(target, amount, attacker, weaponId, info = {}) {
    if (!target.alive || amount <= 0) return 0;
    if (attacker && attacker !== target && !sim.enemies(attacker, target)) return 0; // no friendly fire
    if (target.protect > 0) return 0;
    const absorbed = Math.min(target.armor, amount * 0.66);
    target.armor -= absorbed;
    const dealt = amount - absorbed;
    target.hp -= dealt;
    target.lastHitBy = attacker;
    target.lastHitTime = sim.time;
    target.flinch = 1;
    if (attacker && attacker !== target) {
      attacker.stats.damage += amount;
      if (info.counted !== false) attacker.stats.hits++;
      if (info.head && info.counted !== false) attacker.stats.headshots++;
    }
    sim.events.push({ type: 'damage', target, attacker, amount, head: !!info.head, from: info.from, weapon: weaponId });
    if (target.hp <= 0) kill(target, attacker, weaponId, !!info.head);
    return amount;
  }
  sim.damage = damage;

  function kill(victim, killer, weaponId, head) {
    victim.alive = false;
    victim.hp = 0;
    victim.respawnIn = RESPAWN_TIME;
    victim.stats.deaths++;
    victim.stats.streak = 0;
    victim.killer = killer;
    if (killer && killer !== victim) {
      killer.stats.kills++;
      killer.stats.streak++;
      killer.stats.best = Math.max(killer.stats.best, killer.stats.streak);
      if (rules.teams && killer.team) sim.score[killer.team]++;
    }
    sim.events.push({ type: 'kill', victim, killer, weapon: weaponId, head });
    if (sim.ai) for (const c of sim.ai.onKill(killer, victim)) sim.events.push({ type: 'chat', ...c });
    checkWin();
  }

  function checkWin() {
    if (sim.over || sim.mode === 'practice') return;
    if (rules.teams) {
      for (const t of ['A', 'B']) if (sim.score[t] >= rules.limit) endMatch(t);
    } else {
      for (const a of sim.actors) if (a.stats.kills >= rules.limit) endMatch(a);
    }
  }
  function endMatch(winner) {
    if (sim.over) return;
    sim.over = { winner, time: sim.time };
    sim.events.push({ type: 'over', winner });
  }

  // ---------------------------------------------------------------
  //  Hitscan: rays vs the map and vs character hitboxes
  // ---------------------------------------------------------------
  const mapHit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };

  function rayVsActor(o, ox, oy, oz, dx, dy, dz) {
    const m = o.m;
    // head: a sphere
    const hy = m.pos.y + eyeHeight(m) + 0.04;
    let best = Infinity;
    let head = false;
    {
      const lx = ox - m.pos.x;
      const ly = oy - hy;
      const lz = oz - m.pos.z;
      const b = lx * dx + ly * dy + lz * dz;
      const c = lx * lx + ly * ly + lz * lz - 0.21 * 0.21;
      const disc = b * b - c;
      if (disc >= 0) {
        const t = -b - Math.sqrt(disc);
        if (t > 0) {
          best = t;
          head = true;
        }
      }
    }
    // body: an upright cylinder
    {
      const r = BODY.radius * 0.95;
      const y0 = m.pos.y;
      const y1 = m.pos.y + bodyHeight(m) - 0.34;
      const lx = ox - m.pos.x;
      const lz = oz - m.pos.z;
      const a = dx * dx + dz * dz;
      if (a > 1e-8) {
        const b = lx * dx + lz * dz;
        const c = lx * lx + lz * lz - r * r;
        const disc = b * b - a * c;
        if (disc >= 0) {
          const t = (-b - Math.sqrt(disc)) / a;
          const y = oy + dy * t;
          if (t > 0 && y >= y0 && y <= y1 && t < best) {
            best = t;
            head = false;
          }
        }
      }
      // shooting straight down/up onto the shoulders
      if (Math.abs(dy) > 1e-6) {
        const t = (y1 - oy) / dy;
        if (t > 0 && t < best) {
          const x = lx + dx * t;
          const z = lz + dz * t;
          if (x * x + z * z <= r * r) {
            best = t;
            head = false;
          }
        }
      }
    }
    return best === Infinity ? null : { t: best, head };
  }

  // Returns {end t, hits[]}. Teammates are see-through (no friendly fire).
  function trace(shooter, ox, oy, oz, dx, dy, dz, maxT, pierce) {
    const hitMap = map.raycast(ox, oy, oz, dx, dy, dz, maxT, mapHit);
    const tEnd = hitMap ? mapHit.t : maxT;
    const hits = [];
    for (const o of sim.actors) {
      if (o === shooter || !o.alive || !sim.enemies(shooter, o)) continue;
      // quick reject: is this actor anywhere near the ray?
      const cx = o.m.pos.x - ox;
      const cy = o.m.pos.y + 1 - oy;
      const cz = o.m.pos.z - oz;
      const along = cx * dx + cy * dy + cz * dz;
      if (along < 0 || along > tEnd + 1.5) continue;
      const px = cx - dx * along;
      const py = cy - dy * along;
      const pz = cz - dz * along;
      if (px * px + py * py + pz * pz > 2.2) continue;
      const h = rayVsActor(o, ox, oy, oz, dx, dy, dz);
      if (h && h.t < tEnd) hits.push({ actor: o, t: h.t, head: h.head });
    }
    hits.sort((a, b) => a.t - b.t);
    return {
      tEnd,
      hitMap,
      normal: hitMap ? { x: mapHit.nx, y: mapHit.ny, z: mapHit.nz } : null,
      hits: pierce ? hits : hits.slice(0, 1),
    };
  }
  sim.trace = trace;

  // ---------------------------------------------------------------
  //  Weapons: switching, reloading, firing, grenades, melee
  // ---------------------------------------------------------------
  const eye = { x: 0, y: 0, z: 0 };
  const dir = { x: 0, y: 0, z: 0 };

  function startReload(a) {
    const ars = a.arsenal;
    const id = currentId(ars);
    const w = WEAPONS[id];
    const ammo = ars.ammo[id];
    if (!w.reload || ammo.mag >= w.mag || ammo.reserve <= 0 || ars.reloading > 0) return;
    ars.reloading = w.reload;
    sim.events.push({ type: 'reload', actor: a, weapon: id });
  }
  sim.startReload = startReload;

  function switchTo(a, slot) {
    const ars = a.arsenal;
    if (slot === ars.current || !ars.slots[slot]) return;
    ars.last = ars.current;
    ars.current = slot;
    ars.switching = SWITCH_TIME;
    ars.reloading = 0;
    ars.bloom = 0;
    sim.events.push({ type: 'switch', actor: a, weapon: ars.slots[slot] });
  }
  sim.switchTo = switchTo;

  function weaponStep(a, dt) {
    const ars = a.arsenal;
    const inp = a.input;
    ars.cooldown = Math.max(0, ars.cooldown - dt);
    ars.grenadeCd = Math.max(0, ars.grenadeCd - dt);
    ars.meleeCd = Math.max(0, ars.meleeCd - dt);
    ars.meleeAnim = Math.max(0, ars.meleeAnim - dt);

    // switching weapons
    if (inp.slot >= 0) switchTo(a, inp.slot);
    if (inp.next) {
      for (let k = 1; k <= 3; k++) {
        const s = (ars.current + inp.next * k + 3) % 3;
        if (ars.slots[s]) {
          switchTo(a, s);
          break;
        }
      }
    }
    if (inp.last && ars.slots[ars.last]) switchTo(a, ars.last);
    if (ars.switching > 0) {
      ars.switching -= dt;
      ars.triggerWasDown = inp.fire;
      return;
    }

    const id = currentId(ars);
    const w = WEAPONS[id];
    const ammo = ars.ammo[id];

    // reloading
    if (ars.reloading > 0) {
      ars.reloading -= dt;
      if (ars.reloading <= 0) {
        if (w.shellReload) {
          ammo.mag++;
          ammo.reserve--;
          if (ammo.mag < w.mag && ammo.reserve > 0) ars.reloading = w.reload;
          sim.events.push({ type: 'shell', actor: a });
        } else {
          const need = w.mag - ammo.mag;
          const take = Math.min(need, ammo.reserve);
          ammo.mag += take;
          ammo.reserve -= take;
          sim.events.push({ type: 'reloaded', actor: a });
        }
      }
    }
    if (inp.reload) startReload(a);

    // melee
    if (inp.melee && ars.meleeCd <= 0) {
      ars.meleeCd = MELEE.cooldown;
      ars.meleeAnim = 0.35;
      ars.reloading = 0;
      melee(a);
    }
    // grenade
    if (inp.grenade && ars.grenades > 0 && ars.grenadeCd <= 0) {
      ars.grenades--;
      ars.grenadeCd = GRENADE.cooldown;
      throwGrenade(a);
    }

    // firing
    const trigger = inp.fire;
    const pressed = trigger && !ars.triggerWasDown;
    ars.triggerWasDown = trigger;
    ars.bloom = Math.max(0, ars.bloom - dt * 0.12);
    if (!trigger || ars.cooldown > 0 || ars.meleeAnim > 0) return;
    if (!w.auto && !pressed) return;
    if (ammo.mag <= 0) {
      if (pressed) sim.events.push({ type: 'dry', actor: a });
      if (ammo.reserve > 0) startReload(a);
      else if (w.kind === 'power') {
        // out of power ammo: drop it and go back to the main gun
        ars.slots[2] = null;
        switchTo(a, 0);
      }
      return;
    }
    if (ars.reloading > 0) {
      if (w.shellReload && ammo.mag > 0) ars.reloading = 0; // shotgun: shoot mid-reload
      else return;
    }
    fire(a, id, w, ammo);
  }

  function fire(a, id, w, ammo) {
    const ars = a.arsenal;
    ammo.mag--;
    ars.cooldown = w.interval;
    a.protect = 0; // shooting ends spawn protection
    a.lastShotTime = sim.time;
    a.stats.shots++;
    sim.eye(a, eye);
    sim.aimDir(a, dir);

    // spread: ADS is tight, hip is loose; moving and jumping make it worse.
    // Once the sights/scope are up (85% aimed in) you get full aimed accuracy.
    const m = a.m;
    const moving = Math.hypot(m.vel.x, m.vel.z) > 2.2;
    const aimIn = Math.min(1, a.ads / 0.85);
    let spread = w.hip + (w.ads - w.hip) * aimIn + ars.bloom;
    if (moving) spread += (1 - aimIn) * 0.012 + 0.002;
    if (!m.onGround) spread += 0.02;
    if (m.crouching && m.onGround && !moving) spread *= 0.7;
    ars.bloom = Math.min(w.bloomMax, ars.bloom + w.bloom);

    // this shot goes where the crosshair is RIGHT NOW...
    const baseYaw = a.m.yaw + a.recoil.y;
    const basePitch = a.m.pitch + a.recoil.p;
    // ...then recoil kicks the view up for the NEXT shot (the shooter pulls it back down)
    const kick = w.recoil * (1 - a.ads * 0.35);
    a.recoil.p += kick * (0.85 + random() * 0.3);
    a.recoil.y += (random() - 0.5) * kick * 0.6;

    const muzzle = { x: eye.x, y: eye.y - 0.12, z: eye.z };

    if (w.rocket) {
      sim.projectiles.push({
        kind: 'rocket', owner: a, weapon: id,
        x: eye.x + dir.x * 0.6, y: eye.y - 0.1 + dir.y * 0.6, z: eye.z + dir.z * 0.6,
        vx: dir.x * w.rocket.speed, vy: dir.y * w.rocket.speed, vz: dir.z * w.rocket.speed,
        life: 6,
      });
      sim.events.push({ type: 'shot', actor: a, weapon: id, muzzle, ends: [] });
      return;
    }

    const pellets = w.pellets || 1;
    const ends = [];
    let anyHit = false;
    for (let k = 0; k < pellets; k++) {
      const s = spread + (w.pelletSpread || 0);
      // random point in a cone
      const r = s * Math.sqrt(random());
      const ang = random() * Math.PI * 2;
      const ox = Math.cos(ang) * r;
      const oy = Math.sin(ang) * r;
      // build a direction slightly off the aim
      const yaw = baseYaw + ox / Math.max(0.2, Math.cos(basePitch));
      const pitch = basePitch + oy;
      const cp = Math.cos(pitch);
      const dx = -Math.sin(yaw) * cp;
      const dy = Math.sin(pitch);
      const dz = -Math.cos(yaw) * cp;
      const res = trace(a, eye.x, eye.y, eye.z, dx, dy, dz, 160, !!w.pierce);
      let endT = res.tEnd;
      for (const h of res.hits) {
        const dmg = w.damage * (h.head ? w.head : 1) * falloffMult(w, h.t);
        damage(h.actor, dmg, a, id, { head: h.head, from: { x: eye.x, z: eye.z }, counted: k === 0 || !anyHit });
        anyHit = true;
        if (!w.pierce) endT = h.t;
      }
      ends.push({
        x: eye.x + dx * endT, y: eye.y + dy * endT, z: eye.z + dz * endT,
        wall: res.hits.length === 0 || w.pierce ? res.hitMap : false,
        nx: res.normal?.x ?? 0, ny: res.normal?.y ?? 1, nz: res.normal?.z ?? 0,
        body: !w.pierce && res.hits.length > 0,
      });
    }
    sim.events.push({ type: 'shot', actor: a, weapon: id, muzzle, ends, hit: anyHit });
    // gunfire is loud: bots can hear it (but only roughly where it came from)
    sim.noises.push({ actor: a, kind: 'shot', x: eye.x, y: a.m.pos.y, z: eye.z, radius: 42, time: sim.time });
  }

  function melee(a) {
    sim.eye(a, eye);
    sim.aimDir(a, dir);
    let hitSomeone = false;
    for (const o of sim.actors) {
      if (!o.alive || !sim.enemies(a, o)) continue;
      const dx = o.m.pos.x - a.m.pos.x;
      const dz = o.m.pos.z - a.m.pos.z;
      const dy = o.m.pos.y - a.m.pos.y;
      const d = Math.hypot(dx, dz);
      if (d > MELEE.range || Math.abs(dy) > 1.4) continue;
      const facing = (dx * dir.x + dz * dir.z) / (d || 1);
      if (facing < 0.55) continue;
      if (!map.los(eye.x, eye.y, eye.z, o.m.pos.x, o.m.pos.y + 1.1, o.m.pos.z)) continue;
      // hitting someone from behind does double
      const theirFwdX = -Math.sin(o.m.yaw);
      const theirFwdZ = -Math.cos(o.m.yaw);
      const behind = (dx * theirFwdX + dz * theirFwdZ) / (d || 1) > 0.5;
      damage(o, MELEE.damage * (behind ? 2 : 1), a, 'melee', { from: { x: a.m.pos.x, z: a.m.pos.z } });
      hitSomeone = true;
      break;
    }
    // a little lunge forward
    a.m.vel.x += dir.x * MELEE.lunge;
    a.m.vel.z += dir.z * MELEE.lunge;
    sim.events.push({ type: 'melee', actor: a, hit: hitSomeone });
  }

  function throwGrenade(a) {
    sim.eye(a, eye);
    sim.aimDir(a, dir);
    sim.projectiles.push({
      kind: 'grenade', owner: a, weapon: 'grenade',
      x: eye.x + dir.x * 0.5, y: eye.y - 0.15, z: eye.z + dir.z * 0.5,
      vx: dir.x * GRENADE.speed + a.m.vel.x * 0.5,
      vy: dir.y * GRENADE.speed + 3 + a.m.vel.y * 0.3,
      vz: dir.z * GRENADE.speed + a.m.vel.z * 0.5,
      life: GRENADE.fuse,
      bounces: 0,
    });
    sim.events.push({ type: 'throw', actor: a });
  }

  // ---------------------------------------------------------------
  //  Rockets + grenades
  // ---------------------------------------------------------------
  function stepProjectiles(dt) {
    for (let i = sim.projectiles.length - 1; i >= 0; i--) {
      const p = sim.projectiles[i];
      p.life -= dt;
      if (p.kind === 'grenade') p.vy -= 20 * dt;
      const sx = p.vx * dt;
      const sy = p.vy * dt;
      const sz = p.vz * dt;
      const len = Math.hypot(sx, sy, sz);
      let exploded = false;
      if (len > 1e-6) {
        const dx = sx / len;
        const dy = sy / len;
        const dz = sz / len;
        const hit = map.raycast(p.x, p.y, p.z, dx, dy, dz, len + 0.12, mapHit);
        // rockets also hit people
        if (p.kind === 'rocket') {
          for (const o of sim.actors) {
            if (o === p.owner || !o.alive) continue;
            const h = rayVsActor(o, p.x, p.y, p.z, dx, dy, dz);
            const r = h && h.t <= len + 0.3 && (!hit || h.t < mapHit.t);
            if (r) {
              p.x += dx * h.t;
              p.y += dy * h.t;
              p.z += dz * h.t;
              explode(p, null);
              exploded = true;
              break;
            }
          }
        }
        if (!exploded && hit) {
          if (p.kind === 'rocket') {
            p.x = mapHit.x - dx * 0.1;
            p.y = mapHit.y - dy * 0.1;
            p.z = mapHit.z - dz * 0.1;
            explode(p, { x: mapHit.nx, y: mapHit.ny, z: mapHit.nz });
            exploded = true;
          } else {
            // grenade bounce
            p.x = mapHit.x + mapHit.nx * 0.06;
            p.y = mapHit.y + mapHit.ny * 0.06;
            p.z = mapHit.z + mapHit.nz * 0.06;
            const vn = p.vx * mapHit.nx + p.vy * mapHit.ny + p.vz * mapHit.nz;
            p.vx = (p.vx - 2 * vn * mapHit.nx) * 0.5;
            p.vy = (p.vy - 2 * vn * mapHit.ny) * 0.42;
            p.vz = (p.vz - 2 * vn * mapHit.nz) * 0.5;
            if (Math.abs(vn) > 2) {
              p.bouncedAt = sim.time; // the "clink" bots can hear
              sim.events.push({ type: 'bounce', x: p.x, y: p.y, z: p.z });
            }
          }
        } else if (!exploded) {
          p.x += sx;
          p.y += sy;
          p.z += sz;
        }
      }
      // safety: never let anything fall out of the world
      const floor = map.heightAt(p.x, p.z);
      if (!exploded && p.y < floor) {
        p.y = floor + 0.05;
        p.vy = Math.abs(p.vy) * 0.3;
      }
      if (!exploded && p.life <= 0) {
        explode(p, null);
        exploded = true;
      }
      if (exploded) sim.projectiles.splice(i, 1);
    }
  }

  function explode(p, normal) {
    const isRocket = p.kind === 'rocket';
    const R = isRocket ? WEAPONS.nova.rocket.radius : GRENADE.radius;
    const D = isRocket ? WEAPONS.nova.rocket.damage : GRENADE.damage;
    const ox = p.x + (normal ? normal.x * 0.25 : 0);
    const oy = p.y + (normal ? normal.y * 0.25 : 0.15);
    const oz = p.z + (normal ? normal.z * 0.25 : 0);
    sim.events.push({ type: 'explosion', x: p.x, y: p.y, z: p.z, radius: R, kind: p.kind });
    sim.noises.push({ actor: p.owner, kind: 'boom', x: p.x, y: p.y, z: p.z, radius: 55, time: sim.time });
    for (const o of sim.actors) {
      if (!o.alive) continue;
      const cx = o.m.pos.x;
      const cy = o.m.pos.y + 1.0;
      const cz = o.m.pos.z;
      const d = Math.hypot(cx - ox, cy - oy, cz - oz);
      if (d > R) continue;
      if (!map.los(ox, oy, oz, cx, cy, cz) && !map.los(ox, oy, oz, cx, o.m.pos.y + 1.6, cz)) continue;
      const f = Math.pow(1 - d / R, 0.75);
      const self = o === p.owner;
      if (self || sim.enemies(p.owner, o)) {
        damage(o, D * f * (self ? 0.45 : 1), p.owner, p.weapon, { from: { x: p.x, z: p.z }, counted: !self });
      }
      // knockback (rocket jumps!)
      const k = (isRocket ? 9 : 6) * f;
      const nx = (cx - ox) / (d || 1);
      const nz = (cz - oz) / (d || 1);
      o.m.vel.x += nx * k;
      o.m.vel.z += nz * k;
      o.m.vel.y = Math.max(o.m.vel.y, 0) + k * 0.6;
      if (k > 1) o.m.onGround = false;
    }
  }

  // ---------------------------------------------------------------
  //  Pickups
  // ---------------------------------------------------------------
  function pickupStep(dt) {
    for (const p of sim.pickups) {
      if (!p.active) {
        p.respawnIn -= dt;
        if (p.respawnIn <= 0) {
          p.active = true;
          sim.events.push({ type: 'pickupBack', pickup: p });
        }
        continue;
      }
      for (const a of sim.actors) {
        if (!a.alive) continue;
        const dx = a.m.pos.x - p.x;
        const dz = a.m.pos.z - p.z;
        if (dx * dx + dz * dz > 1.1 * 1.1 || Math.abs(a.m.pos.y - p.y) > 1.6) continue;
        if (!givePickup(a, p.type)) continue;
        p.active = false;
        p.respawnIn = RESPAWN[p.type];
        sim.events.push({ type: 'pickup', actor: a, pickup: p });
        break;
      }
    }
  }

  function givePickup(a, type) {
    const ars = a.arsenal;
    if (type === 'health') {
      if (a.hp >= 100) return false;
      a.hp = Math.min(100, a.hp + 50);
      return true;
    }
    if (type === 'armor') {
      if (a.armor >= 100) return false;
      a.armor = Math.min(100, a.armor + 50);
      return true;
    }
    if (type === 'ammo') {
      const prim = ars.slots[0];
      const w = WEAPONS[prim];
      const need = ars.ammo[prim].reserve < w.reserve || ars.grenades < GRENADE.max;
      if (!need) return false;
      ars.ammo[prim].reserve = w.reserve;
      ars.grenades = Math.min(GRENADE.max, ars.grenades + 1);
      return true;
    }
    // power weapons
    if (ars.slots[2] === type && ars.ammo[type].mag >= WEAPONS[type].mag) return false;
    ars.slots[2] = type;
    ars.ammo[type] = { mag: WEAPONS[type].mag, reserve: 0 };
    if (!a.isBot || a.ai.wantsPower !== false) switchTo(a, 2);
    return true;
  }

  // ---------------------------------------------------------------
  //  The main step
  // ---------------------------------------------------------------
  const moveEvents = [];
  sim.step = () => {
    const dt = DT;
    sim.time += dt;
    if (!sim.over) {
      sim.clock -= dt;
      if (sim.clock <= 0) {
        sim.clock = 0;
        // time's up: highest score wins (a draw is possible)
        if (rules.teams) {
          endMatch(sim.score.A === sim.score.B ? 'draw' : sim.score.A > sim.score.B ? 'A' : 'B');
        } else {
          const top = [...sim.actors].sort((x, y) => y.stats.kills - x.stats.kills);
          endMatch(top.length > 1 && top[0].stats.kills === top[1].stats.kills ? 'draw' : top[0]);
        }
      }
    }

    // forget old sounds, then bots decide what to do
    while (sim.noises.length && sim.time - sim.noises[0].time > 0.4) sim.noises.shift();
    if (sim.ai) {
      sim.ai.beginStep();
      for (const a of sim.actors) if (a.isBot && a.alive) sim.ai.think(a, dt);
    }

    for (const a of sim.actors) {
      if (!a.alive) {
        if (!sim.over) {
          a.respawnIn -= dt;
          if (a.respawnIn <= 0) spawn(a);
        }
        continue;
      }
      a.protect = Math.max(0, a.protect - dt);
      a.flinch = Math.max(0, a.flinch - dt * 4);

      // aiming down sights
      const ars = a.arsenal;
      const w = WEAPONS[currentId(ars)];
      const wantAds = a.input.aim && ars.switching <= 0 && ars.reloading <= 0;
      a.ads += ((wantAds ? 1 : 0) - a.ads) * Math.min(1, dt * 14);
      a.m.speedMult = w.moveMult * (1 - a.ads * 0.4);

      weaponStep(a, dt);

      // recoil slowly settles back
      a.recoil.p *= Math.exp(-dt * 5.5);
      a.recoil.y *= Math.exp(-dt * 5.5);

      moveEvents.length = 0;
      stepMover(a.m, a.input, dt, map, style, moveEvents);
      for (const e of moveEvents) sim.events.push({ ...e, actor: a });
      if (a.m.landed > 9) sim.events.push({ type: 'land', actor: a, speed: a.m.landed });
      if (a.m.onGround && a.m.moved > 0.02 && !a.m.crouching && Math.hypot(a.m.vel.x, a.m.vel.z) > 5.5) {
        // running feet make noise (bots can hear you sprint around a corner)
        if (((sim.time * 60) | 0) % 15 === a.id % 15) sim.noises.push({ actor: a, kind: 'step', x: a.m.pos.x, y: a.m.pos.y, z: a.m.pos.z, radius: 14, time: sim.time });
      }

      // health regen when out of combat
      if (sim.time - a.lastHitTime > REGEN_DELAY && a.hp < 100) a.hp = Math.min(100, a.hp + REGEN_RATE * dt);

      // one-shot inputs are used up
      const inp = a.input;
      inp.jump = inp.dash = inp.reload = inp.grenade = inp.melee = inp.last = false;
      inp.slot = -1;
      inp.next = 0;
    }

    stepProjectiles(dt);
    pickupStep(dt);
  };

  return sim;
}

export function blankInput() {
  return {
    mx: 0, mz: 0, jump: false, crouch: false, sprint: false, dash: false,
    fire: false, aim: false, reload: false, slot: -1, next: 0, last: false,
    grenade: false, melee: false,
  };
}
