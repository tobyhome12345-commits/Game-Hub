# Wildreach — roadmap

Wildreach is a big game, so it's being built a chapter at a time.

## ✅ Chapter 1: Hearthmeadow (done)
- The whole 4 km island streams in around you (hills, mountains, beaches, lakes).
  Only the starting valley is hand-made so far.
- Run, sprint, jump, **climb anything** (cliffs, the Needle, ruins), the **Windleaf glider**, swimming.
- Stamina (run out = winded), health, fall damage, waking up at the Waystone.
- 5 **Sky Shards** to find. Get all 5 for +30 max stamina.
- Trees and grass that sway in the wind, a compass, saving, settings (Low / Medium / High), and sound made by code.
- Test bots: `tools/explorer.mjs` (every shard reachable), `tools/fuzz.mjs`, `tools/movetest.mjs`.

## ✅ Chapter 1½: A prettier, fuller world (done)
- A new, smooth hero (one bendy skinned body, hood, scarf, backpack).
- Fuller, rounder trees (golden oaks and yellow birches too), thick grass, wildflowers.
- Bushes with berries, ferns, rocks you can stand on, logs, stumps, mushrooms, reeds, heather.
- Stone-brick ruins: a colonnade, an arch, a ruined house, a hilltop shrine.
- An explorer camp with a tent, signpost and a crackling campfire.
- Birds, butterflies and floating pollen.

## ✅ Chapter 1¾: Smooth moves (done)
- Climbing looks real: hands and feet grip the wall and move hand-over-hand.
- Pulling up over a ledge: hands press on the edge, a knee comes up, then you stand.
- Feet stand properly on slopes, and landings bend the knees.
- No more glitches: climb round corners, onto touching blocks and up battlements; no getting stuck in rock
  cracks, sliding up cliffs or sideways teleports off trees. Steps, grabs and turns glide instead of popping.
- Coyote time (jump just after running off an edge) and jump buffering (press jump just before landing).
- New glitch-hunting bot: `tools/glitch.mjs`.

## ✅ Chapter 1⅞: A hero that moves like a real person (done)
- Solid bushes, rocks you can stand on, logs, stumps, the camp and tree trunks all have proper collision.
- A detailed rig: feet that stay planted and roll heel to toe, real jumps and landings (even a forward
  roll), climbing hand-over-hand, gripping the glider bar, treading water and front crawl.
- Little life details: blinking, breathing, a bouncy backpack, bun and scarf, idle fidgets, looking at
  Sky Shards, a cheer when you grab one, and a proper knock-out + get-up.
- Real-body rules: running arms swing like a runner's and never go through the body, wrists only bend
  as far as real ones, feet pivot when you turn, legs never cross, ankles and hips stay in their real range,
  the hips turn into a run straight away, and climbing knees only turn out as far as the wall needs.
- Body-check bot: `tools/animtest.mjs` (sliding feet, sinking, pops, arms in the body, hip / ankle / wrist
  ranges, crossed legs).

## 🔜 Ideas for the next chapters (in rough order)
1. **World map** + markers, and fast travel between Waystones you've attuned.
2. **Day and night**: sunsets, stars, glowing plants at night.
3. **More ruins and puzzles** across the island (more shards, secret caves).
4. **Creatures**: friendly animals first, then enemies (and a way to fight or sneak past them).
5. **Dragons!** Find a dragon egg, raise and tame a dragon, then fly it around the island.
6. **Upgrades**: better gliders, climbing gear, more stamina and health.
7. **New regions** with their own looks: snowy peaks, a desert, a misty swamp.
8. **Touch controls** so it works on phones and tablets.
