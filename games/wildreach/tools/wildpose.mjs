// Wildreach wildlife pose check (Node): do the rabbits and deer (Frostpeak: reindeer, goats, ptarmigan) stand on their feet in every pose?
// Run: node games/wildreach/tools/wildpose.mjs [--verbose] [--region=frostpeak]
// (--region=frostpeak: the reindeer and mountain goats, also on a steep goat slope)
//
// Poses the real skinned shapes (render/wildlife.js) on flat ground — and on a slope — and skins
// every vertex on the CPU, for: standing, grazing, alert, and whole strides of the rabbit's hop
// (slow → racing) and the deer's walk → bounding run. Checks:
//  - nothing goes through the ground (lowest vertex ≥ -2.5 cm), no NaN
//  - some foot is always on the ground, except while a rabbit is in the air
//  - standing / grazing: every foot on the ground; alert: the hind feet (a rabbit sits up)
//  - grazing: the nose gets down into the grass
//  - no part jumps between frames (> 6 cm in one 60 Hz frame, beyond what the body moved + legs swinging)
import { Vector3 } from 'three';
import { makeRig, makeLook, poseAnimal, rigMatrices } from '../js/render/wildlife.js';

const VERBOSE = process.argv.includes('--verbose');
const DT = 1 / 60;
let allOk = true;
function report(name, msg, ok) {
  console.log(`${name.padEnd(22)} ${msg}${ok ? '' : '   <-- FAIL'}`);
  if (!ok) allOk = false;
}

