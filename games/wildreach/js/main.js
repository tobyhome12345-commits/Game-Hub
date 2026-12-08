// =============================================================
//  WILDREACH — main: sets up the world and runs the game loop
// =============================================================
//  Physics runs at a fixed 60 steps per second (same as the Node
//  tests and bots); drawing happens as fast as the screen allows and
//  smooths between physics steps.
// =============================================================

import { WebGLRenderer, Scene, PerspectiveCamera, ACESFilmicToneMapping, SRGBColorSpace, Vector3, PCFShadowMap, Frustum, Matrix4, Sphere } from 'three';
import { createTerrain } from './render/terrainMesh.js';
import { createSky, createWater, createLights, createFog, SKY, applySky } from './render/sky.js';
import { createHero } from './render/hero.js';
import { buildWaystoneGlow, buildShards } from './render/props.js';
import { buildRuins } from './render/ruins.js';
import { buildCamp } from './render/camp.js';
import { createLife } from './render/life.js';
import { createFlora } from './render/flora.js';
import { heightAt, groundHeight, START, spot, setRegion } from './core/terrain.js';
import { REGIONS, regionById } from './core/regions/index.js';
import { createSnow } from './render/snow.js';
import { createWorld } from './core/world.js';
import { createPlayer, stepPlayer, placePlayer, TUNING } from './core/player.js';
import { createCombat, stepCombat } from './core/combat.js';
import { startUse, startChannel, startToss } from './core/actions.js';
import { createFx } from './render/fx.js';
import { attachTrunks } from './core/plants.js';
import { createInput } from './input.js';
import { createCameraRig } from './camera.js';
import { createHud } from './hud.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const TEST = new URLSearchParams(location.search).has('test');
const DT = 1 / 60;

// ---------- saved settings + progress ----------
const SETTINGS_KEY = 'wildreach-settings-v1';
const SAVE_KEY = 'wildreach-save-v1';
const load = (k, d) => {
  try {
    return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') };
  } catch {
    return { ...d };
  }
};
const store = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* private mode: fine */
  }
};
const settings = load(SETTINGS_KEY, { quality: 'medium', sens: 1, volume: 0.7, invert: false });
const NEW_SAVE = () => ({ shards: [], staminaMax: TUNING.stamina.max, attuned: false, started: false, staff: false, camps: {}, tips: {}, fox: {}, seeds: [], region: 'hearthmeadow', found: {} });
let save = load(SAVE_KEY, NEW_SAVE());
save.camps = save.camps || {};
save.tips = save.tips || {};
save.fox = save.fox || {};
save.seeds = save.seeds || [];
save.found = save.found || {};

// ---------- which region are we in? (Esc → Travel picks it; ?region=… for tests) ----------
const REGION = regionById(new URLSearchParams(location.search).get('region') || save.region);
const FEAT = REGION.features; // what this region has: gloom, fox, wildlife, life, camp, shards, snow
const HOME = REGION.id === 'hearthmeadow';
setRegion(REGION.id);
applySky(REGION.sky);
save.found[REGION.id] = save.found[REGION.id] || [];
// every 3 Sun Seeds = +20 max health
const SEED_HEALTH = 20;
const healthFor = (n) => TUNING.health.max + SEED_HEALTH * Math.floor(n / 3);

const QUALITY = {
  low: { view: 1100, ratio: 1, shadow: 0, split: 0.95, grass: 0, trees: 380, scatter: 0.6 },
  medium: { view: 1800, ratio: 1.25, shadow: 1024, split: 1.15, grass: 1, trees: 650, scatter: 1 },
  high: { view: 2600, ratio: 1.75, shadow: 2048, split: 1.4, grass: 2, trees: 950, scatter: 1.3 },
};

// ---------- renderer + scene ----------
const canvas = $('game');
const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = SKY.exposure;
renderer.outputColorSpace = SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;

const scene = new Scene();
scene.fog = createFog();
const camera = new PerspectiveCamera(60, 1, 0.1, 6000);

const worker = new Worker(new URL('./render/terrainWorker.js', import.meta.url), { type: 'module' });
worker.postMessage({ type: 'region', id: REGION.id }); // (before any tile request)
const terrain = createTerrain({ worker });
scene.add(terrain.group);
const sky = createSky();
scene.add(sky.mesh);
const detailMap = terrain.material.userData.u.detailMap.value;
const water = createWater(detailMap);
scene.add(water.mesh);
const lights = createLights();
scene.add(lights.sun, lights.sun.target, lights.hemi, lights.fill);
const sun = lights.sun;
sun.shadow.camera.left = sun.shadow.camera.bottom = -26;
sun.shadow.camera.right = sun.shadow.camera.top = 26;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 320;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.04;
sun.shadow.camera.layers.enable(1); // layer 1 = shadow-only tree copies (see flora.js)

// ---------- the world ----------
const world = createWorld();
attachTrunks(world);
const ruins = buildRuins(world, terrain.material, { snow: FEAT.snow || 0 });
scene.add(ruins);
const camp = FEAT.camp ? buildCamp(world) : null;
if (camp) scene.add(camp.group);
const life = FEAT.life ? createLife() : null; // birds, butterflies, pollen
if (life) scene.add(life.group);
const snow = FEAT.snow ? createSnow() : null; // falling snow
if (snow) scene.add(snow.points);
const waystoneGlow = buildWaystoneGlow(world);
scene.add(waystoneGlow);
const shards = buildShards(world);
scene.add(shards.group);
shards.hideTaken(save.shards);
const flora = createFlora({ worker, detailMap });
flora.setSnow(FEAT.snow || 0);
scene.add(flora.group);

