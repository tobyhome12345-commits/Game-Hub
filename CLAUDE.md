# Game Hub — notes for Claude

- Keep explanations fun, clear and jargon-light.
- Stack: Three.js + Vite, plain JavaScript (no TypeScript/React). Keep it lightweight.
- `vite.config.js` uses `base: '/Game-Hub/'` for GitHub Pages — keep it.
- Games are data-driven from `src/games.js`. Placeholders must NOT open anything when clicked (toast only) until the owner asks for a real game.
- Each real game is its own page: `games/<id>/index.html`, listed in `vite.config.js` `build.rolldownOptions.input`, with `status: 'playable'` + `url` in `src/games.js`.
- Every playable game sets `touch: true` (has on-screen controls) or `touch: false` (keyboard & mouse) in `src/games.js`. It drives the phone icon on the card, and on phones/tablets (`pointer: coarse`) a `touch: false` game shows a "needs a keyboard" pop-up before opening. There are no genre filter buttons (owner removed them); the genre tag stays on each card.
- Bike Rush: physics is DOM-free (`trail.js`, `bike.js`) so it can be tested headlessly in Node with a bot; all feel numbers live in `TUNING` in `bike.js`. Re-run a bot over many seeds after physics changes.
- Keep games original (own names/art/levels) even when inspired by an existing game's mechanics.
- Neon Strike: the map is a 2.5D height grid (`map.js`); simulation (`movement.js`, `weapons.js`, `sim.js`, `ai.js`, `nav.js`) is DOM-free and must stay that way so bot-only matches and movement fuzz tests can run in Node. Bots use the SAME movement controller as the player. Difficulty only changes AI skill numbers (`SKILL` in `ai.js`). `?test=1` + `window.__ns` hooks exist for Playwright.
- Neon Strike bots (`ai.js`):
  - **No cheating on information.** Only SEEING an enemy (`remember()`) gives an exact position. Hearing (sim noises carry `kind` + `y`), getting shot (direction ± `hurtErr`) and teammate callouts (arrive 0.4–0.9 s late, a few metres off) all go through `rememberGuess()`. Don't make bot decisions from enemies' true positions (vision line-of-sight checks are the exception).
  - **Notice meter:** `noticeRate()` fills `ai.spot` per enemy. Far away, edge of view, still or crouched = slower; muzzle flash, running, jumping or "expected there" = faster. Behind the bot, only a non-crouched enemy within 4 m is noticed.
  - **Grenades:** dodged only if seen, heard clinking (`p.bouncedAt` in `sim.js`) or at the bot's feet.
  - **Cover:** `coverStep()` runs a hide (crouch + reload) / peek (stand up over low cover, lean out from tall cover) cycle. Bots duck when hit and hold cover up to ~7 s while healing.
  - **Pre-aim:** `checkAngles()` aims at corners (a short ray next to a long one) while walking.
  - **Difficulty:** every `SKILL` field is explained in the comment above it.
  - **Balance check:** `node games/neon-strike/tools/bot-balance.mjs` (`--quick`; `--vs <copy of an older ai.js>` for a yardstick). Re-run after changing `ai.js`, `sim.js` or `weapons.js`. Targets, in BOTH styles:
    - kill ratio normal:easy ≈ 2.0–2.6 and hard:normal ≈ 1.8–2.4
    - accuracy, headshot share and see→shoot time strictly better Easy → Normal → Hard
    - Chaos kill pace about the same as before
- Load heavy 3D code with dynamic `import()` so the hub paints fast.
- Neon Strike graphics (`js/render/`):
  - **Materials:** `neonMaterial()` in `materials.js` is a MeshStandardMaterial plus:
    - per-vertex `glow` and `pbr` (metalness, roughness) attributes, so build parts with `part()`/`fin()` from `gunmodels.js`
    - a coloured fresnel rim
    - a procedural PMREM neon env map
  - **World lighting:** the world stays baked (MeshBasic vertex colours). Only 2 pooled PointLights, kept in the scene at intensity 0, so shaders never recompile.
  - **Guns:**
    - Sights sit on `SIGHT_Y`, so ADS lines up.
    - `GRIPS` gives each gun's hand points (the bots' arm IK and the first-person hands both use them).
    - `MUZZLE` and `EJECT` give the muzzle and ejection-port positions.
  - **LOD:** `LOD`/`buildGun(id, low)`/`bodyGeometry(accent, low)` make far-away bots cheap.
  - **Low graphics:** `world.setDetail(false)` hides `extras` (decor, wet streaks, billboards, sky extras).
  - **City look (same layout as the grid):**
    - `surfaces.js`: every city texture is drawn by code into ONE `DataArrayTexture`. Alpha is a glow mask; canvas rows are flipped when packing. `surfaceMaterial()` + `surfaceBuilder()` take per-vertex `layer` + `surfUv`.
    - `blocks.js` builds the whole static city as ONE mesh:
      - rounded convex corners and top bevels
      - wall bands (shop fronts / windows / concrete)
      - per-object textures for containers, crates, stalls and kiosks
      - the tower ring
    - `architecture.js` adds cornices, ledges, pilasters, parapets, copings, fins, etc. to the same mesh.
    - `ground.js` has the floor zones (asphalt, sidewalk, plaza, base, roof) plus flat decals: lane lines/zebras (authored north half, mirrored), curbs, puddles, the plaza neon inlay.
    - **Rule:** visuals may sit a few cm INSIDE collision. Nothing may stick out > 0.3 m from a wall (bodies are 0.38 m wide from their centre), and nothing may sit on a top you can stand on. Recheck with a vertex "walk-through" scan after changes.
  - **Budget:** Medium Chaos (10 bots) must stay ≤ 80 draw calls and ≤ 150k triangles. Check with `__ns.draw()`.
  - **Gotcha:** `Float32BufferAttribute` COPIES its array. For buffers you update every frame use `BufferAttribute` (no copy).
  - **Test hooks (`?test=1`):** `__ns.vm` (viewmodel), `__ns.world`, `__ns.chars`, `__ns.scene`, `__ns.hideVM`, `__ns.start({ quality })`, `__ns.probeHDR()` (counts NaN/Inf/over-bright pixels), `__ns.sanitize(on)`.
  - **High-quality NaN guard:** bloom smears one NaN/Inf pixel into black boxes. `neonMaterial` clamps its output and roughness, a sanitize pass runs before bloom, and the wet reflector clamps its samples. In shaders, never `pow()` a value that can go negative or use `smoothstep` with edge0 > edge1.
