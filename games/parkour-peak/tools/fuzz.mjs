// =============================================================
//  FUZZ — mash random buttons for a long time, look for trouble
// =============================================================
//  Problems it looks for:
//   nan     a position / speed that isn't a number
//   inside  the body stuck more than 2 cm inside a solid box
//   speed   moving impossibly fast (a teleport)
//   pop     the drawn body (position + smooth offset) jumping
//   stuck   same spot + state for 20 s while pressing keys
//   state   a state with missing data (hang without a ledge…)
//  usage: node games/parkour-peak/tools/fuzz.mjs [runs=40] [secs=90] [--level=tutorial|spire|all]
//  (the Spire's runs start on random platforms up the tower; "inside"
//  also checks the round tower wall)
// =============================================================

import { getLevel } from '../js/core/levels.js';
import { createPlayer, stepPlayer, respawn, placePlayer, freeAt, TUNING } from '../js/core/player.js';

const pos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const runs = +(pos[0] || 40);
const secs = +(pos[1] || 90);
const LEVEL = process.argv.find((a) => a.startsWith('--level='))?.split('=')[1] || 'all';
const LEVELS = LEVEL === 'all' ? ['tutorial', 'spire'] : [LEVEL];
let C;
const DT = TUNING.dt;
const problems = {};
const add = (k, msg) => {
  problems[k] = problems[k] || [];
  if (problems[k].length < 4) problems[k].push(msg);
  problems[k].n = (problems[k].n || 0) + 1;
};
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function depthInside(p) {
  let worst = 0;
  const R = TUNING.R;
  for (const b of C.boxes) {
    const dx = Math.min(p.x + R - b.x0, b.x1 - (p.x - R));
    const dy = Math.min(p.y + p.h - b.y0, b.y1 - p.y);
    const dz = Math.min(p.z + R - b.z0, b.z1 - (p.z - R));
    if (dx > 0 && dy > 0 && dz > 0) worst = Math.max(worst, Math.min(dx, dy, dz));
  }
  if (C.cyl) worst = Math.max(worst, Math.hypot(p.x - C.cyl.x, p.z - C.cyl.z) - (C.cyl.r - R));
  return worst;
}

let steps = 0;
let ms = 0;
const seen = {};
for (let run = 0; run < runs * LEVELS.length; run++) {
  C = getLevel(LEVELS[run % LEVELS.length]);
  const r = mulberry32(run * 7919 + 17);
  const p = createPlayer();
  respawn(p, C, run % C.checkpoints.length);
  if (C.legs) {
    let g;
    do g = C.legs[Math.floor(r() * C.legs.length)];
    while (!freeAt(C, g.x, g.y + 0.01, g.z, TUNING.height));
    placePlayer(p, g.x, g.y, g.z, r() * 6.28);
  }
  const inp = { mx: 0, mz: 0, jump: false, jumpP: false, crouch: false, crouchP: false };
  let hold = 0;
  let still = 0;
  let sx = p.x;
  let sy = p.y;
  let sz = p.z;
  let lx = p.x + p.smooth.x;
  let ly = p.y + p.smooth.y;
  let lz = p.z + p.smooth.z;
  for (let i = 0; i < secs / DT; i++) {
    if (--hold <= 0) {
      hold = 3 + Math.floor(r() * 40);
      const a = r() * Math.PI * 2;
      const m = r() < 0.15 ? 0 : r() < 0.7 ? 1 : r();
      inp.mx = Math.sin(a) * m;
      inp.mz = Math.cos(a) * m;
      const j = r() < 0.35;
      inp.jumpP = j && !inp.jump;
      inp.jump = j;
      const c = r() < 0.2;
      inp.crouchP = c && !inp.crouch;
      inp.crouch = c;
    }
    // now and then walk toward the next checkpoint so it explores the course
    if (r() < 0.002 && p.cp + 1 < C.checkpoints.length) {
      const c = C.checkpoints[p.cp + 1];
      const d = Math.hypot(c.x - p.x, c.z - p.z) || 1;
      inp.mx = (c.x - p.x) / d;
      inp.mz = (c.z - p.z) / d;
    }
    const ox = p.x;
    const oy = p.y;
    const oz = p.z;
    p.events.length = 0;
    const t0 = performance.now();
    stepPlayer(p, C, inp);
    ms += performance.now() - t0;
    steps++;
    inp.jumpP = inp.crouchP = false;
    seen[p.state] = (seen[p.state] || 0) + 1;
    const respawned = p.events.some((e) => e.type === 'respawn' || e.type === 'fallreset');
    // decay the smoothing like main.js does
    const k = Math.exp(-12 * DT);
    p.smooth.x *= k;
    p.smooth.y *= k;
    p.smooth.z *= k;
    const where = `${C.id} run ${run} t=${(i * DT).toFixed(2)} ${p.state} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
    if (![p.x, p.y, p.z, p.vx, p.vy, p.vz, p.yaw].every(Number.isFinite)) {
      add('nan', where);
      break;
    }
    const deep = depthInside(p);
    if (deep > 0.02 && p.state !== 'mantle') add('inside', `${where} depth ${deep.toFixed(3)}`);
    if (!respawned) {
      const jump = Math.hypot(p.x - ox, p.y - oy, p.z - oz);
      if (jump > 0.8 && p.state !== 'hang' && p.state !== 'wallrun') add('speed', `${where} moved ${jump.toFixed(2)} m in one step`);
      const vx = p.x + p.smooth.x;
      const vy = p.y + p.smooth.y;
      const vz = p.z + p.smooth.z;
      const vj = Math.hypot(vx - lx, vy - ly, vz - lz);
      if (vj > 0.75) add('pop', `${where} drawn body moved ${vj.toFixed(2)} m`);
    }
    lx = p.x + p.smooth.x;
    ly = p.y + p.smooth.y;
    lz = p.z + p.smooth.z;
    if ((p.state === 'hang' && !p.ledge) || ((p.state === 'wallrun' || p.state === 'climb') && !p.run) || (p.state === 'mantle' && !p.mantle))
      add('state', where);
    if (Math.hypot(p.x - sx, p.y - sy, p.z - sz) > 0.3 || respawned) {
      sx = p.x;
      sy = p.y;
      sz = p.z;
      still = 0;
    } else if (Math.hypot(inp.mx, inp.mz) > 0.5 && ++still > 20 / DT && p.state !== 'hang') {
      add('stuck', where);
      still = 0;
    }
  }
}
const total = Object.values(seen).reduce((a, b) => a + b, 0);
console.log(
  'states:',
  Object.entries(seen)
    .map(([k, v]) => `${k} ${((100 * v) / total).toFixed(1)}%`)
    .join(', '),
);
console.log(`step avg ${((ms / steps) * 1000).toFixed(1)} µs over ${steps} steps`);
const keys = Object.keys(problems);
for (const k of keys) {
  console.log(`${k}: ${problems[k].n}`);
  for (const m of problems[k]) console.log('   ' + m);
}
console.log(keys.length ? `FUZZ: ${keys.reduce((a, k) => a + problems[k].n, 0)} problems` : 'FUZZ: 0 problems');
process.exit(keys.length ? 1 : 0);
