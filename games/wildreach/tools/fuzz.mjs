// Wildreach movement fuzz: random inputs everywhere in Hearthmeadow, check nothing breaks
// Run: node games/wildreach/tools/fuzz.mjs [runs] [seconds]
import { createWorld } from '../js/core/world.js';
import { createPlayer, stepPlayer, placePlayer, TUNING } from '../js/core/player.js';
import { groundHeight, START, SEA } from '../js/core/terrain.js';
import { mulberry32 as rng } from '../js/core/noise.js';
const world = createWorld();
const DT = 1 / 60;
const RUNS = Number(process.argv[2] || 120), SECS = Number(process.argv[3] || 45);
const problems = {};
const bump = (k, info) => { problems[k] = (problems[k] || 0) + 1; if (problems[k] <= 3) console.log('  !', k, JSON.stringify(info)); };
const stateTime = {};
let steps = 0;
for (let r = 0; r < RUNS; r++) {
  const R = rng(1000 + r);
  // half the runs start near walls/ruins/the cliff, half anywhere
  let x, z;
  if (r % 2) { const b = world.boxes[(R() * world.boxes.length) | 0]; x = b.x + (R() - 0.5) * 14; z = b.z + (R() - 0.5) * 14; }
  else { x = START.x + (R() - 0.5) * 700; z = START.z + (R() - 0.5) * 700; }
  const p = createPlayer(world, x, z);
  placePlayer(world, p, x, z);
  let next = 0, inp = {}, airT = 0, stuckT = 0, lastP = { ...p.pos }, mantleT = 0;
  for (let i = 0; i < SECS * 60; i++) {
    const t = i * DT;
    if (t >= next) {
      next = t + 0.3 + R() * 1.8;
      if (R() < 0.45) {
        // seek a wall: face a ruin block or the cliff and push forward (and sometimes sideways / down)
        const b = world.boxes[(R() * world.boxes.length) | 0];
        const tx = R() < 0.5 ? b.x : START.x + 100 * (R() - 0.5) * 4, tz = R() < 0.5 ? b.z : START.z - 150;
        inp = { ax: R() < 0.6 ? 0 : R() * 2 - 1, ay: R() < 0.8 ? 1 : -1, camYaw: Math.atan2(-(tx - p.pos.x), -(tz - p.pos.z)), sprint: R() < 0.3 };
        next = t + 2 + R() * 6;
      } else inp = { ax: R() < 0.3 ? 0 : R() * 2 - 1, ay: R() < 0.25 ? 0 : R() * 2 - 0.6, camYaw: R() * Math.PI * 2, sprint: R() < 0.4 };
    }
    Object.assign(p.input, inp);
    p.input.jump = R() < (p.state === 'climb' ? 0.01 : 0.006);
    p.input.drop = R() < 0.004;
    stepPlayer(world, p, DT);
    steps++;
    stateTime[p.state] = (stateTime[p.state] || 0) + DT;
    const { x: px, y: py, z: pz } = p.pos;
    if (!Number.isFinite(px + py + pz) || !Number.isFinite(p.vel.x + p.vel.y + p.vel.z)) { bump('NaN', { r, t }); break; }
    const g = groundHeight(px, pz);
    if (py < g - 0.05) bump('under ground', { r, t: +t.toFixed(2), st: p.state, by: +(g - py).toFixed(2) });
    if (Math.hypot(p.vel.x, p.vel.y, p.vel.z) > TUNING.maxFall + 15) bump('too fast', { r, t, v: Math.hypot(p.vel.x, p.vel.y, p.vel.z) });
    if (p.state === 'climb' && p.climb.kind === 'terrain' && Math.abs(py - g) > 0.05) bump('off the rock while climbing', { r, t, d: py - g });
    if (p.state === 'air') { airT += DT; if (airT > 12) { bump('air 12s', { r, t: +t.toFixed(1), y: +py.toFixed(1), g: +g.toFixed(1), v: +p.vel.y.toFixed(1) }); airT = -1e9; } } else airT = 0;
    if (p.state === 'mantle') { mantleT += DT; if (mantleT > 1) bump('long mantle', { r, t }); } else mantleT = 0;
    // inside a ruin block?
    for (const b of world.boxes) {
      const dx = px - b.x, dz = pz - b.z;
      const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
      const hx = b.roof ? b.roof.w * (1 - (py + 0.1 - b.roof.y0) / b.roof.h) : b.hx; // the tent is an A-frame
      const inX = hx - Math.abs(lx), inZ = b.hz - Math.abs(lz);
      if (inX > 0.12 && inZ > 0.12 && py > b.y - b.hy + 0.05 && py < b.y + b.hy - 0.1) { bump('inside a block', { r, t: +t.toFixed(2), st: p.state, kind: b.kind, inX: +inX.toFixed(2), inZ: +inZ.toFixed(2) }); break; }
    }
    // stuck: pushing hard but not moving for 6 s (not climbing-in-place, not winded)
    const moved = Math.hypot(px - lastP.x, py - lastP.y, pz - lastP.z);
    const pushing = Math.abs(inp.ax || 0) + Math.abs(inp.ay || 0) > 0.6 && !p.winded;
    if (pushing && moved < 0.002) stuckT += DT; else stuckT = 0;
    if (stuckT > 6) { bump('stuck 6s', { r, t: +t.toFixed(1), st: p.state, pos: [px.toFixed(1), py.toFixed(1), pz.toFixed(1)] }); stuckT = -1e9; }
    lastP = { ...p.pos };
    if (p.state === 'down') { placePlayer(world, p, world.spawn.x, world.spawn.z); }
  }
}
console.log(`${RUNS} runs × ${SECS}s (${steps} steps)`);
console.log('time per state:', Object.entries(stateTime).map(([k, v]) => `${k} ${((100 * v) / (steps * DT)).toFixed(1)}%`).join('  '));
const ev = {}; console.log('PROBLEMS', JSON.stringify(problems));
