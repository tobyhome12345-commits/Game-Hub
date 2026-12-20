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

## Done (8 vehicles)
- **MV1 — Every vehicle drives its own way (`js/core/cars.js`):** Pip (small front-drive hatch), Aurora GT + Vandal V8 (rear-drive supercars), Zenith X (all-wheel-drive hypercar with torque vectoring + downforce), Brute 4x4 (lifted pickup), Titan Hauler (8-tonne diesel truck), Hornet + Comet (jet cars: turbine thrust that spools up, an afterburner, no wheelspin). Each one = its own `TUNING` (size, weight, spin weight, tyres, engine curve, gears, brakes, drag, downforce, drivetrain split).
- **MV2 — Polished feel per vehicle:** the drive test + feel lab run for EVERY vehicle (arcade + sim). Arcade helps front / all-wheel / jet cars hold and switch slides like a rear-drive car would; trucks and jets need a committed flick (that's their character). Sim stays real physics: only cars that can really power-drift are expected to.
- **MV3 — Per-vehicle everything:** chase camera (distance / height / how fast the view widens), engine sound (cylinders, tone, turbo, diesel clatter + air brakes, jet whine + roar + afterburner whump), rev dial (its own rev range; a jet shows thrust % and J / AB), body lean (tall = more), skid marks, a horn on **H** (trucks: air horn).
- **MV4 — Garage picker:** the 8 vehicles with class colours, stat bars measured from the real physics (top speed, 0–100, braking, weight, grip, drift), blurb + drivetrain. Quick low-poly models for the 7 new vehicles (`render/vehicles.js`), jet flames that grow with the throttle.

## Done (wet vs dry road)
- **WD1 — The weather changes the driving:** the rainy neon night's streets are wet and the sunny day's are dry, and every vehicle feels it (`js/core/surface.js`). Wet = less grip, slides that run longer, longer stops and slower launches; heavier rain = wetter (Rain setting: Off still leaves the night streets damp).
- **WD2 — Real puddles:** the puddles you see are the ones the physics feels (the same function on the GPU and in the car code). Hit one and the tyres splash and drag; one side in water pulls the car that way; at high speed the tyres float (aquaplaning) and the car goes light.
- **WD3 — Help where it fits:** Arcade gets a soft rain traction control (full gas down a wet straight never spins you; drifting still works); Sim gets nothing, so you feather the throttle yourself, like a real car in the rain.
- **WD4 — You can tell:** a 💧 WET / ☀ DRY tag on the HUD, garage stats measured for the road you're on, puddle spray and a splash sound. Tested with every vehicle on both roads (drive test + feel lab).

## Next ideas (pick any; each is mostly a new table entry or a new file)
- **Garage extras:** per-vehicle paint memory, upgrades (engine / tyres / weight) that tweak the vehicle's `T`.
- **More vehicles:** a new entry in `CARS` (+ a builder in `vehicles.js`, + `TARGETS` in `drivetest.mjs`).
- **More surfaces:** gravel / grass verges, painted lines and metal plates that are slippery in the rain, oil spills (each is just a grip number in `ROAD` + a map lookup like `puddleAt`).
- **More times of day:** sunset / golden hour (a warmer, lower `SUN_DIR` + sky colours in `LOOK`), or a slow day–night cycle.
- **Handling extras:** saved custom setups with names, a steering sensitivity slider for sticks / wheels, and separate bests for Sim runs.
- **Ghost car for Time Trial:** save inputs at 120 Hz and replay them through `stepCar`.
- **Drift zones:** marked areas that score ×2, with a judge line to follow (like a drift competition).
- **Cone challenges:** knock-out or avoid courses in the Drift Lot.
- **AI races:** bots driving with the same `stepCar` (the `lapBot` in `drivetest.mjs` is a start).
- **Manual gearbox:** gear up / down keys and a clutch-kick for drift starts.
- **More map:** ramps and a proper waterfront (the mountain road is now its own map: Mt. Hayate). Next for the mountain: time trials and battles on the pass, a downhill run, fog banks. A new district is just a `DISTRICTS` profile + letters in `DISTRICT_MAP`.
- **Online leaderboards:** later, maybe.

## Done (detailed models)
- **DM1 — Car kit:** the Aurora's loft tools moved to `render/carkit.js` and made per-vehicle (stations, roundness, monotone smoothing, arches where each car's wheels are, cabins with painted pillars, tubes, turned parts, fins). The Aurora's geometry is bit-for-bit unchanged.
- **DM2 — Seven detailed bodies:** Pip (round lamps, flared arches, roof spoiler), Vandal V8 (louvred deck, NACA intakes, quad tail lamps, wing), Zenith X (fender pods, teardrop canopy, spine fin, swan-neck wing, electric-blue LEDs), Brute 4x4 (crew cab, bull bar, winch, snorkel, light bar, roll bar, spare in the bed), Titan Hauler (long-nose tractor, chrome grille, sleeper + fairing, stacks, fuel tanks, fifth wheel, tandem axle), Hornet (bubble canopy, wishbones + coilovers, jet pods with fan blades), Comet (needle nose, T-tail, side intakes, wheel covers on struts, big nozzle).
- **DM3 — Wheels per vehicle:** spoke / chrome disc / beadlock rims, colours, twin spokes, mud-tyre tread blocks.

