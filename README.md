# 🎮 Game Hub

A home for fast, lightweight 3D browser games — built with **[Three.js](https://threejs.org/)** (3D engine) and **[Vite](https://vite.dev/)** (build tool).

**▶ Play it here:** https://tobyhome12345-commits.github.io/Game-Hub/

## Games

| Game | Status |
|---|---|
| 🌀 **[Nobody Goes Outside](https://tobyhome12345-commits.github.io/Game-Hub/games/nobody-goes-outside/)** | 🚧 Early build: a first-person stealth story. Sneak up an endless spiral stair past Keepers with flashlights (keyboard & mouse) |
| 📮 **[Sheer](https://tobyhome12345-commits.github.io/Game-Hub/games/sheer/)** | 🚧 Early build: deliver the mail on an endless cliff. Climb, swing on ropes, leave your own routes behind (works on phones too) |
| 🎯 **[Neon Strike](https://tobyhome12345-commits.github.io/Game-Hub/games/neon-strike/)** | ✅ Playable: neon arena shooter vs smart bots (1v1, 2v2, Chaos) |
| 🚵 **[Bike Rush](https://tobyhome12345-commits.github.io/Game-Hub/games/bike-rush/)** | ✅ Playable: downhill mountain biking on a brand-new trail every run |
| 🏎️ Turbo Drift, ✈️ Sky Raiders, 🧟 Zombie Outpost, 🧗 Parkour Peak, 💥 Tank Arena, 🚀 Galaxy Run | 🔒 Coming soon |

### 🌀 Nobody Goes Outside
**Deep Hold is a giant silo under the ground, and the rule is: nobody goes outside.** Then Kit's dad finds a photo of the
outside… and the Keepers take him away in the night. Find the clues he left behind, then sneak up the Coil (an endless
spiral stair) past a Keeper with a flashlight. Stay in the dark, crouch, and don't run: it hears you. *Early build: Chapter 1.*

| Key | Action |
|---|---|
| WASD · Mouse | Move · look |
| C | Crouch (quiet and hard to see) |
| Shift | Run (LOUD!) |
| Space | Jump |
| E | Look at / use things |
| Enter | Skip a cutscene |
| Esc | Pause |

### 📮 Sheer
**Deliver the mail on a cliff with no top and no bottom.** You're the new runner of the Ledgepost, the mail service of the
Ledgefolk, who live in little villages bolted onto an endless rock wall. Climb (watch your grip!), hammer in pitons, swing on
your rope and fling yourself across smooth slabs. Every rope you tie stays on the wall forever, so your old routes become
shortcuts. Find out what happened to Marrow, the runner who went down into the clouds. *Early build: Chapter 1.*

| Keyboard | Touch | Action |
|---|---|---|
| A D / ← → · W S / ↑ ↓ | Stick | Walk, climb, swing on the rope, climb / lower the rope |
| Space | JUMP | Jump · lunge (hold a direction) · let go of the rope (fling!) · hold to glide (Wingcloak) |
| F | PITON | Hammer in a piton (you're clipped to it) |
| R | UNCLIP | Unclip from your rope |
| E | USE | Talk, deliver, read, grab a rope, clip in · hold: pick up a piton / pitch camp |
| M · Esc | 🗺 · ❚❚ | Map · pause |

### 🎯 Neon Strike
First-person arena shooter in the Neon District. Fight smart bots that see, hear, take cover, flank,
throw grenades, grab power weapons and trash-talk.

- **Modes:** 1v1 (first to 10), 2v2 with a bot buddy (first team to 20), Chaos free-for-all (4–9 bots, first to 20)
- **Difficulty:** Easy / Normal / Hard — changes bot reaction time, aim and tactics (never their health)
- **Movement:** ⚡ Arena (slide, double-jump, dash, jump pads) or 🎯 Tactical (walk/sprint/crouch) — bots use the same style
- **Loadout:** Pulse Rifle, Viper SMG, Scatter Gun or Longshot + Volt Pistol; grab the **Rail Lance** and **Nova Launcher** on the map

| Key | Action |
|---|---|
| WASD · Mouse | Move · aim |
| Left / right click | Shoot / aim down sights (scope) |
| R · 1 2 3 · Q · wheel | Reload · weapons · last weapon |
| G · V | Grenade · melee |
| Space · Shift · C | Jump (double in Arena) · sprint · crouch / slide |
| E | Dash (Arena) |
| Tab · Esc | Scoreboard · pause |

Settings include mouse sensitivity, FOV, volume and Low / Medium / High graphics:

- **Low:** the city, bots and guns, lower resolution, fewer sparks. Easiest on old laptops.
- **Medium (default):** everything below except the High extras:
  - shiny metal robots and guns that reflect the neon
  - wet-street reflections and decorations (billboards, AC units, steam)
  - smoke, bullet marks and ejected casings
- **High:** Medium, plus a glow (bloom) effect, real mirror reflections on the wet ground and extra sparks.

### 🚵 Bike Rush
Bomb down a procedurally generated mountain trail: tabletops, drops, gap jumps, rollers and berms.
Pull spins and flips, chain them into combos, and don't land sideways!

| Keyboard | On the ground | In the air |
|---|---|---|
| W / ↑ | Pedal | Front flip |
| S / ↓ | Brake | Backflip |
| A D / ← → | Steer | Spin |
| Space | Hold to crouch, let go to jump (time it at the lip for a *Perfect Pop*) | |

R = respawn at checkpoint · Esc = pause · M = sound. On phones and tablets you get a joystick and a JUMP button.
Add `?seed=12345` to the URL to ride (or share) a specific trail.

## Adding a game

All the games live in one list: [`src/games.js`](src/games.js). Each entry becomes a card on the home page.
To make a placeholder playable:

1. Build the game as its own page: `games/<id>/index.html` (see [`games/bike-rush/`](games/bike-rush/))
2. Add that page to the `input` list in [`vite.config.js`](vite.config.js)
3. In `src/games.js`, set its `status` to `'playable'` and its `url` to `'games/<id>/'`

## Running it on your own computer (optional)

You don't need this to use the site — it's for testing changes before they go live.

```bash
npm install
```

```bash
npm run dev
```

Then open the link it prints (usually http://localhost:5173/Game-Hub/).

## How the website updates

Every push to the `main` branch runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which builds the site and publishes it to GitHub Pages automatically.

## Project layout

| File | What it does |
|---|---|
| `index.html` | The page structure |
| `src/games.js` | The list of games (edit this to add/rename games) |
| `src/main.js` | Builds the cards, search, touch icons and pop-up messages |
| `src/background.js` | The floating 3D shapes behind the page |
| `src/style.css` | All the colors, layout and animations |
| `games/nobody-goes-outside/` | Nobody Goes Outside: `js/core/*` (the Hold map + spiral stair, player physics + `TUNING`, the Keeper's eyes and ears, story text; runs in Node), `js/render/*` (builds the whole Hold from code, people + flashlight beam, the photo), `js/audio.js` (all sounds made by code), `tools/sneaktest.mjs` (test bots) |
| `games/sheer/` | Sheer: `js/core/*` (wall generator, places, player physics + `TUNING`, ropes, hazards, story, mail, shop; runs in Node), `js/render/*` (wall painter worker + tiles, villages, people, sky + lights), `js/ui.js` (dialogue, shop, map), `tools/` (test bots) |
| `games/neon-strike/` | Neon Strike: `js/map.js` (map grid), `js/movement.js`, `js/weapons.js`, `js/sim.js` (match simulation), `js/ai.js` (bot brain), `js/render/*` (graphics: `materials.js` shiny neon material, `characters.js` robots, `gunmodels.js` guns + hands, `world.js` city, `decor.js` decorations + sky, `effects.js` explosions/sparks) |
| `games/bike-rush/` | Bike Rush: `js/trail.js` (trail generator), `js/bike.js` (physics + `TUNING`), `js/rider.js` (bike/rider model), `js/main.js` (game loop) |