const REGION = (process.argv.find((a) => a.startsWith('--region=')) || '').slice(9) || 'hearthmeadow';
const KINDS = REGION === 'frostpeak' ? ['reindeer', 'goat', 'ptarmigan'] : ['rabbit', 'deer'];
for (const kind of KINDS) {
  const rig = makeRig(kind);
  const geo = rig.geo;
  const P = geo.attributes.position;
  const SI = geo.attributes.skinIndex;
  const SW = geo.attributes.skinWeight;
  const N = P.count;
  const nB = rig.list.length;
  const mats = new Float32Array(nB * 16);
  const out = new Float32Array(N * 3);
  const prev = new Float32Array(N * 3);
  const _v = new Vector3();
  // the vertex closest to the nose tip (rest pose)
  let noseI = 0;
  {
    let bd = Infinity;
    const n = rig.def.nose;
    for (let i = 0; i < N; i++) {
      const d = Math.hypot(P.getX(i) - n[0], P.getY(i) - n[1], P.getZ(i) - n[2]);
      if (d < bd) {
        bd = d;
        noseI = i;
      }
    }
  }
  function skin() {
    rigMatrices(rig, mats, 0);
    for (let i = 0; i < N; i++) {
      const x = P.getX(i);
      const y = P.getY(i);
      const z = P.getZ(i);
      let ox = 0;
      let oy = 0;
      let oz = 0;
      for (let j = 0; j < 4; j++) {
        const w = SW.getComponent(i, j);
        if (!w) continue;
        const m = mats.subarray(SI.getComponent(i, j) * 16);
        ox += w * (m[0] * x + m[4] * y + m[8] * z + m[12]);
        oy += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
        oz += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
      }
      out[i * 3] = ox;
      out[i * 3 + 1] = oy;
      out[i * 3 + 2] = oz;
    }
  }
  // world positions of the foot points (their height; feetAt also keeps x, z)
  const feetAt = {};
  const feet = () => {
    const r = {};
    for (const name in rig.def.feet) {
      const b = rig.list[rig.BI[name]];
      let lo = Infinity;
      for (const q of rig.def.feet[name]) {
        _v.set(q[0], q[1], q[2]).applyMatrix4(b.matrixWorld.clone().multiply(rig.inv[rig.BI[name]]));
        if (_v.y < lo) feetAt[name] = [_v.x, _v.z];
        lo = Math.min(lo, _v.y);
      }
      r[name] = lo;
    }
    return r;
  };
  // the feet's heights above a sloped ground
  const rel = (f, ground) => Object.fromEntries(Object.entries(f).map(([k, y]) => [k, y - ground(feetAt[k][0], feetAt[k][1])]));

  // run a scenario: anim channels, seconds; ground(x, z) = height; the animal moves at anim.speed
  // (anim may be a function of time; air(t) = height above the ground (birds); noJump: skip the per-frame jump check)
  function run(name, anim, secs, { ground = () => 0, check, air = null, noJump = false }) {
    const A = (t) => (typeof anim === 'function' ? anim(t) : anim);
    const m = { kind, stag: true, anim: { speed: 0, graze: 0, alert: 0, fly: 0, flap: 0, land: 0, bank: 0, ...A(0) } };
    const L = makeLook(m, 0.3);
    let x = 0;
    let z = 0;
    const yaw = 0.4;
    const stats = { lowest: Infinity, nan: 0, jumps: 0, worstJump: 0, frames: 0, noseMin: Infinity, flight: 0, feetUp: 0, maxFootGap: 0 };
    let first = true;
    let bx = 0;
    let by = 0;
    let bz = 0;
    for (let t = 0; t < secs; t += DT) {
      Object.assign(m.anim, A(t));
      x += -Math.sin(yaw) * m.anim.speed * DT;
      z += -Math.cos(yaw) * m.anim.speed * DT;
      poseAnimal(rig, L, m, x, ground(x, z) + (air ? air(t) : 0), z, yaw, DT, t, { x: x + 10, y: 0, z: z - 10 }, ground, () => 0.5);
      skin();
      const settled = t > 1.2;
      // (how far the body moved this frame: parts may move that much more; swinging legs about as fast again)
      const h = rig.list[0].getWorldPosition(_v);
      const body = first ? 0 : Math.hypot(h.x - bx, h.y - by, h.z - bz) + m.anim.speed * DT * 1.2;
      bx = h.x;
      by = h.y;
      bz = h.z;
      let lo = Infinity;
      let worst = 0;
      for (let i = 0; i < N; i++) {
        const vx = out[i * 3];
        const vy = out[i * 3 + 1];
        const vz = out[i * 3 + 2];
        if (!Number.isFinite(vx + vy + vz)) stats.nan++;
        lo = Math.min(lo, vy - ground(vx, vz));
        if (!first) worst = Math.max(worst, Math.hypot(vx - prev[i * 3], vy - prev[i * 3 + 1], vz - prev[i * 3 + 2]) - body);
      }
      prev.set(out);
      first = false;
      if (!settled) continue;
      stats.frames++;
      stats.lowest = Math.min(stats.lowest, lo);
      if (!noJump && worst > 0.06) stats.jumps++;
      stats.worstJump = Math.max(stats.worstJump, worst);
      stats.noseMin = Math.min(stats.noseMin, out[noseI * 3 + 1] - ground(out[noseI * 3], out[noseI * 3 + 2]));
      const f = feet();
      const gaps = Object.values(f);
      if (Math.min(...gaps) > 0.025) stats.flight++;
      if (check) check(f, stats);
    }
    return stats;
  }
  const fmt = (s) => `lowest ${(s.lowest * 100).toFixed(1)} cm, nose ${(s.noseMin * 100).toFixed(0)} cm, worst jump ${(s.worstJump * 100).toFixed(1)} cm`;
  const base = (s) => s.nan === 0 && s.lowest > -0.025 && s.jumps === 0;
  // (on a slope steeper than you can walk, a hoof tip may dig in a little more)
  const steep = (s, g) => s.nan === 0 && s.lowest > (g > 1.2 ? -0.05 : -0.025) && s.jumps === 0;
  const allDown = (f, s) => {
    const g = Math.max(...Object.values(f));
    s.maxFootGap = Math.max(s.maxFootGap, g);
    if (g > 0.025) s.feetUp++;
  };
  const hindDown = (f, s) => {
    const hind = kind === 'rabbit' ? [f.footL, f.footR] : kind === 'ptarmigan' ? [f.legL, f.legR] : [f.hkL, f.hkR];
    const g = Math.max(...hind);
    s.maxFootGap = Math.max(s.maxFootGap, g);
    if (g > 0.025) s.feetUp++;
  };
  const slope = (x, z) => x * 0.25 - z * 0.3; // (a steep-ish hillside)

  {
    const s = run('still', {}, 3, { check: allDown });
    report(`${kind} still`, `${fmt(s)}, feet up ${s.feetUp}`, base(s) && s.feetUp === 0);
  }
  {
    const s = run('still slope', {}, 3, { ground: slope, check: () => {} });
    report(`${kind} still (slope)`, fmt(s), base(s));
  }
  {
    const s = run('graze', { graze: 1 }, 4, { check: allDown });
    const nose = kind === 'rabbit' ? 0.07 : kind === 'ptarmigan' ? 0.03 : 0.1;
    report(`${kind} graze`, `${fmt(s)}, feet up ${s.feetUp}`, base(s) && s.feetUp === 0 && s.noseMin < nose);
  }
  {
    const s = run('alert', { alert: 1 }, 3, { check: hindDown });
    report(`${kind} alert`, `${fmt(s)}, hind feet up ${s.feetUp}`, base(s) && s.feetUp === 0);
  }
  const speeds = { rabbit: [1.3, 4, 8, 11], deer: [1.1, 3, 6, 10.5], reindeer: [1.2, 3, 6, 10], goat: [0.9, 3, 6, 9.5], ptarmigan: [0.45] }[kind];
  for (const sp of speeds) {
    const s = run(`move ${sp}`, { speed: sp }, 4, {});
    // (a rabbit is in the air for part of every hop; a deer always has a hoof down, bar short bounds)
    const maxFlight = kind === 'rabbit' ? 0.7 : 0.25;
    report(`${kind} move ${sp} m/s`, `${fmt(s)}, in the air ${((s.flight / s.frames) * 100).toFixed(0)}%`, base(s) && s.flight / s.frames <= maxFlight);
  }
  {
    const s = run('run slope', { speed: speeds[speeds.length - 1] }, 3, { ground: slope });
    report(`${kind} run (slope)`, fmt(s), base(s));
  }
  // goats: standing and running on their steep slopes (45° where they live, 54° where they flee to),
  // facing up, down and across it: nothing through the ground, the feet not far off it
  if (kind === 'goat') {
    const yaw = 0.4;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    for (const g of [1.0, 1.4]) {
      for (const [dir, gx, gz] of [['up', fx, fz], ['down', -fx, -fz], ['across', -fz, fx]]) {
        const ground = (x, z) => g * (x * gx + z * gz);
        const gap = (f, st) => {
          st.maxFootGap = Math.max(st.maxFootGap, Math.max(...Object.values(f).map((y, i) => y)));
        };
        const s1 = run(`slope ${dir}`, {}, 3, { ground, check: (f, st) => gap(rel(f, ground), st) });
        report(`goat ${Math.round((Math.atan(g) * 180) / Math.PI)}° ${dir}`, `${fmt(s1)}, worst foot ${(s1.maxFootGap * 100).toFixed(0)} cm up`, steep(s1, g) && s1.maxFootGap < 0.04);
      }
      const s2 = run('slope run', { speed: 6 }, 3, { ground: (x, z) => g * (x * fx + z * fz) });
      report(`goat ${Math.round((Math.atan(g) * 180) / Math.PI)}° run up`, fmt(s2), steep(s2, g));
    }
  }
  // ptarmigan: flying well up with the wings beating; then a real flush → flight → landing from the sim
  if (kind === 'ptarmigan') {
    let tipI = 0;
    for (let i = 0; i < N; i++) if (P.getX(i) < P.getX(tipI)) tipI = i; // (the left wing's tip)
    for (const [name, flap, up] of [['fly', 1, 3], ['glide', 0, 2.5]]) {
      let lo = Infinity;
      let hi = -Infinity;
      const s = run(name, { fly: 1, flap, speed: 10 }, 3, { air: () => up, noJump: true, check: () => {
        lo = Math.min(lo, out[tipI * 3 + 1]);
        hi = Math.max(hi, out[tipI * 3 + 1]);
      } });
      const swing = hi - lo;
      report(`ptarmigan ${name}`, `lowest ${s.lowest.toFixed(2)} m up, wingtip swings ${(swing * 100).toFixed(0)} cm`, s.nan === 0 && s.lowest > up - 0.4 && (flap ? swing > 0.15 : swing < 0.05));
    }
    // the real thing: walk at a flock until it goes up, pose one bird every step as it flies off and lands
    const { setRegion, groundHeight } = await import('../js/core/terrain.js');
    setRegion('frostpeak');
    const { createWorld } = await import('../js/core/world.js');
    const { attachTrunks } = await import('../js/core/plants.js');
    const { createWildlife, stepWildlife } = await import('../js/core/wildlife.js');
    const world = createWorld();
    attachTrunks(world);
    const st = { flights: 0, lowest: Infinity, nan: 0, feetOff: 0, worstFoot: 0, pop: 0, maxAir: 0, frames: 0 };
    for (const seed of [5, 9, 14]) {
      const W = createWildlife(world, seed);
      const flocks = W.herds.filter((q) => q.kind === 'ptarmigan');
      const h = flocks[seed % flocks.length];
      const m = h.members[0];
      const p = { pos: { x: m.x + 20, y: 0, z: m.z + 6 }, vel: { x: -1.4, y: 0, z: 0 }, state: 'ground', sneak: false };
      const L = makeLook(m, 0.3);
      let b1 = null;
      let b2 = null;
      let flying = false;
      for (let t = 0; t < 22; t += DT) {
        const d = Math.hypot(p.pos.x - m.x, p.pos.z - m.z);
        if (d > 1.5 && m.state !== 'fly') {
          p.pos.x += ((m.x - p.pos.x) / d) * 1.4 * DT;
          p.pos.z += ((m.z - p.pos.z) / d) * 1.4 * DT;
        }
        stepWildlife(W, p, DT, null);
        W.events.length = 0;
        if (m.state === 'fly' && !flying) st.flights++;
        flying = m.state === 'fly';
        st.maxAir = Math.max(st.maxAir, m.air);
        const y = m.y + m.air;
        poseAnimal(rig, L, m, m.x, y, m.z, m.yaw, DT, t, p.pos, groundHeight, () => 0.5);
        skin();
        st.frames++;
        let lo = Infinity;
        for (let i = 0; i < N; i++) {
          if (!Number.isFinite(out[i * 3] + out[i * 3 + 1] + out[i * 3 + 2])) st.nan++;
          lo = Math.min(lo, out[i * 3 + 1] - groundHeight(out[i * 3], out[i * 3 + 2]));
        }
        st.lowest = Math.min(st.lowest, lo);
        // (standing: both feet on the snow)
        if (m.air === 0 && L.fly < 0.02) {
          const g = Object.values(rel(feet(), groundHeight));
          const worst = Math.max(...g.map(Math.abs));
          st.worstFoot = Math.max(st.worstFoot, worst);
          if (worst > 0.025) st.feetOff++;
        }
        // (the drawn body never jolts: its speed doesn't change by more than 1.8 m/s in one frame)
        const b = rig.list[0].getWorldPosition(_v).clone();
        if (b2 && Math.hypot(b.x - 2 * b1.x + b2.x, b.y - 2 * b1.y + b2.y, b.z - 2 * b1.z + b2.z) > 0.03) st.pop++;
        b2 = b1;
        b1 = b;
      }
    }
    report('ptarmigan flush+land', `${st.flights} flights, up to ${st.maxAir.toFixed(1)} m; lowest ${(st.lowest * 100).toFixed(1)} cm, feet off the snow ${st.feetOff} (worst ${(st.worstFoot * 100).toFixed(1)} cm), pops ${st.pop}`, st.flights >= 3 && st.nan === 0 && st.lowest > -0.025 && st.feetOff === 0 && st.pop === 0 && st.maxAir > 1.5);
  }
  if (VERBOSE) console.log(`  ${kind}: ${N} vertices, ${nB} bones`);
}
console.log(allOk ? 'WILD POSES OK' : 'WILD POSES PROBLEMS');
process.exit(allOk ? 0 : 1);
