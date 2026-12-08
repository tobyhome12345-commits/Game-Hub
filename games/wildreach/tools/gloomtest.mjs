// Wildreach gloom test (Node): are the creatures fair, beatable and glitch-free?
// Run: node games/wildreach/tools/gloomtest.mjs [--verbose] [--only=fight|masher|path|careless|sneak|fuzz] [--camp=id] [--runs=N]
//
//  (every camp: Mossback Rock, Cliffside Ledge, Mirror Lake Arch, the Needle)
//  fight     a bot that fights properly (dodge-rolls wind-ups) clears the camp with health to spare
//  masher    a bot that only mashes swing (never rolls) also clears it, but takes more damage
//            (not the Needle: its Spitter floats out of reach until a stone knocks it down)
//  path      the lone Gloomling on the cliff path (the first fight) is easy
//  careless  sprinting straight in gets you spotted, every time
//  sneak     crouching, waiting for backs to turn, stones to look the other way: the seal unbinds unseen
//  fuzz      random play: creatures never NaN, sink, swim, end up inside rocks/trees/blocks,
//            jump about or leave their leash
//  and all the time: the no-cheat check (a creature only learns exactly where you are
//  by SEEING you: line of sight in the last 0.15 s, or you're hitting it point-blank)
import { createWorld } from '../js/core/world.js';
import { attachTrunks } from '../js/core/plants.js';
import { createPlayer, stepPlayer, placePlayer, waterDepth, TUNING } from '../js/core/player.js';
import { createCombat, stepCombat, predictStone } from '../js/core/combat.js';
import { createGloom, stepGloom, resetGloom, sealHere, warmGloom } from '../js/core/creatures.js';
import { startChannel, throwStart } from '../js/core/actions.js';
import { lineOfSight } from '../js/core/senses.js';
import { propPush } from '../js/core/colliders.js';
import { groundHeight, START, cliffZ } from '../js/core/terrain.js';

const args = process.argv.slice(2);
const VERBOSE = args.includes('--verbose');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7);
const RUNS = +((args.find((a) => a.startsWith('--runs=')) || '').slice(7) || 8);
const CAMP = (args.find((a) => a.startsWith('--camp=')) || '').slice(7);
const TRACE = +((args.find((a) => a.startsWith('--trace=')) || '').slice(8) || -1); // a seed to print every second of
const DT = 1 / 60;
const world = createWorld();
attachTrunks(world);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const L = (x, z) => ({ x: START.x + x, z: START.z + z });
const yawTo = (p, x, z) => Math.atan2(-(x - p.pos.x), -(z - p.pos.z));
// like a player watching their feet: turn a little rather than walk off a drop
function safeYaw(p, yaw, walls = false) {
  if (p.state !== 'ground') return yaw;
  for (const o of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2, 1.5, -1.5]) {
    const a = yaw + o;
    let ok = true;
    for (const r of [0.8, 1.6]) {
      const g = groundHeight(p.pos.x - Math.sin(a) * r, p.pos.z - Math.cos(a) * r);
      if (g < p.pos.y - 1.4 || (walls && g > p.pos.y + 0.9 * r)) ok = false; // (a drop; with walls: a slope too steep to walk)
    }
    if (ok) return a;
  }
  return yaw;
}
let rs = 1;
const rnd = () => ((rs = (rs * 16807) % 2147483647) - 1) / 2147483646;

// how to get to each camp (the explorer's routes) and where a run starts
const cz = cliffZ(112);
const CAMPS = {
  forest: { name: 'Mossback Rock', route: [L(-262, -40)], start: () => ({ x: -236 + (rnd() - 0.5) * 6, z: 1210 + (rnd() - 0.5) * 8, yaw: Math.PI / 2 }) },
  ledge: { name: 'Cliffside Ledge', route: [L(112, cz.z1 + 5)], start: () => ({ ...L(112 + (rnd() - 0.5) * 8, cz.z1 + 16 + rnd() * 4), yaw: 0 }) },
  isle: { name: 'Mirror Lake Arch', route: [L(205, 40)], start: () => ({ ...L(194 + (rnd() - 0.5) * 6, 40 + (rnd() - 0.5) * 8), yaw: -Math.PI / 2 }) },
  needle: { name: 'the Needle', route: [L(-140, 62), L(-158, 72)], start: () => ({ ...L(-128 + (rnd() - 0.5) * 8, 60 + (rnd() - 0.5) * 12), yaw: Math.PI / 2 }), noMash: 'the Spitter needs stones' },
  // (on the plateau at the top of Sunward Cliff, south of the tower: where you come up)
  watch: { name: 'the Old Watch', route: [], start: () => ({ ...L(40 + (rnd() - 0.5) * 10, -180 + (rnd() - 0.5) * 4), yaw: 0 }), noMash: 'the Warden must be dodged' },
};
const CAMP_IDS = Object.keys(CAMPS).filter((k) => !CAMP || k === CAMP);

const BASE = { ax: 0, ay: 0, camPitch: 0.28, sprint: false, jump: false, drop: false, attack: false, charge: false, chargeHeld: false, roll: false, sneak: false, aim: false, aimHeld: false, use: false, useHeld: false };
const problems = { nan: 0, ground: 0, water: 0, inside: 0, leash: 0, jump: 0, cheat: 0 };
const firstProblem = {};
let stepMs = 0;
let stepMax = 0;
let stepN = 0;

function flag(kind, msg) {
  problems[kind]++;
  if (!firstProblem[kind]) firstProblem[kind] = msg;
  if (VERBOSE && problems[kind] < 4) console.log('  !', kind, msg);
}

// ---------- a run ----------
function setup(seed, x, z, yaw) {
  const G = createGloom(world, {}, seed);
  G.hasStaff = true;
  while (!warmGloom(world, G)); // (as the game does over its first frames)
  const cb = createCombat();
  const p = createPlayer(world, x, z);
  p.staff = true;
  p.yaw = yaw;
  return { G, cb, p, t: 0, hurt: 0, kos: 0, alerts: 0, seen: false, minHp: p.health, losAt: new Map(), broken: null, last: new Map() };
}

const _o = { nx: 0, nz: 0 };
function insideSomething(c) {
  const r = c.K.r * 0.55;
  const lvl = c.y + (c.K.fly ? c.K.mid : 0.3); // (a floater: at its own height)
  for (const t of world.trunks(c.x, c.z)) if (propPush(t, c.x, c.z, lvl, r, _o) > 0.08) return t.kind || t.shape;
  for (const b of world.boxes) {
    if (b.y + b.hy < c.y + 0.35 || b.y - b.hy > c.y + 0.9) continue;
    const dx = c.x - b.x;
    const dz = c.z - b.z;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    if (Math.abs(lx) < b.hx + r - 0.08 && Math.abs(lz) < b.hz + r - 0.08) return 'block';
  }
  return null;
}

