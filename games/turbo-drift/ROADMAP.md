# Turbo Drift — roadmap

A neon night-city drifting game. The driving and drifting come first; the map and graphics stay simple for now.

## Done (first build)
- **TD1 — Physics core** (`js/core/`, DOM-free):
  - car: bicycle model, weight transfer, tyre grip curve, friction circle, handbrake, auto gearbox, reverse
  - the first map (the small "Neon Docks District") as data, with car-vs-wall collision (no tunnelling) and cones
  - `tools/drivetest.mjs`: bots + fuzz tests
- **TD2 — Drivable game:** neon city, coupe model, chase cam, keyboard / touch / gamepad, hub card.
- **TD3 — Drift Score:** chain → link → bank scoring, proximity / transition / long-drift bonuses, multiplier up to ×5, Free Roam + Drift Score (2 min), results screen, saved bests.
- **TD4 — Juice:** tyre smoke, skid marks, wall sparks, engine / turbo / screech / crash sounds, Low / Medium / High quality (bloom on High).
- **TD5 — Tune + docs + ship.**

## Done (graphics overhaul, inspired by rainy neon-city reference photos)
- **TG1 — Huge map:** about 2.9 km across, with districts (downtown, market, midtown, harbour, works, park), chunked city meshes, ONE city shader + a baked light map, street lamps and headlights.
- **TG2 — Rain:** rain streaks, wet roads, haze, lamp light cones, post FX.
- **TG3 — Car:** a detailed coupe built by code, with real lights.
- **TG4 — UI:** see-through glassy HUD, minimap + full map, a graphics settings panel (presets + every option).
- **TGW — Wet + vivid:** a mirror reflection on Medium and up, puddles, rain splashes, neutral tone mapping so the neon stays bright.
- **TGC — City detail:** fake 3D rooms behind windows, lit shop interiors, neon trims, blade signs, warehouse lamps, red aviation lights.
- **TG5 — Extras:** hologram koi over the plaza and market, steaming manholes, animated LED billboards that rotate their ads.

## Done (drift feel)
- **DF1 — Feel lab:** `tools/feel.mjs` drives keyboard-style moves (hold, steer into, countersteer taps, feathering, flick, exit, power-over) and measures snap, jerk, wobble, overshoot, speed kept and how tightly the slide carves (g).
- **DF2 — Arcade:** drifts carve round the corner instead of skating like on ice (more sliding grip, front tyres that bite, a "line" help that bends the path), eased pedals + handbrake, no snap when the rear grabs again, side-to-side flicks flow through the middle, speed stays about the same through a drift, softer camera swing.
- **DF3 — Sim:** the plain physics, no hidden help: the throttle sets the angle, YOU countersteer (let go of the wheel and the caster turns it into the slide). Drift points ×1.25. Both modes got real brake balance + tyre load sensitivity, so braking mid-turn pushes wide instead of spinning.
- **DF4 — Handling tab:** Arcade and Sim are presets (like the graphics ones) of 11 feel options; change any one and it becomes Custom. Less help = more drift points (×1.00 → ×1.25).

## Done (more districts)
- **MD1 — 34 districts:** the city is split into 34 small neighbourhoods (about 2–4 blocks across each), so the look changes every few streets. Each one is a profile in `DISTRICTS` (heights, building styles, colours, window mood, neon, signs, trees, lamps, block types) placed by the letter map `DISTRICT_MAP`.
- **MD2 — New places + looks:** statue squares, night-market stalls, sports courts with floodlights, a boat basin, half-built sites with cranes, fuel stops, grain silos and a big Arena. Lamps, trees, pavements and windows (warm / cool / neon) change per district.
- **MD3 — Map:** the full map tints every district and labels all 34; the HUD shows the district (or the place, like "Night Stalls") you're driving through.

## Done (sunny day)
- **SD1 — Sunny day look:** a quick setting (menu "Time of day", pause screen button, or the **N** key) turns the neon night into a dry, sunny afternoon: blue sky with clouds and a sun, everyday brick / plaster / concrete colours, printed shop signs instead of glowing neon, natural green trees, daylight rooms behind the windows, sky reflected in the glass, a blue sea with sparkles.
- **SD2 — Real sun shadows:** every building, tree, lamp, parked car and your own car casts a shadow (`render/sun.js`); "Sun shadows" in Graphics sets how sharp they are (Off / Low / High / Ultra). Driving into a building's shadow dims the car too.
- **SD3 — Everything matches:** no rain, no puddles, no thunder, no rain hiss on the tyres; street lamps, headlights, light beams and the hologram koi are off; light grey tyre smoke and steam; a film-like tone curve (ACES) for daylight; HUD labels get a dark backing so they stay readable.
- Bonus fix: the night mirror pass was reading its own picture while drawing it (the GPU silently skipped those draws), so wet roads now reflect the whole street.

## Next ideas (pick any; each is mostly a new table entry or a new file)
- **More times of day:** sunset / golden hour (a warmer, lower `SUN_DIR` + sky colours in `LOOK`), or a slow day–night cycle.
- **Handling extras:** saved custom setups with names, a steering sensitivity slider for sticks / wheels, and separate bests for Sim runs.
- **Time Trial + ghost:** a new entry in `MODES`, checkpoints in `track.js`, and a recorded ghost car (save inputs at 120 Hz and replay them through `stepCar`).
- **Drift zones:** marked areas that score ×2, with a judge line to follow (like a drift competition).
- **Cone challenges:** knock-out or avoid courses in the Drift Lot.
- **AI races:** bots driving with the same `stepCar` (the `lapBot` in `drivetest.mjs` is a start).
- **More cars:** each car is a `TUNING` copy (mass, grip, power) plus a model in `render/car.js`. Add a garage menu and paint colours (`setPaint`).
- **Manual gearbox:** gear up / down keys and a clutch-kick for drift starts.
- **More map:** hills or ramps, a mountain-road district, and a proper waterfront. A new district is just a `DISTRICTS` profile + letters in `DISTRICT_MAP`.
- **Online leaderboards:** later, maybe.
