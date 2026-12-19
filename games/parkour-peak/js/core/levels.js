// =============================================================
//  LEVELS — every level of Parkour Peak (DOM-free)
// =============================================================
//  To add a level: write a builder that returns a course object
//  (boxes, checkpoints, stages, killY, and optionally cyl /
//  fallReset / legs / panels — see course.js and spire.js), then
//  add an entry here. `mode`:
//    stages – checkpoints on the way; falling puts you back at the last one
//    tower  – no checkpoints: a real fall sends you back to the bottom
//  Then give the bot a way up in tools/routetest.mjs.
// =============================================================

import { buildCourse } from './course.js';
import { buildSpire } from './spire.js';

export const LEVELS = [
  {
    id: 'tutorial',
    n: 0,
    name: 'The First Climb',
    tag: 'Tutorial',
    blurb: '9 short stages, one move each. Learn to vault, slide, wall-run and wall-jump.',
    mode: 'stages',
    build: buildCourse,
  },
  {
    id: 'spire',
    n: 1,
    name: 'The Spire',
    tag: 'Tower',
    blurb: 'A huge tower climbed from the inside. Easy jumps, but fall and you start again from the bottom!',
    mode: 'tower',
    build: () => buildSpire(),
  },
];

const cache = new Map();
export function getLevel(id) {
  const def = LEVELS.find((l) => l.id === id) || LEVELS[0];
  if (!cache.has(def.id)) cache.set(def.id, { ...def.build(), id: def.id, def });
  return cache.get(def.id);
}