const hero = createHero(world);
scene.add(hero.root);
const player = createPlayer(world, world.spawn.x, world.spawn.z);
player.yaw = world.spawn.yaw;
player.staminaMax = save.staminaMax;
player.stamina = player.staminaMax;
player.staff = save.staff;
player.healthMax = healthFor(save.seeds.length);
player.health = player.healthMax;
const combat = createCombat();
const fx = createFx(world);
scene.add(fx.group);
fx.setWaiting(!save.staff);

// ---------- the gloom (creatures + seals), loaded on the side so the page paints fast ----------
let G = null; // the creature sim (core/creatures.js)
let gloomApi = null;
let gloomView = null;
let aura = null; // the camps' dark ground, mist and (once cleared) flowers
if (FEAT.gloom) Promise.all([import('./core/creatures.js'), import('./render/gloom.js'), import('./render/gloomAura.js')]).then(([cr, gv, ga]) => {
  gloomApi = cr;
  // shards already taken = their camps are cleared
  const s = { camps: { ...save.camps } };
  for (const id of save.shards) s.camps[id] = { ...(s.camps[id] || {}), cleared: true };
  G = cr.createGloom(world, s);
  G.hasStaff = save.staff;
  gloomView = gv.createGloomView(G);
  scene.add(gloomView.group);
  aura = ga.createAura(G, world);
  scene.add(aura.group);
});

// ---------- the fox (also loaded on the side) ----------
let F = null; // the fox sim (core/fox.js)
let foxApi = null;
let foxView = null;
let seedsView = null;
const FOX_ACTS = { startUse, startToss };
const ARCTIC = FEAT.fox === 'arctic';
if (FEAT.fox) Promise.all([import('./core/fox.js'), import('./render/fox.js'), import('./render/seeds.js')]).then(([fc, fv, sv]) => {
  foxApi = fc;
  F = fc.createFox(world, save.fox, 7);
  F.canPop = canPop;
  if (F.friend) fc.placeFox(F, player.pos.x + 1.5, player.pos.z + 1.5); // (a friend waits by you)
  foxView = fv.createFoxView(F, { coat: ARCTIC ? 'arctic' : 'red' }); // (one fox: red at home, a white winter coat in the snow)
  scene.add(foxView.group);
  seedsView = sv.createSeedsView(world, F, (id) => save.seeds.includes(id));
  scene.add(seedsView.group);
  // the den on the compass, until the fox is your friend
  hud.addMark(F.den.x, F.den.z, '🐾', ARCTIC ? '#cfe6ff' : '#ffb27a', () => !F || F.friend || F.trust > 0);
});
// ---------- rabbits and deer (also loaded on the side) ----------
let wild = null; // the wildlife sim (core/wildlife.js)
let wildApi = null;
let wildView = null;
if (FEAT.wildlife) Promise.all([import('./core/wildlife.js'), import('./render/wildlife.js')]).then(([wc, wv]) => {
  wildApi = wc;
  wild = wc.createWildlife(world, 13);
  wildView = wv.createWildlifeView(wild);
  scene.add(wildView.group);
});
// the first time each kind runs off near you (Hearthmeadow keeps its one 'wild' tip)
const WILD_TIPS = {
  rabbit: ['wild', 'Thump thump! The rabbits ran off. Sneak (C) and creep up slowly to get close.'],
  deer: ['wild', 'The deer bolted! Wild animals flee from running feet. Sneak (C) and move slowly to get close.'],
  reindeer: ['reindeer', 'The reindeer herd stampeded off! Sneak (C) and move slowly to get close to them.'],
  goat: ['goat', 'The mountain goats bounded up the cliffs! Sneak (C) close, or climb up after them.'],
  ptarmigan: ['ptarmigan', 'Whirr! Ptarmigan burst out of the snow. They hide in plain sight: sneak (C) to get really close.'],
};
function handleWild() {
  for (const e of wild.events) {
    audio.event(e, player);
    const t = WILD_TIPS[e.kind];
    if (t && Math.hypot(e.x - player.pos.x, e.z - player.pos.z) < 40) tip(t[0], t[1], 600);
  }
  wild.events.length = 0;
}
// can the fox pop up here without anyone seeing? (behind the camera, or far away)
const _frustum = new Frustum();
const _pm = new Matrix4();
const _ball = new Sphere(new Vector3(), 0.7);
function canPop(x, y, z) {
  if (mode !== 'play' && mode !== 'paused') return true;
  _ball.center.set(x, y + 0.3, z);
  if (_ball.center.distanceTo(camera.position) > 60) return true;
  _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _frustum.setFromProjectionMatrix(_pm);
  return !_frustum.intersectsSphere(_ball);
}

const input = createInput(canvas);
const rig = createCameraRig(camera, world);
rig.yaw = world.spawn.yaw;
const hud = createHud({ world, camera, rig, player, taken: (id) => save.shards.includes(id), shardCount: () => save.shards.length });
const audio = createAudio();
audio.setPlace({ birds: !!FEAT.life, wind: FEAT.snow ? 2.2 : 1, snow: !!FEAT.snow });

