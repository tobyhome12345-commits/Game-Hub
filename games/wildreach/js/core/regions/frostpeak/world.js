// =============================================================
//  FROSTPEAK — the hand-placed things (Region 1, a test area for now)
// =============================================================
//  Right now: the arrival waystone ring in Arrival Vale (your respawn
//  point), the named places, the animals' homes (fauna.js) and the
//  arctic fox's den. The empty lists below are where the next things
//  go: campsites, villages, Sky Shards…
//  (createWorld() in core/world.js fills in every field this leaves out.)
// =============================================================

import { groundHeight } from '../../terrain.js';
import { block } from '../../blocks.js';
import { SPOTS, PLACES, LAKES } from './land.js';
import { placeHerds } from './fauna.js';

export function frostpeakWorld() {
  const boxes = [];
  // ---- the arrival waystone: a ring of standing stones round a rune pillar ----
  const v = SPOTS.vale;
  const waystone = block(boxes, { x: v.x, z: v.z, w: 1.3, h: 3.4, d: 1.3, kind: 'waystone', sink: 0.6 });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    if (i === 3) continue; // a gap in the ring, facing south (where you arrive)
    block(boxes, { x: v.x + Math.sin(a) * 7.5, z: v.z + Math.cos(a) * 7.5, w: 1.0, h: i % 2 ? 2.4 : 3.1, d: 0.6, yaw: a, kind: 'standing', sink: 0.4 });
  }
  // you arrive just south of it, looking north up the valley at the Frostpeak
  const spawn = { x: v.x + 3.2, z: v.z + 3.6, yaw: 0.05 };

  return {
    boxes,
    waystone,
    spawn,
    // the wild arctic fox's den: on the edge of the pines north-west of the vale, with plenty of
    // berry bushes round it (found with a probe; tools/frosttest.mjs checks it: standable, ≥ 6 bushes
    // within 60 m, walkable from where you arrive)
    foxDen: { x: v.x - 100, z: v.z - 100 },
    // named places: a banner the first time you get to each one
    places: PLACES.map((p) => ({ ...p })),
    keepClear: [{ x: v.x, z: v.z, r: 16 }],
    lakes: LAKES.map((L) => ({ name: L.name, x: L.x, z: L.z, r: L.r, y: L.level })),
    // ---- coming later (add them here) ----
    camps: [], // campsites: { x, z, … } (a tent, a fire, a place to rest)
    villages: [], // villages: { name, x, z, houses: […] }
    herds: placeHerds(), // animals: { kind, x, z, n }: reindeer, goats, ptarmigan (picked by code in fauna.js)
    shards: [], // things to find
    ground: groundHeight(v.x, v.z),
  };
}
