// Wildreach explorer bot (Node): proves every Sky Shard can be reached from the spawn
// Run: node games/wildreach/tools/explorer.mjs [shardId]
// with BASE stamina, using only the real player controller (walk, climb, glide, swim).
import { createWorld } from '../js/core/world.js';
import { createPlayer, stepPlayer, TUNING } from '../js/core/player.js';
import { START, cliffZ } from '../js/core/terrain.js';
import { attachTrunks } from '../js/core/plants.js';
const world = createWorld();
attachTrunks(world);
const DT = 1 / 60;
const L = (x, z) => ({ x: START.x + x, z: START.z + z });
const cz = cliffZ(112);
const ROUTES = {
  ledge: [[70, -60], [110, -125], { p: [112, cz.z1 + 5], rest: true }],
  needle: [[-60, 40], [-140, 62], { p: [-158, 72], rest: true }],
  watch: [[-30, -60], [-120, -110], [-230, -150], [-330, -200], [-420, -250], [-420, -300], [-300, -270], [-150, -240], { p: [34, -215], rest: true }],
  isle: [[80, 25], [150, 30], [205, 40]],
  forest: [[-60, -10], [-150, -30], { p: [-262, -40], rest: true }],
};
const only = process.argv[2];
let allOk = true;
for (const shard of world.shards) {
  if (only && shard.id !== only) continue;
  const p = createPlayer(world, world.spawn.x, world.spawn.z);
  const legs = ROUTES[shard.id].map((w) => (Array.isArray(w) ? { p: w } : w)).map((w) => ({ ...w, at: L(w.p[0], w.p[1]) }));
  legs.push({ at: { x: shard.x, z: shard.z }, final: true });
  let leg = 0, t = 0, stuckT = 0, best = 1e9, resting = false, got = false, wiggle = 0;
  const stats = { climb: 0, swim: 0, glide: 0, minStam: 100, falls: 0, hurt: 0 };
  while (t < 400) {
    const L1 = legs[leg];
    const dx = L1.at.x - p.pos.x, dz = L1.at.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (L1.final && Math.hypot(dx, p.pos.y + 0.9 - shard.y, dz) < 1.5) { got = true; break; }
    if (!L1.final && d < 2) { leg++; best = 1e9; stuckT = 0; resting = !!legs[leg].rest; continue; }
    if (resting && p.state === 'ground' && p.stamina < p.staminaMax - 0.5) { p.input.ax = 0; p.input.ay = 0; }
    else {
      resting = false;
      const yaw = Math.atan2(-dx, -dz) + wiggle;
      Object.assign(p.input, { ax: 0, ay: 1, camYaw: yaw, sprint: false });
      // stuck? sidestep for a moment
      if (d < best - 0.3) { best = d; stuckT = 0; } else stuckT += DT;
      if (stuckT > 4 && p.state === 'ground') { wiggle = (Math.random() - 0.5) * 2.4; stuckT = 2.5; }
      else if (stuckT < 1) wiggle *= 0.98;
      if (stuckT > 25) break;
    }
    stepPlayer(world, p, DT);
    for (const e of p.events) { if (e.type === 'hurt') stats.hurt += e.amount; if (e.type === 'ko') stats.falls++; }
    p.events.length = 0;
    if (p.state === 'climb') stats.climb += DT;
    if (p.state === 'swim') stats.swim += DT;
    stats.minStam = Math.min(stats.minStam, p.stamina);
    t += DT;
  }
  allOk &&= got;
  console.log(`${got ? 'OK  ' : 'FAIL'} ${shard.id.padEnd(7)} ${t.toFixed(0).padStart(4)} s  climb ${stats.climb.toFixed(0)} s  swim ${stats.swim.toFixed(0)} s  lowest stamina ${stats.minStam.toFixed(0)}  damage ${stats.hurt.toFixed(0)}  KOs ${stats.falls}` + (got ? '' : `  stuck at leg ${leg} (${p.state} ${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`));
}
console.log(allOk ? 'ALL SHARDS REACHABLE (base stamina ' + TUNING.stamina.max + ')' : 'SOME SHARDS FAILED');
