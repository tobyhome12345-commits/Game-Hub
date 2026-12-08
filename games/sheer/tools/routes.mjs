// =============================================================
//  ROUTES — can every Chapter 1 trip be made with the gear the
//  story guarantees by then? (no shop upgrades at all)
// =============================================================
//  Searches a 0.5 m grid of the REAL wall (core/world.js):
//   climb between grabbable cells · walk on ledges · climb onto /
//   off ledges · ladders · short drops you can catch (≤ 1.5 m onto
//   rock) or land (≤ 9 m onto a ledge) · Post Lines that are fixed
//   at that point in the story · rope swings: a piton at the edge of
//   a gap reaches anything within rope length that isn't higher than
//   the piton.
//  usage: node games/sheer/tools/routes.mjs [--verbose]
// =============================================================

import { createWorld } from '../js/core/world.js';
import { BODY, baseStats, createPlayer, stepPlayer } from '../js/core/player.js';
import { placePiton } from '../js/core/actions.js';
import { ROCK } from '../js/core/wall.js';
import { NPCS, SPAWN, POST_LINES } from '../js/core/places.js';
import { fixPostLine, linePoint } from '../js/core/rope.js';
import { SPLICE_AT } from '../js/core/story.js';

const VERBOSE = process.argv.includes('--verbose');
const C = 0.5; // grid cell (m)
const ROPE = baseStats().ropeMax;

const npc = (id) => {
  const n = NPCS.find((q) => q.id === id);
  return { x: n.x, y: n.y };
};

// story legs: [name, from (feet), to (feet), Post Lines fixed by then]
const LEGS = [
  ['home → Odette', SPAWN, npc('odette'), []],
  ['Odette → Brin', npc('odette'), npc('brin'), []],
  ['Odette → Old Fen (the slab)', npc('odette'), npc('fen'), []],
  ['Old Fen → Odette', npc('fen'), npc('odette'), []],
  ['Odette → Nib', npc('odette'), npc('nib'), []],
  ['Hookhollow → Keeper Ama (130 m up)', npc('nib'), npc('ama'), []],
  ['Swallowcrest → Brin (home)', npc('ama'), npc('brin'), ['crestline']],
  ['Brin → Grumm (120 m down)', npc('brin'), npc('grumm'), ['crestline']],
  ['Grumm → Wick & Wisp', npc('grumm'), npc('wick'), ['crestline', 'mossline']],
  ['Mossmouth → Tally', npc('wick'), npc('tally'), ['crestline', 'mossline']],
  ['Tally → Sol (180 m east)', npc('tally'), npc('sol'), ['crestline', 'mossline']],
  ['Lampwick → the Glass Mile gap', npc('sol'), { x: SPLICE_AT.x, y: SPLICE_AT.y - 0.6, onLine: true }, ['crestline', 'mossline', 'lampline']],
  ['the Glass Mile gap → Mira', { x: SPLICE_AT.x, y: SPLICE_AT.y - 0.6 }, npc('mira'), ['crestline', 'mossline', 'lampline', 'mileline']],
  ['Kite Market → Odette', npc('mira'), npc('odette'), ['crestline', 'mossline', 'lampline', 'mileline']],
];

