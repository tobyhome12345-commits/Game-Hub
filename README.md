# 🎮 Game Hub

A home for fast, lightweight 3D browser games — built with **[Three.js](https://threejs.org/)** (3D engine) and **[Vite](https://vite.dev/)** (build tool).

**▶ Play it here:** https://tobyhome12345-commits.github.io/Game-Hub/

## Games

| Game | Status |
|---|---|
| 🚵 **[Bike Rush](https://tobyhome12345-commits.github.io/Game-Hub/games/bike-rush/)** | ✅ Playable: downhill mountain biking on a brand-new trail every run |
| 🎯 Neon Strike, 🏎️ Turbo Drift, ✈️ Sky Raiders, 🧟 Zombie Outpost, 🧗 Parkour Peak, 💥 Tank Arena, 🚀 Galaxy Run | 🔒 Coming soon |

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
| `src/main.js` | Builds the cards, filters, search and pop-up messages |
| `src/background.js` | The floating 3D shapes behind the page |
| `src/style.css` | All the colors, layout and animations |
| `games/bike-rush/` | Bike Rush: `js/trail.js` (trail generator), `js/bike.js` (physics + `TUNING`), `js/rider.js` (bike/rider model), `js/main.js` (game loop) |