## Done (garage showroom)
- **GS1 — 3D showroom:** the Garage tab shows your vehicle on a glowing turntable in a neon studio with a glossy mirror floor, light bars and neon tubes. Drag to spin (it keeps turning after a flick, then spins by itself), scroll / pinch to zoom, paint + glow update live. On phones it's a window at the top of the garage tab.

## Done (map glitch fix)
- **MG1 — No more ghost walls:** the boundary walls were each one 3 km box in a single chunk, so they vanished near the ends (an invisible wall). They're now 40 m pieces in their own chunks. Building sites got a solid hoarding (they looked open between the columns but were solid), and fuel-pump islands are a raised kerb the size of their hitbox. `tools/mapcheck.mjs` checks the whole map: every hitbox is drawn, and everything drawn has a hitbox.

## Done (time trials + modes)
- TT1 **Time Trial:** 8 street races across the city — 4 wet (rainy night) and 4 dry (sunny day). Gates + laps, a time score + drift bonus, gold / silver / bronze medal times per car (from a race bot), splits vs your best.
- TT2 **Checkpoint Rush:** race to random crossings; every checkpoint adds time.
- TT3 **Drift Zones:** a moving ring; drift points only count inside it.
- TT4 `tools/racetest.mjs` → RACES OK.

## Done (brakes + top speed)
- BT1 Game brakes (`brakeBoost`): 100–0 in ~25 m / 2 s for every car.
- BT2 Top-end pull (`pull`, `pullFloor`): the last 50 km/h now take ~2–5 s (was 12–34 s); top speeds and launches unchanged (the Titan launches a bit quicker). Medal times re-made.

## Done (drift cars)
- DC1 Two drift cars in a new Drift class: **Kitsune** (featherweight short-wheelbase coupe, 9,200 rpm four, quick rack, ~48° angle kit, riveted overfenders, GT wing, roll cage) and **Riot** (widebody supercharged V8 muscle car, ~60° angle kit, deep slides, blower through the hood, quad lamps, side pipes, ducktail).
- DC2 Angle-kit physics fields (`lockMax`, `slideLock`, `angle`), drivetest targets, feel checks, medal times for both.

## Done (drift tuning garage)
- DT1 Tune every vehicle in the garage: steering angle kit, steering speed, rear tyres, front grip, engine stages, gearing, weight reduction, hydro handbrake, ride height (+ Stock / Street drift / Pro drift / Grip presets). Saved per car, stats re-measured live, stock stays bit-for-bit the same; drivetest `cartune`.