function step(S, inp) {
  const { G, cb, p } = S;
  Object.assign(p.input, BASE, inp);
  stepPlayer(world, p, DT);
  stepCombat(world, cb, p, DT);
  const t0 = performance.now();
  stepGloom(world, G, p, DT, cb);
  const ms = performance.now() - t0;
  stepMs += ms;
  stepMax = Math.max(stepMax, ms);
  stepN++;
  S.t += DT;
  for (const e of p.events) {
    if (e.type === 'hurt') S.hurt += e.amount;
    if (e.type === 'ko') S.kos++;
  }
  p.events.length = 0;
  const hitNow = new Set();
  for (const e of G.events) {
    if (e.type === 'gloomAlert') S.alerts++;
    if (e.type === 'gloomHit') hitNow.add(e.id);
    if (e.type === 'sealBroken') S.broken = e.how;
  }
  S.minHp = Math.min(S.minHp, p.health);
  // ---- checks on every creature ----
  for (const c of G.list) {
    if (c.dead || !c.camp.active) continue;
    const where = `${c.id} ${c.state} (${c.x.toFixed(1)}, ${c.y.toFixed(1)}, ${c.z.toFixed(1)}) t=${S.t.toFixed(1)}`;
    if (!Number.isFinite(c.x + c.y + c.z + c.yaw + c.vx + c.vz + c.spot)) flag('nan', where);
    if (c.K.fly ? c.y < groundHeight(c.x, c.z) + 0.15 : Math.abs(c.y - groundHeight(c.x, c.z)) > 0.02) flag('ground', where);
    if (waterDepth(c.x, c.z) > 0.45) flag('water', where);
    const ins = insideSomething(c);
    if (ins) flag('inside', `${where} in ${ins}`);
    if (Math.hypot(c.x - c.camp.x, c.z - c.camp.z) > c.camp.leash + 6) flag('leash', where);
    const prev = S.last.get(c.id);
    if (prev && Math.hypot(c.x - prev.x, c.z - prev.z) > 0.35) flag('jump', `${where} moved ${Math.hypot(c.x - prev.x, c.z - prev.z).toFixed(2)} m`);
    S.last.set(c.id, { x: c.x, z: c.z });
    // the no-cheat check: is there a line of sight from its eyes to the player right now?
    const d = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
    if (d < c.K.view + 3 && p.state !== 'down') {
      // (from its eyes where it stood when it looked this step, or where it is now)
      let los = false;
      for (const [x, y, z, yaw] of [[c.px, c.py, c.pz, c.pyaw], [c.x, c.y, c.z, c.yaw]]) {
        const ex = x - Math.sin(yaw) * 0.35;
        const ez = z - Math.cos(yaw) * 0.35;
        for (const h of [0.35, 1.0, 1.55]) if (!los && lineOfSight(world, ex, y + c.K.eye, ez, p.pos.x, p.pos.y + h * (p.sneak ? 0.62 : 1), p.pos.z)) los = true;
      }
      if (los) S.losAt.set(c.id, S.t);
    }
    if (c.seen && Math.abs(c.seen.t - G.time) < 1e-9) {
      const ok = S.t - (S.losAt.get(c.id) ?? -9) < 0.15 || (hitNow.has(c.id) && d < 6.5);
      if (!ok) flag('cheat', `${where}: knew where you were without seeing you`);
    }
  }
}