function search(W, from, to, pad = 40) {
  const x0 = Math.min(from.x, to.x) - pad;
  const x1 = Math.max(from.x, to.x) + pad;
  const y0 = Math.min(from.y, to.y) - pad;
  const y1 = Math.max(from.y, to.y) + pad;
  const NX = Math.ceil((x1 - x0) / C) + 1;
  const NY = Math.ceil((y1 - y0) / C) + 1;
  const N = NX * NY;
  const X = (i) => x0 + i * C;
  const Y = (j) => y0 + j * C;
  // hips position grid: climb = grabbable at the hands, stand = on a ledge
  const climb = new Uint8Array(N);
  const stand = new Uint8Array(N);
  const ledges = W.ledges(x0, y0 - 1, x1, y1 + 1, []);
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const t = W.hold(X(i), Y(j) + BODY.HAND);
      if (t > 0) climb[j * NX + i] = t === ROCK.LOOSE ? 2 : 1;
    }
  }
  for (const L of ledges) {
    const j = Math.round((L.y + BODY.FOOT - y0) / C);
    if (j < 0 || j >= NY) continue;
    for (let i = Math.ceil((L.x0 + 0.1 - x0) / C); i <= Math.floor((L.x1 - 0.1 - x0) / C); i++) if (i >= 0 && i < NX) stand[j * NX + i] = 1;
  }
  const ok = (k) => climb[k] || stand[k];
  // rope lines that exist: sample them every metre
  const linePts = [];
  for (const L of W.R.lines) {
    const n = Math.max(2, Math.ceil(L.len));
    const pts = [];
    for (let s = 0; s <= n; s++) {
      const q = linePoint(L, s / n, { x: 0, y: 0 });
      pts.push(q);
    }
    linePts.push({ L, pts });
  }
  // lines join at shared pitons: one id per connected group
  const group = new Map();
  const find = (a) => {
    while (group.has(a) && group.get(a) !== a) a = group.get(a);
    return a;
  };
  for (const { L } of linePts) {
    if (!group.has(L.a)) group.set(L.a, L.a);
    if (!group.has(L.b)) group.set(L.b, L.b);
    group.set(find(L.a), find(L.b));
  }
  const groupPts = new Map();
  for (const { L, pts } of linePts) {
    const g = find(L.a);
    if (!groupPts.has(g)) groupPts.set(g, []);
    groupPts.get(g).push(...pts);
  }
  const cellOf = (x, y) => {
    const i = Math.round((x - x0) / C);
    const j = Math.round((y - y0) / C);
    if (i < 0 || j < 0 || i >= NX || j >= NY) return -1;
    return j * NX + i;
  };
  // nodes you can reach from a point on a line (hanging there, or dropping off)
  const fromLinePoint = (q, push) => {
    const hy = q.y - BODY.HAND - 0.04;
    for (let d = 0; d <= 9; d += C) {
      const k = cellOf(q.x, hy - d);
      if (k < 0) break;
      if (stand[k] || (climb[k] && d <= 1.5)) {
        push(k);
        if (stand[k]) break;
      }
    }
  };
  const near = (k) => {
    const x = X(k % NX);
    const y = Y(Math.floor(k / NX)) + BODY.HAND;
    const gs = [];
    for (const [g, pts] of groupPts) if (pts.some((q) => Math.hypot(q.x - x, q.y - y) < 1.0)) gs.push(g);
    return gs;
  };

  const start = cellOf(from.x, from.y + BODY.FOOT);
  const goalX = to.x;
  const goalY = to.y + BODY.FOOT;
  const prev = new Int32Array(N).fill(-2);
  const how = new Uint8Array(N);
  const q = [start];
  prev[start] = -1;
  const usedGroups = new Set();
  let found = -1;
  const push = (k, from, h) => {
    if (k < 0 || prev[k] !== -2) return;
    prev[k] = from;
    how[k] = h;
    q.push(k);
  };
  for (let qi = 0; qi < q.length; qi++) {
    const k = q[qi];
    const i = k % NX;
    const j = Math.floor(k / NX);
    if (Math.hypot(X(i) - goalX, Y(j) - goalY) < 1.4 && stand[k]) {
      found = k;
      break;
    }
    // climb / step to neighbours
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue;
        const m = jj * NX + ii;
        if (climb[k] && ok(m)) push(m, k, 1);
        else if (stand[k] && (stand[m] && dj === 0 || climb[m] && dj >= 0)) push(m, k, 1);
        // mantle from rock onto a ledge just above
        else if (climb[k] && dj === 1) {
          const m2 = (jj + 1) * NX + ii;
          if (jj + 1 < NY && stand[m2]) push(m2, k, 1);
        }
      }
    }
    // let go / drop through a deck: fall straight down
    for (let d = C; d <= 9; d += C) {
      const m = k - Math.round(d / C) * NX;
      if (m < 0) break;
      if (stand[m]) {
        push(m, k, 2);
        break;
      }
      if (climb[m] && d <= 1.5) push(m, k, 2);
    }
    // rope swing: only at the edge of something you can't climb
    if (climb[k] === 1) {
      let edge = false;
      for (let d = 1; d <= 3 && !edge; d++) {
        for (const [di, dj] of [[d, 0], [-d, 0], [0, -d]]) {
          const ii = i + di;
          const jj = j + dj;
          if (ii >= 0 && jj >= 0 && ii < NX && jj < NY && !ok(jj * NX + ii)) edge = true;
        }
      }
      if (edge) {
        const r = Math.floor(ROPE / C);
        for (let dj = -r; dj <= 0; dj += 2) {
          for (let di = -r; di <= r; di += 2) {
            if (Math.hypot(di, dj) > r) continue;
            const ii = i + di;
            const jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= NX || jj >= NY) continue;
            const m = jj * NX + ii;
            if (ok(m)) push(m, k, 3);
          }
        }
      }
    }
    // grab a fixed line near your hands and ride it anywhere along it
    for (const g of near(k)) {
      if (usedGroups.has(g)) continue;
      usedGroups.add(g);
      // the goal is a spot you reach hanging on this line (the splice)
      if (to.onLine && groupPts.get(g).some((pt) => Math.hypot(pt.x - SPLICE_AT.x, pt.y - SPLICE_AT.y) < 2)) {
        prev[k] = prev[k] === -2 ? -1 : prev[k];
        found = k;
        break;
      }
      for (const pt of groupPts.get(g)) fromLinePoint(pt, (m) => push(m, k, 4));
    }
    if (found >= 0) break;
  }
  if (found < 0) {
    // how close did we get?
    let best = Infinity;
    for (let k = 0; k < N; k++) if (prev[k] !== -2) best = Math.min(best, Math.hypot(X(k % NX) - goalX, Y(Math.floor(k / NX)) - goalY));
    return { ok: false, closest: best, seen: q.length };
  }
  const counts = { climb: 0, drop: 0, rope: 0, line: 0 };
  let steps = 0;
  for (let k = found; prev[k] >= 0; k = prev[k]) {
    steps++;
    if (how[k] === 2) counts.drop++;
    if (how[k] === 3) counts.rope++;
    if (how[k] === 4) counts.line++;
  }
  return { ok: true, steps, ...counts, seen: q.length };
}