## Done (drift battle)
- DB1 **Drift Battle** mode: tandem battles vs the rival KAZE on 4 courses (Lantern Park Touge, Market Mayhem, Chrome Tandem, Downtown Showdown). Run 1 you chase, run 2 you lead; judges score angle, commitment, speed and (chasing) how close you stay; contact, wall hits, spins and overtaking cost marks; a near tie = "One more time!".
- DB2 The rival is a real drifting bot on the same physics (your car, stock tune), car-to-car bumping, per-car smoke + skids; `tools/battletest.mjs` → BATTLE OK.
- Later: live judge meters.

## Done (fun cars)
- FC1 **Jingle Ute** (new "Just for fun" class): a rear-drive V8 ute dressed for Christmas — fairy lights round the tray and roof, a tree with baubles and a glowing star, presents, door antlers, a glowing red nose and a wreath on the tailgate. Long, soft and lively at the back: big lazy slides. Its horn plays a jingle with sleigh bells.
- FC2 **Tung Tung Sahur**: a wooden log with a face and a baseball bat, riding backwards on a plank cart so it watches you. Light, tall and peaky (a thumper that comes alive up top). Its horn knocks "tung tung tung… sahur".
- Both pass drivetest / feel (arcade + sim, dry + wet) / racetest (par times written) / battletest.

## Done (rival ladder)
- RL1 **Five rivals** in Drift Battle, beaten in order: MOCHI (rookie) → TANK → KAZE → VIXEN → OKAMI (boss). Each one is faster, drifts at a wilder angle and chases tighter than the last.
- RL2 **Every rival drives a brand-new car, and beating them wins it:** Bubble (a tiny kei box car), Tempest RS (an AWD rally sedan with a wing, mud flaps and a lamp pod), Stretch (a party limo with rainbow lights and a disco ball), Volt (a silent one-gear electric fastback with its own motor whine) and Ronin (a rotary widebody with a swan-neck wing). They're locked 🔒 in the garage until you win them.
- RL3 All five pass drivetest / feel (arcade + sim, dry + wet) / racetest (medal times written); battletest `ladder` checks each rival drives its own car and that they get tougher up the ladder.

## Done (Tung Tung Mode)
- TM1: A main-menu switch: the Tung Tung Sahur cart in Tung Tung Town (the cart left the normal garage; neither works outside the mode).
- TM2: Tung Tung Town look: a wooden city (timber walls, plank roads + boardwalks, straw roofs, lanterns) at a sahur dawn.
- TM3: Every tree is a Tung Tung Tung Sahur with a bat, facing the road.
- TM4: Slick polished-plank handling, plank knocks, TUNG combo calls, Tung district names.

## Done (Christmas Mode)
- CM1: Themed modes share one setup (`THEMES`): a Christmas Mode switch next to Tung Tung Mode puts the Jingle Ute in Christmas Town (the Ute left the normal garage).
- CM2: Christmas Town look: snowy roads with slush tracks, festive houses, snow on every ledge, twinkling red / green / gold lights, falling snow, a snowy dusk.
- CM3: Every tree is a decorated Christmas tree; slippery packed-snow handling, sleigh bells, HO HO HO combo calls, snowy district names.


## Done (Brainrot Mode)
- Tung Tung Mode is now **Brainrot Mode**: pick Tung Tung Town or Huss Valley in the menu, and flip between them from the pause screen (or N).
- **Huss Valley** (from the "huss huss huss, everybody's partying except me" meme): a party town at dusk with disco rainbow neon, searchlights, red running-track roads, blue track pavements and giant panting joggers instead of trees.
- **Huss Runner**: a treadmill on wheels with a runner mid-stride (shirt = paint colour), huss-huss horn and pant sounds.

