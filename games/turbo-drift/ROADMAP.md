# Turbo Drift — roadmap

A neon night-city drifting game. The driving and drifting come first; the map and graphics stay simple for now.

## Done (first build)
- **TD1 — Physics core** (`js/core/`, DOM-free):
  - car: bicycle model, weight transfer, tyre grip curve, friction circle, handbrake, auto gearbox, reverse
  - the "Neon Docks District" map as data, with car-vs-wall collision (no tunnelling) and cones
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

## Next ideas (pick any; each is mostly a new table entry or a new file)
- **Sim handling:** a `sim` preset in `HANDLING` (`js/core/car.js`) with the arcade help turned down or off. Then enable the "Sim (soon)" button in the pause menu.
- **Time Trial + ghost:** a new entry in `MODES`, checkpoints in `track.js`, and a recorded ghost car (save inputs at 120 Hz and replay them through `stepCar`).
- **Drift zones:** marked areas that score ×2, with a judge line to follow (like a drift competition).
- **Cone challenges:** knock-out or avoid courses in the Drift Lot.
- **AI races:** bots driving with the same `stepCar` (the `lapBot` in `drivetest.mjs` is a start).
- **More cars:** each car is a `TUNING` copy (mass, grip, power) plus a model in `render/car.js`. Add a garage menu and paint colours (`setPaint`).
- **Manual gearbox:** gear up / down keys and a clutch-kick for drift starts.
- **More map:** hills or ramps, a mountain-road district, and a proper waterfront.
- **Online leaderboards:** later, maybe.
