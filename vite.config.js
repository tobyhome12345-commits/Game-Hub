import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const page = (path) => fileURLToPath(new URL(path, import.meta.url));

// The site lives at https://tobyhome12345-commits.github.io/Game-Hub/
// so every asset path needs to start with /Game-Hub/.
export default defineConfig({
  base: '/Game-Hub/',
  build: {
    // Three.js (the 3D engine) is ~550 kB before gzip — that's expected.
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      // Every page of the site. Add new games here!
      input: {
        main: page('./index.html'),
        bikeRush: page('./games/bike-rush/index.html'),
        neonStrike: page('./games/neon-strike/index.html'),
        wildreach: page('./games/wildreach/index.html'),
        sheer: page('./games/sheer/index.html'),
        nobodyGoesOutside: page('./games/nobody-goes-outside/index.html'),
        turboDrift: page('./games/turbo-drift/index.html'),
        parkourPeak: page('./games/parkour-peak/index.html'),
      },
    },
  },
});
