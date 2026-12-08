// =============================================================
//  FUZZ — mash random buttons for a long time, look for trouble
// =============================================================
//  Problems it looks for:
//   nan     a position / speed / grip that isn't a number
//   smooth  climbing while your hands are on rock you can't hold
//   rope    further from your piton than your rope is long
//   speed   the drawn climber jumping (moving impossibly fast)
//   stuck   in the same spot and state for 20 s while pressing keys
//   deck    standing on a ledge you're not actually over
//  usage: node games/sheer/tools/fuzz.mjs [runs=30] [secs=90]
// =============================================================

import { createWorld } from '../js/core/world.js';
import { createPlayer, stepPlayer, placeOn, BODY, knock } from '../js/core/player.js';
import { stepHazards, touchLoose } from '../js/core/hazards.js';
import { placePiton, unclip, pitonNear, pickUpPiton, clipTo } from '../js/core/actions.js';
import { grabLine } from '../js/core/player.js';
import { ROCK } from '../js/core/wall.js';
import { mulberry32 } from '../js/core/noise.js';
import { PLACES } from '../js/core/places.js';

const runs = +(process.argv[2] || 30);
const secs = +(process.argv[3] || 90);
const DT = 1 / 60;
const problems = {};
const add = (k, msg) => {
  problems[k] = problems[k] || [];
  if (problems[k].length < 4) problems[k].push(msg);
  problems[k].n = (problems[k].n || 0) + 1;
};
let steps = 0;
const t0 = performance.now();
let stepMs = 0;

for (let run = 0; run < runs; run++) {
  const r = mulberry32(run * 7919 + 13);
  const W = createWorld();
  const start = PLACES[run % PLACES.length];
  const p = createPlayer(start.x, start.y);
  placeOn(p, W, start.x, start.y);
  p.st.ropeMax = [12, 18, 26][run % 3];
  p.st.rack = [3, 5, 8][run % 3];
  p.st.gloves = run % 4 === 1;
  p.st.cloak = run % 2 === 1;
  p.st.boots = run % 5 === 2;
  p.heavy = run % 6 === 3;
  const inp = { ax: 0, ay: 0, jump: false, jumpP: false, useP: false, use: false };
  let hold = 0;
  let lastX = p.x;
  let lastY = p.y;
  let still = 0;
  let vx0 = p.x + p.offX;
  let vy0 = p.y + p.offY;
  for (let i = 0; i < secs / DT; i++) {
    // new random input every so often (held like a person would)
    if (--hold <= 0) {
      hold = 5 + Math.floor(r() * 50);
      const dir = r();
      inp.ax = dir < 0.3 ? -1 : dir < 0.6 ? 1 : dir < 0.7 ? (r() * 2 - 1) : 0;
      const up = r();
      inp.ay = up < 0.45 ? 1 : up < 0.65 ? -1 : 0;
      inp.jump = r() < 0.15;
    }
    inp.jumpP = r() < 0.02;
    inp.useP = r() < 0.01;
    // actions
    if (r() < 0.006) placePiton(p, W);
    if (r() < 0.003) unclip(p);
    if (r() < 0.002) {
      const pt = pitonNear(p, W);
      if (pt && pt.owner === 'me') pickUpPiton(p, W, pt.id);
      else if (pt) clipTo(p, W, pt.id);
    }
    if (inp.useP && p.state === 'air') grabLine(p, W);
    const a = performance.now();
    const before = p.state;
    stepPlayer(p, inp, W, DT);
    const evs = p.events.map((e) => e.type).join(',');
    // (checked before the hazards step: loose rock that crumbles in it is let go of next step)
    if (p.state === 'climb' && W.hold(p.x, p.y + BODY.HAND) <= 0 && p.stateT > 0.1) add('smooth', `run ${run} t=${(i * DT).toFixed(1)} (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
    stepHazards(W.H, DT, p, r);
    stepMs += performance.now() - a;
    steps++;
    for (const e of p.events) {
      if (e.type === 'grab' && p.holdType === ROCK.LOOSE) touchLoose(W.H, p.x, p.y + BODY.HAND);
      if (e.type === 'out') {
        placeOn(p, W, start.x, start.y);
        p.clip = null;
        vx0 = p.x;
        vy0 = p.y;
      }
    }
    p.events.length = 0;
    for (const e of W.H.events) if (e.type === 'rockHit' && p.state !== 'stand') knock(p, W, e.dir);
    W.H.events.length = 0;
    const where = `run ${run} t=${(i * DT).toFixed(1)} ${p.state} (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`;

    // ---- checks ----
    if (![p.x, p.y, p.vx, p.vy, p.grip, p.ropeL].every(Number.isFinite)) {
      add('nan', where);
      break;
    }
    const pt = p.clip && W.R.pitons.get(p.clip);
    if (pt && p.state !== 'stand') {
      const d = Math.hypot(p.x - pt.x, p.y - pt.y);
      if (d > p.st.ropeMax + 0.35) add('rope', `${where} d=${d.toFixed(2)} max=${p.st.ropeMax}`);
    }
    // what you SEE (snaps are eased with offX/offY) must never jump
    const vx1 = p.x + p.offX;
    const vy1 = p.y + p.offY;
    if (Math.hypot(vx1 - vx0, vy1 - vy0) / DT > 60 && i > 0) add('speed', `${where} from ${before} [${evs}] jump ${Math.hypot(vx1 - vx0, vy1 - vy0).toFixed(2)} m`);
    vx0 = vx1;
    vy0 = vy1;
    if (p.state === 'stand' && p.ledge && (p.x < p.ledge.x0 - 0.05 || p.x > p.ledge.x1 + 0.05)) add('deck', where);
    const moved = Math.hypot(p.x - lastX, p.y - lastY);
    if (moved < 0.01 && (inp.ax || inp.ay) && p.state !== 'stand' && p.state !== 'down') still += DT;
    else still = 0;
    if (still > 20) {
      add('stuck', where);
      still = 0;
    }
    lastX = p.x;
    lastY = p.y;
  }
}

const n = Object.values(problems).reduce((s, v) => s + v.n, 0);
for (const [k, v] of Object.entries(problems)) {
  console.log(`${k}: ${v.n}`);
  for (const m of v) console.log('   ', m);
}
console.log(`${runs} runs × ${secs} s, ${steps} steps, stepPlayer+hazards avg ${((stepMs / steps) * 1000).toFixed(1)} µs (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
console.log(`${n} problems`);
process.exit(n ? 1 : 0);