## Done (Holiday Mode)
- Christmas Mode is now **Holiday Mode**: pick Christmas Town or Pumpkin Hollow in the menu, and flip between them from the pause screen (or N).
- **Pumpkin Hollow** (Halloween): spooky stone + timber houses, leaf-covered roads with leaves tumbling down, flickering lanterns, dead twisted trees with hanging jack-o'-lanterns and ghosts, a big moon with bats flying past.
- **Jack-O-Rod**: a hot rod with a giant glowing jack-o'-lantern body, a blown V8 out front and a skeleton in a witch hat at the wheel; leaf-crunch, spooky horn and music-box combo sounds.

## Done (Cop Chase)
- New mode 🚨 **Cop Chase** (`js/core/chase.js`): police bots with the same car physics hunt you through the street grid (shortest-path routes, ramming when they see you). Heat 1–5 (more + faster cops), a BUSTED meter (stop near a cop and you're caught), ESCAPED bonuses for losing them.
- New car: the **Interceptor** police sedan with a flashing light bar + siren horn, won by reaching Heat 4.
- Siren sound that grows as the cops close in, cop blips on the minimap, heat / busted / escape HUD.
- Check: `tools/chasetest.mjs` → CHASE OK.
- Ideas: spike strips + roadblocks at high heat, a helicopter spotlight, play AS the cops (bust a fleeing bot).

## Done (body shop)
- Body kits: 7 bolt-on slots (spoiler, front, side skirts, arches, bonnet, roof, exhaust) that fit themselves to every car's real shape.
- Decals: 14 liveries, 2 colours, race number, side text, sponsor stickers; presets + 🎲 random.
- All free from the start, saved per car, looks only (the handling never changes).

## Done (Mt. Hayate, the mountain map)
- MT1 **A second map**: Mt. Hayate, a 12.1 km mountain pass loop (picked on the main menu; switching reloads). 10 zones: Hayate Village, Rice Fields, Cedar Valley, The Hairpin Stairs, Summit Spiral, The Ridge Run, West Switchbacks, Tea Terraces, Old Mill Village, Lakeside. Hairpin stacks, cliffs and rock cuts, 10 % grades, from 17 m up to 410 m.
- MT2 **Hills that you feel**: the physics stays flat, but gravity pulls you down the slope (`gradeFn`), so climbs slow you and descents run away.
- MT3 **Lots to see**: ~120 houses and shops, barns, cabins, a fuel stop, a shrine with a torii, a summit lookout + rest house, radio masts, 6 wind turbines, a lake with a pier, boats and a boathouse, an old mill with a water wheel, rice paddies, tea rows, power lines, street lamps, vending machines, stone lanterns, chevrons, corner mirrors, km posts and ~13,500 trees and rocks.
- MT4 Day + night (rain, wet road, puddles, baked lamp light, lightning), minimap + full map (height-shaded with contour lines), car tilts on slopes. Only Free Roam + Drift Score there for now.
- MT5 **Brainrot Mode on the mountain:** Tung Tung Peak (the Tung Tung Sahur cart on a 12 km plank road, timber houses with straw roofs, golden meadows, an army of tung tung log guys instead of trees, sahur dawn) and Huss Hill (the Huss Runner on a red running track with white lanes, party-painted houses, striped turf, rainbow disco lamps, giant joggers running along the road, party dusk). Same road grip as their towns. 
- MT6 **Holiday Mode on the mountain:** Christmas Peak (the Jingle Ute on packed snow with slushy wheel tracks, a forest of big Christmas trees with glowing baubles + stars, snow on every roof and field, a frozen lake, twinkling fairy lights, falling snow, a snowy dusk) and Pumpkin Pass (the Jack-O-Rod on a road covered in fallen leaves, dead twisted trees with glowing-eyed hollows, hanging jack-o'-lanterns and ghosts, spooky houses with slate roofs, flickering lanterns, tumbling leaves, a moonlit Halloween night). Same road grip as their towns.
