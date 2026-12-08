// =============================================================
//  SCENE — draws one frame of the Sheer, back to front
// =============================================================
//  wall tiles → caves / waterfalls / carvings → glints, loose rock →
//  Post Line posts, fixed ropes, pitons → ledges, ladders → houses,
//  props, lamp, mailboxes, camp → people → your rope → you → falling
//  rocks + particles → things hanging in front → light (day/night)
//  → birds, mist, depth haze.
// =============================================================

import { LADDERS, LAMP, CARVINGS, CAVES } from '../core/places.js';
import { waterfallsNear, glintsIn } from '../core/wall.js';
import { drawLedge, drawLedgeShadow, drawLadder } from './ledges.js';
import {
  drawCaves, drawWaterfall, drawLamp, drawWatcher, drawCarving, drawPosts, drawMailboxes,
  drawVillage, drawVillageFront, carvingInView,
} from './village.js';
import { drawLines, drawPitons, drawActiveRope, drawPitonGhost } from './ropeView.js';
import { drawGlint, drawCrumble, drawRocks, drawPortaledge } from './things.js';
import { drawNpcs } from './npc.js';
import { drawHero } from './hero.js';
import { applyLighting, drawMist, drawDepthHaze, drawBirds } from './sky.js';

const lsTmp = [];
const fallTmp = [];
const glTmp = [];
const lights = [];
const box = { x0: 0, y0: 0, x1: 0, y1: 0 };

// S = state bag from main.js:
//  { p, W, hero, npcs, fx, birds, tiles, sky, t, hx, hy, picked (Set), found (Set),
//    wanted (Set of NPC ids you carry post for), lampLit, camp, ghost, quality, hiLine }
export function drawScene(ctx, view, S) {
  const { p, W, sky, t } = S;
  lights.length = 0;
  S.tiles.draw(ctx, view);
  const { S: sc, dpr, W: VW, H: VH } = view;
  ctx.setTransform(sc * dpr, 0, 0, -sc * dpr, dpr * (VW / 2 - view.x * sc), dpr * (VH / 2 + view.y * sc));
  const hw = VW / 2 / sc + 1;
  const hh = VH / 2 / sc + 1;
  box.x0 = view.x - hw;
  box.x1 = view.x + hw;
  box.y0 = view.y - hh;
  box.y1 = view.y + hh;
  const night = sky.night;

  // ---- on the rock itself ----
  for (const c of CAVES) if (c.x + c.rx > box.x0 && c.x - c.rx < box.x1 && c.y + c.ry > box.y0 && c.y - c.ry < box.y1) drawCaves(ctx);
  for (const f of waterfallsNear(box.x0, box.x1, fallTmp)) drawWaterfall(ctx, f, t, box.x0, box.x1, box.y0, box.y1);
  for (const c of CARVINGS) {
    if (!carvingInView(c, box.x0, box.y0, box.x1, box.y1)) continue;
    if (c.id === 'watcher') drawWatcher(ctx, t);
    drawCarving(ctx, c, S.found.has(c.id), t, Math.hypot(S.hx - c.x, S.hy - c.y) < 2.2);
  }
  for (const g of glintsIn(box.x0, box.y0, box.x1, box.y1, glTmp)) if (!S.picked.has(g.id)) drawGlint(ctx, g, t, lights);
  drawCrumble(ctx, W.H, box, t);

  // ---- ropes ----
  drawPosts(ctx, W.R, t, box.x0 - 1, box.y0 - 1, box.x1 + 1, box.y1 + 1);
  drawLines(ctx, W.R, box, S.hiLine);
  drawPitons(ctx, W.R, box, p.clip, t);

  // ---- ledges + village ----
  const ls = W.ledges(box.x0 - 1, box.y0 - 1, box.x1 + 1, box.y1 + 1, lsTmp);
  for (const L of ls) if (L.kind !== 'camp') drawLedgeShadow(ctx, L);
  for (const l of LADDERS) if (l.x > box.x0 - 1 && l.x < box.x1 + 1 && l.y1 > box.y0 && l.y0 < box.y1) drawLadder(ctx, l);
  for (const L of ls) if (L.kind !== 'camp') drawLedge(ctx, L, t, night);
  drawVillage(ctx, box, t, night, lights, S.fx, S);
  if (LAMP.x > box.x0 - 6 && LAMP.x < box.x1 + 6 && LAMP.top + 4 > box.y0 && 40 < box.y1) drawLamp(ctx, S.lampLit, t, night, lights);
  drawMailboxes(ctx, S.wanted, t, box.x0 - 1, box.x1 + 1);
  if (S.camp && S.camp.x > box.x0 - 3 && S.camp.x < box.x1 + 3 && S.camp.y > box.y0 - 3 && S.camp.y < box.y1 + 3) drawPortaledge(ctx, S.camp, t, night, lights);

  // ---- people ----
  drawNpcs(ctx, S.npcs, box);

  // ---- you ----
  const pt = p.clip && W.R.pitons.get(p.clip);
  if (S.ghost) drawPitonGhost(ctx, S.ghost.x, S.ghost.y, S.ghost.ok, t);
  drawHero(ctx, S.hero);
  if (pt) {
    // the rope clips to the harness at the hips
    drawActiveRope(ctx, pt, S.hx, S.hy + 0.02, p.ropeL, p.taut, t);
  }
  // your lantern-glow at night (the satchel has a little lamp)
  if (night > 0.05) lights.push({ x: S.hx, y: S.hy + 0.3, r: 4.2, c: [255, 210, 150], i: 0.75 });

  drawRocks(ctx, W.H, box, t);
  S.fx.draw(ctx);
  drawVillageFront(ctx, box, t, night, lights);

  // ---- light + air ----
  applyLighting(ctx, view, sky, lights, S.quality);
  drawBirds(ctx, S.birds, view, sky);
  drawMist(ctx, view, t, sky, S.quality);
  drawDepthHaze(ctx, view, sky);
  return box;
}
