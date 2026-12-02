# Game Hub — notes for Claude

- Keep explanations fun, clear and jargon-light.
- Stack: Three.js + Vite, plain JavaScript (no TypeScript/React). Keep it lightweight.
- `vite.config.js` uses `base: '/Game-Hub/'` for GitHub Pages — keep it.
- Games are data-driven from `src/games.js`. Placeholders must NOT open anything when clicked (toast only) until the owner asks for a real game.
- Each real game is its own page: `games/<id>/index.html`, listed in `vite.config.js` `build.rolldownOptions.input`, with `status: 'playable'` + `url` in `src/games.js`.
- Bike Rush: physics is DOM-free (`trail.js`, `bike.js`) so it can be tested headlessly in Node with a bot; all feel numbers live in `TUNING` in `bike.js`. Re-run a bot over many seeds after physics changes.
- Keep games original (own names/art/levels) even when inspired by an existing game's mechanics.
- Neon Strike: the map is a 2.5D height grid (`map.js`); simulation (`movement.js`, `weapons.js`, `sim.js`, `ai.js`, `nav.js`) is DOM-free and must stay that way so bot-only matches and movement fuzz tests can run in Node. Bots use the SAME movement controller as the player. Difficulty only changes AI skill numbers (`SKILL` in `ai.js`). `?test=1` + `window.__ns` hooks exist for Playwright.
- Load heavy 3D code with dynamic `import()` so the hub paints fast.

## Workflow rule (owner request)
After EVERY update: commit, push to the working `claude/*` branch, AND push to `main`
(`git push origin HEAD:main`) so GitHub Pages redeploys the live site.
Share progress screenshots (headless Playwright) as you go.