// ---------- quality ----------
let viewDist = 1800;
// high up you see much further: the view, the haze and the far plane stretch with the camera's
// height (×1 up to 250 m, ×2.5 by 1,150 m). Far tiles are big and coarse, so it stays cheap.
let reach = 1;
const reachFor = (y) => 1 + Math.min(1.5, Math.max(0, (y - 250) / 600));
function setReach(k) {
  reach = k;
  const d = viewDist * k;
  terrain.setViewDistance(d);
  scene.fog.density = (1.9 / d) * SKY.fog;
  camera.far = d * 1.3 + 400;
  camera.updateProjectionMatrix();
}
let quality = QUALITY.medium;
function applyQuality(name) {
  quality = QUALITY[name] || QUALITY.medium;
  settings.quality = name;
  viewDist = quality.view;
  terrain.setDetail(quality.split);
  setReach(1);
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality.ratio));
  sun.castShadow = quality.shadow > 0;
  if (quality.shadow && sun.shadow.mapSize.x !== quality.shadow) {
    sun.shadow.mapSize.set(quality.shadow, quality.shadow);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  flora.setQuality(quality);
  life?.setQuality(quality);
  snow?.setQuality(quality);
  resize();
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ---------- game flow ----------
let mode = 'loading'; // loading | title | play | paused
let time = 0;
let acc = 0;
const prev = { x: 0, y: 0, z: 0 };
const draw = { x: 0, y: 0, z: 0 };
let koTimer = 0;
let camOverride = null; // test hook

function show(id, on) {
  $(id).hidden = !on;
}

function startGame() {
  if (!save.started) {
    save.started = true;
    store(SAVE_KEY, save);
  }
  mode = 'play';
  show('title', false);
  show('hud', true);
  rig.yaw = player.yaw;
  rig.snap(player.pos);
  Object.assign(prev, player.pos);
  audio.start(settings.volume);
  if (!TEST) input.lock();
  if (!HOME) {
    hud.banner(REGION.name, `Region ${REGION.num} · ${REGION.tag}`, 4);
    const friend = save.fox && save.fox.friend;
    if (ARCTIC && friend) setTimeout(() => mode === 'play' && hud.toast(`❄️ ${save.fox.name || 'Your fox'} grew a fluffy white winter coat!`), 4500);
    setTimeout(() => mode === 'play' && hud.toast(REGION.hello || `Esc → Travel to go home.`), ARCTIC && friend ? 9000 : 4500);
    return;
  }
  if (save.shards.length === 0 && !save.attuned) hud.banner('Hearthmeadow', 'Find the five Sky Shards', 4);
  if (!save.staff) setTimeout(() => !save.staff && mode === 'play' && hud.toast('✦ Something glows at the explorer camp, by the campfire…'), 4500);
}

function pause() {
  if (mode !== 'play') return;
  mode = 'paused';
  audio.event({ type: 'chargeStop' }, player);
  audio.tension(0);
  show('pause', true);
  show('click', false);
  audio.duck(true);
}
function resume() {
  show('pause', false);
  mode = 'play';
  audio.duck(false);
  if (!TEST) input.lock();
}
input.on('unlock', () => {
  if (mode === 'play' && !TEST) pause();
});
input.on('lock', () => show('click', false));
input.on('key', (code) => {
  if (code === 'KeyM') audio.toggleMute();
  if (code === 'Escape' && mode === 'paused' && !$('travel').hidden) show('travel', false);
  else if (code === 'Escape' && mode === 'paused' && $('settings').hidden && $('controls').hidden && $('naming').hidden) resume();
});
canvas.addEventListener('click', () => {
  if (mode === 'play' && !input.st.locked && !TEST) input.lock();
});

$('play-btn').addEventListener('click', startGame);
$('resume-btn').addEventListener('click', resume);
$('respawn-btn').addEventListener('click', () => {
  respawn();
  resume();
});
for (const [btn, panel] of [['title-settings', 'settings'], ['pause-settings', 'settings'], ['title-controls', 'controls'], ['pause-controls', 'controls']]) {
  $(btn).addEventListener('click', () => show(panel, true));
}
for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => (b.closest('.screen').hidden = true));
$('reset-btn').addEventListener('click', () => {
  if (!confirm('Forget all your Sky Shards and start Wildreach from the beginning?')) return;
  save = NEW_SAVE();
  store(SAVE_KEY, save);
  location.reload();
});

// settings panel
function refreshSettings() {
  for (const b of $('quality').querySelectorAll('button')) b.classList.toggle('on', b.dataset.q === settings.quality);
  $('sens').value = settings.sens;
  $('vol').value = settings.volume;
  $('invert').checked = settings.invert;
  rig.sens = settings.sens;
  rig.invert = settings.invert;
}
$('quality').addEventListener('click', (e) => {
  const q = e.target.dataset?.q;
  if (!q) return;
  applyQuality(q);
  store(SETTINGS_KEY, settings);
  refreshSettings();
});
$('sens').addEventListener('input', (e) => {
  settings.sens = +e.target.value;
  store(SETTINGS_KEY, settings);
  refreshSettings();
});
$('vol').addEventListener('input', (e) => {
  settings.volume = +e.target.value;
  audio.setVolume(settings.volume);
  store(SETTINGS_KEY, settings);
});
$('invert').addEventListener('change', (e) => {
  settings.invert = e.target.checked;
  store(SETTINGS_KEY, settings);
  refreshSettings();
});
refreshSettings();
if (save.started) {
  $('play-btn').textContent = '▶ Continue journey';
  show('reset-btn', true);
}
// the title + loading screens follow the region
document.querySelector('#title .chapter').innerHTML = REGION.chapter;
document.querySelector('#title .blurb').innerHTML = REGION.title;
$('load-text').textContent = REGION.loadText;
show('shards', !!FEAT.shards);

