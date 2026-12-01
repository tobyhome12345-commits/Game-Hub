// Bike Rush — temporary preview (world only). The full game loop comes next.
import { WebGLRenderer, PerspectiveCamera, Vector3 } from 'three';
import { createTrail } from './trail.js';
import { buildWorld } from './world.js';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || 48213;
const camS = Number(params.get('s') ?? 20);
const camD = Number(params.get('d') ?? 0);
const camUp = Number(params.get('up') ?? 3);
const look = Number(params.get('look') ?? 30);

const canvas = document.getElementById('game');
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
renderer.setSize(innerWidth, innerHeight, false);

const trail = createTrail(seed);
const world = buildWorld(trail);
const camera = new PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 340);

const x = trail.centerX(camS) + camD;
camera.position.set(x, trail.heightAt(x, -camS) + camUp, -camS);
const ls = camS + look;
camera.lookAt(new Vector3(trail.centerX(ls), trail.heightAt(trail.centerX(ls), -ls) + 1, -ls));
world.skyGroup.position.copy(camera.position);
renderer.render(world.scene, camera);

document.getElementById('loading').hidden = true;
document.getElementById('menu').hidden = true;
window.__br = { ready: true, stats: world.stats, features: trail.features.map((f) => [f.type, Math.round(f.s0)]) };
