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

## ✅ Chapter 2: Gloom & Friends (done)
Walking to five points was boring, so every Sky Shard gets guarded, and you choose: fight or sneak.
- ✅ **New moves:** the glowing **Dawnstaff** (waiting at the explorer camp) with a 3-hit combo, a charged
  light burst, a dodge roll, sneaking (crouch-walk) and throwing stones (an arc shows where they land).
- ✅ **Gloomlings** (shadow creatures) guard Mossback Rock, plus a lone one on the path out of camp. They only
  notice what they can see or hear (a **?** when they wonder, a **!** when they're sure), wind up before they
  lunge (dodge-roll!), can't climb or swim, and stay near home. The shard sits in a thorny **seal**: beat
  every guard, or sneak up unseen and hold **E** to unbind it.
- ✅ **Cliffside Ledge:** two guards pace the long ledge in step, meeting by the shard and walking apart.
  Climb up while their backs are turned.
- ✅ **Mirror Lake Arch:** three guards walk the island's shore and stop at lookouts to watch the water
  (they can't swim). A swimmer only shows their head: wait in a blind spot, then slip in through the arch.
- ✅ **Gloom aura:** a purple stain with glowing veins, low mist and drifting motes at every camp. Clear a camp
  and it all fades, the motes turn gold and wildflowers pop up.
- ✅ **The Needle:** two Gloomlings prowl round its foot (there's a gap between them on the east side), and a
  floating **Gloom Spitter** hovers up the rock. It swells up, then spits slow glowing orbs: roll through
  them, or swing your staff just as one arrives to **bat it back**! Stones knock it out of the air.
- ✅ **The Old Watch:** the huge armoured **Gloom Warden** sleeps at the foot of the tower while two guards
  walk round it. Sneak past (it snores!) and climb the tower… or wake it up for a boss fight: roll away from
  its claw sweep, jump its shockwave slam, then whack its glowing crystal while it's stuck. At half health it
  calls two Gloomlings out of the ground.
- ✅ **A fox friend!** A shy fox lives in a den at the western forest edge. Pick berries from bushes (E),
  crouch, keep still and let it come: toss it a berry, then another, then hold one out in your hand. On the
  third visit it trusts you, and you get to **name it**. Your fox trots after you everywhere, sits by you when
  you stop (curls up for a nap if you wait), loves a pat (E), hides when gloom creatures attack, and finds its
  own way back to you after you climb, glide or swim.
- ✅ **Sun Seeds:** 9 glowing seeds are buried around the meadow. Your fox sniffs them out and digs them up:
  grab them, and every 3 make your health bar grow.
- ✅ **Growl warning:** your fox stops and growls when gloom creatures are close ahead (a paw-arrow on screen
  points at them), so you can sneak round or get your staff ready.
- ✅ **Rabbits and deer:** little groups graze round the meadow. Run at them and they bolt from far away
  (rabbits zig-zag and thump a warning, deer snort and bound off with their white tails up). Sneak (C) and
  move slowly, and you can creep right up close; stand still and they sit up and watch you.
- Checking bots for all of it: `tools/gloomtest.mjs` (fight / sneak / careless / masher at every camp),
  `tools/foxtest.mjs` + `tools/foxpose.mjs` (the fox), `tools/wildtest.mjs` + `tools/wildpose.mjs` (the animals).

## 🚧 Regions: the big wide world (started)
Hearthmeadow was the tutorial island. Now there's more world to go to.
- ✅ **🗺 Travel** (Esc menu): pick a region card. Hearthmeadow is home; Regions 2–4 (🌋 Emberwaste, 🍄 Mirefen,
  ⛈️ Stormcrest Isles) are 🔒 locked for now. Your progress in each region is kept when you travel.
- ✅ **Region 1 · Frostpeak (test area):** a HUGE snowy mountain land, 16 km map (Hearthmeadow is 4 km), about
  13 km of land in an icy sea with drifting ice floes.
  - **Arrival Vale:** a sheltered valley with a waystone ring (your respawn point).
  - **Frostpeak Summit:** the giant 1,150 m mountain in the middle; climbable with normal stamina by resting on
    its ledges. From the top you see far further (the view stretches the higher you are).
  - **The Ice Teeth** (a spiky ridge), **Howling Pass**, glaciers, stepped icy cliffs.
  - **Glassmere** and four more frozen lakes you can walk on.
  - **Shiverpine Woods:** snowy pine forest, with golden birches lower down.
  - Snow on trees, rocks and stones, falling snow, a cold pale sky, howling wind and crunchy footsteps.
  - Name banners the first time you find each place.
- ✅ **Frostpeak animals:**
  - **🦊 Your fox, in a white winter coat:** a fox friend from Hearthmeadow comes with you as a fluffy
    white **arctic fox** (same name; follows, sits, lets you pet it). No friend yet? A shy wild arctic fox
    lives by Arrival Vale, with berry bushes round its den: befriend it the same way (berries, crouch,
    3 visits). It's ONE fox: friends in one region = friends in both.
  - **🦌 Reindeer herds** (16 herds of 5–8) on the tundra and valley floors: big antlers, creamy manes.
    Get too close and the whole herd stampedes.
  - **🐐 Mountain goats** (12 groups) high on rocky slopes: when scared they bound up onto ground too steep
    for you to walk, so you have to climb after them.
  - **🐦 Ptarmigan** (18 flocks): white snow birds you can hardly see. They peck about, freeze when you come
    near, then the whole flock bursts up with a whirr, flies low over the snow and lands again a little way
    off. Your fox flushes them too.
  - Sneak (C) to get close. A tip the first time you scare each kind.
- Next: campsites and villages in Frostpeak, then the locked regions.
- Checking bots: `tools/frosttest.mjs` (the land, speed, plants, a player fuzz all over the map, a climb from
  the vale to the summit, and where the animals live), `tools/wildtest.mjs --region=frostpeak` and
  `tools/wildpose.mjs --region=frostpeak` (the animals), `tools/foxtest.mjs --region=frostpeak`.

## 🔜 Ideas for the next chapters (in rough order)
1. **World map** + markers, and fast travel between Waystones you've attuned.
2. **Day and night**: sunsets, stars, glowing plants at night.
3. **More ruins and puzzles** across the island (more shards, secret caves).
4. **Dragons!** Find a dragon egg, raise and tame a dragon, then fly it around the island.
5. **Upgrades**: better gliders, climbing gear, more stamina and health.
6. **More regions**: campsites and villages in Frostpeak, then open Emberwaste, Mirefen and the Stormcrest Isles.
7. **Touch controls** so it works on phones and tablets.