// ---------- bot helpers ----------
const forest = () => world.shards.find((s) => s.id === 'forest');
const alive = (S, campId) => S.G.list.filter((c) => !c.dead && c.camp.id === campId);
function nearest(S, list) {
  let best = null;
  let bd = Infinity;
  for (const c of list) {
    const d = Math.hypot(c.x - S.p.pos.x, c.z - S.p.pos.z) + Math.abs(c.y - S.p.pos.y) * 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}
// a pitch that throws a stone from here to land near (x, z) (null if none)
const _s = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
const _arc = [];
function aimAt(p, x, z) {
  const save = { camYaw: p.input.camYaw, camPitch: p.input.camPitch };
  p.input.camYaw = yawTo(p, x, z);
  let best = null;
  let bd = 2.5;
  for (let pitch = 0.9; pitch >= -0.7; pitch -= 0.05) {
    p.input.camPitch = pitch;
    throwStart(p, TUNING, _s);
    const hit = predictStone(world, _s, _arc, 3.5);
    if (!hit) continue;
    const d = Math.hypot(hit.x - x, hit.z - z);
    if (d < bd) {
      bd = d;
      best = { camYaw: p.input.camYaw, camPitch: pitch };
    }
  }
  Object.assign(p.input, save);
  return best;
}

// a pitch that throws a stone through (x, y, z) in the air (null if it can't get there)
function aimAtAir(p, x, y, z) {
  const save = { camYaw: p.input.camYaw, camPitch: p.input.camPitch };
  p.input.camYaw = yawTo(p, x, z);
  let best = null;
  let bd = 0.45;
  for (let pitch = 0.6; pitch >= -1.1; pitch -= 0.025) {
    p.input.camPitch = pitch;
    throwStart(p, TUNING, _s);
    predictStone(world, _s, _arc, 2);
    for (let i = 0; i < _arc.length; i += 3) {
      const d = Math.hypot(_arc[i] - x, _arc[i + 1] - y, _arc[i + 2] - z);
      if (d < bd) {
        bd = d;
        best = { camYaw: p.input.camYaw, camPitch: pitch };
      }
    }
  }
  Object.assign(p.input, save);
  return best;
}
// where a floater will be when a stone thrown now gets there
const FLYING = new Set(['suspect', 'investigate', 'chase', 'windup', 'recover', 'hurt']);
function lead(p, c) {
  const t = 0.22 + Math.hypot(c.x - p.pos.x, c.y - p.pos.y - 1.5, c.z - p.pos.z) / 17;
  const still = c.state === 'windup' ? 0.2 : 1;
  return [c.x + c.vx * t * still, c.y + c.K.mid + c.vy * t * still, c.z + c.vz * t * still];
}
// an orb coming at you: { o, side } (which way to roll) or null
function incoming(S, within = 0.9) {
  const p = S.p;
  for (const o of S.G.orbs) {
    const rx = p.pos.x - o.x;
    const ry = p.pos.y + 1 - o.y;
    const rz = p.pos.z - o.z;
    const v2 = o.vx * o.vx + o.vy * o.vy + o.vz * o.vz;
    const t = (rx * o.vx + ry * o.vy + rz * o.vz) / v2; // when it's closest
    if (t < 0 || t > within) continue;
    const miss = Math.hypot(rx - o.vx * t, ry - o.vy * t, rz - o.vz * t);
    if (miss < 1.1) return { o, t };
  }
  return null;
}

// ---------- fight (fighter / masher) ----------
// follows the route to the camp, fights whatever it can get at on its own level
function fight(seed, campId, roll, start) {
  const s = start;
  const S = setup(seed, s.x, s.z, s.yaw);
  const p = S.p;
  const camp = S.G.camps.find((c) => c.id === campId);
  const sh = camp.seal;
  const route = [...(CAMPS[campId]?.route || []), ...(sh ? [{ x: sh.x, z: sh.z }] : [])];
  let rollT = -9;
  let atkT = -9;
  let leg = 0;
  let throwPlan = null;
  let throwT = 0;
  let stoneT = -9;
  let stones = 0;
  while (S.t < 240) {
    const left = alive(S, campId);
    if (!left.length || S.kos) break;
    const level = left.filter((q) => Math.abs(q.y - p.pos.y) < 1.6);
    const c = nearest(S, level.length ? level : left);
    const d = Math.hypot(c.x - p.pos.x, c.z - p.pos.z);
    const dy = c.y - p.pos.y;
    const inp = {};
    const wind = left.find((q) => q.state === 'windup' && Math.abs(q.y - p.pos.y) < 1.4 && (q.K.attack ? q.t > q.K.attack.wind - 0.16 && Math.hypot(q.x - p.pos.x, q.z - p.pos.z) < 4.5 : q.atk === 'sweep' && q.t > q.K.sweep.wind - 0.3 && Math.hypot(q.x - p.pos.x, q.z - p.pos.z) < q.K.sweep.reach + 1.2));
    // the Warden: run out from under a slam, jump its shockwave, hit its crystal while it's open
    const boss = left.find((q) => q.K.boss);
    const bd = boss ? Math.hypot(boss.x - p.pos.x, boss.z - p.pos.z) : 99;
    const slamming = boss && boss.state === 'windup' && boss.atk === 'slam' && bd < 5.5;
    const wave = S.G.rings.find((g) => !g.hit && Math.hypot(p.pos.x - g.x, p.pos.z - g.z) - g.r > 0.2 && Math.hypot(p.pos.x - g.x, p.pos.z - g.z) - g.r < 1.3);
    const open = boss && boss.state === 'exposed' && Math.abs(boss.y - p.pos.y) < 1.4;
    // (a careful fighter stops swinging when the Warden draws its claw back: a swing would block the roll)
    const hold = roll && boss && boss.state === 'windup' && boss.atk === 'sweep' && bd < boss.K.sweep.reach + 1.2;
    const goal = route[Math.min(leg, route.length - 1)];
    if (goal && leg < route.length - 1 && Math.hypot(goal.x - p.pos.x, goal.z - p.pos.z) < 1.5) leg++;
    const orb = roll && incoming(S);
    const fly = left.find((q) => q.K.fly);
    const fd = fly ? Math.hypot(fly.x - p.pos.x, fly.z - p.pos.z) : 99;
    if (throwPlan) {
      // aiming a stone, then letting go (keep the aim still)
      Object.assign(inp, throwPlan, { aim: throwT === 0, aimHeld: throwT < 0.22 });
      throwT += DT;
      if (throwT > 0.5) throwPlan = null;
    } else if (roll && wave && p.state === 'ground') {
      // the shockwave's nearly here: jump it
      inp.camYaw = yawTo(p, boss ? boss.x : wave.x, boss ? boss.z : wave.z);
      inp.jump = true;
    } else if (roll && slamming && p.state === 'ground') {
      // it's rearing up: get out from under its fists (straight away from it)
      inp.camYaw = safeYaw(p, yawTo(p, boss.x, boss.z) + Math.PI);
      inp.ay = 1;
      inp.sprint = true;
    } else if (roll && open && p.state === 'ground') {
      // its crystal's open: in and hit it!
      inp.camYaw = yawTo(p, boss.x, boss.z);
      inp.ay = bd > 2 ? 1 : 0;
      inp.sprint = bd > 3;
      if (bd < 3 && S.t - atkT > 0.14) {
        inp.attack = true;
        atkT = S.t;
      }
    } else if (roll && wind && S.t - rollT > 0.7 && p.stamina > TUNING.combat.roll.cost && p.state === 'ground') {
      // roll out sideways (stick pointing 90° off the line to it)
      inp.camYaw = yawTo(p, wind.x, wind.z);
      inp.ax = (seed + Math.floor(S.t)) % 2 ? 1 : -1;
      inp.roll = true;
      rollT = S.t;
    } else if (orb && S.t - rollT > 0.7 && p.stamina > TUNING.combat.roll.cost && p.state === 'ground') {
      // an orb on its way: roll out of its path
      inp.camYaw = Math.atan2(-orb.o.vx, -orb.o.vz) + Math.PI;
      inp.ax = (seed + Math.floor(S.t * 2)) % 2 ? 1 : -1;
      inp.roll = true;
      rollT = S.t;
    } else if (fly && !level.length && fly.state === 'hurt' && fly.y - p.pos.y < 2.2 && fd < 6 && p.state === 'ground') {
      // knocked down: run in and hit it
      inp.camYaw = yawTo(p, fly.x, fly.z);
      inp.ay = fd > 1.8 ? 1 : 0;
      inp.sprint = fd > 3;
      if (fd < 2.6 && S.t - atkT > 0.14) {
        inp.attack = true;
        atkT = S.t;
      }
    } else if (roll && fly && !level.length && p.state === 'ground' && !p.act && fd < 19 && S.t - stoneT > 0.9 && (throwPlan = aimAtAir(p, ...lead(p, fly)))) {
      // a stone at the floating one (where it'll be when the stone gets there)
      throwT = 0;
      stoneT = S.t;
      stones++;
      Object.assign(inp, throwPlan, { aim: true, aimHeld: true });
      throwT += DT;
    } else if (fly && !level.length && p.state === 'ground' && fd >= 19) {
      inp.camYaw = safeYaw(p, yawTo(p, fly.x, fly.z));
      inp.ay = 1;
    } else if (roll && fly && !level.length && p.state === 'ground' && FLYING.has(fly.state)) {
      // it's after you: stay down here in the open and keep throwing (don't start a climb under fire)
      inp.camYaw = yawTo(p, fly.x, fly.z);
    } else if ((p.state === 'climb' || p.state === 'swim' || p.state === 'mantle') && goal) {
      // keep going (up the wall / across the water)
      inp.camYaw = yawTo(p, goal.x, goal.z);
      inp.ay = 1;
    } else if (level.length && d < 2.3 + (c.K.boss ? 0.7 : 0) && Math.abs(dy) < 1.3 && p.state === 'ground') {
      inp.camYaw = yawTo(p, c.x, c.z);
      if (S.t - atkT > 0.14 && !hold) {
        inp.attack = true;
        atkT = S.t;
      }
    } else if (dy < -2.5 && d < 8) {
      inp.camYaw = yawTo(p, c.x, c.z);
      inp.ay = 1; // (hop down off a ledge after it)
    } else if (level.length) {
      inp.camYaw = safeYaw(p, yawTo(p, c.x, c.z), true);
      inp.ay = d > 1.6 ? 1 : 0;
    } else if (p.state === 'ground' && p.stamina < p.staminaMax - 1 && leg > 0 && Math.hypot(goal.x - p.pos.x, goal.z - p.pos.z) < 6 && goal.y === undefined && p.pos.y < groundHeight(goal.x, goal.z) - 3) {
      // at the foot of a climb, tired: get your breath back first
      inp.camYaw = yawTo(p, goal.x, goal.z);
    } else if (goal && Math.hypot(goal.x - p.pos.x, goal.z - p.pos.z) > 1.2) {
      // on along the route (to the foot of the climb, then up)
      inp.camYaw = safeYaw(p, yawTo(p, goal.x, goal.z));
      inp.ay = 1;
    } else {
      inp.camYaw = yawTo(p, c.x, c.z);
      inp.ay = 1;
    }
    if (seed === TRACE && Math.floor(S.t) !== Math.floor(S.t - DT)) console.log(`      t${S.t.toFixed(0)} ${p.state} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) hp${p.health.toFixed(0)} leg${leg} | ${left.map((q) => `${q.id} ${q.state} (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`).join('; ')}`);
    step(S, inp);
    if (seed === TRACE) for (const e of S.G.events) if (/warden(Windup|Sweep|Smash|Slam)|gloomBite/.test(e.type)) console.log(`        ${S.t.toFixed(2)} ${e.type}${e.atk ? ' ' + e.atk : ''} | bot stam ${p.stamina.toFixed(0)} act ${p.act ? p.act.kind + ' ' + p.act.t.toFixed(2) : '-'} sinceRoll ${(S.t - rollT).toFixed(2)} d ${boss ? Math.hypot(boss.x - p.pos.x, boss.z - p.pos.z).toFixed(1) : '-'} safe ${(p.safeUntil - p.time).toFixed(2)}`);
  }
  if (VERBOSE) console.log(`    fight ${campId} ${seed}: t ${S.t.toFixed(0)} hp ${p.health.toFixed(0)} stones ${stones} kos ${S.kos} broken ${S.broken} player ${p.state} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) left: ${alive(S, campId).map((c) => `${c.id} ${c.state} hp${c.hp.toFixed(0)} (${c.x.toFixed(1)}, ${c.y.toFixed(1)}, ${c.z.toFixed(1)})`).join('; ')}`);
  return { ok: !alive(S, campId).length && !S.kos && (!camp.seal || S.broken === 'fight'), t: S.t, hp: S.minHp, hurt: S.hurt, kos: S.kos };
}

// ---------- careless: sprint straight in ----------
function careless(seed, campId) {
  const st = CAMPS[campId].start();
  const S = setup(seed, st.x, st.z, st.yaw);
  const sh = world.shards.find((q) => q.id === campId);
  const route = [...CAMPS[campId].route, { x: sh.x, z: sh.z }];
  // wait a while first (different patrol timing each run)
  const wait = rnd() * 20;
  while (S.t < wait) step(S, { camYaw: st.yaw });
  let leg = 0;
  while (S.t < wait + 90 && !S.alerts) {
    const spot = route[leg];
    if (leg < route.length - 1 && Math.hypot(spot.x - S.p.pos.x, spot.z - S.p.pos.z) < 1.5) leg++;
    step(S, { camYaw: yawTo(S.p, spot.x, spot.z), ay: 1, sprint: true });
    if (leg === route.length - 1 && Math.hypot(sh.x - S.p.pos.x, sh.z - S.p.pos.z) < 1.5) break;
  }
  return { spotted: S.alerts > 0, t: S.t - wait };
}

// ---------- sneak: crouch, wait for a gap, a stone to the far side, climb, unbind ----------
function sneakForest(seed) {
  const sh = forest();
  const S = setup(seed, -232, 1210, Math.PI / 2);
  const p = S.p;
  const camp = S.G.camps.find((c) => c.id === 'forest');
  const climb = L(-262, -40);
  const top = groundHeight(sh.x, sh.z);
  const wait = rnd() * 12;
  while (S.t < wait) step(S, { camYaw: Math.PI / 2 });
  let phase = 'approach';
  let throwPlan = null;
  let throwT = 0;
  let stones = 0;
  let pauseT = 0;
  const log = [];
  const go = (x, z, extra = {}) => ({ camYaw: yawTo(p, x, z), ay: 1, ...extra });
  // throw a stone at (x, z): aim for a few steps, then let go
  function throwTo(x, z) {
    const a = aimAt(p, x, z);
    if (!a) return false;
    throwPlan = a;
    throwT = 0;
    stones++;
    return true;
  }
  while (S.t < wait + 120 && !S.broken && !S.kos) {
    const inp = {};
    if (!p.sneak && p.state === 'ground' && phase !== 'climb') inp.sneak = true;
    const low = alive(S, 'forest').filter((c) => c.id !== 'forest-top');
    const topG = alive(S, 'forest').find((c) => c.id === 'forest-top');
    if (throwPlan) {
      // aiming, then release
      Object.assign(inp, throwPlan, { aim: throwT === 0, aimHeld: throwT < 0.3 });
      throwT += DT;
      if (throwT > 0.75) throwPlan = null;
    } else if (phase === 'approach') {
      // creep toward the foot of the climb; freeze while a guard nearby looks this way
      const watching = low.some((c) => {
        const d = Math.hypot(c.x - p.pos.x, c.z - p.pos.z);
        const ang = Math.abs(wrap(Math.atan2(-(p.pos.x - c.x), -(p.pos.z - c.z)) - c.yaw));
        return (d < 14 && ang < 1.3) || c.spot > 0.3;
      });
      if (watching) {
        pauseT += DT;
        // stuck waiting too long, or one is getting suspicious: a stone off to the south-west
        if ((pauseT > 6 || low.some((c) => c.spot > 0.45)) && p.state === 'ground' && !p.act && stones < 4) {
          throwTo(sh.x - 9, sh.z + 14);
          pauseT = 0;
        }
        inp.camYaw = yawTo(p, climb.x, climb.z);
      } else {
        pauseT = 0;
        Object.assign(inp, go(climb.x, climb.z));
        if (Math.hypot(climb.x - p.pos.x, climb.z - p.pos.z) < 1.4) {
          phase = 'distract';
          log.push(`at the rock ${S.t.toFixed(1)}`);
        }
      }
    } else if (phase === 'distract') {
      // a stone onto the far (west) side of the top, so the one up there looks away
      if (!p.act && throwTo(sh.x - 3.6, sh.z + 0.5)) phase = 'settle';
    } else if (phase === 'settle') {
      inp.camYaw = yawTo(p, sh.x, sh.z);
      // go when the one on top has turned away (or is far off to the west)
      if (!topG || (topG.state !== 'patrol' && Math.abs(wrap(Math.atan2(-(p.pos.x - topG.x), -(p.pos.z - topG.z)) - topG.yaw)) > 1.6)) {
        phase = 'climb';
        log.push(`climb ${S.t.toFixed(1)}`);
      } else if ((pauseT += DT) > 4) {
        pauseT = 0;
        phase = 'distract';
      }
    } else if (phase === 'climb') {
      Object.assign(inp, go(sh.x, sh.z));
      if (p.state === 'ground' && p.pos.y > top - 1.2) {
        phase = 'creep';
        log.push(`on top ${S.t.toFixed(1)}`);
      }
    } else if (phase === 'creep') {
      if (sealHere(S.G, p)) {
        phase = 'unbind';
        log.push(`unbinding ${S.t.toFixed(1)}`);
      } else Object.assign(inp, go(sh.x, sh.z, { ay: 0.8 }));
    } else if (phase === 'unbind') {
      inp.camYaw = yawTo(p, sh.x, sh.z);
      inp.useHeld = true;
      if (!p.act || p.act.kind !== 'channel') startChannel(p, sh.x, sh.z);
    }
    step(S, inp);
  }
  if (VERBOSE) console.log(`    sneak ${seed}: ${log.join(', ')} | stones ${stones} alerts ${S.alerts} broken ${S.broken} unbind ${camp.unbind.toFixed(2)}`);
  return { ok: S.broken === 'sneak' && S.alerts === 0, t: S.t - wait, stones, alerts: S.alerts, broken: S.broken };
}

// what a careful player watches for: is a guard looking this way (or already uneasy)?
function looksAt(c, x, z, far = 15, wide = 1.5) {
  const d = Math.hypot(x - c.x, z - c.z);
  if (d > far) return false;
  return Math.abs(wrap(Math.atan2(-(x - c.x), -(z - c.z)) - c.yaw)) < wide;
}
const uneasy = (c) => c.spot > 0.3 || c.state !== 'patrol';

// the last bit of every sneak: creep to the seal crouched and hold E
function creepAndUnbind(S, inp, sh, state) {
  const p = S.p;
  if (state.phase === 'creep') {
    if (sealHere(S.G, p)) {
      state.phase = 'unbind';
      state.log.push(`unbinding ${S.t.toFixed(1)}`);
    } else Object.assign(inp, { camYaw: yawTo(p, sh.x, sh.z), ay: 0.8 });
  } else if (state.phase === 'unbind') {
    inp.camYaw = yawTo(p, sh.x, sh.z);
    inp.useHeld = true;
    if (!p.act || p.act.kind !== 'channel') startChannel(p, sh.x, sh.z);
  }
}

// Cliffside Ledge: wait at the foot of the cliff until both pacing guards walk away, then climb
function sneakLedge(seed) {
  const st = CAMPS.ledge.start();
  const S = setup(seed, st.x, st.z, st.yaw);
  const p = S.p;
  const sh = world.shards.find((q) => q.id === 'ledge');
  const foot = CAMPS.ledge.route[0];
  const top = groundHeight(sh.x, sh.z);
  const wait = rnd() * 15;
  while (S.t < wait) step(S, { camYaw: st.yaw });
  const state = { phase: 'approach', log: [] };
  while (S.t < wait + 180 && !S.broken && !S.kos) {
    const inp = {};
    if (!p.sneak && p.state === 'ground' && state.phase !== 'climb') inp.sneak = true;
    const g = alive(S, 'ledge');
    if (state.phase === 'approach') {
      Object.assign(inp, { camYaw: yawTo(p, foot.x, foot.z), ay: 1 });
      if (Math.hypot(foot.x - p.pos.x, foot.z - p.pos.z) < 1.2) state.phase = 'watch';
    } else if (state.phase === 'watch') {
      inp.camYaw = yawTo(p, sh.x, sh.z);
      // both just setting off away from the shard (backs to it): the whole walk out + back is the time to climb
      if (g.every((c) => !uneasy(c) && c.anim.speed > 0.8 && Math.hypot(c.x - sh.x, c.z - sh.z) < 13 && !looksAt(c, sh.x, sh.z, 40, 1.9))) {
        state.phase = 'climb';
        state.log.push(`climb ${S.t.toFixed(1)}`);
      }
    } else if (state.phase === 'climb') {
      Object.assign(inp, { camYaw: yawTo(p, sh.x, sh.z), ay: 1 });
      if (p.state === 'ground' && p.pos.y > top - 1.2) {
        state.phase = 'creep';
        state.log.push(`on the ledge ${S.t.toFixed(1)}`);
      }
    } else creepAndUnbind(S, inp, sh, state);
    if (seed === TRACE && Math.floor(S.t * 2) !== Math.floor((S.t - DT) * 2)) console.log(`      t${S.t.toFixed(1)} ${state.phase} ${p.state}${p.sneak ? ' crouched' : ''} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) | ${S.G.list.filter((q) => !q.dead && q.camp.id === sh.id).map((q) => `${q.id} ${q.state} spot ${q.spot.toFixed(2)} vis ${q.vis.toFixed(2)} (${q.x.toFixed(1)}, ${q.z.toFixed(1)}) yaw ${q.yaw.toFixed(1)} pi ${q.pi % q.def.patrol.length}/${q.def.patrol.length} w ${q.wait.toFixed(1)} ${q.def.patrol[q.pi % q.def.patrol.length].end || ''} d ${Math.hypot(q.def.patrol[q.pi % q.def.patrol.length].x - q.x, q.def.patrol[q.pi % q.def.patrol.length].z - q.z).toFixed(2)}`).join('; ')}`);
    step(S, inp);
  }
  if (VERBOSE) console.log(`    sneak ledge ${seed}: ${state.log.join(', ')} | alerts ${S.alerts} broken ${S.broken} spots ${alive(S, 'ledge').map((c) => c.spot.toFixed(2)).join('/')}`);
  return { ok: S.broken === 'sneak' && S.alerts === 0, t: S.t - wait, stones: 0, alerts: S.alerts, broken: S.broken };
}

// Mirror Lake Arch: the guards walk the shore and stop at 3 lookouts to watch the water. Swim out
// (quietly) to the blind spot in line with the arch, wait there, and when they all stop at their
// lookouts (backs to the middle) slip ashore, creep through the arch to the seal and unbind it
function sneakIsle(seed) {
  const st = CAMPS.isle.start();
  const S = setup(seed, st.x, st.z, st.yaw);
  const p = S.p;
  const sh = world.shards.find((q) => q.id === 'isle');
  const shore = CAMPS.isle.route[0];
  // the blind spot between two lookouts that lines up with the arch (a straight way in to the seal)
  const best = world.boxes.find((b) => b.kind === 'lintel').yaw;
  const at = (r) => ({ x: sh.x + Math.sin(best) * r, z: sh.z + Math.cos(best) * r });
  const hold = at(16); // treading water here
  const wait = rnd() * 15;
  while (S.t < wait) step(S, { camYaw: st.yaw });
  const state = { phase: 'approach', log: [] };
  while (S.t < wait + 180 && !S.broken && !S.kos) {
    const inp = {};
    if (!p.sneak && p.state === 'ground' && state.phase !== 'swim' && state.phase !== 'approach') inp.sneak = true;
    const g = alive(S, 'isle');
    if (state.phase === 'approach') {
      // round the island in the water (22 m out), then in to the hold spot
      const a = Math.atan2(p.pos.x - sh.x, p.pos.z - sh.z);
      const r = Math.hypot(p.pos.x - sh.x, p.pos.z - sh.z);
      const da = wrap(best - a);
      let to = hold;
      if (Math.abs(da) > 0.25) {
        const a2 = a + Math.sign(da) * Math.min(Math.abs(da), 0.5);
        const R = r < 20 ? 24 : 22;
        to = { x: sh.x + Math.sin(a2) * R, z: sh.z + Math.cos(a2) * R };
      }
      Object.assign(inp, { camYaw: yawTo(p, to.x, to.z), ay: 1 });
      if (Math.hypot(hold.x - p.pos.x, hold.z - p.pos.z) < 1.5) {
        state.phase = 'hold';
        state.log.push(`off the island ${S.t.toFixed(1)}`);
      }
    } else if (state.phase === 'hold') {
      inp.camYaw = yawTo(p, sh.x, sh.z);
      // (they've all just stopped at their lookouts, facing out)
      const lookout = (c) => {
        const pt = c.def.patrol[c.pi % c.def.patrol.length];
        return c.state === 'patrol' && pt.face !== undefined && c.wait > 0.2 && c.wait < 1.5;
      };
      if (g.every((c) => !uneasy(c) && lookout(c))) {
        state.phase = 'swim';
        state.log.push(`go ${S.t.toFixed(1)}`);
      }
    } else if (state.phase === 'swim') {
      Object.assign(inp, { camYaw: yawTo(p, sh.x, sh.z), ay: 1 });
      if (p.state === 'ground') {
        state.phase = 'creep';
        state.log.push(`ashore ${S.t.toFixed(1)}`);
      }
    } else creepAndUnbind(S, inp, sh, state);
    if (seed === TRACE && Math.floor(S.t * 2) !== Math.floor((S.t - DT) * 2)) console.log(`      t${S.t.toFixed(1)} ${state.phase} ${p.state}${p.sneak ? ' crouched' : ''} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) | ${S.G.list.filter((q) => !q.dead && q.camp.id === sh.id).map((q) => `${q.id} ${q.state} spot ${q.spot.toFixed(2)} vis ${q.vis.toFixed(2)} (${q.x.toFixed(1)}, ${q.z.toFixed(1)}) yaw ${q.yaw.toFixed(1)} pi ${q.pi % q.def.patrol.length}/${q.def.patrol.length} w ${q.wait.toFixed(1)}`).join('; ')}`);
    step(S, inp);
  }
  if (VERBOSE) console.log(`    sneak isle ${seed}: ${state.log.join(', ')} | alerts ${S.alerts} broken ${S.broken} spots ${alive(S, 'isle').map((c) => c.spot.toFixed(2)).join('/')}`);
  return { ok: S.broken === 'sneak' && S.alerts === 0, t: S.t - wait, stones: 0, alerts: S.alerts, broken: S.broken };
}
// the Needle: watch the east gap from the meadow; go when both prowlers have just set off west
// (backs to the gap) and the Spitter has just floated past (round the back for a while). Creep in,
// climb, get your breath back on the ledge (crouched, in from the edge) and wait for it again
const NEEDLE_GAP = 1.55;
function sneakNeedle(seed) {
  const st = CAMPS.needle.start();
  const S = setup(seed, st.x, st.z, st.yaw);
  const p = S.p;
  const sh = world.shards.find((q) => q.id === 'needle');
  const at = (r) => ({ x: sh.x + Math.sin(NEEDLE_GAP) * r, z: sh.z + Math.cos(NEEDLE_GAP) * r });
  const via = at(24);
  const foot = at(9.5);
  const top = groundHeight(sh.x, sh.z);
  const wait = rnd() * 30;
  while (S.t < wait) step(S, { camYaw: st.yaw });
  const state = { phase: 'approach', log: [] };
  const angle = (x, z) => Math.atan2(x - sh.x, z - sh.z); // (round the Needle)
  // a prowler that just set off from the gap end (its back to it), or well round the far side
  const prowlOk = (c) => !uneasy(c) && ((c.leftEnd === 'near' && S.G.time - c.leftAt < 2.5) || Math.abs(wrap(angle(c.x, c.z) - NEEDLE_GAP)) > 2.2);
  // the Spitter (it goes round one way): just floated past, so it's round the back for a while
  const flyOk = (c, a) => {
    const rel = wrap(angle(c.x, c.z) - a);
    return !uneasy(c) && rel > 0.7 && rel < 2.6;
  };
  while (S.t < wait + 360 && !S.broken && !S.kos) {
    const inp = {};
    if (!p.sneak && p.state === 'ground' && !state.phase.startsWith('climb')) inp.sneak = true;
    const g = alive(S, 'needle');
    const prowl = g.filter((c) => !c.K.fly);
    const fly = g.find((c) => c.K.fly);
    if (state.phase === 'approach') {
      Object.assign(inp, { camYaw: safeYaw(p, yawTo(p, via.x, via.z)), ay: 1 });
      if (Math.hypot(via.x - p.pos.x, via.z - p.pos.z) < 1.2) state.phase = 'watch';
    } else if (state.phase === 'watch') {
      inp.camYaw = yawTo(p, sh.x, sh.z);
      if (p.stamina > p.staminaMax - 1 && prowl.every(prowlOk) && (!fly || flyOk(fly, NEEDLE_GAP))) {
        state.phase = 'climb1';
        state.log.push(`go ${S.t.toFixed(1)}`);
      }
    } else if (state.phase === 'climb1' || state.phase === 'climb2') {
      // creep to the face, then up (straight for the shard from the ledge)
      const to = state.phase === 'climb1' && p.pos.y < groundHeight(foot.x, foot.z) - 0.5 ? foot : sh;
      Object.assign(inp, { camYaw: yawTo(p, to.x, to.z), ay: 1 });
      // under a short bit of wall you can't grab: hop up it (like a player would)
      const dTo = Math.hypot(to.x - p.pos.x, to.z - p.pos.z);
      if (dTo < (state.best ?? 1e9) - 0.3 || p.state !== 'ground') {
        state.best = Math.min(dTo, state.best ?? 1e9);
        state.stuckT = 0;
      } else state.stuckT = (state.stuckT || 0) + DT;
      if (state.stuckT > 0.8 && p.state === 'ground') {
        inp.jump = true;
        state.stuckT = 0;
        state.best = 1e9;
      }
      if (p.state === 'ground' && p.pos.y > top - 1.2) {
        state.phase = 'creep';
        state.log.push(`on top ${S.t.toFixed(1)}`);
      } else if (state.phase === 'climb1' && p.state === 'ground' && p.pos.y > groundHeight(foot.x, foot.z) + 2) {
        state.phase = 'ledge';
        state.log.push(`ledge ${S.t.toFixed(1)}`);
      }
    } else if (state.phase === 'ledge') {
      // crouched on the ledge, in from the edge: breath back, then up when it's round the back again
      inp.camYaw = yawTo(p, sh.x, sh.z);
      if (Math.hypot(sh.x - p.pos.x, sh.z - p.pos.z) > 5.6) inp.ay = 0.4;
      if (p.stamina > p.staminaMax - 1 && (!fly || flyOk(fly, angle(p.pos.x, p.pos.z)))) {
        state.phase = 'climb2';
        state.log.push(`climb2 ${S.t.toFixed(1)}`);
      }
    } else creepAndUnbind(S, inp, sh, state);
    if (seed === TRACE && Math.floor(S.t * 2) !== Math.floor((S.t - DT) * 2)) console.log(`      t${S.t.toFixed(1)} ${state.phase} ${p.state}${p.sneak ? ' crouched' : ''} st${p.stamina.toFixed(0)} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) | ${g.map((q) => `${q.id} ${q.state} spot ${q.spot.toFixed(2)} vis ${q.vis.toFixed(2)} (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)}) a ${wrap(angle(q.x, q.z) - NEEDLE_GAP).toFixed(1)}`).join('; ')}`);
    step(S, inp);
  }
  if (VERBOSE) console.log(`    sneak needle ${seed}: ${state.log.join(', ')} | alerts ${S.alerts} broken ${S.broken} spots ${alive(S, 'needle').map((c) => c.spot.toFixed(2)).join('/')}`);
  return { ok: S.broken === 'sneak' && S.alerts === 0, t: S.t - wait, stones: 0, alerts: S.alerts, broken: S.broken };
}