// ---------- travel (Esc → Travel): pick a region, then the page reloads into it ----------
function buildTravel() {
  const box = $('regions');
  box.innerHTML = '';
  for (const r of REGIONS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `region${r.locked ? ' locked' : ''}${r.id === REGION.id ? ' here' : ''}`;
    b.dataset.id = r.id;
    b.innerHTML = `<span class="r-icon">${r.locked ? '🔒' : r.icon}</span><span class="r-text"><small>${r.num ? `Region ${r.num}` : 'Home'}</small><b>${r.name}</b><em>${r.id === REGION.id ? 'You are here' : r.tag}</em><span class="r-blurb">${r.blurb}</span></span>`;
    b.addEventListener('click', () => pickRegion(r, b));
    box.appendChild(b);
  }
  $('travel-msg').textContent = 'Where to?';
}
function pickRegion(r, b) {
  const msg = $('travel-msg');
  if (r.locked) {
    b.classList.remove('shake');
    void b.offsetWidth;
    b.classList.add('shake');
    msg.textContent = `🔒 ${r.name} is locked: coming in a future update!`;
    return;
  }
  if (r.id === REGION.id) {
    msg.textContent = `You're already in ${r.name}!`;
    return;
  }
  travel(r.id);
}
function travel(id) {
  const r = REGIONS.find((q) => q.id === id && !q.locked);
  if (!r) return;
  save.region = id;
  store(SAVE_KEY, save);
  mode = 'loading';
  input.unlock();
  for (const sc of ['pause', 'travel', 'hud', 'click']) show(sc, false);
  $('load-text').textContent = `Travelling to ${r.name}…`;
  $('load-fill').style.width = '0%';
  show('loading', true);
  // reload into the new region (keep ?test, drop ?region)
  const u = new URL(location.href);
  u.searchParams.delete('region');
  setTimeout(() => location.assign(u.toString()), 350);
}
$('travel-btn').addEventListener('click', () => {
  buildTravel();
  show('travel', true);
});

function respawn() {
  const s = world.spawn;
  placePlayer(world, player, s.x, s.z);
  player.staminaMax = save.staminaMax;
  player.stamina = player.staminaMax;
  player.yaw = s.yaw;
  rig.yaw = s.yaw;
  rig.pitch = 0.28;
  Object.assign(prev, player.pos);
  rig.snap(player.pos);
  hero.event({ type: 'respawn' }); // wake up and get back on our feet
  // the creatures still standing heal up and go home (the ones you beat stay beaten)
  if (G) gloomApi.resetGloom(G);
  if (F && F.friend) foxApi.placeFox(F, s.x + 1.6, s.z + 1.2);
}

// something worth a glance: the nearest Sky Shard (15 m) or else the Waystone (10 m)
const poiAt = { x: 0, y: 0, z: 0 };
function pointOfInterest(p) {
  let best = 15;
  let found = false;
  for (const it of shards.items) {
    if (it.taken || save.shards.includes(it.shard.id)) continue;
    const s = it.shard;
    const d = Math.hypot(s.x - p.x, s.z - p.z);
    if (d < best && d > 1.2) {
      best = d;
      Object.assign(poiAt, { x: s.x, y: s.y, z: s.z });
      found = true;
    }
  }
  const w = world.waystone;
  if (!found && Math.hypot(w.x - p.x, w.z - p.z) < 10) {
    Object.assign(poiAt, { x: w.x, y: w.y + w.hy * 0.6, z: w.z });
    found = true;
  }
  return found ? poiAt : null;
}

// ---------- events from the player sim ----------
let nagT = -9;
const nag = (msg) => {
  if (time - nagT < 3) return;
  nagT = time;
  hud.toast(msg);
};
function handleEvents() {
  for (const e of combat.events) audio.event(e, player);
  for (const e of player.events) {
    audio.event(e, player);
    if (e.type === 'burst') {
      const s = player.strikes.find((k) => k.kind === 'burst');
      if (s) fx.burst(s.x, s.y, s.z, s.r, s.level);
    }
    if (e.type === 'noStaff') nag('You need something to fight with… a staff glows at the explorer camp.');
    if (e.type === 'noStamina') nag('Not enough stamina!');
    if (e.type === 'hurt') hud.hurt();
    if (e.type === 'ko') {
      koTimer = 2.2;
      hud.fade(true);
      hud.toast(e.why === 'fall' ? 'That was a long way down…' : 'Knocked out!');
    }
    if (e.type === 'winded') hud.toast('Out of breath!');
  }
  player.events.length = 0;
}