let fails = 0;
const t0 = performance.now();
for (const [name, from, to, fixed] of LEGS) {
  const W = createWorld();
  for (const id of fixed) fixPostLine(W.R, id);
  const r = search(W, from, to);
  if (r.ok) console.log(`  ok   ${name}${VERBOSE ? `  (${r.steps} moves: ${r.rope} rope swings, ${r.line} line rides, ${r.drop} drops)` : ''}`);
  else {
    fails++;
    console.log(`  FAIL ${name}: got within ${r.closest.toFixed(1)} m`);
  }
}
void POST_LINES;

// ---------- the real thing: a bot swings across Fen's Slab with the real physics ----------
//  (the grid search above is generous about swings; this proves the
//   first one in the story really works with the starting 12 m rope)
{
  const inp = () => ({ ax: 0, ay: 0, jump: false, jumpP: false, useP: false, use: false });
  let wins = 0;
  let tries = 0;
  for (const py of [5, 9, 11]) {
    for (const Lt of [8, 10, 11.5]) {
      for (const rel of [0.8, 1.0]) {
        tries++;
        const W = createWorld();
        const p = createPlayer(-19.2, py);
        p.y = py + BODY.FOOT;
        p.state = 'climb';
        p.facing = -1;
        if (!placePiton(p, W).ok) continue;
        const i0 = inp();
        i0.ay = -1;
        i0.jumpP = true;
        stepPlayer(p, i0, W, 1 / 60);
        for (let k = 0; k < 60 * 20; k++) {
          const I = inp();
          if (p.state === 'hang') {
            if (p.ropeL < Lt) I.ay = -1; // lower yourself on the rope
            I.ax = Math.sign(p.vx) || -1; // pump with the swing
            const pt = W.R.pitons.get(p.clip);
            const ang = Math.atan2(p.x - pt.x, pt.y - p.y);
            if (p.ropeL >= Lt - 0.05 && p.t > 3 && p.vx < -1 && ang < -rel) I.jumpP = true; // let go: fling!
          } else if (p.state === 'air') {
            I.ax = -1;
            I.ay = 1;
          }
          stepPlayer(p, I, W, 1 / 60);
          p.events.length = 0;
          if ((p.state === 'climb' && p.x < -30.2) || (p.state === 'stand' && p.x < -30.6)) {
            wins++;
            break;
          }
          if (p.y < py - 30) break;
        }
      }
    }
  }
  console.log(`  ${wins ? 'ok  ' : 'FAIL'} real-physics swing across Fen's Slab: ${wins}/${tries} bot attempts made it`);
  if (!wins) fails++;
}

console.log(`(${((performance.now() - t0) / 1000).toFixed(1)} s)`);
console.log(fails ? `ROUTES FAILED (${fails})` : 'ROUTES OK');
process.exit(fails ? 1 : 0);
