# 🎮 Game Hub

A home for fast, lightweight 3D browser games — built with **[Three.js](https://threejs.org/)** (3D engine) and **[Vite](https://vite.dev/)** (build tool).

**▶ Play it here:** https://tobyhome12345-commits.github.io/Game-Hub/

Right now every game is a placeholder marked *Coming soon* — real games are on the way!

## Adding a game later

All the games live in one list: [`src/games.js`](src/games.js). Each entry becomes a card on the home page.
To make a placeholder playable:

1. Build the game in its own folder, e.g. `src/games/bike-rush/`
2. In `src/games.js`, set its `status` to `'playable'` and add a `play` loader
3. Hook up the launch in `openGame()` in [`src/main.js`](src/main.js)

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