// ---------- events from the gloom ----------
const tip = (id, msg, delay = 0) => {
  if (save.tips[id]) return;
  save.tips[id] = true;
  store(SAVE_KEY, save);
  setTimeout(() => hud.toast(msg), delay);
};
function saveGloom() {
  save.camps = gloomApi.gloomSave(G).camps;
  store(SAVE_KEY, save);
}
function handleGloom() {
  for (const e of G.events) {
    audio.event(e, player);
    if (e.type === 'gloomAlert') tip('alert', 'It saw you! Fight it with the Dawnstaff, or run: gloom creatures can\'t climb or swim.');
    if (e.type === 'gloomSuspect') tip('suspect', 'A "?" means it heard or glimpsed something. Crouch (C) and keep still in tall plants…');
    if (e.type === 'gloomWindup') tip('windup', 'When it crouches back, it\'s about to lunge: dodge roll (Q) to the side!');
    if (e.type === 'spitWindup') tip('spit', 'A Spitter swells up before it spits: hold R and throw a stone to knock it out of the air!');
    if (e.type === 'orbHit' || e.type === 'spit') tip('orb', 'Dodge roll (Q) through its orbs, or swing your staff just as one arrives to bat it straight back!', e.type === 'spit' ? 5500 : 0);
    if (e.type === 'wardenSlam') rig.shake = Math.max(rig.shake, 0.45 * Math.max(0, 1 - Math.hypot(e.x - player.pos.x, e.z - player.pos.z) / 30));
    if (e.type === 'wardenSnore' && Math.hypot(e.x - player.pos.x, e.z - player.pos.z) < 30) tip('warden', 'Shh… a huge Gloom Warden is asleep by the tower. Sneak (C) past it and climb, or wake it up for a boss fight!', 0);
    if (e.type === 'wardenWindup') tip(e.atk === 'slam' ? 'slam' : 'sweep', e.atk === 'slam' ? 'It\'s rearing up for a SLAM: get clear, then jump (Space) or roll (Q) over the shockwave!' : 'A huge claw sweep is coming: dodge roll (Q) away from it!');
    if (e.type === 'wardenExposed') tip('exposed', 'Its crystal is open: hit it NOW for extra damage!');
    if (e.type === 'wardenSummon') tip('summon', 'The Warden called for help!');
    if (e.type === 'gloomDead') saveGloom();
    if (e.type === 'unbindStop' && e.seen) nag('Spotted! The seal closes up again.');
    if (e.type === 'sealBroken') {
      saveGloom();
      hud.banner(e.how === 'sneak' ? 'Seal unbound!' : 'The seal shatters!', e.how === 'sneak' ? 'Not a sound… the Sky Shard is free' : 'The guards are beaten · the Sky Shard is free', 4);
    }
  }
}

// ---------- events from the fox ----------
function saveFox() {
  save.fox = foxApi.foxSave(F);
  store(SAVE_KEY, save);
}
function handleFox() {
  for (const e of F.events) {
    audio.event(e, player);
    if (e.type === 'berries') {
      saveFox();
      if (!F.friend) tip('berries', 'Berries! A shy fox might like those. Crouch (C), keep still near its den, and let it come to you.');
    }
    if (e.type === 'foxFlee') nag(F.trust > 0 ? 'Too fast! It ran off… crouch (C) and stay still, it\'ll come back.' : 'A fox! It got scared and ran off… crouch (C) and move slowly near it.');
    if (e.type === 'foxCome') hud.toast(e.visit >= 3 ? 'The fox comes right up to you… hold out a berry (E)!' : `The fox creeps closer… (visit ${e.visit} of 3)`);
    if (e.type === 'foxTrust' && !F.friend) {
      saveFox();
      hud.toast(e.n === 1 ? 'It ate the berry and dashed off! Wait a little and it\'ll come back closer.' : 'It trusts you more! Next time, offer one from your hand.');
    }
    if (e.type === 'foxEat' && e.hand) saveFox();
    if (e.type === 'foxFriend') {
      saveFox();
      nameFox();
    }
    if (e.type === 'foxHide') tip('foxHide', `${F.name} hides while gloom creatures fight. Don't worry, foxes never get hurt!`);
    if (e.type === 'foxSmell') tip('smell', `${F.name} smells something buried… follow that fox!`);
    if (e.type === 'seedDug') {
      saveFox();
      tip('seed', `${F.name} dug up a glowing Sun Seed! Grab it: every 3 seeds make your health grow.`);
    }
    if (e.type === 'foxGrowl') {
      hud.growl(`${F.name} growls: gloom creatures ahead!`, e.cx, e.cz);
      tip('growl', `When ${F.name} growls, gloom creatures are close. Sneak (C), go round… or get your staff ready!`);
    }
  }
  F.events.length = 0;
}
// the "name your fox" box (the game waits)
function nameFox() {
  mode = 'paused';
  audio.event({ type: 'chargeStop' }, player);
  audio.tension(0);
  input.unlock();
  show('naming', true);
  const box = $('fox-name');
  box.value = F.name || 'Pip';
  setTimeout(() => {
    box.focus();
    box.select();
  }, 50);
}
function doneNaming() {
  const n = $('fox-name').value.trim().replace(/\s+/g, ' ').slice(0, 14) || 'Pip';
  F.name = n;
  saveFox();
  show('naming', false);
  mode = 'play';
  if (!TEST) input.lock();
  hud.banner(`${n} is your friend!`, 'It follows you everywhere · E to pet it', 5);
}
$('name-ok').addEventListener('click', doneNaming);
$('fox-name').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') doneNaming();
});