// the Old Watch: wait at the south edge of the plateau until the guard at the south lookout sets
// off east (its back to you; the other one is round the far side, the tower between you). Creep
// past the sleeping Warden (not too close: it still half hears), climb the tower's south face and
// unbind the seal on top (from up there the tower's own edge hides you from the ring below)
function sneakWatch(seed) {
  const st = CAMPS.watch.start();
  const S = setup(seed, st.x, st.z, st.yaw);
  const p = S.p;
  const sh = world.shards.find((q) => q.id === 'watch');
  const tw = world.tower;
  const hide = { x: tw.x + 3, z: tw.z + 34 };
  const base = { x: tw.x + 2.6, z: tw.z + 5.5 };
  const top = tw.y + tw.hy;
  const wait = rnd() * 80; // (anywhere in the guards' round)
  while (S.t < wait) step(S, { camYaw: st.yaw });
  const state = { phase: 'approach', log: [] };
  const angle = (x, z) => Math.atan2(x - tw.x, z - tw.z); // (round the tower: 0 = south, + = east)
  while (S.t < wait + 300 && !S.broken && !S.kos) {
    const inp = {};
    if (!p.sneak && p.state === 'ground' && state.phase !== 'climb') inp.sneak = true;
    const g = alive(S, 'watch');
    const ring = g.filter((c) => !c.K.boss);
    const boss = g.find((c) => c.K.boss);
    if (state.phase === 'approach') {
      Object.assign(inp, { camYaw: safeYaw(p, yawTo(p, hide.x, hide.z)), ay: 1 });
      if (Math.hypot(hide.x - p.pos.x, hide.z - p.pos.z) < 1.2) state.phase = 'watch';
    } else if (state.phase === 'watch') {
      inp.camYaw = yawTo(p, tw.x, tw.z);
      // one just left the south lookout, walking away east
      const gone = ring.some((c) => {
        const a = angle(c.x, c.z);
        return a > 0.1 && a < 0.7 && c.anim.speed > 0.5;
      });
      if (p.stamina > p.staminaMax - 1 && boss && boss.state === 'sleep' && gone && ring.every((c) => !uneasy(c))) {
        state.phase = 'creep1';
        state.log.push(`go ${S.t.toFixed(1)}`);
      }
    } else if (state.phase === 'creep1') {
      Object.assign(inp, { camYaw: yawTo(p, base.x, base.z), ay: 1 });
      if (Math.hypot(base.x - p.pos.x, base.z - p.pos.z) < 1.5) {
        state.phase = 'climb';
        state.log.push(`at the tower ${S.t.toFixed(1)}`);
      }
    } else if (state.phase === 'climb') {
      Object.assign(inp, { camYaw: yawTo(p, sh.x, sh.z), ay: 1 });
      // (onto the plinth: hop up it when stuck)
      const dTo = Math.hypot(sh.x - p.pos.x, sh.z - p.pos.z);
      if (dTo < (state.best ?? 1e9) - 0.3 || p.state !== 'ground') {
        state.best = Math.min(dTo, state.best ?? 1e9);
        state.stuckT = 0;
      } else state.stuckT = (state.stuckT || 0) + DT;
      if (state.stuckT > 0.8 && p.state === 'ground') {
        inp.jump = true;
        state.stuckT = 0;
        state.best = 1e9;
      }
      if (p.state === 'ground' && p.pos.y > top - 0.5) {
        state.phase = 'creep';
        state.log.push(`on top ${S.t.toFixed(1)}`);
      }
    } else creepAndUnbind(S, inp, sh, state);
    if (seed === TRACE && Math.floor(S.t * 2) !== Math.floor((S.t - DT) * 2)) console.log(`      t${S.t.toFixed(1)} ${state.phase} ${p.state}${p.sneak ? ' crouched' : ''} st${p.stamina.toFixed(0)} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) | ${g.map((q) => `${q.id} ${q.state} spot ${q.spot.toFixed(2)} vis ${q.vis.toFixed(2)}${q.K.boss ? ` drowse ${q.drowse.toFixed(2)}` : ''} (${q.x.toFixed(1)}, ${q.z.toFixed(1)}) a ${angle(q.x, q.z).toFixed(1)}`).join('; ')}`);
    step(S, inp);
  }
  if (VERBOSE) console.log(`    sneak watch ${seed}: ${state.log.join(', ')} | alerts ${S.alerts} broken ${S.broken} spots ${alive(S, 'watch').map((c) => `${c.id} ${c.state} ${c.spot.toFixed(2)}`).join('/')}`);
  return { ok: S.broken === 'sneak' && S.alerts === 0, t: S.t - wait, stones: 0, alerts: S.alerts, broken: S.broken };
}

