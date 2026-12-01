import { defineConfig } from 'vite';

// The site lives at https://tobyhome12345-commits.github.io/Game-Hub/
// so every asset path needs to start with /Game-Hub/.
export default defineConfig({
  base: '/Game-Hub/',
  build: {
    // Three.js (the 3D engine) is ~550 kB before gzip — that's expected.
    chunkSizeWarningLimit: 700,
  },
});
