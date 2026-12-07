// Wildreach: does the hero's ANIMATION look right? (Node, no browser)
// Run: node games/wildreach/tools/animtest.mjs [--verbose] [--only=<scenario name part>]
// Drives the real player physics + the real hero rig through walks, runs, slopes, jumps,
// climbs, glides, swims and a random fuzz run, and measures:
//   slide   — how fast a planted foot skates over the ground (m/s; real feet don't skate)
//   sink    — frames where a foot goes more than 3 cm into the ground
//   float   — standing still with a foot more than 5 cm above the ground
//   holds   — how far a climbing hand / foot is from its hold (m)
//   snaps   — frames where a joint turns more than 0.5 rad in 1/60 s (a visible pop)
//   bad     — NaN / Infinity anywhere in the skeleton
//   cost    — milliseconds per hero.update
// and the ANATOMY (does it move like a real body?):
//   arms    — elbows / forearms / hands more than 2 cm inside the body (hips, chest, pack, thighs...)
//   wrists  — a wrist bent past what a real one can (WRIST in heroIK.js)
//   hips    — a thigh past a real hip's range (forward / behind / out / across / twisted: HIP)
//   ankles  — a foot bent past a real ankle's range (toes up / pointed: ANKLE)
//   crossed — legs crossed (one foot over the middle line past the other) or knees / shins knocking
import { Vector3, Quaternion, Euler, Matrix4 } from 'three';
import { createWorld } from '../js/core/world.js';
import { createPlayer, stepPlayer, placePlayer, TUNING } from '../js/core/player.js';
import { groundHeight, heightAt, smoothNormal, START, SPOTS, cliffZ } from '../js/core/terrain.js';
import { createHero } from '../js/render/hero.js';
import { ARM_PTS, GUARD } from '../js/render/heroShape.js';
import { WRIST, ANKLE_UP, ANKLE_DOWN } from '../js/render/heroIK.js';
import { attachTrunks } from '../js/core/plants.js';
import { startChannel } from '../js/core/actions.js';

const VERBOSE = process.argv.includes('--verbose');
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7); // run just the scenarios whose name contains this
const f2 = (v) => v.toFixed(2);
const DT = 1 / 60;
const world = createWorld();
attachTrunks(world); // trees, rocks, bushes, logs are solid, as in the game
const p = createPlayer(world, world.spawn.x, world.spawn.z);
p.staminaMax = p.staminaMax || 100;
const hero = createHero(world);
const B = hero.bones;
const boneList = Object.values(B).filter((b) => b.name !== 'base');
const prevQ = boneList.map(() => new Quaternion());

// points on the sole (ankle-bone space): heel, middle, toe
const SOLE = [new Vector3(0, -0.075, 0.07), new Vector3(0, -0.075, -0.05), new Vector3(0, -0.075, -0.165)];
const FEET = [B.ftL, B.ftR];
const lastSole = FEET.map(() => SOLE.map(() => new Vector3()));
const _v = new Vector3();
// anatomy probes
const ARMS = [['L', -1], ['R', 1]].map(([s, side]) => ({ side, pts: ARM_PTS.map(([k, y, r]) => [B[k + s], y, r]), wr: B['wr' + s] }));
const guardParts = GUARD.map((n) => hero.shape.parts[n]).filter(Boolean);
const _e = new Euler(0, 0, 0, 'YXZ');
// how far real joints go (radians): a thigh forward / behind / out / across the middle / twisted;
// ankle toes-up / pointed
// (textbook ranges, a little over where it's normal to: twist ~45° in or out, across the middle ~30°)
const HIP = { flex: 2.3, ext: 0.6, out: 0.85, across: 0.52, twist: 0.8 };
const ANKLE = { up: ANKLE_UP, down: ANKLE_DOWN };
const LEGS = [['L', -1], ['R', 1]].map(([s, side]) => ({ side, hp: B['hp' + s], kn: B['kn' + s], ft: B['ft' + s] }));
const _d = new Vector3();
const _hipInv = new Matrix4();
const _pa = new Vector3();
const _pb = new Vector3();
const _pc = new Vector3();
const _pd = new Vector3();
// closest distance between segments a0-a1 and b0-b1
const _su = new Vector3();
const _sv = new Vector3();
const _sw = new Vector3();
const _sp = new Vector3();
function segDist(a0, a1, b0, b1) {
  const u = _su.copy(a1).sub(a0);
  const v2 = _sv.copy(b1).sub(b0);
  const w0 = _sw.copy(a0).sub(b0);
  const a = u.dot(u), b = u.dot(v2), c = v2.dot(v2), d = u.dot(w0), e = v2.dot(w0);
  const den = a * c - b * b;
  let sc = den > 1e-9 ? Math.max(0, Math.min(1, (b * e - c * d) / den)) : 0;
  const tc = Math.max(0, Math.min(1, (b * sc + e) / c));
  sc = Math.max(0, Math.min(1, (b * tc - d) / a));
  return _sp.copy(a0).addScaledVector(u, sc).distanceTo(_sw.copy(b0).addScaledVector(v2, tc));
}