const SNEAK = { forest: sneakForest, ledge: sneakLedge, isle: sneakIsle, needle: sneakNeedle, watch: sneakWatch };

// ---------- fuzz: random play round the camps ----------
function fuzz(seed, secs) {
  const led = world.shards.find((q) => q.id === 'ledge');
  const isl = world.shards.find((q) => q.id === 'isle');
  const ndl = world.shards.find((q) => q.id === 'needle');
  const tw = world.tower;
  const spots = [{ x: -240, z: 1210 }, L(60, -50), { x: -275, z: 1190 }, { x: -262, z: 1225 }, { x: led.x - 2, z: led.z }, { x: isl.x + 3, z: isl.z }, { x: ndl.x + 13, z: ndl.z + 2 }, { x: ndl.x - 1, z: ndl.z }, { x: tw.x + 5, z: tw.z + 13 }, { x: tw.x - 12, z: tw.z - 6 }];
  const s = spots[seed % spots.length];
  const S = setup(seed, s.x + (rnd() - 0.5) * 6, s.z + (rnd() - 0.5) * 6, rnd() * 6.28);
  const p = S.p;
  let cur = { ...BASE, camYaw: 0 };
  let next = 0;
  let ko = 0;
  while (S.t < secs) {
    if (S.t >= next) {
      next = S.t + 0.2 + rnd() * 1.2;
      const c = nearest(S, S.G.list.filter((q) => !q.dead));
      cur = {
        camYaw: c && rnd() < 0.6 ? yawTo(p, c.x, c.z) + (rnd() - 0.5) : rnd() * 6.28,
        camPitch: 0.28 + (rnd() - 0.5) * 0.8,
        ay: rnd() < 0.7 ? 1 : 0,
        ax: rnd() < 0.3 ? (rnd() < 0.5 ? -1 : 1) : 0,
        sprint: rnd() < 0.3,
        jump: rnd() < 0.15,
        attack: rnd() < 0.35,
        roll: rnd() < 0.1,
        sneak: rnd() < 0.08,
        charge: rnd() < 0.08,
        chargeHeld: rnd() < 0.5,
        aim: rnd() < 0.08,
        aimHeld: rnd() < 0.5,
      };
    }
    step(S, cur);
    cur.jump = cur.attack = cur.roll = cur.sneak = cur.charge = cur.aim = false;
    if (p.state === 'down') {
      ko++;
      // wake up somewhere near again; everything still standing heals and goes home
      for (let i = 0; i < 60; i++) step(S, {});
      placePlayer(world, p, s.x, s.z);
      p.health = p.healthMax;
      resetGloom(S.G);
      S.last.clear();
    }
  }
  return { kos: ko };
}

