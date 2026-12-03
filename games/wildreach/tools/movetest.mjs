// Wildreach movement checks (Node): walk, sprint, jump, fall damage, climb, glide, swim
// Run: node games/wildreach/tools/movetest.mjs
import { createWorld } from '../js/core/world.js';
import { createPlayer, stepPlayer, placePlayer, TUNING } from '../js/core/player.js';
import { groundHeight, heightAt, START, SPOTS, cliffZ } from '../js/core/terrain.js';
const world = createWorld();
const DT = 1 / 60;
const p = createPlayer(world, world.spawn.x, world.spawn.z);
const run = (sec, inp, until) => { for (let i = 0; i < sec * 60; i++) { Object.assign(p.input, inp); stepPlayer(world, p, DT); inp.jump = false; inp.drop = false; if (until && until()) return i / 60; } return sec; };
const log = (...a) => console.log(...a);
const st = () => `${p.state} pos(${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) stam ${p.stamina.toFixed(0)} hp ${p.health.toFixed(0)}`;
log('boxes', world.boxes.length, 'shards', world.shards.map((s) => `${s.id}@y${s.y.toFixed(1)}`).join(' '));
log('spawn:', st());
// 1) walk north 3 s, then sprint 3 s
run(3, { ax: 0, ay: 1, camYaw: 0 }); log('walk 3s:', st(), 'speed', Math.hypot(p.vel.x, p.vel.z).toFixed(2));
run(3, { ax: 0, ay: 1, camYaw: 0, sprint: true }); log('sprint 3s:', st(), 'speed', Math.hypot(p.vel.x, p.vel.z).toFixed(2));
// 2) jump in place
placePlayer(world, p, world.spawn.x, world.spawn.z);
let peak = p.pos.y; const y0 = p.pos.y;
run(0.02, { ax: 0, ay: 0, jump: true }); run(1.2, { ax: 0, ay: 0, sprint: false }, () => { peak = Math.max(peak, p.pos.y); return p.state === 'ground'; });
log('jump height', (peak - y0).toFixed(2), 'm, back on ground:', p.state);
// 3) fall damage from 5, 15, 25, 35 m (drop from the sky over flat meadow)
for (const h of [5, 15, 25, 35]) {
  placePlayer(world, p, world.spawn.x + 20, world.spawn.z + 20);
  p.pos.y += h; p.state = 'air'; p.fallPeak = p.pos.y; p.events.length = 0;
  run(5, { ax: 0, ay: 0 }, () => p.state !== 'air');
  log(`fall ${h} m -> hp ${p.health.toFixed(0)} (${p.state})`);
}
// 4) climb Sunward Cliff: stand at the foot (local x=112) and walk north into it
placePlayer(world, p, START.x + 112, START.z + cliffZ(112).z1 + 6);
p.events.length = 0;
const t1 = run(4, { ax: 0, ay: 1, camYaw: 0 }, () => p.state === 'climb');
log('walk into cliff -> grabbed after', t1.toFixed(2), 's', st());
const t2 = run(25, { ax: 0, ay: 1, camYaw: 0 }, () => p.state === 'ground' || p.state === 'air');
log('climb up -> ', t2.toFixed(1), 's', st(), 'events', [...new Set(p.events.map((e) => e.type))].join(','));
// catch your breath on the ledge (full stamina), then walk to the upper wall and climb it with climb-jumps
run(8, { ax: 0, ay: 0 }, () => p.stamina >= p.staminaMax - 0.01 && !p.winded);
const t3 = run(10, { ax: 0, ay: 1, camYaw: 0 }, () => p.state === 'climb');
log('second wall grab after', t3.toFixed(1), 's', st());
let jumps = 0;
const t4 = run(30, { ax: 0, ay: 1, camYaw: 0 }, () => { if (p.state === 'climb' && p.climb.jumpT <= 0 && p.stamina > 40 && Math.random() < 0.05) { p.input.jump = true; jumps++; } return p.state !== 'climb' && p.state !== 'mantle'; });
log('second wall ->', t4.toFixed(1), 's', st(), 'leaps', jumps);
// 5) glide off the top: walk south off the cliff and open the glider
const yTop = p.pos.y;
run(0.4, { ax: 0, ay: 1, camYaw: Math.PI });
const t5 = run(6, { ax: 0, ay: 1, camYaw: Math.PI }, () => p.state === 'air');
run(0.25, { ax: 0, ay: 1, camYaw: Math.PI });
run(0.02, { ax: 0, ay: 1, camYaw: Math.PI, jump: true });
const gx = p.pos.x, gz = p.pos.z;
const t6 = run(40, { ax: 0, ay: 1, camYaw: Math.PI }, () => p.state !== 'glide');
log('glide: from y', yTop.toFixed(1), 'for', t6.toFixed(1), 's, distance', Math.hypot(p.pos.x - gx, p.pos.z - gz).toFixed(0), 'm', st());
run(3, { ax: 0, ay: 0 }, () => p.state === 'ground' || p.state === 'swim');
log('after glide landing:', st());
// 6) swim: walk into Mirror Lake
placePlayer(world, p, START.x + SPOTS.lake.x - 120, START.z + SPOTS.lake.z);
const t7 = run(40, { ax: 1, ay: 0, camYaw: 0 }, () => p.state === 'swim');
log('walk east into lake -> swim after', t7.toFixed(1), 's', st());
const t8 = run(60, { ax: 1, ay: 0, camYaw: 0 }, () => p.state !== 'swim');
log('swim across ->', t8.toFixed(1), 's', st());
// 7) climb a ruin wall (tower)
const tw = world.tower;
placePlayer(world, p, tw.x + 0, tw.z + tw.hz + 4);
const t9 = run(6, { ax: 0, ay: 1, camYaw: -tw.yaw }, () => p.state === 'climb');
log('walk into tower -> grab after', t9.toFixed(1), 's', st(), p.climb?.kind);
const t10 = run(20, { ax: 0, ay: 1, camYaw: -tw.yaw }, () => p.state !== 'climb' && p.state !== 'mantle');
log('tower climb ->', t10.toFixed(1), 's', st(), 'tower top', (tw.y + tw.hy).toFixed(1));