let fresh = true;
const vis = { x: 0, y: 0, z: 0 };
function frame(inp) {
  Object.assign(p.input, inp);
  const sm = p.smooth;
  const k = Math.exp(-DT * 12);
  sm.x *= k;
  sm.y *= k;
  sm.z *= k;
  stepPlayer(world, p, DT);
  p.input.jump = false;
  p.input.drop = false;
  p.events.length = 0;
  vis.x = p.pos.x + sm.x;
  vis.y = p.pos.y + sm.y;
  vis.z = p.pos.z + sm.z;
  const t0 = performance.now();
  hero.update(p, vis, DT);
  const ms = performance.now() - t0;
  hero.root.updateMatrixWorld(true);
  return ms;
}
function tp(x, z, yaw = 0) {
  placePlayer(world, p, x, z);
  p.yaw = yaw;
  fresh = true;
  hero.reset();
}

// ---- one scenario: run `sec` seconds with an input function, collect the measurements ----
const ALL = [];
function scenario(name, sec, input, opts = {}) {
  const r = { name, stress: !!opts.stress, armClip: 0, armClipMax: 0, wrist: 0, wristMax: 0, hip: 0, hipMax: 0, hipWhat: '', ankle: 0, ankleMax: 0, cross: 0, slide: [], sink: 0, sinkMax: 0, float: 0, floatMax: 0, holds: [], snaps: 0, snapMax: 0, footFrames: 0, snapBone: '', bad: 0, cost: [], frames: 0, states: new Set() };
  if (ONLY && !name.includes(ONLY)) return r;
  const n = Math.round(sec / DT);
  for (let i = 0; i < n; i++) {
    const inp = typeof input === 'function' ? input(i * DT, i) : input;
    if (inp === null) break;
    r.cost.push(frame(inp));
    r.frames++;
    r.states.add(p.state);
    // NaN / Infinity
    let bad = false;
    for (const b of boneList) {
      const e = b.matrixWorld.elements;
      for (let j = 0; j < 16; j++) if (!Number.isFinite(e[j])) bad = true;
    }
    if (bad) r.bad++;
    // anatomy: arms stay out of the body, wrists within their range
    hero.shape.refresh();
    let clip = 0;
    for (const A of ARMS) {
      for (const [bone, y, rad] of A.pts) {
        _v.set(0, y, 0).applyMatrix4(bone.matrixWorld);
        for (const s of guardParts) {
          const d = hero.shape.depth(s, _v, rad);
          if (d > clip) {
            clip = d;
            if (d > 0.02) r.clipWhere = `${bone.name}@${y} in ${s.bone.name}`;
          }
        }
      }
      _e.setFromQuaternion(A.wr.quaternion, 'YXZ');
      const flex = -A.side * _e.z;
      const over = Math.max(flex - WRIST.flex, -WRIST.ext - flex, _e.x - WRIST.thumb, -WRIST.pinkie - _e.x, Math.abs(_e.y) - WRIST.twist);
      if (over > 0.05) {
        r.wrist++;
        if (VERBOSE && r.wrist <= 3) console.log(`    wrist ${name} t=${(i * DT).toFixed(2)} ${A.side < 0 ? 'L' : 'R'} twist ${f2(_e.y)} tilt ${f2(_e.x)} bend ${f2(flex)} (${p.state})`);
      }
      r.wristMax = Math.max(r.wristMax, over);
    }
    // legs: hip range (thigh direction + twist in the pelvis's frame), ankles, crossing
    {
      let over = 0;
      let what = '';
      for (const L of LEGS) {
        const q = L.hp.quaternion; // (the hip bones hang straight down from the pelvis at rest)
        _d.set(0, -1, 0).applyQuaternion(q);
        const flex = Math.atan2(-_d.z, -_d.y);
        const out = Math.asin(Math.max(-1, Math.min(1, _d.x * L.side)));
        let tw = 2 * Math.atan2(q.y, q.w);
        tw = Math.atan2(Math.sin(tw), Math.cos(tw));
        const o = { forward: flex - HIP.flex, behind: -HIP.ext - flex, out: out - HIP.out, across: -HIP.across - out, twist: Math.abs(tw) - HIP.twist };
        for (const k in o) if (o[k] > over) {
          over = o[k];
          what = `${L.side < 0 ? 'L' : 'R'} ${k} (flex ${f2(flex)} out ${f2(out)} twist ${f2(tw)}) t=${(i * DT).toFixed(2)} ${p.state}${hero.gait.weight > 0.5 ? (hero.gait.feet[L.side < 0 ? 0 : 1].down ? ' planted' : ' stepping') : ''}`;
        }
        const ax = L.ft.rotation.x;
        const ao = Math.max(ax - ANKLE.up, -ANKLE.down - ax);
        if (ao > 0.05) {
          r.ankle++;
          if (VERBOSE && r.ankle <= 3) console.log(`    ankle ${name} t=${(i * DT).toFixed(2)} ${L.side < 0 ? 'L' : 'R'} ${f2(ax)} (${p.state}, ${hero.gait.feet[L.side < 0 ? 0 : 1].down ? 'down' : 'step'})`);
        }
        r.ankleMax = Math.max(r.ankleMax, ao);
      }
      if (over > 0.05) {
        r.hip++;
        if (VERBOSE) {
          const kind = what.split(' ').slice(0, 2).join(' ') + (what.includes('stepping') ? ' step' : what.includes('planted') ? ' plant' : ' ' + p.state);
          (r.hipKinds ??= {})[kind] = (r.hipKinds[kind] ?? 0) + 1;
        }
        if (VERBOSE && r.hip <= 3) console.log(`    hip ${name} t=${(i * DT).toFixed(2)} ${what} (${p.state})`);
      }
      if (over > r.hipMax) {
        r.hipMax = over;
        r.hipWhat = what;
      }
      // crossed: in the pelvis's frame, the left ankle right of the right one; or knees / shins knocking
      _hipInv.copy(B.hips.matrixWorld).invert();
      _pa.setFromMatrixPosition(B.ftL.matrixWorld).applyMatrix4(_hipInv);
      _pb.setFromMatrixPosition(B.ftR.matrixWorld).applyMatrix4(_hipInv);
      let crossed = _pa.x > _pb.x + 0.03 ? 'feet' : '';
      _pa.setFromMatrixPosition(B.knL.matrixWorld);
      _pb.setFromMatrixPosition(B.ftL.matrixWorld);
      _pc.setFromMatrixPosition(B.knR.matrixWorld);
      _pd.setFromMatrixPosition(B.ftR.matrixWorld);
      const sd = segDist(_pa, _pb, _pc, _pd);
      if (!crossed && sd < 0.1) crossed = 'shins';
      if (!crossed && _pa.distanceTo(_pc) < 0.11) crossed = 'knees';
      if (crossed) {
        r.cross++;
        if (VERBOSE && r.cross <= 3) console.log(`    crossed ${name} t=${(i * DT).toFixed(2)} ${crossed} ${f2(sd)} m (${p.state})`);
      }
    }
    if (clip > 0.02) {
      r.armClip++;
      if (VERBOSE && (r.armClip <= 3 || process.env.ALLARM)) console.log(`    arm ${name} t=${(i * DT).toFixed(2)} ${r.clipWhere} ${f2(clip)} m (${p.state})`);
    }
    r.armClipMax = Math.max(r.armClipMax, clip);
    // joint pops
    if (!fresh) {
      for (let j = 0; j < boneList.length; j++) {
        const q = boneList[j].quaternion;
        const d = 2 * Math.acos(Math.min(1, Math.abs(q.dot(prevQ[j]))));
        if (d > r.snapMax) {
          r.snapMax = d;
          const e0 = new Euler().setFromQuaternion(prevQ[j]);
          const e1 = new Euler().setFromQuaternion(q);
          const fmt = (e) => `${f2(e.x)},${f2(e.y)},${f2(e.z)}`;
          r.snapBone = `${boneList[j].name} (${p.state}, t=${(i * DT).toFixed(2)}) ${fmt(e0)} -> ${fmt(e1)}`;
        }
        if (d > 0.5) {
          r.snaps++;
          if (VERBOSE && r.snaps <= 10) console.log(`    pop ${name} t=${(i * DT).toFixed(2)} ${boneList[j].name} ${f2(d)} rad (${p.state})`);
        }
      }
    }
    boneList.forEach((b, j) => prevQ[j].copy(b.quaternion));
    // feet on bare ground
    const g0 = groundHeight(p.pos.x, p.pos.z);
    const onTerrain = p.state === 'ground' && Math.abs(p.pos.y - g0) < 0.06;
    const still = Math.hypot(p.vel.x, p.vel.z) < 0.05;
    for (let f = 0; f < 2; f++) {
      let lo = Infinity;
      let li = 0;
      for (let s = 0; s < SOLE.length; s++) {
        _v.copy(SOLE[s]).applyMatrix4(FEET[f].matrixWorld);
        const h = _v.y - groundHeight(_v.x, _v.z);
        if (h < lo) {
          lo = h;
          li = s;
        }
        lastSole[f][s].__h = h;
        lastSole[f][s].__x = _v.x;
        lastSole[f][s].__z = _v.z;
      }
      if (onTerrain && !fresh && i * DT > (opts.settle ?? 0.25)) {
        r.footFrames++;
        // planted (the gait says this foot is down): how fast is the lowest bit of sole moving?
        const L = lastSole[f][li];
        const gf = hero.gait.feet[f];
        if (gf.down && gf.downT > DT * 1.5 && hero.gait.weight > 0.99 && L.__px !== undefined) r.slide.push(Math.hypot(L.__x - L.__px, L.__z - L.__pz) / DT);
        if (VERBOSE && lo < -0.03 && r.sink < 6) console.log(`    sink ${name} t=${(i * DT).toFixed(2)} foot ${f} ${gf.down ? 'down' : 'step'} s=${gf.s.toFixed(2)} theta=${gf.theta.toFixed(2)} depth ${(-lo).toFixed(3)} point ${li} mode ${hero.gait.out.mode} drop ${hero.gait.out.drop.toFixed(2)} w ${hero.gait.weight.toFixed(2)} miss ${_v.setFromMatrixPosition(FEET[f].matrixWorld).distanceTo(gf.A).toFixed(3)} ankle ${FEET[f].rotation.x.toFixed(2)} Ag ${(gf.A.y - groundHeight(gf.A.x, gf.A.z)).toFixed(2)} hd ${Math.hypot(gf.A.x - p.pos.x, gf.A.z - p.pos.z).toFixed(2)} sp ${Math.hypot(p.vel.x, p.vel.z).toFixed(1)}`);
        if (lo < -0.03) {
          r.sink++;
          if (VERBOSE && -lo > r.sinkMax) r.sinkAt = `t=${(i * DT).toFixed(2)} foot ${f} ${gf.down ? 'down' : 'step'} point ${li} (${p.state}, ${hero.gait.out.mode}, speed ${Math.hypot(p.vel.x, p.vel.z).toFixed(1)})`;
          r.sinkMax = Math.max(r.sinkMax, -lo);
        }
        if (still && lo > 0.05 && hero.gait.feet[f].down && hero.gait.weight > 0.5) {
          r.float++;
          r.floatMax = Math.max(r.floatMax, lo);
        }
      }
      for (const L of lastSole[f]) {
        L.__px = L.__x;
        L.__pz = L.__z;
      }
    }
    // climbing holds
    if (p.state === 'climb') {
      const d = hero.debug();
      if (d.ik[0] > 0.98) for (const L of d.limbs) if (L.step === 0 && !L.air) r.holds.push(Math.hypot(L.want[0] - L.at[0], L.want[1] - L.at[1], L.want[2] - L.at[2]));
      // (verbose) how close the knees come to a flat wall
      if (VERBOSE && d.ik[1] > 0.98 && d.wall.kind === 'box') {
        for (const k of [B.knL, B.knR]) {
          _v.setFromMatrixPosition(k.matrixWorld);
          const c = (_v.x - d.wall.W[0]) * d.wall.n[0] + (_v.y - d.wall.W[1]) * d.wall.n[1] + (_v.z - d.wall.W[2]) * d.wall.n[2];
          r.kneeWall = Math.min(r.kneeWall ?? 9, c);
        }
      }
    }
    fresh = false;
  }
  ALL.push(r);
  return r;
}

