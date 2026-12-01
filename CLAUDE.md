# Game Hub — notes for Claude

- Keep explanations fun, clear and jargon-light.
- Stack: Three.js + Vite, plain JavaScript (no TypeScript/React). Keep it lightweight.
- `vite.config.js` uses `base: '/Game-Hub/'` for GitHub Pages — keep it.
- Games are data-driven from `src/games.js`. Placeholders must NOT open anything when clicked (toast only) until the owner asks for a real game.
- Load heavy 3D code with dynamic `import()` so the hub paints fast.

## Workflow rule (owner request)
After EVERY update: commit, push to the working `claude/*` branch, AND push to `main`
(`git push origin HEAD:main`) so GitHub Pages redeploys the live site.
Share progress screenshots (headless Playwright) as you go.
