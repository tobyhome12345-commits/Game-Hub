// =============================================================
//  BOT BALANCE CHECK — headless bot-only matches in Node
// =============================================================
//  node games/neon-strike/tools/bot-balance.mjs            (full)
//  node games/neon-strike/tools/bot-balance.mjs --quick    (fewer seeds)
//  node games/neon-strike/tools/bot-balance.mjs --vs /path/to/other-ai.js
//       (also pits each difficulty against that file's Normal bots,
//        e.g. a saved copy of an older ai.js, as a fixed yardstick)
//
//  Prints:
//   • difficulty vs difficulty kill ratios (3v3, same personas on both sides)
//   • a stat ladder per difficulty: accuracy, headshot share, how long
//     from "I can see you" to the first shot, kills per minute
//  Targets live in CLAUDE.md (Neon Strike → Bots).
// =============================================================

import { createMap } from '../js/map.js';
import { createSim } from '../js/sim.js';
import * as AI from '../js/ai.js';

const args = process.argv.slice(2);
const QUICK = args.includes('--quick');
const vsIdx = args.indexOf('--vs');
const OTHER = vsIdx >= 0 ? await import(args[vsIdx + 1]) : null;
const SEEDS = QUICK ? 8 : 24; // fewer seeds = noisier ratios (±0.2 at 14 seeds)
const STYLES = ['tactical', 'arena'];
const PERSONA_KEYS = Object.keys(AI.PERSONAS);

const map = createMap();

// cycles through every gun a persona can carry (k = seed + slot)
function botLoadout(persona, k) {
  const w = AI.PERSONAS[persona].weapon;
  return w[Math.floor(k / PERSONA_KEYS.length) % w.length];
}

// teams: [{ ai: module, diff }, { ai: module, diff }] — 3 bots each, mirrored personas
function teamMatch(style, teams, seed, seconds = 150) {
  const sim = createSim({ map, style, mode: '2v2', seed });
  for (const [t, team] of ['A', 'B'].entries()) {
    for (let i = 0; i < 3; i++) {
      const p = PERSONA_KEYS[(seed + i) % PERSONA_KEYS.length];
      sim.addActor({ name: team + i, team, personality: p, loadout: botLoadout(p, seed + i) });
    }
    teams[t].brain = teams[t].ai.createAI(sim, { difficulty: teams[t].diff });
  }
  const [a, b] = [teams[0].brain, teams[1].brain];
  sim.ai = {
    beginStep() { a.beginStep(); b.beginStep(); },
    think(bot, dt) { (bot.team === 'A' ? a : b).think(bot, dt); },
    onKill() { return []; },
  };
  for (let s = 0; s < seconds * 60 && !sim.over; s++) {
    sim.step();
    sim.events.length = 0;
  }
  return sim.score;
}

// A vs B over many seeds, swapping sides half the time
function ratio(style, A, B) {
  let ka = 0;
  let kb = 0;
  for (let s = 1; s <= SEEDS; s++) {
    const swap = s % 2 === 0;
    const teams = swap ? [{ ...B }, { ...A }] : [{ ...A }, { ...B }];
    const sc = teamMatch(style, teams, s * 7919);
    ka += swap ? sc.B : sc.A;
    kb += swap ? sc.A : sc.B;
  }
  return { ka, kb, r: ka / Math.max(1, kb) };
}

// one difficulty, 8-bot free-for-all: accuracy, headshots, reaction, pace
function ladder(diff) {
  const out = { shots: 0, hits: 0, heads: 0, kills: 0, minutes: 0, react: [], ms: 0 };
  for (const style of STYLES) {
    for (let s = 1; s <= Math.ceil(SEEDS / 2); s++) {
      const sim = createSim({ map, style, mode: 'chaos', seed: s * 104729 });
      for (let i = 0; i < 8; i++) {
        const p = PERSONA_KEYS[(s + i) % PERSONA_KEYS.length];
        sim.addActor({ name: 'b' + i, personality: p, loadout: botLoadout(p, s + i) });
      }
      sim.ai = AI.createAI(sim, { difficulty: diff });
      const track = sim.actors.map(() => ({ was: false, t0: null, s0: 0 }));
      const t0 = performance.now();
      const seconds = 120;
      for (let k = 0; k < seconds * 60 && !sim.over; k++) {
        sim.step();
        sim.events.length = 0;
        for (const a of sim.actors) {
          const tr = track[a.id];
          const vis = a.alive && a.ai?.visible;
          if (vis && !tr.was) {
            tr.t0 = sim.time;
            tr.s0 = a.stats.shots;
          }
          if (!vis) tr.t0 = null;
          else if (tr.t0 !== null && a.stats.shots > tr.s0) {
            out.react.push(sim.time - tr.t0);
            tr.t0 = null;
          }
          tr.was = vis;
        }
      }
      out.ms += performance.now() - t0;
      out.minutes += sim.time / 60;
      for (const a of sim.actors) {
        out.shots += a.stats.shots;
        out.hits += a.stats.hits;
        out.heads += a.stats.headshots;
        out.kills += a.stats.kills;
      }
    }
  }
  out.react.sort((x, y) => x - y);
  return {
    acc: (out.hits / Math.max(1, out.shots)) * 100,
    head: (out.heads / Math.max(1, out.hits)) * 100,
    react: out.react[(out.react.length / 2) | 0] ?? 0,
    pace: out.kills / out.minutes,
    ms: out.ms,
  };
}

const f = (n, d = 2) => n.toFixed(d);
const me = { ai: AI };

console.log(`\nNeon Strike bot balance (${SEEDS} seeds per pairing)\n`);
console.log('Kill ratios (3v3, mirrored personas):');
for (const style of STYLES) {
  const ne = ratio(style, { ...me, diff: 'normal' }, { ...me, diff: 'easy' });
  const hn = ratio(style, { ...me, diff: 'hard' }, { ...me, diff: 'normal' });
  const he = ratio(style, { ...me, diff: 'hard' }, { ...me, diff: 'easy' });
  console.log(`  ${style.padEnd(9)} normal:easy ${f(ne.r)}   hard:normal ${f(hn.r)}   hard:easy ${f(he.r)}`);
}
if (OTHER) {
  console.log('\nVs the other file\'s Normal bots (yardstick):');
  for (const style of STYLES) {
    const row = ['easy', 'normal', 'hard'].map((d) => `${d} ${f(ratio(style, { ...me, diff: d }, { ai: OTHER, diff: 'normal' }).r)}`);
    console.log(`  ${style.padEnd(9)} ${row.join('   ')}`);
  }
}
console.log('\nStat ladder (8-bot Chaos, both styles):');
console.log('  difficulty  accuracy  headshots  see→shoot  kills/min  AI+sim ms');
for (const d of ['easy', 'normal', 'hard']) {
  const L = ladder(d);
  console.log(`  ${d.padEnd(10)}  ${f(L.acc, 1).padStart(6)}%  ${f(L.head, 1).padStart(7)}%  ${f(L.react).padStart(7)} s  ${f(L.pace, 1).padStart(8)}  ${f(L.ms, 0).padStart(8)}`);
}
console.log('');