const med = (a) => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : 0);
const pct = (a, q) => (a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : 0);

// ---- the scenarios ----
const S = world.spawn;
// 1) standing still
tp(S.x, S.z);
scenario('idle', 4, { ax: 0, ay: 0 });
// 2) gaits on the meadow, curving gently so we stay in the open
for (const [name, mag, sprint] of [['walk', 0.35, false], ['jog', 0.7, false], ['run', 1, false], ['sprint', 1, true]]) {
  tp(S.x, S.z);
  scenario(name, 3.5, (t) => ({ ax: 0, ay: mag, camYaw: 0.25 * Math.sin(t * 0.8), sprint }));
}
// 3) start / stop / turn on the spot
tp(S.x, S.z);
scenario('start-stop', 6, (t) => ({ ax: 0, ay: t % 1.5 < 0.9 ? 1 : 0, camYaw: Math.floor(t / 1.5) * 1.4 }));
tp(S.x, S.z);
// (a stress test: full-speed 150° whip turns every 0.8 s)
scenario('sharp turns', 5, (t) => ({ ax: 0, ay: 1, camYaw: Math.floor(t / 0.8) % 2 ? 2.6 : 0 }), { stress: true });
// 4) a hillside: find a steady 15–25° slope near the start, walk up and down it
{
  let spot = null;
  const n = {};
  for (let r = 20; r < 300 && !spot; r += 6) {
    for (let a = 0; a < 6.28 && !spot; a += 0.3) {
      const x = START.x + Math.cos(a) * r;
      const z = START.z + Math.sin(a) * r;
      smoothNormal(x, z, 3, n);
      const ang = Math.acos(n.y);
      if (ang > 0.26 && ang < 0.42 && heightAt(x, z) > 2 && world.trunks(x, z).every((t) => Math.hypot(t.x - x, t.z - z) > t.br + 4)) spot = { x, z, up: Math.atan2(n.x, n.z) };
    }
  }
  if (spot) {
    // camYaw 0 = -z; uphill is against the normal's horizontal part
    const upYaw = Math.atan2(n.x, n.z);
    tp(spot.x, spot.z, upYaw);
    scenario('slope up', 2.5, { ax: 0, ay: 0.7, camYaw: upYaw });
    tp(spot.x, spot.z, upYaw + Math.PI);
    scenario('slope down', 2.5, { ax: 0, ay: 0.7, camYaw: upYaw + Math.PI });
    tp(spot.x, spot.z, upYaw + Math.PI / 2);
    scenario('slope across', 2.5, { ax: 0, ay: 0.5, camYaw: upYaw + Math.PI / 2 });
    tp(spot.x, spot.z, upYaw);
    scenario('slope idle', 2, { ax: 0, ay: 0, camYaw: upYaw });
  } else console.log('(no slope found)');
}
// 5) jumps
tp(S.x, S.z);
scenario('standing jumps', 4, (t, i) => ({ ax: 0, ay: 0, jump: i % 80 === 5 }));
tp(S.x, S.z);
scenario('running jumps', 4, (t, i) => ({ ax: 0, ay: 1, jump: i % 70 === 30 }));
tp(S.x + 20, S.z + 20);
p.pos.y += 7;
p.state = 'air';
p.fallPeak = p.pos.y;
scenario('7 m drop', 3, { ax: 0, ay: 0 });
// 6) climbing: a ruin tower wall, then the Sunward Cliff (rock)
{
  const tw = world.tower;
  tp(tw.x, tw.z + tw.hz + 4, -tw.yaw);
  p.stamina = p.staminaMax;
  scenario('climb tower', 9, (t) => ({ ax: t > 5 ? Math.sin(t * 1.5) : 0, ay: t > 5 ? 0 : 1, camYaw: -tw.yaw }));
  tp(START.x + 112, START.z + cliffZ(112).z1 + 6);
  p.stamina = p.staminaMax;
  scenario('climb cliff', 9, (t) => ({ ax: t > 6 ? 0.8 : 0, ay: t > 6 ? 0.3 : 1, camYaw: 0 }));
}
// 7) glide off the cliff top
{
  tp(START.x + 112, START.z + cliffZ(112).z1 - 8);
  p.pos.y += 25;
  p.state = 'air';
  p.fallPeak = p.pos.y;
  scenario('glide', 5, (t, i) => ({ ax: Math.sin(t), ay: 1, camYaw: Math.PI, jump: i === 10 }));
}
// 8) swim
tp(START.x + SPOTS.lake.x - 10, START.z + SPOTS.lake.z);
scenario('swim', 8, (t) => ({ ax: 1, ay: 0, camYaw: 0, sprint: t > 4 }));
// 9) life: idle fidgets (the camera looking around), Sky Shard cheers, knocked out + waking up
tp(S.x, S.z);
scenario('fidgets', 30, (t) => {
  hero.look(Math.sin(t * 0.3) * 1.5, 0.3 + Math.sin(t * 0.5) * 0.4, null);
  return { ax: 0, ay: 0 };
});
tp(S.x, S.z);
scenario('shard cheer', 6, (t, i) => {
  if (i === 10) hero.event({ type: 'shard' });
  if (i === 200) hero.event({ type: 'shard', all: true });
  return { ax: 0, ay: t > 2 && t < 3 ? 1 : 0 };
});
tp(S.x, S.z);
scenario('winded', 4, (t, i) => {
  if (i === 5) {
    p.stamina = 0;
    p.winded = true;
  }
  return { ax: 0, ay: 0 };
});
{
  tp(S.x + 20, S.z + 20);
  p.pos.y += 40;
  p.state = 'air';
  p.fallPeak = p.pos.y;
  let down = -1;
  const states = [];
  scenario('ko + get up', 8, (t, i) => {
    if (p.state === 'down' && down < 0) down = i;
    // like the game: lie there 1.3 s, wake up at the spawn
    if (down >= 0 && i === down + 78) {
      placePlayer(world, p, S.x, S.z);
      hero.event({ type: 'respawn' });
    }
    if (!states.includes(p.state)) states.push(p.state);
    return { ax: 0, ay: 0 };
  });
  if (down < 0) console.log('  (ko + get up: never got knocked out!)');
}
hero.look(0, 0.3, null);
// 10) the Dawnstaff and friends: swings, charge + burst, rolls, sneaking, throwing, flinching
{
  const base = { ax: 0, ay: 0, camYaw: 0, sprint: false, attack: false, roll: false, sneak: false, charge: false, chargeHeld: false, aim: false, aimHeld: false, useHeld: false };
  const go = (o) => ({ ...base, ...o });
  tp(S.x, S.z);
  p.staff = true;
  scenario('staff combo', 7, (t, i) => {
    const k = i % 110; // a full 3-hit combo, then a pause (walking forward for the second half)
    return go({ ay: t > 3.5 ? 0.8 : 0, camYaw: t > 3.5 ? 0.6 : 0, attack: k === 3 || k === 17 || k === 31 });
  });
  tp(S.x, S.z);
  scenario('charge + burst', 6, (t, i) => {
    const k = i % 150;
    return go({ charge: k === 5, chargeHeld: k >= 5 && k < 85, ay: k > 100 ? 0.6 : 0, camYaw: (Math.floor(i / 150) + Math.min(1, k / 30)) * 1.3 }); // (the camera swings round over half a second)
  });
  tp(S.x, S.z);
  // (rolling off any way you like = whip turns, so a stress test)
  scenario('dodge rolls', 6, (t, i) => {
    const dir = Math.floor(i / 60);
    return go({ ax: [0, 1, 0, -1, 0.7, -0.7][dir % 6], ay: [1, 0, -1, 0, 0.7, 0.7][dir % 6], camYaw: 0.4 * dir, roll: i % 60 === 20 });
  }, { stress: true });
  tp(S.x, S.z);
  p.stamina = 4; // (out of breath at first: sneaking doesn't need stamina)
  p.winded = true;
  p.staffOut = true; // (staff in hand at first; it's put away after a few seconds)
  p.fightAt = p.time;
  scenario('sneak', 7, (t, i) => go({ sneak: i === 2, ay: t < 6 ? (t % 2.5 < 1.8 ? 1 : 0) : 0, ax: t > 3 && t < 4.5 ? 0.6 : 0, camYaw: 0.6 * Math.sin(t * 0.9) }));
  p.sneak = false;
  tp(S.x, S.z);
  p.staffOut = false;
  scenario('throw', 6, (t, i) => {
    const k = i % 90;
    if (i === 180) p.staffOut = true; // (staff in the right hand: the left still throws)
    return go({ aim: k === 3, aimHeld: k >= 3 && k < 40, camYaw: Math.floor(i / 90) * 0.8, ay: k > 60 ? 0.5 : 0 });
  });
  tp(S.x, S.z);
  p.staffOut = false;
  // unbinding a gloom seal: the staff drawn and raised toward it while E is held (standing, then crouched)
  scenario('unbind a seal', 9, (t, i) => {
    const k = i % 180;
    const held = k >= 10 && k < 150;
    const yaw = Math.floor(i / 180) * 1.1;
    if (k === 10) startChannel(p, p.pos.x - Math.sin(yaw) * 2, p.pos.z - Math.cos(yaw) * 2);
    return go({ sneak: i === 185, useHeld: held, camYaw: yaw, ay: k > 160 ? 0.5 : 0 });
  });
  p.sneak = false;
  tp(S.x, S.z);
  scenario('flinch + pick up', 5, (t, i) => {
    if (i % 70 === 10) p.act = { kind: 'hit', t: 0, dur: TUNING.combat.hit.dur, vx: 0, vz: 0, face: null };
    if (i === 200) p.act = { kind: 'use', t: 0, dur: 0.7, vx: 0, vz: 0, face: null };
    return go({ ay: i < 140 && i % 70 > 40 ? 0.7 : 0 });
  });
  tp(S.x, S.z);
  p.staffOut = true;
  scenario('staff run + put away', 9, (t) => go({ ay: t < 3.5 ? 1 : 0, sprint: t > 1.5 && t < 3.5, camYaw: 0.3 * Math.sin(t) }));
  // everything at once, at random
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  tp(S.x, S.z);
  let cur = go({});
  scenario('fight fuzz', 30, (t, i) => {
    if (i % 20 === 0) cur = go({ ax: rnd() * 2 - 1, ay: rnd() * 2 - 1, camYaw: rnd() * 6.28, sprint: rnd() < 0.2, chargeHeld: rnd() < 0.2, aimHeld: rnd() < 0.15 });
    cur.attack = rnd() < 0.08;
    cur.roll = rnd() < 0.02;
    cur.sneak = rnd() < 0.01;
    cur.jump = rnd() < 0.01;
    cur.charge = cur.chargeHeld && rnd() < 0.2;
    cur.aim = cur.aimHeld && rnd() < 0.2;
    if (rnd() < 0.006) p.act = { kind: 'hit', t: 0, dur: TUNING.combat.hit.dur, vx: 0, vz: 0, face: null };
    return cur;
  }, { stress: true });
  p.staff = p.staffOut = p.sneak = false;
  p.act = null;
}
// 11) fuzz: random inputs from the start
{
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  tp(S.x, S.z);
  let cur = { ax: 0, ay: 0, camYaw: 0 };
  scenario('fuzz', 40, (t, i) => {
    if (i % 25 === 0) cur = { ax: rnd() * 2 - 1, ay: rnd() * 2 - 1, camYaw: rnd() * 6.28, sprint: rnd() < 0.3, jump: rnd() < 0.2 };
    else cur.jump = false;
    return cur;
  }, { stress: true });
}

