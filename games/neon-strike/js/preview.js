// Temporary map preview (replaced by the real game in the next step)
import { WebGLRenderer, PerspectiveCamera } from 'three';
import { createMap } from './map.js';
import { buildWorld } from './render/world.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);
const renderer = new WebGLRenderer({ canvas: document.getElementById('game'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
renderer.setSize(innerWidth, innerHeight, false);
const map = createMap();
const t0 = performance.now();
const world = buildWorld(map, { arena: q.get('style') !== 'tactical' });
const buildMs = performance.now() - t0;
const camera = new PerspectiveCamera(num('fov', 75), innerWidth / innerHeight, 0.05, 400);
camera.position.set(num('x', 52), num('y', 1.7), num('z', 12));
camera.lookAt(num('lx', 52), num('ly', 2), num('lz', 52));
world.sky.position.copy(camera.position);
renderer.render(world.scene, camera);
window.__ns = { ready: true, buildMs, calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