- Neon Strike weapon balance (`WEAPONS` in `weapons.js`, owner request):
  - Pulse Rifle / Viper SMG / Volt Pistol: ~1.4–1.6 s body knockouts (no instant deaths).
  - Scatter Gun and Longshot are the heavy hitters: 2 hits, and a Longshot headshot = knockout (slow 0.95 s bolt).
  - After any change, re-run bot duels (same persona, different guns; each pair roughly 30–70%; the Longshot may win long-range duels) and the chaos kill share per loadout.
  - The menu's Power bar = knockout speed, computed from the table.
- Aim rule: a shot flies where the dot is when the trigger is pulled. Its own recoil kick only moves the NEXT shot. Camera shake moves the camera's position, never its rotation, and full scoped accuracy starts as soon as the scope shows (`ads` ≥ 0.85).

- Wildreach (open world, built a chapter at a time — see `games/wildreach/ROADMAP.md`; `early: true` in `src/games.js` shows "Early build"):
  - **DOM-free core** (`js/core/`: `noise.js`, `terrain.js`, `world.js`, `plants.js`, `player.js`) so Node tests/bots run it. Keep it that way.
  - **Terrain:** `heightAt(x,z)` = wild island blended with the hand-made Hearthmeadow (`startHeight`, local coords around `START`). Physics uses `groundHeight` = the SAME 1 m triangles as the finest render tiles (split along the (0,0)–(1,1) diagonal), so feet never float or sink.
  - **Rendering:** quadtree LOD tiles (32×32 cells + skirts) built in `render/terrainWorker.js`; the same worker makes tree (64 m) and grass (16 m) tiles from `plants.js`. Vertex colours are converted to linear in the worker. `new Color('#hex')` is ALREADY linear: don't `pow(2.2)` it again.
  - **Flora (`render/flora.js` + `render/models.js`):**
    - Every tree / scatter model is built by code in `models.js`: one vertex-coloured geometry per LOD (0 close / 1 middle / 2 far). Leafy crowns use "puffy" normals (`fn.puff`) and position-noise colour so they don't look faceted.
    - Trees: instanced per (model, LOD), LOD distances `TREE_LOD` scaled by `q.scatter`; shadow-only copies near the hero on layer 1 (the sun's shadow camera has layer 1 enabled); dithered distance fade + camera dissolve.
    - Scatter (`SCATTER` in `plants.js`: bush, fern, rock, pebbles, log, stump, mushrooms, reeds, heather, flowers) comes in 64 m tiles from the worker (`[x, y, z, scale, rot, kind, variant]`); per-kind range / LOD / sway / shadow settings are the `SCATTER_*` arrays in `models.js`. Thin double-sided plants (`SCATTER_THIN`) and grass force `normal = vNormal` so their backs aren't black.
    - Big rocks, stumps and logs are colliders you can stand on (`stand` + `top` in `plants.js`); trees only block.
    - Grass tufts take the ground colour (`colorAt`).
  - **Hero (`render/hero.js`):** ONE SkinnedMesh with bones (hips, torso, neck, head, shoulders/elbows, hips/knees, scarf); every part (body, hood, scarf, backpack, boots…) goes in through `add(geo, bone, colour, weights)` in `buildBody()`. The Windleaf glider is a separate mesh. Arms: positive `laz`/`raz` = swing OUT (the left arm uses `-laz` on z).
  - **Ruins (`render/ruins.js`):** bevelled bricks over a mortar core, rough stones, fluted columns, all in ONE mesh with the terrain material. Blocks are listed in `world.js` (`world.boxes`).
  - **Camp (`render/camp.js`):** tent, benches, crates, barrel, signpost (`CAMP_KINDS`) + campfire flames / smoke / flickering light; `world.camp` holds its spot.
  - **Ruins/camp rule:** visuals may sit INSIDE a block's collision box, never stick out. Recheck with a vertex-inside-box scan after changes.
  - **Life (`render/life.js`):** bird flocks (circle high up, flap/glide), butterflies (hop between open meadow spots near you), pollen motes (wrap around you; off on Low). Wings flap in the vertex shader (`aWing` / `aFlap`). `__wr.life.debug()` gives their positions.
  - **Player:** fixed 60 Hz `stepPlayer`; all feel numbers in `TUNING` (`player.js`). States: ground / air / glide / climb / mantle / swim / down.
  - **Tests:** `node games/wildreach/tools/explorer.mjs` (all 5 shards reachable with base stamina — re-run after terrain, world or TUNING changes), `tools/fuzz.mjs [runs] [secs]` (0 problems), `tools/movetest.mjs`. `?test=1` gives `window.__wr` (start, tp, input, cam, quality, draw, ready, pause…).
  - **Ruins rule:** visuals may sit INSIDE a block's collision box, never stick out.

## Workflow rule (owner request)
After EVERY update: commit, push to the working `claude/*` branch, AND push to `main`
(`git push origin HEAD:main`) so GitHub Pages redeploys the live site.
Share progress screenshots (headless Playwright) as you go.