// ---- report ----
let problems = 0;
const flag = (ok, msg) => {
  if (!ok) problems++;
  return ok ? '' : `  <-- ${msg}`;
};
const allSlide = [];
const allHolds = [];
const allCost = [];
console.log('scenario         slide(med/p90)  sink  float  holds(med)  snaps(max rad)  states');
for (const r of ALL) {
  allSlide.push(...r.slide);
  allHolds.push(...r.holds);
  allCost.push(...r.cost);
  const line = `${r.name.padEnd(16)} ${r.slide.length ? `${f2(med(r.slide))} / ${f2(pct(r.slide, 0.9))}`.padEnd(15) : '-'.padEnd(15)} ${String(r.sink).padStart(4)}  ${String(r.float).padStart(5)}  ${r.holds.length ? f2(med(r.holds)).padStart(10) : '-'.padStart(10)}  ${`${r.snaps} (${f2(r.snapMax)})`.padStart(14)}  ${[...r.states].join(',')}`;
  console.log(line + (r.bad ? `  NaN x${r.bad}` : ''));
  if (VERBOSE && r.snapMax > 0.3) console.log(`    worst joint: ${r.snapBone}`);
  if (VERBOSE && r.hipKinds) console.log(`    hip kinds: ${Object.entries(r.hipKinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  if (VERBOSE && r.kneeWall !== undefined) console.log(`    knees come within ${f2(r.kneeWall)} m of the wall`);
  if (VERBOSE && r.sink) console.log(`    deepest: ${f2(r.sinkMax)} m at ${r.sinkAt}`);
  if (VERBOSE && r.float) console.log(`    highest idle foot: ${f2(r.floatMax)} m`);
}
console.log('');
console.log('anatomy (frames)   arms in body   wrists    hips (worst rad over)     ankles    crossed');
for (const r of ALL) console.log(`${r.name.padEnd(16)} ${`${r.armClip} (${f2(r.armClipMax)})`.padStart(12)} ${`${r.wrist}`.padStart(8)}  ${`${r.hip} (${f2(Math.max(0, r.hipMax))})`.padStart(12)}${''.padEnd(12)} ${`${r.ankle} (${f2(Math.max(0, r.ankleMax))})`.padStart(9)} ${String(r.cross).padStart(9)}${VERBOSE && r.hipMax > 0.05 ? `   hip: ${r.hipWhat}` : ''}`);
const bad = ALL.reduce((s, r) => s + r.bad, 0);
const sink = ALL.reduce((s, r) => s + r.sink, 0);
const float = ALL.reduce((s, r) => s + r.float, 0);
const snaps = ALL.reduce((s, r) => s + r.snaps, 0);
console.log('');
console.log(`planted-foot slide: median ${f2(med(allSlide))} m/s, p90 ${f2(pct(allSlide, 0.9))} m/s${flag(med(allSlide) < 0.3, 'feet skate (want < 0.3)')}`);
const footFrames = ALL.reduce((s2, r) => s2 + r.footFrames, 0);
// deepest dip: < 12 cm in normal moves; the stress tests (whip turns, random mashing) may dip a
// toe a bit further for a frame or two while a leg catches up
const sinkMax = Math.max(0, ...ALL.filter((r) => !r.stress).map((r) => r.sinkMax));
const sinkStress = Math.max(0, ...ALL.filter((r) => r.stress).map((r) => r.sinkMax));
console.log(`feet in the ground (> 3 cm): ${sink} of ${footFrames} foot-frames, deepest ${f2(sinkMax)} m (stress tests ${f2(sinkStress)} m)${flag(sink <= footFrames * 0.01 && sinkMax < 0.12 && sinkStress < 0.3, 'sinking')}`);
console.log(`idle feet floating (> 5 cm): ${float} frames${flag(float <= 3, 'floating')}`);
console.log(`climb holds: median ${f2(med(allHolds))} m, p90 ${f2(pct(allHolds, 0.9))} m${flag(med(allHolds) < 0.03 && pct(allHolds, 0.9) < 0.1, 'hands / feet off their holds')}`);
console.log(`joint pops (> 0.5 rad in a frame): ${snaps}${flag(snaps <= 2, 'pops')}`);
console.log(`NaN frames: ${bad}${flag(bad === 0, 'broken skeleton')}`);
// anatomy: normal moves never; the stress tests on at most 1% of frames
const frames = (st) => ALL.filter((r) => r.stress === st).reduce((s2, r) => s2 + r.frames, 0);
const count = (st, k) => ALL.filter((r) => r.stress === st).reduce((s2, r) => s2 + r[k], 0);
const deepest = (k) => Math.max(0, ...ALL.map((r) => r[k]));
// anatomy budgets (share of frames): [normal scenarios, stress tests]. A few split-second
// moments are left (sprinting off sideways up a steep slope, whip turns every half second) -
// these keep it from getting worse
const BUDGET = { armClip: [0.001, 0.01], hip: [0.005, 0.15], ankle: [0, 0.01], cross: [0, 0.06] };
const within = (k) => count(false, k) <= frames(false) * BUDGET[k][0] && count(true, k) <= frames(true) * BUDGET[k][1];
console.log(`arms inside the body (> 2 cm): ${count(false, 'armClip')} of ${frames(false)} frames (stress tests ${count(true, 'armClip')} of ${frames(true)}), deepest ${f2(deepest('armClipMax'))} m${flag(within('armClip'), 'arms through the body')}`);
for (const [k, label] of [['hip', 'hips past their range'], ['ankle', 'ankles past their range'], ['cross', 'legs crossed / knocking']]) console.log(`${label}: ${count(false, k)} frames (stress tests ${count(true, k)} of ${frames(true)})${flag(within(k), label)}`);
console.log(`wrists past their range: ${count(false, 'wrist')} frames (stress tests ${count(true, 'wrist')}), worst ${f2(deepest('wristMax'))} rad over${flag(count(false, 'wrist') === 0 && count(true, 'wrist') <= frames(true) * 0.01, 'bent wrists')}`);
console.log(`hero.update: median ${med(allCost).toFixed(3)} ms, p99 ${pct(allCost, 0.99).toFixed(3)} ms${flag(med(allCost) < 0.2, 'too slow')}`);
console.log(problems ? `${problems} PROBLEM(S)` : 'ANIMATION OK');
process.exitCode = problems ? 1 : 0;