// ---------- the Dawnstaff ----------
let pickup = null; // the 'use' action that's picking it up
const nearStaff = () => !save.staff && !!world.camp && Math.hypot(player.pos.x - world.camp.staff.x, player.pos.z - world.camp.staff.z) < 2.2 && Math.abs(player.pos.y - world.camp.staff.y) < 1.5;
function tryUse() {
  const cs = world.camp?.staff;
  if (nearStaff()) {
    if (startUse(player, cs.x, cs.z, 0.75)) pickup = player.act;
    return;
  }
  // a gloom seal: raise the Dawnstaff to it and hold E to unbind it (while nothing has spotted you)
  const camp = G && gloomApi.sealHere(G, player);
  if (camp) {
    if (!player.staff) nag('Dark thorns hum around the Sky Shard… the Dawnstaff could unbind them.');
    else if (camp.seen) nag('Not while they\'re watching you!');
    else startChannel(player, camp.seal.x, camp.seal.z);
    return;
  }
  // berries, the fox
  const fp = F && foxApi.foxPrompt(F, player);
  if (fp) foxApi.foxUse(F, player, fp, FOX_ACTS);
}
function giveStaff() {
  save.staff = true;
  player.staff = true;
  player.staffOut = true; // (straight into the hand)
  player.fightAt = player.time;
  store(SAVE_KEY, save);
  fx.setWaiting(false);
  audio.event({ type: 'pickup' }, player);
  hud.banner('The Dawnstaff', 'Left-click: swing · hold right-click: light burst', 5);
  setTimeout(() => hud.toast('Q: dodge roll · C: sneak · hold R: throw a stone'), 5200);
}

function checkPickups() {
  const p = player.pos;
  // picking up the staff (the hand reaches it partway through the move)
  if (pickup) {
    if (player.act !== pickup) pickup = null;
    else if (pickup.t >= 0.32) {
      pickup = null;
      giveStaff();
    }
  }
  const sealCamp = G && gloomApi.sealHere(G, player);
  const fp = !sealCamp && !nearStaff() && F ? foxApi.foxPrompt(F, player) : null;
  hud.hint(nearStaff() && !pickup ? [['E', 'Pick up the Dawnstaff']] : sealCamp && player.staff && !(player.act && player.act.kind === 'channel') ? [['E', 'Hold: unbind the seal (unseen!)']] : fp ? [['E', fp.label]] : []);
  // the first time you come near the fox's den
  if (F && !F.friend && Math.hypot(p.x - F.den.x, p.z - F.den.z) < 30) tip(ARCTIC ? 'denSnow' : 'den', `${ARCTIC ? 'An arctic fox den! It\'s' : 'A fox den! The fox is'} shy: pick berries from bushes (E), then crouch (C), keep still and wait for it.`);
  for (const it of shards.items) {
    if (it.taken || save.shards.includes(it.shard.id)) continue;
    const s = it.shard;
    if (!G || gloomApi.sealed(G, s.id)) continue; // (locked in a gloom seal)
    if (Math.hypot(p.x - s.x, p.y + 0.9 - s.y, p.z - s.z) < 1.5) {
      shards.take(s.id);
      save.shards.push(s.id);
      const cleared = gloomApi.clearCamp(G, s.id);
      if (cleared) saveGloom();
      const n = save.shards.length;
      audio.chime(n === 5);
      hero.event({ type: 'shard', all: n === 5 }); // hold it up high!
      if (n === 5) {
        save.staminaMax = TUNING.stamina.max + 30;
        player.staminaMax = save.staminaMax;
        player.stamina = player.staminaMax;
        player.winded = false;
        hud.banner('All five Sky Shards!', 'Your stamina grows · more of Wildreach awaits', 6);
      } else if (cleared) hud.banner('Gloom cleared!', `Sky Shard ${n} / 5 · ${s.name}`, 4);
      else hud.banner(`Sky Shard ${n} / 5`, s.name, 3.5);
      store(SAVE_KEY, save);
    }
  }
  // Sun Seeds the fox has dug up: walk into one to take it
  if (F) {
    for (const s of world.seeds) {
      if (!F.dug.has(s.id) || save.seeds.includes(s.id)) continue;
      if (Math.hypot(p.x - s.x, p.y + 0.6 - (s.y + 0.25), p.z - s.z) > 1.3) continue;
      save.seeds.push(s.id);
      const n = save.seeds.length;
      store(SAVE_KEY, save);
      if (n % 3 === 0) {
        player.healthMax = healthFor(n);
        player.health = player.healthMax;
        audio.event({ type: 'healthUp' }, player);
        hero.event({ type: 'shard', all: false });
        hud.banner('Your health grows!', `Sun Seeds ${n} / ${world.seeds.length} · +${SEED_HEALTH} health`, 4.5);
      } else {
        audio.event({ type: 'seedTake' }, player);
        hud.banner(`Sun Seed ${n} / ${world.seeds.length}`, `${3 - (n % 3)} more for extra health`, 3);
      }
    }
  }
  // named places: a banner the first time you get to each one
  const found = save.found[REGION.id];
  for (const pl of world.places) {
    if (found.includes(pl.id)) continue;
    if (Math.hypot(p.x - pl.x, p.z - pl.z) > pl.r || (pl.minY && p.y < pl.minY)) continue;
    found.push(pl.id);
    store(SAVE_KEY, save);
    audio.chime(pl.id === 'summit', true);
    hud.banner(pl.name, pl.sub || REGION.name, 4);
    if (pl.id === 'summit') hero.event({ type: 'shard', all: true }); // made it to the top!
  }
  // touching the Waystone attunes it (it's where you respawn)
  const w = world.waystone;
  if (HOME && !save.attuned && Math.hypot(p.x - w.x, p.z - w.z) < 2.6) {
    save.attuned = true;
    store(SAVE_KEY, save);
    audio.chime(false, true);
    hud.toast('✦ Waystone attuned: if you fall, you wake up here.');
  }
}

