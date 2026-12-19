# Parkour Peak — roadmap

A third-person parkour climber. The MOVES come first (they're the whole game); the mountain, looks and extras grow a chapter at a time.

## Done (first build — the moves)
- **PP1 — Movement core** (`js/core/player.js`, DOM-free, fixed 60 Hz, every feel number in `TUNING`):
  - run (camera-relative, snappy turns), jump with **coyote time** + **jump buffer** + short hop (let go early)
  - **vault** (run into a low wall), **step-up** for small ledges
  - **slide** (crouch while running: low, slippery, keeps speed) + **long jump** out of a slide
  - **ledge grab** → hang, **shimmy** left / right, climb up (push forward or jump), drop (crouch / pull back), jump off backwards
  - **wall climb** (jump at a wall, hold forward to run up it — once per wall until you touch something new)
  - **wall run** (fly along a wall at speed; a short-range "magnet" pulls you onto it so it's forgiving), **wall jump** (from a wall run, a climb, a hang or a wall slide; never off the same face twice in a row)
  - **wall slide**, **landing roll** (crouch just before a big landing keeps your speed), hard-landing stumble
  - **launch pads**, checkpoints, fall-out respawn
- **PP2 — First climb** (`js/core/course.js`): 9 stages spiralling up, each teaching one move: The Steps → Hurdles → Low Gap → First Ledge → Wall Climb → Wall Run → Chimney → Switchback → The Peak.
- **PP3 — Playable game:** third-person orbit camera (pulls in at walls, leans in wall runs, wider view at speed), box-built runner with a pose for every state, sunset sky + sea of clouds, stage banners with tips, move pop-ups + flow chains, timer + best time, practise any reached stage, keyboard + mouse, touch (stick, look-drag, JUMP, SLIDE) and gamepad, synth sounds.
- **Checks:** `tools/routetest.mjs` (a bot beats every stage with the real physics + one full run), `tools/fuzz.mjs` (random mashing finds 0 problems).
- **PP4 — Levels** (`js/core/levels.js`): the menu has level cards; each level has its own save (best time, reached stage, best height).
  - **Level 0 · The First Climb** = the tutorial above.
  - **Level 1 · The Spire** (`js/core/spire.js`): a ~204 m tower climbed from the INSIDE, about 290 easy platforms spiralling round a round wall (r 13 m). Sections: hops, stepping stones, zig-zag, vault walkways, slide roofs, ledges, wall climbs, launch pads, wall runs on the curved wall (glowing panels), rest stops. Built by code from a fixed seed, keeping ≥ 3.5 m of headroom under the lap above. **Fall more than 4.5 m and you're back at the bottom** ("WHOOPS!"); no checkpoints, a height bar with your best height instead of stage dots. Brick wall, height rings + labels every 25 m.

## Next ideas (pick any)
- **More levels:** Level 2+ (e.g. a mountain face, a sky city of floating islands, a harder tower with moving parts). Add a builder + an entry in `levels.js` + a bot in `routetest.mjs`.
- **The real mountain:** a much taller peak (a few hundred metres) made of rock tiers, with several routes up. Course is just boxes, so new stages are a few `box()` / `slab()` lines + a bot plan in `routetest.mjs`.
- **Moving + crumbling things:** moving platforms, swinging bars (grab + swing + let go), crumbling ledges, zip lines, ropes to climb.
- **Ghost runs:** record inputs at 60 Hz and replay your best run as a see-through ghost (the physics is deterministic).
- **Style score:** points for chains of moves without touching the ground (the HUD already counts chains).
- **Collectibles:** hidden chalk bags / gems off the main line to reward exploring.
- **Look:** proper rock textures, grass, wind, birds, a sunrise as you climb, better runner model + animation blending.
- **Settings:** mouse sensitivity, invert look, camera distance, graphics quality.