// ---------- run them ----------
const R = (name) => !ONLY || ONLY.split(',').includes(name);
let allOk = true;
const sh = forest();
for (const id of CAMP_IDS) {
  const C = CAMPS[id];
  if (R('fight')) {
    const res = [];
    for (let i = 0; i < RUNS; i++) res.push(fight(100 + i, id, true, C.start()));
    const ok = res.filter((r) => r.ok).length;
    const hp = res.map((r) => r.hp).sort((a, b) => a - b);
    console.log(`fight    ${C.name.padEnd(17)} cleared ${ok}/${RUNS}   lowest health ${hp[0].toFixed(0)}  median ${hp[hp.length >> 1].toFixed(0)}   avg ${(res.reduce((a, r) => a + r.t, 0) / RUNS).toFixed(0)} s`);
    allOk &&= ok === RUNS && hp[hp.length >> 1] >= 40;
  }
  if (R('masher')) {
    const res = [];
    for (let i = 0; i < RUNS; i++) res.push(fight(200 + i, id, false, C.start()));
    const ok = res.filter((r) => r.ok).length;
    const dmg = res.map((r) => r.hurt).sort((a, b) => a - b);
    console.log(`masher   ${C.name.padEnd(17)} cleared ${ok}/${RUNS}   damage taken median ${dmg[dmg.length >> 1].toFixed(0)}  KOs ${res.reduce((a, r) => a + r.kos, 0)}${C.noMash ? `   (should mostly fail: ${C.noMash})` : ''}`);
    allOk &&= C.noMash ? ok <= RUNS / 2 : ok >= RUNS / 2;
  }
  if (R('careless')) {
    const res = [];
    for (let i = 0; i < RUNS; i++) res.push(careless(400 + i, id));
    const n = res.filter((r) => r.spotted).length;
    console.log(`careless ${C.name.padEnd(17)} spotted ${n}/${RUNS} sprinting straight in`);
    allOk &&= n === RUNS;
  }
  if (R('sneak')) {
    const res = [];
    for (let i = 0; i < RUNS; i++) res.push(SNEAK[id](500 + i));
    const ok = res.filter((r) => r.ok).length;
    console.log(`sneak    ${C.name.padEnd(17)} unbound unseen ${ok}/${RUNS}   avg ${(res.filter((r) => r.ok).reduce((a, r) => a + r.t, 0) / Math.max(1, ok)).toFixed(0)} s, ${(res.reduce((a, r) => a + r.stones, 0) / RUNS).toFixed(1)} stones`);
    allOk &&= ok >= RUNS * 0.75;
  }
}
if (R('path') && !CAMP) {
  const c0 = L(56, -46);
  const res = [];
  for (let i = 0; i < RUNS; i++) res.push(fight(300 + i, 'path', true, { x: c0.x + (rnd() - 0.5) * 4, z: c0.z + (rnd() - 0.5) * 4, yaw: 0 }));
  const ok = res.filter((r) => r.ok).length;
  const hp = res.map((r) => r.hp).sort((a, b) => a - b);
  console.log(`path     the cliff-path Gloomling beaten ${ok}/${RUNS}   lowest health ${hp[0].toFixed(0)}`);
  allOk &&= ok === RUNS && hp[0] >= 50;
}
if (R('fuzz') && !CAMP) {
  let kos = 0;
  for (let i = 0; i < RUNS; i++) kos += fuzz(600 + i, 90).kos;
  console.log(`fuzz     ${RUNS} × 90 s of random play (${kos} knock-outs)`);
}
void sh;
const bad = Object.entries(problems).filter(([, n]) => n > 0);
console.log(`problems ${JSON.stringify(problems)}`);
for (const [k] of bad) console.log(`  first ${k}: ${firstProblem[k]}`);
console.log(`stepGloom ${(stepMs / Math.max(1, stepN)).toFixed(3)} ms avg, ${stepMax.toFixed(2)} ms max`);
allOk &&= bad.length === 0;
console.log(allOk ? 'GLOOM OK' : 'GLOOM NEEDS WORK');