// ---------- the loop ----------
let last = performance.now();
const look = new Vector3();

function titleCamera(t) {
  const a = 2.35 + Math.sin(t * 0.03) * 0.5;
  const ws = world.waystone;
  const x = ws.x + Math.cos(a) * 120;
  const z = ws.z + Math.sin(a) * 120;
  camera.position.set(x, Math.max(heightAt(x, z), 0) + 30, z);
  // Hearthmeadow: toward Sunward Cliff · elsewhere: up the valley, north
  if (HOME) look.set(ws.x + 40, heightAt(ws.x, ws.z) + 22, ws.z - 140);
  else look.set(ws.x, heightAt(ws.x, ws.z) + 70, ws.z - 500);
  camera.lookAt(look);
}

function simStep() {
  // read the controls into the player's input
  const inp = player.input;
  const ax = input.axes();
  inp.ax = ax.x;
  inp.ay = ax.y;
  inp.camYaw = rig.yaw;
  inp.camPitch = rig.pitch;
  inp.sprint = input.sprint();
  if (input.took('Space')) inp.jump = true;
  if (input.took('KeyX')) inp.drop = true;
  // the Dawnstaff and friends
  if (input.took('Mouse0')) inp.attack = true;
  if (input.took('Mouse2')) inp.charge = true;
  inp.chargeHeld = input.down('Mouse2');
  if (input.took('KeyQ')) inp.roll = true;
  if (input.took('KeyC')) inp.sneak = true;
  if (input.took('KeyR')) inp.aim = true;
  inp.aimHeld = input.down('KeyR');
  if (input.took('KeyE')) inp.use = true;
  inp.useHeld = input.down('KeyE');
  if (testInput) {
    Object.assign(inp, testInput, { jump: testInput.jump || inp.jump });
    // (one-shot presses only count once)
    for (const k of ['jump', 'attack', 'charge', 'roll', 'sneak', 'aim', 'use']) testInput[k] = false;
  }
  if (inp.use) tryUse();
  // draw position = physics position + an easing offset (steps up, corners, grabs glide instead of popping)
  visual(prev);
  const sm = player.smooth;
  const k = Math.exp(-DT * 12);
  sm.x *= k;
  sm.y *= k;
  sm.z *= k;
  stepPlayer(world, player, DT);
  stepCombat(world, combat, player, DT);
  if (G) {
    G.hasStaff = player.staff;
    gloomApi.stepGloom(world, G, player, DT, combat);
    handleGloom();
  }
  if (F) {
    foxApi.stepFox(F, player, DT, G);
    handleFox();
  }
  if (wild) {
    wildApi.stepWildlife(wild, player, DT, F && F.friend ? F.fox : null);
    handleWild();
  }
  handleEvents();
  checkPickups();
}
let testInput = null;
// petting: the hand strokes the fox's back
function petHand() {
  const a = player.act;
  if (a && a.kind === 'use' && a.pet) a.at = foxView.backAt(a.at || {}, time);
}
function visual(out) {
  out.x = player.pos.x + player.smooth.x;
  out.y = player.pos.y + player.smooth.y;
  out.z = player.pos.z + player.smooth.z;
  return out;
}
const vis = { x: 0, y: 0, z: 0 };

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  time += dt;

  if (mode === 'play') {
    const m = input.mouse();
    rig.look(m.dx, m.dy);
    if (m.wheel) rig.zoom(m.wheel);
    if (koTimer > 0) {
      koTimer -= dt;
      if (koTimer <= 0.9 && player.state === 'down') {
        respawn();
        hud.toast('You wake up at the Waystone.');
      }
      if (koTimer <= 0) hud.fade(false);
    } else {
      acc += dt;
      let n = 0;
      while (acc >= DT && n < 6) {
        simStep();
        acc -= DT;
        n++;
      }
      if (n === 6) acc = 0;
    }
    const a = acc / DT;
    visual(vis);
    draw.x = prev.x + (vis.x - prev.x) * a;
    draw.y = prev.y + (vis.y - prev.y) * a;
    draw.z = prev.z + (vis.z - prev.z) * a;
    if (foxView) {
      foxView.update(dt, time, a);
      seedsView.update(dt, time, camera.position);
      petHand();
    }
    hero.look(rig.yaw, rig.pitch, pointOfInterest(draw));
    hero.update(player, draw, dt);
    fx.update(dt, time, player, hero, combat);
    if (gloomView) gloomView.update(dt, time, a, camera, renderer.domElement.height);
    if (aura) aura.update(dt, time, camera, renderer.domElement.height);
    if (camOverride) {
      camera.position.copy(camOverride.pos);
      camera.lookAt(camOverride.look);
    } else rig.update(draw, player.state, dt);
    if (wildView) wildView.update(dt, time, a, camera, draw);
    hud.update(dt, draw);
    hud.gloom(G, a, G && gloomApi.sealHere(G, player));
    if (F) {
      hud.berries(F.berries, F.berries > 0 && !F.friend);
      hud.seeds(save.seeds.length, F.friend && (F.dug.size > 0 || save.seeds.length > 0));
    }
    audio.tension(G ? G.tension : 0);
    audio.update(player, dt);
  } else {
    input.mouse();
    input.clearPresses();
    if (mode === 'paused') {
      if (foxView) {
        foxView.update(0, time, 1);
        seedsView.update(0, time, camera.position);
      }
      hero.update(player, draw, 0);
      fx.update(0, time, player, hero, combat);
      if (gloomView) gloomView.update(0, time, 1, camera, renderer.domElement.height);
      if (aura) aura.update(0, time, camera, renderer.domElement.height);
      if (camOverride) {
        camera.position.copy(camOverride.pos);
        camera.lookAt(camOverride.look);
      }
      if (wildView) wildView.update(0, time, 1, camera, draw);
    } else if (camOverride) {
      camera.position.copy(camOverride.pos);
      camera.lookAt(camOverride.look);
    } else titleCamera(time);
  }

  // the gloom gets ready round its camps, one patch of ground a frame
  if (G && !G.warmed) G.warmed = gloomApi.warmGloom(world, G);

  // world follows the camera
  const cp = camera.position;
  if (Math.abs(reachFor(cp.y) - reach) > 0.02) setReach(reachFor(cp.y));
  terrain.update(cp.x, cp.y, cp.z);
  const inGame = mode === 'play' || mode === 'paused'; // (paused: the hero is still standing there)
  flora.update(cp, inGame ? draw : cp, time);
  camp?.update(time, renderer.domElement.height);
  life?.update(dt, time, inGame ? draw : cp, renderer.domElement.height);
  snow?.update(time, cp, renderer.domElement.height);
  sky.mesh.position.copy(cp);
  sky.uniforms.time.value = time;
  water.mesh.position.set(cp.x, 0, cp.z);
  water.mesh.scale.set(viewDist * reach * 2.6, 1, viewDist * reach * 2.6);
  water.uniforms.time.value = time;
  terrain.material.userData.u.time.value = time;
  shards.update(time, dt);
  const attuned = save.attuned || !HOME; // (elsewhere you always come back to the arrival stone)
  waystoneGlow.userData.material.opacity = attuned ? 0.75 + Math.sin(time * 2.4) * 0.2 : 0.35;
  waystoneGlow.userData.beam.visible = attuned;
  // the sun's shadow box follows the hero
  const fp = mode === 'play' ? draw : cp;
  const sx = Math.round(fp.x * 2) / 2;
  const sz = Math.round(fp.z * 2) / 2;
  const sy = Math.round(groundHeight(sx, sz));
  sun.target.position.set(sx, sy, sz);
  sun.position.set(sx + SKY.sunDir.x * 150, sy + SKY.sunDir.y * 150, sz + SKY.sunDir.z * 150);

  if (mode === 'loading') {
    const s = terrain.stats();
    $('load-fill').style.width = `${Math.min(100, (s.built / 90) * 100)}%`;
    if (terrain.ready() && s.built > 20 && flora.ready()) {
      mode = 'title';
      show('loading', false);
      show('title', true);
    }
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

applyQuality(settings.quality);
refreshSettings();
requestAnimationFrame(frame);

// ---------- test hooks (?test=1) ----------
if (TEST) {
  window.__wr = {
    renderer,
    life,
    scene,
    camera,
    terrain,
    world,
    player,
    rig,
    hero,
    flora,
    combat,
    fx,
    get gloom() {
      return G;
    },
    get gloomView() {
      return gloomView;
    },
    get aura() {
      return aura;
    },
    get gloomApi() {
      return gloomApi;
    },
    giveStaff: () => giveStaff(),
    get fox() {
      return F;
    },
    get foxView() {
      return foxView;
    },
    get foxApi() {
      return foxApi;
    },
    get seedsView() {
      return seedsView;
    },
    get wild() {
      return wild;
    },
    get wildView() {
      return wildView;
    },
    nameFox: (n) => {
      $('fox-name').value = n;
      doneNaming();
    },
    START,
    spot,
    heightAt,
    region: REGION.id,
    travel: (id) => travel(id),
    snow,
    get mode() {
      return mode;
    },
    get save() {
      return save;
    },
    ready: () => terrain.ready() && flora.ready(),
    start: () => startGame(),
    respawn: () => respawn(),
    pause,
    resume,
    quality: (q) => {
      applyQuality(q);
      refreshSettings();
    },
    input: (i) => {
      testInput = i ? { ...i } : null;
    },
    tp(x, z, yaw = 0) {
      placePlayer(world, player, x, z);
      player.yaw = yaw;
      rig.yaw = yaw;
      Object.assign(prev, player.pos);
      rig.snap(player.pos);
      hero.reset();
    },
    // run the game forward while paused (frame-by-frame photos of moves)
    advance(sec) {
      const n = Math.round(sec / DT);
      for (let i = 0; i < n; i++) {
        simStep();
        if (foxView) {
          foxView.update(DT, time + i * DT, 1);
          seedsView.update(DT, time + i * DT, camera.position);
          petHand();
        }
        hero.update(player, visual(vis), DT);
        fx.update(DT, time + i * DT, player, hero, combat);
        if (gloomView) gloomView.update(DT, time + i * DT, 1, camera, renderer.domElement.height);
        if (aura) aura.update(DT, time + i * DT, camera, renderer.domElement.height);
        if (wildView) wildView.update(DT, time + i * DT, 1, camera, visual(vis));
      }
      visual(prev);
      visual(draw);
    },
    cam(px, py, pz, lx, ly, lz) {
      camOverride = px === undefined ? null : { pos: new Vector3(px, py, pz), look: new Vector3(lx, ly, lz) };
    },
    draw: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, ...terrain.stats(), ...flora.stats() }),
  };
}
